//! A portable selection, with no restore, synchronization or capture privileges.
//! Native directories and ZIPs enter through the same bounded reader.
mod boards;
pub mod folder;
mod http;
mod import;
mod reader;
#[cfg(test)]
mod tests;
mod writer;

pub(crate) use http::routes;
pub use import::undo;
pub use reader::{read_entries, Checked};
pub use writer::{export, Prepared, Selection};

use crate::{
    backup,
    store::{self, Shared, MB},
};
use anyhow::{ensure, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

const MAX_CARDS: usize = 10_000;
const MAX_BOARDS: usize = 128;
const MAX_JSON: u64 = 32 * MB as u64;
pub const MAX_ENTRIES: usize = 1 + MAX_BOARDS + 3 * MAX_CARDS;
pub const MAX_ENTRY_BYTES: u64 = 128 * MB as u64;
pub const MAX_BYTES: u64 = 1024 * MB as u64;

#[derive(Clone, Copy, Debug)]
enum Failure {
    Invalid,
    Version,
    Size,
    Changed,
    Private,
    Undo,
    Storage,
    Selection,
    Match,
    Busy,
}

impl Failure {
    fn message(self) -> (&'static str, &'static str) {
        match self {
            Self::Invalid => ("invalid", "Не удалось проверить содержимое файла Polka"),
            Self::Version => ("version", "Эта версия файла Polka не поддерживается"),
            Self::Size => (
                "size",
                "Слишком большая подборка. Разделите её на несколько частей",
            ),
            Self::Changed => (
                "changed",
                "Материалы изменились. Проверьте подборку ещё раз",
            ),
            Self::Private => (
                "private",
                "В подборке есть ключ доступа или закрытая ссылка",
            ),
            Self::Undo => ("undo", "Библиотека изменилась. Отменить импорт уже нельзя"),
            Self::Storage => ("storage", "Проверьте свободное место и доступность файлов"),
            Self::Selection => ("selection", "Проверьте выбранные карточки и доски"),
            Self::Match => ("match", "Проверьте выбор совпавших карточек"),
            Self::Busy => ("busy", "Дождитесь окончания другого обмена и повторите"),
        }
    }

    fn from_error(err: &anyhow::Error) -> Self {
        if let Some(reason) = err.downcast_ref::<Self>() {
            *reason
        } else if err.is::<store::Conflict>() {
            Self::Changed
        } else if err.is::<std::io::Error>() || err.is::<rusqlite::Error>() {
            Self::Storage
        } else {
            Self::Invalid
        }
    }
}

impl std::fmt::Display for Failure {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        out.write_str(self.message().1)
    }
}
impl std::error::Error for Failure {}

/// A stable UI code. Do not send parser details, content or paths to a client.
pub fn error_code(err: &anyhow::Error) -> &'static str {
    Failure::from_error(err).message().0
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Manifest {
    format: String,
    version: u32,
    name: String,
    include_notes: bool,
    include_progress: bool,
    cards: Vec<i64>,
    boards: Vec<i64>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Card {
    id: i64,
    kind: String,
    title: String,
    url: String,
    body: String,
    filename: String,
    attachment: String,
    cover: String,
    size: u64,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Board<S = Value> {
    id: i64,
    name: String,
    scene: S,
}

struct Catalog {
    manifest: Manifest,
    cards: Vec<Card>,
    boards: Vec<Board>,
}

// Paths are canonical ASCII tokens. No normalization, path joining or fallback
// decoding on arbitrary archive names, even on a case-insensitive volume.
fn file_id(path: &str, prefix: &str) -> Option<i64> {
    let stem = path.strip_prefix(prefix)?.strip_suffix(".json")?;
    let id = stem.parse::<i64>().ok()?;
    (backup::valid_id(id) && id.to_string() == stem).then_some(id)
}

fn blob_name(name: &str) -> bool {
    store::valid_hash(name) && !name.bytes().any(|b| b.is_ascii_uppercase())
}

pub fn valid_path(path: &str) -> bool {
    path == "manifest.json"
        || file_id(path, "cards/").is_some()
        || file_id(path, "boards/").is_some()
        || path.strip_prefix("files/").is_some_and(blob_name)
}

fn label(name: &str, max_chars: usize) -> bool {
    !name.is_empty() && store::clean(name, max_chars) == name
}

fn valid_filename(name: &str) -> bool {
    label(name, 220)
        && !matches!(name, "." | "..")
        && !name.contains(['/', '\\', ':'])
        && !name.chars().any(|c| {
            c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
}

type Sizes = BTreeMap<String, u64>;
type Checksums = BTreeMap<String, String>;

fn digest(files: &Checksums) -> Result<String> {
    Ok(store::hash(&serde_json::to_vec(files)?))
}

impl Catalog {
    fn media(&self) -> BTreeSet<String> {
        self.cards
            .iter()
            .flat_map(|card| [&card.attachment, &card.cover])
            .filter(|key| !key.is_empty())
            .cloned()
            .collect()
    }

    fn validate(&self, files: &Sizes) -> Result<()> {
        let manifest = &self.manifest;
        ensure!(
            manifest.format == "polka" && manifest.version == 1,
            Failure::Version
        );
        ensure!(
            label(&manifest.name, 90)
                && !(self.cards.is_empty() && self.boards.is_empty())
                && manifest
                    .cards
                    .iter()
                    .copied()
                    .eq(self.cards.iter().map(|c| c.id))
                && manifest
                    .boards
                    .iter()
                    .copied()
                    .eq(self.boards.iter().map(|b| b.id))
                && self.media().iter().eq(files.keys()),
            Failure::Invalid
        );
        ensure!(
            self.cards.len() <= MAX_CARDS && self.boards.len() <= MAX_BOARDS,
            Failure::Size
        );
        let mut urls = BTreeSet::new();
        for card in &self.cards {
            ensure!(
                backup::valid_id(card.id)
                    && label(&card.title, 500)
                    && matches!(card.kind.as_str(), "note" | "image" | "file" | "link")
                    && (card.kind == "note" || card.body.is_empty() || manifest.include_notes)
                    && card.body.len() <= MB
                    && !card.body.contains('\0')
                    && (card.cover.is_empty() || blob_name(&card.cover)),
                Failure::Invalid
            );
            if card.kind == "link" {
                let (url, canonical) = store::stored_url(&card.url)?;
                ensure!(url == card.url && urls.insert(canonical), Failure::Invalid);
            } else {
                ensure!(card.url.is_empty(), Failure::Invalid);
            }
            if matches!(card.kind.as_str(), "file" | "image") {
                ensure!(
                    valid_filename(&card.filename)
                        && blob_name(&card.attachment)
                        && files.get(&card.attachment) == Some(&card.size),
                    Failure::Invalid
                );
            } else {
                ensure!(
                    card.filename.is_empty() && card.attachment.is_empty() && card.size == 0,
                    Failure::Invalid
                );
            }
        }
        boards::check_links(&self.boards, manifest.include_progress)
    }

    fn preview(&self, files: &Sizes, bytes: u64, unpacked: u64, digest: &str) -> Value {
        let files = files
            .iter()
            .map(|(hash, size)| json!({"hash":hash, "size":size}))
            .collect::<Vec<_>>();
        json!({
            "name": self.manifest.name,
            "bytes": bytes,
            "unpackedBytes": unpacked,
            "digest": digest,
            "includeNotes": self.manifest.include_notes,
            "includeProgress": self.manifest.include_progress,
            "cards": self.cards,
            "boards": self.boards,
            "files": files,
            "matches": [],
            "external": []
        })
    }
}
