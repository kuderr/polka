use super::geometry::{Label, Ports, Rect};
use anyhow::{ensure, Context, Result};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

pub(super) struct Node {
    pub id: String,
    pub card: bool,
    pub note: bool,
    pub ink: bool,
    pub missing: Option<&'static str>,
    pub fixed: bool,
    pub lane: Option<usize>,
}

pub(super) struct Edge {
    pub id: String,
    pub from: usize,
    pub to: usize,
    pub directed: bool,
    pub label: Label,
    pub feedback: bool,
}

impl Edge {
    pub fn other(&self, node: usize) -> usize {
        if self.from == node {
            self.to
        } else {
            self.from
        }
    }
}

#[derive(Clone, Default)]
pub(super) struct Drawing {
    pub nodes: Vec<Rect>,
    pub ports: Vec<Ports>,
    pub unplaced: Vec<usize>,
}

#[derive(Default)]
pub(super) struct Graph {
    pub nodes: Vec<Node>,
    pub edges: Vec<Edge>,
    pub original: Drawing,
    pub dangling: Vec<String>,
    pub incident: Vec<Vec<usize>>,
    pub cycles: Vec<Vec<usize>>,
    pub order: Vec<usize>,
}

fn side(value: &Value, fallback: &'static str) -> &'static str {
    match value.as_str() {
        Some("l") => "l",
        Some("r") => "r",
        Some("t") => "t",
        Some("b") => "b",
        _ => fallback,
    }
}

// One pinned direction gets a stable lane. Common and shared steps can
// straddle their branches. Explicit assignments override material tags.
fn lane(tags: &Value, pins: &HashMap<i64, usize>) -> Option<usize> {
    let mut lanes = tags
        .as_array()?
        .iter()
        .filter_map(|t| pins.get(&t.as_i64()?));
    let first = *lanes.next()?;
    lanes.all(|l| *l == first).then_some(first)
}

impl Graph {
    pub fn new(scene: &Value, fixed: &[String]) -> Result<Self> {
        let nodes = scene["nodes"]
            .as_array()
            .context("Некорректный элемент доски")?;
        let edges = scene["edges"]
            .as_array()
            .context("Нельзя соединить эти элементы")?;
        ensure!(
            nodes.len() <= 3000 && edges.len() <= 5000,
            "Для следующих материалов создайте ещё одну доску"
        );
        ensure!(fixed.len() <= nodes.len(), "Не найден закреплённый блок");
        let mut anchors: HashSet<_> = fixed.iter().map(String::as_str).collect();
        ensure!(
            anchors.len() == fixed.len(),
            "Повторяется ID закреплённого блока"
        );
        let pins: HashMap<_, _> = scene["pins"]
            .as_array()
            .into_iter()
            .flatten()
            .enumerate()
            .filter_map(|(i, p)| Some((p["tag"].as_i64()?, i)))
            .collect();
        let mut graph = Self::default();
        let mut index = HashMap::new();
        let mut wire_lanes: Vec<Option<usize>> = vec![None; nodes.len()];
        let mut infer = Vec::new();
        for (i, n) in nodes.iter().enumerate() {
            let id = n["id"].as_str().context("Некорректный элемент доски")?;
            ensure!(
                !id.is_empty() && index.insert(id, i).is_none(),
                "Некорректный элемент доски"
            );
            let coord = |key: &str| n[key].as_f64().context("Некорректный размер элемента");
            let rect = Rect {
                x: coord("x")?,
                y: coord("y")?,
                w: coord("w")?,
                h: coord("h")?,
            };
            ensure!(
                rect.x.abs() <= 1e6
                    && rect.y.abs() <= 1e6
                    && (1. ..=16384.).contains(&rect.w)
                    && (1. ..=16384.).contains(&rect.h),
                "Некорректный размер элемента"
            );
            let missing = if n["unavailable"] == true {
                Some("missing_material")
            } else if n["node_missing"] == true {
                Some("missing_link_node")
            } else if n["link_unavailable"] == true {
                Some("missing_board")
            } else {
                None
            };
            let explicit = n["tagIds"].as_array().is_some_and(|tags| !tags.is_empty());
            let common = n["common"] == true;
            let tags = if n["direction_ids"].is_array() {
                &n["direction_ids"]
            } else if explicit {
                &n["tagIds"]
            } else {
                &n["tag_ids"]
            };
            let ink = n["kind"] == "ink";
            infer.push(
                !common
                    && !explicit
                    && !n["direction_ids"].is_array()
                    && tags.as_array().is_none_or(Vec::is_empty),
            );
            graph.nodes.push(Node {
                id: id.into(),
                card: n["kind"] == "card",
                note: matches!(n["kind"].as_str(), Some("note" | "text")) && !n["link"].is_object(),
                ink,
                missing,
                fixed: anchors.remove(id) || ink || missing.is_some(),
                lane: if common { None } else { lane(tags, &pins) },
            });
            graph.original.nodes.push(rect);
            graph.incident.push(Vec::new());
        }
        ensure!(anchors.is_empty(), "Не найден закреплённый блок");
        for wire in edges {
            let id = wire["id"]
                .as_str()
                .context("Нельзя соединить эти элементы")?;
            let endpoint = |key: &str| index.get(wire[key].as_str()?).copied();
            let (Some(from), Some(to)) = (endpoint("from"), endpoint("to")) else {
                graph.dangling.push(id.into());
                continue;
            };
            let edge = graph.edges.len();
            for node in [from, to] {
                graph.incident[node].push(edge);
                if let Some(tag) = lane(&wire["tagIds"], &pins) {
                    if wire_lanes[node].is_some_and(|prev| prev != tag) {
                        infer[node] = false;
                    }
                    wire_lanes[node] = Some(tag);
                }
            }
            graph.edges.push(Edge {
                id: id.into(),
                from,
                to,
                directed: wire["plain"] != true,
                feedback: false,
                label: Label::measure(wire["text"].as_str().unwrap_or_default()),
            });
            graph
                .original
                .ports
                .push((side(&wire["start"], "r"), side(&wire["end"], "l")));
        }
        for (i, node) in graph.nodes.iter_mut().enumerate() {
            if infer[i] {
                node.lane = wire_lanes[i];
            }
        }
        graph.dependencies();
        Ok(graph)
    }

    pub fn feedback_ids(&self) -> Vec<&str> {
        self.edges
            .iter()
            .filter(|e| e.feedback)
            .map(|e| e.id.as_str())
            .collect()
    }

    // Iterative Kosaraju traversal. Start at entry points so an intentional
    // return to an earlier lesson becomes the feedback edge. Ignoring just
    // the DFS back edges makes the reverse finish order topological.
    fn dependencies(&mut self) {
        let count = self.nodes.len();
        let mut incoming = vec![Vec::new(); count];
        let mut outgoing = vec![Vec::new(); count];
        for (i, e) in self.edges.iter().enumerate().filter(|(_, e)| e.directed) {
            incoming[e.to].push(e.from);
            outgoing[e.from].push(i);
        }
        let mut state = vec![0; count];
        for root in (0..count)
            .filter(|&i| incoming[i].is_empty())
            .chain(0..count)
        {
            if state[root] != 0 {
                continue;
            }
            let mut dfs = vec![(root, 0)];
            state[root] = 1;
            while let Some((node, next)) = dfs.last_mut() {
                if let Some(&idx) = outgoing[*node].get(*next) {
                    *next += 1;
                    let edge = &mut self.edges[idx];
                    match state[edge.to] {
                        0 => {
                            state[edge.to] = 1;
                            dfs.push((edge.to, 0));
                        }
                        1 => edge.feedback = true,
                        _ => (),
                    }
                } else {
                    state[*node] = 2;
                    self.order.push(*node);
                    dfs.pop();
                }
            }
        }
        self.order.reverse();
        for &root in &self.order {
            if state[root] == 0 {
                continue;
            }
            let mut component = Vec::new();
            let mut todo = vec![root];
            state[root] = 0;
            while let Some(node) = todo.pop() {
                component.push(node);
                for &parent in &incoming[node] {
                    if state[parent] != 0 {
                        state[parent] = 0;
                        todo.push(parent);
                    }
                }
            }
            if component.len() > 1 || incoming[root].contains(&root) {
                component.sort_unstable();
                self.cycles.push(component);
            }
        }
    }
}
