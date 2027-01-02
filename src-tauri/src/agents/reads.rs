//! Typed MCP reads. Every query uses the caller's single SQLite snapshot.
mod context;
mod direction;
mod scene;

use crate::store::material_filter::TagMode;
use anyhow::{ensure, Result};
use rmcp::schemars;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub(super) use context::material_context;
pub(super) use scene::{board_page, board_snapshot, BoardEdit};

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema, Default)]
#[serde(default, deny_unknown_fields)]
pub struct Search {
    /// Words in the title, note, description, file name, URL or folder path. Empty lists recent items.
    pub(super) query: String,
    /// Omit for the library, use 0 for Inbox or a folder ID for a project.
    pub(super) folder: Option<i64>,
    /// Include nested folders (default true). Set false with a folder ID for direct items only.
    pub(super) include_subfolders: Option<bool>,
    /// Optional filter: link, note, image or file.
    pub(super) kind: Option<String>,
    /// Up to 128 distinct live IDs from list_tags.
    pub(super) tag_ids: Vec<i64>,
    /// Match any (default) or all supplied tags. Use untagged without IDs.
    #[serde(alias = "mode")]
    pub(super) tag_mode: TagMode,
    /// Last 1–366 calendar days by created_ms, including today. Omit for all dates.
    #[schemars(range(min = 1, max = 366))]
    pub(super) added_days: Option<u16>,
    /// IANA zone for added_days, e.g. Europe/Paris. Default UTC.
    #[schemars(length(min = 1, max = 100))]
    pub(super) time_zone: Option<String>,
    /// Optional reference instant in Unix milliseconds for added_days. Defaults to now.
    pub(super) as_of_ms: Option<i64>,
    /// Skip this many matches.
    pub(super) offset: usize,
    /// Page size, default 15, maximum 50.
    pub(super) limit: usize,
    /// Optional library_id from library_overview. Reject a different library.
    #[serde(alias = "generation")]
    pub(super) library_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MaterialRead {
    /// Saved material ID. Use the material_id from a copied Polka reference.
    #[serde(alias = "material_id")]
    pub(super) id: i64,
    /// Include the library_id from a copied reference to reject mismatches.
    #[serde(default, alias = "generation")]
    pub(super) library_id: Option<String>,
    /// Reject changes since this material version.
    #[serde(default)]
    pub(super) expected_version: Option<i64>,
    /// Unicode characters to skip in the original body.
    #[serde(default)]
    pub(super) offset: usize,
    /// Body length, default 6000, maximum 16000 characters.
    #[serde(default)]
    pub(super) limit: usize,
    /// Read direct labeled connections only on this board. If omitted and
    /// several boards contain the material, ask which board to inspect.
    #[serde(default)]
    pub(super) board_id: Option<i64>,
    /// Check that this exact block of board_id still refers to the material.
    #[serde(default)]
    pub(super) node_id: Option<String>,
    /// Optional board version to verify when continuing the context.
    #[serde(default)]
    pub(super) board_version: Option<i64>,
    /// Use context.next_offset for further uses and one-hop connections.
    #[serde(default)]
    pub(super) context_offset: usize,
    /// Uses and connections per page, default 40, maximum 100.
    #[serde(default)]
    pub(super) context_limit: usize,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct StudyRead {
    /// Study list ID from library_overview. Today has ID 1.
    pub(super) id: i64,
    /// Skip this many visible steps.
    #[serde(default)]
    pub(super) offset: usize,
    /// Page size, default 40, maximum 100.
    #[serde(default)]
    pub(super) limit: usize,
    /// Optional generation to verify when continuing a read.
    #[serde(default, alias = "library_id")]
    pub(super) generation: Option<String>,
    /// Reject changes since this study list version.
    #[serde(default)]
    pub(super) expected_version: Option<i64>,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct BoardRead {
    /// Board ID from library_overview.
    pub(super) id: i64,
    /// Request editable scene pages with complete geometry and styles.
    /// Concatenate nodes and edges in order. Keep the pins once. Only the
    /// final page has a read_token for update_board. Never submit one page alone.
    #[serde(default)]
    pub(super) full: bool,
    /// Skip blocks and links. On full reads follow next_offset in order.
    #[serde(default)]
    pub(super) offset: usize,
    /// Default 40, maximum 100 blocks and 100 links. Large pages may be shorter.
    #[serde(default)]
    pub(super) limit: usize,
    /// Required for subsequent full pages. Reuse the first page's generation.
    #[serde(default, alias = "library_id")]
    pub(super) generation: Option<String>,
    /// Required for subsequent full pages. Reuse the first page's version.
    #[serde(default)]
    pub(super) expected_version: Option<i64>,
    /// Required for subsequent full pages. Supply the previous next_cursor.
    #[serde(default)]
    pub(super) cursor: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct BatchRead {
    /// 1–100 material IDs. The result preserves order and repeated requests.
    pub(super) ids: Vec<i64>,
    /// Optional library_id to reject a different library.
    #[serde(default, alias = "generation")]
    pub(super) library_id: Option<String>,
    /// Index into ids. Follow next_offset with the same ids when bounded by size.
    #[serde(default)]
    pub(super) offset: usize,
    /// Default 20, maximum 50 cards per response.
    #[serde(default)]
    pub(super) limit: usize,
    /// Body excerpt per card, default 6000, maximum 16000 Unicode characters.
    /// Use read_material with the card's next_offset for more.
    #[serde(default)]
    pub(super) body_limit: usize,
}

pub(super) fn page(limit: usize, default: usize, max: usize) -> usize {
    if limit == 0 {
        default
    } else {
        limit.min(max)
    }
}

pub(super) fn check_library(db: &Connection, expected: Option<&str>) -> Result<()> {
    if let Some(expected) = expected {
        ensure!(!expected.is_empty(), "Укажите идентификатор библиотеки");
        crate::store::check_generation(db, expected)?;
    }
    Ok(())
}

pub(super) fn check_version(
    db: &Connection,
    kind: &str,
    id: i64,
    version: Option<i64>,
) -> Result<()> {
    ensure!(id > 0, "Некорректный идентификатор");
    if let Some(expected) = version {
        // The shared version lookup includes tombstones for restore. A
        // conflict on a normal read must not reveal a trashed version.
        if kind == "board" {
            ensure!(
                db.prepare_cached("SELECT 1 FROM boards WHERE id=?")?
                    .exists([id])?,
                "Доска не найдена"
            );
        } else if kind == "study_list" {
            ensure!(
                db.prepare_cached("SELECT 1 FROM plans WHERE id=?")?
                    .exists([id])?,
                "Список не найден"
            );
        }
        crate::store::check_version(db, kind, id, expected)?;
    }
    Ok(())
}

pub(super) fn identify(db: &Connection, mut value: Value) -> Result<Value> {
    let generation = crate::store::generation(db)?;
    value["library_id"] = json!(generation);
    value["generation"] = json!(generation);
    Ok(value)
}

#[cfg(test)]
mod tests;
