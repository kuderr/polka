//! Use the same match and connector plan for preview and commit. Card
//! identity follows the material even after removal and re-insertion.
use super::{Block, Request, Scene, Snapshot, MISSING, STALE};
use anyhow::{ensure, Context, Result};
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Placement<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    live: Option<&'a str>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    collision: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    skipped: Vec<&'a str>,
    #[serde(skip)]
    wires: Vec<(usize, &'a str)>,
}

fn plan<'a>(live: &'a Scene, snapshot: &'a Snapshot) -> HashMap<&'a str, Placement<'a>> {
    let by_id: HashMap<_, _> = live.nodes.iter().map(|n| (n.id.as_str(), n)).collect();
    let by_item: HashMap<_, _> = live
        .nodes
        .iter()
        .filter(|n| n.item > 0)
        .map(|n| (n.item, n))
        .collect();
    let ids: HashSet<_> = by_id
        .keys()
        .copied()
        .chain(live.edges.iter().map(|e| e.id.as_str()))
        .collect();
    let target = |n: &Block| {
        if n.item > 0 {
            by_item.get(&n.item).copied()
        } else {
            by_id
                .get(n.id.as_str())
                .copied()
                .filter(|other| other.kind == n.kind)
        }
    };
    let mut plans: HashMap<_, _> = snapshot
        .scene
        .nodes
        .iter()
        .map(|n| {
            let found = target(n).map(|v| v.id.as_str());
            (
                n.id.as_str(),
                Placement {
                    live: found,
                    collision: found.is_none() && ids.contains(n.id.as_str()),
                    ..Default::default()
                },
            )
        })
        .collect();
    for (index, edge) in snapshot.scene.edges.iter().enumerate() {
        for (from, to) in [(&edge.from, &edge.to), (&edge.to, &edge.from)] {
            let neighbor = plans.get(to.as_str()).and_then(|p| p.live);
            let Some(p) = plans.get_mut(from.as_str()) else {
                continue;
            };
            if p.live.is_some() {
                continue;
            }
            if let Some(other) = neighbor.filter(|v| {
                !ids.contains(edge.id.as_str()) && !snapshot.trashed.contains(&by_id[v].item)
            }) {
                p.wires.push((index, other));
            } else {
                p.skipped.push(edge.id.as_str());
            }
        }
    }
    plans
}

pub(super) fn preview(live: &Scene, snapshot: &Snapshot) -> Result<Value> {
    Ok(serde_json::to_value(plan(live, snapshot))?)
}

pub(super) fn restore(mut live: Scene, snapshot: &Snapshot, r: &Request) -> Result<Scene> {
    let original = snapshot.selected(r)?;
    ensure!(!snapshot.trashed.contains(&original.item), MISSING);
    let mut plans = plan(&live, snapshot);
    let placement = plans.remove(original.id.as_str()).context(STALE)?;
    ensure!(!placement.collision, STALE);
    if let Some(id) = placement.live {
        ensure!(r.mode == "position", STALE);
        let at = live.nodes.iter().position(|n| n.id == id).context(STALE)?;
        let current = &mut live.nodes[at];
        current.x = original.x;
        current.y = original.y;
        current.w = original.w;
        current.h = original.h;
    } else {
        ensure!(r.mode == "block", STALE);
        let mut wires = Vec::new();
        for (index, neighbor) in placement.wires {
            let mut edge = snapshot.scene.edges[index].clone();
            if edge.from == original.id {
                edge.to = neighbor.to_owned();
            } else {
                edge.from = neighbor.to_owned();
            }
            wires.push(edge);
        }
        live.nodes.push(original.clone());
        live.edges.extend(wires);
    }
    Ok(live)
}
