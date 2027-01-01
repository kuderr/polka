use crate::board::{Link, Pin};
use rmcp::schemars;
use serde::{Deserialize, Deserializer, Serialize};

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PatchBoard {
    pub(super) id: i64,
    pub(super) expected_version: i64,
    pub(super) generation: String,
    #[serde(default)]
    pub(super) dry_run: bool,
    /// Run validate_board on the proposed dry_run snapshot after applying edits to a private copy.
    #[serde(default)]
    pub(super) validate: bool,
    /// Up to 8,000 operations on stable IDs. Removing a node also removes its edges.
    #[serde(default)]
    pub(super) operations: Vec<Operation>,
    /// Replace the ordered directions. Omit to keep existing pins.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present"
    )]
    pub(super) pins: Option<Vec<Pin>>,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct UpdateBoard {
    pub(super) id: i64,
    pub(super) expected_version: i64,
    pub(super) generation: String,
    /// Only returned after reading every page with read_board(full:true).
    pub(super) read_token: String,
    /// Combine all pages; keep unavailable placeholders exactly as received.
    pub(super) scene: FullScene,
    /// Required to commit a replacement that drops nodes or edges.
    #[serde(default)]
    pub(super) allow_removals: bool,
    #[serde(default)]
    pub(super) dry_run: bool,
    /// Run validate_board on the proposed dry_run snapshot after applying edits to a private copy.
    #[serde(default)]
    pub(super) validate: bool,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DeleteBoard {
    pub(super) id: i64,
    pub(super) expected_version: i64,
    pub(super) generation: String,
    #[serde(default)]
    pub(super) dry_run: bool,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ListBoardVersions {
    pub(super) id: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) generation: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) expected_version: Option<i64>,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RestoreBoardVersion {
    pub(super) id: i64,
    /// Version of the current, live board.
    pub(super) expected_version: i64,
    /// Older snapshot returned by list_board_versions.
    pub(super) version: i64,
    pub(super) generation: String,
    #[serde(default)]
    pub(super) dry_run: bool,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(super) struct FullScene {
    nodes: Vec<Node>,
    edges: Vec<Edge>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present"
    )]
    pins: Option<Vec<Pin>>,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum Operation {
    AddNode {
        node: Node,
    },
    MoveNode {
        id: String,
        x: f64,
        y: f64,
    },
    UpdateNode {
        id: String,
        changes: NodeFields,
    },
    RemoveNode {
        id: String,
    },
    AddEdge {
        edge: Edge,
    },
    MoveEdge {
        id: String,
        from: String,
        to: String,
    },
    UpdateEdge {
        id: String,
        changes: EdgeFields,
    },
    RemoveEdge {
        id: String,
    },
    SetPins {
        pins: Vec<Pin>,
    },
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(super) struct Node {
    pub(super) id: String,
    /// card, note, text, rect, ellipse, diamond or ink. Supply w and h on new nodes.
    kind: String,
    x: f64,
    y: f64,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    unavailable: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    link_unavailable: bool,
    #[serde(flatten)]
    fields: NodeFields,
}

// Preserve omitted fields on both MCP transports. A JSON null explicitly
// detaches a link; it is not a valid progress mark.
fn present<'de, D, T>(d: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    T::deserialize(d).map(Some)
}

#[derive(Default, Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub(super) struct NodeFields {
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    w: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    h: Option<f64>,
    /// Live material ID, for a card only.
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    item: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    done: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    tone: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    weight: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    points: Option<Vec<[f64; 2]>>,
    #[serde(
        rename = "tagIds",
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present"
    )]
    tag_ids: Option<Vec<i64>>,
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    common: Option<bool>,
    /// Only on a sticky note. Null removes an existing link.
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    link: Option<Option<Link>>,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(super) struct Edge {
    pub(super) id: String,
    pub(super) from: String,
    pub(super) to: String,
    #[serde(flatten)]
    fields: EdgeFields,
}

#[derive(Default, Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub(super) struct EdgeFields {
    /// Start and end are l, r, t or b.
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    start: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    end: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    tone: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    dashed: Option<bool>,
    /// True for a line without an arrow.
    #[serde(skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    plain: Option<bool>,
    #[serde(
        rename = "tagIds",
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present"
    )]
    tag_ids: Option<Vec<i64>>,
}
