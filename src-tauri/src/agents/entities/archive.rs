//! Recovery data is part of the library, including transfers. Relationships
//! have real foreign keys so purging a card cannot leave a stale recovery copy.
use crate::backup::valid_id;
use anyhow::{ensure, Context, Result};
use rusqlite::{params, Connection, Row, Transaction};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

const CORRUPT: &str = "Повреждена корзина папок и списков";

pub(crate) fn migrate(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS study_list_trash(
            id INTEGER PRIMARY KEY CHECK(id>1), name TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS study_list_trash_steps(
            plan INTEGER NOT NULL REFERENCES study_list_trash(id) ON DELETE CASCADE,
            item INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
            position INTEGER NOT NULL CHECK(position>0),
            done INTEGER NOT NULL CHECK(done IN(0,1)),
            PRIMARY KEY(plan,item), UNIQUE(plan,position));
         CREATE INDEX IF NOT EXISTS removed_steps_by_item ON study_list_trash_steps(item);
         CREATE TABLE IF NOT EXISTS folder_trash(
            id INTEGER PRIMARY KEY, parent INTEGER NOT NULL, name TEXT NOT NULL,
            parent_lost INTEGER NOT NULL DEFAULT 0, order_version INTEGER);
         CREATE INDEX IF NOT EXISTS removed_by_parent ON folder_trash(parent);
         CREATE TABLE IF NOT EXISTS folder_trash_order(
            folder INTEGER NOT NULL REFERENCES folder_trash(id) ON DELETE CASCADE,
            item INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
            position INTEGER NOT NULL,
            PRIMARY KEY(folder,item), UNIQUE(folder,position));
         CREATE INDEX IF NOT EXISTS removed_orders_by_item ON folder_trash_order(item);
         CREATE TABLE IF NOT EXISTS folder_trash_items(
            folder INTEGER NOT NULL REFERENCES folder_trash(id) ON DELETE CASCADE,
            item INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE);
         CREATE INDEX IF NOT EXISTS removed_items_by_folder ON folder_trash_items(folder);
         CREATE TABLE IF NOT EXISTS folder_trash_children(
            folder INTEGER NOT NULL REFERENCES folder_trash(id) ON DELETE CASCADE,
            child INTEGER PRIMARY KEY REFERENCES folders(id) ON DELETE CASCADE);
         CREATE INDEX IF NOT EXISTS removed_children_by_folder ON folder_trash_children(folder);
         CREATE TABLE IF NOT EXISTS folder_trash_boards(
            folder INTEGER NOT NULL REFERENCES folder_trash(id) ON DELETE CASCADE,
            board INTEGER PRIMARY KEY, name TEXT NOT NULL);
         CREATE INDEX IF NOT EXISTS removed_boards_by_folder ON folder_trash_boards(folder);",
    )?;
    // Promotion and recovery run with the folder temporarily in both tables.
    // Other moves explicitly detach the member. Moving it back later is still
    // a user's choice and must not silently restore the old relationship.
    for (table, field, membership, target) in [
        ("items", "folder", "folder_trash_items", "item"),
        ("folders", "parent", "folder_trash_children", "child"),
        ("boards", "scope", "folder_trash_boards", "board"),
        ("board_trash", "scope", "folder_trash_boards", "board"),
    ] {
        db.execute_batch(&format!(
            "CREATE TRIGGER IF NOT EXISTS detach_removed_{table} AFTER UPDATE OF {field} ON {table}
             WHEN OLD.{field} IS NOT NEW.{field}
                  AND NOT EXISTS(SELECT 1 FROM folder_trash WHERE id IN (OLD.{field},NEW.{field}))
             BEGIN DELETE FROM {membership} WHERE {target}=OLD.id; END;"
        ))?;
    }
    // A board changes tables when trashed and restored. Forget the reference
    // only when the board is gone from both. Preserve subsequent user renames.
    db.execute_batch(
        "CREATE TRIGGER IF NOT EXISTS detach_deleted_board AFTER DELETE ON boards
         WHEN NOT EXISTS(SELECT 1 FROM board_trash WHERE id=OLD.id)
         BEGIN DELETE FROM folder_trash_boards WHERE board=OLD.id; END;
         CREATE TRIGGER IF NOT EXISTS detach_purged_board AFTER DELETE ON board_trash
         WHEN NOT EXISTS(SELECT 1 FROM boards WHERE id=OLD.id)
         BEGIN DELETE FROM folder_trash_boards WHERE board=OLD.id; END;
         CREATE TRIGGER IF NOT EXISTS remember_board_rename AFTER UPDATE OF name ON boards
         WHEN NEW.name<>OLD.name AND NEW.scope=OLD.scope
         BEGIN UPDATE folder_trash_boards SET name=NEW.name WHERE board=OLD.id; END;",
    )?;
    Ok(())
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Trash {
    folders: Vec<Folder>,
    study_lists: Vec<List>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Folder {
    id: i64,
    name: String,
    parent: i64,
    parent_lost: bool,
    items: Vec<i64>,
    children: Vec<i64>,
    boards: Vec<Board>,
    order: Option<Order>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Order {
    version: i64,
    ids: Vec<i64>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Board {
    id: i64,
    name: String,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct List {
    id: i64,
    name: String,
    steps: Vec<Step>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Step {
    item: i64,
    position: i64,
    done: bool,
}

fn refs<T>(
    db: &Connection,
    sql: &str,
    owner: i64,
    decode: impl FnMut(&Row<'_>) -> rusqlite::Result<T>,
) -> Result<Vec<T>> {
    let mut statement = db.prepare_cached(sql)?;
    let entries = statement
        .query_map([owner], decode)?
        .collect::<rusqlite::Result<_>>()?;
    Ok(entries)
}

pub(crate) fn append_archive(db: &Connection, state: &mut Value) -> Result<()> {
    if !super::has_trash(db)? {
        return Ok(());
    }
    let mut folders = Vec::new();
    let mut query = db
        .prepare("SELECT id,name,parent,parent_lost,order_version FROM folder_trash ORDER BY id")?;
    let mut rows = query.query([])?;
    while let Some(row) = rows.next()? {
        let id = row.get(0)?;
        let order = match row.get(4)? {
            Some(version) => Some(Order {
                version,
                ids: refs(
                    db,
                    "SELECT item FROM folder_trash_order WHERE folder=? ORDER BY position",
                    id,
                    |r| r.get(0),
                )?,
            }),
            None => None,
        };
        folders.push(Folder {
            id,
            name: row.get(1)?,
            parent: row.get(2)?,
            parent_lost: row.get(3)?,
            order,
            items: refs(
                db,
                "SELECT item FROM folder_trash_items WHERE folder=? ORDER BY item",
                id,
                |r| r.get(0),
            )?,
            children: refs(
                db,
                "SELECT child FROM folder_trash_children WHERE folder=? ORDER BY child",
                id,
                |r| r.get(0),
            )?,
            boards: refs(
                db,
                "SELECT board,name FROM folder_trash_boards WHERE folder=? ORDER BY board",
                id,
                |r| {
                    Ok(Board {
                        id: r.get(0)?,
                        name: r.get(1)?,
                    })
                },
            )?,
        });
    }
    let mut study_lists = Vec::new();
    let mut query = db.prepare("SELECT id,name FROM study_list_trash ORDER BY id")?;
    let mut rows = query.query([])?;
    while let Some(row) = rows.next()? {
        let id = row.get(0)?;
        study_lists.push(List {
            id, name:row.get(1)?,
            steps:refs(db, "SELECT item,position,done FROM study_list_trash_steps WHERE plan=? ORDER BY position", id, |r| {
                Ok(Step { item:r.get(0)?, position:r.get(1)?, done:r.get(2)? })
            })?,
        });
    }
    state["entityTrash"] = serde_json::to_value(Trash {
        folders,
        study_lists,
    })?;
    Ok(())
}

fn valid_name(name: &str, limit: usize) -> bool {
    !name.is_empty() && crate::store::clean(name, limit) == name
}

// Resolve removed ancestors once. Every path must terminate at the root or a
// live folder. Memoizing paths avoids a quadratic walk on deeply nested data.
fn parents(tx: &Transaction<'_>, folders: &[Folder]) -> Result<HashMap<i64, i64>> {
    let mut live = tx.prepare_cached("SELECT 1 FROM folders WHERE id=?")?;
    let mut next = HashMap::new();
    for folder in folders {
        ensure!(
            valid_id(folder.id)
                && valid_name(&folder.name, 90)
                && !live.exists([folder.id])?
                && next.insert(folder.id, folder.parent).is_none(),
            CORRUPT
        );
    }
    let mut resolved = HashMap::new();
    for folder in folders {
        let mut path = HashSet::new();
        let mut current = folder.id;
        let parent = loop {
            if let Some(&known) = resolved.get(&current) {
                break known;
            }
            if let Some(&id) = next.get(&current) {
                ensure!(path.insert(current), CORRUPT);
                current = id;
            } else {
                ensure!(
                    current == 0 || current > 0 && live.exists([current])?,
                    CORRUPT
                );
                break current;
            }
        };
        for id in path {
            resolved.insert(id, parent);
        }
    }
    Ok(resolved)
}

fn insert_folder(tx: &Transaction<'_>, folder: Folder, parent: i64) -> Result<()> {
    let id = folder.id;
    tx.execute(
        "INSERT INTO folder_trash(id,parent,name,parent_lost,order_version) VALUES(?,?,?,?,?)",
        params![
            id,
            folder.parent,
            folder.name,
            folder.parent_lost,
            folder.order.as_ref().map(|o| o.version)
        ],
    )?;
    if let Some(order) = folder.order {
        ensure!(
            order.ids.len() <= 200_000 && (1..9_007_199_254_740_000).contains(&order.version),
            CORRUPT
        );
        let mut put = tx
            .prepare_cached("INSERT INTO folder_trash_order(folder,item,position) VALUES(?,?,?)")?;
        for (position, item) in order.ids.into_iter().enumerate() {
            ensure!(item > 0, CORRUPT);
            put.execute(params![id, item, position as i64])?;
        }
    }
    let mut put_item = tx.prepare_cached(
        "INSERT INTO folder_trash_items(folder,item) SELECT ?1,id FROM items
         WHERE id=?2 AND coalesce(folder,0)=?3",
    )?;
    for item in folder.items {
        ensure!(
            item > 0 && put_item.execute(params![id, item, parent])? == 1,
            CORRUPT
        );
    }
    let mut put_child = tx.prepare_cached(
        "INSERT INTO folder_trash_children(folder,child) SELECT ?1,id FROM folders
         WHERE id=?2 AND coalesce(parent,0)=?3",
    )?;
    for child in folder.children {
        ensure!(
            child > 0 && put_child.execute(params![id, child, parent])? == 1,
            CORRUPT
        );
    }
    let mut put_board = tx.prepare_cached(
        "INSERT INTO folder_trash_boards(folder,board,name) SELECT ?1,?2,?3 WHERE EXISTS(
          SELECT 1 FROM boards WHERE id=?2 AND scope=?4 UNION ALL
          SELECT 1 FROM board_trash WHERE id=?2 AND scope=?4)",
    )?;
    for board in folder.boards {
        ensure!(
            board.id > 0
                && valid_name(&board.name, 96)
                && put_board.execute(params![id, board.id, board.name, parent])? == 1,
            CORRUPT
        );
    }
    Ok(())
}

fn insert_list(tx: &Transaction<'_>, list: List) -> Result<()> {
    ensure!(list.id != 1 && valid_id(list.id) && valid_name(&list.name,80)
        && tx.execute(
            "INSERT INTO study_list_trash SELECT ?1,?2 WHERE NOT EXISTS(SELECT 1 FROM plans WHERE id=?1)",
            params![list.id,list.name],
        )? == 1, CORRUPT);
    let mut put = tx.prepare_cached(
        "INSERT INTO study_list_trash_steps(plan,item,position,done) VALUES(?,?,?,?)",
    )?;
    for step in list.steps {
        ensure!(step.item > 0 && valid_id(step.position), CORRUPT);
        put.execute(params![list.id, step.item, step.position, step.done])?;
    }
    Ok(())
}

fn install(tx: &Transaction<'_>, state: &Value) -> Result<()> {
    let Some(value) = state.get("entityTrash") else {
        return Ok(());
    };
    let trash = Trash::deserialize(value)?;
    ensure!(
        state["format"] == 4 && (!trash.folders.is_empty() || !trash.study_lists.is_empty()),
        CORRUPT
    );
    let resolved = parents(tx, &trash.folders)?;
    for folder in trash.folders {
        let parent = resolved[&folder.id];
        insert_folder(tx, folder, parent)?;
    }
    for list in trash.study_lists {
        insert_list(tx, list)?;
    }

    // An ID in Trash must never be reassigned to a new object. Seed the
    // version of a transferred tombstone so restoring an empty group advances it.
    for (table, removed, kind) in [
        ("folders", "folder_trash", "folder"),
        ("plans", "study_list_trash", "study_list"),
    ] {
        let highest: Option<i64> =
            tx.query_row(&format!("SELECT max(id) FROM {removed}"), [], |r| r.get(0))?;
        if let Some(id) = highest {
            if tx.execute(
                "UPDATE sqlite_sequence SET seq=max(seq,?) WHERE name=?",
                params![id, table],
            )? == 0
            {
                tx.execute(
                    "INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)",
                    params![table, id],
                )?;
            }
            tx.execute(&format!("INSERT OR IGNORE INTO entity_versions(kind,id,version) SELECT ?1,id,1 FROM {removed}"), [kind])?;
        }
    }
    Ok(())
}

pub(crate) fn restore_archive(tx: &Transaction<'_>, state: &Value) -> Result<()> {
    install(tx, state).context(CORRUPT)
}
