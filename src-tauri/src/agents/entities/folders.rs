//! Deleting a folder promotes its contents by one level. Keep only the
//! original relationships, so a later recovery cannot overwrite newer edits.
//! A member belongs to its nearest removed folder. This also handles deleting
//! several ancestors and restoring them in either order.
use super::{available_name, changed, name};
use crate::store::{apply_change, check_version, entity_version, Request};
use anyhow::{ensure, Context, Result};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde_json::{json, Value};

pub(super) fn live(db: &Connection, id: i64) -> Result<(i64, String)> {
    db.query_row(
        "SELECT coalesce(parent,0),name FROM folders WHERE id=?",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .context("Папка не найдена")
}

pub(super) fn update(
    tx: &Transaction<'_>,
    id: i64,
    base: i64,
    title: Option<String>,
    destination: Option<i64>,
) -> Result<Value> {
    let (parent, old) = live(tx, id)?;
    check_version(tx, "folder", id, base)?;
    let next = match title {
        Some(value) => name(&value, 90)?,
        None => old.clone(),
    };
    let folder = destination.unwrap_or(parent);
    if folder != parent || next != old {
        apply_change(
            tx,
            Request {
                op: "folder".into(),
                id,
                name: next.clone(),
                folder,
                ..Default::default()
            },
        )?;
    }
    let mut result = changed(tx, "folder", id, base)?;
    result["name"] = json!(next);
    result["from"] = json!(parent);
    result["parent"] = json!(folder);
    result["contents"] = contents(tx, id, 500)?;
    Ok(result)
}

// Describe only live rows. Direct children are promoted, while the contents
// of their subtrees retain their relative places. Bound each list of IDs.
pub(super) fn contents(db: &Connection, id: i64, limit: usize) -> Result<Value> {
    let mut details = json!({});
    for (field, table, column, filter) in [
        ("folder", "folders", "parent", ""),
        ("material", "items", "folder", "AND trashed=0"),
        ("board", "boards", "scope", ""),
    ] {
        let (total, count): (i64, i64) = db
            .prepare_cached(&format!(
                "WITH RECURSIVE tree(id) AS (
                 SELECT ?1 UNION SELECT f.id FROM folders f JOIN tree t ON f.parent=t.id
             ) SELECT count(*),count(*) FILTER(WHERE {column}=?1)
               FROM {table} WHERE {column} IN tree {filter}"
            ))?
            .query_row([id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        let ids = db
            .prepare_cached(&format!(
                "SELECT id FROM {table} WHERE {column}=? {filter} ORDER BY id LIMIT ?"
            ))?
            .query_map(params![id, limit as i64], |r| r.get::<_, i64>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        details[field] =
            json!({"ids":ids,"count":count,"total":total,"truncated":count>ids.len() as i64});
    }
    Ok(details)
}

pub(super) fn trash(tx: &Transaction<'_>, id: i64) -> Result<Value> {
    let (parent, _) = live(tx, id)?;
    let base = entity_version(tx, "folder", id)?;
    let details = contents(tx, id, 500)?;
    tx.execute(
        "INSERT INTO folder_trash(id,parent,name,order_version)
         SELECT id,coalesce((SELECT folder FROM folder_trash_children WHERE child=?1),parent,0),
                name,(SELECT version FROM shelf_order WHERE scope=?1)
         FROM folders WHERE id=?1",
        [id],
    )?;
    tx.execute(
        "INSERT INTO folder_trash_order(folder,item,position)
         SELECT ?1,j.value,j.key FROM shelf_order s,json_each(s.ids) j WHERE s.scope=?1",
        [id],
    )?;
    tx.execute(
        "INSERT INTO folder_trash_items(folder,item)
         SELECT ?1,id FROM items WHERE folder=?1 ON CONFLICT(item) DO NOTHING",
        [id],
    )?;
    tx.execute(
        "INSERT INTO folder_trash_children(folder,child)
         SELECT ?1,id FROM folders WHERE parent=?1 ON CONFLICT(child) DO NOTHING",
        [id],
    )?;
    for table in ["boards", "board_trash"] {
        tx.execute(
            &format!(
                "INSERT INTO folder_trash_boards(folder,board,name)
             SELECT ?1,id,name FROM {table} WHERE scope=?1 ON CONFLICT(board) DO NOTHING"
            ),
            [id],
        )?;
    }
    tx.execute(
        "UPDATE items SET folder=nullif(?1,0) WHERE folder=?2",
        params![parent, id],
    )?;
    // A subfolder may have the same name as the folder being removed.
    // Free that name before promoting it, while still rejecting collisions
    // with an unrelated sibling. The saved name is already in folder_trash.
    tx.execute(
        "UPDATE folders SET name=hex(randomblob(16)) || id WHERE id=?1 AND EXISTS(
             SELECT 1 FROM folders child WHERE child.parent=?1 AND child.name=folders.name
         )",
        [id],
    )?;
    tx.execute(
        "UPDATE folders SET parent=nullif(?1,0) WHERE parent=?2",
        params![parent, id],
    )
    .context("У подпапки совпадает название. Сначала переименуйте её")?;
    crate::board::move_boards(tx, id, parent)?;
    let renamed = tx
        .prepare(
            "SELECT b.id,b.name FROM boards b JOIN folder_trash_boards t ON b.id=t.board
         WHERE t.folder=? AND t.name<>b.name ORDER BY b.id LIMIT 500",
        )?
        .query_map([id], |r| {
            Ok(json!({"id":r.get::<_,i64>(0)?,"name":r.get::<_,String>(1)?}))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    tx.execute("DELETE FROM folders WHERE id=?", [id])?;

    let mut result = changed(tx, "folder", id, base)?;
    if !renamed.is_empty() {
        result["warnings"] = json!(["board_name_conflict"]);
        result["renamed_boards"] = json!(renamed);
    }
    result["contents"] = details;
    result["parent"] = json!(parent);
    result["trashed"] = json!(true);
    Ok(result)
}

const REMOVED_TREE: &str = "WITH RECURSIVE removed(id) AS (
       SELECT ?1 UNION SELECT f.id FROM folder_trash f JOIN removed r ON f.parent=r.id
     )";

fn move_back(tx: &Transaction<'_>, id: i64, from: i64) -> Result<()> {
    // The trigger in archive::migrate detaches manually moved children. Also
    // require the current location to match before returning any relationship.
    tx.execute(
        &format!(
            "{REMOVED_TREE} UPDATE items SET folder=?1
         WHERE id IN (SELECT item FROM folder_trash_items WHERE folder IN removed)
               AND coalesce(folder,0)=?2"
        ),
        params![id, from],
    )?;
    tx.execute(
        &format!(
            "{REMOVED_TREE} UPDATE folders SET parent=?1
         WHERE id IN (SELECT child FROM folder_trash_children WHERE folder IN removed)
               AND coalesce(parent,0)=?2"
        ),
        params![id, from],
    )?;
    for table in ["boards", "board_trash"] {
        let boards = tx
            .prepare(&format!(
                "{REMOVED_TREE} SELECT b.id,b.version,t.name FROM {table} b
             JOIN folder_trash_boards t ON b.id=t.board
             WHERE t.folder IN removed AND b.scope=?2 ORDER BY b.id"
            ))?
            .query_map(params![id, from], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        for (board, version, original) in boards {
            let name = if table == "boards" {
                available_name(tx, "board", id, &original)?
            } else {
                original
            };
            tx.execute(
                &format!("UPDATE {table} SET scope=?,name=?,version=? WHERE id=?"),
                params![id, name, crate::board::bump(version)?, board],
            )?;
        }
    }
    let order: Option<i64> = tx.query_row(
        "SELECT order_version FROM folder_trash WHERE id=?",
        [id],
        |row| row.get(0),
    )?;
    if let Some(version) = order {
        tx.execute(
            "INSERT INTO shelf_order(scope,version,ids)
             SELECT ?1,?2,json_group_array(item)
             FROM (SELECT item FROM folder_trash_order WHERE folder=?1 ORDER BY position)",
            params![id, crate::board::bump(version)?],
        )?;
    }
    Ok(())
}

// Restore selected ancestors before descendants. A temporary name conflict
// at the root must not cause a permanent rename inside a recovered parent.
pub(super) fn recovery_order(db: &Connection, items: &[super::Target]) -> Result<Vec<usize>> {
    let mut depth = std::collections::HashMap::new();
    let mut query = db.prepare_cached("SELECT parent FROM folder_trash WHERE id=?")?;
    let mut order: Vec<_> = (0..items.len()).collect();
    for target in items {
        let mut current = target.id;
        let mut seen = std::collections::HashSet::new();
        let mut path = Vec::new();
        while !depth.contains_key(&current) {
            let Some(parent) = query.query_row([current], |r| r.get(0)).optional()? else {
                break;
            };
            ensure!(seen.insert(current), "Некорректная папка");
            path.push(current);
            current = parent;
        }
        let mut level = depth.get(&current).copied().unwrap_or(0usize);
        for id in path.into_iter().rev() {
            level += 1;
            depth.insert(id, level);
        }
    }
    order.sort_by_key(|i| depth[&items[*i].id]);
    Ok(order)
}

pub(super) fn restore(tx: &Transaction<'_>, id: i64, base: i64) -> Result<Value> {
    let (old, original_parent, lost): (String, i64, bool) = tx.query_row(
        "SELECT name,parent,parent_lost FROM folder_trash WHERE id=?",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    let parent: i64 = tx
        .query_row(
            "WITH RECURSIVE path(id) AS (
            SELECT ?1 UNION SELECT t.parent FROM folder_trash t JOIN path p ON t.id=p.id
         ) SELECT id FROM path WHERE id=0 OR EXISTS(SELECT 1 FROM folders f WHERE f.id=path.id)",
            [original_parent],
            |r| r.get(0),
        )
        .context("Папка не найдена")?;
    let mut next = available_name(tx, "folder", parent, &old)?;
    tx.execute(
        "INSERT INTO folders(id,name,parent) VALUES(?,?,nullif(?,0))",
        params![id, next, parent],
    )?;
    move_back(tx, id, parent)?;
    // A promoted child may have held its parent's name temporarily. Check
    // again once it has returned before reporting a real sibling collision.
    if next != old
        && tx.execute(
            "UPDATE folders SET name=?1 WHERE id=?2 AND NOT EXISTS(
             SELECT 1 FROM folders WHERE coalesce(parent,0)=?3 AND name=?1
         )",
            params![old, id, parent],
        )? == 1
    {
        next = old.clone();
    }
    if original_parent != parent {
        tx.execute(
            "INSERT INTO folder_trash_children(folder,child) VALUES(?,?)",
            params![original_parent, id],
        )?;
    }
    tx.execute("DELETE FROM folder_trash WHERE id=?", [id])?;
    let mut result = changed(tx, "folder", id, base)?;
    result["parent"] = json!(parent);
    result["name"] = json!(next);
    result["trashed"] = json!(false);
    let mut warnings = Vec::new();
    if old != next {
        warnings.push("name_conflict");
    }
    if lost || original_parent != parent {
        warnings.push("parent_unavailable");
    }
    result["warnings"] = json!(warnings);
    Ok(result)
}

pub(super) fn purge(tx: &Transaction<'_>, id: i64) -> Result<()> {
    let parent: i64 = tx.query_row("SELECT parent FROM folder_trash WHERE id=?", [id], |r| {
        r.get(0)
    })?;
    ensure!(parent != id, "Некорректная папка");
    // A removed ancestor can still be recovered. Promote these references to
    // it, just as a live folder's contents are promoted when it is removed.
    if tx
        .query_row(
            "SELECT 1 FROM folder_trash WHERE id=?",
            [parent],
            |_| Ok(()),
        )
        .optional()?
        .is_some()
    {
        for table in [
            "folder_trash_items",
            "folder_trash_children",
            "folder_trash_boards",
        ] {
            tx.execute(
                &format!("UPDATE {table} SET folder=? WHERE folder=?"),
                params![parent, id],
            )?;
        }
    }
    tx.execute(
        "UPDATE folder_trash SET parent=?,parent_lost=1 WHERE parent=?",
        params![parent, id],
    )?;
    tx.execute("DELETE FROM folder_trash WHERE id=?", [id])?;
    Ok(())
}
