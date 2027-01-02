use super::{
    blob_name, boards, digest, Card, Catalog, Checksums, Failure, Manifest, Shared, Sizes,
    MAX_BYTES, MAX_CARDS, MAX_ENTRY_BYTES, MAX_JSON,
};
use crate::{backup, related, store};
use anyhow::{ensure, Context, Result};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, File},
    io::{self, Read, Seek, Write},
};
use tempfile::NamedTempFile;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

#[derive(Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Format {
    #[default]
    Polka,
    Markdown,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Selection {
    pub generation: String,
    #[serde(default)]
    pub digest: String,
    #[serde(default)]
    format: Format,
    #[serde(default)]
    name: String,
    #[serde(default)]
    ids: Vec<i64>,
    #[serde(default)]
    boards: Vec<boards::Choice>,
    #[serde(default)]
    include_notes: bool,
    #[serde(default)]
    include_progress: bool,
}

impl Selection {
    pub fn is_markdown(&self) -> bool {
        self.format == Format::Markdown
    }

    fn collect(&self, db: &Connection) -> Result<(Catalog, Vec<Value>)> {
        ensure!(!self.generation.is_empty(), Failure::Changed);
        store::check_generation(db, &self.generation)?;
        ensure!(
            !self.ids.is_empty() || !self.boards.is_empty(),
            Failure::Selection
        );
        ensure!(
            !self.is_markdown() || self.boards.is_empty(),
            Failure::Selection
        );
        ensure!(self.ids.len() <= MAX_CARDS, Failure::Size);
        let (boards, omitted) = boards::collect(db, &self.boards, self.include_progress)?;
        let mut ids = self.ids.clone();
        let mut seen: HashSet<_> = ids.iter().copied().collect();
        ensure!(seen.len() == ids.len(), Failure::Selection);
        for board in &boards {
            for node in board.scene["nodes"].as_array().context(Failure::Invalid)? {
                if node["kind"] == "card" {
                    let id = node["item"].as_i64().context(Failure::Invalid)?;
                    if seen.insert(id) {
                        ids.push(id);
                    }
                }
            }
        }
        ensure!(ids.len() <= MAX_CARDS, Failure::Size);

        // Fetch the complete note, including text outside a shelf preview. No
        // unsent annotation, description, file path, tag or Trash row is read.
        let mut query = db.prepare_cached(
            "SELECT id,kind,title,url,CASE WHEN kind='note' OR ?2 THEN body ELSE '' END,
                filename,attachment,CASE WHEN ?3 THEN '' ELSE cover END,size
             FROM items WHERE id=?1 AND trashed=0",
        )?;
        let mut cards = Vec::new();
        let mut total = 0;
        for id in &ids {
            let card = query
                .query_row(params![id, self.include_notes, self.is_markdown()], |r| {
                    Ok(Card {
                        id: r.get(0)?,
                        kind: r.get(1)?,
                        title: r.get(2)?,
                        url: r.get(3)?,
                        body: r.get(4)?,
                        filename: r.get(5)?,
                        attachment: r.get(6)?,
                        cover: r.get(7)?,
                        size: u64::from(r.get::<_, u32>(8)?),
                    })
                })
                .context(Failure::Selection)?;
            total += serde_json::to_vec_pretty(&card)?.len() as u64;
            ensure!(total <= MAX_JSON, Failure::Size);
            ensure!(
                card.url.is_empty() || !related::access_data(&card.url),
                Failure::Private
            );
            cards.push(card);
        }
        let name = if self.name.trim().is_empty() {
            boards
                .first()
                .map_or_else(|| "Polka".into(), |b| store::clean(&b.name, 90))
        } else {
            self.name.trim().to_owned()
        };
        ensure!(super::label(&name, 90), Failure::Selection);
        let manifest = Manifest {
            format: "polka".into(),
            version: 1,
            name,
            include_notes: self.include_notes,
            include_progress: self.include_progress && !boards.is_empty(),
            cards: ids,
            boards: boards.iter().map(|b| b.id).collect(),
        };
        Ok((
            Catalog {
                manifest,
                cards,
                boards,
            },
            omitted,
        ))
    }
}

/// A verified immutable snapshot. The ZIP is private and temporary. A native
/// save uses these same bytes even if a source changes during the file dialog.
pub struct Prepared {
    pub(super) archive: NamedTempFile,
    pub(super) summary: Value,
}

impl Prepared {
    pub fn preview(&self) -> Result<Value> {
        Ok(self.summary.clone())
    }

    pub fn visit_files(
        &self,
        mut visit: impl FnMut(&str, u64, &mut dyn Read) -> Result<()>,
    ) -> Result<()> {
        let mut zip = ZipArchive::new(self.archive.reopen()?)?;
        for i in 0..zip.len() {
            let mut input = zip.by_index(i)?;
            let name = std::str::from_utf8(input.name_raw())?.to_owned();
            visit(&name, input.size(), &mut input)?;
        }
        Ok(())
    }
}

fn media_sizes(app: &Shared, catalog: &Catalog) -> Result<Sizes> {
    let mut files = Sizes::new();
    let mut total = 0;
    for hash in catalog.media() {
        ensure!(blob_name(&hash), Failure::Invalid);
        let meta = fs::symlink_metadata(app.file(&hash)?)?;
        ensure!(meta.is_file(), Failure::Storage);
        let size = meta.len();
        ensure!((1..=MAX_ENTRY_BYTES).contains(&size), Failure::Size);
        total += size;
        ensure!(total <= MAX_BYTES, Failure::Size);
        files.insert(hash, size);
    }
    Ok(files)
}

fn markdown_label(text: &str) -> String {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut out = String::new();
    for c in text.chars() {
        if "\\\x60*_[]<>~|&#".contains(c) {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

fn markdown_path(card: &Card) -> String {
    let extension = card
        .filename
        .rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase())
        .unwrap_or_default();
    let safe = match extension.as_str() {
        "pdf" | "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "avif" | "txt" | "md" | "rtf"
        | "doc" | "docx" | "odt" | "ppt" | "pptx" | "xls" | "xlsx" | "csv" | "mp3" | "wav"
        | "m4a" | "flac" | "ogg" | "webm" | "mp4" | "mov" | "mkv" | "zip" => &extension,
        _ => "bin",
    };
    format!("files/{}.{safe}", card.attachment)
}

fn markdown(catalog: &Catalog, names: &mut BTreeMap<String, String>) -> Result<String> {
    let mut text = format!("# {}\n", markdown_label(&catalog.manifest.name));
    for card in &catalog.cards {
        text.push_str(&format!("\n## {}\n", markdown_label(&card.title)));
        if !card.url.is_empty() {
            ensure!(
                related::allowed(&url::Url::parse(&card.url)?),
                Failure::Private
            );
            text.push_str(&format!("\n<{}>\n", card.url));
        }
        if !card.attachment.is_empty() {
            let path = names
                .entry(card.attachment.clone())
                .or_insert_with(|| markdown_path(card));
            let image = if card.kind == "image" { "!" } else { "" };
            text.push_str(&format!(
                "\n{image}[{}]({path})\n",
                markdown_label(&card.filename)
            ));
        }
        if !card.body.is_empty() {
            text.push('\n');
            text.push_str(&card.body);
            if !card.body.ends_with('\n') {
                text.push('\n');
            }
        }
    }
    Ok(text)
}

struct Archive<'a> {
    zip: ZipWriter<NamedTempFile>,
    checksums: Checksums,
    bytes: u64,
    app: &'a Shared,
    keys: [&'a str; 5],
}

// Key files selected as attachments are still secrets. Also catch plaintext
// credentials split across reads without loading a large file into memory.
struct Protected<'a, R> {
    input: R,
    app: &'a Shared,
    keys: [&'a str; 5],
    tail: Vec<u8>,
}

fn has_key(text: &[u8], app: &Shared, keys: &[&str]) -> bool {
    text.split(|b| !b.is_ascii_hexdigit())
        .filter(|s| s.len() >= 64)
        .any(|s| {
            let value = std::str::from_utf8(s).unwrap_or_default();
            keys.iter().any(|key| value.contains(key))
                || crate::agents::authenticate(app, value).is_some()
        })
}

impl<R: Read> Read for Protected<'_, R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let count = self.input.read(buf)?;
        let bytes = &buf[..count];
        self.tail.extend_from_slice(&bytes[..count.min(63)]);
        if has_key(&self.tail, self.app, &self.keys) || has_key(bytes, self.app, &self.keys) {
            return Err(io::Error::other(Failure::Private));
        }
        if count >= 63 {
            self.tail.clear();
            self.tail.extend_from_slice(&bytes[count - 63..]);
        } else if self.tail.len() > 63 {
            self.tail.drain(..self.tail.len() - 63);
        }
        Ok(count)
    }
}

impl Archive<'_> {
    fn text(&mut self, name: &str, data: &[u8]) -> Result<()> {
        self.bytes += data.len() as u64;
        ensure!(self.bytes <= MAX_JSON, Failure::Size);
        ensure!(!has_key(data, self.app, &self.keys), Failure::Private);
        self.zip
            .start_file(name, options(CompressionMethod::Deflated))?;
        self.zip.write_all(data)?;
        self.checksums.insert(name.into(), store::hash(data));
        Ok(())
    }

    fn json(&mut self, name: &str, record: &impl Serialize) -> Result<()> {
        let mut bytes = serde_json::to_vec_pretty(record)?;
        bytes.push(b'\n');
        self.text(name, &bytes)
    }

    fn media(&mut self, name: &str, hash: &str, size: u64) -> Result<()> {
        self.bytes += size;
        ensure!(self.bytes <= MAX_BYTES, Failure::Size);
        let path = self.app.file(hash)?;
        ensure!(fs::symlink_metadata(&path)?.is_file(), Failure::Storage);
        let input = Protected {
            input: File::open(path)?,
            app: self.app,
            keys: self.keys,
            tail: Vec::with_capacity(126),
        };
        self.zip
            .start_file(name, options(CompressionMethod::Stored))?;
        let (copied, actual) =
            backup::copy_and_hash(input, &mut self.zip, size).map_err(|error| {
                if error.get_ref().is_some_and(|err| err.is::<Failure>()) {
                    Failure::Private
                } else {
                    Failure::Storage
                }
            })?;
        ensure!(copied == size && actual == hash, Failure::Storage);
        self.checksums.insert(name.into(), actual);
        Ok(())
    }
}

fn options(method: CompressionMethod) -> SimpleFileOptions {
    SimpleFileOptions::default()
        .compression_method(method)
        .last_modified_time(zip::DateTime::default())
        .unix_permissions(0o600)
}

pub fn export(app: &Shared, selection: Selection) -> Result<Prepared> {
    export_as(app, selection, &app.key)
}

pub(super) fn export_as(app: &Shared, selection: Selection, key: &str) -> Result<Prepared> {
    let (catalog, omitted) = app.read_archive(|db, _| selection.collect(db))?;
    let files = media_sizes(app, &catalog)?;
    catalog.validate(&files)?;

    #[cfg(any(test, all(target_os = "linux", feature = "server")))]
    let capture = crate::devices::clip_key(key);
    #[cfg(not(any(test, all(target_os = "linux", feature = "server"))))]
    let capture = &app.clip;
    let mut writer = Archive {
        zip: ZipWriter::new(NamedTempFile::new_in(&app.root)?),
        checksums: Checksums::new(),
        bytes: 0,
        app,
        keys: [&app.key, &app.clip, &app.agent_key, key, capture.as_str()],
    };
    let mut paths = BTreeMap::new();
    let mut document = None;
    if selection.is_markdown() {
        let md = markdown(&catalog, &mut paths)?;
        writer.text("Polka.md", md.as_bytes())?;
        document = Some(md);
    } else {
        writer.json("manifest.json", &catalog.manifest)?;
        for card in &catalog.cards {
            writer.json(&format!("cards/{}.json", card.id), card)?;
        }
        for board in &catalog.boards {
            writer.json(&format!("boards/{}.json", board.id), board)?;
        }
    }
    for (hash, &size) in &files {
        let name = paths
            .remove(hash)
            .unwrap_or_else(|| format!("files/{hash}"));
        writer.media(&name, hash, size)?;
    }
    let digest = digest(&writer.checksums)?;
    ensure!(
        selection.digest.is_empty() || digest == selection.digest,
        Failure::Changed
    );
    let mut archive = writer.zip.finish()?;
    let bytes = archive.as_file().metadata()?.len();
    ensure!(bytes <= MAX_BYTES, Failure::Size);
    archive.rewind()?;
    let mut summary = catalog.preview(&files, bytes, writer.bytes, &digest);
    summary["external"] = json!(omitted);
    if let Some(md) = document {
        summary["markdown"] = Value::String(md);
    }
    Ok(Prepared { archive, summary })
}
