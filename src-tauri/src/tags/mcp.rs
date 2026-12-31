//! Strict tool schemas. The MCP dispatcher checks rights and generation inside
//! the transaction and runs previews against a private in-memory database.
use super::{
    assign, catalog, change, check_version, edit, entity_version, key, live_ids, lookup, Edit,
    Request, INVALID, MAX_TAGS,
};
use crate::{
    agents::{entities, RestoreItems, Target},
    store::{check_generation, generation, Conflict},
};
use anyhow::{bail, ensure, Result};
use rmcp::schemars;
use rusqlite::{Connection, Transaction};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;

#[derive(Debug, Default, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub(crate) struct ListTags {
    /// Case-insensitive substring in the tag name. A leading # is optional.
    query: String,
    /// Number to skip. Use next_offset to continue a page.
    offset: usize,
    /// Defaults to 50. Maximum 100.
    limit: usize,
    /// library_id from the previous page, to reject a replaced library.
    generation: Option<String>,
    /// Dictionary version from the previous page, to reject stale results.
    expected_version: Option<i64>,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct CreateTag {
    /// library_id from library_overview.
    pub generation: String,
    /// Up to 100 characters. A matching live name returns the same ID.
    name: String,
    /// Hex #rrggbb or an empty string. Existing colors are preserved.
    #[serde(default)]
    color: String,
    /// Optional unique retry key for this creation.
    pub request_id: Option<String>,
    #[serde(default)]
    pub dry_run: bool,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
enum Mode {
    Add,
    Remove,
    Replace,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct SetMaterialTags {
    pub generation: String,
    /// 1–500 distinct materials with their current versions.
    items: Vec<Target>,
    /// Use replace only when explicitly requested. Preview removed tags first.
    mode: Mode,
    /// Up to 128 distinct live IDs. Only replace accepts [] to clear live tags.
    tag_ids: Vec<i64>,
    #[serde(default)]
    pub dry_run: bool,
}

fn provided<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
    String::deserialize(d).map(Some)
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct UpdateTag {
    pub generation: String,
    id: i64,
    expected_version: i64,
    /// New name, up to 100 characters. Omit to keep the current name.
    #[serde(
        default,
        deserialize_with = "provided",
        skip_serializing_if = "Option::is_none"
    )]
    #[schemars(with = "String")]
    name: Option<String>,
    /// Hex #rrggbb or an empty string to remove color. Omit to keep it.
    #[serde(
        default,
        deserialize_with = "provided",
        skip_serializing_if = "Option::is_none"
    )]
    #[schemars(with = "String")]
    color: Option<String>,
    #[serde(default)]
    pub dry_run: bool,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct DeleteTag {
    pub generation: String,
    id: i64,
    expected_version: i64,
    #[serde(default)]
    pub dry_run: bool,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct MergeTags {
    pub generation: String,
    /// Source tag to replace throughout the library.
    id: i64,
    expected_version: i64,
    /// Destination tag. Its name, color and local pin styles take precedence.
    to: i64,
    /// Destination tag version from list_tags.
    to_version: i64,
    #[serde(default)]
    pub dry_run: bool,
}

pub(crate) fn agent_read(db: &Connection, tool: &str, args: &Value) -> Result<Value> {
    ensure!(tool == "list_tags", "Неизвестная команда");
    let p = ListTags::deserialize(args)?;
    if let Some(expected) = &p.generation {
        ensure!(!expected.is_empty(), INVALID);
        check_generation(db, expected)?;
    }
    // Both counters are monotonic within a generation. Fresh inserts do not
    // have a version row yet. Deleted tags retain their version tombstone.
    let version: i64 = db.query_row(
        "SELECT 1+coalesce((SELECT seq FROM sqlite_sequence WHERE name='tags'),0)
          +coalesce(sum(version),0) FROM entity_versions WHERE kind='tag'",
        [],
        |r| r.get(0),
    )?;
    if p.expected_version.is_some_and(|v| v != version) {
        bail!(Conflict {
            kind: "tags".into(),
            id: 0,
            current_version: Some(version)
        });
    }
    ensure!(
        p.query.chars().count() <= 500 && p.offset <= i64::MAX as usize,
        INVALID
    );
    let query = key(p.query.trim().trim_start_matches('#').trim());
    let limit = if p.limit == 0 { 50 } else { p.limit.min(100) };
    let total: i64 = db.query_row(
        "SELECT count(*) FROM tags WHERE trashed=0 AND instr(normalized,?)>0",
        [&query],
        |r| r.get(0),
    )?;
    let offset = i64::try_from(p.offset)?;
    let tags = catalog::list(db, true, &query, offset, limit as i64)?;
    let next = offset.saturating_add(tags.len() as i64);
    Ok(
        json!({"tags":tags,"total":total,"next_offset":(next<total).then_some(next),
        "version":version,"library_id":generation(db)?}),
    )
}

fn check_targets(tx: &Transaction<'_>, kind: &str, items: &[Target]) -> Result<Vec<i64>> {
    ensure!((1..=500).contains(&items.len()), INVALID);
    let mut ids = Vec::new();
    let mut seen = HashSet::new();
    for target in items {
        ensure!(target.id > 0 && seen.insert(target.id), INVALID);
        check_version(tx, kind, target.id, target.expected_version)?;
        if kind == "tag" {
            lookup(tx, target.id, true)?;
        } else {
            ensure!(
                tx.prepare_cached("SELECT 1 FROM items WHERE id=? AND trashed=0")?
                    .exists([target.id])?,
                "Материал не найден"
            );
        }
        ids.push(target.id);
    }
    Ok(ids)
}

fn set(tx: &Transaction<'_>, p: SetMaterialTags) -> Result<Value> {
    let ids = check_targets(tx, "material", &p.items)?;
    let mode = match p.mode {
        Mode::Add => "add",
        Mode::Remove => "remove",
        Mode::Replace => "replace",
    };
    ensure!(
        (mode == "replace" || !p.tag_ids.is_empty())
            && p.tag_ids.len() <= MAX_TAGS
            && p.tag_ids.iter().collect::<HashSet<_>>().len() == p.tag_ids.len(),
        INVALID
    );
    let before = ids
        .iter()
        .map(|&id| live_ids(tx, id))
        .collect::<Result<Vec<_>>>()?;
    let count = assign(tx, &ids, &p.tag_ids, &[], mode)?;
    let mut items = Vec::new();
    let mut changed_ids = Vec::new();
    for (target, old) in p.items.iter().zip(before) {
        let id = target.id;
        let new = live_ids(tx, id)?;
        let changed = old != new;
        if changed {
            changed_ids.push(id);
        }
        let removed = old
            .iter()
            .filter(|v| new.binary_search(v).is_err())
            .collect::<Vec<_>>();
        let added = new
            .iter()
            .filter(|v| old.binary_search(v).is_err())
            .collect::<Vec<_>>();
        items.push(
            json!({"id":id,"changed":changed,"base_version":target.expected_version,
            "version":entity_version(tx,"material",id)?,"added":added,"removed":removed}),
        );
    }
    let mut out = json!({"changed":count!=0,"count":count,"ids":changed_ids,"mode":mode,
        "items":items, "warnings":[]});
    entities::dependencies(tx, &changed_ids, &mut out)?;
    Ok(out)
}

fn restore(tx: &Transaction<'_>, p: RestoreItems) -> Result<Value> {
    ensure!(p.kind == "tag", INVALID);
    let ids = check_targets(tx, "tag", &p.items)?;
    let mut rows = Vec::new();
    for target in p.items {
        let row = edit(tx, target.id, target.expected_version, Edit::Restore, false)?;
        rows.push(row);
    }
    Ok(
        json!({"changed":true,"ids":ids,"items":rows,"kind":"tag","count":ids.len(),"trashed":false}),
    )
}

pub(crate) fn agent_change(tx: &Transaction<'_>, tool: &str, args: &Value) -> Result<Value> {
    let mut out = match tool {
        "create_tag" => {
            let p = CreateTag::deserialize(args)?;
            let (id, changed) = super::create(tx, &p.name, &p.color)?;
            let (name, color) = lookup(tx, id, false)?;
            json!({"id":id,"name":name,"color":color,"changed":changed,"duplicate":!changed,
                "version":entity_version(tx,"tag",id)?})
        }
        "set_material_tags" => set(tx, SetMaterialTags::deserialize(args)?)?,
        "update_tag" => {
            let p = UpdateTag::deserialize(args)?;
            edit(
                tx,
                p.id,
                p.expected_version,
                Edit::Update {
                    name: p.name.as_deref(),
                    tint: p.color.as_deref(),
                },
                true,
            )?
        }
        "delete_tag" => {
            let p = DeleteTag::deserialize(args)?;
            edit(tx, p.id, p.expected_version, Edit::Delete, true)?
        }
        "merge_tags" => {
            let p = MergeTags::deserialize(args)?;
            let mut out = change(
                tx,
                &Request {
                    op: "mergeTags".into(),
                    id: p.id,
                    version: p.expected_version,
                    to: p.to,
                    to_version: p.to_version,
                    agent: true,
                    ..Default::default()
                },
            )?;
            let Some(fields) = out.as_object_mut() else {
                bail!(INVALID)
            };
            for (ui, agent) in [
                ("colorConflict", "color_conflict"),
                ("pinConflicts", "pin_conflicts"),
                ("duplicatePins", "duplicate_pins"),
                ("localAssignments", "local_assignments"),
            ] {
                if let Some(value) = fields.remove(ui) {
                    fields.insert(agent.into(), value);
                }
            }
            out["base_version"] = json!(p.to_version);
            out
        }
        "restore_items" => restore(tx, RestoreItems::deserialize(args)?)?,
        _ => bail!("Неизвестная команда"),
    };
    out["ok"] = json!(true);
    if out.get("warnings").is_none() {
        let mut warnings = Vec::new();
        if out["boards"].as_u64().unwrap_or_default() > 100 {
            warnings.push("board_ids_truncated");
        }
        if out["color_conflict"] == true || out["pin_conflicts"].as_u64().unwrap_or_default() > 0 {
            warnings.push("target_color_wins");
        }
        out["warnings"] = json!(warnings);
    }
    Ok(out)
}
