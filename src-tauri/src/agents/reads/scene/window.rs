//! Compact reads need at most one page of nodes. Let SQLite select those
//! entries before creating Rust objects, especially on boards with long
//! notes and large ink paths. A complete replacement still uses board::load.
use super::{identify, View, Visibility};
use anyhow::{Context, Result};
use rusqlite::Connection;
use serde_json::{json, Value};

impl View {
    pub(in crate::agents::reads) fn window(
        db: &Connection,
        board: i64,
        occurrence: Option<(i64, Option<&str>)>,
        offset: usize,
        limit: usize,
    ) -> Result<Self> {
        let start = i64::try_from(offset).context("Неверное смещение")?;
        let length = limit as i64;
        let mut file = db
            .prepare_cached(
                "SELECT name,scope,version,json_array_length(scene,'$.nodes'),
                    json_array_length(scene,'$.edges'),scene->'$.pins'
             FROM boards WHERE id=?",
            )?
            .query_row([board], |r| {
                Ok(json!({
                    "id":board,"name":r.get::<_,String>(0)?,"scope":r.get::<_,i64>(1)?,
                    "version":r.get::<_,i64>(2)?,"block_count":r.get::<_,i64>(3)?,
                    "link_count":r.get::<_,i64>(4)?,"pins":r.get::<_,Option<String>>(5)?
                }))
            })
            .context("Доска не найдена")?;
        let mut scene = json!({});
        if let Some(pins) = file["pins"].as_str() {
            scene["pins"] = serde_json::from_str(pins)?;
        }
        let anchor = if let Some((material, node)) = occurrence {
            let key: String = db
                .prepare_cached(
                    "SELECT n.value->>'$.id' FROM boards b, json_each(b.scene,'$.nodes') n
                 WHERE b.id=?1 AND n.value->>'$.kind'='card' AND n.value->>'$.item'=?2
                 AND (?3 IS NULL OR n.value->>'$.id'=?3)",
                )?
                .query_row((board, material, node), |r| r.get(0))
                .context("Выбранный блок больше не ссылается на эту карточку")?;
            file["anchor"] = json!(key);
            Some(key)
        } else {
            None
        };

        // Filter before OFFSET. A matching connector can occur on a much
        // later board page even if this is the first hop around the anchor.
        let mut wires = db.prepare_cached(
            "SELECT w.value FROM boards b, json_each(b.scene,'$.edges') w
             WHERE b.id=?1 AND (?2 IS NULL OR w.value->>'$.from'=?2 OR w.value->>'$.to'=?2)
             ORDER BY w.key LIMIT ?3 OFFSET ?4",
        )?;
        let mut rows = wires.query((board, anchor.as_deref(), length, start))?;
        let mut edges = Vec::new();
        let mut adjacent = Vec::new();
        while let Some(row) = rows.next()? {
            let edge: Value = serde_json::from_str(row.get_ref(0)?.as_str()?)?;
            if let Some(key) = &anchor {
                let other = if edge["from"] == *key { "to" } else { "from" };
                adjacent.push(edge[other].clone());
            }
            edges.push(edge);
        }
        scene["edges"] = Value::Array(edges);

        let neighbors = anchor
            .map(|_| serde_json::to_string(&adjacent))
            .transpose()?;
        let mut blocks=db.prepare_cached(
            "SELECT CASE WHEN n.value->>'$.kind'='ink'
                  THEN json_set(n.value,'$.points',json_array_length(n.value,'$.points'))
                  ELSE n.value END,
                  EXISTS(SELECT 1 FROM board_done d WHERE d.board=b.id AND d.item=n.value->>'$.item')
             FROM boards b, json_each(b.scene,'$.nodes') n WHERE b.id=?1 AND
                CASE WHEN ?2 IS NULL THEN n.key>=?3 AND n.key<?4
                     ELSE n.value->>'$.id' IN (SELECT value FROM json_each(?2)) END
             ORDER BY n.key")?;
        let mut rows = blocks.query((board, neighbors, start, start.saturating_add(length)))?;
        let mut nodes = Vec::new();
        while let Some(row) = rows.next()? {
            let mut node: Value = serde_json::from_str(row.get_ref(0)?.as_str()?)?;
            if row.get::<_, bool>(1)? {
                node["done"] = json!(true);
            }
            nodes.push(node);
        }
        scene["nodes"] = Value::Array(nodes);
        let live = Visibility::load(db, &scene)?;
        live.redact(&mut scene, false)?;
        file["scene"] = scene;
        Ok(Self {
            file: identify(db, file)?,
            live,
        })
    }
}
