//! Permanent removal must also clean local recovery copies. A dangling block
//! anchor on a live board is harmless, a link to a purged board is not.
use super::{bump, Scene};
use anyhow::Result;
use rusqlite::{params, Connection};
use std::collections::HashSet;

pub(super) fn items(db: &Connection, ids: &HashSet<i64>) -> Result<()> {
    rewrite(db, "\"card\"", |scene| {
        let removed: HashSet<_> = scene
            .nodes
            .iter()
            .filter(|n| ids.contains(&n.item))
            .map(|n| n.id.clone())
            .collect();
        if removed.is_empty() {
            return false;
        }
        scene.nodes.retain(|n| !removed.contains(&n.id));
        scene
            .edges
            .retain(|e| !removed.contains(&e.from) && !removed.contains(&e.to));
        true
    })
}

pub(super) fn board(db: &Connection, id: i64) -> Result<()> {
    db.execute("DELETE FROM board_history WHERE board=?", [id])?;
    rewrite(db, "\"link\"", |scene| {
        let mut changed = false;
        for node in &mut scene.nodes {
            if node.link.as_ref().is_some_and(|l| l.board == id) {
                node.link = None;
                changed = true;
            }
        }
        changed
    })
}

// Keep one potentially large scene in memory at a time. Never snapshot the old
// version here, or the next restore could bring back a permanently removed ID.
fn rewrite(db: &Connection, needle: &str, mut edit: impl FnMut(&mut Scene) -> bool) -> Result<()> {
    for (table, key, read) in [
        (
            "boards",
            "id",
            "SELECT scene,NULL FROM boards WHERE id=? AND version=?",
        ),
        (
            "board_trash",
            "id",
            "SELECT scene,done FROM board_trash WHERE id=? AND version=?",
        ),
        (
            "board_history",
            "board",
            "SELECT scene,done FROM board_history WHERE board=? AND version=?",
        ),
    ] {
        let rows = db
            .prepare(&format!(
                "SELECT {key},version FROM {table} WHERE instr(scene,?)"
            ))?
            .query_map([needle], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut query = db.prepare_cached(read)?;
        for (id, version) in rows {
            let (body, marks): (String, Option<String>) =
                query.query_row([id, version], |r| Ok((r.get(0)?, r.get(1)?)))?;
            let mut scene = Scene::from_storage(&body)?;
            if !edit(&mut scene) {
                continue;
            }
            let body = scene.encode()?;
            if let Some(marks) = marks {
                let mut done: Vec<i64> = serde_json::from_str(&marks)?;
                let valid: HashSet<_> = scene.nodes.iter().map(|n| n.item).collect();
                done.retain(|item| valid.contains(item));
                let marks = serde_json::to_string(&done)?;
                if table == "board_history" {
                    db.execute(
                        "UPDATE board_history SET scene=?,done=? WHERE board=? AND version=?",
                        params![body, marks, id, version],
                    )?;
                } else {
                    db.execute(
                        "UPDATE board_trash SET version=?,scene=?,done=? WHERE id=?",
                        params![bump(version)?, body, marks, id],
                    )?;
                }
            } else {
                db.execute(
                    "UPDATE boards SET version=?,scene=? WHERE id=?",
                    params![bump(version)?, body, id],
                )?;
            }
        }
    }
    Ok(())
}
