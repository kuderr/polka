//! Only the local snapshot owner can replace a populated library. This path
//! is deliberately separate from the empty-library HTTP ZIP importer.
mod migration;
mod preview;
mod select;
#[cfg(test)]
mod tests;

pub use migration::migration_backups;
pub(crate) use migration::upgrade;
pub use preview::preview;

use crate::{
    backup, folder_sync,
    store::{archive_catalog, Library, Shared},
};
use anyhow::{ensure, Context, Result};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, fs::File};

fn rows<'a>(state: &'a Value, name: &str) -> &'a [Value] {
    state[name]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
}

fn staging(root: &std::path::Path) -> Result<tempfile::TempDir> {
    let mut builder = tempfile::Builder::new();
    builder.prefix(".polka-recovery-");
    #[cfg(unix)]
    {
        use std::{fs::Permissions, os::unix::fs::PermissionsExt};
        builder.permissions(Permissions::from_mode(0o700));
    }
    Ok(builder.tempdir_in(root)?)
}

// Compare the entire catalog after a real import. Only local request queues,
// device preferences and the wire representation of defaults may differ.
fn verify_contents(db: &Connection, expected: &Value) -> Result<()> {
    ensure!(
        !db.prepare("PRAGMA foreign_key_check")?.exists([])?,
        "damaged"
    );
    let mut actual = serde_json::to_value(archive_catalog(
        db,
        expected["rev"].as_u64().context("damaged")?,
    )?)?;
    actual["previews"] = json!(expected["previews"].as_bool().context("damaged")?);
    for (saved, restored) in rows(expected, "items")
        .iter()
        .zip(actual["items"].as_array_mut().context("damaged")?)
    {
        if matches!(saved["state"].as_str(), Some("pending" | "fetching"))
            && saved["kind"] == "link"
            && matches!(restored["state"].as_str(), Some("ready" | "pending"))
        {
            restored["state"] = saved["state"].clone();
        }
    }
    for key in ["boards", "trashedBoards"] {
        if let Some(boards) = actual.get_mut(key).and_then(Value::as_array_mut) {
            for (saved, restored) in rows(expected, key).iter().zip(boards) {
                if saved["scene"] != restored["scene"] {
                    ensure!(
                        crate::board::Scene::deserialize(&saved["scene"])?
                            == crate::board::Scene::deserialize(&restored["scene"])?,
                        "damaged"
                    );
                    restored["scene"] = saved["scene"].clone();
                }
            }
        }
    }
    ensure!(&actual == expected, "damaged");
    Ok(())
}

/// A snapshot is usable only if the current reader can insert every row,
/// reconstruct all relationships and export the same data. The caller hashes
/// the actual media bytes, since unchanged files may already have been read.
pub fn validate(state: &Value, sizes: &BTreeMap<String, u64>) -> Result<()> {
    backup::check_format(state)?;
    backup::write_catalog(std::io::sink(), state, backup::MAX_CATALOG)?;
    let names = backup::media(state)?;
    ensure!(names.iter().eq(sizes.keys()), "damaged");
    let mut total = 0;
    for &bytes in sizes.values() {
        backup::LIMITS.add_attachment(&mut total, bytes)?;
    }
    let mut scratch = Connection::open_in_memory()?;
    Library::prepare_schema(&mut scratch, 0)?;
    let tx = scratch.transaction()?;
    backup::insert_catalog(&tx, state, |name| {
        sizes.get(name).copied().context("damaged")
    })?;
    tx.commit()?;
    verify_contents(&scratch, state)
}

// A digest binds confirmation to both sides of the comparison. A restart,
// another save or a different catalog at the same path invalidates it.
fn revision(token: &(String, u64), state: &Value) -> Result<String> {
    let mut sha = Sha256::new();
    backup::write_catalog(&mut sha, &(token, state), backup::MAX_CATALOG + 256)?;
    Ok(format!("{:x}", sha.finalize()))
}

#[derive(Deserialize, Serialize, PartialEq, Eq, Clone, Copy)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Card,
    Board,
    Library,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Confirmation {
    revision: String,
    kind: Kind,
    #[serde(default)]
    id: i64,
    confirm: bool,
}

fn check_current(lib: &Shared, db: &Connection, token: &(String, u64)) -> Result<()> {
    ensure!(lib.sync_token() == *token, "stale");
    ensure!(!folder_sync::connected(db)?, "sync_active");
    Ok(())
}

/// The snapshot manager holds its own storage lease for this call. No database
/// lock is held during external disk I/O or creation of the rollback point.
pub fn restore(
    lib: &Shared,
    state: &Value,
    open: impl Fn(&str) -> Result<File>,
    options: Value,
    checkpoint: impl FnOnce() -> Result<String>,
) -> Result<Value> {
    let choice: Confirmation = serde_json::from_value(options).context("invalid")?;
    let replace = choice.kind == Kind::Library;
    ensure!(
        choice.confirm
            && if replace {
                choice.id == 0
            } else {
                backup::valid_id(choice.id)
            },
        "invalid"
    );
    let token = lib.sync_token();
    ensure!(revision(&token, state)? == choice.revision, "stale");
    check_current(lib, &*lib.conn()?, &token)?;
    let selection = select::Selection::new(state, choice.kind, choice.id)?;
    let staged = staging(&lib.root)?;
    let mut staged_keys = Vec::new();
    let mut sizes = BTreeMap::new();
    let mut total = 0;
    for name in backup::media(state).context("damaged")? {
        let file = open(&name)?;
        let size = file.metadata()?.len();
        backup::LIMITS
            .add_attachment(&mut total, size)
            .context("damaged")?;
        if selection.media.contains(&name) {
            let (copied, digest) = match lib.file(&name)?.symlink_metadata() {
                Ok(metadata) => {
                    ensure!(metadata.is_file() && metadata.len() == size, "damaged");
                    backup::copy_and_hash(file, std::io::sink(), size)?
                }
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                    let output = File::create_new(staged.path().join(&name))?;
                    let check = backup::copy_and_hash(file, &output, size)?;
                    output.sync_all()?;
                    staged_keys.push(name.clone());
                    check
                }
                Err(error) => return Err(error.into()),
            };
            ensure!(copied == size && digest == name, "damaged");
        }
        sizes.insert(name, size);
    }
    validate(state, &sizes).context("damaged")?;
    let mut result = json!({"kind":choice.kind, "id":0});
    if replace {
        check_current(lib, &*lib.conn()?, &token)?;
        let id = checkpoint()?;
        ensure!(!id.is_empty(), "damaged");
        result["checkpoint"] = json!(id);
    }

    let mut db = lib.conn()?;
    let tx = db.transaction()?;
    check_current(lib, &tx, &token)?;
    if replace {
        folder_sync::replace_contents(&tx, state, &sizes)?;
        verify_contents(&tx, state).context("damaged")?;
    } else {
        result["id"] = json!(selection.copy(&tx, state)?);
    }
    backup::install_media_checked(
        lib,
        staged.path(),
        &selection.media,
        |key| sizes.get(key).copied().context("damaged"),
        || {
            // The input stream was hashed before the rollback point was
            // created. Reopen new files in their final location while the
            // transaction and the file rollback guard still own them.
            for key in &staged_keys {
                let path = lib.file(key)?;
                let expected = sizes.get(key).copied().context("damaged")?;
                ensure!(path.symlink_metadata()?.is_file(), "damaged");
                let (copied, digest) =
                    backup::copy_and_hash(File::open(path)?, std::io::sink(), expected)?;
                ensure!(copied == expected && digest == *key, "damaged");
            }
            #[cfg(unix)]
            if !staged_keys.is_empty() {
                File::open(lib.root.join("files"))?.sync_all()?;
            }
            Ok(tx.commit()?)
        },
    )?;
    if replace {
        lib.replaced(&db);
    } else {
        lib.changed(&db);
    }
    Ok(result)
}
