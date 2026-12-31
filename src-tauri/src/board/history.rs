//! Device-local recovery snapshots. They never enter a library archive. Keep
//! the board's current name and location when recovering a previous graph.
use super::{completed, with_marks, MB};
use anyhow::{Context, Result};
use rusqlite::{params, Connection};
use serde_json::{json, Value};

const COUNT: i64 = 20;
const BYTES: i64 = 32 * MB as i64;

pub(super) fn migrate(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS board_history(
            board INTEGER NOT NULL, version INTEGER NOT NULL, scene TEXT NOT NULL, done TEXT NOT NULL,
            PRIMARY KEY(board,version)) WITHOUT ROWID;",
    )?;
    Ok(())
}

/// Call inside the same transaction, before replacing the scene or its marks.
/// No FK to boards: a board's history must survive moving it to board_trash.
pub(crate) fn remember(db: &Connection, id: i64) -> Result<()> {
    let marks = serde_json::to_string(&completed(db, id)?)?;
    db.execute(
        "INSERT INTO board_history(board,version,scene,done)
            SELECT id,version,scene,? FROM boards WHERE id=?",
        params![marks, id],
    )?;
    trim_history(db, id)
}

pub(crate) fn trim_history(db: &Connection, id: i64) -> Result<()> {
    trim(db, id, BYTES)
}

fn trim(db: &Connection, id: i64, budget: i64) -> Result<()> {
    // SQLite can compute octet_length on a stored column without reading its
    // contents. Keep the newest prefix only, regardless of compressed size.
    db.execute(
        "DELETE FROM board_history WHERE board=?1 AND version IN (
            SELECT version FROM (
                SELECT version, row_number() OVER newest AS position,
                       sum(octet_length(scene)+octet_length(done)) OVER newest AS bytes
                FROM board_history WHERE board=?1 WINDOW newest AS (ORDER BY version DESC)
            ) WHERE position>?2 OR bytes>?3
        )",
        params![id, COUNT, budget],
    )?;
    Ok(())
}

#[test]
fn history_budget_counts_utf8_bytes_and_completion_marks_per_board() -> Result<()> {
    let db = Connection::open_in_memory()?;
    migrate(&db)?;
    // Five UTF-8 bytes for the JSON string and three more for the marks.
    for (board, version) in [(1, 10), (1, 11), (1, 12), (2, 1)] {
        db.execute(
            "INSERT INTO board_history VALUES(?,?,?,?)",
            params![board, version, "\"字\"", "[1]"],
        )?;
    }
    trim(&db, 1, 15)?;
    let rows = db
        .prepare("SELECT board,version FROM board_history ORDER BY board,version")?
        .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    assert_eq!(rows, [(1, 12), (2, 1)]);
    Ok(())
}

pub(crate) fn versions(db: &Connection, id: i64) -> Result<Value> {
    let version: i64 = db
        .query_row("SELECT version FROM boards WHERE id=?", [id], |r| r.get(0))
        .context("Доска не найдена")?;
    let mut q = db.prepare_cached(
        "SELECT version,json_array_length(scene,'$.nodes'),json_array_length(scene,'$.edges')
         FROM board_history WHERE board=? ORDER BY version DESC",
    )?;
    let versions = q.query_map([id], |r| Ok(json!({
        "version":r.get::<_,i64>(0)?, "node_count":r.get::<_,i64>(1)?, "edge_count":r.get::<_,i64>(2)?
    })))?.collect::<rusqlite::Result<Vec<Value>>>()?;
    Ok(json!({"id":id,"version": version,"versions":versions}))
}

pub(crate) fn historical_scene(db: &Connection, id: i64, version: i64) -> Result<Value> {
    let (body, marks): (String, String) = db
        .query_row(
            "SELECT scene,done FROM board_history WHERE board=? AND version=?",
            [id, version],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .context("Версия доски не найдена")?;
    let mut scene = serde_json::from_str(&body)?;
    with_marks(&mut scene, &serde_json::from_str::<Vec<i64>>(&marks)?)?;
    Ok(scene)
}
