//! Boards store geometry, text and references. Titles, previews and originals stay on the shelf.
use crate::store::{folder_exists, now, Request, MB};
use anyhow::{bail, ensure, Context, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;

#[derive(Default, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scene {
    nodes: Vec<Block>,
    edges: Vec<Wire>,
}

#[derive(Default, Debug, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct Block {
    id: String,
    kind: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    item: i64,
    text: String,
    tone: String,
    weight: f64,
    points: Vec<[f64; 2]>,
}

#[derive(Default, Debug, Serialize, Deserialize)]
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
}

fn valid_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 72
        && key
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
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
fn pack(db: &Connection, scene: &Scene) -> Result<String> {
    ensure!(
        scene.nodes.len() <= 3000 && scene.edges.len() <= 5000,
        "Для следующих материалов создайте ещё одну доску"
    );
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
    let body = serde_json::to_string(scene)?;
    ensure!(
        body.len() <= 8 * MB,
        "Доска больше 8 МБ. Разделите её на несколько"
    );
    Ok(body)
}
pub fn migrate(db: &mut Connection) -> Result<()> {
    let tx = db.transaction()?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS boards(
        id INTEGER PRIMARY KEY AUTOINCREMENT, scope INTEGER NOT NULL, name TEXT NOT NULL, version INTEGER NOT NULL,
        scene TEXT NOT NULL, UNIQUE(scope,name));
        CREATE TABLE IF NOT EXISTS shelf_order(scope INTEGER PRIMARY KEY, version INTEGER NOT NULL, ids TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS library_info(id INTEGER PRIMARY KEY, identity TEXT NOT NULL);
        PRAGMA user_version=3;")?;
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

pub fn append(db: &Connection, result: &mut Value, full: bool) -> Result<()> {
    let mut q = db.prepare(if full {
        "SELECT id,scope,name,version,scene FROM boards ORDER BY id"
    } else {
        "SELECT id,scope,name,version FROM boards ORDER BY id"
    })?;
    let mut list = Vec::new();
    let mut rows = q.query([])?;
    while let Some(row) = rows.next()? {
        let mut item = json!({"id":row.get::<_,i64>(0)?,"scope":row.get::<_,i64>(1)?,"name":row.get::<_,String>(2)?,"version":row.get::<_,i64>(3)?});
        if full {
            item["scene"] = serde_json::from_str::<Value>(&row.get::<_, String>(4)?)?;
        }
        list.push(item)
    }
    result["boards"] = Value::Array(list);
    let mut q = db.prepare("SELECT scope,version,ids FROM shelf_order ORDER BY scope")?;
    let mut rows = q.query([])?;
    let mut orders = Vec::new();
    while let Some(row) = rows.next()? {
        let ids = serde_json::from_str::<Vec<i64>>(&row.get::<_, String>(2)?)?;
        orders.push(json!({"scope":row.get::<_,i64>(0)?,"version":row.get::<_,i64>(1)?,"ids":ids}));
    }
    result["orders"] = Value::Array(orders);
    if !full {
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
    Ok(
        json!({"id":id,"version":version,"scope":scope,"name":name,"scene":serde_json::from_str::<Value>(&body)?}),
    )
}
fn title(name: &str) -> Result<&str> {
    let n = name.trim();
    ensure!(
        !n.is_empty() && n.chars().count() <= 96 && !n.contains('\0'),
        "Введите название доски до 96 символов"
    );
    Ok(n)
}
fn bump(v: i64) -> Result<i64> {
    ensure!(
        (0..9_007_199_254_740_000).contains(&v),
        "Неверная версия доски"
    );
    Ok(now().max(v + 1))
}
pub fn change(db: &Connection, r: &Request) -> Result<Value> {
    const CONFLICT: &str = "Доска изменилась в другом окне";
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
    if r.op == "deleteBoard" {
        ensure!(
            db.execute(
                "DELETE FROM boards WHERE id=? AND version=?",
                params![r.id, r.version]
            )? == 1,
            CONFLICT
        );
        return Ok(json!({"ok":true}));
    }
    let name = title(&r.name)?;
    let id = match r.op.as_str() {
        "saveBoard" => {
            let body = pack(db, r.scene.as_ref().context("Нет данных доски")?)?;
            if r.id == 0 {
                check_scope(db, r.scope)?;
                ensure!(r.version == 0, CONFLICT);
                db.execute(
                    "INSERT INTO boards(scope,name,version,scene) VALUES(?,?,?,?)",
                    params![r.scope, name, next, body],
                )
                .context("Здесь уже есть доска с таким названием")?;
                db.last_insert_rowid()
            } else {
                ensure!(
                    db.execute(
                        "UPDATE boards SET scene=?,version=? WHERE id=? AND version=? AND scope=?",
                        params![body, next, r.id, r.version, r.scope]
                    )? == 1,
                    CONFLICT
                );
                r.id
            }
        }
        "renameBoard" => {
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
pub fn move_boards(db: &Connection, source: i64, parent: i64) -> Result<()> {
    db.execute("DELETE FROM shelf_order WHERE scope=?", [source])?;
    let boards = db
        .prepare("SELECT id,name,version FROM boards WHERE scope=?")?
        .query_map([source], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for (id, name, version) in boards {
        let mut new_name = name.clone();
        let mut counter = 2;
        while db.query_row(
            "SELECT EXISTS(SELECT 1 FROM boards WHERE scope=? AND name=?)",
            params![parent, new_name],
            |r| r.get::<_, bool>(0),
        )? {
            new_name = format!(
                "{} · {}",
                name.chars().take(78).collect::<String>(),
                counter
            );
            counter += 1;
        }
        db.execute(
            "UPDATE boards SET scope=?,name=?,version=? WHERE id=?",
            params![parent, new_name, bump(version)?, id],
        )?;
    }
    Ok(())
}
pub fn remove_items(db: &Connection, ids: &HashSet<i64>) -> Result<()> {
    if ids.is_empty() {
        return Ok(());
    }
    let mut q = db.prepare("SELECT id,version,scene FROM boards")?;
    let rows = q
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for (id, version, body) in rows {
        let mut scene = serde_json::from_str::<Scene>(&body)?;
        let removed: HashSet<_> = scene
            .nodes
            .iter()
            .filter(|n| ids.contains(&n.item))
            .map(|n| n.id.clone())
            .collect();
        if removed.is_empty() {
            continue;
        }
        scene.nodes.retain(|n| !removed.contains(&n.id));
        scene
            .edges
            .retain(|e| !removed.contains(&e.from) && !removed.contains(&e.to));
        db.execute(
            "UPDATE boards SET version=?,scene=? WHERE id=?",
            params![bump(version)?, serde_json::to_string(&scene)?, id],
        )?;
    }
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
struct SavedBoard {
    id: i64,
    version: i64,
    scope: i64,
    name: String,
    scene: Scene,
}
#[derive(Deserialize)]
struct SavedOrder {
    scope: i64,
    version: i64,
    ids: Vec<i64>,
}
pub fn restore(db: &Connection, state: &Value) -> Result<()> {
    if state["format"] != 3 {
        return Ok(());
    }
    for v in state["boards"]
        .as_array()
        .context("В архиве отсутствуют доски")?
    {
        let b: SavedBoard = serde_json::from_value(v.clone())?;
        check_scope(db, b.scope)?;
        ensure!(
            b.id > 0 && b.id < 9_007_199_254_740_000 && b.version > 0,
            "Неверный номер доски"
        );
        bump(b.version)?;
        db.execute(
            "INSERT INTO boards VALUES(?,?,?,?,?)",
            params![
                b.id,
                b.scope,
                title(&b.name)?,
                b.version,
                pack(db, &b.scene)?
            ],
        )?;
    }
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
