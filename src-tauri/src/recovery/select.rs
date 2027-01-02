//! A partial recovery only appends data. Never attach a historical numeric
//! item, tag or board ID to unrelated content in the receiving library.
use super::{rows, Kind};
use crate::{
    backup,
    store::{find_url, now, stored_url, Request, MB},
};
use anyhow::{ensure, Context, Result};
use rusqlite::{params, Transaction};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap, HashSet};

pub(super) struct Selection<'a> {
    board: Option<&'a Value>,
    cards: Vec<&'a Value>,
    pub media: BTreeSet<String>,
}

fn board(state: &Value, id: i64) -> Result<&Value> {
    rows(state, "boards")
        .iter()
        .chain(rows(state, "trashedBoards"))
        .find(|b| b["id"] == id)
        .context("invalid")
}

impl<'a> Selection<'a> {
    pub fn new(state: &'a Value, kind: Kind, id: i64) -> Result<Self> {
        let board = (kind == Kind::Board)
            .then(|| board(state, id))
            .transpose()?;
        let mut wanted = HashSet::new();
        if let Some(b) = board {
            for node in rows(&b["scene"], "nodes") {
                if node["kind"] == "card" {
                    wanted.insert(node["item"].as_i64().context("damaged")?);
                }
            }
        } else if kind == Kind::Card {
            wanted.insert(id);
        }
        let mut cards = Vec::new();
        let mut media = BTreeSet::new();
        for row in rows(state, "items") {
            if kind != Kind::Library && !wanted.remove(&row["id"].as_i64().context("damaged")?) {
                continue;
            }
            if kind != Kind::Library {
                cards.push(row);
            }
            for field in ["attachment", "cover", "originalCover"] {
                if let Some(name) = row[field].as_str().filter(|name| !name.is_empty()) {
                    media.insert(name.to_owned());
                }
            }
        }
        ensure!(wanted.is_empty(), "invalid");
        Ok(Self {
            board,
            cards,
            media,
        })
    }

    pub fn copy(&self, tx: &Transaction<'_>, state: &Value) -> Result<i64> {
        let mut cards = HashMap::new();
        for source in &self.cards {
            let id = source["id"].as_i64().context("damaged")?;
            cards.insert(id, copy_item(tx, source, self.board.is_some())?);
        }
        let mut tags = Tags::new(state)?;
        for pair in rows(state, "itemTags") {
            let [item, tag] = <[i64; 2]>::deserialize(pair)?;
            if let Some(copy) = cards.get(&item) {
                tx.execute(
                    "INSERT INTO item_tags(item,tag) VALUES(?,?)",
                    [*copy, tags.resolve(tx, tag)?],
                )?;
            }
        }
        let Some(source) = self.board else {
            return cards.values().next().copied().context("invalid");
        };
        let name = available_name(tx, source["name"].as_str().context("damaged")?)?;
        // Reserve the new ID inside this transaction so a link to the board
        // itself can be redirected to the copy, including a block anchor.
        tx.execute(
            "INSERT INTO boards(scope,name,version,scene) VALUES(0,?,?,?)",
            params![name, now(), r#"{"nodes":[],"edges":[]}"#],
        )?;
        let id = tx.last_insert_rowid();
        ensure!(backup::valid_id(id), "invalid");
        let mut scene = source["scene"].clone();
        let mut checked = HashSet::new();
        for key in ["nodes", "edges", "pins"] {
            if let Some(elements) = scene.get_mut(key).and_then(Value::as_array_mut) {
                for entry in elements {
                    if entry["kind"] == "card" {
                        let item = entry["item"].as_i64().context("damaged")?;
                        entry["item"] = json!(cards.get(&item).context("damaged")?);
                    }
                    if let Some(target) = entry["link"]["board"].as_i64() {
                        if source["id"] == target {
                            entry["link"]["board"] = json!(id);
                        } else if checked.insert(target) {
                            check_target(tx, state, target)?;
                        }
                    }
                    if let Some(pin) = entry["tag"].as_i64() {
                        entry["tag"] = json!(tags.resolve(tx, pin)?);
                    }
                    if let Some(ids) = entry.get_mut("tagIds").and_then(Value::as_array_mut) {
                        for value in ids {
                            *value = json!(tags.resolve(tx, value.as_i64().context("damaged")?)?);
                        }
                    }
                }
            }
        }
        let encoded = crate::board::Scene::deserialize(&scene)?.encode()?;
        tx.execute("UPDATE boards SET scene=? WHERE id=?", params![encoded, id])?;
        for done in rows(source, "done") {
            let item = cards
                .get(&done.as_i64().context("damaged")?)
                .context("damaged")?;
            tx.execute(
                "INSERT INTO board_done(board,item) VALUES(?,?)",
                [id, *item],
            )?;
        }
        Ok(id)
    }
}

fn available_name(tx: &Transaction<'_>, base: &str) -> Result<String> {
    let mut name = base.to_owned();
    let mut check = tx.prepare("SELECT 1 FROM boards WHERE scope=0 AND name=?")?;
    for n in 2u64.. {
        if !check.exists([&name])? {
            break;
        }
        let suffix = format!(" · {n}");
        name = base.chars().take(96 - suffix.chars().count()).collect();
        name.push_str(&suffix);
    }
    Ok(name)
}

// Cross-board references may be preserved only if the destination itself
// survived. An ambiguous reference requires opening the complete snapshot.
fn check_target(tx: &Transaction<'_>, state: &Value, target: i64) -> Result<()> {
    let expected = board(state, target)?;
    let scene: String = tx
        .query_row(
            "SELECT scene FROM boards WHERE id=? AND version=? AND scope=? AND name=?",
            params![
                target,
                expected["version"].as_i64(),
                expected["scope"].as_i64(),
                expected["name"].as_str()
            ],
            |r| r.get(0),
        )
        .context("references")?;
    ensure!(
        serde_json::from_str::<Value>(&scene)? == expected["scene"],
        "references"
    );
    Ok(())
}

fn copy_item(tx: &Transaction<'_>, item: &Value, on_board: bool) -> Result<i64> {
    // Restoring a board is not consent to unhide a card in Trash. Explicitly
    // choosing that card on its own does create a live copy in the Inbox.
    let trashed = if on_board {
        item["trashed"].as_i64().context("damaged")?
    } else {
        0
    };
    let mut url = item["url"].as_str().context("damaged")?;
    let mut kind = item["kind"].as_str().context("damaged")?;
    let mut body = item["body"].as_str().context("damaged")?.to_owned();
    let mut canonical = String::new();
    if !url.is_empty() {
        let key = stored_url(url)?.1;
        if trashed == 0 && find_url(tx, &key)?.is_some() {
            // Active URLs must be unique, including after a ZIP round trip.
            // Retain every byte of the old annotation and its source.
            body = format!("{url}\n\n{body}");
            ensure!(body.len() <= MB, "too_large");
            kind = "note";
            url = "";
        } else {
            canonical = key;
        }
    }
    tx.execute(
        "INSERT INTO items(kind,title,url,canonical,body,description,filename,attachment,cover,
                           size,created,updated,manual,original_cover,state,trashed)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?11,?12,?13,?14,?15)",
        params![
            kind,
            item["title"].as_str(),
            url,
            canonical,
            body,
            item["description"].as_str(),
            item["filename"].as_str(),
            item["attachment"].as_str(),
            item["cover"].as_str(),
            item["size"].as_i64(),
            now(),
            item["manual"].as_i64(),
            item["originalCover"].as_str(),
            if kind == "link" && item["state"] == "missing" {
                "missing"
            } else {
                "ready"
            },
            trashed,
        ],
    )?;
    let id = tx.last_insert_rowid();
    ensure!(backup::valid_id(id), "invalid");
    Ok(id)
}

struct Tags<'a> {
    originals: HashMap<i64, &'a Value>,
    assigned: HashMap<i64, i64>,
}

impl<'a> Tags<'a> {
    fn new(state: &'a Value) -> Result<Self> {
        let mut originals = HashMap::new();
        for tag in rows(state, "tags") {
            originals.insert(tag["id"].as_i64().context("damaged")?, tag);
        }
        Ok(Self {
            originals,
            assigned: HashMap::new(),
        })
    }

    fn resolve(&mut self, tx: &Transaction<'_>, original: i64) -> Result<i64> {
        if let Some(copy) = self.assigned.get(&original) {
            return Ok(*copy);
        }
        let tag = self.originals.get(&original).context("damaged")?;
        let copy = if tag["trashed"] == 0 {
            let request = Request {
                op: "createTag".into(),
                name: tag["name"].as_str().context("damaged")?.to_owned(),
                color: tag["color"].as_str().context("damaged")?.to_owned(),
                ..Default::default()
            };
            crate::tags::change(tx, &request)?["id"]
                .as_i64()
                .context("damaged")?
        } else {
            // Preserve a hidden assignment as hidden, even if a different
            // active tag now has the very same name.
            let id: i64 = tx.query_row(
                "SELECT coalesce((SELECT seq FROM sqlite_sequence WHERE name='tags'),0)+1",
                [],
                |r| r.get(0),
            )?;
            let mut hidden = (*tag).clone();
            hidden["id"] = json!(id);
            crate::tags::restore(tx, &json!({"tags":[hidden],"itemTags":[]}))?;
            id
        };
        self.assigned.insert(original, copy);
        Ok(copy)
    }
}
