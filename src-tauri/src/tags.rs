//! Tags are shared across the library. A board pin is an ordered reference
//! inside the scene. The SQL index below is derived, never a second authority.
mod catalog;
mod mcp;
mod merge;
#[cfg(test)]
mod tests;

pub(crate) use catalog::{append, restore};
pub(crate) use mcp::{
    agent_change, agent_read, CreateTag, DeleteTag, ListTags, MergeTags, SetMaterialTags, UpdateTag,
};

use crate::store::{check_version, entity_version, Request};
use anyhow::{bail, ensure, Context, Result};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashSet};
use unicode_normalization::UnicodeNormalization;

const MAX_NAME: usize = 100;
const MAX_TAGS: usize = 128;
const MAX_ID: i64 = 9_007_199_254_740_000;
const INVALID: &str = "Проверьте список тегов";
const MISSING: &str = "Тег недоступен";
const DUPLICATE: &str = "Тег с таким названием уже есть";
const LIMIT: &str = "На карточке может быть до 128 тегов, включая удалённые";
const INVALID_BATCH: &str = "Разделите изменение тегов на несколько частей";

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct MaterialTagGroup {
    tag_id: i64,
    ids: Vec<i64>,
}

// A color preview can include both endpoints of each of the board's 5,000
// connectors. One material can participate in several distinct directions.
const MAX_GROUP_LINKS: usize = 2 * 5_000;
const MAX_GROUP_ITEMS: usize = 3_000;

// A pin and multiple local assignments to the same tag share one index row.
// Only a real change of slot, color or use count invalidates a merge preview.
// The short-lived stale bit lets an edit remove absent keys without deleting
// and recreating every index row on a simple move of a node.
fn index_boards(row: &str, from: &str) -> String {
    format!(
        r#"INSERT INTO board_tags(board,tag,position,color,uses,stale)
           SELECT board,tag,min(position),max(color),sum(uses),0 FROM (
             SELECT {row}.id AS board, json_extract(p.value,'$.tag') AS tag, p.key AS position,
                    ifnull(json_extract(p.value,'$.color'),'') AS color, 0 AS uses
             FROM {from} json_each(CASE WHEN instr({row}.scene,'"pins"') THEN {row}.scene END,'$.pins') p
             UNION ALL
             SELECT {row}.id,t.value,NULL,'',1
             FROM {from} json_each(CASE WHEN instr({row}.scene,'"tagIds"') THEN {row}.scene END,'$.nodes') n,
                  json_each(n.value,'$.tagIds') t
             UNION ALL
             SELECT {row}.id,t.value,NULL,'',1
             FROM {from} json_each(CASE WHEN instr({row}.scene,'"tagIds"') THEN {row}.scene END,'$.edges') e,
                  json_each(e.value,'$.tagIds') t
           ) WHERE TRUE GROUP BY board,tag
           ON CONFLICT(board,tag) DO UPDATE SET position=excluded.position,
               color=excluded.color,uses=excluded.uses,stale=0;"#
    )
}

pub(crate) fn migrate(db: &Connection) -> Result<()> {
    let tx = db.unchecked_transaction()?;
    // Rebuild only the derived index from early v4 test profiles. No v3
    // scene can contain a pin or an object assignment.
    let old_index: bool = tx.query_row(
        "SELECT count(*)>0 AND sum(name='uses')=0 FROM pragma_table_info('board_tags')",
        [],
        |r| r.get(0),
    )?;
    if old_index {
        tx.execute_batch(
            "DROP TRIGGER IF EXISTS index_tags; DROP TRIGGER IF EXISTS reindex_tags;
            DROP TABLE board_tags;",
        )?;
    }
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS tags(
            id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, normalized TEXT NOT NULL,
            color TEXT NOT NULL DEFAULT '', trashed INTEGER NOT NULL DEFAULT 0 CHECK(trashed IN (0,1)));
         CREATE UNIQUE INDEX IF NOT EXISTS live_tag_name ON tags(normalized) WHERE trashed=0;
         CREATE TABLE IF NOT EXISTS item_tags(
            item INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
            tag INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
            PRIMARY KEY(item,tag)) WITHOUT ROWID;
         CREATE INDEX IF NOT EXISTS items_by_tag ON item_tags(tag,item);
         CREATE INDEX IF NOT EXISTS tag_hidden_items ON items(id) WHERE trashed<>0;
         CREATE TABLE IF NOT EXISTS board_tags(
            board INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
            tag INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
            position INTEGER, color TEXT NOT NULL, uses INTEGER NOT NULL, stale INTEGER NOT NULL,
            PRIMARY KEY(board,tag)) WITHOUT ROWID;
         CREATE INDEX IF NOT EXISTS boards_by_tag ON board_tags(tag,board);",
    )?;
    let index = index_boards("new", "");
    tx.execute_batch(&format!(
        "CREATE TRIGGER IF NOT EXISTS index_tags AFTER INSERT ON boards BEGIN
             {index}
         END;
         CREATE TRIGGER IF NOT EXISTS reindex_tags AFTER UPDATE OF scene ON boards BEGIN
             UPDATE board_tags SET stale=1 WHERE board=old.id;
             {index}
             DELETE FROM board_tags WHERE board=old.id AND stale=1;
         END;"
    ))?;
    if old_index {
        tx.execute_batch(&index_boards("b", "boards b,"))?;
    }
    tx.commit()?;
    Ok(())
}

fn key(name: &str) -> String {
    name.nfkc().collect::<String>().to_lowercase()
}

fn label(input: &str) -> Result<&str> {
    let name = input.trim().trim_start_matches('#').trim();
    ensure!(
        !name.is_empty()
            && !name.starts_with('#')
            && name.chars().count() <= MAX_NAME
            && !name.chars().any(char::is_control),
        "Введите название тега до 100 символов"
    );
    Ok(name)
}

pub(crate) fn validate_names(names: &[String]) -> Result<()> {
    ensure!(names.len() <= MAX_TAGS, LIMIT);
    for name in names {
        label(name)?;
    }
    Ok(())
}

fn color(value: &str) -> Result<String> {
    ensure!(
        value.is_empty()
            || (value.len() == 7
                && value.starts_with('#')
                && value[1..].bytes().all(|c| c.is_ascii_hexdigit())),
        "Проверьте цвет тега"
    );
    Ok(value.to_ascii_lowercase())
}

fn find(db: &Connection, normalized: &str) -> Result<Option<i64>> {
    Ok(db
        .prepare_cached("SELECT id FROM tags WHERE normalized=? AND trashed=0")?
        .query_row([normalized], |row| row.get(0))
        .optional()?)
}

fn lookup(db: &Connection, id: i64, trashed: bool) -> Result<(String, String)> {
    db.prepare_cached("SELECT name,color FROM tags WHERE id=? AND trashed=?")?
        .query_row(params![id, trashed], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()?
        .context(MISSING)
}

// Creating an existing tag must never recolor or untrash it, including through
// an add-only capture. A name from Trash can be reused without revealing it.
fn create(tx: &Transaction<'_>, input: &str, tint: &str) -> Result<(i64, bool)> {
    let name = label(input)?;
    let color = color(tint)?;
    let normalized = key(name);
    if let Some(id) = find(tx, &normalized)? {
        return Ok((id, false));
    }
    tx.prepare_cached("INSERT INTO tags(name,normalized,color) VALUES(?,?,?)")?
        .execute(params![name, normalized, color])?;
    Ok((tx.last_insert_rowid(), true))
}

pub(crate) fn live_ids(db: &Connection, item: i64) -> Result<Vec<i64>> {
    let mut q = db.prepare_cached(
        "SELECT t.tag FROM item_tags t JOIN tags d ON t.tag=d.id
         WHERE t.item=? AND d.trashed=0 ORDER BY t.tag",
    )?;
    let ids = q
        .query_map([item], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(ids)
}

fn resolve(
    tx: &Transaction<'_>,
    ids: &[i64],
    names: &[String],
    mode: &str,
) -> Result<BTreeSet<i64>> {
    ensure!(matches!(mode, "add" | "replace" | "remove"), INVALID);
    ensure!(ids.len() + names.len() <= MAX_TAGS, LIMIT);
    let mut tags = BTreeSet::new();
    for &id in ids {
        lookup(tx, id, false)?;
        tags.insert(id);
    }
    for name in names {
        if mode == "remove" {
            if let Some(id) = find(tx, &key(label(name)?))? {
                tags.insert(id);
            }
        } else {
            tags.insert(create(tx, name, "")?.0);
        }
    }
    Ok(tags)
}

/// Replace only the visible subset. Hidden memberships must survive a save
/// made while their tags are in Trash. No-op assignments never bump a version.
pub(crate) fn assign(
    tx: &Transaction<'_>,
    ids: &[i64],
    tag_ids: &[i64],
    names: &[String],
    mode: &str,
) -> Result<usize> {
    if ids.is_empty() {
        return Ok(0);
    }
    ensure!(ids.len() <= 200_000, INVALID_BATCH);
    let wanted = resolve(tx, tag_ids, names, mode)?;
    let mut live = tx.prepare_cached("SELECT 1 FROM items WHERE id=? AND trashed=0")?;
    let mut existing = tx.prepare_cached(
        "SELECT t.tag,d.trashed FROM item_tags t JOIN tags d ON t.tag=d.id WHERE t.item=?",
    )?;
    let mut add = tx.prepare_cached("INSERT INTO item_tags(item,tag) VALUES(?,?)")?;
    let mut remove = tx.prepare_cached("DELETE FROM item_tags WHERE item=? AND tag=?")?;
    let mut seen = HashSet::new();
    let mut changes = 0;
    let mut count = 0;
    for &item in ids {
        ensure!(
            seen.insert(item) && live.exists([item])?,
            "Материал не найден"
        );
        let mut current = BTreeSet::new();
        let mut hidden = 0;
        let mut rows = existing.query([item])?;
        while let Some(row) = rows.next()? {
            if row.get::<_, bool>(1)? {
                hidden += 1;
            } else {
                current.insert(row.get::<_, i64>(0)?);
            }
        }
        let next: BTreeSet<_> = match mode {
            "add" => current.union(&wanted).copied().collect(),
            "remove" => current.difference(&wanted).copied().collect(),
            _ => wanted.clone(),
        };
        if current == next {
            continue;
        }
        ensure!(next.len() + hidden <= MAX_TAGS, LIMIT);
        changes += current.symmetric_difference(&next).count();
        ensure!(changes <= 1_000_000, INVALID_BATCH);
        for &id in current.difference(&next) {
            remove.execute([item, id])?;
        }
        for &id in next.difference(&current) {
            add.execute([item, id])?;
        }
        count += 1;
    }
    Ok(count)
}

fn add_groups(tx: &Transaction<'_>, r: &Request) -> Result<Value> {
    ensure!((1..=MAX_TAGS).contains(&r.groups.len()), INVALID);
    ensure!(
        r.groups.iter().map(|g| g.ids.len()).sum::<usize>() <= MAX_GROUP_LINKS,
        INVALID_BATCH
    );
    let mut tags = HashSet::new();
    ensure!(
        r.groups
            .iter()
            .all(|g| g.tag_id > 0 && !g.ids.is_empty() && tags.insert(g.tag_id)),
        INVALID
    );
    let items = r
        .groups
        .iter()
        .flat_map(|g| g.ids.iter().copied())
        .collect::<HashSet<_>>();
    ensure!(items.len() <= MAX_GROUP_ITEMS, INVALID_BATCH);
    // The client flushes the board before applying the library-wide changes.
    // Require that same live board revision and the same placed cards.
    if r.id != 0 || r.version != 0 {
        ensure!(
            r.id > 0
                && r.version > 0
                && tx
                    .prepare_cached("SELECT 1 FROM boards WHERE id=? AND version=?")?
                    .exists([r.id, r.version])?,
            "Доска изменилась в другом окне"
        );
        let mut placed = tx.prepare_cached("SELECT 1 FROM board_cards WHERE board=? AND item=?")?;
        for &id in &items {
            ensure!(placed.exists([r.id, id])?, "Доска изменилась в другом окне");
        }
    }

    // Count each changed card once, even if several new edges are added.
    // Every assignment, including the last group's validation, runs inside
    // the single transaction opened by Library::execute.
    let mut existing = tx.prepare_cached("SELECT 1 FROM item_tags WHERE item=? AND tag=?")?;
    let mut changed = HashSet::new();
    let mut assignments = 0;
    for group in &r.groups {
        for &id in &group.ids {
            if !changed.contains(&id) && !existing.exists([id, group.tag_id])? {
                changed.insert(id);
            }
        }
        assignments += assign(tx, &group.ids, &[group.tag_id], &[], "add")?;
    }
    Ok(json!({"count":changed.len(),"assignments":assignments,"changed":assignments!=0}))
}

fn available_name(tx: &Transaction<'_>, original: &str) -> Result<String> {
    if find(tx, &key(original))?.is_none() {
        return Ok(original.to_owned());
    }
    for i in 2u64.. {
        let suffix = format!(" ({i})");
        let mut name: String = original.chars().take(MAX_NAME - suffix.len()).collect();
        name.push_str(&suffix);
        if find(tx, &key(&name))?.is_none() {
            return Ok(name);
        }
    }
    bail!(DUPLICATE)
}

enum Edit<'a> {
    Update {
        name: Option<&'a str>,
        tint: Option<&'a str>,
    },
    Delete,
    Restore,
}

fn edit(
    tx: &Transaction<'_>,
    id: i64,
    version: i64,
    action: Edit<'_>,
    report: bool,
) -> Result<Value> {
    check_version(tx, "tag", id, version)?;
    let restoring = matches!(action, Edit::Restore);
    let trashed = matches!(action, Edit::Delete);
    let (original, old_color) = lookup(tx, id, restoring)?;
    let (name, tint) = match action {
        Edit::Restore => (available_name(tx, &original)?, old_color.clone()),
        Edit::Delete => (original.clone(), old_color.clone()),
        Edit::Update { name, tint } => {
            ensure!(name.is_some() || tint.is_some(), INVALID);
            (
                label(name.unwrap_or(&original))?.to_owned(),
                color(tint.unwrap_or(&old_color))?,
            )
        }
    };
    let changed = restoring || trashed || name != original || tint != old_color;
    let mut out = if report {
        let mut impact = merge::impact(tx, id)?;
        impact["before"] = json!({"name":original,"color":old_color});
        impact
    } else {
        json!({})
    };
    if changed {
        let normalized = key(&name);
        ensure!(
            find(tx, &normalized)?.is_none_or(|found| found == id),
            DUPLICATE
        );
        tx.execute(
            "UPDATE tags SET name=?,normalized=?,color=?,trashed=? WHERE id=?",
            params![name, normalized, tint, trashed, id],
        )?;
    }
    out["id"] = json!(id);
    out["name"] = json!(name);
    out["color"] = json!(tint);
    out["trashed"] = json!(trashed);
    out["changed"] = json!(changed);
    out["base_version"] = json!(version);
    out["version"] = json!(entity_version(tx, "tag", id)?);
    Ok(out)
}

pub(crate) fn change(tx: &Transaction<'_>, r: &Request) -> Result<Value> {
    match r.op.as_str() {
        "createTag" => {
            let (id, changed) = create(tx, &r.name, &r.color)?;
            Ok(json!({"id":id,"changed":changed,"version":entity_version(tx,"tag",id)?}))
        }
        "setMaterialTags" => {
            ensure!(!r.ids.is_empty(), "Материал не найден");
            if let Some(previous) = &r.previous_tag_ids {
                let mut expected = previous.clone();
                expected.sort_unstable();
                ensure!(
                    r.ids.len() == 1 && expected == live_ids(tx, r.ids[0])?,
                    "Теги изменились в другом окне. Обновите полку"
                );
            }
            let count = assign(tx, &r.ids, &r.tag_ids, &r.tag_names, &r.mode)?;
            Ok(json!({"count":count,"changed":count!=0}))
        }
        "addMaterialTagGroups" => add_groups(tx, r),
        "mergeTags" => merge::run(tx, r),
        "updateTag" => edit(
            tx,
            r.id,
            r.version,
            Edit::Update {
                name: Some(&r.name),
                tint: Some(&r.color),
            },
            false,
        ),
        "deleteTag" => edit(tx, r.id, r.version, Edit::Delete, false),
        "restoreTag" => edit(tx, r.id, r.version, Edit::Restore, false),
        _ => bail!("Неизвестная команда"),
    }
}
