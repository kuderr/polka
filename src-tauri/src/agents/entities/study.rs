use super::{available_name, changed, name, ReorderStudyList, SetStudyProgress, UpdateStudyList};
use crate::store::{apply_change, check_version, entity_version, Request};
use anyhow::{ensure, Context, Result};
use rusqlite::{params, Connection, Transaction};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

pub(super) fn live(db: &Connection, id: i64) -> Result<String> {
    db.query_row("SELECT name FROM plans WHERE id=?", [id], |row| row.get(0))
        .context("Список не найден")
}

pub(super) fn rename(tx: &Transaction<'_>, p: UpdateStudyList) -> Result<Value> {
    ensure!(p.id != 1, "Нельзя переименовать стандартный список");
    let old = live(tx, p.id)?;
    check_version(tx, "study_list", p.id, p.expected_version)?;
    let next = name(&p.name, 80)?;
    if next != old {
        apply_change(
            tx,
            Request {
                op: "plan".into(),
                id: p.id,
                name: next.clone(),
                ..Default::default()
            },
        )?;
    }
    let mut result = changed(tx, "study_list", p.id, p.expected_version)?;
    result["name"] = json!(next);
    Ok(result)
}

pub(super) fn reorder(tx: &Transaction<'_>, p: ReorderStudyList) -> Result<Value> {
    live(tx, p.id)?;
    check_version(tx, "study_list", p.id, p.expected_version)?;
    ensure!(p.items.len() <= 10_000, "Слишком много шагов в запросе");

    // Preserve the actual position column, including gaps and any positions
    // occupied by hidden cards. Never read or return a hidden material ID.
    let mut query = tx.prepare(
        "SELECT s.item,s.position FROM steps s JOIN items i ON i.id=s.item
         WHERE s.plan=? AND i.trashed=0 ORDER BY s.position LIMIT ?",
    )?;
    let visible = query
        .query_map(params![p.id, p.items.len() as i64 + 1], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    ensure!(
        visible.len() == p.items.len(),
        "Список изменился. Обновите его"
    );
    let mut positions: HashMap<_, _> = visible.iter().copied().collect();
    let mut moves = Vec::new();
    for (&id, (_, to)) in p.items.iter().zip(visible) {
        let from = positions.remove(&id).context("Шаг не найден")?;
        if from != to {
            moves.push((id, from, to));
        }
    }
    let mut update = tx.prepare("UPDATE steps SET position=? WHERE plan=? AND item=?")?;
    for &(id, _, to) in &moves {
        ensure!(update.execute(params![to, p.id, id])? == 1, "Шаг не найден");
    }
    let mut result = changed(tx, "study_list", p.id, p.expected_version)?;
    result["step_count"] = json!(moves.len());
    result["moves"] = json!(moves
        .into_iter()
        .map(|(item, from, to)| json!({"item":item,"from":from,"to":to}))
        .collect::<Vec<_>>());
    Ok(result)
}

pub(super) fn progress(tx: &Transaction<'_>, p: SetStudyProgress) -> Result<Value> {
    live(tx, p.id)?;
    check_version(tx, "study_list", p.id, p.expected_version)?;
    ensure!(!p.items.is_empty(), "Укажите шаги списка");
    ensure!(
        (1..=3000).contains(&p.items.len()),
        "Слишком много шагов в запросе"
    );
    let mut query = tx.prepare(
        "SELECT s.done FROM steps s JOIN items i ON i.id=s.item
         WHERE s.plan=? AND s.item=? AND i.trashed=0",
    )?;
    let mut seen = HashSet::new();
    let mut ids = Vec::new();
    for id in p.items {
        ensure!(seen.insert(id), "Шаг не найден");
        let done: bool = query
            .query_row(params![p.id, id], |row| row.get(0))
            .context("Шаг не найден")?;
        if done != p.done {
            ids.push(id);
        }
    }
    if !ids.is_empty() {
        apply_change(
            tx,
            Request {
                op: "done".into(),
                plan: p.id,
                done: p.done,
                ids: ids.clone(),
                ..Default::default()
            },
        )?;
    }
    let mut result = changed(tx, "study_list", p.id, p.expected_version)?;
    result["step_count"] = json!(ids.len());
    result["step_ids"] = json!(ids);
    result["done"] = json!(p.done);
    Ok(result)
}

fn visible_count(db: &Connection, id: i64) -> Result<i64> {
    Ok(db.query_row(
        "SELECT count(*) FROM steps s JOIN items i ON i.id=s.item WHERE s.plan=? AND i.trashed=0",
        [id],
        |r| r.get(0),
    )?)
}

pub(super) fn trash(tx: &Transaction<'_>, id: i64) -> Result<Value> {
    ensure!(id != 1, "Нельзя удалить стандартный список");
    live(tx, id)?;
    let base = entity_version(tx, "study_list", id)?;
    let count = visible_count(tx, id)?;
    tx.execute(
        "INSERT INTO study_list_trash SELECT id,name FROM plans WHERE id=?",
        [id],
    )?;
    tx.execute(
        "INSERT INTO study_list_trash_steps(plan,item,position,done)
         SELECT plan,item,position,done FROM steps WHERE plan=?",
        [id],
    )?;
    tx.execute("DELETE FROM plans WHERE id=?", [id])?;
    let mut result = changed(tx, "study_list", id, base)?;
    result["step_count"] = json!(count);
    result["trashed"] = json!(true);
    Ok(result)
}

pub(super) fn restore(tx: &Transaction<'_>, id: i64, base: i64) -> Result<Value> {
    let old: String = tx.query_row("SELECT name FROM study_list_trash WHERE id=?", [id], |r| {
        r.get(0)
    })?;
    let next = available_name(tx, "study_list", 0, &old)?;
    tx.execute("INSERT INTO plans(id,name) VALUES(?,?)", params![id, next])?;
    tx.execute(
        "INSERT INTO steps(plan,item,position,done)
         SELECT plan,item,position,done FROM study_list_trash_steps WHERE plan=?",
        [id],
    )?;
    tx.execute("DELETE FROM study_list_trash WHERE id=?", [id])?;
    let mut result = changed(tx, "study_list", id, base)?;
    result["name"] = json!(next);
    result["step_count"] = json!(visible_count(tx, id)?);
    result["trashed"] = json!(false);
    if next != old {
        result["warnings"] = json!(["name_conflict"]);
    }
    Ok(result)
}
