//! Versioned agent mutations. The caller authorizes the operation and checks
//! generation inside the transaction. Previews run on a private SQLite copy.
mod archive;
mod folders;
mod materials;
mod study;
#[cfg(test)]
mod tests;

use super::{RestoreItems, Target};
use crate::store::{check_version, clean, entity_version};
use anyhow::{bail, ensure, Context, Result};
pub(crate) use archive::{append_archive, migrate, restore_archive};
pub(crate) use materials::dependencies;
use rmcp::schemars;
use rusqlite::{params, Connection, Transaction};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;

// Omission preserves a value. Null is not a request to clear it.
fn provided<'de, T: Deserialize<'de>, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct UpdateMaterial {
    pub generation: String,
    id: i64,
    expected_version: i64,
    /// New nonempty title, up to 500 characters.
    #[serde(
        default,
        deserialize_with = "provided",
        skip_serializing_if = "Option::is_none"
    )]
    #[schemars(with = "String")]
    title: Option<String>,
    /// Complete Markdown note, up to 1 MiB. An empty string clears the note.
    #[serde(
        default,
        deserialize_with = "provided",
        skip_serializing_if = "Option::is_none"
    )]
    #[schemars(with = "String")]
    body: Option<String>,
    /// HTTP(S) source of a link card. Omit to keep its address and preview.
    #[serde(
        default,
        deserialize_with = "provided",
        skip_serializing_if = "Option::is_none"
    )]
    #[schemars(with = "String")]
    url: Option<String>,
    /// Copy the stored cover of this live material, or use 0 to clear the cover.
    #[serde(
        default,
        deserialize_with = "provided",
        skip_serializing_if = "Option::is_none"
    )]
    #[schemars(with = "i64")]
    cover_material_id: Option<i64>,
    /// Replace live tags with this set. Omit to leave all tags unchanged.
    #[serde(
        default,
        deserialize_with = "provided",
        skip_serializing_if = "Option::is_none"
    )]
    #[schemars(with = "Vec<i64>")]
    tag_ids: Option<Vec<i64>>,
    #[serde(default)]
    pub dry_run: bool,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct MoveMaterials {
    pub generation: String,
    /// 1–500 distinct materials with their current versions.
    items: Vec<Target>,
    /// Destination folder ID, or 0 for Inbox.
    folder: i64,
    #[serde(default)]
    pub dry_run: bool,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct DeleteMaterials {
    pub generation: String,
    /// 1–500 distinct materials with their current versions.
    items: Vec<Target>,
    #[serde(default)]
    pub dry_run: bool,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct UpdateFolder {
    pub generation: String,
    id: i64,
    expected_version: i64,
    /// Unique within the current parent, up to 90 characters.
    name: String,
    #[serde(default)]
    pub dry_run: bool,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct MoveFolder {
    pub generation: String,
    id: i64,
    expected_version: i64,
    /// Destination folder ID, or 0 to make this a top-level project.
    parent: i64,
    #[serde(default)]
    pub dry_run: bool,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct DeleteFolder {
    pub generation: String,
    id: i64,
    expected_version: i64,
    #[serde(default)]
    pub dry_run: bool,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct UpdateStudyList {
    pub generation: String,
    /// Study list ID. Today (1) cannot be renamed.
    id: i64,
    expected_version: i64,
    /// Unique list name, up to 80 characters.
    name: String,
    #[serde(default)]
    pub dry_run: bool,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct DeleteStudyList {
    pub generation: String,
    /// Study list ID. Today (1) cannot be deleted.
    id: i64,
    expected_version: i64,
    #[serde(default)]
    pub dry_run: bool,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ReorderStudyList {
    pub generation: String,
    /// Study list ID, including Today (1).
    id: i64,
    expected_version: i64,
    /// All visible material IDs once each, up to 10,000. Hidden slots stay fixed.
    items: Vec<i64>,
    #[serde(default)]
    pub dry_run: bool,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct SetStudyProgress {
    pub generation: String,
    /// Study list ID, including Today (1).
    id: i64,
    expected_version: i64,
    /// 1–3,000 distinct visible material IDs from this list.
    items: Vec<i64>,
    done: bool,
    #[serde(default)]
    pub dry_run: bool,
}

pub(super) fn change(tx: &Transaction<'_>, tool: &str, args: &Value) -> Result<Value> {
    match tool {
        "update_material" => materials::update(tx, UpdateMaterial::deserialize(args)?),
        "move_materials" => {
            let p = MoveMaterials::deserialize(args)?;
            materials::batch(tx, p.items, materials::Action::Move(p.folder))
        }
        "delete_materials" => {
            let p = DeleteMaterials::deserialize(args)?;
            materials::batch(tx, p.items, materials::Action::Trash)
        }
        "update_folder" => {
            let p = UpdateFolder::deserialize(args)?;
            folders::update(tx, p.id, p.expected_version, Some(p.name), None)
        }
        "move_folder" => {
            let p = MoveFolder::deserialize(args)?;
            folders::update(tx, p.id, p.expected_version, None, Some(p.parent))
        }
        "delete_folder" => {
            let p = DeleteFolder::deserialize(args)?;
            trash(tx, "folder", p.id, p.expected_version)
        }
        "update_study_list" => study::rename(tx, UpdateStudyList::deserialize(args)?),
        "delete_study_list" => {
            let p = DeleteStudyList::deserialize(args)?;
            trash(tx, "study_list", p.id, p.expected_version)
        }
        "reorder_study_list" => study::reorder(tx, ReorderStudyList::deserialize(args)?),
        "set_study_progress" => study::progress(tx, SetStudyProgress::deserialize(args)?),
        "restore_items" => restore(tx, RestoreItems::deserialize(args)?),
        _ => bail!("Неверная команда"),
    }
}

fn name(raw: &str, max: usize) -> Result<String> {
    let value = clean(raw, max);
    ensure!(
        !value.is_empty() && value == raw.trim(),
        "Проверьте название"
    );
    Ok(value)
}

fn available_name(db: &Connection, kind: &str, parent: i64, original: &str) -> Result<String> {
    let (sql, max) = match kind {
        "folder" => (
            "SELECT EXISTS(SELECT 1 FROM folders WHERE coalesce(parent,0)=?1 AND name=?2)",
            90,
        ),
        "study_list" => ("SELECT EXISTS(SELECT 1 FROM plans WHERE name=?2)", 80),
        "board" => (
            "SELECT EXISTS(SELECT 1 FROM boards WHERE scope=?1 AND name=?2)",
            96,
        ),
        _ => bail!("Неверная команда"),
    };
    let mut statement = db.prepare_cached(sql)?;
    let mut candidate = original.to_string();
    let mut number = 2;
    while statement.query_row(params![parent, candidate], |row| row.get::<_, bool>(0))? {
        let suffix = format!(" ({number})");
        candidate = original
            .chars()
            .take(max - suffix.len())
            .collect::<String>()
            + &suffix;
        number += 1;
    }
    Ok(candidate)
}

fn check_targets(items: &[Target]) -> Result<()> {
    let mut unique = HashSet::new();
    ensure!(
        (1..=500).contains(&items.len())
            && items.iter().all(|target| target.id > 0
                && target.expected_version > 0
                && unique.insert(target.id)),
        "Укажите от 1 до 500 разных объектов и их версии"
    );
    Ok(())
}

fn changed(db: &Connection, kind: &str, id: i64, base: i64) -> Result<Value> {
    let version = entity_version(db, kind, id)?;
    let ids = if version == base { vec![] } else { vec![id] };
    Ok(
        json!({"ok":true,"id":id,"kind":kind,"base_version":base,"version":version,
        "changed":version != base,"count":ids.len(),"ids":ids,"warnings":[]}),
    )
}

fn trash(tx: &Transaction<'_>, kind: &str, id: i64, version: i64) -> Result<Value> {
    match kind {
        "folder" => {
            folders::live(tx, id)?;
        }
        "study_list" => {
            study::live(tx, id)?;
        }
        _ => bail!("Неверная команда"),
    }
    check_version(tx, kind, id, version)?;
    trash_one(tx, kind, id)
}

pub(crate) fn trash_one(tx: &Transaction<'_>, kind: &str, id: i64) -> Result<Value> {
    match kind {
        "folder" => folders::trash(tx, id),
        "study_list" => study::trash(tx, id),
        _ => bail!("Неверная команда"),
    }
}

fn check_removed(tx: &Transaction<'_>, kind: &str, id: i64, version: i64) -> Result<()> {
    let sql = match kind {
        "folder" => "SELECT 1 FROM folder_trash WHERE id=?",
        "study_list" => "SELECT 1 FROM study_list_trash WHERE id=?",
        _ => bail!("Неверная команда"),
    };
    tx.query_row(sql, [id], |_| Ok(()))
        .context("Объект не найден в корзине")?;
    check_version(tx, kind, id, version)
}

fn restore(tx: &Transaction<'_>, p: RestoreItems) -> Result<Value> {
    check_targets(&p.items)?;
    if p.kind == "material" {
        return materials::batch(tx, p.items, materials::Action::Restore);
    }
    for target in &p.items {
        check_removed(tx, &p.kind, target.id, target.expected_version)?;
    }
    let order = if p.kind == "folder" {
        folders::recovery_order(tx, &p.items)?
    } else {
        (0..p.items.len()).collect()
    };
    let mut restored = vec![Value::Null; p.items.len()];
    let ids: Vec<_> = p.items.iter().map(|t| t.id).collect();
    let mut warnings = Vec::new();
    for index in order {
        let target = &p.items[index];
        let mut item = restore_one(tx, &p.kind, target.id, target.expected_version)?;
        if p.dry_run {
            // A proposed recovery must not disclose a removed object's name.
            if let Some(fields) = item.as_object_mut() {
                fields.remove("name");
            }
        }
        if let Some(messages) = item["warnings"].as_array() {
            warnings.extend(messages.iter().cloned());
        }
        restored[index] = item;
    }
    // A later restore can affect the contents and version of its parent.
    // Share the ID budget across the batch and report exact totals.
    if p.kind == "folder" {
        for (item, id) in restored.iter_mut().zip(&ids) {
            item["version"] = json!(entity_version(tx, "folder", *id)?);
            item["contents"] = folders::contents(tx, *id, 500 / ids.len())?;
        }
    }
    Ok(
        json!({"ok":true,"changed":true,"kind":p.kind,"ids":ids,"count":ids.len(),
        "items":restored,"warnings":warnings}),
    )
}

pub(crate) fn restore_one(
    tx: &Transaction<'_>,
    kind: &str,
    id: i64,
    version: i64,
) -> Result<Value> {
    check_removed(tx, kind, id, version)?;
    match kind {
        "folder" => folders::restore(tx, id, version),
        "study_list" => study::restore(tx, id, version),
        _ => bail!("Неверная команда"),
    }
}

// This entry point belongs only to the owner's UI. No MCP operation can purge.
pub(crate) fn purge_one(tx: &Transaction<'_>, kind: &str, id: i64, version: i64) -> Result<Value> {
    check_removed(tx, kind, id, version)?;
    match kind {
        "folder" => folders::purge(tx, id)?,
        "study_list" => {
            tx.execute("DELETE FROM study_list_trash WHERE id=?", [id])?;
        }
        _ => bail!("Неверная команда"),
    }
    tx.execute(
        "DELETE FROM entity_versions WHERE kind=? AND id=?",
        params![kind, id],
    )?;
    Ok(json!({"ok":true,"changed":true,"id":id}))
}

pub(crate) fn has_trash(db: &Connection) -> Result<bool> {
    Ok(db.query_row(
        "SELECT EXISTS(SELECT 1 FROM folder_trash UNION ALL SELECT 1 FROM study_list_trash)",
        [],
        |row| row.get(0),
    )?)
}

pub(crate) fn trash_index(db: &Connection) -> Result<Value> {
    let mut result = json!({"folders":[], "studyLists":[]});
    for (field,sql) in [
        ("folders","SELECT f.id,f.name,COALESCE(v.version,1),
          (SELECT count(*) FROM folder_trash_items i WHERE i.folder=f.id)
          FROM folder_trash f LEFT JOIN entity_versions v ON v.kind='folder' AND v.id=f.id ORDER BY f.id"),
        ("studyLists","SELECT p.id,p.name,COALESCE(v.version,1),
          (SELECT count(*) FROM study_list_trash_steps s WHERE s.plan=p.id)
          FROM study_list_trash p LEFT JOIN entity_versions v ON v.kind='study_list' AND v.id=p.id ORDER BY p.id")
    ] {
        result[field] = Value::Array(crate::store::list(db, sql,"id name version count")?);
    }
    Ok(result)
}
