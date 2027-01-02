//! Browser and desktop history. The caller supplies a version and an element
//! ID, never a graph to write. A preview is invalidated even when a purge or
//! tag merge changes a historical graph without changing the current board.
mod placement;

use super::{history, Block, Request, Scene, CONFLICT};
use crate::store::{check_generation, now, MB};
use anyhow::{bail, ensure, Context, Result};
use rusqlite::{params, Connection, Transaction};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashSet;

const STALE: &str = "Версия изменилась. Открой историю заново.";
const MISSING: &str = "Материал недоступен";

struct Head {
    scope: i64,
    name: String,
}

fn head(db: &Connection, r: &Request) -> Result<Head> {
    ensure!(
        !r.generation.is_empty(),
        "Библиотека изменилась. Скопируй ввод и открой окно заново."
    );
    check_generation(db, &r.generation)?;
    ensure!(
        !r.agent && r.id > 0 && r.version > 0 && r.to_version >= 0 && r.scene.is_none(),
        CONFLICT
    );
    db.query_row(
        "SELECT scope,name FROM boards WHERE id=? AND version=?",
        [r.id, r.version],
        |row| {
            Ok(Head {
                scope: row.get(0)?,
                name: row.get(1)?,
            })
        },
    )
    .context(CONFLICT)
}

fn timeline(db: &Connection, id: i64) -> Result<Value> {
    let mut q = db.prepare_cached(
        "SELECT h.version,coalesce(p.saved,h.version),coalesce(p.label,''),
                coalesce(p.reason,'legacy'),json_array_length(h.scene,'$.nodes'),
                json_array_length(h.scene,'$.edges')
         FROM board_history h LEFT JOIN board_points p USING(board,version)
         WHERE h.board=? ORDER BY h.version DESC",
    )?;
    let points = q
        .query_map([id], |r| {
            Ok(json!({
                "version":r.get::<_,i64>(0)?, "saved":r.get::<_,i64>(1)?,
                "label":r.get::<_,String>(2)?, "reason":r.get::<_,String>(3)?,
                "nodes":r.get::<_,i64>(4)?, "edges":r.get::<_,i64>(5)?
            }))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({"points":points}))
}

struct Snapshot {
    scene: Scene,
    changed: Vec<i64>,
    limited: Vec<i64>,
    trashed: HashSet<i64>,
    token: String,
}

impl Snapshot {
    fn load(db: &Connection, r: &Request) -> Result<Self> {
        let scene = if r.to_version == 0 {
            super::load(db, r.id)?["scene"].take()
        } else {
            super::historical_scene(db, r.id, r.to_version)?
        };
        let mut digest = Sha256::new();
        digest.update(r.generation.as_bytes());
        for v in [r.id, r.version, r.to_version] {
            digest.update(v.to_le_bytes());
        }
        // Label edits do not change the live board. Include their exact
        // value so a second open dialog cannot overwrite a newer label.
        let label: String = db.query_row(
            "SELECT coalesce((SELECT label FROM board_points WHERE board=? AND version=?),'')",
            [r.id, r.to_version],
            |row| row.get(0),
        )?;
        serde_json::to_writer(&mut digest, &label)?;
        serde_json::to_writer(&mut digest, &scene)?;
        let scene: Scene = serde_json::from_value(scene)?;
        let ids: Vec<_> = scene
            .nodes
            .iter()
            .filter(|n| n.item > 0)
            .map(|n| n.item)
            .collect();
        let mut q = db.prepare_cached(
            "SELECT i.id,i.updated,i.trashed,
                    CASE WHEN i.trashed<>0 THEN 0
                         WHEN p.item IS NULL THEN -1
                         ELSE p.title<>i.title OR p.body<>i.body END
             FROM items i LEFT JOIN board_point_text p
             ON p.board=?1 AND p.version=?2 AND p.item=i.id
             WHERE i.id IN (SELECT value FROM json_each(?3)) ORDER BY i.id",
        )?;
        let mut changed = Vec::new();
        let mut limited = Vec::new();
        let mut trashed = HashSet::new();
        let mut rows = q.query(params![r.id, r.to_version, serde_json::to_string(&ids)?])?;
        let mut seen = 0;
        while let Some(row) = rows.next()? {
            let item = row.get::<_, i64>(0)?;
            let updated = row.get::<_, i64>(1)?;
            let removed = row.get::<_, i64>(2)?;
            let status = row.get::<_, i64>(3)?;
            for v in [item, updated, removed, status] {
                digest.update(v.to_le_bytes());
            }
            if removed != 0 {
                trashed.insert(item);
            } else if status == 1 {
                changed.push(item);
            } else if status == -1 && r.to_version != 0 {
                limited.push(item);
            }
            seen += 1;
        }
        ensure!(seen == ids.len(), MISSING);
        let token = format!("{:x}", digest.finalize());
        if r.op != "boardSnapshot" {
            ensure!(r.history_token == token, STALE);
        }
        Ok(Self {
            scene,
            changed,
            limited,
            trashed,
            token,
        })
    }

    fn selected(&self, r: &Request) -> Result<&Block> {
        let key = r.node.as_ref().context(MISSING)?;
        self.scene
            .nodes
            .iter()
            .find(|n| n.id == *key)
            .context(MISSING)
    }
}

pub(crate) fn read_history(db: &Connection, r: &Request) -> Result<Value> {
    head(db, r)?;
    if r.op == "boardTimeline" {
        return timeline(db, r.id);
    }
    let snapshot = Snapshot::load(db, r)?;
    if r.op == "boardCardText" {
        let item = snapshot.selected(r)?.item;
        ensure!(snapshot.changed.contains(&item), MISSING);
        return db.query_row(
            "SELECT p.title,p.body,i.title,i.body FROM board_point_text p JOIN items i ON i.id=p.item
             WHERE p.board=? AND p.version=? AND p.item=? AND i.trashed=0",
            params![r.id,r.to_version,item],
            |row| Ok(json!({
                "before":{"title":row.get::<_,String>(0)?,"body":row.get::<_,String>(1)?},
                "now":{"title":row.get::<_,String>(2)?,"body":row.get::<_,String>(3)?}
            })),
        ).context(MISSING);
    }
    ensure!(r.op == "boardSnapshot", STALE);
    let mut result = json!({
        "changed":snapshot.changed,"limited":snapshot.limited,
        "trashed":snapshot.trashed,"token":snapshot.token,
    });
    if r.to_version != 0 {
        let live = Scene::deserialize(&super::load(db, r.id)?["scene"])?;
        result["placements"] = placement::preview(&live, &snapshot)?;
        result["scene"] = super::scene_value(&snapshot.scene)?;
    }
    Ok(result)
}

// Stored references may now be in Trash or their anchors may be missing.
// Never redirect to another ID or introduce a forward reference to a board
// that might be created later. pack() also checks tags and material IDs.
pub(super) fn check_stored_targets(db: &Connection, scene: &Scene) -> Result<()> {
    let mut target = db.prepare_cached(
        "SELECT 1 FROM boards WHERE id=?1 UNION ALL SELECT 1 FROM board_trash WHERE id=?1",
    )?;
    let mut seen = HashSet::new();
    for link in scene.nodes.iter().filter_map(|n| n.link.as_ref()) {
        if seen.insert(link.board) {
            ensure!(target.exists([link.board])?, "Доска не найдена");
        }
    }
    Ok(())
}

pub(crate) fn apply_history(tx: &Transaction<'_>, r: &Request) -> Result<Value> {
    let head = head(tx, r)?;
    let snapshot = Snapshot::load(tx, r)?;
    if r.op == "saveBoardPoint" {
        let name = r.name.trim();
        ensure!(
            !name.is_empty() && name.chars().count() <= 96 && !name.contains('\0'),
            "Введите название версии до 96 символов"
        );
        if r.to_version == 0 {
            // Reserve the current version for the named point. A 1.5 client
            // always inserts the previous version before editing, so leaving
            // it at the head would break the next save with a duplicate key.
            let next = super::bump(r.version)?;
            history::capture(tx, r.id, "named", name)?;
            ensure!(
                tx.execute(
                    "UPDATE boards SET version=? WHERE id=? AND version=?",
                    [next, r.id, r.version]
                )? == 1,
                CONFLICT
            );
            return Ok(json!({"id":r.id,"version":next}));
        }
        tx.execute(
            "INSERT INTO board_points(board,version,saved,label,reason,card_bytes)
             VALUES(?1,?2,?2,?3,'legacy',0)
             ON CONFLICT(board,version) DO UPDATE SET label=excluded.label",
            params![r.id, r.to_version, name],
        )?;
        history::trim_history(tx, r.id)?;
        return Ok(json!({"id":r.id,"version":r.version}));
    }
    ensure!(r.op == "applyBoardPoint", STALE);
    let mut copy = false;
    let scene = match r.mode.as_str() {
        "variant" | "template" => {
            copy = true;
            let mut scene = snapshot.scene;
            if r.mode == "template" {
                for block in &mut scene.nodes {
                    block.done = None;
                }
            }
            scene
        }
        "restore" if r.to_version != 0 => snapshot.scene,
        "block" | "position" if r.to_version != 0 => {
            let live = Scene::deserialize(&super::load(tx, r.id)?["scene"])?;
            placement::restore(live, &snapshot, r)?
        }
        "revive" => {
            let item = snapshot.selected(r)?.item;
            ensure!(snapshot.trashed.contains(&item), MISSING);
            return crate::store::apply_change(
                tx,
                Request {
                    op: "trash".into(),
                    ids: vec![item],
                    generation: r.generation.clone(),
                    ..Default::default()
                },
            );
        }
        "text" => {
            let item = snapshot.selected(r)?.item;
            ensure!(snapshot.changed.contains(&item), MISSING);
            ensure!(
                tx.execute(
                    "INSERT INTO items(folder,kind,title,body,created,updated,manual)
                 SELECT i.folder,'note',p.title,p.body,?4,?4,1 FROM board_point_text p
                 JOIN items i ON i.id=p.item
                 WHERE p.board=?1 AND p.version=?2 AND p.item=?3 AND i.trashed=0",
                    params![r.id, r.to_version, item, now()],
                )? == 1,
                MISSING
            );
            return Ok(json!({"item":tx.last_insert_rowid()}));
        }
        "detach" if r.to_version == 0 => {
            let node = snapshot.selected(r)?;
            let item = duplicate_material(tx, node.item)?;
            let mut scene = snapshot.scene;
            scene
                .nodes
                .iter_mut()
                .find(|n| Some(&n.id) == r.node.as_ref())
                .context(MISSING)?
                .item = item;
            scene
        }
        _ => bail!("Неизвестная операция с доской"),
    };
    super::change_with_source(
        tx,
        &Request {
            op: "saveBoard".into(),
            id: if copy { 0 } else { r.id },
            version: if copy { 0 } else { r.version },
            name: if copy { r.name.clone() } else { head.name },
            mode: r.mode.clone(),
            scope: head.scope,
            generation: r.generation.clone(),
            board_format: 4,
            scene: Some(scene),
            ..Default::default()
        },
        true,
    )
}

// A canonical URL can belong to only one live card. Keep its source as
// plain text on an independent note. Immutable files can safely share bytes.
fn duplicate_material(tx: &Transaction<'_>, id: i64) -> Result<i64> {
    let fits = tx
        .query_row(
            "SELECT kind<>'link' OR octet_length(url)+octet_length(body)+2<=? FROM items
         WHERE id=? AND trashed=0",
            params![MB as i64, id],
            |r| r.get::<_, bool>(0),
        )
        .context(MISSING)?;
    ensure!(fits, "Текст длиннее 1 МБ");
    ensure!(tx.execute(
        "INSERT INTO items(folder,kind,title,body,filename,attachment,cover,original_cover,size,
                           state,created,updated,manual)
         SELECT folder,CASE kind WHEN 'link' THEN 'note' ELSE kind END,title,
                CASE kind WHEN 'link' THEN url||char(10,10)||body ELSE body END,
                filename,attachment,cover,original_cover,size,'ready',?1,?1,manual|1
         FROM items WHERE id=?2 AND trashed=0",
        params![now(), id],
    )? == 1, MISSING);
    let copy = tx.last_insert_rowid();
    tx.execute(
        "INSERT INTO item_tags(item,tag) SELECT ?1,it.tag FROM item_tags it JOIN tags t ON t.id=it.tag
         WHERE it.item=?2 AND t.trashed=0",
        params![copy, id],
    )?;
    Ok(copy)
}
