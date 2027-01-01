//! Plan against the receiver, then repeat the same checks inside the writer
//! transaction. A URL match is never permission to merge two people's notes.
use super::{boards, Card, Checked, Failure, Shared};
use crate::{
    backup, board,
    store::{self, Request, MB},
};
use anyhow::{ensure, Context, Result};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Match {
    id: i64,
    existing: i64,
    title: String,
    copy_body: Option<String>,
}

struct Plan {
    name: String,
    matches: BTreeMap<i64, Match>,
    digest: String,
}

fn available_name(db: &Connection, name: &str) -> Result<String> {
    let mut query =
        db.prepare_cached("SELECT 1 FROM folders WHERE coalesce(parent,0)=0 AND name=?")?;
    let mut candidate = name.to_owned();
    let mut n = 2;
    while query.exists([&candidate])? {
        let suffix = format!(" · {n}");
        candidate = store::clean(name, 90 - suffix.chars().count()) + &suffix;
        n += 1;
    }
    Ok(candidate)
}

fn copy_body(card: &Card) -> Option<String> {
    if card.kind != "link" {
        return Some(card.body.clone());
    }
    let body = if card.body.is_empty() {
        card.url.clone()
    } else {
        format!("{}\n\n{}", card.url, card.body)
    };
    (body.len() <= MB).then_some(body)
}

impl Checked {
    fn plan(&self, db: &Connection) -> Result<Plan> {
        let name = available_name(db, &self.catalog.manifest.name)?;
        let mut matches = BTreeMap::new();
        let mut versions = Vec::new();
        let mut file = db.prepare_cached(
            "SELECT id FROM items WHERE attachment=? AND trashed=0 ORDER BY id LIMIT 1",
        )?;
        let mut title = db.prepare_cached("SELECT title FROM items WHERE id=? AND trashed=0")?;
        for card in &self.catalog.cards {
            let existing = match card.kind.as_str() {
                "link" => store::find_url(db, &store::stored_url(&card.url)?.1)?,
                "image" | "file" => file
                    .query_row([&card.attachment], |r| r.get(0))
                    .optional()?,
                _ => None,
            };
            if let Some(existing) = existing {
                matches.insert(
                    card.id,
                    Match {
                        id: card.id,
                        existing,
                        title: title.query_row([existing], |r| r.get(0))?,
                        copy_body: copy_body(card),
                    },
                );
                versions.push((
                    card.id,
                    existing,
                    store::entity_version(db, "material", existing)?,
                ));
            }
        }
        let digest = store::hash(&serde_json::to_vec(&(
            &self.checksum,
            store::generation(db)?,
            &name,
            versions,
        ))?);
        Ok(Plan {
            name,
            matches,
            digest,
        })
    }

    pub fn preview(&self, app: &Shared) -> Result<Value> {
        let plan = app.read_archive(|db, _| self.plan(db))?;
        let mut preview =
            self.catalog
                .preview(&self.files, self.bytes, self.unpacked, &plan.digest);
        preview["name"] = json!(plan.name);
        preview["matches"] = json!(plan.matches.into_values().collect::<Vec<_>>());
        Ok(preview)
    }

    /// The caller passes package card IDs for explicitly chosen matches.
    /// Existing cards are referenced in place. Only newly inserted rows and
    /// media belonging to them participate in the project or its undo.
    pub fn import(mut self, app: &Shared, digest: &str, reuse: &[i64]) -> Result<Value> {
        let mut db = app.conn()?;
        let tx = db.transaction()?;
        let plan = self.plan(&tx)?;
        ensure!(digest == plan.digest, Failure::Changed);
        let selected: BTreeSet<_> = reuse.iter().copied().collect();
        ensure!(
            selected.len() == reuse.len()
                && selected.iter().all(|id| plan.matches.contains_key(id)),
            Failure::Match
        );
        ensure!(
            selected.len() < self.catalog.cards.len() || !self.catalog.boards.is_empty(),
            Failure::Match
        );

        tx.execute("INSERT INTO folders(name) VALUES(?)", [&plan.name])?;
        let folder = tx.last_insert_rowid();
        let mut cards = BTreeMap::new();
        let mut ids = Vec::new();
        let mut keys = BTreeSet::new();
        for card in &self.catalog.cards {
            if selected.contains(&card.id) {
                cards.insert(card.id, plan.matches[&card.id].existing);
                continue;
            }
            let id = insert_card(&tx, folder, card, plan.matches.get(&card.id))?;
            cards.insert(card.id, id);
            ids.push(id);
            for name in [&card.attachment, &card.cover] {
                if !name.is_empty() {
                    keys.insert(name.clone());
                }
            }
        }
        if ids.len() > 1 {
            board::change(
                &tx,
                &Request {
                    op: "arrange".into(),
                    scope: folder,
                    ids: ids.clone(),
                    ..Default::default()
                },
            )?;
        }
        let boards = boards::insert(&tx, &mut self.catalog.boards, folder, &cards)?;
        let token = remember(&tx, app, folder, &ids, &boards)?;
        backup::install_media(app, self.staged.path(), &keys, || Ok(tx.commit()?))?;
        app.changed(&db);
        Ok(json!({"folder":folder,"name":plan.name,"ids":ids,"boards":boards,"undo":token}))
    }
}

fn insert_card(
    tx: &Transaction<'_>,
    folder: i64,
    card: &Card,
    matched: Option<&Match>,
) -> Result<i64> {
    // Active canonical URLs are unique in schema 4 and its backup reader.
    // Preserve an independent copy as an editable note containing the source.
    let (kind, url, canonical, body) = match matched {
        Some(found) if card.kind == "link" => (
            "note",
            "",
            String::new(),
            found.copy_body.as_deref().context(Failure::Match)?,
        ),
        _ if card.kind == "link" => (
            "link",
            card.url.as_str(),
            store::stored_url(&card.url)?.1,
            card.body.as_str(),
        ),
        _ => (card.kind.as_str(), "", String::new(), card.body.as_str()),
    };
    // Ready prevents the metadata worker from contacting a shared URL, even
    // when the receiving library normally fetches missing previews.
    let manual = if card.cover.is_empty() { 1 } else { 3 };
    tx.execute(
        "INSERT INTO items(folder,kind,title,url,canonical,body,filename,attachment,cover,size,
                           state,created,updated,manual)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'ready',?11,?11,?12)",
        params![
            folder,
            kind,
            card.title,
            url,
            canonical,
            body,
            card.filename,
            card.attachment,
            card.cover,
            card.size as i64,
            store::now(),
            manual
        ],
    )?;
    Ok(tx.last_insert_rowid())
}

// This connection-local receipt expires on restart or any intervening library
// write. Imported IDs never come from the client, including on an undo request.
fn remember(
    tx: &Transaction<'_>,
    app: &Shared,
    folder: i64,
    ids: &[i64],
    boards: &[i64],
) -> Result<String> {
    let token = uuid::Uuid::new_v4().simple().to_string();
    let (instance, revision) = app.sync_token();
    tx.execute_batch(
        "CREATE TEMP TABLE IF NOT EXISTS share_undo(
             token TEXT PRIMARY KEY,instance TEXT,revision INTEGER,folder INTEGER,items TEXT,boards TEXT
         );
         DELETE FROM temp.share_undo;"
    )?;
    tx.execute(
        "INSERT INTO temp.share_undo VALUES(?,?,?,?,?,?)",
        params![
            token,
            instance,
            revision as i64 + 1,
            folder,
            serde_json::to_string(ids)?,
            serde_json::to_string(boards)?
        ],
    )?;
    Ok(token)
}

pub fn undo(app: &Shared, token: &str) -> Result<Value> {
    let mut db = app.conn()?;
    let tx = db.transaction()?;
    let (instance, revision) = app.sync_token();
    let (folder, items, boards): (i64, String, String) = tx.query_row(
        "SELECT folder,items,boards FROM temp.share_undo WHERE token=? AND instance=? AND revision=?",
        params![token, instance, revision as i64], |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?))
    ).context(Failure::Undo)?;
    let removed = tx.execute(
        "DELETE FROM boards WHERE scope=? AND id IN (SELECT value FROM json_each(?))",
        params![folder, boards],
    )?;
    ensure!(
        removed == serde_json::from_str::<Vec<i64>>(&boards)?.len(),
        Failure::Undo
    );
    tx.execute("DELETE FROM shelf_order WHERE scope=?", [folder])?;
    let removed = tx.execute(
        "DELETE FROM items WHERE folder=? AND id IN (SELECT value FROM json_each(?))",
        params![folder, items],
    )?;
    ensure!(
        removed == serde_json::from_str::<Vec<i64>>(&items)?.len(),
        Failure::Undo
    );
    ensure!(
        tx.execute(
            "DELETE FROM folders WHERE id=?1 AND parent IS NULL
         AND NOT EXISTS(SELECT 1 FROM items WHERE folder=?1)
         AND NOT EXISTS(SELECT 1 FROM boards WHERE scope=?1)
         AND NOT EXISTS(SELECT 1 FROM folders WHERE parent=?1)",
            [folder],
        )? == 1,
        Failure::Undo
    );
    tx.execute("DELETE FROM temp.share_undo", [])?;
    tx.commit()?;
    // As with ordinary purge, the normal startup sweep reclaims unreferenced
    // blobs. Never unlink content a concurrent upload may have just adopted.
    app.changed(&db);
    Ok(json!({"ok":true}))
}
