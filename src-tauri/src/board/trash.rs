//! Removed boards keep their IDs and progress outside the active boards'
//! name constraint, reverse index and cascading foreign keys.
use super::{available_name, completed, save_progress, Request, CONFLICT};
use anyhow::{ensure, Context, Result};
use rusqlite::{params, Transaction};
use serde_json::{json, Value};

pub(super) fn change(db: &Transaction<'_>, r: &Request, next: i64) -> Result<Value> {
    ensure!(r.id > 0 && r.version > 0, CONFLICT);
    let mut result = json!({"ok":true, "id":r.id, "version":next});
    if matches!(r.op.as_str(), "deleteBoard" | "trashBoard") {
        // The active row owns both board_done and board_cards. Copy the
        // marks before removing it, in the same transaction as the scene.
        let marks = serde_json::to_string(&completed(db, r.id)?)?;
        ensure!(
            db.execute(
                "INSERT INTO board_trash(id,scope,name,version,scene,done)
                 SELECT id,scope,name,?,scene,? FROM boards WHERE id=? AND version=?",
                params![next, marks, r.id, r.version],
            )? == 1,
            CONFLICT
        );
        ensure!(
            db.execute(
                "DELETE FROM boards WHERE id=? AND version=?",
                [r.id, r.version]
            )? == 1,
            CONFLICT
        );
        return Ok(result);
    }

    if r.op == "restoreBoard" {
        // Current writers move removed boards with their parent folder.
        // An older writer can delete a folder without updating board_trash.
        let (scope, original, marks): (i64, String, String) = db
            .query_row(
                "SELECT CASE WHEN scope>0 AND NOT EXISTS(SELECT 1 FROM folders WHERE id=scope)
                             THEN 0 ELSE scope END,name,done
                 FROM board_trash WHERE id=? AND version=?",
                [r.id, r.version],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .context(CONFLICT)?;
        let name = available_name(db, scope, &original, |n| format!(" ({n})"))?;
        ensure!(
            db.execute(
                "INSERT INTO boards(id,scope,name,version,scene)
                 SELECT id,?,?,?,scene FROM board_trash WHERE id=? AND version=?",
                params![scope, name, next, r.id, r.version],
            )? == 1,
            CONFLICT
        );
        save_progress(db, r.id, &serde_json::from_str::<Vec<i64>>(&marks)?)?;
        result["scope"] = json!(scope);
        result["name"] = json!(name);
    } else {
        ensure!(r.op == "purgeBoard", "Неизвестная операция с доской");
    }
    ensure!(
        db.execute(
            "DELETE FROM board_trash WHERE id=? AND version=?",
            [r.id, r.version],
        )? == 1,
        CONFLICT
    );
    if r.op == "purgeBoard" {
        super::purge::board(db, r.id)?;
    }
    Ok(result)
}

// An archive can contain only removed boards, or the largest ID can be
// among them. Reserve that ID even if boards has never had a row here.
pub(super) fn reserve_ids(db: &Transaction<'_>, highest: i64) -> Result<()> {
    if highest > 0
        && db.execute(
            "UPDATE sqlite_sequence SET seq=max(seq,?) WHERE name='boards'",
            [highest],
        )? == 0
    {
        db.execute(
            "INSERT INTO sqlite_sequence(name,seq) VALUES('boards',?)",
            [highest],
        )?;
    }
    Ok(())
}
