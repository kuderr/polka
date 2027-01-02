//! Boards store geometry, text and references. Titles, previews and originals stay on the shelf.
mod backlinks;
mod history;
mod placement;
mod purge;
mod references;
mod timeline;
mod trash;

use crate::store::{folder_exists, now, Request, MB};
use anyhow::{bail, ensure, Context, Result};
pub(crate) use backlinks::backlinks;
pub(crate) use history::{historical_scene, remember, trim_history, versions};
pub(crate) use placement::place_cards;
pub(crate) use references::{Link, Pin};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
pub(crate) use timeline::{apply_history, read_history};

const CONFLICT: &str = "Доска изменилась в другом окне";

#[derive(Default, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scene {
    nodes: Vec<Block>,
    edges: Vec<Wire>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pins: Vec<Pin>,
}

impl Scene {
    // Completion marks live in a separate table or column. Never silently
    // discard inline marks when updating an existing stored graph.
    pub(crate) fn from_storage(body: &str) -> Result<Self> {
        let scene: Self = serde_json::from_str(body)?;
        ensure!(
            scene.nodes.iter().all(|node| node.done.is_none()),
            "В архиве неверные отметки готовности на доске"
        );
        Ok(scene)
    }

    // All writers must produce the same bytes for the same graph. This also
    // keeps no-op saves from advancing the version after a dictionary edit.
    pub(crate) fn encode(&self) -> Result<String> {
        let body = serde_json::to_string(self)?;
        ensure!(
            body.len() <= 8 * MB,
            "Доска больше 8 МБ. Разделите её на несколько"
        );
        Ok(body)
    }

    fn compare_stored_graph(&self, body: &str) -> Result<(bool, bool)> {
        // A v3 writer may omit defaults or use a different key order. Preserve
        // those original bytes if the materialized graph has not changed.
        // Compare completion marks independently against board_done.
        let mut previous = Self::from_storage(body)?;
        for (old, next) in previous.nodes.iter_mut().zip(&self.nodes) {
            old.done = next.done;
        }
        let removed =
            previous.nodes.len() > self.nodes.len() || previous.edges.len() > self.edges.len() || {
                let next: HashSet<_> = self.nodes.iter().map(|n| &n.id).collect();
                previous.nodes.iter().any(|n| !next.contains(&n.id))
            };
        Ok((previous == *self, removed))
    }
}

#[derive(Default, Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct Block {
    id: String,
    kind: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    item: i64,
    // Polka 1.3 reads this same scene with deny_unknown_fields, including
    // during trash cleanup. Only the RPC representation may carry this flag.
    #[serde(skip_serializing, deserialize_with = "read_done")]
    done: Option<bool>,
    text: String,
    tone: String,
    weight: f64,
    points: Vec<[f64; 2]>,
    #[serde(rename = "tagIds", skip_serializing_if = "Vec::is_empty")]
    tag_ids: Vec<i64>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    common: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    link: Option<Link>,
}

// Omission is valid. An explicit value must be boolean, including on cards.
fn read_done<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Option<bool>, D::Error> {
    bool::deserialize(input).map(Some)
}

#[derive(Default, Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct Wire {
    id: String,
    from: String,
    to: String,
    start: String,
    end: String,
    text: String,
    tone: String,
    dashed: bool,
    plain: bool,
    #[serde(rename = "tagIds", skip_serializing_if = "Vec::is_empty")]
    tag_ids: Vec<i64>,
}

pub(crate) fn valid_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 72
        && key
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
}

/// Older scenes may omit defaults and spell whole coordinates as integers.
/// Compare typed values only when the two JSON representations differ.
pub(crate) fn same_element(collection: &str, old: &Value, next: &Value) -> Result<bool> {
    if old == next {
        return Ok(true);
    }
    Ok(match collection {
        "nodes" => Block::deserialize(old)? == Block::deserialize(next)?,
        "edges" => Wire::deserialize(old)? == Wire::deserialize(next)?,
        _ => bail!("Unknown board element collection"),
    })
}
fn tone(v: &str) -> bool {
    matches!(
        v,
        "" | "ink"
            | "paper"
            | "yellow"
            | "rose"
            | "mint"
            | "blue"
            | "lilac"
            | "orange"
            | "red"
            | "green"
            | "violet"
    )
}
fn side(v: &str) -> bool {
    matches!(v, "" | "l" | "r" | "b" | "t")
}
fn check_scope(db: &Connection, scope: i64) -> Result<()> {
    if scope != -1 {
        folder_exists(db, scope)?
    }
    Ok(())
}
fn id_exists(db: &Connection, id: i64) -> Result<bool> {
    let mut q = db.prepare_cached("SELECT EXISTS(SELECT 1 FROM items WHERE id=?)")?;
    Ok(q.query_row([id], |r| r.get(0))?)
}
fn validate_order(db: &Connection, ids: &[i64]) -> Result<()> {
    let mut unique = HashSet::new();
    ensure!(ids.len() <= 200_000, "Слишком много карточек в раскладке");
    for id in ids {
        ensure!(
            unique.insert(*id) && id_exists(db, *id)?,
            "Подборка изменилась. Обновите полку"
        );
    }
    Ok(())
}
pub(crate) fn pack(db: &Connection, scene: &Scene) -> Result<String> {
    ensure!(
        scene.nodes.len() <= 3000 && scene.edges.len() <= 5000,
        "Для следующих материалов создайте ещё одну доску"
    );
    references::validate(db, scene)?;
    let mut ids = HashSet::new();
    let mut ports = HashSet::new();
    let mut cards = HashSet::new();
    let mut count = 0;
    for n in &scene.nodes {
        ensure!(
            valid_key(&n.id) && ids.insert(&n.id),
            "Некорректный элемент доски"
        );
        ensure!(
            n.x.abs() <= 1_000_000.0
                && n.y.abs() <= 1_000_000.0
                && (1.0..=16384.0).contains(&n.w)
                && (1.0..=16384.0).contains(&n.h),
            "Некорректный размер элемента"
        );
        ensure!(
            tone(&n.tone) && n.text.len() <= 65536 && (0.0..=64.0).contains(&n.weight),
            "Проверьте цвет, текст или размер пера"
        );
        if n.kind == "card" {
            ensure!(
                n.item > 0 && n.text.is_empty() && cards.insert(n.item) && id_exists(db, n.item)?,
                "На доске есть повтор или удалённый материал"
            );
        } else {
            ensure!(n.item == 0, "Неверная ссылка на карточку");
            ensure!(
                n.done.is_none(),
                "Готовность можно отметить только у карточки"
            );
        }
        if n.kind == "ink" {
            count += n.points.len();
            ensure!(
                !n.points.is_empty()
                    && count <= 200_000
                    && n.points.iter().flatten().all(|p| p.abs() < 100_000.0),
                "Слишком много точек или некорректный штрих"
            );
        } else {
            ensure!(
                n.points.is_empty()
                    && matches!(
                        n.kind.as_str(),
                        "card" | "note" | "text" | "rect" | "ellipse" | "diamond"
                    ),
                "Неизвестный тип блока"
            );
            ports.insert(&n.id);
        }
    }
    for e in &scene.edges {
        ensure!(
            valid_key(&e.id)
                && ids.insert(&e.id)
                && e.from != e.to
                && ports.contains(&e.from)
                && ports.contains(&e.to),
            "Нельзя соединить эти элементы"
        );
        ensure!(
            side(&e.start) && side(&e.end) && tone(&e.tone) && e.text.len() <= 1024,
            "Неверная подпись или вид связи"
        );
    }
    scene.encode()
}
pub fn migrate(db: &mut Connection) -> Result<()> {
    let tx = db.transaction()?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS boards(
        id INTEGER PRIMARY KEY AUTOINCREMENT, scope INTEGER NOT NULL, name TEXT NOT NULL, version INTEGER NOT NULL,
        scene TEXT NOT NULL, UNIQUE(scope,name));
        CREATE TABLE IF NOT EXISTS board_trash(
        id INTEGER PRIMARY KEY, scope INTEGER NOT NULL, name TEXT NOT NULL, version INTEGER NOT NULL,
        scene TEXT NOT NULL, done TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS shelf_order(scope INTEGER PRIMARY KEY, version INTEGER NOT NULL, ids TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS library_info(id INTEGER PRIMARY KEY, identity TEXT NOT NULL);
        PRAGMA user_version=4;")?;
    history::migrate(&tx)?;
    // A derived reverse index. Keep it out of snapshots and rebuild it when opening
    // a pre-index v3 library. The triggers also cover restore and older clients.
    let indexed: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='board_cards')",
        [],
        |row| row.get(0),
    )?;
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS board_cards(
            board INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
            item INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
            PRIMARY KEY(board,item)) WITHOUT ROWID;
         CREATE INDEX IF NOT EXISTS boards_by_card ON board_cards(item);
         CREATE TRIGGER IF NOT EXISTS index_board AFTER INSERT ON boards BEGIN
             INSERT INTO board_cards(board,item)
             SELECT new.id, json_extract(n.value,'$.item') FROM json_each(new.scene,'$.nodes') n
                WHERE json_extract(n.value,'$.kind')='card';
         END;
         CREATE TRIGGER IF NOT EXISTS reindex_board AFTER UPDATE OF scene ON boards BEGIN
             DELETE FROM board_cards WHERE board=old.id;
             INSERT INTO board_cards(board,item)
             SELECT new.id, json_extract(n.value,'$.item') FROM json_each(new.scene,'$.nodes') n
                WHERE json_extract(n.value,'$.kind')='card';
         END;",
    )?;
    if !indexed {
        tx.execute_batch(
            "INSERT INTO board_cards(board,item)
             SELECT b.id, json_extract(n.value,'$.item') FROM boards b, json_each(b.scene,'$.nodes') n
             WHERE json_extract(n.value,'$.kind')='card';",
        )?;
    }
    // Keep progress per board without changing the v3 scene. Older writers
    // replace only the scene. Inspect NEW directly since the order of the
    // AFTER triggers that rebuild board_cards and prune progress is unspecified.
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS board_done(
            board INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
            item INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
            PRIMARY KEY(board,item)) WITHOUT ROWID;
         CREATE INDEX IF NOT EXISTS board_done_by_item ON board_done(item);
         CREATE TRIGGER IF NOT EXISTS prune_board_done AFTER UPDATE OF scene ON boards
         WHEN EXISTS(SELECT 1 FROM board_done WHERE board=NEW.id) BEGIN
            DELETE FROM board_done WHERE board=NEW.id AND item NOT IN (
                SELECT json_extract(n.value,'$.item') FROM json_each(NEW.scene,'$.nodes') n
                WHERE json_extract(n.value,'$.kind')='card' AND json_type(n.value,'$.item')='integer'
            );
         END;",
    )?;
    tx.execute(
        "INSERT OR IGNORE INTO library_info VALUES (1,?)",
        [uuid::Uuid::new_v4().simple().to_string()],
    )?;
    tx.commit()?;
    Ok(())
}
pub fn usages(db: &Connection, item: i64) -> Result<Value> {
    ensure!(id_exists(db, item)?, "Материал недоступен");
    let mut q = db.prepare_cached("SELECT board FROM board_cards WHERE item=? ORDER BY board")?;
    let boards = q
        .query_map([item], |row| row.get(0))?
        .collect::<rusqlite::Result<Vec<i64>>>()?;
    Ok(json!({"boards":boards}))
}

fn completed(db: &Connection, board: i64) -> Result<Vec<i64>> {
    // Stable ordering also keeps synchronized catalog digests reproducible.
    let mut q = db.prepare_cached("SELECT item FROM board_done WHERE board=? ORDER BY item")?;
    let items = q
        .query_map([board], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(items)
}

fn save_progress(db: &Transaction<'_>, board: i64, done: &[i64]) -> Result<()> {
    if done.is_empty() {
        db.execute("DELETE FROM board_done WHERE board=?", [board])?;
        return Ok(());
    }
    // Moving a block usually leaves every mark unchanged.
    let ids = serde_json::to_string(done)?;
    db.execute(
        "DELETE FROM board_done WHERE board=?1 AND item NOT IN (SELECT value FROM json_each(?2))",
        params![board, ids],
    )?;
    db.execute(
        "INSERT OR IGNORE INTO board_done(board,item) SELECT ?1,value FROM json_each(?2)",
        params![board, ids],
    )?;
    Ok(())
}

fn board_list(db: &Connection, full: bool, trashed: bool) -> Result<Vec<Value>> {
    let mut q = db.prepare(match (full, trashed) {
        (false, false) => "SELECT id,scope,name,version FROM boards ORDER BY id",
        (false, true) => "SELECT id,scope,name,version FROM board_trash ORDER BY id",
        (true, false) => "SELECT id,scope,name,version,scene FROM boards ORDER BY id",
        (true, true) => "SELECT id,scope,name,version,scene,done FROM board_trash ORDER BY id",
    })?;
    let mut list = Vec::new();
    let mut rows = q.query([])?;
    while let Some(row) = rows.next()? {
        let mut item = json!({"id":row.get::<_,i64>(0)?,"scope":row.get::<_,i64>(1)?,"name":row.get::<_,String>(2)?,"version":row.get::<_,i64>(3)?});
        if full {
            item["scene"] = serde_json::from_str::<Value>(&row.get::<_, String>(4)?)?;
            let done = if trashed {
                serde_json::from_str::<Vec<i64>>(&row.get::<_, String>(5)?)?
            } else {
                completed(db, row.get(0)?)?
            };
            if trashed || !done.is_empty() {
                item["done"] = json!(done);
            }
        }
        list.push(item)
    }
    Ok(list)
}

pub fn append(db: &Connection, result: &mut Value, full: bool) -> Result<()> {
    result["boards"] = Value::Array(board_list(db, full, false)?);
    let trash = board_list(db, full, true)?;
    if full && trash.is_empty() {
        // Keep the v3 archive digest identical when no boards are in the trash.
        if let Some(obj) = result.as_object_mut() {
            obj.remove("trashedBoards");
        }
    } else {
        result["trashedBoards"] = Value::Array(trash);
    }
    let mut q = db.prepare("SELECT scope,version,ids FROM shelf_order ORDER BY scope")?;
    let mut rows = q.query([])?;
    let mut orders = Vec::new();
    while let Some(row) = rows.next()? {
        let ids = serde_json::from_str::<Vec<i64>>(&row.get::<_, String>(2)?)?;
        orders.push(json!({"scope":row.get::<_,i64>(0)?,"version":row.get::<_,i64>(1)?,"ids":ids}));
    }
    result["orders"] = Value::Array(orders);
    if !full {
        result["boardHistory"] = json!(true);
        result["boardPlacement"] = json!(true);
        result["treeMoves"] = json!(true);
        result["identity"] = json!(db.query_row(
            "SELECT identity FROM library_info WHERE id=1",
            [],
            |row| row.get::<_, String>(0)
        )?);
    } else if let Some(obj) = result.as_object_mut() {
        obj.remove("identity");
    }
    Ok(())
}
pub fn load(db: &Connection, id: i64) -> Result<Value> {
    let (version, body, scope, name): (i64, String, i64, String) = db
        .query_row(
            "SELECT version,scene,scope,name FROM boards WHERE id=?",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .context("Доска не найдена")?;
    let mut scene = serde_json::from_str::<Value>(&body)?;
    let done = completed(db, id)?;
    with_marks(&mut scene, &done)?;
    Ok(json!({"id":id,"version":version,"scope":scope,"name":name,"scene":scene}))
}

fn with_marks(scene: &mut Value, done: &[i64]) -> Result<()> {
    for node in scene["nodes"].as_array_mut().context("Нет данных доски")? {
        // A compact v3 scene can omit an origin coordinate. A full board
        // read must still provide both coordinates for an exact update.
        let fields = node.as_object_mut().context("Некорректный элемент доски")?;
        for axis in ["x", "y"] {
            if !fields.contains_key(axis) {
                fields.insert(axis.to_owned(), json!(0.0));
            }
        }
        if node["kind"] == "card"
            && node["item"]
                .as_i64()
                .is_some_and(|item| done.binary_search(&item).is_ok())
        {
            node["done"] = json!(true);
        }
    }
    Ok(())
}

/// Canonical representation used by the board API, including RPC-only card marks.
pub(crate) fn scene_value(scene: &Scene) -> Result<Value> {
    let mut value = serde_json::to_value(scene)?;
    for (node, block) in value["nodes"]
        .as_array_mut()
        .context("Нет данных доски")?
        .iter_mut()
        .zip(&scene.nodes)
    {
        ensure!(
            block.kind == "card" || block.done.is_none(),
            "Готовность можно отметить только у карточки"
        );
        if block.done == Some(true) {
            node["done"] = json!(true);
        }
    }
    Ok(value)
}
fn title(name: &str) -> Result<&str> {
    let n = name.trim();
    ensure!(
        !n.is_empty() && n.chars().count() <= 96 && !n.contains('\0'),
        "Введите название доски до 96 символов"
    );
    Ok(n)
}
pub(crate) fn bump(v: i64) -> Result<i64> {
    ensure!(
        (0..9_007_199_254_740_000).contains(&v),
        "Неверная версия доски"
    );
    Ok(now().max(v + 1))
}
pub fn change(db: &Transaction<'_>, r: &Request) -> Result<Value> {
    change_with_source(db, r, false)
}

// Only the history handler can supply a graph assembled entirely from
// already stored scenes. Never accept this flag from a client or MCP.
fn change_with_source(db: &Transaction<'_>, r: &Request, history: bool) -> Result<Value> {
    let next = bump(r.version)?;
    if r.op == "arrange" {
        check_scope(db, r.scope)?;
        let v: Option<i64> = db
            .query_row(
                "SELECT version FROM shelf_order WHERE scope=?",
                [r.scope],
                |x| x.get(0),
            )
            .optional()?;
        ensure!(
            v.unwrap_or_default() == r.version,
            "Порядок уже изменили в другом окне. Обновите полку"
        );
        validate_order(db, &r.ids)?;
        db.execute("INSERT INTO shelf_order(scope,version,ids) VALUES(?,?,?) ON CONFLICT(scope) DO UPDATE SET version=excluded.version,ids=excluded.ids",params![r.scope,next,serde_json::to_string(&r.ids)?])?;
        return Ok(json!({"version":next}));
    }
    if matches!(
        r.op.as_str(),
        "deleteBoard" | "trashBoard" | "restoreBoard" | "purgeBoard"
    ) {
        return trash::change(db, r, next);
    }
    if r.op == "moveBoard" {
        ensure!(r.id > 0 && !r.generation.is_empty(), CONFLICT);
        check_scope(db, r.scope)?;
        let (source, name): (i64, String) = db
            .query_row(
                "SELECT scope,name FROM boards WHERE id=? AND version=?",
                params![r.id, r.version],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .context(CONFLICT)?;
        if source == r.scope {
            return Ok(
                json!({"id":r.id,"name":name,"scope":source,"version":r.version,"changed":false}),
            );
        }
        // Keep the board ID, scene, progress and local history. A move
        // never moves the materials referenced by this or other boards.
        let name = available_name(db, r.scope, &name, |n| format!(" · {n}"))?;
        ensure!(
            db.execute(
                "UPDATE boards SET scope=?,name=?,version=? WHERE id=? AND version=?",
                params![r.scope, name, next, r.id, r.version],
            )? == 1,
            CONFLICT
        );
        return Ok(json!({"id":r.id,"name":name,"scope":r.scope,"version":next}));
    }
    let name = title(&r.name)?;
    let id = match r.op.as_str() {
        "saveBoard" => {
            let scene = r.scene.as_ref().context("Нет данных доски")?;
            if r.source_board != 0 {
                ensure!(
                    r.source_board > 0 && r.id == 0 && r.board_format == 4 && !r.agent,
                    "Неверный номер доски"
                );
            }
            if r.source_board != 0 || references::extended(scene) {
                ensure!(
                    !r.generation.is_empty(),
                    "Библиотека изменилась. Скопируй ввод и открой окно заново."
                );
                crate::store::check_generation(db, &r.generation)?;
            }
            if r.id > 0 && (r.board_format < 4 || r.generation.is_empty()) {
                references::check_legacy_write(db, r.id, scene)?;
            }
            let body = pack(db, scene)?;
            if history {
                timeline::check_stored_targets(db, scene)?;
            } else {
                references::check_targets(db, r.id, r.source_board, scene)?;
            }
            let mut done: Vec<_> = scene
                .nodes
                .iter()
                .filter(|node| node.done == Some(true))
                .map(|node| node.item)
                .collect();
            let board = if r.id == 0 {
                check_scope(db, r.scope)?;
                ensure!(r.version == 0, CONFLICT);
                db.execute(
                    "INSERT INTO boards(scope,name,version,scene) VALUES(?,?,?,?)",
                    params![r.scope, name, next, body],
                )
                .context("Здесь уже есть доска с таким названием")?;
                db.last_insert_rowid()
            } else {
                // Older clients use a successful save as a version barrier.
                // Current clients can skip an identical autosave, including
                // the separate completion marks. A restore always makes a head.
                let mut removed = false;
                if r.board_format == 4 && !r.agent {
                    let different = db
                        .query_row(
                            "SELECT nullif(scene,?) FROM boards WHERE id=? AND version=? AND scope=?",
                            params![body, r.id, r.version, r.scope],
                            |r| r.get::<_, Option<String>>(0),
                        )
                        .context(CONFLICT)?;
                    let same;
                    (same, removed) = match different {
                        None => (true, false),
                        Some(raw) => scene.compare_stored_graph(&raw)?,
                    };
                    if same {
                        done.sort_unstable();
                        if completed(db, r.id)? == done {
                            return Ok(json!({"id":r.id,"version":r.version,"changed":false}));
                        }
                    }
                }
                let reason = if history && r.mode != "detach" {
                    "restore"
                } else if r.agent {
                    "agent"
                } else if removed {
                    "delete"
                } else {
                    "auto"
                };
                history::capture(db, r.id, reason, "")?;
                ensure!(
                    db.execute(
                        "UPDATE boards SET scene=?,version=? WHERE id=? AND version=? AND scope=?",
                        params![body, next, r.id, r.version, r.scope]
                    )? == 1,
                    CONFLICT
                );
                r.id
            };
            save_progress(db, board, &done)?;
            board
        }
        "renameBoard" => {
            let same = db
                .query_row(
                    "SELECT name=? FROM boards WHERE id=? AND version=?",
                    params![name, r.id, r.version],
                    |r| r.get::<_, bool>(0),
                )
                .context(CONFLICT)?;
            if same {
                return Ok(json!({"id":r.id,"version":r.version,"changed":false}));
            }
            ensure!(
                db.execute(
                    "UPDATE boards SET name=?,version=? WHERE id=? AND version=?",
                    params![name, next, r.id, r.version]
                )
                .context("Здесь уже есть доска с таким названием")?
                    == 1,
                CONFLICT
            );
            r.id
        }
        _ => bail!("Неизвестная операция с доской"),
    };
    Ok(json!({"id":id,"version":next}))
}
fn available_name(
    db: &Connection,
    scope: i64,
    name: &str,
    suffix: impl Fn(i64) -> String,
) -> Result<String> {
    let mut candidate = name.to_owned();
    let mut counter = 2;
    let mut query =
        db.prepare_cached("SELECT EXISTS(SELECT 1 FROM boards WHERE scope=? AND name=?)")?;
    while query.query_row(params![scope, candidate], |r| r.get::<_, bool>(0))? {
        candidate = name.chars().take(78).collect::<String>() + &suffix(counter);
        counter += 1;
    }
    Ok(candidate)
}

pub fn move_boards(db: &Connection, source: i64, parent: i64) -> Result<()> {
    db.execute("DELETE FROM shelf_order WHERE scope=?", [source])?;
    let boards = db
        .prepare(
            "SELECT id,name,version,0 FROM boards WHERE scope=?1
                  UNION ALL SELECT id,name,version,1 FROM board_trash WHERE scope=?1",
        )?
        .query_map([source], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, bool>(3)?,
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for (id, name, version, trashed) in boards {
        if trashed {
            // Removed boards may share a name until one is restored.
            db.execute(
                "UPDATE board_trash SET scope=?,version=? WHERE id=?",
                params![parent, bump(version)?, id],
            )?;
        } else {
            let new_name = available_name(db, parent, &name, |n| format!(" · {n}"))?;
            db.execute(
                "UPDATE boards SET scope=?,name=?,version=? WHERE id=?",
                params![parent, new_name, bump(version)?, id],
            )?;
        }
    }
    Ok(())
}
pub fn remove_items(db: &Connection, ids: &HashSet<i64>) -> Result<()> {
    if ids.is_empty() {
        return Ok(());
    }
    purge::items(db, ids)?;
    let mut q = db.prepare("SELECT scope,version,ids FROM shelf_order")?;
    let rows = q
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for (scope, version, body) in rows {
        let mut order = serde_json::from_str::<Vec<i64>>(&body)?;
        let len = order.len();
        order.retain(|v| !ids.contains(v));
        if order.len() != len {
            db.execute(
                "UPDATE shelf_order SET version=?,ids=? WHERE scope=?",
                params![bump(version)?, serde_json::to_string(&order)?, scope],
            )?;
        }
    }
    Ok(())
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SavedBoard {
    id: i64,
    version: i64,
    scope: i64,
    name: String,
    scene: Scene,
    #[serde(default)]
    done: Vec<i64>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SavedOrder {
    scope: i64,
    version: i64,
    ids: Vec<i64>,
}
pub fn restore(db: &Transaction<'_>, state: &Value) -> Result<()> {
    if state["format"] != 3 && state["format"] != 4 {
        ensure!(
            state
                .get("trashedBoards")
                .is_none_or(|value| value.as_array().is_some_and(Vec::is_empty)),
            "Неподдерживаемая версия архива"
        );
        return Ok(());
    }
    let active = state["boards"]
        .as_array()
        .context("В архиве отсутствуют доски")?;
    let removed = match state.get("trashedBoards") {
        Some(v) => v
            .as_array()
            .context("В архиве неверные данные корзины досок")?
            .as_slice(),
        None => &[],
    };
    let mut ids = HashSet::new();
    let mut targets = HashSet::new();
    let mut highest = 0;
    for (v, trashed) in active
        .iter()
        .map(|v| (v, false))
        .chain(removed.iter().map(|v| (v, true)))
    {
        let mut b: SavedBoard = serde_json::from_value(v.clone())?;
        ensure!(
            state["format"] == 4 || !references::extended(&b.scene),
            "Неподдерживаемая версия архива"
        );
        targets.extend(
            b.scene
                .nodes
                .iter()
                .filter_map(|n| n.link.as_ref().map(|l| l.board)),
        );
        check_scope(db, b.scope)?;
        ensure!(
            b.id > 0 && b.id < 9_007_199_254_740_000 && b.version > 0 && ids.insert(b.id),
            "Неверный номер доски"
        );
        bump(b.version)?;
        let body = pack(db, &b.scene)?;
        let mut cards: HashSet<_> = b
            .scene
            .nodes
            .iter()
            .filter(|n| n.kind == "card")
            .map(|n| n.item)
            .collect();
        ensure!(
            b.scene.nodes.iter().all(|n| n.done.is_none())
                && b.done.iter().all(|id| cards.remove(id)),
            "В архиве неверные отметки готовности на доске"
        );
        let name = title(&b.name)?;
        if trashed {
            highest = highest.max(b.id);
            b.done.sort_unstable();
            db.execute(
                "INSERT INTO board_trash(id,scope,name,version,scene,done) VALUES(?,?,?,?,?,?)",
                params![
                    b.id,
                    b.scope,
                    name,
                    b.version,
                    body,
                    serde_json::to_string(&b.done)?
                ],
            )?;
        } else {
            db.execute(
                "INSERT INTO boards VALUES(?,?,?,?,?)",
                params![b.id, b.scope, name, b.version, body],
            )?;
            save_progress(db, b.id, &b.done)?;
        }
    }
    // Both endpoints can be in Trash. A missing anchor falls back to its board,
    // but an unknown board ID could silently alias a future board on this device.
    ensure!(targets.is_subset(&ids), "Доска не найдена");
    trash::reserve_ids(db, highest)?;
    db.execute("DELETE FROM shelf_order", [])?;
    for v in state["orders"]
        .as_array()
        .context("В архиве отсутствует порядок карточек")?
    {
        let order: SavedOrder = serde_json::from_value(v.clone())?;
        check_scope(db, order.scope)?;
        validate_order(db, &order.ids)?;
        bump(order.version)?;
        ensure!(order.version > 0, "Неверная версия раскладки");
        db.execute(
            "INSERT INTO shelf_order VALUES(?,?,?)",
            params![
                order.scope,
                order.version,
                serde_json::to_string(&order.ids)?
            ],
        )?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    mod extensions;
    mod moves;
    mod placement;
    mod timeline;

    use super::*;
    use crate::{
        backup,
        store::{Library, Shared},
    };
    use std::{io::Cursor, time::Duration};
    use tempfile::{tempdir, TempDir};
    use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

    fn rpc(lib: &Shared, request: Value) -> Result<Value> {
        lib.execute(serde_json::from_value(request)?)
    }

    fn sample() -> Result<(TempDir, Shared)> {
        let dir = tempdir()?;
        let lib = Library::open(dir.path().into())?;
        rpc(
            &lib,
            json!({"op":"add","items":[{"body":"A"},{"body":"B"},{"body":"C"}]}),
        )?;
        Ok((dir, lib))
    }

    fn create(name: &str) -> Value {
        json!({"op":"saveBoard","name":name,"scene":{"nodes":[
            {"id":"two","kind":"card","item":2,"w":150,"h":180,"done":false},
            {"id":"one","kind":"card","item":1,"w":230,"h":110,"done":true},
            {"id":"note","kind":"note","text":"Memo","w":120,"h":80}
        ],"edges":[{"id":"line","from":"two","to":"note"}]}})
    }

    fn marks(lib: &Shared, board: i64) -> Result<Vec<i64>> {
        let db = lib.conn()?;
        completed(&db, board)
    }

    #[tokio::test]
    async fn progress_round_trips_through_the_server_without_changing_scene_storage() -> Result<()>
    {
        let (_dir, lib) = sample()?;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let url = format!("http://{}/api/rpc", listener.local_addr()?);
        let app = crate::router(lib.clone());
        let task = tokio::spawn(async move { axum::serve(listener, app).await });
        let client = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(5))
            .build()?;
        let post = |v: Value| {
            client
                .post(&url)
                .bearer_auth(&lib.key)
                .header("Content-Type", "application/json")
                .body(v.to_string())
                .send()
        };
        let response = post(create("Graph")).await?.error_for_status()?;
        let saved: Value = serde_json::from_slice(&response.bytes().await?)?;
        let read = json!({"op":"board","id":saved["id"]});
        let response = post(read.clone()).await?.error_for_status()?;
        let file: Value = serde_json::from_slice(&response.bytes().await?)?;
        assert_eq!(file["version"], saved["version"]);
        assert_eq!(file["scene"]["nodes"][1]["done"], true);
        for i in [0, 2] {
            assert!(file["scene"]["nodes"][i].get("done").is_none());
        }
        let stored: String = lib
            .conn()?
            .query_row("SELECT scene FROM boards", [], |r| r.get(0))?;
        assert!(!stored.contains("\"done\""));
        let state = rpc(&lib, json!({"op":"state"}))?;
        assert!(state["boards"][0].get("done").is_none());
        assert!(state["boards"][0].get("scene").is_none());

        let mut edit = file;
        edit["op"] = json!("saveBoard");
        edit["scene"]["nodes"][0]["done"] = json!(true);
        edit["scene"]["nodes"][1]["done"] = json!(false);
        post(edit.clone()).await?.error_for_status()?;
        assert_eq!(marks(&lib, 1)?, [2]);
        edit["scene"]["nodes"][0]["done"] = json!(false);
        assert!(post(edit).await?.status().is_client_error());
        assert_eq!(marks(&lib, 1)?, [2]);
        let mut clear = rpc(&lib, read)?;
        clear["op"] = json!("saveBoard");
        clear["scene"]["nodes"][0]
            .as_object_mut()
            .unwrap()
            .remove("done");
        post(clear).await?.error_for_status()?;
        assert!(marks(&lib, 1)?.is_empty());
        task.abort();
        Ok(())
    }

    #[test]
    fn only_cards_accept_boolean_marks_and_failed_writes_roll_back() -> Result<()> {
        let (_dir, lib) = sample()?;
        for (index, bad) in [
            (2, json!(false)),
            (2, json!(true)),
            (0, Value::Null),
            (0, json!(1)),
            (0, json!("yes")),
        ] {
            let mut request = create("Bad");
            request["scene"]["nodes"][index]["done"] = bad;
            assert!(rpc(&lib, request).is_err());
        }
        let saved = rpc(&lib, create("Graph"))?;
        let read = json!({"op":"board","id":saved["id"]});
        let before = rpc(&lib, read.clone())?;
        let mut edit = before.clone();
        edit["op"] = json!("saveBoard");
        edit["scene"]["nodes"][0]["done"] = json!(true);
        edit["scene"]["nodes"][1]["done"] = json!(false);
        edit["scene"]["nodes"][1]["x"] = json!(100);
        lib.conn()?.execute_batch(
            "CREATE TEMP TRIGGER fail_mark BEFORE INSERT ON board_done WHEN NEW.item=2
             BEGIN SELECT RAISE(ABORT,'simulated write failure'); END;",
        )?;
        let version = rpc(&lib, json!({"op":"state"}))?;
        assert!(rpc(&lib, edit).is_err());
        assert_eq!(rpc(&lib, read)?, before);
        assert_eq!(rpc(&lib, json!({"op":"state"}))?, version);
        assert_eq!(marks(&lib, 1)?, [1]);
        Ok(())
    }

    #[test]
    fn migrate_v3_and_keep_marks_local_across_older_writes_and_deletion() -> Result<()> {
        let (old, lib) = sample()?;
        let saved = rpc(&lib, create("First"))?;
        drop(lib);
        let path = old.path().join("polka.sqlite");
        Connection::open(&path)?.execute_batch(
            "DROP TRIGGER prune_board_done; DROP TABLE board_done; DROP TABLE board_history;
             PRAGMA user_version=3; PRAGMA wal_checkpoint(TRUNCATE);",
        )?;
        let copy = tempdir()?;
        std::fs::copy(path, copy.path().join("polka.sqlite"))?;
        let lib = Library::open(copy.path().into())?;
        assert_eq!(
            lib.conn()?
                .pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))?,
            4
        );
        assert!(marks(&lib, 1)?.is_empty());
        let mut edit = create("First");
        edit["id"] = saved["id"].clone();
        edit["version"] = saved["version"].clone();
        edit["scene"]["nodes"][0]["done"] = json!(true);
        rpc(&lib, edit)?;
        rpc(&lib, create("Second"))?;
        assert_eq!(marks(&lib, 1)?, [1, 2]);
        assert_eq!(marks(&lib, 2)?, [1]);

        // A 1.3 client writes only the geometry. A removed card must not
        // regain a stale mark if the client later adds it back.
        {
            let db = lib.conn()?;
            let body: String =
                db.query_row("SELECT scene FROM boards WHERE id=1", [], |row| row.get(0))?;
            db.execute("UPDATE boards SET scene=json_remove(scene,'$.nodes[1]'),version=version+1 WHERE id=1",[])?;
            db.execute(
                "UPDATE boards SET scene=?,version=version+1 WHERE id=1",
                [body],
            )?;
        }
        assert_eq!(marks(&lib, 1)?, [2]);
        assert_eq!(marks(&lib, 2)?, [1]);
        rpc(&lib, json!({"op":"trash","ids":[2],"trashed":true}))?;
        assert_eq!(marks(&lib, 1)?, [2]);
        rpc(&lib, json!({"op":"purge","ids":[2]}))?;
        assert!(marks(&lib, 1)?.is_empty());
        assert_eq!(marks(&lib, 2)?, [1]);
        let remaining = rpc(&lib, json!({"op":"board","id":2}))?;
        assert_eq!(remaining["scene"]["nodes"][0]["done"], true);
        rpc(
            &lib,
            json!({"op":"deleteBoard","id":2,"version":remaining["version"]}),
        )?;
        assert!(marks(&lib, 2)?.is_empty());
        Ok(())
    }

    fn archive(state: &Value) -> Result<Cursor<Vec<u8>>> {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file("library.json", SimpleFileOptions::default())?;
        serde_json::to_writer(&mut zip, state)?;
        Ok(Cursor::new(zip.finish()?.into_inner()))
    }

    #[test]
    fn image_backgrounds_survive_zip_and_folder_sync_per_board() -> Result<()> {
        use crate::folder_sync::{run, Action};

        let root = tempdir()?;
        let source = Library::open(root.path().join("source"))?;
        source.upload(0, "image.png", 0, include_bytes!("../icons/128x128.png"), 0)?;
        let original = rpc(&source, json!({"op":"state"}))?["items"].clone();
        assert_eq!(original[0]["kind"], "image");
        let item = &original[0]["id"];

        // A v3 card already has a tone. Preserve the same image on different
        // backgrounds without adding fields older scene readers would reject.
        for tone in ["paper", "ink"] {
            rpc(
                &source,
                json!({"op":"saveBoard","name":tone,"scene":{"nodes":[
                    {"id":"photo","kind":"card","item":item,"w":150,"h":150,"tone":tone,"done":true}
                ],"edges":[]}}),
            )?;
        }
        let board = |lib: &Shared, id: i64| rpc(lib, json!({"op":"board","id":id}));
        let light = board(&source, 1)?;
        let dark = board(&source, 2)?;
        assert_eq!(light["scene"]["nodes"][0]["tone"], "paper");
        assert_eq!(dark["scene"]["nodes"][0]["tone"], "ink");
        assert_eq!(dark["scene"]["nodes"][0]["done"], true);
        for bad in [Value::Null, json!("black"), json!("transparent")] {
            let mut edit = dark.clone();
            edit["op"] = json!("saveBoard");
            edit["scene"]["nodes"][0]["tone"] = bad;
            assert!(rpc(&source, edit).is_err());
        }
        assert_eq!(board(&source, 2)?, dark);

        let copy = Library::open(root.path().join("copy"))?;
        let zip = backup::backup(source.clone())?;
        assert_eq!(backup::restore(copy.clone(), zip.reopen()?)?, 1);
        assert_eq!(board(&copy, 1)?, light);
        assert_eq!(board(&copy, 2)?, dark);

        let cloud = tempdir()?;
        let connect = |lib: &Shared| run(lib, Action::Connect(cloud.path().into()), true);
        let peer = Library::open(root.path().join("peer"))?;
        assert_eq!(connect(&copy)?["state"], "ready");
        assert_eq!(connect(&peer)?["state"], "changed");
        assert_eq!(board(&peer, 1)?, light);
        assert_eq!(board(&peer, 2)?, dark);

        let mut clear = dark;
        clear["op"] = json!("saveBoard");
        clear["scene"]["nodes"][0]
            .as_object_mut()
            .unwrap()
            .remove("tone");
        rpc(&peer, clear)?;
        assert_eq!(run(&peer, Action::Tick, true)?["state"], "ready");
        assert_eq!(run(&copy, Action::Tick, true)?["state"], "changed");
        let cleared = board(&copy, 2)?;
        assert_eq!(cleared["scene"]["nodes"][0]["tone"], "");
        assert_eq!(cleared["scene"]["nodes"][0]["done"], true);
        assert_eq!(board(&copy, 1)?, light);
        assert_eq!(rpc(&copy, json!({"op":"state"}))?["items"], original);
        Ok(())
    }

    #[test]
    fn archive_keeps_progress_outside_scene_and_rejects_bad_marks_atomically() -> Result<()> {
        let (_dir, lib) = sample()?;
        let mut first = create("First");
        first["scene"]["nodes"][0]["done"] = json!(true);
        rpc(&lib, first)?;
        let mut second = create("Second");
        second["scene"]["nodes"][1]["done"] = json!(false);
        rpc(&lib, second)?;
        let zip = backup::backup(lib.clone())?;
        let mut reader = ZipArchive::new(zip.reopen()?)?;
        let mut state: Value = serde_json::from_reader(reader.by_name("library.json")?)?;
        assert_eq!(state["format"], 3);
        assert_eq!(state["boards"][0]["done"], json!([1, 2]));
        assert!(state["boards"][1].get("done").is_none());
        assert!(!state["boards"][0]["scene"].to_string().contains("\"done\""));
        let copy = tempdir()?;
        let restored = Library::open(copy.path().into())?;
        assert_eq!(backup::restore(restored.clone(), zip.reopen()?)?, 3);
        assert_eq!(marks(&restored, 1)?, [1, 2]);
        assert!(marks(&restored, 2)?.is_empty());
        let clean = tempdir()?;
        let target = Library::open(clean.path().into())?;
        let empty = rpc(&target, json!({"op":"state"}))?;
        for ids in [
            json!([1, 1]),
            json!([3]),
            json!([400]),
            json!([true]),
            Value::Null,
        ] {
            let mut invalid = state.clone();
            invalid["boards"][1]["done"] = ids;
            assert!(backup::restore(target.clone(), archive(&invalid)?).is_err());
            assert_eq!(rpc(&target, json!({"op":"state"}))?, empty);
            assert!(marks(&target, 1)?.is_empty());
        }
        let mut invalid = state.clone();
        invalid["boards"][0]["scene"]["nodes"][1]["done"] = json!(true);
        assert!(backup::restore(target.clone(), archive(&invalid)?).is_err());
        state["boards"][0].as_object_mut().unwrap().remove("done");
        assert_eq!(backup::restore(target.clone(), archive(&state)?)?, 3);
        assert!(marks(&target, 1)?.is_empty());
        Ok(())
    }
}
