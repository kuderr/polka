//! Produce the same permission-filtered graph for all MCP board operations.
//! Protected references are restored only against the original version in
//! the write transaction, never from IDs supplied by an agent.
use anyhow::{ensure, Context, Result};
use rusqlite::Connection;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};

#[derive(Serialize)]
pub(super) struct Visibility {
    pub cards: BTreeMap<i64, i64>,
    pub tags: BTreeMap<i64, (String, String)>,
    pub boards: BTreeMap<i64, (String, i64)>,
}

fn tag_id(val: &Value) -> Option<i64> {
    val.as_i64().or_else(|| val["tag"].as_i64())
}

fn values<'a>(object: &'a Value, key: &str) -> &'a [Value] {
    object[key]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
}

impl Visibility {
    pub(super) fn load(db: &Connection, scene: &Value) -> Result<Self> {
        // Only look up cards present in this read. A compact page or a
        // single hop can be much smaller than the complete board.
        let nodes = values(scene, "nodes");
        let ids: Vec<_> = nodes
            .iter()
            .filter(|n| n["kind"] == "card")
            .filter_map(|n| n["item"].as_i64())
            .collect();
        let cards = db
            .prepare_cached(
                "SELECT i.id,coalesce(v.version,1) FROM items i
             LEFT JOIN entity_versions v ON v.kind='material' AND v.id=i.id
             WHERE i.id IN (SELECT value FROM json_each(?)) AND i.trashed=0",
            )?
            .query_map([serde_json::to_string(&ids)?], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })?
            .collect::<rusqlite::Result<_>>()?;

        let board_ids: HashSet<_> = nodes
            .iter()
            .filter_map(|n| n["link"]["board"].as_i64())
            .collect();
        let boards = db
            .prepare_cached(
                "SELECT id,name,version FROM boards WHERE id IN (SELECT value FROM json_each(?))",
            )?
            .query_map([serde_json::to_string(&board_ids)?], |r| {
                Ok((r.get(0)?, (r.get(1)?, r.get(2)?)))
            })?
            .collect::<rusqlite::Result<_>>()?;

        let tag_ids: HashSet<_> = nodes
            .iter()
            .chain(values(scene, "edges"))
            .flat_map(|obj| values(obj, "tagIds"))
            .chain(values(scene, "pins"))
            .filter_map(tag_id)
            .collect();
        let tags = db.prepare_cached(
            "SELECT id,name,color FROM tags WHERE trashed=0 AND id IN (SELECT value FROM json_each(?))")?
            .query_map([serde_json::to_string(&tag_ids)?], |r| Ok((r.get(0)?,(r.get(1)?,r.get(2)?))))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(Self {
            cards,
            boards,
            tags,
        })
    }

    fn placeholder(&self, node: &Value) -> Option<Value> {
        let marker = if node["kind"] == "card"
            && !node["item"]
                .as_i64()
                .is_some_and(|id| self.cards.contains_key(&id))
        {
            "unavailable"
        } else if node.get("link").is_some()
            && !node["link"]["board"]
                .as_i64()
                .is_some_and(|id| self.boards.contains_key(&id))
        {
            "link_unavailable"
        } else {
            return None;
        };
        let mut placeholder = json!({"id":node["id"],"kind":node["kind"],
            "x":node["x"],"y":node["y"],"w":node["w"],"h":node["h"]});
        placeholder[marker] = json!(true);
        Some(placeholder)
    }

    fn visible(&self, value: &Value) -> bool {
        tag_id(value).is_some_and(|tag| self.tags.contains_key(&tag))
    }

    fn redact_tags(&self, object: &mut Value, key: &str) {
        if let Some(tags) = object.get_mut(key).and_then(Value::as_array_mut) {
            tags.retain(|tag| self.visible(tag));
            if tags.is_empty() {
                object.as_object_mut().unwrap().remove(key);
            }
        }
    }

    pub(super) fn redact(&self, scene: &mut Value, projecting: bool) -> Result<()> {
        self.redact_tags(scene, "pins");
        for key in ["nodes", "edges"] {
            for object in scene[key].as_array_mut().context("Нет данных доски")? {
                if let Some(mut placeholder) = self.placeholder(object) {
                    // Local board assignments can place the placeholder on a
                    // direction. Do not retain any inherited material tags.
                    if projecting {
                        for key in ["tagIds", "common"] {
                            if let Some(value) = object.get_mut(key) {
                                placeholder[key] = value.take();
                            }
                        }
                    }
                    *object = placeholder;
                }
                self.redact_tags(object, "tagIds");
            }
        }
        Ok(())
    }

    fn restore_tags(&self, original: &Value, proposed: &mut Value, key: &str) -> Result<()> {
        for (index, tag) in values(original, key).iter().enumerate() {
            if self.visible(tag) {
                continue;
            }
            let tags = proposed
                .as_object_mut()
                .context("Некорректный элемент доски")?
                .entry(key)
                .or_insert_with(|| json!([]))
                .as_array_mut()
                .context("Неверные теги доски")?;
            ensure!(
                !tags.iter().any(|entry| tag_id(entry) == tag_id(tag)),
                "Недоступный тег"
            );
            tags.insert(index.min(tags.len()), tag.clone());
        }
        Ok(())
    }
}

fn unchanged_placeholder(expected: &Value, actual: &Value) -> bool {
    let (Some(a), Some(b)) = (expected.as_object(), actual.as_object()) else {
        return false;
    };
    // JS clients serialize 1.0 as 1. Accept either spelling for coordinates.
    a.len() == b.len()
        && a.iter().all(|(key, value)| {
            if matches!(key.as_str(), "x" | "y" | "w" | "h") {
                actual[key].as_f64() == value.as_f64()
            } else {
                &actual[key] == value
            }
        })
}

pub(super) fn restore_protected(
    live: &Visibility,
    source: &Value,
    proposed: &mut Value,
) -> Result<()> {
    ensure!(proposed.is_object(), "Нет данных доски");
    live.restore_tags(source, proposed, "pins")?;
    for key in ["nodes", "edges"] {
        let old: HashMap<_, _> = values(source, key)
            .iter()
            .filter_map(|obj| Some((obj["id"].as_str()?, obj)))
            .collect();
        let mut protected: HashSet<_> = old
            .iter()
            .filter_map(|(id, obj)| live.placeholder(obj).map(|_| *id))
            .collect();
        for entry in proposed
            .get_mut(key)
            .and_then(Value::as_array_mut)
            .context("Нет данных доски")?
        {
            let id = entry["id"].as_str().context("Некорректный элемент доски")?;
            let Some(&prior) = old.get(id) else { continue };
            if let Some(placeholder) = live.placeholder(prior) {
                ensure!(
                    unchanged_placeholder(&placeholder, entry),
                    "Нельзя изменить недоступный блок"
                );
                protected.remove(id);
                *entry = prior.clone();
            } else {
                live.restore_tags(prior, entry, "tagIds")?;
            }
        }
        ensure!(protected.is_empty(), "Нельзя удалить недоступный блок");
    }
    Ok(())
}
