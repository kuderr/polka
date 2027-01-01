use super::{
    geometry::{Path, Rect},
    graph::{Drawing, Graph},
};
use serde_json::{json, Value};
use std::collections::BTreeMap;

pub(super) fn inspect(graph: &Graph, drawing: &Drawing, limit: usize) -> Value {
    let mut counts: BTreeMap<&str, usize> = BTreeMap::new();
    let mut issues = Vec::new();
    let mut add =
        |code: &'static str, nodes: &[usize], edges: &[usize], point: Option<[f64; 2]>| {
            let count = counts.entry(code).or_default();
            *count += 1;
            // Keep at least one sample for a later category. Otherwise a
            // long list of isolated cards could hide all crossing IDs.
            if issues.len() >= limit && *count > 1 {
                return;
            }
            let node_ids: Vec<_> = nodes
                .iter()
                .take(16)
                .map(|&i| graph.nodes[i].id.as_str())
                .collect();
            let edge_ids: Vec<_> = edges
                .iter()
                .take(16)
                .map(|&i| {
                    if let Some(e) = graph.edges.get(i) {
                        e.id.as_str()
                    } else {
                        graph.dangling[i - graph.edges.len()].as_str()
                    }
                })
                .collect();
            let severity = match code {
                "cycle" | "backward_edge" | "isolated_card" | "unlabeled_branch" => "info",
                _ => "warning",
            };
            let mut item =
                json!({"code":code,"severity":severity,"node_ids":node_ids,"edge_ids":edge_ids});
            if nodes.len() > 16 || edges.len() > 16 {
                item["node_count"] = json!(nodes.len());
                item["edge_count"] = json!(edges.len());
            }
            if let Some([x, y]) = point {
                item["x"] = json!((x * 10.).round() / 10.);
                item["y"] = json!((y * 10.).round() / 10.);
            }
            issues.push((*count, severity == "info", item));
        };
    for &i in &drawing.unplaced {
        add("position_limit", &[i], &[], Some(drawing.nodes[i].center()));
    }
    for i in 0..graph.dangling.len() {
        add("missing_endpoint", &[], &[graph.edges.len() + i], None);
    }
    for (i, node) in graph.nodes.iter().enumerate() {
        if let Some(code) = node.missing {
            add(code, &[i], &[], Some(drawing.nodes[i].center()));
        }
    }
    let mut branches = vec![0; graph.nodes.len()];
    let mut feedback = vec![Vec::new(); graph.nodes.len()];
    for (i, e) in graph.edges.iter().enumerate() {
        if e.feedback {
            feedback[e.from].push(i);
        } else if e.directed {
            branches[e.from] += 1;
        }
    }
    for members in &graph.cycles {
        let returns: Vec<usize> = members
            .iter()
            .flat_map(|&i| feedback[i].iter().copied())
            .collect();
        add("cycle", members, &returns, None);
    }
    for (i, wire) in graph.edges.iter().enumerate().filter(|(_, e)| e.directed) {
        let (a, b) = (wire.from, wire.to);
        if drawing.nodes[a].center()[0] > drawing.nodes[b].center()[0] + 0.1 {
            add("backward_edge", &[a, b], &[i], None);
        }
        if !wire.feedback && branches[a] > 1 && wire.label.w == 0. {
            add("unlabeled_branch", &[a, b], &[i], None);
        }
    }
    for (i, node) in graph.nodes.iter().enumerate() {
        if node.card && graph.incident[i].is_empty() {
            add("isolated_card", &[i], &[], Some(drawing.nodes[i].center()));
        }
    }
    let complete = scan(graph, drawing, 5_000_000, &mut add);
    let total: usize = counts.values().sum();
    if issues.len() > limit {
        issues.sort_by_key(|(index, info, _)| (*index, *info));
        issues.truncate(limit);
    }
    let issues: Vec<_> = issues.into_iter().map(|(_, _, item)| item).collect();
    let partial = issues.iter().any(|issue| issue.get("node_count").is_some());
    json!({
        "node_count":graph.nodes.len(),"edge_count":graph.edges.len()+graph.dangling.len(),
        "counts":counts,"issues":issues,"truncated":issues.len()<total || !complete || partial,
        "geometry_complete":complete,"geometry_approximate":true
    })
}

#[derive(Clone, Copy, PartialOrd, Ord, PartialEq, Eq)]
enum Object {
    Node(usize),
    Label(usize),
    Wire(usize),
}

// Broad-phase sweep in X, followed by checks of the actual port curves.
// Charge both broad and narrow phases so a dense pile of 5,000 wires cannot
// cause unbounded work. Counts from an incomplete scan are lower bounds.
fn scan(
    graph: &Graph,
    drawing: &Drawing,
    mut fuel: usize,
    mut add: impl FnMut(&'static str, &[usize], &[usize], Option<[f64; 2]>),
) -> bool {
    use Object::*;
    let mut objects: Vec<(Rect, Object)> = drawing
        .nodes
        .iter()
        .enumerate()
        .filter(|(i, _)| !graph.nodes[*i].ink)
        .map(|(i, &r)| (r, Node(i)))
        .collect();
    let mut paths = Vec::with_capacity(graph.edges.len());
    for (i, wire) in graph.edges.iter().enumerate() {
        let p = Path::new(
            drawing.nodes[wire.from],
            drawing.nodes[wire.to],
            drawing.ports[i],
            wire.label,
        );
        if p.label.w > 0. {
            objects.push((p.label, Label(i)));
        }
        objects.push((p.bounds, Wire(i)));
        paths.push(p);
    }
    objects.sort_by(|(a, i), (b, j)| a.x.total_cmp(&b.x).then(i.cmp(j)));
    for (pos, &(a, i)) in objects.iter().enumerate() {
        for &(b, j) in &objects[pos + 1..] {
            if fuel == 0 {
                return false;
            }
            if b.x > a.right() {
                break;
            }
            fuel -= 1;
            if a.bottom() < b.y || b.bottom() < a.y {
                continue;
            }
            let (left, right) = (i.min(j), i.max(j));
            match (left, right) {
                (Node(n), Node(m)) => {
                    if let Some(p) = a.overlap(b) {
                        add("node_overlap", &[n, m], &[], Some(p));
                    }
                }
                (Node(n), Label(e)) => {
                    if let Some(p) = a.overlap(b) {
                        add("label_over_node", &[n], &[e], Some(p));
                    }
                }
                (Node(n), Wire(e)) => {
                    if let Some(p) = paths[e].hit(drawing.nodes[n], &mut fuel) {
                        add("edge_through_node", &[n], &[e], Some(p));
                    }
                }
                (Label(e), Label(f)) => {
                    if let Some(p) = a.overlap(b) {
                        add("label_overlap", &[], &[e, f], Some(p));
                    }
                }
                (Label(e), Wire(f)) => {
                    if e != f {
                        if let Some(p) = paths[f].hit(paths[e].label, &mut fuel) {
                            add("edge_through_label", &[], &[f, e], Some(p));
                        }
                    }
                }
                (Wire(e), Wire(f)) => {
                    if let Some(p) = paths[e].crossing(&paths[f], &mut fuel) {
                        add("edge_crossing", &[], &[e, f], Some(p));
                    }
                }
                _ => unreachable!("sorted object pair"),
            }
        }
    }
    fuel != 0
}

/// Prioritize occluded blocks and text over crossings. A partial scan must
/// never look cheaper just because the budget ran out before an obstacle.
pub(super) fn score(graph: &Graph, drawing: &Drawing) -> Option<usize> {
    let mut cost = 0;
    let complete = scan(graph, drawing, 500_000, |code, _, _, _| {
        cost += match code {
            "node_overlap" => 1000,
            "edge_through_node" | "label_over_node" => 50,
            "label_overlap" => 20,
            "edge_through_label" => 5,
            _ => 1,
        }
    });
    complete.then_some(cost)
}
