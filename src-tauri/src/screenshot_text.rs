//! Read a single saved original for the local macOS viewer. This module has
//! no RPC, MCP, catalog, preview or backup integration and keeps no index.
use crate::{
    managed_dir::Dir,
    store::{check_generation, entity_version, hash, valid_hash, Library, MB},
};
use anyhow::{bail, ensure, Result};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize)]
pub struct Word {
    text: String,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
}

unsafe extern "C" {
    fn polka_vision_available() -> bool;
    fn polka_vision_words(
        input: *const u8,
        length: usize,
        output: *mut u8,
        capacity: usize,
    ) -> usize;
}

pub fn available() -> bool {
    // SAFETY: this only performs an OS availability check.
    unsafe { polka_vision_available() }
}

fn vision(data: &[u8]) -> Result<Vec<Word>> {
    ensure!(available(), "unavailable");
    ensure!(
        matches!(
            image::guess_format(data),
            Ok(image::ImageFormat::Png | image::ImageFormat::Jpeg)
        ),
        "unsupported"
    );
    let mut buffer = vec![0; 160 * 1024];
    // SAFETY: the native call borrows the initialized input and separate
    // output slices synchronously, checks capacity and retains neither.
    let len =
        unsafe { polka_vision_words(data.as_ptr(), data.len(), buffer.as_mut_ptr(), buffer.len()) };
    ensure!(len > 0 && len <= buffer.len(), "unavailable");
    Ok(serde_json::from_slice(&buffer[..len])?)
}

pub fn recognize(
    library: &Library,
    generation: &str,
    id: i64,
    original: &str,
) -> Result<Vec<Word>> {
    with_original(library, generation, id, original, vision)
}

fn with_original<T>(
    library: &Library,
    generation: &str,
    id: i64,
    original: &str,
    read: impl Fn(&[u8]) -> Result<T>,
) -> Result<T> {
    ensure!(
        !generation.is_empty() && id > 0 && valid_hash(original),
        "invalid"
    );
    // Match ImageViewer's displayed original only. In particular a preview
    // fetched from the web, a thumbnail and an unsaved draft are ineligible.
    let version = || -> Result<i64> {
        let db = library.conn()?;
        check_generation(&db, generation)?;
        ensure!(
            db.prepare_cached(
                "SELECT 1 FROM items WHERE id=?1 AND trashed=0 AND cover<>'' AND
                 CASE WHEN original_cover<>'' THEN original_cover
                      WHEN kind='image' AND (manual&2)=0 THEN attachment END = ?2"
            )?
            .exists(rusqlite::params![id, original])?,
            "stale"
        );
        entity_version(&db, "material", id)
    };
    // A title or tag edit bumps the material version too. Discard the late
    // result and try once more if the exact same original is still eligible.
    // A new library, replacement or removal fails the version check outright.
    for _ in 0..2 {
        let before = version()?;
        let data = {
            let _guard = library.media_gate.read().unwrap_or_else(|e| e.into_inner());
            Dir::open(&library.root.canonicalize()?)?
                .child("files", false)?
                .bytes(original, 16 * MB as u64)?
        };
        ensure!(hash(&data) == original, "damaged");
        // No DB or media lock spans decoding or recognition.
        let result = read(&data)?;
        if version()? == before {
            return Ok(result);
        }
    }
    bail!("stale")
}

#[cfg(test)]
mod tests;
