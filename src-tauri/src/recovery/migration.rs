//! Protected, self-contained ZIPs stay in the local profile outside the
//! scheduled backup store. Retention and disconnection never delete them.
use super::verify_contents;
use crate::{
    backup,
    store::{archive_catalog, Library, Shared, MB},
};
use anyhow::{ensure, Context, Result};
use rusqlite::{
    backup::{Backup, StepResult},
    Connection, OpenFlags,
};
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    path::Path,
};

const DIRECTORY: &str = "before-upgrade";
const PREFIX: &str = "Polka-1.4.0-";

pub fn migration_backups(lib: &Shared) -> Result<Value> {
    let dir = lib.root.join(DIRECTORY);
    match dir.symlink_metadata() {
        Ok(meta) => ensure!(meta.is_dir(), "io"),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(json!([])),
        Err(err) => return Err(err.into()),
    }
    let mut list = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if !entry.file_type()?.is_file()
            || !name
                .strip_prefix(PREFIX)
                .and_then(|v| v.strip_suffix(".zip"))
                .is_some_and(|id| uuid::Uuid::try_parse(id).is_ok())
        {
            continue;
        }
        let info = entry.metadata()?;
        let created = info
            .modified()?
            .duration_since(std::time::UNIX_EPOCH)?
            .as_millis() as u64;
        list.push(json!({"name":name, "version":"1.4.0","bytes":info.len(),"created":created,"path":entry.path()}));
    }
    list.sort_unstable_by_key(|row| std::cmp::Reverse(row["created"].as_u64()));
    Ok(Value::Array(list))
}

const INVALID: &str = "Не удалось проверить резервную копию перед обновлением";

// Read the *old* database, including committed WAL pages. Supply absent
// fields in memory on a disposable read-only connection so the shared ZIP
// projection can be used without ever updating the source schema.
fn previous(root: &Path, version: i64) -> Result<Value> {
    let source =
        Connection::open_with_flags(root.join("polka.sqlite"), OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    source.execute_batch("PRAGMA temp_store=MEMORY;")?;
    let exists = |name| -> Result<bool> {
        Ok(source
            .prepare("SELECT 1 FROM sqlite_schema WHERE name=? AND type='table'")?
            .exists([name])?)
    };
    for (name, columns) in [
        ("boards", "id,scope,name,version,scene"),
        ("board_done", "board,item"),
        ("board_trash", "id,scope,name,version,scene,done"),
        ("shelf_order", "scope,version,ids"),
        ("tags", "id,name,color,trashed"),
        ("folder_trash", "id"),
        ("study_list_trash", "id"),
        ("steps", "plan,item,position,done"),
    ] {
        if !exists(name)? {
            source.execute_batch(&format!("CREATE TEMP TABLE {name}({columns});"))?;
        }
    }
    if !exists("plans")? {
        source.execute_batch(
            "CREATE TEMP TABLE plans(id,name); INSERT INTO plans VALUES(1,'На сегодня');",
        )?;
    } else if !source
        .prepare("SELECT 1 FROM plans WHERE id=1")?
        .exists([])?
    {
        source.execute_batch(
            "CREATE TEMP VIEW plans AS SELECT * FROM main.plans UNION ALL SELECT 1,'На сегодня';",
        )?;
    }
    if !exists("prefs")?
        || !source
            .prepare("SELECT 1 FROM prefs WHERE name='previews'")?
            .exists([])?
    {
        source.execute_batch("CREATE TEMP VIEW prefs AS SELECT 'previews' AS name,1 AS value;")?;
    }
    if version < 2 {
        source.execute_batch(
            "CREATE TEMP VIEW items AS SELECT *,'' AS original_cover FROM main.items;",
        )?;
    }
    let catalog = archive_catalog(&source, 0)?;
    // Bound the old projection before materializing its contents.
    let mut buffer = Vec::new();
    backup::write_catalog(&mut buffer, &catalog, backup::MAX_CATALOG)?;
    Ok(serde_json::from_slice(&buffer)?)
}

fn source_file(root: &Path, hash: &str) -> Result<File> {
    let path = root.join("files").join(hash);
    ensure!(path.symlink_metadata()?.is_file(), INVALID);
    Ok(File::open(path)?)
}

fn space_required(db: &Connection, root: &Path, state: &Value) -> Result<u64> {
    let db_bytes: i64 = db.query_row(
        "SELECT page_size * page_count FROM pragma_page_size(), pragma_page_count()",
        [],
        |r| r.get(0),
    )?;
    let mut files = 0;
    for name in backup::media(state)? {
        let file = source_file(root, &name)?;
        backup::LIMITS.add_attachment(&mut files, file.metadata()?.len())?;
    }
    // A standalone ZIP and a restored set of files coexist. Leave room for
    // the trial database, indexes, SQLite journals and the final transaction.
    Ok(files * 2 + u64::try_from(db_bytes)?.saturating_mul(5) + 8 * MB as u64)
}

fn copy_database(from: &Connection, to: &mut Connection) -> Result<()> {
    // SQLite owns the destination transaction. A failed or interrupted copy
    // rolls back in full. Never swap a live main file behind a WAL.
    let transfer = Backup::new(from, to)?;
    ensure!(
        matches!(transfer.step(-1)?, StepResult::Done),
        "Библиотека занята"
    );
    Ok(())
}

fn protect(root: &Path, work: &Path, version: i64, state: &mut Value) -> Result<()> {
    let current_format = state["format"].take();
    // Polka 1.4 wrote precise coordinates in v3. Preserve their original
    // numerical values here, while normal exports continue to require v4.
    state["format"] = json!(version);
    backup::check_format(state)?;
    ensure!(state.get("trashedBoards").is_none(), INVALID);
    let zip = backup::catalog_zip(work, state, backup::LIMITS, |name| source_file(root, name))?;
    zip.as_file().sync_all()?;
    state["format"] = current_format;
    {
        let trial = Library::open(work.join("restore"))?;
        backup::restore(trial.clone(), zip.reopen()?)?;
        let db = trial.conn()?;
        ensure!(state["previews"] == crate::store::previews(&db)?, INVALID);
        verify_contents(&db, state)?;
    }
    let dir = root.join(DIRECTORY);
    match fs::create_dir(&dir) {
        Ok(()) => {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(&dir, fs::Permissions::from_mode(0o700))?;
                File::open(root)?.sync_all()?;
            }
        }
        Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {
            ensure!(dir.symlink_metadata()?.is_dir(), INVALID);
        }
        Err(err) => return Err(err.into()),
    }
    let path = dir.join(format!("{PREFIX}{}.zip", uuid::Uuid::new_v4().simple()));
    zip.persist_noclobber(path)?.sync_all()?;
    #[cfg(unix)]
    File::open(dir)?.sync_all()?;
    Ok(())
}

pub(crate) fn upgrade(db: &mut Connection, root: &Path, version: i64) -> Result<()> {
    upgrade_with_space(db, root, version, fs2::available_space(root)?)
}

pub(super) fn upgrade_with_space(
    db: &mut Connection,
    root: &Path,
    version: i64,
    available: u64,
) -> Result<()> {
    let revision =
        |db: &Connection| db.pragma_query_value(None, "data_version", |r| r.get::<_, i64>(0));
    let before = revision(db)?;
    let mut state = previous(root, version).context(INVALID)?;
    let required = space_required(db, root, &state)?;
    ensure!(
        available >= required,
        "Для безопасного обновления Polka нужно не менее {} МиБ свободного места",
        required.div_ceil(MB as u64)
    );
    let temp = super::staging(root)?;
    protect(root, temp.path(), version, &mut state).context(INVALID)?;

    let mut trial = Connection::open(temp.path().join("candidate.sqlite"))?;
    copy_database(db, &mut trial)?;
    // v3 introduced a derived index for the boards that use a card.
    // Rebuild it from the saved scenes even if an old writer left stale rows.
    if version == 3 {
        trial.execute_batch("DROP TABLE IF EXISTS board_cards;")?;
    }
    Library::prepare_schema(&mut trial, version)?;
    ensure!(
        trial.query_row("PRAGMA quick_check", [], |r| r.get::<_, String>(0))? == "ok",
        INVALID
    );
    ensure!(
        state["previews"] == crate::store::previews(&trial)?,
        INVALID
    );
    verify_contents(&trial, &state).context(INVALID)?;
    ensure!(
        revision(db)? == before,
        "Библиотека изменилась во время обновления"
    );
    db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;")?;
    copy_database(&trial, db)?;
    Ok(())
}
