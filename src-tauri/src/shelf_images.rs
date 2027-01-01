//! One smaller rendition for compact shelf tiles. Originals remain the only
//! files in the library, folder sync and backups.
use crate::{metadata, store::MB};
use axum::body::Bytes;
use image::{ImageFormat, ImageReader};
use std::{
    collections::VecDeque,
    io::Cursor,
    sync::{Arc, Mutex},
};
use tokio::{fs::File, io::AsyncReadExt, sync::Semaphore, task::spawn_blocking};

const BUDGET: usize = 8 * MB;
const MAX_SOURCE: usize = 2 * MB;
const WIDTH: u32 = 350;
const HEIGHT: u32 = 184;

#[derive(Default)]
struct Cache {
    entries: VecDeque<(String, Bytes)>,
    bytes: usize,
}

impl Cache {
    fn get(&self, hash: &str) -> Option<Bytes> {
        self.entries
            .iter()
            .rev()
            .find(|(key, _)| key == hash)
            .map(|(_, value)| value.clone())
    }

    fn insert(&mut self, hash: &str, value: Bytes) {
        if self.get(hash).is_some() || value.len() > BUDGET {
            return;
        }
        while self.entries.len() >= 256 || self.bytes + value.len() > BUDGET {
            let Some((_, oldest)) = self.entries.pop_front() else {
                break;
            };
            self.bytes -= oldest.len();
        }
        self.bytes += value.len();
        self.entries.push_back((hash.to_owned(), value));
    }
}

pub(super) struct ShelfImages {
    cache: Mutex<Cache>,
    jobs: Arc<Semaphore>,
}

impl ShelfImages {
    pub(super) fn new() -> Arc<Self> {
        Arc::new(Self {
            cache: Mutex::default(),
            jobs: Arc::new(Semaphore::new(4)),
        })
    }

    // The authenticated handler opens the content-addressed file first, even
    // on cache hits. A deleted file must immediately stop being available.
    pub(super) async fn get(&self, hash: &str, file: &mut File) -> Option<Bytes> {
        if let Some(bytes) = self.cache.lock().ok()?.get(hash) {
            return Some(bytes);
        }
        if file.metadata().await.ok()?.len() > MAX_SOURCE as u64 {
            return None;
        }
        let permit = self.jobs.clone().acquire_owned().await.ok()?;
        if let Some(bytes) = self.cache.lock().ok()?.get(hash) {
            return Some(bytes);
        }
        let mut bytes = Vec::new();
        file.take(MAX_SOURCE as u64 + 1)
            .read_to_end(&mut bytes)
            .await
            .ok()?;
        if bytes.len() > MAX_SOURCE {
            return None;
        }
        let small = spawn_blocking(move || {
            // A cancelled request must not free a slot while the codec runs.
            let _permit = permit;
            shrink(&bytes)
        })
        .await
        .ok()??;
        self.cache.lock().ok()?.insert(hash, small.clone());
        Some(small)
    }
}

fn shrink(bytes: &[u8]) -> Option<Bytes> {
    let reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    if !matches!(reader.format(), Some(ImageFormat::Jpeg | ImageFormat::Png)) {
        return None;
    }
    let (w, h) = reader.into_dimensions().ok()?;
    // Only decode the size range produced by Polka's normal cover pipeline.
    // Preserve both axes for object-fit: cover, even on panoramic photos.
    if w <= WIDTH || h <= HEIGHT || w > 780 || h > 620 {
        return None;
    }
    let (width, height) = if w * HEIGHT > h * WIDTH {
        (w, HEIGHT)
    } else {
        (WIDTH, h)
    };
    let small = metadata::encode_thumbnail(bytes, width, height).ok()?;
    (small.len() < bytes.len()).then(|| Bytes::from(small))
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{DynamicImage, Rgba, RgbaImage};

    fn png(w: u32, h: u32) -> Vec<u8> {
        let pixels = RgbaImage::from_fn(w, h, |x, y| Rgba([x as u8, y as u8, 23, 128]));
        let mut bytes = Cursor::new(Vec::new());
        DynamicImage::ImageRgba8(pixels)
            .write_to(&mut bytes, ImageFormat::Png)
            .unwrap();
        bytes.into_inner()
    }

    #[test]
    fn preserve_alpha_and_do_not_upscale_or_decode_oversized_sources() {
        let small = shrink(&png(700, 500)).unwrap();
        let image = image::load_from_memory(&small).unwrap().to_rgba8();
        assert_eq!(image.dimensions(), (350, 250));
        assert_eq!(image.get_pixel(17, 33)[3], 128);
        assert!(shrink(&png(350, 200)).is_none());
        assert!(shrink(&png(780, 140)).is_none());
        assert!(shrink(&png(781, 400)).is_none());
        assert!(shrink(&png(700, 388)[..40]).is_none());
        assert!(shrink(b"invalid").is_none());
    }

    #[test]
    fn cache_bounds_both_bytes_and_entry_count() {
        let mut cache = Cache::default();
        let bytes = Bytes::from(vec![0; MB]);
        for id in 0..10 {
            cache.insert(&id.to_string(), bytes.clone());
        }
        assert_eq!(cache.bytes, BUDGET);
        assert!(cache.get("1").is_none());
        assert!(cache.get("2").is_some());
        for id in 0..300 {
            cache.insert(&format!("tile{id}"), Bytes::from_static(b"a"));
        }
        cache.insert("tile299", Bytes::from_static(b"duplicate"));
        assert_eq!(cache.entries.len(), 256);
        assert_eq!(cache.bytes, 256);
        assert_eq!(cache.get("tile299").unwrap(), b"a"[..]);
    }
}
