//! Shared board directions and links. Unavailable references stay attached to
//! their original elements while in Trash. A new assignment needs a live target.
use super::{valid_key, Scene};
use anyhow::{ensure, Context, Result};
use rmcp::schemars;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Pin {
    /// An existing library tag ID. The array order is the display order.
    pub tag: i64,
    /// Optional board-specific #rrggbb color.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub color: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Link {
    /// Target board ID in this library.
    pub board: i64,
    /// Optional stable target block ID.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node: Option<String>,
}

impl Scene {
    pub(crate) fn pins_mut(&mut self) -> &mut Vec<Pin> {
        &mut self.pins
    }

    pub(crate) fn tag_lists_mut(&mut self) -> impl Iterator<Item = &mut Vec<i64>> {
        self.nodes
            .iter_mut()
            .map(|n| &mut n.tag_ids)
            .chain(self.edges.iter_mut().map(|e| &mut e.tag_ids))
    }
}

pub(super) fn extended(scene: &Scene) -> bool {
    !scene.pins.is_empty()
        || scene
            .nodes
            .iter()
            .any(|n| n.common || n.link.is_some() || !n.tag_ids.is_empty())
        || scene.edges.iter().any(|e| !e.tag_ids.is_empty())
}

#[derive(PartialEq, Eq, Hash)]
enum TagTarget<'a> {
    Block(&'a str, &'a str, i64),
    Wire(&'a str),
}

fn tag_sets(scene: &Scene) -> impl Iterator<Item = (TagTarget<'_>, &[i64])> {
    scene
        .nodes
        .iter()
        .map(|n| {
            (
                TagTarget::Block(&n.id, &n.kind, n.item),
                n.tag_ids.as_slice(),
            )
        })
        .chain(
            scene
                .edges
                .iter()
                .map(|e| (TagTarget::Wire(&e.id), e.tag_ids.as_slice())),
        )
}

const BAD_TAGS: &str = "Проверьте теги и закрепления на доске";
const BAD_LINK: &str = "Проверьте ссылку на доску или блок";

pub(super) fn validate(db: &Connection, scene: &Scene) -> Result<()> {
    if !extended(scene) {
        return Ok(());
    }
    let mut ids = HashSet::new();
    ensure!(scene.pins.len() <= 128, BAD_TAGS);
    for pin in &scene.pins {
        ensure!(
            ids.insert(pin.tag)
                && (pin.color.is_empty()
                    || (pin.color.len() == 7
                        && pin.color.starts_with('#')
                        && pin.color.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit))),
            BAD_TAGS
        );
    }
    for (_, tags) in tag_sets(scene).filter(|(_, tags)| !tags.is_empty()) {
        let mut unique = HashSet::new();
        ensure!(
            tags.len() <= 128 && tags.iter().all(|id| unique.insert(*id)),
            BAD_TAGS
        );
        ids.extend(tags);
    }
    if !ids.is_empty() {
        let count = db
            .prepare_cached(
                "SELECT count(*) FROM tags WHERE id>0 AND id IN (SELECT value FROM json_each(?))",
            )?
            .query_row([serde_json::to_string(&ids)?], |r| r.get::<_, i64>(0))?;
        ensure!(count == ids.len() as i64, BAD_TAGS);
    }
    for node in &scene.nodes {
        if let Some(link) = &node.link {
            ensure!(
                node.kind == "note"
                    && (1..9_007_199_254_740_000).contains(&link.board)
                    && link.node.as_deref().is_none_or(valid_key),
                BAD_LINK
            );
        }
    }
    Ok(())
}

pub(super) fn check_targets(db: &Connection, id: i64, copy_from: i64, scene: &Scene) -> Result<()> {
    if !extended(scene) {
        return Ok(());
    }

    // Only consult the previous scene when a proposed reference is unavailable.
    // Do not load every destination scene for every regular edit.
    let mut unresolved = Vec::new();
    let mut links = HashMap::<i64, Vec<_>>::new();
    for n in &scene.nodes {
        if let Some(l) = &n.link {
            links.entry(l.board).or_default().push((&n.id, l));
        }
    }
    let mut target = db.prepare_cached("SELECT EXISTS(SELECT 1 FROM boards WHERE id=?)")?;
    let mut anchors = db.prepare_cached(
        "SELECT n.value ->> '$.id' FROM boards b, json_each(b.scene,'$.nodes') n WHERE b.id=?
         AND (n.value ->> '$.kind'<>'card' OR EXISTS(
              SELECT 1 FROM items WHERE id=n.value ->> '$.item' AND trashed=0))
         AND (n.value ->> '$.link.board' IS NULL OR EXISTS(
              SELECT 1 FROM boards WHERE id=n.value ->> '$.link.board'))",
    )?;
    for (board, group) in links {
        let live = target.query_row([board], |r| r.get::<_, bool>(0))?;
        let nodes = if live && group.iter().any(|(_, l)| l.node.is_some()) {
            if board == id {
                let mut live_card =
                    db.prepare_cached("SELECT 1 FROM items WHERE id=? AND trashed=0")?;
                let mut nodes = HashSet::new();
                for n in &scene.nodes {
                    if n.item > 0 && !live_card.exists([n.item])? {
                        continue;
                    }
                    if let Some(link) = &n.link {
                        if !target.query_row([link.board], |r| r.get::<_, bool>(0))? {
                            continue;
                        }
                    }
                    nodes.insert(n.id.clone());
                }
                nodes
            } else {
                anchors
                    .query_map([board], |r| r.get(0))?
                    .collect::<rusqlite::Result<_>>()?
            }
        } else {
            HashSet::new()
        };
        for (source, link) in group {
            if !live
                || link
                    .node
                    .as_ref()
                    .is_some_and(|node| !nodes.contains(node) || (board == id && source == node))
            {
                unresolved.push((source, link));
            }
        }
    }
    let hidden = hidden_tags(db, scene)?;
    if unresolved.is_empty() && hidden.is_empty() {
        return Ok(());
    }
    // Saving a conflicted draft as a copy may keep unavailable assignments,
    // but only if they still exist on the original at the time of this write.
    // The source is not required for a copy with live targets only.
    let source = if id == 0 { copy_from } else { id };
    let body: Option<String> = db
        .query_row(
            "SELECT scene FROM boards WHERE id=?1
                    UNION ALL SELECT scene FROM board_trash WHERE id=?1",
            [source],
            |r| r.get(0),
        )
        .optional()?;
    let old: Scene = serde_json::from_str(body.as_deref().context(if hidden.is_empty() {
        BAD_LINK
    } else {
        BAD_TAGS
    })?)?;
    let originals: HashMap<_, _> = old
        .nodes
        .iter()
        .filter_map(|n| Some((&n.id, n.link.as_ref()?)))
        .collect();
    ensure!(
        unresolved
            .iter()
            .all(|(source, link)| originals.get(source) == Some(link)),
        BAD_LINK
    );
    let tags: HashMap<_, _> = tag_sets(&old).collect();
    for (object, assigned) in tag_sets(scene) {
        ensure!(
            assigned
                .iter()
                .filter(|t| hidden.contains(t))
                .all(|t| tags.get(&object).is_some_and(|old| old.contains(t))),
            BAD_TAGS
        );
    }
    ensure!(
        scene
            .pins
            .iter()
            .filter(|p| hidden.contains(&p.tag))
            .all(|p| old.pins.contains(p)),
        BAD_TAGS
    );
    Ok(())
}

fn hidden_tags(db: &Connection, scene: &Scene) -> Result<HashSet<i64>> {
    let ids: HashSet<_> = scene
        .pins
        .iter()
        .map(|p| p.tag)
        .chain(tag_sets(scene).flat_map(|(_, tags)| tags.iter().copied()))
        .collect();
    if ids.is_empty() {
        return Ok(HashSet::new());
    }
    let mut q = db.prepare_cached(
        "SELECT id FROM tags WHERE trashed!=0 AND id IN (SELECT value FROM json_each(?))",
    )?;
    let hidden = q
        .query_map(params![serde_json::to_string(&ids)?], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(hidden)
}

/// Old browser tabs can already send a generation, but may rebuild the scene
/// with only the fields they know. Allow edits that leave v4 metadata intact.
pub(super) fn check_legacy_write(db: &Connection, id: i64, scene: &Scene) -> Result<()> {
    let old: String = db
        .query_row("SELECT scene FROM boards WHERE id=?", [id], |r| r.get(0))
        .context(super::CONFLICT)?;
    if !["\"pins\"", "\"tagIds\"", "\"link\"", "\"common\""]
        .iter()
        .any(|key| old.contains(key))
    {
        return Ok(());
    }
    let old: Scene = serde_json::from_str(&old)?;
    let nodes: HashMap<_, _> = scene.nodes.iter().map(|n| (&n.id, n)).collect();
    let tags: HashMap<_, _> = tag_sets(scene).collect();
    ensure!(
        (old.pins.is_empty() || old.pins == scene.pins)
            && old
                .nodes
                .iter()
                .filter(|n| n.link.is_some() || n.common)
                .all(|n| nodes
                    .get(&n.id)
                    .is_some_and(|next| n.link == next.link && n.common == next.common))
            && tag_sets(&old)
                .filter(|(_, ids)| !ids.is_empty())
                .all(|(key, ids)| tags.get(&key) == Some(&ids)),
        "Обновите Polka, чтобы изменить теги и ссылки на доске"
    );
    Ok(())
}
