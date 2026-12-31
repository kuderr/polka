//! Derived on demand: no reverse edges or scene/version writes.
use anyhow::{ensure, Result};
use rusqlite::{params, Connection};
use serde_json::{json, Value};

// SQLite scans the stored live scenes. The response is bounded, not the scan;
// a count and a sorted page each walk matching JSON without returning scene bytes.
const SOURCES: &str = "FROM boards b, json_each(b.scene,'$.nodes') n
    WHERE n.value ->> '$.kind'='note' AND n.value ->> '$.link.board'=?1";

pub(crate) fn backlinks(
    db: &Connection,
    id: i64,
    offset: u32,
    limit: Option<u32>,
) -> Result<Value> {
    ensure!(
        db.query_row(
            "SELECT EXISTS(SELECT 1 FROM boards WHERE id=?)",
            [id],
            |r| r.get::<_, bool>(0)
        )?,
        "Доска не найдена"
    );
    let limit = limit.unwrap_or(60).clamp(1, 100);
    let total: i64 = db.query_row(&format!("SELECT count(*) {SOURCES}"), [id], |r| r.get(0))?;
    let mut query = db.prepare_cached(&format!(
        "SELECT b.id, n.value ->> '$.id', n.value ->> '$.link.node',
         substr(coalesce(n.value ->> '$.text',''),1,200) {SOURCES}
         ORDER BY b.id, n.value ->> '$.id' COLLATE BINARY LIMIT ?2 OFFSET ?3"
    ))?;
    let links = query.query_map(params![id, limit, offset], |row| {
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
