use super::{change, load, Scene, CONFLICT};
use crate::store::Request;
use anyhow::{ensure, Context, Result};
use rusqlite::Transaction;
use serde_json::Value;
use std::collections::HashSet;

// The shelf measures only the new cards. Never accept a replacement scene
// from a search result or keep an old scene in a notification for undo.
pub(crate) fn place_cards(tx: &Transaction<'_>, request: Request) -> Result<Value> {
    let undo = request.mode == "undo";
    ensure!(
        !request.agent && !request.generation.is_empty() && (request.mode == "add" || undo),
        CONFLICT
    );
    let batch = request.scene.context("Нет данных доски")?;
    ensure!(
        (1..=3000).contains(&batch.nodes.len())
            && batch.edges.is_empty()
            && batch.pins.is_empty()
            && batch.nodes.iter().all(|node| node.kind == "card"
                && node.done.is_none()
                && node.tone.is_empty()
                && node.weight == 0.
                && node.tag_ids.is_empty()
                && !node.common
                && node.link.is_none()),
        "Некорректный элемент доски"
    );
    let (name, mut scene) = if request.id == 0 {
        ensure!(!undo && request.version == 0, CONFLICT);
        (request.name, Scene::default())
    } else {
        let mut board = load(tx, request.id)?;
        ensure!(
            board["scope"] == request.scope && board["version"] == request.version,
            CONFLICT
        );
        (
            board["name"].as_str().context(CONFLICT)?.to_owned(),
            serde_json::from_value(board["scene"].take())?,
        )
    };
    // Trash changes independently of board versions. Validate the entire
    // selection, including references already on the board, in this transaction.
    // An undo only touches the original additions.
    let ids = if undo {
        batch.nodes.iter().map(|n| n.item).collect()
    } else {
        let ids = request.ids;
        ensure!(
            (1..=3000).contains(&ids.len())
                && ids.iter().collect::<HashSet<_>>().len() == ids.len(),
            "Материал недоступен"
        );
        let existing: HashSet<_> = scene
            .nodes
            .iter()
            .filter(|n| n.kind == "card")
            .map(|n| n.item)
            .collect();
        ensure!(
            ids.iter()
                .copied()
                .filter(|id| !existing.contains(id))
                .eq(batch.nodes.iter().map(|n| n.item)),
            CONFLICT
        );
        ids
    };
    let mut live = tx.prepare_cached("SELECT 1 FROM items WHERE id=? AND trashed=0")?;
    for id in ids {
        ensure!(live.exists([id])?, "Материал недоступен");
    }
    if undo {
        ensure!(scene.nodes.ends_with(&batch.nodes), CONFLICT);
        scene.nodes.truncate(scene.nodes.len() - batch.nodes.len());
    } else {
        scene.nodes.extend(batch.nodes);
    }
    change(
        tx,
        &Request {
            op: "saveBoard".into(),
            id: request.id,
            scope: request.scope,
            version: request.version,
            generation: request.generation,
            board_format: 4,
            name,
            scene: Some(scene),
            ..Default::default()
        },
    )
}
