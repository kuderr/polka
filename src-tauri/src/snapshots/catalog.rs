//! Split the bounded ZIP projection, keeping complete bytes in manifest order.
//! Card IDs form stable groups, so inserting or removing a row cannot shift
//! every subsequent group. Large groups and non-card data are also bounded.
use super::{digest, disk::Dir, Kind};
use crate::{
    backup::{self, LIMITS, MAX_CATALOG},
    store::{archive_catalog, hash, Shared, MB},
};
use anyhow::{ensure, Context, Result};
use serde::{de::IgnoredAny, Deserialize, Serialize};
use serde_json::{value::RawValue, Value};
use std::collections::{BTreeMap, BTreeSet};

const BLOCK: usize = MB;
const MAX_GROUPS: usize = 65_536;
pub(super) const MAX_MANIFEST: u64 = 64 * MB as u64;

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Manifest {
    pub version: u8,
    pub token: String,
    pub created: i64,
    pub kind: Kind,
    pub content: Content,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Content {
    pub format: u8,
    pub digest: String,
    pub items: usize,
    pub boards: usize,
    pub chunks: Vec<Chunk>,
    pub files: BTreeMap<String, u64>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Chunk {
    pub hash: String,
    pub raw: usize,
    pub bytes: u64,
}

pub(super) struct Prepared {
    pub content: Content,
    pub compressed: Vec<Vec<u8>>,
}

#[derive(Deserialize)]
struct Index<'a> {
    format: u8,
    #[serde(borrow)]
    items: Vec<&'a RawValue>,
    boards: Vec<IgnoredAny>,
    #[serde(default, rename = "trashedBoards")]
    removed: Vec<IgnoredAny>,
}

#[derive(Deserialize)]
struct Card<'a> {
    id: i64,
    attachment: &'a str,
    cover: &'a str,
    #[serde(rename = "originalCover")]
    original: &'a str,
}

impl Prepared {
    pub fn capture(lib: &Shared) -> Result<Self> {
        // A process-local revision changes on every restart. Normalize just
        // this field. Do not fork the list of fields in the archive writer.
        let mut bytes = Vec::new();
        lib.read_archive(|db, _| {
            backup::write_catalog(&mut bytes, &archive_catalog(db, 0)?, MAX_CATALOG)
        })?;
        let source = Dir::open(&lib.root.canonicalize()?)?.child("files", false)?;
        Self::encode(&bytes, &source)
    }

    fn encode(data: &[u8], source: &Dir) -> Result<Self> {
        ensure!((data.len() as u64) < MAX_CATALOG, "damaged");
        let index: Index<'_> = serde_json::from_slice(data)?;
        let mut files = BTreeMap::new();
        let mut total = 0;
        let mut boundaries = Vec::new();
        let mut previous = None;
        for row in &index.items {
            let item: Card<'_> = serde_json::from_str(row.get())?;
            ensure!(backup::valid_id(item.id), "damaged");
            let bucket = (item.id - 1) / 256;
            if previous != Some(bucket) {
                // RawValue borrows this exact input slice. Keep JSON framing,
                // commas and all other archive fields byte for byte.
                let at = row.get().as_ptr() as usize - data.as_ptr() as usize;
                ensure!(at < data.len(), "damaged");
                boundaries.push(at);
                previous = Some(bucket);
            }
            for key in [item.attachment, item.cover, item.original] {
                if key.is_empty() || files.contains_key(key) {
                    continue;
                }
                ensure!(digest(key), "damaged");
                let size = source.file(key).context("damaged")?.metadata()?.len();
                LIMITS.add_attachment(&mut total, size).context("damaged")?;
                files.insert(key.to_owned(), size);
            }
        }
        // Sparse IDs from an imported archive need not be consecutive.
        if boundaries.len() > MAX_GROUPS {
            boundaries = index
                .items
                .rchunks(256)
                .rev()
                .map(|rows| rows[0].get().as_ptr() as usize - data.as_ptr() as usize)
                .collect();
        }
        boundaries.push(data.len());
        let mut start = 0;
        let mut chunks = Vec::new();
        let mut compressed = Vec::new();
        let mut encoder = zstd::bulk::Compressor::new(4)?;
        for end in boundaries {
            for part in data[start..end].chunks(BLOCK) {
                let bytes = encoder.compress(part)?;
                chunks.push(Chunk {
                    hash: hash(&bytes),
                    raw: part.len(),
                    bytes: bytes.len() as u64,
                });
                compressed.push(bytes);
            }
            start = end;
        }
        let content = Content {
            format: index.format,
            digest: hash(data),
            items: index.items.len(),
            boards: index.boards.len() + index.removed.len(),
            chunks,
            files,
        };
        content.check()?;
        Ok(Self {
            content,
            compressed,
        })
    }
}

impl Content {
    pub fn check(&self) -> Result<()> {
        ensure!(matches!(self.format, 3 | 4), "unsupported");
        ensure!(digest(&self.digest) && !self.chunks.is_empty(), "damaged");
        ensure!(self.chunks.len() <= MAX_GROUPS + 129, "damaged");
        let mut raw = 0;
        let mut encoded = 0;
        for chunk in &self.chunks {
            ensure!(
                digest(&chunk.hash) && (1..=BLOCK).contains(&chunk.raw),
                "damaged"
            );
            // A damaged index must not turn thousands of tiny logical
            // chunks into repeated reads of a much larger encoded object.
            let bound = zstd::compress_bound(chunk.raw) as u64;
            ensure!((1..=bound).contains(&chunk.bytes), "damaged");
            raw += chunk.raw as u64;
            encoded += chunk.bytes;
            ensure!(raw < MAX_CATALOG && encoded < 2 * MAX_CATALOG, "damaged");
        }
        let mut total = 0;
        for (key, &bytes) in &self.files {
            ensure!(digest(key), "damaged");
            LIMITS
                .add_attachment(&mut total, bytes)
                .context("damaged")?;
        }
        Ok(())
    }

    pub fn objects(&self) -> impl Iterator<Item = (&str, u64)> {
        self.chunks
            .iter()
            .map(|c| (c.hash.as_str(), c.bytes))
            .chain(self.files.iter().map(|(id, size)| (id.as_str(), *size)))
    }

    pub fn catalog(&self, objects: &Dir) -> Result<Value> {
        self.check()?;
        let mut bytes = Vec::new();
        let mut decoder = zstd::bulk::Decompressor::new()?;
        for chunk in &self.chunks {
            let encoded = objects.bytes(&chunk.hash, chunk.bytes).context("damaged")?;
            ensure!(
                encoded.len() as u64 == chunk.bytes && hash(&encoded) == chunk.hash,
                "damaged"
            );
            let data = decoder.decompress(&encoded, chunk.raw).context("damaged")?;
            ensure!(data.len() == chunk.raw, "damaged");
            bytes.extend_from_slice(&data);
        }
        ensure!(hash(&bytes) == self.digest, "damaged");
        let state: Value = serde_json::from_slice(&bytes).context("damaged")?;
        drop(bytes);
        backup::check_format(&state).context("unsupported")?;
        ensure!(
            state["format"] == self.format && state["previews"].is_boolean() && state["rev"] == 0,
            "damaged"
        );
        let count = |key: &str| state[key].as_array().map_or(0, Vec::len);
        ensure!(
            count("items") == self.items && count("boards") + count("trashedBoards") == self.boards,
            "damaged"
        );
        ensure!(
            backup::media(&state).context("damaged")?
                == self.files.keys().cloned().collect::<BTreeSet<_>>(),
            "damaged"
        );
        crate::recovery::validate(&state, &self.files).context("damaged")?;
        Ok(state)
    }
}
