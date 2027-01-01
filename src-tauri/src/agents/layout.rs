//! Read-only board diagnostics and layout proposals. The read handlers work
//! on an authorized snapshot after releasing the database connection.
mod diagnostics;
mod geometry;
mod graph;
mod placement;
#[cfg(test)]
mod tests;

use anyhow::{bail, ensure, Result};
use graph::Graph;
use rmcp::schemars;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub(super) use geometry::wire_curve;

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Validate {
    /// Board ID returned by library_overview.
    pub(super) id: i64,
    pub(super) generation: Option<String>,
    pub(super) expected_version: Option<i64>,
    /// Restrict diagnostics to a direction pinned on this board.
    pub(super) tag_id: Option<i64>,
    /// Maximum examples to return, 1–500. Defaults to 100.
    pub(super) limit: Option<usize>,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct AutoLayout {
    /// Board ID returned by library_overview.
    pub(super) id: i64,
    pub(super) generation: Option<String>,
    pub(super) expected_version: Option<i64>,
    /// Keep these blocks at their exact positions. Ink and unavailable blocks stay fixed.
    #[serde(default)]
    pub(super) fixed_node_ids: Vec<String>,
}

pub(super) fn run(snapshot: Value, tool: &str, args: &Value) -> Result<Value> {
    let scene = &snapshot["scene"];
    let mut result = match tool {
        "validate_board" => {
            let input = Validate::deserialize(args)?;
            let limit = input.limit.unwrap_or(100);
            ensure!((1..=500).contains(&limit), "Укажите от 1 до 500 замечаний");
            let graph = Graph::new(scene, &[])?;
            let mut result = diagnostics::inspect(&graph, &graph.original, limit);
            let feedback = graph.feedback_ids();
            result["feedback_edge_count"] = json!(feedback.len());
            result["feedback_edges"] = json!(&feedback[..feedback.len().min(limit)]);
            if feedback.len() > limit {
                result["truncated"] = json!(true);
            }
            result["tag_id"] = json!(input.tag_id);
            result
        }
        "auto_layout_board" => {
            let input = AutoLayout::deserialize(args)?;
            let graph = Graph::new(scene, &input.fixed_node_ids)?;
            ensure!(graph.dangling.is_empty(), "На доске есть связи без блоков");
            let proposal = placement::propose(&graph);
            let mut operations = Vec::new();
            for (i, node) in graph.nodes.iter().enumerate() {
                let rect = proposal.nodes[i];
                if rect != graph.original.nodes[i] {
                    operations.push(json!({"op":"move_node","id":node.id,"x":rect.x,"y":rect.y}));
                }
            }
            for (i, wire) in graph.edges.iter().enumerate() {
                let (start, end) = proposal.ports[i];
                if (start, end) != graph.original.ports[i] {
                    operations.push(json!({"op":"update_edge","id":wire.id,"changes":{"start":start,"end":end}}));
                }
            }
            json!({
                "expected_version":snapshot["version"],
                "operations":operations,
                "feedback_edges":graph.feedback_ids(),
                "before":diagnostics::inspect(&graph,&graph.original,40),
                "after":diagnostics::inspect(&graph,&proposal,80)
            })
        }
        _ => bail!("Неизвестный инструмент MCP"),
    };
    result["id"] = snapshot["id"].clone();
    result["generation"] = snapshot["generation"].clone();
    result["library_id"] = snapshot["generation"].clone();
    result["version"] = snapshot["version"].clone();
    Ok(result)
}

/// Arrange only the as-yet unplaced parts of a NEW board. Keep explicit
/// coordinates and ports, including a deliberate loop or vertical connector.
pub(super) fn arrange(scene: &mut Value, fixed_node_ids: &[String]) -> Result<()> {
    let graph = Graph::new(scene, fixed_node_ids)?;
    ensure!(graph.dangling.is_empty(), "На доске есть связи без блоков");
    let proposal = placement::propose(&graph);
    for (i, (old, new)) in graph.original.nodes.iter().zip(&proposal.nodes).enumerate() {
        if old != new {
            scene["nodes"][i]["x"] = json!(new.x);
            scene["nodes"][i]["y"] = json!(new.y);
        }
    }
    for (i, edge) in graph.edges.iter().enumerate() {
        let wire = &mut scene["edges"][i];
        let (start, end) = if graph.nodes[edge.from].fixed && graph.nodes[edge.to].fixed {
            placement::ports(proposal.nodes[edge.from], proposal.nodes[edge.to])
        } else {
            proposal.ports[i]
        };
        for (field, side) in [("start", start), ("end", end)] {
            if wire[field].as_str().unwrap_or_default().is_empty() {
                wire[field] = json!(side);
            }
        }
    }
    Ok(())
}
