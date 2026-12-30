//! Boards store geometry, text and references. Titles, previews and originals stay on the shelf.
use crate::store::{folder_exists, now, Request, MB};
use anyhow::{bail, ensure, Context, Result};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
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
    // Polka 1.3 reads this same scene with deny_unknown_fields, including
    // during trash cleanup. Only the RPC representation may carry this flag.
    #[serde(skip_serializing, deserialize_with = "read_done")]
    done: Option<bool>,
    text: String,
    tone: String,
    weight: f64,
    points: Vec<[f64; 2]>,
}

// Omission is valid. An explicit value must be boolean, including on cards.
fn read_done<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Option<bool>, D::Error> {
    bool::deserialize(input).map(Some)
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
            let done = completed(db, row.get(0)?)?;
            if !done.is_empty() {
                item["done"] = json!(done);
            }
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
    let mut scene = serde_json::from_str::<Value>(&body)?;
    let done = completed(db, id)?;
    if !done.is_empty() {
        for node in scene["nodes"].as_array_mut().context("Нет данных доски")? {
            if node["kind"] == "card"
                && node["item"]
                    .as_i64()
                    .is_some_and(|item| done.binary_search(&item).is_ok())
            {
                node["done"] = json!(true);
            }
        }
    }
    Ok(json!({"id":id,"version":version,"scope":scope,"name":name,"scene":scene}))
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
pub fn change(db: &Transaction<'_>, r: &Request) -> Result<Value> {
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
            let scene = r.scene.as_ref().context("Нет данных доски")?;
            let body = pack(db, scene)?;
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
                ensure!(
                    db.execute(
                        "UPDATE boards SET scene=?,version=? WHERE id=? AND version=? AND scope=?",
                        params![body, next, r.id, r.version, r.scope]
                    )? == 1,
                    CONFLICT
                );
                r.id
            };
            let done: Vec<_> = scene
                .nodes
                .iter()
                .filter(|node| node.done == Some(true))
                .map(|node| node.item)
                .collect();
            save_progress(db, board, &done)?;
            board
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
    #[serde(default)]
    done: Vec<i64>,
}
#[derive(Deserialize)]
struct SavedOrder {
    scope: i64,
    version: i64,
    ids: Vec<i64>,
}
pub fn restore(db: &Transaction<'_>, state: &Value) -> Result<()> {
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
        db.execute(
            "INSERT INTO boards VALUES(?,?,?,?,?)",
            params![b.id, b.scope, title(&b.name)?, b.version, body],
        )?;
        save_progress(db, b.id, &b.done)?;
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

#[cfg(test)]
mod tests {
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
            "DROP TRIGGER prune_board_done; DROP TABLE board_done; PRAGMA wal_checkpoint(TRUNCATE);"
        )?;
        let copy = tempdir()?;
        std::fs::copy(path, copy.path().join("polka.sqlite"))?;
        let lib = Library::open(copy.path().into())?;
        assert_eq!(
            lib.conn()?
                .pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))?,
            3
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
