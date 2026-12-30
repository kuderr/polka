use crate::store::{stored_url, valid_hash, Shared, MB};
use anyhow::{ensure, Context, Result};
use rusqlite::params;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeSet, HashMap, HashSet},
    fs::File,
    io::{self, BufReader, BufWriter, Read, Seek, SeekFrom, Write},
};
use tempfile::NamedTempFile;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

// The format has one exclusive byte limit on both export and import.
// Count encoded JSON, including escapes, while streaming it into the ZIP.
pub(crate) const MAX_CATALOG: u64 = 128 * MB as u64;
const MAX_BLOB: u64 = 128 * MB as u64;
const MAX_ATTACHMENTS: u64 = 16 * 1024 * MB as u64;

// A stored ZIP also contains the catalog, local headers and central directory.
// Reserve 1 GiB for these, even when attachments fill the entire 16 GiB budget.
#[derive(Clone, Copy)]
pub(crate) struct ArchiveLimits {
    attachments: u64,
    container: u64,
}
pub(crate) const LIMITS: ArchiveLimits = ArchiveLimits {
    attachments: MAX_ATTACHMENTS,
    container: MAX_ATTACHMENTS + 1024 * MB as u64,
};

// Folder sync reports validation failures separately from disk I/O errors.
#[derive(Debug)]
pub(crate) struct InvalidMedia(&'static str);
impl std::fmt::Display for InvalidMedia {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.0)
    }
}
impl std::error::Error for InvalidMedia {}

impl ArchiveLimits {
    pub(crate) fn add_attachment(self, total: &mut u64, size: u64) -> Result<()> {
        ensure!(size <= MAX_BLOB, InvalidMedia("Превышен размер файла"));
        *total += size;
        ensure!(
            *total <= self.attachments,
            InvalidMedia("Вложений в архиве больше 16 ГиБ")
        );
        Ok(())
    }

    pub(crate) fn check_container(self, size: u64) -> Result<()> {
        ensure!(size <= self.container, "Архив превышает 17 ГиБ");
        Ok(())
    }
}

// Hash exactly the bytes written. One extra byte detects growth during the
// copy without letting a changed file or a bad archive stream past its limit.
pub(crate) fn copy_and_hash(
    from: impl Read,
    mut to: impl Write,
    length: u64,
) -> io::Result<(u64, String)> {
    let mut input = from.take(length.saturating_add(1));
    let mut digest = Sha256::new();
    let mut buffer = vec![0; 64 * 1024];
    let mut count = 0;
    loop {
        let n = input.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        digest.update(&buffer[..n]);
        to.write_all(&buffer[..n])?;
        count += n as u64;
    }
    Ok((count, format!("{:x}", digest.finalize())))
}

struct CatalogWriter<W> {
    inner: W,
    remaining: u64,
}

impl<W: Write> Write for CatalogWriter<W> {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        if data.len() as u64 >= self.remaining {
            return Err(io::Error::other("Слишком большой каталог"));
        }
        let written = self.inner.write(data)?;
        self.remaining -= written as u64;
        Ok(written)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.inner.flush()
    }
}

fn write_catalog(to: impl Write, state: &impl serde::Serialize, limit: u64) -> Result<()> {
    let mut writer = CatalogWriter {
        inner: BufWriter::with_capacity(64 * 1024, to),
        remaining: limit,
    };
    serde_json::to_writer(&mut writer, state)?;
    writer.flush()?;
    Ok(())
}

fn rows<'a>(v: &'a Value, key: &str) -> Result<&'a Vec<Value>> {
    v[key].as_array().context("Повреждён список в копии")
}
fn i(v: &Value, k: &str) -> Result<i64> {
    v[k].as_i64().context("Неверное число")
}
fn s<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    v[k].as_str().context("Неверное текстовое поле")
}
pub(crate) fn media(v: &Value) -> Result<BTreeSet<String>> {
    let mut keys = BTreeSet::new();
    for row in rows(v, "items")? {
        for k in ["attachment", "cover", "originalCover"] {
            if k == "originalCover" && v["format"] == 1 {
                continue;
            }
            let name = s(row, k)?;
            if !name.is_empty() {
                ensure!(valid_hash(name), "Неверное имя вложения");
                keys.insert(name.to_owned());
            }
        }
    }
    Ok(keys)
}
pub fn backup(app: Shared) -> Result<NamedTempFile> {
    write_zip(
        &app,
        LIMITS,
        |zip| {
            // Stream the rows and collect attachment IDs from the same
            // revision. Release the reader before copying any file contents.
            app.read_archive(|db, rev| {
                write_catalog(zip, &crate::store::archive_catalog(db, rev)?, MAX_CATALOG)?;
                let mut keys = BTreeSet::new();
                visit_media(db, |name| {
                    keys.insert(name.to_owned());
                    Ok(())
                })?;
                Ok(keys)
            })
        },
        |id| Ok(File::open(app.file(id)?)?),
    )
}

pub(crate) fn snapshot_zip(
    app: &Shared,
    state: &Value,
    limits: ArchiveLimits,
    open: impl Fn(&str) -> Result<File>,
) -> Result<NamedTempFile> {
    write_zip(
        app,
        limits,
        |zip| {
            write_catalog(zip, state, MAX_CATALOG)?;
            media(state)
        },
        open,
    )
}

fn write_zip(
    app: &Shared,
    limits: ArchiveLimits,
    catalog: impl FnOnce(&mut ZipWriter<&mut File>) -> Result<BTreeSet<String>>,
    open: impl Fn(&str) -> Result<File>,
) -> Result<NamedTempFile> {
    let mut f = NamedTempFile::new_in(&app.root)?;
    let mut zip = ZipWriter::new(f.as_file_mut());
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    zip.start_file("library.json", opts)?;
    let mut total = 0;
    for name in catalog(&mut zip)? {
        let source = open(&name)?;
        let size = source.metadata()?.len();
        limits.add_attachment(&mut total, size)?;
        zip.start_file(format!("files/{name}"), opts.large_file(true))?;
        let (copied, digest) = copy_and_hash(source, &mut zip, size)?;
        ensure!(
            copied == size && digest == name,
            InvalidMedia("Повреждено вложение")
        );
    }
    let archive = zip.finish()?;
    limits.check_container(archive.metadata()?.len())?;
    archive.rewind()?;
    Ok(f)
}
// Both transports validate and insert the same catalog inside a transaction.
// Only the explicit ZIP restore imports preferences and requires an empty library.
pub(crate) fn insert_catalog(
    tx: &rusqlite::Transaction<'_>,
    state: &Value,
    mut file_size: impl FnMut(&str) -> Result<u64>,
) -> Result<()> {
    let folders = rows(state, "folders")?;
    let placeholder = uuid::Uuid::new_v4().simple().to_string();
    for v in folders {
        ensure!(
            i(v, "id")? > 0 && !s(v, "name")?.trim().is_empty(),
            "Неверная папка"
        );
        tx.execute(
            "INSERT INTO folders(id,name) VALUES(?1,?2)",
            params![i(v, "id")?, format!("{placeholder}_{}", i(v, "id")?)],
        )?;
    }
    for v in folders {
        let id = i(v, "id")?;
        let p = i(v, "parent")?;
        tx.execute(
            "UPDATE folders SET parent=nullif(?,0),name=? WHERE id=?",
            params![p, s(v, "name")?, id],
        )?;
    }
    let parents = folders
        .iter()
        .map(|v| Ok((i(v, "id")?, i(v, "parent")?)))
        .collect::<Result<std::collections::HashMap<_, _>>>()?;
    for start in parents.keys() {
        let mut n = *start;
        let mut visited = HashSet::new();
        while n != 0 {
            ensure!(visited.insert(n), "Цикл в папках");
            n = *parents.get(&n).context("Нет родителя")?
        }
    }
    // Backups list the newest cards first. Inserting in reverse rowid order
    // repeatedly rewrites SQLite pages. Sorting references keeps the original
    // snapshot intact for validation and shelf order.
    let mut items: Vec<_> = rows(state, "items")?.iter().collect();
    items.sort_unstable_by_key(|item| item["id"].as_i64());
    let mut insert_item = tx.prepare(
        "INSERT INTO items(id,folder,kind,title,url,canonical,body,description,filename,
                           attachment,cover,size,state,created,updated,trashed,manual,original_cover)
         VALUES(?1,nullif(?2,0),?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,'ready',?13,?14,?15,?16,?17)",
    )?;
    for v in items {
        let url = s(v, "url")?;
        let kind = s(v, "kind")?;
        ensure!(
            i(v, "id")? > 0
                && matches!(kind, "file" | "link" | "note" | "image")
                && ((kind == "link") == !url.is_empty()),
            "Неверная карточка"
        );
        let original = if state["format"] != 1 {
            s(v, "originalCover")?
        } else {
            ""
        };
        ensure!(
            !s(v, "title")?.trim().is_empty()
                && s(v, "title")?.chars().count() <= 500
                && s(v, "body")?.len() <= MB
                && (0..=3).contains(&i(v, "manual")?),
            "Неверные данные материала"
        );
        if matches!(kind, "file" | "image") {
            let filename = s(v, "filename")?;
            ensure!(
                !filename.is_empty()
                    && !filename.contains(['/', '\\', '\0'])
                    && !s(v, "attachment")?.is_empty()
                    && (1..=MAX_BLOB as i64).contains(&i(v, "size")?),
                "Неверное вложение"
            );
            ensure!(
                file_size(s(v, "attachment")?)? == i(v, "size")? as u64,
                "Не совпадает размер файла"
            );
        }
        let canon = if url.is_empty() {
            String::new()
        } else {
            stored_url(url)?.1
        };
        insert_item.execute(params![
            i(v, "id")?,
            i(v, "folder")?,
            kind,
            s(v, "title")?,
            url,
            canon,
            s(v, "body")?,
            s(v, "description")?,
            s(v, "filename")?,
            s(v, "attachment")?,
            s(v, "cover")?,
            i(v, "size")?,
            i(v, "created")?,
            i(v, "updated")?,
            i(v, "trashed")?,
            i(v, "manual")?,
            original,
        ])?;
    }
    let mut system_plan = false;
    for v in rows(state, "plans")? {
        let id = i(v, "id")?;
        if id == 1 {
            ensure!(!system_plan, "Повторяется основной список");
            system_plan = true;
        }
        if id != 1 {
            ensure!(id > 0, "Неверный список");
            tx.execute("INSERT INTO plans VALUES(?,?)", params![id, s(v, "name")?])?;
        }
    }
    ensure!(system_plan, "В копии нет основного списка");
    let mut positions = HashSet::new();
    for v in rows(state, "steps")? {
        let rank = i(v, "position")?;
        ensure!(
            rank > 0 && positions.insert((i(v, "plan")?, rank)) && matches!(i(v, "done")?, 0 | 1),
            "Повреждён порядок шагов"
        );
        tx.execute(
            "INSERT INTO steps VALUES(?,?,?,?)",
            params![
                i(v, "plan")?,
                i(v, "item")?,
                i(v, "position")?,
                i(v, "done")?
            ],
        )?;
    }
    crate::board::restore(tx, state)
}

pub fn restore<R: Read + Seek>(app: Shared, file: R) -> Result<usize> {
    restore_with_limits(app, file, LIMITS)
}

fn restore_with_limits<R: Read + Seek>(
    app: Shared,
    mut file: R,
    limits: ArchiveLimits,
) -> Result<usize> {
    limits.check_container(file.seek(SeekFrom::End(0))?)?;
    file.rewind()?;
    let mut zip = ZipArchive::new(file).context("Не удалось прочитать ZIP")?;
    let state: Value = {
        let f = zip
            .by_name("library.json")
            .context("В архиве отсутствует library.json")?;
        ensure!(f.size() < MAX_CATALOG, "Слишком большой каталог");
        // serde_json reads individual bytes. Stored ZIP entries expose the
        // underlying file directly, so buffer *after* applying the size cap.
        serde_json::from_reader(BufReader::with_capacity(64 * 1024, f.take(MAX_CATALOG)))?
    };
    ensure!(
        state["format"] == 1 || state["format"] == 2 || state["format"] == 3,
        "Неподдерживаемая версия архива"
    );
    let keys = media(&state)?;
    ensure!(
        zip.len() == keys.len() + 1,
        "Состав архива отличается от каталога"
    );
    let mut db = app.conn()?;
    let tx = db.transaction()?;
    let occupied: bool = tx.query_row(
        "SELECT EXISTS(
            SELECT 1 FROM items
            UNION ALL SELECT 1 FROM folders
            UNION ALL SELECT 1 FROM plans WHERE id!=1
            UNION ALL SELECT 1 FROM boards
            UNION ALL SELECT 1 FROM board_trash
        )",
        [],
        |r| r.get(0),
    )?;
    ensure!(
        !occupied,
        "Восстановление возможно только в пустую библиотеку"
    );
    insert_catalog(&tx, &state, |key| {
        Ok(zip.by_name(&format!("files/{key}"))?.size())
    })?;
    tx.execute(
        "UPDATE prefs SET value=? WHERE name='previews'",
        [state["previews"].as_bool().unwrap_or(false)],
    )?;
    let staged = tempfile::tempdir_in(&app.root)?;
    let mut expanded = 0u64;
    for name in &keys {
        let f = zip.by_name(&format!("files/{name}"))?;
        let expected = f.size();
        limits.add_attachment(&mut expanded, expected)?;
        let output = File::create(staged.path().join(name))?;
        let (copied, digest) = copy_and_hash(f, output, expected)?;
        ensure!(copied == expected && digest == *name, "Повреждено вложение");
    }
    for name in &keys {
        let to = app.file(name)?;
        if to.exists() {
            let size = staged.path().join(name).metadata()?.len();
            let (copied, digest) = copy_and_hash(File::open(&to)?, io::sink(), size)?;
            ensure!(
                copied == size && digest == *name,
                "Повреждён ранее сохранённый файл"
            );
        } else {
            std::fs::rename(staged.path().join(name), to)?;
        }
    }
    tx.commit()?;
    app.changed(&db);
    Ok(rows(&state, "items")?.len())
}

fn visit_media(db: &rusqlite::Connection, mut visit: impl FnMut(&str) -> Result<()>) -> Result<()> {
    // Boards, shelf orders and study lists reference cards by ID. Include
    // trashed cards too, and validate every media reference before deleting.
    let mut query = db.prepare(
        "SELECT attachment, cover, original_cover FROM items
         WHERE attachment IS NOT '' OR cover IS NOT '' OR original_cover IS NOT ''",
    )?;
    let mut rows = query.query([])?;
    while let Some(row) = rows.next()? {
        for column in 0..3 {
            let name = row.get_ref(column)?.as_str()?;
            if !name.is_empty() {
                ensure!(valid_hash(name), "Неверное имя вложения");
                visit(name)?;
            }
        }
    }
    Ok(())
}

pub fn clean_orphans(lib: &Shared) -> Result<()> {
    let db = lib.conn()?;
    let dir = lib.root.join("files");
    let mut files = HashMap::new();
    for entry in std::fs::read_dir(&dir)? {
        let entry = entry?;
        if let Some(name) = entry.file_name().to_str() {
            if valid_hash(name) && entry.file_type()?.is_file() {
                files.insert(name.to_owned(), false);
            }
        }
    }
    if files.is_empty() {
        return Ok(());
    }

    visit_media(&db, |name| {
        *files.get_mut(name).context("Отсутствует вложение")? = true;
        Ok(())
    })?;
    for (name, referenced) in files {
        if !referenced {
            let _ = std::fs::remove_file(dir.join(name));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::{hash, Library};
    use serde_json::json;

    #[test]
    fn cleanup_preserves_card_media_including_trash_and_originals() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let app = Library::open(dir.path().to_path_buf())?;
        app.upload(0, "plan.txt", 0, b"plan", 1)?;
        app.upload(0, "cover.png", 1, include_bytes!("../icons/128x128.png"), 0)?;
        app.upload(0, "old.txt", 0, b"old", 0)?;
        for action in [
            json!({"op":"trash","ids":[2],"trashed":true}),
            json!({"op":"arrange","scope":0,"ids":[1]}),
            json!({"op":"saveBoard","scope":0,"name":"Board","scene":{
                "nodes":[{"id":"a","kind":"card","w":200,"h":120,"item":1}],"edges":[]}}),
        ] {
            app.execute(serde_json::from_value(action)?)?;
        }
        let state = app.archive_snapshot()?;
        let live = media(&state)?;
        assert_eq!(live.len(), 4);
        let file = backup(app.clone())?;
        let mut zip = ZipArchive::new(file.as_file())?;
        assert_eq!(
            serde_json::from_reader::<_, Value>(zip.by_name("library.json")?)?,
            state
        );
        assert_eq!(zip.len(), live.len() + 1);
        for id in &live {
            let mut bytes = vec![];
            zip.by_name(&format!("files/{id}"))?
                .read_to_end(&mut bytes)?;
            assert_eq!(hash(&bytes), *id);
        }
        let orphan = app.file(&app.store(b"orphan")?)?;
        let unrelated = app.root.join("files").join("keep.txt");
        std::fs::write(&unrelated, b"keep")?;
        let folder = app.file(&hash(b"directory"))?;
        std::fs::create_dir(&folder)?;
        clean_orphans(&app)?;
        assert!(!orphan.exists());
        assert!(folder.is_dir() && unrelated.is_file());
        for key in live {
            assert_eq!(hash(&std::fs::read(app.file(&key)?)?), key);
        }
        assert_eq!(app.archive_snapshot()?, state);
        Ok(())
    }

    #[test]
    fn cleanup_checks_all_references_before_removing_any_file() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let app = Library::open(dir.path().to_path_buf())?;
        app.conn()?.execute(
            "INSERT INTO items(kind,title,created,updated,original_cover)
             VALUES ('note','bad',1,1,'bad')",
            [],
        )?;
        // Without any candidate files there is no reason to scan the cards.
        clean_orphans(&app)?;
        let orphan = app.file(&app.store(b"orphan")?)?;
        assert!(clean_orphans(&app).is_err());
        assert!(orphan.is_file());
        app.conn()?
            .execute("UPDATE items SET original_cover='', cover=x'ff'", [])?;
        assert!(clean_orphans(&app).is_err());
        assert!(orphan.is_file());
        app.conn()?.execute(
            "UPDATE items SET cover='', attachment=?",
            [hash(b"missing")],
        )?;
        assert!(clean_orphans(&app).is_err());
        assert!(orphan.is_file());
        Ok(())
    }

    #[test]
    fn stored_zip_can_exceed_the_attachment_limit_by_its_overhead() -> Result<()> {
        let mut total = 0;
        for _ in 0..128 {
            LIMITS.add_attachment(&mut total, MAX_BLOB)?;
        }
        assert_eq!(total, MAX_ATTACHMENTS);
        LIMITS.check_container(total + MAX_CATALOG + 128 * 512)?;
        assert!(LIMITS.add_attachment(&mut total, 1).is_err());
        assert!(LIMITS.check_container(LIMITS.container + 1).is_err());
        Ok(())
    }

    #[test]
    fn full_attachment_budget_leaves_room_for_zip_headers_and_catalog() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let source = Library::open(dir.path().join("source"))?;
        let target = Library::open(dir.path().join("target"))?;
        source.upload(0, "a.bin", 0, b"first", 0)?;
        source.upload(0, "b.bin", 0, b"second", 0)?;
        let mut state = source.archive_snapshot()?;
        // A second reference to the same bytes must not consume any budget.
        state["items"][0]["originalCover"] = json!(hash(b"first"));
        let export = |limits| {
            snapshot_zip(&source, &state, limits, |id| {
                Ok(File::open(source.file(id)?)?)
            })
        };
        let mut limits = ArchiveLimits {
            attachments: 11,
            container: 64 * 1024,
        };
        let size = export(limits)?.as_file().metadata()?.len();
        assert!(size > limits.attachments);
        limits.container = size;
        let mut zip = export(limits)?;
        for too_small in [
            ArchiveLimits {
                attachments: 10,
                ..limits
            },
            ArchiveLimits {
                container: size - 1,
                ..limits
            },
        ] {
            assert!(export(too_small).is_err());
            assert!(restore_with_limits(target.clone(), zip.as_file_mut(), too_small).is_err());
            assert!(media(&target.archive_snapshot()?)?.is_empty());
        }
        assert_eq!(
            restore_with_limits(target.clone(), zip.as_file_mut(), limits)?,
            2
        );
        for data in [b"first".as_slice(), b"second".as_slice()] {
            assert_eq!(std::fs::read(target.file(&hash(data))?)?, data);
        }
        Ok(())
    }

    #[test]
    fn stored_catalog_restores_in_blocks() -> Result<()> {
        struct CountReads(File, usize);
        impl Read for CountReads {
            fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
                self.1 += 1;
                self.0.read(buf)
            }
        }
        impl Seek for CountReads {
            fn seek(&mut self, pos: SeekFrom) -> io::Result<u64> {
                self.0.seek(pos)
            }
        }

        let dir = tempfile::tempdir()?;
        let source = Library::open(dir.path().join("source"))?;
        let target = Library::open(dir.path().join("target"))?;
        let body = "見出し · Ссылка\n".repeat(8192);
        source.execute(serde_json::from_value(json!({
            "op":"add","items":[{"body":body},{"body":"Second note"}]
        }))?)?;
        let zip = backup(source.clone())?;
        let mut reader = CountReads(zip.reopen()?, 0);
        assert_eq!(restore(target.clone(), &mut reader)?, 2);
        // Includes ZIP metadata and seeks. Leave room for different ZIP readers.
        assert!(reader.1 < 512, "{} file reads for two notes", reader.1);
        assert_eq!(
            target.archive_snapshot()?["items"],
            source.archive_snapshot()?["items"]
        );
        Ok(())
    }

    #[test]
    fn restore_deflated_catalog_and_media() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let source = Library::open(dir.path().join("source"))?;
        let target = Library::open(dir.path().join("target"))?;
        let data = "Комната и свет".repeat(256);
        let id = hash(data.as_bytes());
        source.upload(0, "заметка.txt", 0, data.as_bytes(), 0)?;
        let mut archive = ZipWriter::new(io::Cursor::new(Vec::new()));
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        archive.start_file("library.json", opts)?;
        serde_json::to_writer(&mut archive, &source.archive_snapshot()?)?;
        archive.start_file(format!("files/{id}"), opts)?;
        archive.write_all(data.as_bytes())?;
        let file = archive.finish()?;
        assert!(file.get_ref().len() < data.len());
        assert_eq!(restore(target.clone(), file)?, 1);
        assert_eq!(std::fs::read(target.file(&id)?)?, data.as_bytes());
        Ok(())
    }

    #[test]
    fn export_refuses_a_corrupt_local_attachment_of_the_same_size() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let app = Library::open(dir.path().join("library"))?;
        app.upload(0, "a.bin", 0, b"first", 0)?;
        std::fs::write(app.file(&hash(b"first"))?, b"other")?;
        assert_eq!(backup(app).unwrap_err().to_string(), "Повреждено вложение");
        Ok(())
    }

    #[test]
    fn catalog_limit_counts_encoded_bytes_and_is_exclusive() -> Result<()> {
        let state = json!({"name":"Доска\n\"🎨\"","rows":[1,2,3]});
        let compact = serde_json::to_vec(&state)?;
        let bytes = compact.len() as u64;
        assert!(serde_json::to_vec_pretty(&state)?.len() > compact.len() + 1);
        let mut output = Vec::new();
        write_catalog(&mut output, &state, bytes + 1)?;
        assert_eq!(output, compact);
        for bound in [bytes, bytes - 1, 1] {
            let error = write_catalog(io::sink(), &state, bound).unwrap_err();
            assert_eq!(error.to_string(), "Слишком большой каталог");
        }
        Ok(())
    }

    #[test]
    fn catalog_cannot_exceed_the_limit_after_a_buffer_flush() -> Result<()> {
        let state = json!({"body":"a".repeat(70_000),"tail":"🌿"});
        let encoded = serde_json::to_vec(&state)?;
        let bound = encoded.len() as u64;
        let mut partial = Vec::new();
        assert!(write_catalog(&mut partial, &state, bound).is_err());
        assert!(!partial.is_empty() && partial.len() < encoded.len());
        let mut complete = Vec::new();
        write_catalog(&mut complete, &state, bound + 1)?;
        assert_eq!(complete, encoded);
        Ok(())
    }
}
