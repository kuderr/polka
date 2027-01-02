//! Device-local recovery snapshots. They never enter a library archive. Keep
//! the board's current name and location when recovering a previous graph.
use super::{completed, with_marks, MB};
use anyhow::{Context, Result};
use rusqlite::{params, Connection};
use serde_json::{json, Value};

const COUNT: i64 = 20;
const BYTES: i64 = 32 * MB as i64;
// Restrict text copies independently: even a board containing 3,000 long
// notes always has room for its previous layout in the recovery budget.
const CARD_BYTES: i64 = 2 * MB as i64;

pub(super) fn migrate(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS board_history(
            board INTEGER NOT NULL, version INTEGER NOT NULL, scene TEXT NOT NULL, done TEXT NOT NULL,
            PRIMARY KEY(board,version)) WITHOUT ROWID;
         CREATE TABLE IF NOT EXISTS board_points(
             board INTEGER NOT NULL, version INTEGER NOT NULL, saved INTEGER NOT NULL,
             label TEXT NOT NULL, reason TEXT NOT NULL, card_bytes INTEGER NOT NULL,
             PRIMARY KEY(board,version),
             FOREIGN KEY(board,version) REFERENCES board_history(board,version) ON DELETE CASCADE
         ) WITHOUT ROWID;
         CREATE TABLE IF NOT EXISTS board_point_text(
             board INTEGER NOT NULL, version INTEGER NOT NULL,
             item INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
             title TEXT NOT NULL, body TEXT NOT NULL,
             PRIMARY KEY(board,version,item),
             FOREIGN KEY(board,version) REFERENCES board_points(board,version) ON DELETE CASCADE
         ) WITHOUT ROWID;
         CREATE INDEX IF NOT EXISTS board_point_item ON board_point_text(item);",
    )?;
    Ok(())
}

/// Call inside the same transaction, before replacing the scene or its marks.
/// No FK to boards: a board's history must survive moving it to board_trash.
pub(crate) fn remember(db: &Connection, id: i64) -> Result<()> {
    capture(db, id, "auto", "")
}

pub(super) fn capture(db: &Connection, id: i64, reason: &str, label: &str) -> Result<()> {
    let marks = serde_json::to_string(&completed(db, id)?)?;
    db.execute(
        "INSERT INTO board_history(board,version,scene,done)
            SELECT id,version,scene,? FROM boards WHERE id=?",
        params![marks, id],
    )?;
    // Keep board_history's four-column layout and keys unchanged. Older
    // writers can continue inserting and pruning rows; their snapshots
    // simply lack a label and card text. Do not select large bodies before
    // the byte window has selected the bounded set of cards.
    db.execute(
        "INSERT INTO board_points(board,version,saved,label,reason,card_bytes)
         SELECT id,version,?,?,?,0 FROM boards WHERE id=?",
        params![super::now(), label, reason, id],
    )?;
    db.execute(
        "WITH candidates AS (
             SELECT i.id, sum(octet_length(i.title)+octet_length(i.body))
                    OVER (ORDER BY i.id) AS bytes
             FROM board_cards c JOIN items i ON i.id=c.item
             WHERE c.board=?1 AND i.trashed=0
         )
         INSERT INTO board_point_text(board,version,item,title,body)
         SELECT b.id,b.version,i.id,i.title,i.body FROM boards b, candidates c
         JOIN items i ON i.id=c.id WHERE b.id=?1 AND c.bytes<=?2",
        params![id, CARD_BYTES],
    )?;
    db.execute(
        "UPDATE board_points SET card_bytes=coalesce((
           SELECT sum(octet_length(title)+octet_length(body)) FROM board_point_text
           WHERE board=?1 AND version=board_points.version
         ),0)
         WHERE board=?1 AND version=(SELECT version FROM boards WHERE id=?1)",
        [id],
    )?;
    trim_history(db, id)
}

pub(crate) fn trim_history(db: &Connection, id: i64) -> Result<()> {
    trim(db, id, BYTES)
}

fn trim(db: &Connection, id: i64, budget: i64) -> Result<()> {
    // Always retain the immediate predecessor, then named versions, the
    // state before a restore or deletion, and one point per five-minute
    // group. Spare space keeps intermediate steps accessible (including MCP).
    // If a card is purged its bytes remain a conservative upper bound.
    db.execute(
        "WITH points AS (
            SELECT h.version,octet_length(h.scene)+octet_length(h.done)+coalesce(p.card_bytes,0) AS size,
                   CASE WHEN h.version=max(h.version) OVER () THEN 0
                        WHEN p.label<>'' THEN 1
                        WHEN p.reason IN ('delete','restore') THEN 2
                        WHEN p.reason='auto' AND row_number() OVER (
                            PARTITION BY p.reason,p.saved/300000 ORDER BY h.version DESC
                        )=1 THEN 3
                        ELSE 4 END AS priority
            FROM board_history h LEFT JOIN board_points p USING(board,version)
            WHERE h.board=?1
         ), ranked AS (
            SELECT version, row_number() OVER keep AS position,
                   sum(size) OVER keep AS bytes
            FROM points WINDOW keep AS (ORDER BY priority,version DESC)
         )
         DELETE FROM board_history WHERE board=?1 AND version IN (
            SELECT version FROM ranked WHERE position>?2 OR bytes>?3
         )",
        params![id, COUNT, budget],
    )?;
    Ok(())
}

#[test]
fn history_budget_counts_utf8_bytes_and_completion_marks_per_board() -> Result<()> {
    let db = Connection::open_in_memory()?;
    db.execute_batch("CREATE TABLE items(id INTEGER PRIMARY KEY)")?;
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
