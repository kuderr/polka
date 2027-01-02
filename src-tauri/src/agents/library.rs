use super::{
    boards, entities, layout,
    reads::{self, page, BatchRead, BoardRead, MaterialRead, Search, StudyRead, TagMode},
    receipts::Receipt,
    render, Access, Action, Board, Denied,
};
use crate::{
    board,
    store::{clean, entity_version, list, search_alias, Request, Shared},
};
use anyhow::{bail, ensure, Context, Result};
use rusqlite::{Connection, OptionalExtension, Row, Transaction};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

pub fn mode(c: &Connection) -> Result<i64> {
    Ok(
        c.query_row("SELECT value FROM prefs WHERE name='agents'", [], |r| {
            r.get(0)
        })?,
    )
}

fn overview(db: &Connection) -> Result<Value> {
    let total: i64 = db.query_row("SELECT count(*) FROM items WHERE trashed=0", [], |r| {
        r.get(0)
    })?;
    let folders = list(
        db,
        "SELECT f.id,coalesce(f.parent,0),f.name,coalesce(v.version,1)
         FROM folders f LEFT JOIN entity_versions v ON v.kind='folder' AND v.id=f.id ORDER BY f.id",
        "id parent name version",
    )?;
    let lists = list(
        db,
        "SELECT p.id,p.name,count(i.id),count(i.id) FILTER (WHERE s.done=1),coalesce(v.version,1)
         FROM plans p LEFT JOIN steps s ON s.plan=p.id
         LEFT JOIN items i ON i.id=s.item AND i.trashed=0
         LEFT JOIN entity_versions v ON v.kind='study_list' AND v.id=p.id
         GROUP BY p.id ORDER BY p.id",
        "id name count completed version",
    )?;
    let boards = list(
        db,
        "SELECT id,scope,name,version FROM boards ORDER BY id",
        "id scope name version",
    )?;
    let tag_ids = db
        .prepare_cached("SELECT id FROM tags WHERE trashed=0 ORDER BY id")?
        .query_map([], |r| r.get::<_, i64>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    reads::identify(
        db,
        json!({"materials":total,"folders":folders,"study_lists":lists,
        "boards":boards,"tag_ids":tag_ids}),
    )
}

// Each query contains at most 32 words. Record which of them occur anywhere
// in each folder path without materializing every path or walking it per card.
fn folder_matches(db: &Connection, words: &[&str]) -> Result<HashMap<i64, u32>> {
    let mut resolved = HashMap::new();
    if words.is_empty() {
        return Ok(resolved);
    }
    let mut parents = HashMap::new();
    let mut ids = Vec::new();
    let mut statement = db.prepare_cached("SELECT id,coalesce(parent,0),name FROM folders")?;
    let mut rows = statement.query([])?;
    while let Some(row) = rows.next()? {
        let name = search_alias(row.get_ref(2)?.as_str()?);
        let mut mask = 0u32;
        for (i, word) in words.iter().enumerate() {
            if name.contains(word) {
                mask |= 1 << i;
            }
        }
        let id = row.get::<_, i64>(0)?;
        ids.push(id);
        parents.insert(id, (row.get::<_, i64>(1)?, mask));
    }
    // Imported folders can appear before their parents. Visit each once,
    // even for a deep tree or a malformed cycle.
    let mut path = Vec::new();
    for mut id in ids {
        while let Some((parent, mask)) = parents.remove(&id) {
            path.push((id, mask));
            id = parent;
        }
        let mut inherited = resolved.get(&id).copied().unwrap_or_default();
        while let Some((child, mask)) = path.pop() {
            inherited |= mask;
            resolved.insert(child, inherited);
        }
    }
    Ok(resolved)
}

fn compact(r: &Row<'_>) -> rusqlite::Result<Value> {
    Ok(
        json!({"id":r.get::<_,i64>(0)?,"folder":r.get::<_,i64>(1)?,"kind":r.get::<_,String>(2)?,
        "title":r.get::<_,String>(3)?,"url":clean(&r.get::<_,String>(4)?,1500),
        "has_cover":r.get::<_,bool>(5)?,"created_ms":r.get::<_,i64>(6)?,"updated_ms":r.get::<_,i64>(7)?}),
    )
}

// Enrich only the result page. Sparse searches should still be able to skip
// folders and kinds using the covering index before fetching any large text.
fn material_fields(db: &Connection, card: &mut Value) -> Result<()> {
    let id = card["id"].as_i64().context("Нет ID")?;
    card["version"] = json!(entity_version(db, "material", id)?);
    card["tag_ids"] = json!(crate::tags::live_ids(db, id)?);
    Ok(())
}

fn search(db: &Connection, p: Search) -> Result<Value> {
    reads::check_library(db, p.library_id.as_deref())?;
    let limit = page(p.limit, 15, 50);
    ensure!(p.query.len() <= 1024, "Слишком длинный запрос");
    let filter = search_alias(&p.query);
    // Match JavaScript trim and \s for pasted text, including a byte-order mark.
    let words: Vec<_> = filter
        .split(|c: char| c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}'))
        .filter(|s| !s.is_empty())
        .collect();
    ensure!(words.len() <= 32, "Не более 32 слов в запросе");
    let kind = p.kind.unwrap_or_default();
    ensure!(
        matches!(kind.as_str(), "" | "link" | "note" | "image" | "file"),
        "Неизвестный тип"
    );
    if let Some(id) = p.folder {
        crate::store::folder_exists(db, id)?;
    } else {
        ensure!(
            p.include_subfolders.is_none(),
            "Для include_subfolders укажите folder"
        );
    }
    ensure!(p.tag_ids.len() <= 128, "За раз до 128 тегов");
    let required = match p.tag_mode {
        TagMode::Any => usize::from(!p.tag_ids.is_empty()),
        TagMode::All => {
            ensure!(!p.tag_ids.is_empty(), "Укажите теги для поиска");
            p.tag_ids.len()
        }
        TagMode::Untagged => {
            ensure!(
                p.tag_ids.is_empty(),
                "Не указывайте теги при поиске без тегов"
            );
            0
        }
    };
    let ids = serde_json::to_string(&p.tag_ids)?;
    if required > 0 {
        let live: i64 = db.query_row(
            "SELECT count(*) FROM tags WHERE trashed=0 AND id IN (SELECT value FROM json_each(?))",
            [&ids],
            |r| r.get(0),
        )?;
        ensure!(live == p.tag_ids.len() as i64, "Повтор или недоступный тег");
    }
    let folder_words = folder_matches(db, &words)?;
    let mut statement = db.prepare_cached(
      "WITH RECURSIVE tree(id) AS (SELECT ?1 UNION SELECT f.id FROM folders f JOIN tree t ON f.parent=t.id WHERE ?6)
       SELECT id,coalesce(folder,0),kind,title,url,cover!='',created,updated,body,description,filename
       FROM items WHERE trashed=0 AND (?1 IS NULL OR coalesce(folder,0) IN (SELECT id FROM tree))
       AND (?2='' OR kind=?2)
       AND (?3=0 OR id IN (SELECT item FROM item_tags WHERE tag IN (SELECT value FROM json_each(?4))
                            GROUP BY item HAVING count(*)>=?3))
       AND (?5=0 OR NOT EXISTS (SELECT 1 FROM item_tags it JOIN tags t ON t.id=it.tag
                                  WHERE it.item=items.id AND t.trashed=0))
       ORDER BY created DESC,id DESC")?;
    let mut rows = statement.query(rusqlite::params![
        p.folder,
        kind,
        required as i64,
        ids,
        p.tag_mode == TagMode::Untagged,
        p.include_subfolders.unwrap_or(true)
    ])?;
    let mut matched = Vec::new();
    let mut more = false;
    let mut skip = p.offset;
    while let Some(row) = rows.next()? {
        if !words.is_empty() {
            let mask = folder_words
                .get(&row.get::<_, i64>(1)?)
                .copied()
                .unwrap_or_default();
            if mask.count_ones() as usize != words.len() {
                let mut fields = String::new();
                for ix in [3, 4, 8, 9, 10] {
                    fields.push(' ');
                    fields.push_str(row.get_ref(ix)?.as_str()?);
                }
                let folded = search_alias(&fields);
                if !words
                    .iter()
                    .enumerate()
                    .all(|(i, word)| mask & (1 << i) != 0 || folded.contains(word))
                {
                    continue;
                }
            }
        }
        if skip > 0 {
            skip -= 1;
            continue;
        }
        if matched.len() == limit {
            more = true;
            break;
        }
        let mut item = compact(row)?;
        material_fields(db, &mut item)?;
        let body = row.get_ref(8)?.as_str()?;
        item["excerpt"] = json!(clean(
            if body.is_empty() {
                row.get_ref(9)?.as_str()?
            } else {
                body
            },
            240
        ));
        matched.push(item)
    }
    reads::identify(
        db,
        json!({"items":matched,"next_offset":if more{Some(p.offset+limit)}else{None}}),
    )
}

fn card_page(db: &Connection, id: i64, offset: usize, limit: usize) -> Result<Option<Value>> {
    let mut query = db.prepare_cached(
        "SELECT id,coalesce(folder,0),kind,title,url,cover!='',created,updated,
                body,description,filename,size,manual
         FROM items WHERE id=? AND trashed=0",
    )?;
    let mut row = query
        .query_row([id], |r| {
            let mut card = compact(r)?;
            let body = r.get_ref(8)?.as_str()?;
            let count = body.chars().count();
            let limit = page(limit, 6000, 16000);
            card["url"] = Value::String(r.get(4)?);
            card["body"] = Value::String(body.chars().skip(offset).take(limit).collect());
            card["characters"] = json!(count);
            if offset.saturating_add(limit) < count {
                card["next_offset"] = json!(offset + limit);
            }
            card["description"] = Value::String(clean(r.get_ref(9)?.as_str()?, 1800));
            card["filename"] = Value::String(r.get(10)?);
            card["bytes"] = json!(r.get::<_, i64>(11)?);
            let manual = r.get::<_, i64>(12)?;
            card["manual_title"] = json!(manual & 1 != 0);
            card["manual_cover"] = json!(manual & 2 != 0);
            Ok(card)
        })
        .optional()?;
    if let Some(card) = &mut row {
        material_fields(db, card)?;
    }
    Ok(row)
}

fn read_material(db: &Connection, p: MaterialRead) -> Result<Value> {
    reads::check_library(db, p.library_id.as_deref())?;
    let mut card = card_page(db, p.id, p.offset, p.limit)?.context("Карточка не найдена")?;
    reads::check_version(db, "material", p.id, p.expected_version)?;
    let uses = board::usages(db, p.id)?;
    card["context"] = reads::material_context(db, &p, &uses)?;
    reads::identify(db, card)
}

fn batch_read(db: &Connection, p: BatchRead) -> Result<Value> {
    reads::check_library(db, p.library_id.as_deref())?;
    ensure!(
        (1..=100).contains(&p.ids.len()) && p.ids.iter().all(|id| *id > 0),
        "Укажите от 1 до 100 карточек"
    );
    ensure!(p.offset <= p.ids.len(), "Неверное смещение");
    let limit = page(p.limit, 20, 50);
    // Keep room for generation, cursors and JSON delimiters. Count escaped
    // UTF-8 bytes, not characters, and never split one card between batches.
    let mut remaining = 256 * 1024 - 1024;
    let mut items = Vec::new();
    for &id in p.ids.iter().skip(p.offset).take(limit) {
        let card = card_page(db, id, 0, p.body_limit)?
            .unwrap_or_else(|| json!({"id":id,"unavailable":true}));
        let size = serde_json::to_vec(&card)?.len() + 1;
        if size > remaining {
            ensure!(
                !items.is_empty(),
                "Слишком большая карточка. Используйте read_material"
            );
            break;
        }
        items.push(card);
        remaining -= size;
    }
    let next = p.offset + items.len();
    reads::identify(
        db,
        json!({"items":items, "next_offset":(next<p.ids.len()).then_some(next)}),
    )
}

fn read_plan(db: &Connection, p: StudyRead) -> Result<Value> {
    reads::check_library(db, p.generation.as_deref())?;
    let name: String = db
        .query_row("SELECT name FROM plans WHERE id=?", [p.id], |r| r.get(0))
        .context("Список не найден")?;
    reads::check_version(db, "study_list", p.id, p.expected_version)?;
    let version = entity_version(db, "study_list", p.id)?;
    let limit = page(p.limit, 40, 100);
    let mut q = db.prepare_cached(
        "SELECT i.id,coalesce(i.folder,0),i.kind,i.title,i.url,i.cover!='',i.created,i.updated,s.done,s.position
         FROM steps s JOIN items i ON i.id=s.item
         WHERE s.plan=? AND i.trashed=0 ORDER BY s.position LIMIT ? OFFSET ?",
    )?;
    let mut items = q
        .query_map(
            (
                p.id,
                (limit + 1) as i64,
                i64::try_from(p.offset).context("Неверное смещение")?,
            ),
            |r| {
                let mut entry = compact(r)?;
                entry["done"] = json!(r.get::<_, bool>(8)?);
                entry["position"] = json!(r.get::<_, i64>(9)?);
                Ok(entry)
            },
        )?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let more = items.len() > limit;
    items.truncate(limit);
    for card in &mut items {
        material_fields(db, card)?;
    }
    reads::identify(
        db,
        json!({"id":p.id,"name":name,"version":version,"steps":items,"next_offset":if more{Some(p.offset+limit)}else{None}}),
    )
}

fn read_board(db: &Connection, p: BoardRead) -> Result<Value> {
    reads::board_page(db, p)
}

fn valid_ids(db: &Connection, ids: &[i64]) -> Result<()> {
    ensure!(ids.len() <= 500, "За раз до 500 карточек");
    let mut seen = HashSet::new();
    let mut q = db.prepare_cached("SELECT EXISTS(SELECT 1 FROM items WHERE id=? AND trashed=0)")?;
    for id in ids {
        ensure!(
            seen.insert(*id) && q.query_row([id], |r| r.get::<_, bool>(0))?,
            "Повтор или недоступный материал"
        );
    }
    Ok(())
}
fn board_request(db: &Connection, b: Board) -> Result<Value> {
    ensure!(
        (1..=120).contains(&b.blocks.len()) && b.links.len() <= 360,
        "Нужно от 1 до 120 блоков и до 360 связей"
    );
    valid_ids(
        db,
        &b.blocks.iter().filter_map(|n| n.item).collect::<Vec<_>>(),
    )?;
    let auto = b.blocks.iter().any(|n| n.x.is_none());
    let mut nodes = Vec::new();
    let mut coords = HashMap::new();
    let mut fixed = Vec::new();
    for (i, n) in b.blocks.into_iter().enumerate() {
        ensure!(
            n.item.is_some() != n.text.is_some(),
            "У блока должна быть карточка или текст"
        );
        ensure!(
            n.x.is_some() == n.y.is_some(),
            "Задайте обе координаты или оставьте обе пустыми"
        );
        if n.x.is_some() {
            fixed.push(n.id.clone());
        }
        let (x, y) = (n.x.unwrap_or(0), n.y.unwrap_or(i as i32 * 320));
        ensure!(
            x.unsigned_abs() <= 1_000_000 && y.unsigned_abs() <= 1_000_000,
            "Неверные координаты"
        );
        ensure!(
            coords.insert(n.id.clone(), (x, y)).is_none(),
            "Повтор ID блока"
        );
        let mut block = json!({"id":n.id,"x":x,"y":y,"w":236,"h":202,"kind":"card",
            "common":n.common,"tagIds":n.tag_ids});
        if let Some(item) = n.item {
            ensure!(
                n.link.is_none() && matches!(n.kind.as_deref(), None | Some("card")),
                "Неверная ссылка на карточку"
            );
            block["item"] = json!(item);
            if let Some(tone) = n.tone {
                ensure!(
                    matches!(tone.as_str(), "paper" | "ink"),
                    "Неизвестный фон карточки"
                );
                block["tone"] = json!(tone);
            }
        } else {
            let text = n.text.unwrap_or_default();
            ensure!(!text.trim().is_empty(), "Стикер пуст");
            ensure!(text.chars().count() <= 2000, "На стикере до 2000 символов");
            let kind = n.kind.as_deref().unwrap_or("note");
            ensure!(matches!(kind, "note" | "text"), "Неизвестный тип блока");
            let heading = kind == "text";
            let tone = n
                .tone
                .as_deref()
                .unwrap_or(if heading { "ink" } else { "yellow" });
            let lines = text
                .lines()
                .map(|l| l.chars().count().div_ceil(22).max(1))
                .sum::<usize>();
            block["h"] = json!((lines * 24 + 40).clamp(if heading { 64 } else { 155 }, 3000));
            block["kind"] = json!(kind);
            block["text"] = json!(text);
            block["tone"] = json!(tone);
            if let Some(link) = n.link {
                block["link"] = json!(link);
            }
        }
        nodes.push(block)
    }
    let mut ids: HashSet<_> = coords.keys().cloned().collect();
    for id in b.links.iter().filter_map(|e| e.id.clone()) {
        ensure!(ids.insert(id), "Повтор ID связи");
    }
    let mut edges = Vec::new();
    let mut serial = 0;
    for arrow in b.links {
        let (x, y) = *coords
            .get(&arrow.from)
            .context("Не найден начальный блок")?;
        let (u, v) = *coords.get(&arrow.to).context("Не найден конечный блок")?;
        let (start, end) = if auto {
            ("", "")
        } else if (u - x).abs() > (v - y).abs() {
            if u > x {
                ("r", "l")
            } else {
                ("l", "r")
            }
        } else if v > y {
            ("b", "t")
        } else {
            ("t", "b")
        };
        let id = arrow.id.unwrap_or_else(|| loop {
            serial += 1;
            let candidate = format!("wire_{serial}");
            if ids.insert(candidate.clone()) {
                break candidate;
            }
        });
        edges.push(json!({"id":id,"from":arrow.from,"to":arrow.to,
            "text":arrow.label,"start":arrow.start.as_deref().unwrap_or(start),
            "end":arrow.end.as_deref().unwrap_or(end),"tone":arrow.tone,
            "dashed":arrow.dashed,"plain":arrow.plain,"tagIds":arrow.tag_ids}));
    }
    // Let the first layout see memberships inherited from live cards, but
    // never persist them as local overrides in the scene.
    let inherit_tags = auto && !b.pins.is_empty();
    if inherit_tags {
        for node in &mut nodes {
            if let Some(item) = node["item"].as_i64() {
                node["tag_ids"] = json!(crate::tags::live_ids(db, item)?);
            }
        }
    }
    let mut scene = json!({"nodes":nodes,"edges":edges,"pins":b.pins});
    if auto {
        layout::arrange(&mut scene, &fixed)?;
    }
    if inherit_tags {
        for node in scene["nodes"].as_array_mut().context("Нет блоков")? {
            node.as_object_mut().context("Нет блока")?.remove("tag_ids");
        }
    }
    Ok(
        json!({"op":"saveBoard","name":b.name,"scope":b.scope,"board_format":4,"generation":b.generation.unwrap_or_default(),"scene":scene}),
    )
}

// A returned job owns only the authorized snapshot. The application connection
// and its mutex are released before rendering, layout or preview simulation.
pub(super) enum Prepared {
    Ready(Value),
    Job(Box<dyn FnOnce() -> Result<Value>>),
}

impl Prepared {
    pub(super) fn finish(self) -> Result<Value> {
        match self {
            Self::Ready(value) => Ok(value),
            Self::Job(run) => run(),
        }
    }
}

pub(super) fn read(db: &Connection, a: Action, access: Access) -> Result<Prepared> {
    let name = a.name();
    let result = match a {
        Action::Overview(_) => {
            let mut value = overview(db)?;
            value["access"] = json!(access.name());
            value
        }
        Action::Search(p) => search(db, p)?,
        Action::Material(p) => read_material(db, p)?,
        Action::Board(p) => read_board(db, p)?,
        Action::List(p) => read_plan(db, p)?,
        Action::Batch(p) => batch_read(db, p)?,
        Action::ListTags(_) => crate::tags::agent_read(db, name, &a.arguments()?)?,
        Action::ListVersions(_) => boards::read(db, name, &a.arguments()?)?,
        Action::Render(_) | Action::Validate(_) | Action::Layout(_) => {
            let args = a.arguments()?;
            let id = args["id"].as_i64().context("Нет ID")?;
            reads::check_library(db, args["generation"].as_str())?;
            reads::check_version(db, "board", id, args["expected_version"].as_i64())?;
            let snapshot = reads::board_snapshot(db, id, args["tag_id"].as_i64())?;
            return Ok(Prepared::Job(Box::new(move || {
                if name == "render_board" {
                    render::run(snapshot, name, &args)
                } else {
                    layout::run(snapshot, name, &args)
                }
            })));
        }
        _ => bail!("Недоступно в режиме чтения"),
    };
    Ok(Prepared::Ready(result))
}

// These five additive operations predate generation guards. Keep old calls
// usable, but check every supplied reference inside the writer transaction.
fn add(tx: &Transaction<'_>, action: Action) -> Result<Value> {
    let name = action.name();
    let mut list_id = 0;
    let data = match action {
        Action::Folder(f) => {
            ensure!(
                f.name.chars().count() <= 90 && f.parent >= 0,
                "Проверьте название и родительскую папку"
            );
            json!({"op":"folder","name":f.name,"folder":f.parent})
        }
        Action::Capture(c) => {
            ensure!(
                c.plan >= 0 && c.folder >= 0 && (1..=100).contains(&c.items.len()),
                "Нужно от 1 до 100 карточек"
            );
            ensure!(
                c.plan > 0 || c.expected_version.is_none(),
                "Укажите список и карточки"
            );
            if c.plan > 0 {
                reads::check_version(tx, "study_list", c.plan, c.expected_version)?;
                list_id = c.plan;
            }
            // Even a duplicate URL that will not be edited must not make
            // malformed tag references in the same batch appear successful.
            let mut tags = tx.prepare_cached("SELECT 1 FROM tags WHERE id=? AND trashed=0")?;
            for ids in std::iter::once(&c.tag_ids).chain(c.items.iter().map(|m| &m.tag_ids)) {
                let mut unique = HashSet::new();
                ensure!(ids.len() <= 128, "Проверьте список тегов");
                for id in ids {
                    ensure!(
                        unique.insert(*id) && tags.exists([id])?,
                        "Проверьте список тегов"
                    );
                }
            }
            json!({"op":"add","items":c.items,"folder":c.folder,"plan":c.plan,"tag_ids":c.tag_ids})
        }
        Action::Plan(p) => {
            ensure!(p.name.chars().count() <= 80, "Название длиннее 80 символов");
            valid_ids(tx, &p.items)?;
            json!({"op":"plan","name":p.name,"ids":p.items})
        }
        Action::Append(p) => {
            ensure!(
                p.plan > 0 && !p.items.is_empty(),
                "Укажите список и карточки"
            );
            reads::check_version(tx, "study_list", p.plan, p.expected_version)?;
            valid_ids(tx, &p.items)?;
            list_id = p.plan;
            json!({"op":"addSteps","plan":p.plan,"ids":p.items})
        }
        Action::CreateBoard(board) => board_request(tx, board)?,
        _ => bail!("Неверная команда"),
    };
    let list_base = if list_id > 0 {
        ensure!(
            tx.prepare_cached("SELECT 1 FROM plans WHERE id=?")?
                .exists([list_id])?,
            "Список не найден"
        );
        let last: i64 = tx.query_row(
            "SELECT coalesce(max(position),0) FROM steps WHERE plan=?",
            [list_id],
            |r| r.get(0),
        )?;
        Some((entity_version(tx, "study_list", list_id)?, last))
    } else {
        None
    };
    let diff = if name == "create_board" {
        let scene = &data["scene"];
        let added = |collection: &str, field: &str| {
            scene[collection]
                .as_array()
                .into_iter()
                .flatten()
                .map(|row| row[field].clone())
                .collect::<Vec<_>>()
        };
        Some(json!({"nodes":{"added":added("nodes","id")},
            "edges":{"added":added("edges","id")},"pins":added("pins","tag")}))
    } else {
        None
    };
    let mut out = crate::store::apply_agent(tx, serde_json::from_value::<Request>(data)?)?;
    if let Some(diff) = diff {
        out["diff"] = diff;
    }
    if let Some((base, last)) = list_base {
        out["base_version"] = json!(base);
        out["version"] = json!(entity_version(tx, "study_list", list_id)?);
        out["plan"] = json!(list_id);
        let added = tx
            .prepare_cached("SELECT item FROM steps WHERE plan=? AND position>? ORDER BY position")?
            .query_map((list_id, last), |r| r.get::<_, i64>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        out["added_steps"] = json!(added);
    }
    if let Some(id) = out["id"].as_i64() {
        let kind = match name {
            "create_folder" => "folder",
            "create_study_list" => "study_list",
            "create_board" => "board",
            _ => bail!("Неверная команда"),
        };
        out["version"] = json!(entity_version(tx, kind, id)?);
    }
    if let Some(ids) = out["ordered"].as_array() {
        out["items"] = Value::Array(
            ids.iter()
                .map(|id| -> Result<_> {
                    let id = id.as_i64().context("Нет ID")?;
                    Ok(json!({"id":id,"version":entity_version(tx,"material",id)?}))
                })
                .collect::<Result<_>>()?,
        );
    }
    Ok(out)
}

fn apply(tx: &Transaction<'_>, action: Action, args: &Value) -> Result<Value> {
    let name = action.name();
    match action {
        Action::Capture(_)
        | Action::Folder(_)
        | Action::Plan(_)
        | Action::Append(_)
        | Action::CreateBoard(_) => add(tx, action),
        Action::PatchBoard(_)
        | Action::UpdateBoard(_)
        | Action::DeleteBoard(_)
        | Action::RestoreVersion(_) => boards::change(tx, name, args),
        Action::SetMaterialTags(_)
        | Action::CreateTag(_)
        | Action::UpdateTag(_)
        | Action::DeleteTag(_)
        | Action::MergeTags(_) => crate::tags::agent_change(tx, name, args),
        Action::UpdateMaterial(_)
        | Action::MoveMaterials(_)
        | Action::DeleteMaterials(_)
        | Action::UpdateFolder(_)
        | Action::MoveFolder(_)
        | Action::DeleteFolder(_)
        | Action::UpdateStudyList(_)
        | Action::DeleteStudyList(_)
        | Action::ReorderStudyList(_)
        | Action::SetStudyProgress(_) => entities::change(tx, name, args),
        Action::Restore(r) => {
            let mut seen = HashSet::new();
            ensure!(
                (1..=500).contains(&r.items.len())
                    && r.items
                        .iter()
                        .all(|t| t.id > 0 && t.expected_version > 0 && seen.insert(t.id)),
                "Укажите от 1 до 500 разных объектов и их версии"
            );
            match r.kind.as_str() {
                "board" => boards::change(tx, name, args),
                "tag" => crate::tags::agent_change(tx, name, args),
                "material" | "folder" | "study_list" => entities::change(tx, name, args),
                _ => bail!("Неизвестный тип объекта"),
            }
        }
        _ => bail!("Неверная команда"),
    }
}

fn authorize(db: &Connection, action: &Action, cap: Access) -> Result<Access> {
    let effective = Access::from_mode(mode(db)?).ok_or(Denied)?.min(cap);
    effective.require(action.access())?;
    Ok(effective)
}

fn check_generation(db: &Connection, action: &Action, args: &Value) -> Result<()> {
    // Legacy callers know neither tag IDs nor retry keys. Check references
    // introduced after 1.4 before an old ID can be reused by a new library.
    // Extended boards also check their normalized scene in board::change.
    let legacy = match action {
        Action::Capture(c) => c.tag_ids.is_empty() && c.items.iter().all(|i| i.tag_ids.is_empty()),
        Action::Folder(_) | Action::Plan(_) | Action::Append(_) | Action::CreateBoard(_) => true,
        _ => false,
    };
    let optional = legacy && args["request_id"].is_null() && args["expected_version"].is_null();
    let generation = args["generation"].as_str();
    ensure!(
        optional || generation.is_some(),
        "Укажите идентификатор библиотеки"
    );
    reads::check_library(db, generation)
}

// Use the same handlers and constraints in an isolated in-memory database.
// Back up under the read transaction; do not write into the library WAL even
// temporarily. The copy has persistent triggers, never live session notifiers.
fn preview_copy(db: &Connection) -> Result<Connection> {
    use rusqlite::backup::{Backup, StepResult};
    let mut copy = Connection::open_in_memory()?;
    {
        let snapshot = Backup::new(db, &mut copy)?;
        ensure!(
            matches!(snapshot.step(-1)?, StepResult::Done),
            "Библиотека занята. Повторите запрос."
        );
    }
    copy.execute_batch("PRAGMA temp_store=MEMORY;PRAGMA foreign_keys=ON")?;
    Ok(copy)
}

fn write(tx: &Transaction<'_>, action: Action, args: &Value) -> Result<Value> {
    let before = tx.total_changes();
    let mut result = apply(tx, action, args)?;
    let changed = result["changed"]
        .as_bool()
        .unwrap_or(tx.total_changes() != before);
    result["changed"] = json!(changed);
    if result.get("warnings").is_none() {
        result["warnings"] = json!([]);
    }
    Ok(result)
}

pub(super) fn prepare(
    db: &mut Connection,
    action: Action,
    args: Value,
    cap: Access,
    app: Option<&Shared>,
) -> Result<Prepared> {
    let tx = db.transaction()?;
    let effective = authorize(&tx, &action, cap)?;
    if action.access() == Access::Read {
        return read(&tx, action, effective);
    }
    check_generation(&tx, &action, &args)?;
    let generation = crate::store::generation(&tx)?;
    let dry_run = args["dry_run"] == true;
    let validate = args["validate"] == true;
    ensure!(
        !validate || dry_run,
        "Параметр validate доступен только при dry_run"
    );
    let receipt = Receipt::for_request(action.name(), &args)?;
    if let Some(request) = &receipt {
        if let Some(mut out) = request.replay(&tx)? {
            out["generation"] = json!(generation);
            out["dry_run"] = json!(dry_run);
            return Ok(Prepared::Ready(out));
        }
    }
    if dry_run {
        let mut copy = preview_copy(&tx)?;
        return Ok(Prepared::Job(Box::new(move || {
            let tx = copy.transaction()?;
            authorize(&tx, &action, cap)?;
            check_generation(&tx, &action, &args)?;
            let mut out = write(&tx, action, &args)?;
            if validate {
                let id = out["id"].as_i64().context("Нет ID")?;
                let snapshot = reads::board_snapshot(&tx, id, None)?;
                drop(tx);
                drop(copy);
                out["validation"] = layout::run(snapshot, "validate_board", &json!({"id":id}))?;
            }
            out["generation"] = json!(generation);
            out["dry_run"] = json!(true);
            Ok(out)
        })));
    }
    let mut out = write(&tx, action, &args)?;
    out["generation"] = json!(generation);
    out["dry_run"] = json!(false);
    let changed = out["changed"] == true;
    // Reusing an existing URL or tag is a successful creation request. If
    // its original is later deleted or renamed, a retry must still return
    // the same IDs. Receipt-only commits never notify library subscribers.
    if !changed && receipt.is_none() {
        return Ok(Prepared::Ready(out));
    }
    if let Some(receipt) = receipt {
        receipt.record(&tx, &out)?;
    }
    tx.commit()?;
    if changed {
        if let Some(app) = app {
            app.changed(db);
        }
    }
    Ok(Prepared::Ready(out))
}

pub(crate) fn execute_with_access(app: &Shared, action: Action, cap: Access) -> Result<Value> {
    cap.require(action.access())?;
    ensure!(
        serde_json::to_vec(&action)?.len() <= action.limit(),
        "Разделите запрос на несколько частей"
    );
    let args = action.write_args()?;
    let job = {
        let mut db = app.conn()?;
        prepare(&mut db, action, args, cap, Some(app))?
    };
    job.finish()
}

#[cfg(test)]
pub(crate) fn execute(app: &Shared, action: Action) -> Result<Value> {
    execute_with_access(app, action, Access::Add)
}
