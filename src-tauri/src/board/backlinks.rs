//! Derived on demand: no reverse edges or scene/version writes.
use crate::store::Request;
use anyhow::{ensure, Result};
use rusqlite::{params, Connection};
use serde_json::{json, Map, Value};

// SQLite scans stored live scenes without returning scene bytes. Counts are
// grouped in one pass for the whole board, never one lookup per rendered node.
const SOURCES: &str = "FROM boards b, json_each(b.scene,'$.nodes') n
    WHERE n.value ->> '$.kind'='note' AND n.value ->> '$.link.board'=?1";

pub(crate) fn backlinks(db: &Connection, req: &Request) -> Result<Value> {
    let id = req.id;
    ensure!(
        db.query_row(
            "SELECT EXISTS(SELECT 1 FROM boards WHERE id=?)",
            [id],
            |r| r.get::<_, bool>(0)
        )?,
        "Доска не найдена"
    );
    ensure!(
        matches!(req.mode.as_str(), "" | "counts"),
        "Проверьте ссылку на доску или блок"
    );
    if req.mode == "counts" {
        let mut query = db.prepare_cached(&format!(
            "SELECT n.value ->> '$.link.node', count(*) {SOURCES}
             AND n.value ->> '$.link.node' IN (
                 SELECT target.value ->> '$.id' FROM boards destination,
                 json_each(destination.scene,'$.nodes') target WHERE destination.id=?1
             )
             GROUP BY n.value ->> '$.link.node' COLLATE BINARY"
        ))?;
        let counts = query
            .query_map([id], |row| {
                Ok((row.get::<_, String>(0)?, json!(row.get::<_, i64>(1)?)))
            })?
            .collect::<rusqlite::Result<Map<_, _>>>()?;
        return Ok(json!({"counts":counts}));
    }
    // Apply the exact-block filter before both counting and pagination.
    // No node means all incoming links, including whole-board destinations.
    let sources =
        format!("{SOURCES} AND (?2 IS NULL OR n.value ->> '$.link.node'=?2 COLLATE BINARY)");
    let limit = req.limit.unwrap_or(60).clamp(1, 100);
    let offset = req.offset;
    let total: i64 = db.query_row(
        &format!("SELECT count(*) {sources}"),
        params![id, req.node],
        |r| r.get(0),
    )?;
    let mut query = db.prepare_cached(&format!(
        "SELECT b.id, n.value ->> '$.id', n.value ->> '$.link.node',
         substr(coalesce(n.value ->> '$.text',''),1,200) {sources}
         ORDER BY b.id, n.value ->> '$.id' COLLATE BINARY LIMIT ?3 OFFSET ?4"
    ))?;
    let links = query.query_map(params![id, req.node, limit, offset], |row| {
        let text: String = row.get(3)?;
        let mut link = json!({
            "board": row.get::<_, i64>(0)?,
            "node": row.get::<_, String>(1)?,
            "text": text.chars().map(|c| if c.is_control() { ' ' } else { c }).collect::<String>()
        });
        if let Some(target) = row.get::<_, Option<String>>(2)? {
            link["target"] = json!(target);
        }
        Ok(link)
    })?.collect::<rusqlite::Result<Vec<_>>>()?;
    let next = i64::from(offset) + links.len() as i64;
    let mut out = json!({"links":links,"total":total,"offset":offset});
    if next < total {
        out["next"] = json!(next);
    }
    Ok(out)
}

#[cfg(test)]
mod tests;
