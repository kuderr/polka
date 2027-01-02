//! Resolve package relationships in memory. A target is a key in this ZIP,
//! never a host path or URL. Read only the parts used by the selected format.
use super::xml::{self, Node};
use crate::{metadata, store::MB};
use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{ImageFormat, ImageReader};
use std::collections::HashMap;
use std::io::{Cursor, Read};
use zip::{CompressionMethod, ZipArchive};

pub(super) const MAX_ARCHIVE: usize = 64 * MB;

pub(super) struct Package<'a> {
    zip: ZipArchive<Cursor<&'a [u8]>>,
    pub poster: bool,
    read: usize,
    xml_read: usize,
    pixels: u64,
    image_bytes: usize,
    seen: HashMap<String, Option<usize>>,
    pub images: Vec<String>,
}

#[derive(Default)]
pub(super) struct Links(HashMap<String, (String, String)>);

impl Links {
    pub fn target(&self, id: Option<&str>, kind: &str) -> Option<&str> {
        let (rel, target) = self.0.get(id?)?;
        (rel == kind).then_some(target.as_str())
    }

    pub fn first(&self, kind: &str) -> Option<&str> {
        self.0
            .values()
            .find(|(rel, _)| rel == kind)
            .map(|(_, target)| target.as_str())
    }
}

fn clean(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 512
        && !name.contains(['\\', ':', '?', '#', '\0'])
        && name.split('/').all(|c| !matches!(c, "" | "." | ".."))
}

fn resolve(base: &str, target: &str) -> Option<String> {
    if target.len() > 512 || target.starts_with("//") {
        return None;
    }
    let mut parts = Vec::new();
    if !target.starts_with('/') {
        parts.extend(base.split('/').filter(|p| !p.is_empty()));
    }
    for p in target.trim_start_matches('/').split('/') {
        match p {
            ".." => {
                parts.pop()?;
            }
            "." => (),
            _ => parts.push(p),
        }
    }
    let key = parts.join("/");
    clean(&key).then_some(key)
}

impl<'a> Package<'a> {
    pub fn open(bytes: &'a [u8], poster: bool) -> Result<Self> {
        // Cap the central directory before allocating the ZIP index. Office
        // packages this small do not need ZIP64, comments or multipart trailers.
        ensure!((22..=MAX_ARCHIVE).contains(&bytes.len()), "archive size");
        let end = &bytes[bytes.len() - 22..];
        let count = u16::from_le_bytes(end[10..12].try_into()?) as usize;
        let size = u32::from_le_bytes(end[12..16].try_into()?) as usize;
        let start = u32::from_le_bytes(end[16..20].try_into()?) as usize;
        ensure!(
            end[..8] == *b"PK\x05\x06\0\0\0\0"
                && end[8..10] == end[10..12]
                && end[20..] == [0, 0]
                && (1..=4096).contains(&count)
                && size <= 2 * MB
                && start.checked_add(size) == Some(bytes.len() - 22),
            "invalid directory"
        );
        let mut zip = ZipArchive::new(Cursor::new(bytes))?;
        ensure!(
            zip.len() == count
                && zip.offset() == 0
                && zip.central_directory_start() == start as u64
                && !zip.has_duplicate_names()
                && !zip.has_overlapping_entries()?,
            "invalid archive"
        );
        zip.validate_header_consistency()?;
        let mut total = 0u64;
        for i in 0..zip.len() {
            let item = zip.by_index_data(i)?;
            let name = std::str::from_utf8(item.name_raw())?;
            total = total.checked_add(item.size()).context("size overflow")?;
            ensure!(
                total <= 128 * MB as u64
                    && clean(name.strip_suffix('/').unwrap_or(name))
                    && !item.is_symlink()
                    && !item.encrypted()
                    && matches!(
                        item.compression(),
                        CompressionMethod::Stored | CompressionMethod::Deflated
                    ),
                "unsupported part"
            );
        }
        Ok(Self {
            zip,
            poster,
            read: 0,
            xml_read: 0,
            pixels: 0,
            image_bytes: 0,
            seen: HashMap::new(),
            images: Vec::new(),
        })
    }

    fn bytes(&mut self, name: &str, max: usize) -> Result<Vec<u8>> {
        ensure!(clean(name), "invalid part");
        let part = self.zip.by_name(name)?;
        let size = usize::try_from(part.size())?;
        ensure!(size <= max && self.read + size <= 96 * MB, "part size");
        self.read += size;
        let mut data = Vec::with_capacity(size);
        part.take(size as u64 + 1).read_to_end(&mut data)?;
        ensure!(data.len() == size, "truncated part");
        Ok(data)
    }

    pub fn xml(&mut self, key: &str) -> Result<Node> {
        let data = self.bytes(key, 6 * MB)?;
        self.xml_read += data.len();
        ensure!(self.xml_read <= 24 * MB, "xml budget");
        xml::parse(&data)
    }

    pub fn links(&mut self, key: &str) -> Result<Links> {
        let (dir, file) = key.rsplit_once('/').unwrap_or(("", key));
        let path = if dir.is_empty() {
            format!("_rels/{file}.rels")
        } else {
            format!("{dir}/_rels/{file}.rels")
        };
        let mut links = Links::default();
        if self.zip.index_for_name(&path).is_none() {
            return Ok(links);
        }
        for item in self.xml(&path)?.each("Relationship") {
            if item.attr("TargetMode").is_some_and(|s| s != "Internal") {
                continue;
            }
            let Some(target) = item.attr("Target").and_then(|t| resolve(dir, t)) else {
                continue;
            };
            let kind = item
                .attr("Type")
                .and_then(|s| s.rsplit('/').next())
                .context("type")?;
            let id = item.attr("Id").context("id")?;
            ensure!(
                links.0.len() < 4096
                    && id.len() <= 256
                    && kind.len() <= 128
                    && links
                        .0
                        .insert(id.to_owned(), (kind.to_owned(), target))
                        .is_none(),
                "relationships"
            );
        }
        Ok(links)
    }

    pub fn image(&mut self, node: &Node, rels: &Links) -> Option<usize> {
        let key = rels.target(node.find("blip")?.attr("embed"), "image")?;
        if let Some(index) = self.seen.get(key) {
            return *index;
        }
        if self.seen.len() >= 160
            || (self.poster && (self.seen.len() >= 24 || self.image_bytes >= 3 * MB))
        {
            return None;
        }
        let result = self.raster(key).ok();
        self.seen.insert(key.to_owned(), result);
        result
    }

    // Never return arbitrary package bytes, SVG, remote links or embedded
    // documents. Decode a bounded raster and strip metadata before display.
    fn raster(&mut self, key: &str) -> Result<usize> {
        let data = self.bytes(key, 16 * MB)?;
        let reader = ImageReader::new(Cursor::new(&data)).with_guessed_format()?;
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
            "image type"
        );
        let (w, h) = reader.into_dimensions()?;
        let area = u64::from(w) * u64::from(h);
        let pixels = if self.poster { 24_000_000 } else { 80_000_000 };
        ensure!(
            w <= 16384 && h <= 16384 && area <= 20_000_000 && self.pixels + area <= pixels,
            "image dimensions"
        );
        self.pixels += area;
        let edge = if self.poster { 640 } else { 1440 };
        let image = metadata::scaled_image(&data, edge, edge)?;
        let (mime, format) = if image.color().has_alpha() {
            ("png", ImageFormat::Png)
        } else {
            ("jpeg", ImageFormat::Jpeg)
        };
        let mut output = Cursor::new(Vec::new());
        image.write_to(&mut output, format)?;
        self.image_bytes += output.get_ref().len();
        let budget = if self.poster { 3 * MB } else { 12 * MB };
        ensure!(self.image_bytes <= budget, "image budget");
        let index = self.images.len();
        self.images.push(format!(
            "data:image/{mime};base64,{}",
            STANDARD.encode(output.into_inner())
        ));
        Ok(index)
    }
}
