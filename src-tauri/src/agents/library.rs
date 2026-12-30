use super::{Action, Board, Read, Search};
use crate::{
    board,
    store::{clean, list, Request, Shared},
};
use anyhow::{bail, ensure, Context, Result};
use rusqlite::{Connection, Row};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

pub fn mode(c: &Connection) -> Result<i64> {
    Ok(
        c.query_row("SELECT value FROM prefs WHERE name='agents'", [], |r| {
            r.get(0)
        })?,
    )
}
fn page(limit: usize, default: usize, max: usize) -> usize {
    if limit == 0 {
        default
    } else {
        limit.min(max)
    }
}
fn overview(db: &Connection) -> Result<Value> {
    let total: i64 = db.query_row("SELECT count(*) FROM items WHERE trashed=0", [], |r| {
        r.get(0)
    })?;
    let folders = list(
        db,
        "SELECT id,coalesce(parent,0),name FROM folders ORDER BY id",
        "id parent name",
    )?;
    let lists=list(db,"SELECT p.id,p.name,count(i.id),coalesce(sum(CASE WHEN i.id IS NOT NULL AND s.done=1 THEN 1 ELSE 0 END),0)
       FROM plans p LEFT JOIN steps s ON s.plan=p.id LEFT JOIN items i ON i.id=s.item AND i.trashed=0 GROUP BY p.id ORDER BY p.id","id name count completed")?;
    let boards = list(
        db,
        "SELECT id,scope,name FROM boards ORDER BY id",
        "id scope name",
    )?;
    Ok(
        json!({"materials":total,"folders":folders,"study_lists":lists,"boards":boards,
        "access":if mode(db)?==2{"read_add"}else{"read_only"}}),
    )
}
fn normalized(s: &str) -> String {
    s.to_lowercase().replace('ё', "е")
}
fn compact(r: &Row<'_>) -> rusqlite::Result<Value> {
    Ok(
        json!({"id":r.get::<_,i64>(0)?,"folder":r.get::<_,i64>(1)?,"kind":r.get::<_,String>(2)?,
        "title":r.get::<_,String>(3)?,"url":clean(&r.get::<_,String>(4)?,1500),
        "has_cover":r.get::<_,bool>(5)?,"created_ms":r.get::<_,i64>(6)?,"updated_ms":r.get::<_,i64>(7)?}),
    )
}
fn search(db: &Connection, p: Search) -> Result<Value> {
    let limit = page(p.limit, 15, 50);
    ensure!(p.query.len() <= 1024, "Слишком длинный запрос");
    let filter = normalized(p.query.trim());
    let words: Vec<_> = filter.split_whitespace().collect();
    ensure!(words.len() <= 32, "Не более 32 слов в запросе");
    let kind = p.kind.unwrap_or_default();
    ensure!(
        matches!(kind.as_str(), "" | "link" | "note" | "image" | "file"),
        "Неизвестный тип"
    );
    if let Some(id) = p.folder {
        crate::store::folder_exists(db, id)?;
    }
    let mut statement=db.prepare_cached(
      "WITH RECURSIVE tree(id) AS (SELECT ?1 UNION SELECT f.id FROM folders f JOIN tree t ON f.parent=t.id)
       SELECT id,coalesce(folder,0),kind,title,url,cover!='',created,updated,body,description,filename
       FROM items WHERE trashed=0 AND (?1 IS NULL OR coalesce(folder,0) IN (SELECT id FROM tree))
       AND (?2='' OR kind=?2) ORDER BY created DESC,id DESC")?;
    let mut rows = statement.query(rusqlite::params![p.folder, kind])?;
    let mut matched = Vec::new();
    let mut more = false;
    let mut skip = p.offset;
    while let Some(row) = rows.next()? {
        if !words.is_empty() {
            let mut fields = String::new();
            for ix in [3, 4, 8, 9, 10] {
                fields.push(' ');
                fields.push_str(row.get_ref(ix)?.as_str()?);
            }
            let folded = normalized(&fields);
            if !words.iter().all(|word| folded.contains(word)) {
                continue;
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
    Ok(json!({"items":matched,"next_offset":if more{Some(p.offset+limit)}else{None}}))
}
fn read_material(db: &Connection, p: Read) -> Result<Value> {
    let row=db.query_row("SELECT id,coalesce(folder,0),kind,title,url,cover!='',created,updated,body,description,filename,size
      FROM items WHERE id=? AND trashed=0",[p.id],|r|{
        let mut card=compact(r)?;
        let body=r.get::<_,String>(8)?;
        let count=body.chars().count();
        let limit=page(p.limit,6000,16000);
        let text:String=body.chars().skip(p.offset).take(limit).collect();
        card["url"]=json!(r.get::<_,String>(4)?);
        card["body"]=json!(text);
        card["characters"]=json!(count);
        if p.offset.saturating_add(limit)<count{card["next_offset"]=json!(p.offset+limit)}
        card["description"]=json!(clean(&r.get::<_,String>(9)?,1800));
        card["filename"]=json!(r.get::<_,String>(10)?);
        card["bytes"]=json!(r.get::<_,i64>(11)?);
        Ok(card)
    }).context("Карточка не найдена")?;
    Ok(row)
}
fn read_plan(db: &Connection, p: Read) -> Result<Value> {
    let name: String = db
        .query_row("SELECT name FROM plans WHERE id=?", [p.id], |r| r.get(0))
        .context("Список не найден")?;
    let limit = page(p.limit, 40, 100);
    let mut q=db.prepare_cached("SELECT i.id,coalesce(i.folder,0),i.kind,i.title,i.url,i.cover!='',i.created,i.updated,s.done,s.position
      FROM steps s JOIN items i ON i.id=s.item WHERE s.plan=? AND i.trashed=0 ORDER BY s.position LIMIT ? OFFSET ?")?;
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
    Ok(
        json!({"id":p.id,"name":name,"steps":items,"next_offset":if more{Some(p.offset+limit)}else{None}}),
    )
}
fn read_board(db: &Connection, p: Read) -> Result<Value> {
    let file = board::load(db, p.id)?;
    let limit = page(p.limit, 40, 100);
    let nodes = file["scene"]["nodes"].as_array().context("Нет блоков")?;
    let edges = file["scene"]["edges"].as_array().context("Нет связей")?;
    let mut blocks = Vec::new();
    let mut stmt = db.prepare_cached("SELECT title FROM items WHERE id=? AND trashed=0")?;
    for n in nodes.iter().skip(p.offset).take(limit) {
        let mut b = json!({"id":n["id"],"kind":n["kind"],"x":n["x"],"y":n["y"],"width":n["w"],"height":n["h"],"tone":n["tone"]});
        match n["kind"].as_str() {
            Some("card") => {
                let id = n["item"].as_i64().unwrap_or_default();
                if let Ok(title) = stmt.query_row([id], |r| r.get::<_, String>(0)) {
                    b["item"] = json!(id);
                    b["title"] = json!(title)
                } else {
                    b["unavailable"] = json!(true)
                }
            }
            Some("ink") => b["points"] = json!(n["points"].as_array().map(Vec::len)),
            _ => b["text"] = json!(clean(n["text"].as_str().unwrap_or(""), 1000)),
        }
        blocks.push(b);
    }
    let links:Vec<_>=edges.iter().skip(p.offset).take(limit).map(|w|json!({
        "from":w["from"],"to":w["to"],"label":clean(w["text"].as_str().unwrap_or(""),200),"arrow":w["plain"]!=true
    })).collect();
    let more = p.offset.saturating_add(limit) < nodes.len().max(edges.len());
    Ok(
        json!({"id":file["id"],"scope":file["scope"],"name":file["name"],"blocks":blocks,"links":links,
      "block_count":nodes.len(),"link_count":edges.len(),"next_offset":if more{Some(p.offset+limit)}else{None}}),
    )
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
    let columns = ((b.blocks.len() as f64).sqrt().ceil() as i32).clamp(1, 6);
    let mut nodes = vec![];
    let mut coords = HashMap::new();
    let mut top = 0;
    let mut height = 0;
    for (i, n) in b.blocks.into_iter().enumerate() {
        ensure!(
            n.item.is_some() != n.text.is_some(),
            "У блока должна быть карточка или текст"
        );
        ensure!(
            n.x.is_some() == n.y.is_some(),
            "Задайте обе координаты или оставьте обе пустыми"
        );
        let text = n.text.unwrap_or_default();
        ensure!(text.chars().count() <= 2000, "На стикере до 2000 символов");
        let tone = n.tone.as_deref().unwrap_or("yellow");
        ensure!(
            matches!(
                tone,
                "yellow" | "mint" | "blue" | "lilac" | "rose" | "paper"
            ),
            "Неизвестный цвет стикера"
        );
        if i > 0 && (i as i32) % columns == 0 {
            top += height + 96;
            height = 0
        }
        let (x, y) = (n.x.unwrap_or(i as i32 % columns * 364), n.y.unwrap_or(top));
        ensure!(
            x.unsigned_abs() <= 1_000_000 && y.unsigned_abs() <= 1_000_000,
            "Неверные координаты"
        );
        let mut block = json!({"id":n.id,"x":x,"y":y,"w":236,"h":202,"kind":"card"});
        if let Some(item) = n.item {
            block["item"] = json!(item);
            height = height.max(202)
        } else {
            ensure!(!text.trim().is_empty(), "Стикер пуст");
            let lines = text
                .lines()
                .map(|l| l.chars().count().div_ceil(22).max(1))
                .sum::<usize>();
            let h = (lines * 24 + 40).clamp(155, 3000) as i32;
            height = height.max(h);
            block["h"] = json!(h);
            block["kind"] = json!("note");
            block["text"] = json!(text);
            block["tone"] = json!(tone)
        }
        coords.insert(n.id, (x, y));
        nodes.push(block)
    }
    let mut edges = Vec::new();
    for arrow in b.links {
        let (x, y) = *coords
            .get(&arrow.from)
            .context("Не найден начальный блок")?;
        let (u, v) = *coords.get(&arrow.to).context("Не найден конечный блок")?;
        let (start, end) = if (u - x).abs() > (v - y).abs() {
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
        edges.push(
            json!({"id":uuid::Uuid::new_v4().simple().to_string(),"from":arrow.from,"to":arrow.to,
            "text":arrow.label,"start":start,"end":end}),
        )
    }
    Ok(
        json!({"op":"saveBoard","name":b.name,"scope":b.scope,"scene":{"nodes":nodes,"edges":edges}}),
    )
}
pub(super) fn read(db: &Connection, a: Action) -> Result<Value> {
    ensure!(mode(db)? > 0, "Доступ MCP выключен в настройках Polka");
    match a {
        Action::Overview => overview(db),
        Action::Search(p) => search(db, p),
        Action::Material(p) => read_material(db, p),
        Action::Board(p) => read_board(db, p),
        Action::List(p) => read_plan(db, p),
        _ => bail!("Недоступно в режиме чтения"),
    }
}
pub fn execute(app: &Shared, a: Action) -> Result<Value> {
    let db = app.conn()?;
    if !a.writes() {
        return read(&db, a);
    }
    ensure!(
        mode(&db)? == 2,
        "Добавление через MCP выключено в настройках Polka"
    );
    let data = match a {
        Action::Folder(f) => {
            ensure!(f.name.chars().count() <= 90, "Название длиннее 90 символов");
            json!({"op":"folder","name":f.name,"folder":f.parent})
        }
        Action::Capture(c) => {
            ensure!(
                c.plan >= 0 && c.folder >= 0 && (1..=100).contains(&c.items.len()),
                "Нужно от 1 до 100 карточек"
            );
            json!({"op":"add","items":c.items,"folder":c.folder,"plan":c.plan})
        }
        Action::Plan(p) => {
            ensure!(p.name.chars().count() <= 80, "Название длиннее 80 символов");
            valid_ids(&db, &p.items)?;
            json!({"op":"plan","name":p.name,"ids":p.items})
        }
        Action::Append(p) => {
            ensure!(
                p.plan > 0 && !p.items.is_empty(),
                "Укажите список и карточки"
            );
            valid_ids(&db, &p.items)?;
            json!({"op":"addSteps","plan":p.plan,"ids":p.items})
        }
        Action::CreateBoard(b) => board_request(&db, b)?,
        _ => bail!("Неверная команда"),
    };
    drop(db);
    let mut request: Request = serde_json::from_value(data)?;
    request.agent = true;
    app.execute(request)
}
