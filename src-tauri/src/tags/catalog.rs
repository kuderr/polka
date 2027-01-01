//! Compact, deterministic transfer. Every item-tag pair has one row. The UI
//! client streams pairs in store/catalog.rs. Archives omit derived counts and
//! local versions, retaining both active and trashed memberships.
use super::{color, key, label, MAX_ID, MAX_TAGS};
use anyhow::{ensure, Context, Result};
use rusqlite::{params, Connection, Transaction};
use serde::Deserialize;
use serde_json::{json, Value};

const INVALID_ARCHIVE: &str = "Повреждён список в копии";

pub(super) fn list(
    db: &Connection,
    live_only: bool,
    query: &str,
    offset: i64,
    limit: i64,
) -> Result<Vec<Value>> {
    // Count from the covering membership index and subtract the sparse Trash
    // subset. This avoids reading an entire item row for every membership on
    // every delta. Count each live board once even when
    // a tag is used by a pin, several cards and explicit objects on that board.
    let mut q = db.prepare_cached(
        "WITH hidden AS (
            SELECT t.tag, count(*) AS missing FROM items i INDEXED BY tag_hidden_items
            CROSS JOIN item_tags t ON t.item=i.id WHERE i.trashed<>0 GROUP BY t.tag
        ), uses AS (
            SELECT tag,board,position FROM board_tags
            UNION ALL
            SELECT t.tag,b.board,NULL FROM board_cards b
            CROSS JOIN item_tags t ON t.item=b.item JOIN items i ON i.id=b.item AND i.trashed=0
        ), summary AS (
            SELECT tag,count(DISTINCT board) AS boards,count(position) AS pins FROM uses GROUP BY tag
        )
        SELECT d.id,d.name,d.color,d.trashed,ifnull(v.version,1),
            (SELECT count(*) FROM item_tags t WHERE t.tag=d.id) - ifnull(h.missing,0),
            ifnull(s.boards,0),ifnull(s.pins,0)
        FROM tags d LEFT JOIN summary s ON s.tag=d.id
        LEFT JOIN hidden h ON h.tag=d.id
        LEFT JOIN entity_versions v ON v.kind='tag' AND v.id=d.id
        WHERE (?1=0 OR d.trashed=0) AND instr(d.normalized,?2)>0
        ORDER BY d.normalized,d.id LIMIT ?3 OFFSET ?4",
    )?;
    let mut tags = vec![];
    let mut rows = q.query(params![live_only, query, limit, offset])?;
    while let Some(row) = rows.next()? {
        tags.push(json!({
            "id":row.get::<_,i64>(0)?, "name":row.get::<_,String>(1)?,
            "color":row.get::<_,String>(2)?, "trashed":row.get::<_,i64>(3)?,
            "version":row.get::<_,i64>(4)?, "count":row.get::<_,i64>(5)?,
            "boards":row.get::<_,i64>(6)?, "pins":row.get::<_,i64>(7)?,
        }));
    }
    Ok(tags)
}

pub(crate) fn append(db: &Connection, state: &mut Value, archive: bool) -> Result<()> {
    let tags = if archive {
        crate::store::list(
            db,
            "SELECT id,name,color,trashed FROM tags ORDER BY id",
            "id name color trashed",
        )?
    } else if db
        .prepare_cached("SELECT 1 FROM tags LIMIT 1")?
        .exists([])?
    {
        list(db, false, "", 0, -1)?
    } else {
        Vec::new()
    };
    if archive && tags.is_empty() {
        return Ok(());
    }
    state["tags"] = Value::Array(tags);
    if !archive {
        return Ok(());
    }
    let mut q = db.prepare_cached("SELECT item,tag FROM item_tags ORDER BY item,tag")?;
    let mut rows = q.query([])?;
    let mut pairs = Vec::new();
    while let Some(row) = rows.next()? {
        pairs.push(json!([row.get::<_, i64>(0)?, row.get::<_, i64>(1)?]));
    }
    state["itemTags"] = Value::Array(pairs);
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ArchivedTag<'a> {
    id: i64,
    name: &'a str,
    color: &'a str,
    trashed: i64,
}

/// Called after item rows and before scenes are installed, in the same
/// transaction. SQL uniqueness and foreign keys also protect unsorted input.
pub(crate) fn restore(tx: &Transaction<'_>, state: &Value) -> Result<()> {
    if state.get("tags").is_none() && state.get("itemTags").is_none() {
        return Ok(());
    }
    let tags = state["tags"].as_array().context(INVALID_ARCHIVE)?;
    let pairs = state["itemTags"].as_array().context(INVALID_ARCHIVE)?;
    let mut insert =
        tx.prepare("INSERT INTO tags(id,name,normalized,color,trashed) VALUES(?,?,?,?,?)")?;
    for row in tags {
        let t = ArchivedTag::deserialize(row).context(INVALID_ARCHIVE)?;
        ensure!(
            (1..MAX_ID).contains(&t.id)
                && matches!(t.trashed, 0 | 1)
                && label(t.name)? == t.name
                && color(t.color)? == t.color,
            INVALID_ARCHIVE
        );
        insert
            .execute(params![t.id, t.name, key(t.name), t.color, t.trashed])
            .context(INVALID_ARCHIVE)?;
    }
    let mut assign = tx.prepare("INSERT INTO item_tags(item,tag) VALUES(?,?)")?;
    for pair in pairs {
        let ids = <[i64; 2]>::deserialize(pair).context(INVALID_ARCHIVE)?;
        ensure!(ids.iter().all(|i| (1..MAX_ID).contains(i)), INVALID_ARCHIVE);
        assign.execute(ids).context(INVALID_ARCHIVE)?;
    }
    ensure!(
        !tx.prepare("SELECT 1 FROM item_tags GROUP BY item HAVING count(*)>? LIMIT 1")?
            .exists([MAX_TAGS as i64])?,
        INVALID_ARCHIVE
    );
    Ok(())
}
