use super::*;
use crate::store::generation;
use image::{DynamicImage, ImageFormat};
use serde_json::json;
use std::{io::Cursor, time::Instant};

fn bitmap(width: u32) -> Vec<u8> {
    let mut buffer = Cursor::new(Vec::new());
    DynamicImage::new_rgb8(width, 96)
        .write_to(&mut buffer, ImageFormat::Png)
        .unwrap();
    buffer.into_inner()
}

#[test]
fn saved_original_only_and_no_writes() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let library = Library::open(dir.path().into())?;
    let bytes = bitmap(1000);
    library.upload(0, "test.png", 0, &bytes, 0)?;
    let state = || library.execute(serde_json::from_value(json!({"op":"state"}))?);
    let initial = state()?;
    let row = &initial["items"][0];
    let id = row["id"].as_i64().unwrap();
    let original = hash(&bytes);
    let current = initial["identity"].as_str().unwrap();
    let visit = |generation: &str, id: i64, hash: &str| {
        with_original(&library, generation, id, hash, |data| {
            assert_eq!(data, bytes);
            assert!(library.db.try_lock().is_ok());
            assert!(library.media_gate.try_write().is_ok());
            Ok(())
        })
    };
    visit(current, id, &original)?;
    for (gen, item, name) in [
        ("other", id, original.as_str()),
        ("", id, &original),
        (current, id + 1, &original),
        (current, id, row["cover"].as_str().unwrap()),
        (current, id, "../invalid.png"),
    ] {
        assert!(visit(gen, item, name).is_err());
    }
    if available() {
        assert!(recognize(&library, current, id, &original)?.is_empty());
        assert!(vision(b"not an image").is_err());
        assert!(vision(&bitmap(8193)).is_err());
    }
    assert_eq!(state()?, initial);
    // Older profiles can have a manually replaced thumbnail and no saved
    // original cover. The hidden attachment must not supply image matches.
    library.conn()?.execute(
        "UPDATE items SET manual=2,original_cover='' WHERE id=?1",
        [id],
    )?;
    assert_ne!(row["cover"], original);
    assert!(visit(current, id, &original).is_err());
    library
        .conn()?
        .execute("UPDATE items SET manual=0 WHERE id=?1", [id])?;
    let file = library.file(&original)?;
    assert_eq!(std::fs::read(&file)?, bytes);
    std::fs::write(&file, b"damaged")?;
    assert!(visit(current, id, &original).is_err());
    std::fs::remove_file(&file)?;
    let other = dir.path().join("elsewhere");
    std::fs::write(&other, &bytes)?;
    std::os::unix::fs::symlink(&other, &file)?;
    assert!(visit(current, id, &original).is_err());
    Ok(())
}

#[test]
fn reject_unsupported_formats_and_oversized_originals() -> Result<()> {
    if available() {
        let mut bytes = Cursor::new(Vec::new());
        DynamicImage::new_rgb8(120, 80).write_to(&mut bytes, ImageFormat::WebP)?;
        assert!(vision(bytes.get_ref()).is_err());
        // Both edges are legal individually, but the pixel count is not.
        let mut bytes = Cursor::new(Vec::new());
        DynamicImage::new_luma8(4000, 4001).write_to(&mut bytes, ImageFormat::Png)?;
        assert!(vision(bytes.get_ref()).is_err());
    }
    let dir = tempfile::tempdir()?;
    let library = Library::open(dir.path().into())?;
    let current = generation(&*library.conn()?)?;
    let mut large = bitmap(400);
    large.resize(16 * MB + 1, 0);
    let id = library.upload(0, "large.png", 0, &large, 0)?["ids"][0]
        .as_i64()
        .unwrap();
    assert!(
        with_original(&library, &current, id, &hash(&large), |_| -> Result<()> {
            panic!("oversized file reached the decoder")
        })
        .is_err()
    );
    Ok(())
}

#[test]
fn retry_an_edit_without_using_the_stale_result() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let library = Library::open(dir.path().into())?;
    let current = generation(&*library.conn()?)?;
    let data = bitmap(400);
    let id = library.upload(0, "a.png", 0, &data, 0)?["ids"][0]
        .as_i64()
        .unwrap();
    let attempts = std::cell::Cell::new(0);
    let read = |continuous: bool| {
        with_original(&library, &current, id, &hash(&data), |bytes| {
            assert_eq!(bytes, data);
            attempts.set(attempts.get() + 1);
            if continuous || attempts.get() == 1 {
                library.execute(serde_json::from_value(json!({
                    "op":"edit","id":id,"title":format!("Edit {}", attempts.get()),"body":""
                }))?)?;
            }
            Ok(attempts.get())
        })
    };
    assert_eq!(read(false)?, 2);
    assert!(read(true).is_err());
    assert_eq!(attempts.get(), 4);
    Ok(())
}

#[test]
fn ignore_replaced_removed_restored_and_other_library() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let library = Library::open(dir.path().into())?;
    let current = generation(&*library.conn()?)?;
    let first = bitmap(500);
    let replacement = bitmap(540);
    let id = library.upload(0, "a.png", 0, &first, 0)?["ids"][0]
        .as_i64()
        .unwrap();
    let visit = |read: &dyn Fn() -> Result<()>| {
        with_original(&library, &current, id, &hash(&replacement), |_| read())
    };
    assert!(with_original(&library, &current, id, &hash(&first), |_| {
        library.upload(0, "b.png", id, &replacement, 0)?;
        Ok(())
    })
    .is_err());
    assert!(with_original(&library, &current, id, &hash(&first), |_| Ok(())).is_err());
    visit(&|| Ok(()))?;
    let trash = |trashed: bool| -> Result<()> {
        library.execute(serde_json::from_value(
            json!({"op":"trash","ids":[id],"trashed":trashed}),
        )?)?;
        Ok(())
    };
    assert!(visit(&|| {
        trash(true)?;
        assert!(visit(&|| Ok(())).is_err());
        trash(false)
    })
    .is_err());
    visit(&|| Ok(()))?;
    assert!(visit(&|| {
        library
            .conn()?
            .execute("INSERT INTO library_info VALUES(2,'other')", [])?;
        Ok(())
    })
    .is_err());
    Ok(())
}

// The launcher generates known labels at two pixel densities and reports
// elapsed time and process memory. No real library or screenshot is needed.
#[test]
#[ignore = "run node tests/screenshot-vision.mjs on macOS 13 or later"]
fn generated() -> Result<()> {
    fn stored_bytes(root: &std::path::Path) -> Result<u64> {
        let mut bytes = 0;
        for entry in std::fs::read_dir(root)? {
            let entry = entry?;
            let info = entry.metadata()?;
            if info.is_dir() {
                bytes += stored_bytes(&entry.path())?;
            } else {
                bytes += info.len();
            }
        }
        Ok(bytes)
    }

    let input = std::path::PathBuf::from(std::env::var("POLKA_VISION_FIXTURES")?);
    let dir = tempfile::tempdir()?;
    let library = Library::open(dir.path().into())?;
    let current = generation(&*library.conn()?)?;
    for name in ["light", "dark", "retina", "rotated", "negative"] {
        let (bytes, filename) = if name == "rotated" {
            use image::{codecs::jpeg::JpegEncoder, ImageEncoder};
            // A quarter-turn in the encoded pixels and EXIF orientation 6
            // should leave every displayed word at the original position.
            let image = image::open(input.join("light.png"))?
                .rotate270()
                .into_rgb8();
            let mut jpeg = Vec::new();
            let mut encoder = JpegEncoder::new_with_quality(&mut jpeg, 94);
            encoder.set_exif_metadata(vec![
                b'I', b'I', 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0,
                0, 0,
            ])?;
            encoder.encode_image(&image)?;
            (jpeg, "graph.jpg")
        } else {
            (
                std::fs::read(input.join(format!("{name}.png")))?,
                "graph.png",
            )
        };
        let id = library.upload(0, filename, 0, &bytes, 0)?["ids"][0]
            .as_i64()
            .unwrap();
        let fingerprint = hash(&bytes);
        let saved = stored_bytes(dir.path())?;
        let start = Instant::now();
        let words = recognize(&library, &current, id, &fingerprint)?;
        let elapsed = start.elapsed();
        assert_eq!(stored_bytes(dir.path())?, saved, "library grew during OCR");
        let expected = [
            ("multiply", 65, 64),
            ("линейный", 390, 64),
            ("цвет", 438, 64),
            ("маска", 697, 64),
            ("multiply", 68, 216),
            ("multiply", 123, 216),
            ("затухание", 397, 216),
            ("смешать", 708, 216),
            ("multiply", 72, 368),
            ("освещение", 404, 368),
            ("texture", 708, 368),
            ("канал", 68, 520),
            ("нормаль", 400, 520),
            ("шум", 696, 520),
        ];
        let wanted = if name == "negative" {
            0
        } else {
            expected.len()
        };
        let found = expected
            .iter()
            .take(wanted)
            .filter(|(label, x, y)| {
                words.iter().any(|w| {
                    w.text.to_lowercase() == *label
                        && ((w.x + w.width / 2.) * 1000. - *x as f32).abs() < 18.
                        && ((w.y + w.height / 2.) * 660. - *y as f32).abs() < 12.
                })
            })
            .count();
        println!("{name}: {found}/{wanted} correct regions, {} additional, {elapsed:?}, {} response bytes",
                 words.len() - found, serde_json::to_vec(&words)?.len());
        if wanted == 0 {
            assert!(words.is_empty());
        } else {
            assert!(found >= 12);
            assert_eq!(
                words
                    .iter()
                    .filter(|w| w.text.eq_ignore_ascii_case("multiply"))
                    .count(),
                4
            );
        }
    }
    Ok(())
}
