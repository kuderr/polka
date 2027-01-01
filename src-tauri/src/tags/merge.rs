//! Merge a tag into another without ever changing a card or board ID. Both
//! live and hidden references must be rewritten before the source disappears.
use super::{check_version, entity_version, lookup, Request, INVALID};
use crate::board;
use anyhow::{ensure, Result};
use rusqlite::{params, Connection, Transaction};
use serde_json::{json, Value};
use std::collections::BTreeSet;

/// A dictionary change affects active boards with a local reference or a
/// visible card. Keep normal MCP reads and previews free of trashed IDs.
pub(super) fn impact(db: &Connection, tag: i64) -> Result<Value> {
    let count: i64 = db.query_row(
        "SELECT count(*) FROM item_tags t JOIN items i ON i.id=t.item WHERE t.tag=? AND i.trashed=0",
        [tag], |row| row.get(0),
    )?;
    let mut q = db.prepare_cached(
        "SELECT board,max(pinned) FROM (
             SELECT board,position IS NOT NULL AS pinned FROM board_tags WHERE tag=?1
             UNION ALL
             SELECT b.board,0 FROM item_tags t JOIN board_cards b ON b.item=t.item
                 JOIN items i ON i.id=t.item WHERE t.tag=?1 AND i.trashed=0
         ) GROUP BY board ORDER BY board",
    )?;
    let mut rows = q.query([tag])?;
    let mut boards = 0;
    let mut pins = 0;
    let mut ids = Vec::new();
    let mut pinned = Vec::new();
    while let Some(row) = rows.next()? {
        let board: i64 = row.get(0)?;
        if boards < 100 {
            ids.push(board);
        }
        boards += 1;
        if row.get::<_, bool>(1)? {
            if pins < 100 {
                pinned.push(board);
            }
            pins += 1;
        }
    }
    Ok(json!({"count":count,"boards":boards,"pins":pins,"board_ids":ids,"pinned_board_ids":pinned}))
}

struct Merge {
    source: i64,
    target: i64,
    source_color: String,
    target_color: String,
}

#[derive(Default)]
struct Effects {
    pins_removed: usize,
    color_conflicts: usize,
    local_assignments: usize,
}

impl Merge {
    fn rewrite(&self, scene: &mut board::Scene, stats: &mut Effects) -> bool {
        fn color<'a>(pin: &'a board::Pin, fallback: &'a str) -> &'a str {
            match pin.color.as_str() {
                "" => fallback,
                local => local,
            }
        }

        let mut changed = false;
        let pins = scene.pins_mut();
        if let Some(from) = pins.iter().position(|pin| pin.tag == self.source) {
            if let Some(to) = pins.iter().position(|pin| pin.tag == self.target) {
                stats.pins_removed += 1;
                stats.color_conflicts += usize::from(
                    color(&pins[from], &self.source_color) != color(&pins[to], &self.target_color),
                );
                // Preserve the first slot and the target's local styling.
                pins[from.min(to)] = pins[to].clone();
                pins.remove(from.max(to));
            } else {
                pins[from].tag = self.target;
            }
            changed = true;
        }
        for ids in scene.tag_lists_mut() {
            if let Some(from) = ids.iter().position(|t| *t == self.source) {
                if let Some(to) = ids.iter().position(|t| *t == self.target) {
                    ids.remove(from.max(to));
                    ids[from.min(to)] = self.target;
                } else {
                    ids[from] = self.target;
                }
                stats.local_assignments += 1;
                changed = true;
            }
        }
        changed
    }

    fn scenes(&self, tx: &Transaction<'_>, dry_run: bool) -> Result<Effects> {
        let mut live = Effects::default();
        let mut expanded_history = BTreeSet::new();
        // Keep only keys in memory and finish reading each cursor before any
        // change to its table. Include recovery snapshots saved by remember().
        for (table, key, filter) in [
            (
                "boards",
                "id",
                "id IN (SELECT board FROM board_tags WHERE tag=?1)",
            ),
            (
                "board_trash",
                "id",
                "instr(scene,?1) AND (instr(scene,'\"tagIds\"') OR instr(scene,'\"pins\"'))",
            ),
            (
                "board_history",
                "board",
                "instr(scene,?1) AND (instr(scene,'\"tagIds\"') OR instr(scene,'\"pins\"'))",
            ),
        ] {
            let keys = tx
                .prepare(&format!("SELECT {key},version FROM {table} WHERE {filter}"))?
                .query_map([self.source], |r| {
                    Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            let mut read = tx.prepare(&format!(
                "SELECT scene FROM {table} WHERE {key}=? AND version=?"
            ))?;
            let mut write = tx.prepare(&format!(
                "UPDATE {table} SET scene=?,version=? WHERE {key}=? AND version=?"
            ))?;
            for (id, version) in keys {
                let body: String = read.query_row([id, version], |r| r.get(0))?;
                let mut scene = board::Scene::from_storage(&body)?;
                let mut hidden = Effects::default();
                let stats = if table == "boards" {
                    &mut live
                } else {
                    &mut hidden
                };
                if !self.rewrite(&mut scene, stats) {
                    continue;
                }
                let next = if table == "board_history" {
                    version
                } else {
                    board::bump(version)?
                };
                let updated = scene.encode()?;
                if !dry_run {
                    if table == "boards" {
                        board::remember(tx, id)?;
                    } else if table == "board_history" && updated.len() > body.len() {
                        expanded_history.insert(id);
                    }
                    ensure!(
                        write.execute(params![updated, next, id, version])? == 1,
                        "Доска изменилась в другом окне"
                    );
                }
            }
        }
        // Longer target IDs can put existing snapshots over the byte limit.
        // Trim after the rewrite so the scan keeps a stable set of keys.
        for id in expanded_history {
            board::trim_history(tx, id)?;
        }
        Ok(live)
    }
}

pub(super) fn run(tx: &Transaction<'_>, r: &Request) -> Result<Value> {
    ensure!(r.id != r.to, INVALID);
    check_version(tx, "tag", r.id, r.version)?;
    check_version(tx, "tag", r.to, r.to_version)?;
    let merge = Merge {
        source: r.id,
        target: r.to,
        source_color: lookup(tx, r.id, false)?.1,
        target_color: lookup(tx, r.to, false)?.1,
    };
    let mut out = impact(tx, r.id)?;
    let (count, duplicates): (i64, i64) = tx.query_row(
        "SELECT count(*),count(d.tag) FROM item_tags s JOIN items i ON i.id=s.item
         LEFT JOIN item_tags d ON d.item=s.item AND d.tag=?2
         WHERE s.tag=?1 AND (?3=0 OR i.trashed=0)",
        params![r.id, r.to, r.agent],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    let stats = merge.scenes(tx, r.dry_run)?;
    if !r.dry_run {
        tx.execute(
            "INSERT INTO item_tags(item,tag) SELECT item,?2 FROM item_tags WHERE tag=?1
             ON CONFLICT DO NOTHING",
            [r.id, r.to],
        )?;
        // Cascades only the old memberships. All surviving references already
        // point at the target, including duplicates in trash and history.
        tx.execute("DELETE FROM tags WHERE id=?", [r.id])?;
    }
    out["id"] = json!(r.to);
    out["version"] = json!(entity_version(tx, "tag", r.to)?);
    out["source_id"] = json!(r.id);
    out["source_version"] = json!(r.version);
    out["target_version"] = json!(r.to_version);
    out["changed"] = json!(true);
    out["count"] = json!(count);
    out["reassigned"] = json!(count - duplicates);
    out["duplicates"] = json!(duplicates);
    out["colorConflict"] = json!(merge.source_color != merge.target_color);
    out["pinConflicts"] = json!(stats.color_conflicts);
    out["duplicatePins"] = json!(stats.pins_removed);
    out["localAssignments"] = json!(stats.local_assignments);
    Ok(out)
}
