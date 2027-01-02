//! Unpacked .polka projects. The desktop picker supplies paths, never the web API.
//! Git can track this tree without carrying a database, credentials or export state.
use super::{
    digest, read_entries, valid_path, Checked, Checksums, Failure, Prepared, MAX_BYTES,
    MAX_ENTRIES, MAX_ENTRY_BYTES,
};
use crate::{
    backup,
    managed_dir::{selected, Dir},
    store::{self, Shared},
};
use anyhow::{ensure, Context, Result};
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
};
use tempfile::{Builder, NamedTempFile};

#[cfg(test)]
#[path = "folder_tests.rs"]
mod tests;

pub const NAME: &str = "Polka Export";
pub const MODIFIED: &str =
    "В папке Polka Export есть другие файлы или изменения. Выбери другую папку.";

// Keep at most four directory handles open, even when importing 10,000 cards.
// Only the exact same names accepted by the portable archive reader are opened.
struct Tree {
    root: Dir,
    parts: BTreeMap<String, Dir>,
    names: Vec<String>,
}

impl Tree {
    fn scan(root: Dir, importing: bool) -> Result<Self> {
        let mut names = Vec::new();
        let mut parts = BTreeMap::new();
        for entry in fs::read_dir(&root.path)? {
            let name = entry?
                .file_name()
                .into_string()
                .map_err(|_| Failure::Invalid)?;
            match name.as_str() {
                "manifest.json" => names.push(name),
                // Never traverse repository internals, even when the import
                // directory is itself the root of a Git checkout.
                ".git" | ".gitignore" | ".gitattributes" if importing => continue,
                ".DS_Store" if importing => continue,
                "boards" | "cards" | "files" => {
                    let dir = root.child(&name, false)?;
                    let start = names.len();
                    for entry in fs::read_dir(&dir.path)? {
                        let file = entry?
                            .file_name()
                            .into_string()
                            .map_err(|_| Failure::Invalid)?;
                        if importing && file == ".DS_Store" {
                            continue;
                        }
                        let path = format!("{name}/{file}");
                        ensure!(valid_path(&path), Failure::Invalid);
                        ensure!(names.len() < MAX_ENTRIES, Failure::Size);
                        names.push(path);
                    }
                    // A previous export never contains an empty subdirectory.
                    ensure!(importing || names.len() > start, Failure::Invalid);
                    dir.check()?;
                    parts.insert(name, dir);
                }
                _ => return Err(Failure::Invalid.into()),
            }
        }
        ensure!(names.len() <= MAX_ENTRIES, Failure::Size);
        ensure!(names.iter().any(|n| n == "manifest.json"), Failure::Invalid);
        root.check()?;
        names.sort_unstable();
        Ok(Self { root, parts, names })
    }

    fn entries(&self) -> impl Iterator<Item = Result<(String, u64, File)>> + '_ {
        self.names.iter().map(|name| {
            let (dir, basename) = match name.split_once('/') {
                Some((prefix, file)) => (&self.parts[prefix], file),
                None => (&self.root, name.as_str()),
            };
            let file = dir.file(basename)?;
            let len = file.metadata()?.len();
            ensure!(len <= MAX_ENTRY_BYTES, Failure::Size);
            Ok((name.clone(), len, file))
        })
    }

    fn fingerprint(&self) -> Result<String> {
        let mut remaining = MAX_BYTES;
        let mut hashes = Checksums::new();
        for entry in self.entries() {
            let (path, len, file) = entry?;
            remaining = remaining.checked_sub(len).context(Failure::Size)?;
            let (size, hash) = backup::copy_and_hash(file, io::sink(), len)?;
            ensure!(len == size, Failure::Changed);
            hashes.insert(path, hash);
        }
        digest(&hashes)
    }
}

fn location(library: &Path, chosen: &Path) -> Result<PathBuf> {
    let path = selected(chosen)?;
    ensure!(!path.starts_with(library.canonicalize()?), Failure::Invalid);
    for parent in path.ancestors() {
        let name = parent.file_name().unwrap_or_default().to_string_lossy();
        ensure!(
            !name.eq_ignore_ascii_case(".git")
                && !name.eq_ignore_ascii_case("Polka Backups")
                && !(parent.join("objects").is_dir() && parent.join("heads").is_dir())
                && !parent.join("library.polka").is_file(),
            Failure::Invalid
        );
    }
    Ok(path)
}

pub fn inspect(app: &Shared, folder: &Path) -> Result<Checked> {
    let dir = Dir::open(&location(&app.root, folder)?)?;
    let tree = Tree::scan(dir, true)?;
    let checked = read_entries(app, tree.entries())?;
    tree.root.check()?;
    Ok(checked)
}

fn write_entry(root: &Dir, name: &str, size: u64, contents: &mut dyn Read) -> Result<()> {
    ensure!(
        valid_path(name) && size <= MAX_ENTRY_BYTES,
        Failure::Invalid
    );
    let part;
    let (dir, filename) = match name.split_once('/') {
        Some((prefix, file)) => {
            part = root.child(prefix, true)?;
            (&part, file)
        }
        None => (root, name),
    };
    dir.publish(
        filename,
        |out| {
            let count = io::copy(&mut contents.take(size + 1), out)?;
            ensure!(count == size, Failure::Changed);
            Ok(())
        },
        |_| Ok(()),
    )
}

// The previous directory is kept until the new one is in place. Never recursively
// delete a directory unless it still matches what this installation wrote.
fn install(parent: &Dir, stage: &str, replace: bool) -> Result<()> {
    if !replace {
        return parent.rename_new(stage, NAME);
    }
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    {
        parent.exchange(stage, NAME)
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    {
        // Windows cannot exchange directories. Roll back a failed second rename.
        let old = format!("{stage}.previous");
        parent.rename_new(NAME, &old)?;
        if let Err(error) = parent.rename_new(stage, NAME) {
            parent.rename_new(&old, NAME)?;
            return Err(error);
        }
        parent.rename_new(&old, stage)
    }
}

fn current(path: &Path) -> Result<String> {
    Tree::scan(Dir::open(path)?, false)?.fingerprint()
}

fn publish(
    library: &Path,
    parent: &Path,
    expected: &str,
    confirm: impl FnOnce(&Path) -> bool,
    write: impl FnOnce(&Dir) -> Result<()>,
) -> Result<Option<PathBuf>> {
    let base = location(library, parent)?;
    // Choosing an existing export as the parent would quietly nest projects.
    ensure!(
        !base.join("manifest.json").is_file() || !base.join("cards").is_dir(),
        Failure::Invalid
    );
    let parent = Dir::open(&base)?;
    let target = base.join(NAME);
    let local = library.canonicalize()?;
    ensure!(!local.starts_with(&target), Failure::Invalid);
    let receipts = Dir::open(&local)?.child("export-receipts", true)?;
    let key = store::hash(target.as_os_str().as_encoded_bytes());
    let previous = match target.symlink_metadata() {
        Err(err) if err.kind() == io::ErrorKind::NotFound => None,
        Err(err) => return Err(err.into()),
        Ok(_) => {
            let old = receipts.bytes(&key, 64).context(MODIFIED)?;
            let old = String::from_utf8(old).context(MODIFIED)?;
            ensure!(current(&target).context(MODIFIED)? == old, MODIFIED);
            if old == expected {
                return Ok(Some(target));
            }
            if !confirm(&target) {
                return Ok(None);
            }
            Some(old)
        }
    };
    parent.check()?;
    let scratch = Builder::new().prefix(".polka-export-").tempdir_in(&base)?;
    {
        let staged = Dir::open(scratch.path())?;
        write(&staged)?;
        staged.check()?;
    }
    ensure!(current(scratch.path())? == expected, Failure::Changed);
    let mut receipt = NamedTempFile::new_in(&receipts.path)?;
    receipt.write_all(expected.as_bytes())?;
    receipt.as_file().sync_all()?;
    receipts.check()?;
    parent.check()?;
    if let Some(old) = &previous {
        ensure!(current(&target).context(MODIFIED)? == *old, MODIFIED);
    }
    let stage = scratch.keep();
    let name = stage
        .file_name()
        .and_then(|s| s.to_str())
        .context(Failure::Invalid)?;
    if let Err(e) = install(&parent, name, previous.is_some()) {
        if parent.check().is_ok() && current(&stage).as_deref().ok() == Some(expected) {
            let _ = fs::remove_dir_all(&stage);
        }
        return Err(e);
    }
    parent.check()?;
    if let Some(old) = previous {
        ensure!(current(&stage).context(MODIFIED)? == old, MODIFIED);
        fs::remove_dir_all(&stage)?;
    }
    receipts.check()?;
    receipt.persist(receipts.path.join(key))?;
    Ok(Some(target))
}

pub fn save(
    app: &Shared,
    parent: &Path,
    prepared: &Prepared,
    confirm: impl FnOnce(&Path) -> bool,
) -> Result<Option<PathBuf>> {
    let expected = prepared.summary["digest"]
        .as_str()
        .context(Failure::Invalid)?;
    publish(&app.root, parent, expected, confirm, |dir| {
        prepared.visit_files(|name, size, bytes| write_entry(dir, name, size, bytes))
    })
}
