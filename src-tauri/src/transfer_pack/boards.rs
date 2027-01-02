//! Project only the chosen blocks. Pins and directions belong to the sender's
//! tag dictionary. Unselected links are shown to the sender, never serialized.
use super::{label, Board, Failure, MAX_BOARDS, MAX_JSON};
use crate::{backup, board};
use anyhow::{ensure, Context, Result};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{de::IgnoredAny, Deserialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Choice {
    id: i64,
    version: i64,
    #[serde(default, deserialize_with = "present")]
    nodes: Option<Vec<String>>,
    #[serde(default, deserialize_with = "present")]
    edges: Option<Vec<String>>,
}

// Omission denotes the whole board. Never widen a malformed filter to
// include hidden notes or edges when a client supplies an explicit null.
fn present<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Option<Vec<String>>, D::Error> {
    Vec::deserialize(input).map(Some)
}

fn chosen<'a>(
    ids: &'a Option<Vec<String>>,
    elements: &[Value],
) -> Result<Option<HashSet<&'a str>>> {
    let Some(ids) = ids else { return Ok(None) };
    let available: HashSet<_> = elements.iter().filter_map(|v| v["id"].as_str()).collect();
    let mut keys = HashSet::new();
    for id in ids {
        ensure!(
            available.contains(id.as_str()) && keys.insert(id.as_str()),
            Failure::Selection
        );
    }
    Ok(Some(keys))
}

fn key(node: &Value) -> &str {
    node["id"].as_str().unwrap_or_default()
}

fn project(db: &Connection, choice: &Choice, progress: bool) -> Result<Board> {
    let loaded = board::load(db, choice.id).context(Failure::Selection)?;
    ensure!(
        choice.version > 0 && loaded["version"] == choice.version,
        Failure::Changed
    );
    let name = loaded["name"]
        .as_str()
        .context(Failure::Invalid)?
        .to_owned();
    let mut scene = board::Scene::deserialize(&loaded["scene"])?;
    scene.pins_mut().clear();
    for tags in scene.tag_lists_mut() {
        tags.clear();
    }
    let mut scene = board::scene_value(&scene)?;
    let live = db
        .prepare_cached(
            "SELECT i.id FROM board_cards b JOIN items i ON i.id=b.item
         WHERE b.board=? AND i.trashed=0",
        )?
        .query_map([choice.id], |r| r.get(0))?
        .collect::<rusqlite::Result<HashSet<i64>>>()?;

    let nodes = scene["nodes"].as_array_mut().context(Failure::Invalid)?;
    let selected = chosen(&choice.nodes, nodes)?;
    nodes.retain_mut(|node| {
        if selected
            .as_ref()
            .is_some_and(|ids| !ids.contains(key(node)))
            || (node["kind"] == "card"
                && !node["item"].as_i64().is_some_and(|id| live.contains(&id)))
        {
            return false;
        }
        if let Some(fields) = node.as_object_mut() {
            fields.remove("common");
            if !progress {
                fields.remove("done");
            }
        }
        true
    });
    let keep: HashSet<String> = nodes.iter().map(|n| key(n).to_owned()).collect();
    let edges = scene["edges"].as_array_mut().context(Failure::Invalid)?;
    let selected = chosen(&choice.edges, edges)?;
    edges.retain(|edge| {
        selected.as_ref().is_none_or(|ids| ids.contains(key(edge)))
            && ["from", "to"]
                .iter()
                .all(|side| edge[side].as_str().is_some_and(|id| keep.contains(id)))
    });
    // serde_json can use a map preserving insertion order in a desktop
    // dependency graph. Always emit the same nested keys as the server.
    scene.sort_all_objects();
    Ok(Board {
        id: choice.id,
        name,
        scene,
    })
}

type Anchors = HashMap<i64, HashSet<String>>;
fn anchors(boards: &[Board]) -> Anchors {
    boards
        .iter()
        .map(|b| {
            let ids = b.scene["nodes"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|n| key(n).to_owned())
                .collect();
            (b.id, ids)
        })
        .collect()
}

fn resolved(anchors: &Anchors, source: i64, node: &Value, link: &board::Link) -> bool {
    anchors.get(&link.board).is_some_and(|nodes| {
        link.node
            .as_ref()
            .is_none_or(|id| nodes.contains(id) && (source != link.board || key(node) != id))
    })
}

pub(super) fn collect(
    db: &Connection,
    choices: &[Choice],
    progress: bool,
) -> Result<(Vec<Board>, Vec<Value>)> {
    ensure!(choices.len() <= MAX_BOARDS, Failure::Size);
    let mut ids = HashSet::new();
    let mut names = HashSet::new();
    let mut boards = Vec::new();
    let mut used = 0;
    for choice in choices {
        ensure!(
            backup::valid_id(choice.id) && ids.insert(choice.id),
            Failure::Selection
        );
        let mut board = project(db, choice, progress)?;
        used += serde_json::to_vec_pretty(&board)?.len() as u64;
        ensure!(used <= MAX_JSON, Failure::Size);
        // Distinct source scopes can have identical names. The receiver gets
        // a single folder, so show the final names already in the preview.
        let base: String = board.name.chars().take(86).collect();
        let mut count = 2;
        while !names.insert(board.name.clone()) {
            board.name = format!("{base} · {count}");
            count += 1;
        }
        boards.push(board);
    }

    let anchors = anchors(&boards);
    let mut omitted = Vec::new();
    let mut target = db.prepare_cached("SELECT name,version FROM boards WHERE id=?")?;
    for board in &mut boards {
        for node in board.scene["nodes"]
            .as_array_mut()
            .context(Failure::Invalid)?
        {
            let Some(link) = node.get("link") else {
                continue;
            };
            let link = board::Link::deserialize(link)?;
            if resolved(&anchors, board.id, node, &link) {
                continue;
            }
            let (name, mut version): (String, i64) = target
                .query_row([link.board], |r| Ok((r.get(0)?, r.get(1)?)))
                .optional()?
                .unwrap_or_default();
            if anchors.contains_key(&link.board) {
                version = 0;
            }
            omitted.push(json!({"board":board.id,"node":key(node),"target":link.board,"name":name,"version":version}));
            node.as_object_mut()
                .context(Failure::Invalid)?
                .remove("link");
        }
    }
    Ok((boards, omitted))
}

pub(super) fn check_links(boards: &[Board], progress: bool) -> Result<()> {
    let anchors = anchors(boards);
    let mut names = HashSet::new();
    for board in boards {
        ensure!(
            backup::valid_id(board.id) && label(&board.name, 96) && names.insert(&board.name),
            Failure::Invalid
        );
        for node in board.scene["nodes"].as_array().context(Failure::Invalid)? {
            ensure!(
                node.get("common").is_none() && (progress || node.get("done").is_none()),
                Failure::Invalid
            );
            if let Some(link) = node.get("link") {
                ensure!(
                    resolved(&anchors, board.id, node, &board::Link::deserialize(link)?),
                    Failure::Invalid
                );
            }
        }
    }
    Ok(())
}

// The existing graph validator consults the items table. Only package IDs
// exist here, so a dangling ID cannot accidentally bind to the local shelf.
pub(super) fn validation_db(ids: &[i64]) -> Result<Connection> {
    let db = Connection::open_in_memory()?;
    db.execute_batch("CREATE TABLE items(id INTEGER PRIMARY KEY)")?;
    db.execute(
        "INSERT INTO items SELECT value FROM json_each(?)",
        [serde_json::to_string(ids)?],
    )?;
    Ok(db)
}

pub(super) fn decode(db: &Connection, raw: &[u8]) -> Result<Board> {
    // Count before allocating the typed blocks. A short JSON array of empty
    // objects could otherwise expand into millions of default-valued blocks.
    #[derive(Deserialize)]
    struct Counts {
        scene: Elements,
    }
    #[derive(Deserialize)]
    struct Elements {
        nodes: Vec<IgnoredAny>,
        edges: Vec<IgnoredAny>,
    }
    let counts = serde_json::from_slice::<Counts>(raw)?.scene;
    ensure!(
        counts.nodes.len() <= 3000 && counts.edges.len() <= 5000,
        Failure::Size
    );
    let mut board: Board<board::Scene> = serde_json::from_slice(raw)?;
    ensure!(
        board.scene.pins_mut().is_empty()
            && board.scene.tag_lists_mut().all(|tags| tags.is_empty()),
        Failure::Invalid
    );
    board::pack(db, &board.scene)?;
    Ok(Board {
        id: board.id,
        name: board.name,
        scene: board::scene_value(&board.scene)?,
    })
}

struct Destination {
    id: i64,
    nodes: HashMap<String, String>,
}

fn new_key() -> String {
    format!("p{}", Uuid::new_v4().simple())
}

pub(super) fn insert(
    tx: &Transaction<'_>,
    boards: &mut [Board],
    folder: i64,
    cards: &BTreeMap<i64, i64>,
) -> Result<Vec<i64>> {
    // Reserve all target IDs inside this transaction before remapping links.
    // Forward links and cycles are valid. A placeholder is never a user edit.
    let mut index = HashMap::new();
    let mut inserted = Vec::new();
    for board in boards.iter() {
        tx.execute(
            "INSERT INTO boards(scope,name,version,scene) VALUES(?,?,?,?)",
            params![
                folder,
                board.name,
                board::bump(0)?,
                r#"{"nodes":[],"edges":[]}"#
            ],
        )?;
        let id = tx.last_insert_rowid();
        let nodes = board.scene["nodes"]
            .as_array()
            .context(Failure::Invalid)?
            .iter()
            .map(|n| (key(n).to_owned(), new_key()))
            .collect();
        index.insert(board.id, Destination { id, nodes });
        inserted.push(id);
    }
    for board in boards {
        let dest = index.get(&board.id).context(Failure::Invalid)?;
        let mut completed = Vec::new();
        let mut placed = HashSet::new();
        for node in board.scene["nodes"]
            .as_array_mut()
            .context(Failure::Invalid)?
        {
            node["id"] = json!(dest.nodes.get(key(node)).context(Failure::Invalid)?);
            if node["kind"] == "card" {
                let item = cards
                    .get(&node["item"].as_i64().context(Failure::Invalid)?)
                    .context(Failure::Invalid)?;
                // Two variants of a timestamp can match one existing card.
                // Keep both blocks until the user resolves that collision.
                ensure!(placed.insert(*item), Failure::Match);
                node["item"] = json!(item);
                if node["done"] == true {
                    completed.push(*item);
                }
            }
            if let Some(link) = node.get_mut("link") {
                let target = index
                    .get(&link["board"].as_i64().context(Failure::Invalid)?)
                    .context(Failure::Invalid)?;
                link["board"] = json!(target.id);
                if let Some(anchor) = link["node"].as_str() {
                    link["node"] = json!(target.nodes.get(anchor).context(Failure::Invalid)?);
                }
            }
        }
        for edge in board.scene["edges"]
            .as_array_mut()
            .context(Failure::Invalid)?
        {
            edge["id"] = json!(new_key());
            for end in ["from", "to"] {
                let source = edge[end].as_str().context(Failure::Invalid)?;
                edge[end] = json!(dest.nodes.get(source).context(Failure::Invalid)?);
            }
        }
        let scene = board::Scene::deserialize(&board.scene)?;
        let body = board::pack(tx, &scene)?;
        tx.execute(
            "UPDATE boards SET scene=? WHERE id=?",
            params![body, dest.id],
        )?;
        if !completed.is_empty() {
            tx.execute(
                "INSERT INTO board_done(board,item) SELECT ?,value FROM json_each(?)",
                params![dest.id, serde_json::to_string(&completed)?],
            )?;
        }
    }
    Ok(inserted)
}
