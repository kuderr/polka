use super::{changed, check_targets, name, Target, UpdateMaterial};
use crate::store::{
    apply_change, canonical, check_version, entity_version, find_url, folder_exists, now, previews,
    valid_hash, Request, MB,
};
use anyhow::{ensure, Context, Result};
use rusqlite::{params, Connection, Transaction};
use serde_json::{json, Value};
use std::collections::HashSet;

fn copy_cover(db: &Connection, source: i64) -> Result<(String, String)> {
    if source == 0 {
        return Ok((String::new(), String::new()));
    }
    let (cover, original): (String, String) = db
        .query_row(
            "SELECT cover,original_cover FROM items WHERE id=? AND trashed=0",
            [source],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .context("Материал не найден")?;
    ensure!(
        valid_hash(&cover) && (original.is_empty() || valid_hash(&original)),
        "У карточки нет обложки"
    );
    Ok((cover, original))
}

pub(super) fn update(tx: &Transaction<'_>, p: UpdateMaterial) -> Result<Value> {
    let (kind, title, body, url): (String, String, String, String) = tx
        .query_row(
            "SELECT kind,title,body,url FROM items WHERE id=? AND trashed=0",
            [p.id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .context("Материал не найден")?;
    check_version(tx, "material", p.id, p.expected_version)?;
    let mut fields = Vec::new();
    let mut edit = Request {
        op: "edit".into(),
        id: p.id,
        title,
        body,
        ..Default::default()
    };
    if let Some(value) = p.title {
        let new_title = name(&value, 500)?;
        if new_title != edit.title {
            fields.push("title");
            edit.title = new_title;
        }
    }
    if let Some(value) = p.body {
        ensure!(value.len() <= MB, "Текст длиннее 1 МБ");
        ensure!(!value.contains('\0'), "Проверьте текст заметки");
        if value != edit.body {
            fields.push("body");
            edit.body = value;
        }
    }
    if let Some(value) = p.url {
        ensure!(
            kind == "link" && !value.is_empty() && !value.contains('\0'),
            "Проверьте ссылку"
        );
        // A stored URL may be longer than the input limit after percent encoding.
        // Leave unchanged values alone, including the preview and manual flags.
        if value != url && canonical(&value)?.0 != url {
            fields.push("url");
            edit.url = value;
        }
    }
    let cover = p
        .cover_material_id
        .map(|id| copy_cover(tx, id))
        .transpose()?;
    // A new link invalidates only automatic preview metadata. Describe the
    // change without including either the old description or a media key.
    let mut reset = Vec::new();
    if !edit.url.is_empty() {
        let (description, automatic): (bool, bool) = tx.query_row(
            "SELECT description<>'', (manual&2)=0 AND cover<>'' FROM items WHERE id=?",
            [p.id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        if description {
            reset.push("description");
        }
        if automatic && cover.is_none() {
            reset.push("cover");
        }
    }
    let preview_pending = !edit.url.is_empty() && previews(tx)?;
    if !fields.is_empty() {
        apply_change(tx, edit)?;
    }
    if let Some((image, original)) = cover {
        if tx.execute(
            "UPDATE items SET cover=?1,original_cover=?2,manual=manual|2,updated=max(updated+1,?3)
             WHERE id=?4 AND trashed=0 AND (cover<>?1 OR original_cover<>?2 OR (manual&2)=0)",
            params![image, original, now(), p.id],
        )? != 0
        {
            fields.push("cover");
        }
    }
    if let Some(ids) = p.tag_ids {
        ensure!(
            ids.iter().all(|id| *id > 0) && ids.iter().collect::<HashSet<_>>().len() == ids.len(),
            "Укажите разные теги"
        );
        if crate::tags::assign(tx, &[p.id], &ids, &[], "replace")? != 0 {
            fields.push("tag_ids");
        }
    }
    let mut result = changed(tx, "material", p.id, p.expected_version)?;
    result["fields"] = json!(fields);
    result["preview_pending"] = json!(preview_pending);
    if !reset.is_empty() {
        result["reset_fields"] = json!(reset);
        result["warnings"] = json!(["preview_reset"]);
    }
    result["tag_ids"] = json!(crate::tags::live_ids(tx, p.id)?);
    Ok(result)
}

#[derive(Clone, Copy)]
pub(super) enum Action {
    Move(i64),
    Trash,
    Restore,
}

pub(super) fn batch(tx: &Transaction<'_>, items: Vec<Target>, action: Action) -> Result<Value> {
    check_targets(&items)?;
    let restoring = matches!(action, Action::Restore);
    if let Action::Move(folder) = action {
        folder_exists(tx, folder)?;
    }
    let mut targets = Vec::new();
    let mut ids = Vec::new();
    let mut statement = tx.prepare_cached(
        "SELECT coalesce(folder,0),canonical FROM items WHERE id=? AND (trashed<>0)=?",
    )?;
    for target in items {
        let (source, key): (i64, String) = statement
            .query_row(params![target.id, restoring], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .context("Материал не найден")?;
        check_version(tx, "material", target.id, target.expected_version)?;
        if !matches!(action, Action::Move(folder) if source == folder) {
            ids.push(target.id);
        }
        targets.push((target, source, key));
    }

    match action {
        Action::Move(folder) => {
            apply_change(
                tx,
                Request {
                    op: "move".into(),
                    folder,
                    ids: ids.clone(),
                    ..Default::default()
                },
            )?;
        }
        Action::Trash => {
            apply_change(
                tx,
                Request {
                    op: "trash".into(),
                    trashed: true,
                    ids: ids.clone(),
                    ..Default::default()
                },
            )?;
        }
        Action::Restore => {
            // Validate against earlier members of this transaction as well.
            // Two different YouTube timestamp spellings can point at one card.
            for (target, _, key) in &targets {
                ensure!(
                    key.is_empty() || find_url(tx, key)?.is_none(),
                    "Такая ссылка уже есть на полке"
                );
                apply_change(
                    tx,
                    Request {
                        op: "trash".into(),
                        ids: vec![target.id],
                        ..Default::default()
                    },
                )?;
            }
        }
    }
    let mut versions = Vec::new();
    for (target, source, _) in targets {
        let current = entity_version(tx, "material", target.id)?;
        let mut row = json!({"id":target.id,"base_version":target.expected_version,
            "version":current,"changed":target.expected_version != current});
        if let Action::Move(folder) = action {
            row["from"] = json!(source);
            row["folder"] = json!(folder);
        }
        if restoring {
            row["folder"] = json!(source);
        }
        versions.push(row);
    }
    let mut result = json!({"ok":true,"changed":!ids.is_empty(),"count":ids.len(),"ids":ids,
        "kind":"material","items":versions,"warnings":[]});
    match action {
        Action::Move(folder) => result["folder"] = json!(folder),
        Action::Trash => result["trashed"] = json!(true),
        Action::Restore => result["trashed"] = json!(false),
    }
    dependencies(tx, &ids, &mut result)?;
    Ok(result)
}

pub(crate) fn dependencies(db: &Connection, ids: &[i64], result: &mut Value) -> Result<()> {
    let mut statement = db.prepare(
        "SELECT board FROM board_cards WHERE item IN (SELECT value FROM json_each(?))
         GROUP BY board ORDER BY board",
    )?;
    let mut rows = statement.query([serde_json::to_string(ids)?])?;
    let mut boards = Vec::new();
    let mut count = 0;
    while let Some(row) = rows.next()? {
        if count < 500 {
            boards.push(row.get::<_, i64>(0)?);
        }
        count += 1;
    }
    result["board_ids"] = json!(boards);
    result["board_count"] = json!(count);
    if count > boards.len() {
        if let Some(warnings) = result["warnings"].as_array_mut() {
            warnings.push(json!("board_ids_truncated"));
        } else {
            result["warnings"] = json!(["board_ids_truncated"]);
        }
    }
    Ok(())
}
