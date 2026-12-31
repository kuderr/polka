//! Match the board's direction view for render, validation and layout.
//! The authoritative scene is never filtered before editing.
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::collections::HashMap;

struct Directions {
    // At most 128 pins can be stored. Compute all branch memberships in one
    // graph pass, retaining pin order for the renderer's numbered legend.
    pins: Vec<i64>,
    bits: HashMap<i64, u128>,
    active: u128,
}

impl Directions {
    fn new(scene: &Value, filter: Option<i64>) -> Result<Self> {
        let pins: Vec<_> = scene["pins"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|pin| pin["tag"].as_i64())
            .collect();
        ensure!(pins.len() <= 128, "Слишком много направлений");
        let bits: HashMap<_, _> = pins
            .iter()
            .enumerate()
            .map(|(index, &id)| (id, 1_u128 << index))
            .collect();
        let active = match filter {
            Some(id) => *bits.get(&id).context("Тег не закреплён на этой доске")?,
            None => bits.values().fold(0, |all, bit| all | bit),
        };
        Ok(Self { pins, bits, active })
    }

    fn assigned(&self, tags: &Value) -> Option<u128> {
        let tags = tags.as_array().filter(|tags| !tags.is_empty())?;
        let bits = tags
            .iter()
            .filter_map(Value::as_i64)
            .filter_map(|id| self.bits.get(&id))
            .fold(0, |all, bit| all | bit);
        Some(bits & self.active)
    }

    fn node(&self, node: &Value) -> u128 {
        if node["common"] == true {
            return self.active;
        }
        self.assigned(&node["tagIds"])
            .or_else(|| self.assigned(&node["tag_ids"]))
            .unwrap_or_default()
    }

    fn ids(&self, mut bits: u128) -> Value {
        let mut ids = Vec::new();
        while bits != 0 {
            ids.push(json!(self.pins[bits.trailing_zeros() as usize]));
            bits &= bits - 1;
        }
        Value::Array(ids)
    }
}

#[derive(Default)]
struct Attachment {
    adjacent: Option<usize>,
    ambiguous: bool,
    directions: u128,
}

impl Attachment {
    fn connect(&mut self, other: usize, directions: u128) {
        self.ambiguous |= self.adjacent.is_some_and(|prior| prior != other);
        self.adjacent = Some(other);
        self.directions |= directions;
    }
}

pub(super) fn project(scene: &mut Value, filter: Option<i64>) -> Result<()> {
    let directions = Directions::new(scene, filter)?;
    let nodes = scene["nodes"].as_array().context("Нет блоков")?;
    let edges = scene["edges"].as_array().context("Нет связей")?;
    let index: HashMap<_, _> = nodes
        .iter()
        .enumerate()
        .filter_map(|(i, node)| Some((node["id"].as_str()?, i)))
        .collect();
    let direct: Vec<_> = nodes.iter().map(|node| directions.node(node)).collect();
    let mut attached: Vec<_> = nodes.iter().map(|_| Attachment::default()).collect();
    let mut wires = Vec::with_capacity(edges.len());
    for edge in edges {
        let endpoint = |key: &str| edge[key].as_str().and_then(|id| index.get(id).copied());
        let a = endpoint("from").context("Не найден начальный блок")?;
        let b = endpoint("to").context("Не найден конечный блок")?;
        let explicit = directions.assigned(&edge["tagIds"]);
        let active = explicit.unwrap_or(directions.active);
        attached[a].connect(b, active);
        attached[b].connect(a, active);
        wires.push((a, b, explicit));
    }

    // Only an unassigned sticky with one distinct neighbor may inherit.
    // Always use direct membership so a note cannot activate another note.
    let mut members = direct.clone();
    for (i, node) in nodes.iter().enumerate() {
        let attachment = &attached[i];
        if node["kind"] == "note"
            && node.get("link").is_none()
            && node["link_unavailable"] != true
            && node["common"] != true
            && directions.assigned(&node["tagIds"]).is_none()
            && !attachment.ambiguous
        {
            if let Some(neighbor) = attachment.adjacent {
                members[i] = direct[neighbor] & attachment.directions;
            }
        }
    }

    // Assigned connectors can bring either endpoint into view. They cannot
    // bring the rest of that endpoint's branch along with it.
    let mut shown = members.clone();
    let mut edge_masks = Vec::with_capacity(wires.len());
    for (a, b, explicit) in wires {
        let mask = explicit.unwrap_or(members[a] & members[b]);
        edge_masks.push(mask);
        shown[a] |= mask;
        shown[b] |= mask;
    }
    for (key, masks) in [("nodes", shown), ("edges", edge_masks)] {
        let mut masks = masks.into_iter();
        scene[key]
            .as_array_mut()
            .context("Нет данных доски")?
            .retain_mut(|value| {
                let mask = masks.next().unwrap_or_default();
                value["direction_ids"] = directions.ids(mask);
                filter.is_none() || mask != 0
            });
    }
    if let Some(tag) = filter {
        scene["pins"]
            .as_array_mut()
            .context("Нет направлений")?
            .retain(|p| p["tag"] == tag);
    }
    Ok(())
}
