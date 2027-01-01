//! Answer questions about one occurrence of a material. Spatial proximity and
//! URLs in a note do not imply a graph connection.
use super::{check_version, page, scene::View, MaterialRead};
use anyhow::{ensure, Context, Result};
use rusqlite::Connection;
use serde_json::{json, Value};
use std::collections::HashMap;

pub(in crate::agents) fn material_context(
    db: &Connection,
    p: &MaterialRead,
    uses: &Value,
) -> Result<Value> {
    ensure!(
        p.board_id.is_some() || p.node_id.is_none() && p.board_version.is_none(),
        "Укажите доску для выбранного блока или версии"
    );
    let offset = p.context_offset;
    let limit = page(p.context_limit, 40, 100);
    let next = offset.saturating_add(limit);
    let ids = uses["boards"].as_array().context("Нет данных доски")?;
    let mut more = ids.len() > next;
    let mut boards = Vec::new();
    let mut board_query =
        db.prepare_cached("SELECT id,name,scope,version FROM boards WHERE id=?")?;
    for id in ids.iter().skip(offset).take(limit) {
        boards.push(
            board_query.query_row([id.as_i64().context("Нет ID")?], |r| {
                Ok(json!({
                    "id":r.get::<_,i64>(0)?,"name":r.get::<_,String>(1)?,
                    "scope":r.get::<_,i64>(2)?,"version":r.get::<_,i64>(3)?
                }))
            })?,
        );
    }

    let mut lists = db
        .prepare_cached(
            "SELECT p.id,p.name,s.position,s.done FROM steps s JOIN plans p ON p.id=s.plan
         WHERE s.item=? ORDER BY s.plan LIMIT ? OFFSET ?",
        )?
        .query_map(
            (
                p.id,
                (limit + 1) as i64,
                i64::try_from(offset).context("Неверное смещение")?,
            ),
            |r| {
                Ok(json!({"id":r.get::<_,i64>(0)?,"name":r.get::<_,String>(1)?,
                "position":r.get::<_,i64>(2)?,"done":r.get::<_,bool>(3)?}))
            },
        )?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    more |= lists.len() > limit;
    lists.truncate(limit);
    for list in &mut lists {
        list["version"] = json!(crate::store::entity_version(
            db,
            "study_list",
            list["id"].as_i64().context("Нет ID")?
        )?);
    }

    let mut context = json!({"boards":boards,"study_lists":lists,"ambiguous":p.board_id.is_none() && ids.len()>1,
        "connections":[]});
    let target = p.board_id.or_else(|| {
        if ids.len() == 1 {
            ids[0].as_i64()
        } else {
            None
        }
    });
    if let Some(board) = target {
        ensure!(
            ids.iter().any(|id| id == board),
            "Карточки нет на выбранной доске"
        );
        check_version(db, "board", board, p.board_version)?;
        let view = View::window(
            db,
            board,
            Some((p.id, p.node_id.as_deref())),
            offset,
            limit + 1,
        )?;
        let nodes = view.file["scene"]["nodes"]
            .as_array()
            .context("Нет блоков")?;
        let edges = view.file["scene"]["edges"]
            .as_array()
            .context("Нет связей")?;
        let anchor = view.file["anchor"].as_str().context("Нет ID")?;
        let lookup: HashMap<_, _> = nodes
            .iter()
            .filter_map(|node| Some((node["id"].as_str()?, node)))
            .collect();
        context["board_id"] = json!(board);
        context["board_name"] = view.file["name"].clone();
        context["board_version"] = view.file["version"].clone();
        context["node_id"] = json!(anchor);
        let mut connections = Vec::new();
        for edge in edges {
            if connections.len() == limit {
                more = true;
                break;
            }
            let outgoing = edge["from"] == anchor;
            let direction = if edge["plain"] == true {
                "undirected"
            } else if outgoing {
                "outgoing"
            } else {
                "incoming"
            };
            let neighbor = edge[if outgoing { "to" } else { "from" }]
                .as_str()
                .and_then(|id| lookup.get(id))
                .context("Соседний блок недоступен")?;
            connections.push(
                json!({"board_id":board,"node_id":anchor,"edge_id":edge["id"],
                "from":edge["from"],"to":edge["to"],"direction":direction,"label":edge["text"],
                "neighbor":view.compact(db,neighbor)?}),
            );
        }
        context["connections"] = Value::Array(connections);
    }
    context["next_offset"] = json!(more.then_some(next));
    Ok(context)
}
