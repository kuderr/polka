//! Compact reads, complete page transfers and internal render snapshots share
//! one visibility policy. Only the complete mode returns editable scene data.
mod visibility;
mod window;

use super::{check_library, check_version, direction, identify, page, BoardRead};
use crate::{
    board,
    store::{clean, hash, MB},
};
use anyhow::{ensure, Context, Result};
use rusqlite::Connection;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::io::{BufWriter, Write};
use visibility::Visibility;

pub(super) struct View {
    pub file: Value,
    live: Visibility,
}

fn source(db: &Connection, id: i64) -> Result<(Value, Visibility)> {
    let file = identify(db, board::load(db, id)?)?;
    let live = Visibility::load(db, &file["scene"])?;
    Ok((file, live))
}

fn digest(file: &Value, scene: &Value, live: &Visibility) -> Result<String> {
    // Include generation, the complete visible scene, progress and current
    // live references. A card may be edited or trashed without a board save.
    let mut digest = Sha256::new();
    {
        let mut stream = BufWriter::new(&mut digest);
        serde_json::to_writer(
            &mut stream,
            &(
                &file["generation"],
                &file["id"],
                &file["version"],
                &file["name"],
                &file["scope"],
                scene,
                live,
            ),
        )?;
        stream.flush()?;
    }
    Ok(format!("{:x}", digest.finalize()))
}

impl View {
    fn load(db: &Connection, id: i64, projecting: bool) -> Result<Self> {
        let (mut file, live) = source(db, id)?;
        live.redact(&mut file["scene"], projecting)?;
        Ok(Self { file, live })
    }

    fn pins(&self) -> Vec<Value> {
        self.file["scene"]["pins"]
            .as_array()
            .into_iter()
            .flatten()
            .enumerate()
            .filter_map(|(index, pin)| {
                let tag = pin["tag"].as_i64()?;
                let (name, color) = self.live.tags.get(&tag)?;
                let color = pin["color"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .unwrap_or(color);
                Some(json!({"tag":tag,"name":name,"color":color,"number":index+1}))
            })
            .collect()
    }

    fn material(&self, db: &Connection, node: &Value, detail: bool) -> Result<Option<Value>> {
        let Some(id) = node["item"].as_i64().filter(|_| node["kind"] == "card") else {
            return Ok(None);
        };
        let version = self.live.cards.get(&id).context("Карточка не найдена")?;
        let mut fields = db.prepare_cached(
            "SELECT title,kind,CASE WHEN ?2 THEN substr(description,1,1800) END,
             CASE WHEN ?2 AND kind='note' THEN substr(body,1,400) END
             FROM items WHERE id=?1 AND trashed=0")?
            .query_row((id,detail), |r| {
                let mut fields = json!({"title":r.get::<_,String>(0)?,"material_kind":r.get::<_,String>(1)?,
                    "version":version,"item":id});
                if detail {
                    fields["description"] = json!(r.get::<_,String>(2)?);
                    fields["preview"] = json!(r.get::<_,Option<String>>(3)?.unwrap_or_default());
                }
                Ok(fields)
            })?;
        if !detail {
            fields["tag_ids"] = json!(crate::tags::live_ids(db, id)?);
        }
        Ok(Some(fields))
    }

    fn link_title(&self, node: &Value) -> Option<&str> {
        let board = node["link"]["board"].as_i64()?;
        self.live.boards.get(&board).map(|(name, _)| name.as_str())
    }

    pub(super) fn compact(&self, db: &Connection, node: &Value) -> Result<Value> {
        let mut block = json!({"id":node["id"],"kind":node["kind"],"x":node["x"],"y":node["y"],
            "width":node["w"],"height":node["h"],"tone":node["tone"]});
        for key in [
            "unavailable",
            "link_unavailable",
            "done",
            "link",
            "common",
            "tagIds",
        ] {
            if let Some(value) = node.get(key) {
                block[key] = value.clone();
            }
        }
        if node["unavailable"] == true || node["link_unavailable"] == true {
            return Ok(block);
        }
        if let Some(Value::Object(material)) = self.material(db, node, false)? {
            block
                .as_object_mut()
                .context("Нет данных доски")?
                .extend(material);
        } else if node["kind"] == "ink" {
            block["points"] = node["points"].clone();
        } else {
            block["text"] = json!(clean(node["text"].as_str().unwrap_or(""), 1000));
            if let Some(title) = self.link_title(node) {
                block["link_title"] = json!(title);
            }
        }
        Ok(block)
    }
}

// These are transfer receipts, not permissions. The caller must independently
// check the client's access, generation and board version inside the write.
fn receipt(digest: &str, offset: Option<usize>) -> String {
    let purpose = offset.map_or_else(|| "complete".to_string(), |n| format!("page/{n}"));
    hash(format!("polka/board/{purpose}/{digest}").as_bytes())
}

/// Keep the trusted source separate from the visible editing surface while
/// sharing a single board load and permission lookup in the write transaction.
pub(in crate::agents) struct BoardEdit {
    pub original: Value,
    pub visible: Value,
    live: Visibility,
}

impl BoardEdit {
    pub fn load(db: &Connection, id: i64) -> Result<Self> {
        let (original, live) = source(db, id)?;
        let mut visible = original["scene"].clone();
        live.redact(&mut visible, false)?;
        Ok(Self {
            original,
            visible,
            live,
        })
    }

    pub fn verify_complete(&self, read_token: &str) -> Result<()> {
        let digest = digest(&self.original, &self.visible, &self.live)?;
        ensure!(
            read_token == receipt(&digest, None),
            "Для замены прочитайте все страницы актуальной доски в полном режиме"
        );
        Ok(())
    }

    pub fn restore_protected(&self, proposed: &mut Value) -> Result<()> {
        visibility::restore_protected(&self.live, &self.original["scene"], proposed)
    }
}

pub(in crate::agents) fn board_page(db: &Connection, p: BoardRead) -> Result<Value> {
    check_library(db, p.generation.as_deref())?;
    let limit = page(p.limit, 40, 100);
    let mut view = if p.full {
        View::load(db, p.id, false)?
    } else {
        ensure!(
            p.cursor.is_none(),
            "Курсор доступен только при полном чтении доски"
        );
        View::window(db, p.id, None, p.offset, limit)?
    };
    check_version(db, "board", p.id, p.expected_version)?;
    let file = &view.file;
    let nodes = file["scene"]["nodes"].as_array().context("Нет блоков")?;
    let edges = file["scene"]["edges"].as_array().context("Нет связей")?;
    let block_count = file["block_count"]
        .as_u64()
        .map_or(nodes.len(), |n| n as usize);
    let link_count = file["link_count"]
        .as_u64()
        .map_or(edges.len(), |n| n as usize);
    let total = block_count.max(link_count);
    let mut result = json!({"id":file["id"],"name":file["name"],"scope":file["scope"],"version":file["version"],
        "generation":file["generation"],"library_id":file["library_id"],
        "block_count":block_count,"link_count":link_count,"offset":p.offset});
    if !p.full {
        let blocks = nodes
            .iter()
            .map(|n| view.compact(db, n))
            .collect::<Result<Vec<_>>>()?;
        let links:Vec<_>=edges.iter().map(|w| json!({
            "id":w["id"],"from":w["from"],"to":w["to"],"label":clean(w["text"].as_str().unwrap_or(""),200),
            "arrow":w["plain"]!=true,"tag_ids":w.get("tagIds").cloned().unwrap_or_else(||json!([]))
        })).collect();
        result["blocks"] = Value::Array(blocks);
        result["links"] = Value::Array(links);
        result["pins"] = Value::Array(view.pins());
        let next = p.offset.saturating_add(limit);
        result["next_offset"] = json!((next < total).then_some(next));
        return Ok(result);
    }

    let digest = digest(file, &file["scene"], &view.live)?;
    if p.offset == 0 {
        ensure!(p.cursor.is_none(), "Начните чтение без курсора");
    } else {
        ensure!(
            p.offset < total
                && p.generation.is_some()
                && p.expected_version.is_some()
                && p.cursor.as_deref() == Some(receipt(&digest, Some(p.offset)).as_str()),
            "Страница устарела или пропущена. Прочитайте доску с начала"
        );
    }

    // One offset advances both arrays, even when one has already ended.
    // Aim for 1 MiB. A single larger stroke remains atomic, bounded by the
    // board's 8 MiB storage limit. Never shorten text or coordinates.
    let mut next = p.offset;
    let mut size = 0;
    let mut materials = Vec::new();
    while next < total && next - p.offset < limit {
        let mut card = None;
        if let Some(node) = nodes.get(next) {
            size += serde_json::to_vec(node)?.len();
            if let Some(mut item) = view.material(db, node, false)? {
                item["node_id"] = node["id"].clone();
                size += serde_json::to_vec(&item)?.len();
                card = Some(item);
            }
        }
        if let Some(edge) = edges.get(next) {
            size += serde_json::to_vec(edge)?.len();
        }
        if size > MB && next > p.offset {
            break;
        }
        materials.extend(card);
        next += 1;
    }
    // Move the visible page out of the snapshot. A single hand-drawn stroke
    // can contain 200,000 points and should never need a second object tree.
    let mut scene = view.file["scene"].take();
    for key in ["nodes", "edges"] {
        let values = scene[key].as_array_mut().context("Нет данных доски")?;
        values.truncate(next);
        values.drain(..p.offset.min(values.len()));
    }
    result["scene"] = scene;
    result["materials"] = Value::Array(materials);
    result["next_offset"] = json!((next < total).then_some(next));
    if next < total {
        result["next_cursor"] = json!(receipt(&digest, Some(next)));
    } else {
        result["read_token"] = json!(receipt(&digest, None));
    }
    Ok(result)
}

fn flag_missing_anchors(db: &Connection, nodes: &mut [Value]) -> Result<()> {
    // At most one scan per distinct target board. Do not fetch any target
    // titles, text, files or links, and never follow a chain of boards.
    let mut missing: HashMap<i64, HashSet<String>> = HashMap::new();
    for node in nodes.iter() {
        if let (Some(board), Some(anchor)) = (
            node["link"]["board"].as_i64(),
            node["link"]["node"].as_str(),
        ) {
            if !anchor.is_empty() {
                missing.entry(board).or_default().insert(anchor.to_owned());
            }
        }
    }
    let mut query = db.prepare_cached(
        "SELECT n.value->>'$.id' FROM boards b, json_each(b.scene,'$.nodes') n
         WHERE b.id=? AND (n.value->>'$.kind'<>'card' OR EXISTS (
            SELECT 1 FROM items WHERE id=n.value->>'$.item' AND trashed=0))",
    )?;
    for (board, anchors) in &mut missing {
        let mut rows = query.query([board])?;
        while let Some(row) = rows.next()? {
            anchors.remove(row.get_ref(0)?.as_str()?);
            if anchors.is_empty() {
                break;
            }
        }
    }
    for node in nodes {
        if let (Some(board), Some(anchor)) = (
            node["link"]["board"].as_i64(),
            node["link"]["node"].as_str(),
        ) {
            if missing.get(&board).is_some_and(|ids| ids.contains(anchor)) {
                node["node_missing"] = json!(true);
            }
        }
    }
    Ok(())
}

pub(in crate::agents) fn board_snapshot(
    db: &Connection,
    id: i64,
    tag_id: Option<i64>,
) -> Result<Value> {
    let mut view = View::load(db, id, true)?;
    let pins = view.pins();
    let mut scene = view.file["scene"].take();
    scene["pins"] = Value::Array(pins);
    // Resolve only direct memberships before projection. In a narrow
    // direction, avoid loading previews from the other branches entirely.
    for node in scene["nodes"].as_array_mut().context("Нет блоков")? {
        if let Some(item) = node["item"].as_i64().filter(|_| node["kind"] == "card") {
            node["tag_ids"] = json!(crate::tags::live_ids(db, item)?);
        }
    }
    direction::project(&mut scene, tag_id)?;
    let nodes = scene["nodes"].as_array_mut().context("Нет блоков")?;
    for node in nodes.iter_mut() {
        if node["unavailable"] == true || node["link_unavailable"] == true {
            let placeholder = node.as_object_mut().context("Нет данных доски")?;
            placeholder.remove("common");
            placeholder.remove("tagIds");
            continue;
        }
        if let Some(Value::Object(card)) = view.material(db, node, true)? {
            node.as_object_mut()
                .context("Некорректный элемент доски")?
                .extend(card);
        }
        if let Some(title) = view.link_title(node) {
            node["link_title"] = json!(title);
        }
    }
    flag_missing_anchors(db, nodes)?;
    view.file["scene"] = scene;
    Ok(view.file)
}
