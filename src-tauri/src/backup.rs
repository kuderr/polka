use crate::store::{hash, snapshot, stored_url, valid_hash, Shared, MB};
use anyhow::{ensure, Context, Result};
use rusqlite::params;
use serde_json::Value;
use std::{
    collections::{BTreeSet, HashSet},
    fs::File,
    io::{self, BufWriter, Read, Seek, Write},
};
use tempfile::NamedTempFile;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

// The format has one exclusive byte limit on both export and import.
// Count encoded JSON, including escapes, while streaming it into the ZIP.
pub(crate) const MAX_CATALOG: u64 = 128 * MB as u64;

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

fn write_catalog(to: impl Write, state: &Value, limit: u64) -> Result<()> {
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
    let state = app.archive_snapshot()?;
    snapshot_zip(&app, &state)
}

pub(crate) fn snapshot_zip(app: &Shared, state: &Value) -> Result<NamedTempFile> {
    let mut f = NamedTempFile::new_in(&app.root)?;
    let mut zip = ZipWriter::new(f.as_file_mut());
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    zip.start_file("library.json", opts)?;
    write_catalog(&mut zip, state, MAX_CATALOG)?;
    for name in media(state)? {
        zip.start_file(format!("files/{name}"), opts.large_file(true))?;
        std::io::copy(&mut File::open(app.file(&name)?)?, &mut zip)?;
    }
    zip.finish()?.rewind()?;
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
    for v in rows(state, "items")? {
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
                    && (1..=(128 * MB) as i64).contains(&i(v, "size")?),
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
        tx.execute("INSERT INTO items(id,folder,kind,title,url,canonical,body,description,filename,attachment,cover,size,state,created,updated,trashed,manual,original_cover)
        VALUES(?1,nullif(?2,0),?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,'ready',?13,?14,?15,?16,?17)",params![i(v,"id")?,i(v,"folder")?,kind,s(v,"title")?,url,canon,s(v,"body")?,s(v,"description")?,s(v,"filename")?,s(v,"attachment")?,s(v,"cover")?,i(v,"size")?,i(v,"created")?,i(v,"updated")?,i(v,"trashed")?,i(v,"manual")?,original])?;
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
    let mut zip = ZipArchive::new(file).context("Не удалось прочитать ZIP")?;
    let state: Value = {
        let f = zip
            .by_name("library.json")
            .context("В архиве отсутствует library.json")?;
        ensure!(f.size() < MAX_CATALOG, "Слишком большой каталог");
        serde_json::from_reader(f.take(MAX_CATALOG))?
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
    ensure!(!tx.query_row("SELECT EXISTS(SELECT 1 FROM items UNION ALL SELECT 1 FROM folders UNION ALL SELECT 1 FROM plans WHERE id!=1 UNION ALL SELECT 1 FROM boards)",[],|r|r.get::<_,bool>(0))?,"Восстановление возможно только в пустую библиотеку");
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
        ensure!(f.size() <= 128 * MB as u64, "Превышен размер файла");
        expanded += f.size();
        ensure!(
            expanded <= 16 * 1024 * 1024 * 1024,
            "Вложений в архиве больше 16 ГБ"
        );
        let expected = f.size();
        let mut b = Vec::new();
        f.take((128 * MB + 1) as u64).read_to_end(&mut b)?;
        ensure!(
            b.len() as u64 == expected && hash(&b) == *name,
            "Повреждено вложение"
        );
        std::fs::write(staged.path().join(name), &b)?;
    }
    for name in &keys {
        let to = app.file(name)?;
        if to.exists() {
            ensure!(
                hash(&std::fs::read(&to)?) == *name,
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
pub fn clean_orphans(lib: &Shared) -> Result<()> {
    let db = lib.conn()?;
    let live = media(&snapshot(&db, 0)?)?;
    for entry in std::fs::read_dir(lib.root.join("files"))?.flatten() {
        if let Some(k) = entry.file_name().to_str() {
            if valid_hash(k) && !live.contains(k) && entry.file_type()?.is_file() {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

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
