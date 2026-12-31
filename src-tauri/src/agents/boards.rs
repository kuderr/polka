//! Versioned board writes. The shared agent dispatcher authorizes this exact
//! action and generation in the caller's transaction, including for previews.
mod patch;
mod schema;
#[cfg(test)]
mod tests;

use super::{reads, RestoreItems};
use crate::{
    board,
    store::{self, Request},
};
use anyhow::{bail, ensure, Context, Result};
use rusqlite::{Connection, Transaction};
pub(crate) use schema::{
    DeleteBoard, ListBoardVersions, PatchBoard, RestoreBoardVersion, UpdateBoard,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashSet;

pub(super) fn read(db: &Connection, tool: &str, args: &Value) -> Result<Value> {
    ensure!(tool == "list_board_versions", "Unknown board read");
    let input = ListBoardVersions::deserialize(args)?;
    reads::check_library(db, input.generation.as_deref())?;
    reads::check_version(db, "board", input.id, input.expected_version)?;
    let mut result = board::versions(db, input.id)?;
    result["generation"] = json!(store::generation(db)?);
    Ok(result)
}

pub(super) fn change(tx: &Transaction<'_>, tool: &str, args: &Value) -> Result<Value> {
    if tool == "restore_items" {
        return restore_items(tx, RestoreItems::deserialize(args)?);
    }
    let id = args["id"].as_i64().context("Missing board ID")?;
    let version = args["expected_version"]
        .as_i64()
        .context("Missing board version")?;
    reads::check_version(tx, "board", id, Some(version))?;
    if tool == "delete_board" {
        let _ = DeleteBoard::deserialize(args)?;
        let mut result = board::change(
            tx,
            &Request {
                op: "trashBoard".into(),
                id,
                version,
                ..Default::default()
            },
        )?;
        result["changed"] = json!(true);
        result["base_version"] = json!(version);
        result["trash_id"] = json!(id);
        result["diff"] = json!({"trashed":[id]});
        return Ok(result);
    }

    let edit = reads::BoardEdit::load(tx, id)?;
    let current = &edit.original;
    let base = &current["scene"];
    let visible = &edit.visible;
    let mut require_confirmation = false;
    let mut snapshot = None;
    let mut next = match tool {
        "patch_board" => patch::apply(visible.clone(), PatchBoard::deserialize(args)?)?,
        "update_board" => {
            let input = UpdateBoard::deserialize(args)?;
            edit.verify_complete(&input.read_token)?;
            require_confirmation = !input.allow_removals && !input.dry_run;
            let mut next = serde_json::to_value(input.scene)?;
            patch::inherit(visible, &mut next)?;
            next
        }
        "restore_board_version" => {
            let input = RestoreBoardVersion::deserialize(args)?;
            snapshot = Some(input.version);
            board::historical_scene(tx, id, input.version)?
        }
        _ => bail!("Unknown board change"),
    };
    if snapshot.is_none() {
        patch::protect(visible, &next)?;
        edit.restore_protected(&mut next)?;
    }
    patch::validate_references(tx, base, visible, &mut next, snapshot.is_some())?;
    drop(edit.visible);
    let scene: board::Scene = serde_json::from_value(next)?;
    let proposed = board::scene_value(&scene)?;
    let (diff, graph_changed) = patch::diff(base, &proposed)?;
    let mut warnings = Vec::new();
    if ["nodes", "edges"].iter().any(|key| {
        diff[*key]["removed"]
            .as_array()
            .is_some_and(|ids| !ids.is_empty())
    }) {
        ensure!(
            !require_confirmation,
            "Preview omitted elements with dry_run, then set allow_removals to confirm"
        );
        warnings.push("Review removed elements, including affected connectors. Incoming links to missing blocks will open the board.");
    }
    let changed = snapshot.is_some() || graph_changed;
    drop(proposed);
    let mut result = json!({"id":id,"changed":changed,"base_version":version,"version":version,"diff":diff,"warnings": warnings});
    if changed {
        // Keep all table/index/mark and history maintenance on the same path
        // as a client edit. The agent cannot choose the scope or rename here.
        let saved = board::change(
            tx,
            &Request {
                op: "saveBoard".into(),
                agent: true,
                id,
                version,
                generation: store::generation(tx)?,
                board_format: 4,
                scope: current["scope"].as_i64().context("Invalid board scope")?,
                name: current["name"]
                    .as_str()
                    .context("Invalid board name")?
                    .into(),
                scene: Some(scene),
                ..Default::default()
            },
        )?;
        result["version"] = saved["version"].clone();
    }
    if let Some(restored) = snapshot {
        result["restored_version"] = json!(restored);
    }
    Ok(result)
}

fn restore_items(tx: &Transaction<'_>, input: RestoreItems) -> Result<Value> {
    ensure!(
        input.kind == "board" && (1..=500).contains(&input.items.len()),
        "Expected 1–500 boards"
    );
    let mut seen = HashSet::new();
    for target in &input.items {
        ensure!(seen.insert(target.id), "Duplicate board ID");
        store::check_version(tx, "board", target.id, target.expected_version)?;
    }
    let mut restored = Vec::new();
    let mut warnings = Vec::new();
    for target in input.items {
        let (name, scope): (String, i64) = tx
            .query_row(
                "SELECT name,scope FROM board_trash WHERE id=?",
                [target.id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .context("Доска не найдена")?;
        let mut row = board::change(
            tx,
            &Request {
                op: "restoreBoard".into(),
                id: target.id,
                version: target.expected_version,
                ..Default::default()
            },
        )?;
        row["base_version"] = json!(target.expected_version);
        if row["name"] != name || row["scope"] != scope {
            warnings.push(json!({"id":target.id,"original_name":name,"original_scope":scope,"name":row["name"],"scope":row["scope"]}));
        }
        restored.push(row);
    }
    Ok(
        json!({"changed":true,"count":restored.len(),"kind":"board","restored":restored,"warnings":warnings}),
    )
}
