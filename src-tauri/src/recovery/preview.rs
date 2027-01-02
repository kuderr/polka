use super::{revision, rows, Kind};
use crate::{
    folder_sync,
    store::{archive_catalog, find_url, stored_url, Shared},
};
use anyhow::{ensure, Context, Result};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;

#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct Options {
    query: String,
    offset: usize,
    kind: Option<Kind>,
    focus: Option<Focus>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Focus {
    kind: Kind,
    id: i64,
}

// Full authored text is returned only for the chosen record. The desktop
// receives plain strings, never a path, executable markup or a media handle.
fn detail(state: &Value, focus: Focus) -> Result<Value> {
    let board = focus.kind == Kind::Board;
    ensure!(
        focus.kind != Kind::Library && crate::backup::valid_id(focus.id),
        "invalid"
    );
    let (row, _) = entries(state, board)
        .find(|(row, _)| row["id"] == focus.id)
        .context("invalid")?;
    if !board {
        return Ok(json!({
            "title":row["title"], "body":row["body"],
            "url":row["url"], "filename":row["filename"],
        }));
    }
    let titles = |board: bool| {
        let key = if board { "name" } else { "title" };
        entries(state, board)
            .filter(|(_, trashed)| !trashed)
            .filter_map(|(row, _)| Some((row["id"].as_i64()?, row[key].as_str()?)))
            .collect::<HashMap<_, _>>()
    };
    let cards = titles(false);
    let boards = titles(true);
    let mut lines = Vec::new();
    for element in rows(&row["scene"], "nodes")
        .iter()
        .chain(rows(&row["scene"], "edges"))
    {
        if let Some(label) = element["text"].as_str().filter(|s| !s.is_empty()) {
            lines.push(label);
        }
        if let Some(title) = element["item"].as_i64().and_then(|id| cards.get(&id)) {
            lines.push(*title);
        }
        if let Some(title) = element["link"]["board"]
            .as_i64()
            .and_then(|id| boards.get(&id))
        {
            lines.push(*title);
        }
    }
    Ok(json!({"title":row["name"], "body":lines.join("\n")}))
}

fn entries(state: &Value, board: bool) -> impl Iterator<Item = (&Value, bool)> {
    let key = if board { "boards" } else { "items" };
    let removed = if board {
        rows(state, "trashedBoards")
    } else {
        &[]
    };
    rows(state, key)
        .iter()
        .map(|v| (v, v["trashed"].as_i64().is_some_and(|t| t != 0)))
        .chain(removed.iter().map(|v| (v, true)))
}

fn text(row: &Value, board: bool) -> impl Iterator<Item = &str> {
    let keys = if board {
        &[][..]
    } else {
        &["body", "url", "filename", "description"][..]
    };
    keys.iter()
        .filter_map(|key| row[*key].as_str())
        .chain(
            rows(&row["scene"], "nodes")
                .iter()
                .chain(rows(&row["scene"], "edges"))
                .filter_map(|v| v["text"].as_str()),
        )
        .filter(|s| !s.is_empty())
}

fn memberships(state: &Value) -> HashMap<i64, Vec<i64>> {
    let mut tags = HashMap::<_, Vec<_>>::new();
    for pair in rows(state, "itemTags") {
        if let (Some(item), Some(tag)) = (pair[0].as_i64(), pair[1].as_i64()) {
            tags.entry(item).or_default().push(tag);
        }
    }
    tags
}

/// The list is bounded, but filtering searches complete saved notes, URLs,
/// board captions and connectors. Statistics always apply to the whole library.
pub fn preview(lib: &Shared, state: &Value, options: Value) -> Result<Value> {
    let options: Options = serde_json::from_value(options).context("invalid")?;
    ensure!(
        options.kind != Some(Kind::Library) && options.query.len() <= 4096,
        "invalid"
    );
    let query = options.query.trim().to_lowercase();
    let token = lib.sync_token();
    if let Some(focus) = options.focus {
        let result = json!({"revision":revision(&token,state)?, "detail":detail(state,focus)?});
        ensure!(lib.sync_token() == token, "stale");
        return Ok(result);
    }
    let (current, active) = lib.read_archive(|db, rev| {
        ensure!(token.1 == rev, "stale");
        Ok((
            serde_json::to_value(archive_catalog(db, 0)?)?,
            folder_sync::connected(db)?,
        ))
    })?;
    let tags = memberships(state);
    let current_tags = memberships(&current);
    let mut result = json!({
        "revision":revision(&token, state)?,
        "syncActive":active,
        "structureChanged":(["folders","plans","steps","orders","tags","itemTags","entityTrash"]
            .iter().any(|key| state.get(*key) != current.get(*key))),
    });
    let mut total = 0;
    let mut page = Vec::new();
    for board in [false, true] {
        let mut existing = HashMap::new();
        for (row, trashed) in entries(&current, board) {
            existing.insert(row["id"].as_i64().context("damaged")?, (row, trashed));
        }
        let mut added = 0;
        let mut changed = 0;
        let mut count = 0;
        for (row, trashed) in entries(state, board) {
            let id = row["id"].as_i64().context("damaged")?;
            count += 1;
            let status = match existing.remove(&id) {
                None => {
                    added += 1;
                    "missing"
                }
                Some((v, t))
                    if (v, t) == (row, trashed)
                        && (board || tags.get(&id) == current_tags.get(&id)) =>
                {
                    "same"
                }
                _ => {
                    changed += 1;
                    "changed"
                }
            };
            let kind = if board { Kind::Board } else { Kind::Card };
            if options.kind.is_some_and(|filter| filter != kind) {
                continue;
            }
            let title = row[if board { "name" } else { "title" }]
                .as_str()
                .context("damaged")?;
            if !query.is_empty()
                && !title.to_lowercase().contains(&query)
                && !text(row, board).any(|s| s.to_lowercase().contains(&query))
            {
                continue;
            }
            total += 1;
            if total <= options.offset || page.len() == 50 {
                continue;
            }
            let detail = text(row, board)
                .next()
                .unwrap_or("")
                .chars()
                .take(400)
                .collect::<String>();
            let as_note = if let Some(url) = row["url"].as_str().filter(|s| !s.is_empty()) {
                find_url(&*lib.conn()?, &stored_url(url)?.1)?.is_some()
            } else {
                false
            };
            page.push(json!({
                "kind":if board {"board"} else {"card"}, "id":id,"title":title,
                "trashed":trashed, "detail":detail, "status":status, "asNote":as_note,
                "nodes":rows(&row["scene"],"nodes").len(), "edges":rows(&row["scene"],"edges").len()
            }));
        }
        let keys = if board {
            ["boards", "boardAdded", "boardChanged", "boardRemoved"]
        } else {
            ["items", "added", "changed", "removed"]
        };
        for (k, v) in keys.iter().zip([count, added, changed, existing.len()]) {
            result[*k] = json!(v);
        }
    }
    ensure!(lib.sync_token() == token, "stale");
    result["total"] = json!(total);
    result["rows"] = Value::Array(page);
    Ok(result)
}
