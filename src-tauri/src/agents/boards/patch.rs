//! Transform the *redacted* scene by stable IDs. The board module validates
//! the final graph, so operations may refer to a node added later in the batch.
use super::schema::{Operation, PatchBoard};
use anyhow::{bail, ensure, Context, Result};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

fn id(object: &Value) -> &str {
    object["id"].as_str().unwrap_or_default()
}

fn elements<'a>(scene: &'a Value, key: &str) -> &'a [Value] {
    scene[key].as_array().map(Vec::as_slice).unwrap_or_default()
}

fn index(list: &[Value]) -> HashMap<&str, &Value> {
    list.iter().map(|object| (id(object), object)).collect()
}

fn protected(node: &Value) -> bool {
    node["unavailable"] == true || node["link_unavailable"] == true
}

fn touches(edge: &Value, nodes: &HashSet<&str>) -> bool {
    ["from", "to"]
        .iter()
        .any(|key| nodes.contains(edge[*key].as_str().unwrap_or_default()))
}

fn merge(object: &mut Value, fields: Value) -> Result<()> {
    let Value::Object(changes) = fields else {
        bail!("Expected an object")
    };
    ensure!(!changes.is_empty(), "Specify fields to change");
    object
        .as_object_mut()
        .context("Expected an object")?
        .extend(changes);
    Ok(())
}

// Keep the original z-order. Removed slots are compacted once, after the last
// operation. A removed ID cannot be re-used for a different object in the batch.
struct Layer {
    objects: Vec<Value>,
    slots: HashMap<String, usize>,
}
impl Layer {
    fn take(scene: &mut Value, key: &str) -> Result<Self> {
        let objects = std::mem::take(scene[key].as_array_mut().context("Нет данных доски")?);
        let slots = objects
            .iter()
            .enumerate()
            .map(|(i, v)| (id(v).to_owned(), i))
            .collect();
        Ok(Self { objects, slots })
    }
    fn add(&mut self, value: Value, other: &Self) -> Result<()> {
        let key = id(&value);
        ensure!(crate::board::valid_key(key), "Некорректный элемент доски");
        ensure!(
            !other.slots.contains_key(key)
                && self
                    .slots
                    .insert(key.to_owned(), self.objects.len())
                    .is_none(),
            "Duplicate board ID: {key}"
        );
        self.objects.push(value);
        Ok(())
    }
    fn get(&mut self, key: &str) -> Result<&mut Value> {
        ensure!(crate::board::valid_key(key), "Некорректный элемент доски");
        let target = self
            .slots
            .get(key)
            .and_then(|i| self.objects.get_mut(*i))
            .filter(|value| !value.is_null())
            .with_context(|| format!("Unknown board element: {key}"))?;
        ensure!(!protected(target), "Unavailable board element: {key}");
        Ok(target)
    }
}

pub(super) fn apply(mut scene: Value, input: PatchBoard) -> Result<Value> {
    ensure!(
        input.operations.len() <= 8000,
        "Up to 8000 board operations"
    );
    let mut nodes = Layer::take(&mut scene, "nodes")?;
    let mut edges = Layer::take(&mut scene, "edges")?;
    let mut pins = input.pins;
    let mut removed = HashSet::new();
    let mut rewired = HashSet::new();
    for op in input.operations {
        match op {
            Operation::AddNode { node } => nodes.add(serde_json::to_value(node)?, &edges)?,
            Operation::MoveNode { id, x, y } => {
                let value = nodes.get(&id)?;
                value["x"] = json!(x);
                value["y"] = json!(y);
            }
            Operation::UpdateNode { id, changes } => {
                merge(nodes.get(&id)?, serde_json::to_value(changes)?)?
            }
            Operation::RemoveNode { id } => {
                *nodes.get(&id)? = Value::Null;
                removed.insert(id);
            }
            Operation::AddEdge { edge } => {
                rewired.insert(edge.id.clone());
                edges.add(serde_json::to_value(edge)?, &nodes)?;
            }
            Operation::MoveEdge { id, from, to } => {
                let value = edges.get(&id)?;
                value["from"] = json!(from);
                value["to"] = json!(to);
                rewired.insert(id);
            }
            Operation::UpdateEdge { id, changes } => {
                merge(edges.get(&id)?, serde_json::to_value(changes)?)?
            }
            Operation::RemoveEdge { id } => *edges.get(&id)? = Value::Null,
            Operation::SetPins { pins: next } => {
                ensure!(pins.is_none(), "Specify the board pins once");
                pins = Some(next);
            }
        }
    }
    if let Some(pins) = pins {
        scene["pins"] = json!(pins);
    }
    nodes.objects.retain(|v| !v.is_null());
    let removed = removed.iter().map(String::as_str).collect::<HashSet<_>>();
    for edge in &mut edges.objects {
        if !edge.is_null() && touches(edge, &removed) {
            ensure!(!rewired.contains(id(edge)), "Cannot target a removed node");
            *edge = Value::Null;
        }
    }
    edges.objects.retain(|v| !v.is_null());
    scene["nodes"] = Value::Array(nodes.objects);
    scene["edges"] = Value::Array(edges.objects);
    Ok(scene)
}

/// A full replacement explicitly selects the elements to keep. Preserve omitted
/// per-element fields, including marks and style, on those surviving elements.
pub(super) fn inherit(base: &Value, next: &mut Value) -> Result<()> {
    // Validate before inheriting large strokes, otherwise repeated copies of
    // the same ID could expand a small request into many copies of one stroke.
    let mut ids = HashSet::new();
    ensure!(
        elements(next, "nodes").len() <= 3000 && elements(next, "edges").len() <= 5000,
        "Для следующих материалов создайте ещё одну доску"
    );
    for object in elements(next, "nodes")
        .iter()
        .chain(elements(next, "edges"))
    {
        let key = id(object);
        ensure!(
            crate::board::valid_key(key) && ids.insert(key),
            "Некорректный элемент доски"
        );
    }
    if next.get("pins").is_none() {
        if let Some(pins) = base.get("pins") {
            next["pins"] = pins.clone();
        }
    }
    for key in ["nodes", "edges"] {
        let old = index(elements(base, key));
        for updated in next[key].as_array_mut().context("Нет данных доски")? {
            if let Some(original) = old.get(id(updated)) {
                if protected(original) {
                    continue;
                }
                let current = updated.as_object_mut().context("Нет данных доски")?;
                for (field, value) in original.as_object().context("Нет данных доски")?
                {
                    if !current.contains_key(field) {
                        current.insert(field.clone(), value.clone());
                    }
                }
            }
        }
    }
    Ok(())
}

/// Unavailable materials and links are immutable placeholders. They cannot be
/// removed, retargeted or manufactured by guessing a trashed ID.
pub(super) fn protect(base: &Value, next: &Value) -> Result<()> {
    let original = index(elements(base, "nodes"));
    let proposed = index(elements(next, "nodes"));
    let mut hidden = HashSet::new();
    for (key, node) in &original {
        if protected(node) {
            // BoardEdit::restore_protected checks the full placeholder and
            // accepts integral coordinates serialized as either 1 or 1.0.
            hidden.insert(*key);
        }
    }
    for (key, node) in &proposed {
        ensure!(
            !protected(node) || hidden.contains(key),
            "Invalid placeholder: {key}"
        );
    }
    protect_edges(base, next, &hidden)
}

fn protect_edges(base: &Value, next: &Value, hidden: &HashSet<&str>) -> Result<()> {
    if !hidden.is_empty() {
        let before = index(elements(base, "edges"));
        let after = index(elements(next, "edges"));
        for (key, edge) in before.iter().chain(&after) {
            if touches(edge, hidden) {
                ensure!(
                    before.get(key) == after.get(key),
                    "Edge references an unavailable board element: {key}"
                );
            }
        }
    }
    Ok(())
}

pub(super) fn diff(base: &Value, next: &Value) -> Result<(Value, bool)> {
    let mut changed = elements(base, "pins") != elements(next, "pins");
    let mut result = json!({"pins_changed":changed});
    for key in ["nodes", "edges"] {
        let before = elements(base, key);
        let after = elements(next, key);
        let old = index(before);
        let new = index(after);
        let removed = before
            .iter()
            .map(id)
            .filter(|k| !new.contains_key(k))
            .collect::<Vec<_>>();
        let added = after
            .iter()
            .map(id)
            .filter(|k| !old.contains_key(k))
            .collect::<Vec<_>>();
        let mut updated = Vec::new();
        for object in after {
            if let Some(prior) = old.get(id(object)) {
                if !crate::board::same_element(key, prior, object)? {
                    updated.push(id(object));
                }
            }
        }
        let reordered = before
            .iter()
            .map(id)
            .filter(|k| new.contains_key(k))
            .ne(after.iter().map(id).filter(|k| old.contains_key(k)));
        changed |= reordered || !removed.is_empty() || !added.is_empty() || !updated.is_empty();
        result[key] =
            json!({"added":added,"removed":removed,"updated":updated,"reordered":reordered});
    }
    Ok((result, changed))
}

/// Integrity checks which need the unredacted version. In particular a
/// guessed material ID must not permit attaching an item in Trash.
pub(super) fn validate_references(
    db: &rusqlite::Connection,
    base: &Value,
    visible: &Value,
    next: &mut Value,
    history: bool,
) -> Result<()> {
    let before = index(elements(base, "nodes"));
    let old_edges = index(elements(base, "edges"));
    let cards = before
        .values()
        .filter(|n| n["kind"] == "card")
        .map(|n| (n["item"].as_i64().unwrap_or_default(), *n))
        .collect::<HashMap<_, _>>();
    let mut live =
        db.prepare_cached("SELECT EXISTS(SELECT 1 FROM items WHERE id=? AND trashed=0)")?;
    for node in next["nodes"].as_array_mut().context("Нет данных доски")? {
        let key = id(node);
        let old = before.get(key);
        ensure!(
            history || !old_edges.contains_key(key),
            "Cannot change an edge into a node"
        );
        let is_card = node["kind"] == "card";
        if let Some(old) = old {
            ensure!(
                history
                    || (is_card == (old["kind"] == "card")
                        && (!is_card || old["item"] == node["item"])),
                "Keep an existing card's material ID. Use a new block ID for another card."
            );
        }
        if !is_card {
            continue;
        }
        let item = node["item"]
            .as_i64()
            .context("Неверная ссылка на карточку")?;
        if old.is_none_or(|prior| prior["item"] != item) {
            ensure!(
                live.query_row([item], |r| r.get::<_, bool>(0))?,
                "Материал недоступен"
            );
        }
        if !history
            && node.get("done").is_none()
            && cards.get(&item).is_some_and(|card| card["done"] == true)
        {
            node["done"] = json!(true);
        }
    }
    if history {
        let proposed = index(elements(next, "nodes"));
        let mut hidden = HashSet::new();
        for node in elements(visible, "nodes").iter().filter(|n| protected(n)) {
            let key = id(node);
            hidden.insert(key);
            ensure!(
                before.get(key) == proposed.get(key),
                "Restore unavailable materials or boards first"
            );
        }
        protect_edges(base, next, &hidden)?;
    } else {
        ensure!(
            elements(next, "edges")
                .iter()
                .all(|edge| !before.contains_key(id(edge))),
            "Cannot change a node into an edge"
        );
    }
    Ok(())
}
