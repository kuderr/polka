use super::{
    boards, digest, file_id, valid_path, Card, Catalog, Checksums, Failure, Manifest, Shared,
    Sizes, MAX_BOARDS, MAX_BYTES, MAX_CARDS, MAX_ENTRIES, MAX_ENTRY_BYTES, MAX_JSON,
};
use crate::{
    backup,
    store::{self, MB},
};
use anyhow::{ensure, Context, Result};
use serde::Deserialize;
use std::{
    collections::{BTreeMap, HashSet},
    fs::File,
    io::{BufReader, Read, Seek, SeekFrom},
    path::Path,
};
use tempfile::TempDir;
use zip::{CompressionMethod, ZipArchive};

/// A checked package owns its staged blobs. Dropping the handle before commit
/// removes them. No library rows are created for inspection.
pub struct Checked {
    pub(super) catalog: Catalog,
    pub(super) files: Sizes,
    pub(super) staged: TempDir,
    pub(super) checksum: String,
    pub(super) bytes: u64,
    pub(super) unpacked: u64,
}

struct Reader {
    manifest: Option<Manifest>,
    cards: BTreeMap<i64, Card>,
    boards: BTreeMap<i64, Vec<u8>>,
    files: Sizes,
    staged: TempDir,
    checksums: Checksums,
    total: u64,
    json: u64,
}

impl Reader {
    fn new(app: &Shared) -> Result<Self> {
        Ok(Self {
            manifest: None,
            cards: BTreeMap::new(),
            boards: BTreeMap::new(),
            files: Sizes::new(),
            staged: tempfile::tempdir_in(&app.root)?,
            checksums: Checksums::new(),
            total: 0,
            json: 0,
        })
    }

    fn add(&mut self, path: String, size: u64, input: impl Read) -> Result<()> {
        ensure!(
            valid_path(&path) && !self.checksums.contains_key(&path),
            Failure::Invalid
        );
        ensure!(
            self.checksums.len() < MAX_ENTRIES && (1..=MAX_ENTRY_BYTES).contains(&size),
            Failure::Size
        );
        self.total += size;
        ensure!(self.total <= MAX_BYTES, Failure::Size);
        if let Some(hash) = path.strip_prefix("files/") {
            ensure!(self.files.len() < 2 * MAX_CARDS, Failure::Size);
            let output = File::create_new(self.staged.path().join(hash))?;
            let (copied, actual) = backup::copy_and_hash(input, &output, size).map_err(|e| {
                use std::io::ErrorKind;
                match e.kind() {
                    ErrorKind::InvalidData | ErrorKind::UnexpectedEof | ErrorKind::Other => {
                        Failure::Invalid
                    }
                    _ => Failure::Storage,
                }
            })?;
            ensure!(copied == size && actual == hash, Failure::Invalid);
            output.sync_data()?;
            self.files.insert(hash.into(), size);
            self.checksums.insert(path, actual);
            return Ok(());
        }
        self.json += size;
        let entry_limit = match path.as_str() {
            "manifest.json" => MB as u64,
            name if name.starts_with("cards/") => 7 * MB as u64,
            _ => MAX_JSON,
        };
        ensure!(size <= entry_limit && self.json <= MAX_JSON, Failure::Size);
        let mut raw = Vec::with_capacity(size as usize);
        input
            .take(size + 1)
            .read_to_end(&mut raw)
            .context(Failure::Invalid)?;
        ensure!(raw.len() as u64 == size, Failure::Invalid);
        self.checksums.insert(path.clone(), store::hash(&raw));
        if path == "manifest.json" {
            #[derive(Deserialize)]
            struct Version {
                format: String,
                version: u32,
            }
            let version: Version = serde_json::from_slice(&raw)?;
            ensure!(
                version.format == "polka" && version.version == 1,
                Failure::Version
            );
            let manifest: Manifest = serde_json::from_slice(&raw)?;
            ensure!(
                manifest.cards.len() <= MAX_CARDS && manifest.boards.len() <= MAX_BOARDS,
                Failure::Size
            );
            self.manifest = Some(manifest);
        } else if let Some(id) = file_id(&path, "cards/") {
            ensure!(self.cards.len() < MAX_CARDS, Failure::Size);
            let card: Card = serde_json::from_slice(&raw)?;
            ensure!(card.id == id, Failure::Invalid);
            self.cards.insert(id, card);
        } else {
            ensure!(self.boards.len() < MAX_BOARDS, Failure::Size);
            let id = file_id(&path, "boards/").context(Failure::Invalid)?;
            self.boards.insert(id, raw);
        }
        Ok(())
    }

    fn finish(mut self, bytes: Option<u64>) -> Result<Checked> {
        let manifest = self.manifest.context(Failure::Invalid)?;
        ensure!(
            manifest.cards.len() == self.cards.len() && manifest.boards.len() == self.boards.len(),
            Failure::Invalid
        );
        let mut cards = Vec::new();
        for id in &manifest.cards {
            cards.push(self.cards.remove(id).context(Failure::Invalid)?);
        }
        let mut boards = Vec::new();
        if !self.boards.is_empty() {
            // Older compact graphs can omit defaults. Bound the total of
            // their expanded representations as well as the raw input.
            let scratch = boards::validation_db(&manifest.cards)?;
            let mut expanded = 0u64;
            for id in &manifest.boards {
                let raw = self.boards.remove(id).context(Failure::Invalid)?;
                let board = boards::decode(&scratch, &raw)?;
                ensure!(board.id == *id, Failure::Invalid);
                expanded += serde_json::to_vec_pretty(&board)?.len() as u64;
                ensure!(expanded <= MAX_JSON, Failure::Size);
                boards.push(board);
            }
        }
        let catalog = Catalog {
            manifest,
            cards,
            boards,
        };
        catalog.validate(&self.files)?;
        let mut covers = HashSet::new();
        let mut images = HashSet::new();
        for card in &catalog.cards {
            if !card.cover.is_empty() && covers.insert(&card.cover) {
                validate_image(&self.staged.path().join(&card.cover), true)?;
            }
            if card.kind == "image" && images.insert(&card.attachment) {
                validate_image(&self.staged.path().join(&card.attachment), false)?;
            }
        }
        Ok(Checked {
            catalog,
            files: self.files,
            staged: self.staged,
            checksum: digest(&self.checksums)?,
            bytes: bytes.unwrap_or(self.total),
            unpacked: self.total,
        })
    }
}

fn validate_image(path: &Path, cover: bool) -> Result<()> {
    use image::{ImageFormat, ImageReader};
    let reader = ImageReader::new(BufReader::new(File::open(path)?)).with_guessed_format()?;
    ensure!(
        matches!(
            reader.format(),
            Some(
                ImageFormat::Png
                    | ImageFormat::Jpeg
                    | ImageFormat::Gif
                    | ImageFormat::WebP
                    | ImageFormat::Bmp
            )
        ),
        Failure::Invalid
    );
    let (width, height) = reader.into_dimensions()?;
    let pixels = u64::from(width) * u64::from(height);
    ensure!((1..=40_000_000).contains(&pixels), Failure::Invalid);
    if cover {
        ensure!(
            pixels <= 1_000_000 && path.metadata()?.len() <= 8 * MB as u64,
            Failure::Invalid
        );
        crate::metadata::scaled_image(&std::fs::read(path)?, 780, 620)?;
    }
    Ok(())
}

/// Callers open only regular files in the chosen directory. Each stream is
/// consumed before requesting the next entry. The declared length, bytes and
/// membership are checked here, independently of the directory walker.
pub fn read_entries<R: Read>(
    app: &Shared,
    entries: impl IntoIterator<Item = Result<(String, u64, R)>>,
) -> Result<Checked> {
    let mut reader = Reader::new(app)?;
    for item in entries {
        let (name, size, input) = item?;
        reader.add(name, size, input)?;
    }
    reader.finish(None)
}

// A Polka file is a single ordinary ZIP. Reject multipart, ZIP64 and comment
// trailers as well as over-budget directories before allocating a ZIP index.
// All supported sizes and entry counts fit a classic 22-byte end record.
fn preflight(input: &mut (impl Read + Seek)) -> Result<(u64, u64, usize)> {
    let size = input.seek(SeekFrom::End(0))?;
    ensure!(size <= MAX_BYTES, Failure::Size);
    ensure!(size >= 22, Failure::Invalid);
    input.seek(SeekFrom::End(-22))?;
    let mut end = [0; 22];
    input.read_exact(&mut end)?;
    let count = u16::from_le_bytes([end[10], end[11]]) as usize;
    let length = u32::from_le_bytes(end[12..16].try_into()?) as u64;
    let start = u32::from_le_bytes(end[16..20].try_into()?) as u64;
    ensure!(
        end[..8] == *b"PK\x05\x06\x00\x00\x00\x00"
            && end[8..10] == end[10..12]
            && end[20..] == [0, 0]
            && start + length == size - 22,
        Failure::Invalid
    );
    ensure!(
        count <= MAX_ENTRIES && length <= 8 * MB as u64,
        Failure::Size
    );
    input.rewind()?;
    Ok((size, start, count))
}

pub(super) fn zip(app: &Shared, mut file: impl Read + Seek) -> Result<Checked> {
    let (size, start, count) = preflight(&mut file)?;
    let mut archive = ZipArchive::new(BufReader::new(file)).context(Failure::Invalid)?;
    ensure!(
        archive.offset() == 0
            && archive.central_directory_start() == start
            && archive.len() == count
            && !archive.has_duplicate_names(),
        Failure::Invalid
    );
    archive
        .validate_header_consistency()
        .context(Failure::Invalid)?;
    let mut reader = Reader::new(app)?;
    for index in 0..archive.len() {
        let entry = archive.by_index(index).context(Failure::Invalid)?;
        let path = std::str::from_utf8(entry.name_raw())?.to_owned();
        ensure!(
            entry.is_file()
                && !entry.is_symlink()
                && !entry.encrypted()
                && entry
                    .unix_mode()
                    .is_none_or(|mode| matches!(mode & 0o170000, 0 | 0o100000))
                && matches!(
                    entry.compression(),
                    CompressionMethod::Stored | CompressionMethod::Deflated
                )
                && entry.name()? == path,
            Failure::Invalid
        );
        reader.add(path, entry.size(), entry)?;
    }
    reader.finish(Some(size))
}
