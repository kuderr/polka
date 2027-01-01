//! Files in the shared folder are untrusted. Only read fixed, single-component
//! names. The database, credentials and conflict archives always stay local.
use super::{
    verified::{self, Scope, Stamp},
    Catalog, Head, Heads, MAX_CATALOG,
};
use crate::backup::{self, LIMITS};
use crate::store::{hash, valid_hash, Shared};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs::{self, File, Metadata};
use std::io::{BufRead, BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tempfile::NamedTempFile;

const MAX_HEADER: u64 = 64 * 1024;
const MAX_DEVICES: usize = 256;

pub(super) fn uuid() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

fn identifier(s: &str) -> bool {
    s.len() == 32
        && s.bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}

fn metadata(path: &Path) -> Result<Option<Metadata>> {
    let m = match path.symlink_metadata() {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    check_metadata(path, &m)?;
    Ok(Some(m))
}

fn check_metadata(_path: &Path, m: &Metadata) -> Result<()> {
    ensure!(!m.is_symlink(), "invalid_folder");
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // A cloud placeholder can also be a reparse point. Junctions redirect
        // paths and are never accepted, even when their target is a directory.
        let flags = m.file_attributes();
        if flags & 0x400 != 0 && fs::read_link(_path).is_ok() {
            anyhow::bail!("invalid_folder")
        }
        if flags & (0x1000 | 0x40000 | 0x400000) != 0 {
            anyhow::bail!("waiting")
        }
    }
    Ok(())
}

fn directory(path: &Path) -> Result<()> {
    ensure!(
        metadata(path)?.context("folder_missing")?.is_dir(),
        "invalid_folder"
    );
    Ok(())
}

fn file(path: &Path) -> Result<File> {
    ensure!(
        metadata(path)?.context("waiting")?.is_file(),
        "invalid_folder"
    );
    File::open(path).context("waiting")
}

fn make_dir(path: &Path) -> Result<()> {
    let builder = &mut fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(path)?;
    Ok(())
}

fn temp(dir: &Path) -> Result<NamedTempFile> {
    directory(dir)?;
    Ok(tempfile::Builder::new()
        .prefix(".polka-")
        .suffix(".tmp")
        .tempfile_in(dir)?)
}

// Do not permit another process to write the staged object while we
// install it. Sharing deletes allows the atomic rename on Windows.
#[cfg(windows)]
fn stage_object(dir: &Path) -> Result<NamedTempFile> {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::{FILE_SHARE_DELETE, FILE_SHARE_READ};
    directory(dir)?;
    Ok(tempfile::Builder::new()
        .prefix(".polka-")
        .suffix(".tmp")
        .make_in(dir, |path| {
            fs::OpenOptions::new()
                .read(true)
                .write(true)
                .create_new(true)
                .share_mode(FILE_SHARE_READ | FILE_SHARE_DELETE)
                .open(path)
        })?)
}

#[cfg(not(windows))]
use self::temp as stage_object;

fn marker(id: &str) -> String {
    format!("Polka folder 1\n{id}\n")
}

pub(super) struct Folder {
    root: PathBuf,
    pub(super) collection: String,
}

impl Folder {
    pub(super) fn proof(&self) -> String {
        hash(format!("{}\n{}", self.collection, self.root.to_string_lossy()).as_bytes())
    }

    pub(super) fn open(lib: &Shared, path: &Path, create: bool) -> Result<Self> {
        ensure!(path.is_absolute(), "invalid_folder");
        directory(path)?;
        let base = path.canonicalize()?;
        let local = lib.root.canonicalize()?;
        let root = base.join("Polka");
        ensure!(
            !root.starts_with(&local) && !local.starts_with(&root),
            "invalid_folder"
        );
        if create {
            // A second device should select the same parent, never a nested
            // collection under a previously selected Polka directory.
            let nested = base.ends_with("heads") || base.ends_with("objects");
            for parent in base.ancestors().take(if nested { 2 } else { 1 }) {
                if parent.join("heads").is_dir() && parent.join("objects").is_dir() {
                    ensure!(
                        !fs::read_dir(parent)?
                            .flatten()
                            .any(|e| e.file_name().to_string_lossy().starts_with("collection-")),
                        "invalid_folder"
                    );
                }
            }
        }
        let fresh = create && metadata(&root)?.is_none();
        if fresh {
            // Reserve a new subdirectory only on explicit Connect. An existing
            // foreign, incomplete or unmounted folder is never re-initialized.
            make_dir(&root)?;
            make_dir(&root.join("heads"))?;
            make_dir(&root.join("objects"))?;
            let folder = Self {
                root: root.clone(),
                collection: uuid(),
            };
            super::Profile::reserve(lib, folder.proof())?;
            let id = folder.collection;
            let mut f = temp(&root)?;
            f.write_all(marker(&id).as_bytes())?;
            f.as_file().sync_all()?;
            f.persist_noclobber(root.join(format!("collection-{id}.polka")))?;
        }
        directory(&root)?;
        let collection = Self::collection(&root, create)?;
        let folder = Self { root, collection };
        directory(&folder.root.join("heads"))?;
        directory(&folder.root.join("objects"))?;
        Ok(folder)
    }

    fn collection(root: &Path, create: bool) -> Result<String> {
        let mut collection = None;
        for entry in fs::read_dir(root)? {
            let item = entry?;
            let name = item.file_name();
            let name = name.to_string_lossy();
            if let Some(raw) = name.strip_prefix("collection-") {
                let id = raw.strip_suffix(".polka").context("invalid_folder")?;
                ensure!(identifier(id) && collection.is_none(), "invalid_folder");
                let mut value = String::new();
                file(&item.path())?.take(256).read_to_string(&mut value)?;
                ensure!(value == marker(id), "damaged");
                collection = Some(id.to_owned());
            }
        }
        collection.context(if create {
            "invalid_folder"
        } else {
            "folder_missing"
        })
    }

    fn head_path(&self, device: &str) -> PathBuf {
        self.root.join("heads").join(format!("{device}.polka"))
    }

    fn check_collection(&self) -> Result<()> {
        directory(&self.root)?;
        ensure!(
            Self::collection(&self.root, false)? == self.collection,
            "invalid_folder"
        );
        Ok(())
    }

    pub(super) fn heads(&self) -> Result<Heads> {
        self.check_collection()?;
        let dir = self.root.join("heads");
        directory(&dir)?;
        let mut headers = BTreeMap::new();
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let name = entry.file_name();
            let name = name.to_string_lossy();
            let Some(device) = name.strip_suffix(".polka") else {
                continue;
            };
            ensure!(identifier(device) && headers.len() < MAX_DEVICES, "damaged");
            let (head, _) = self.read_head(device)?;
            headers.insert(device.to_owned(), head);
        }
        Ok(headers)
    }

    fn read_head(&self, device: &str) -> Result<(Head, BufReader<File>)> {
        ensure!(identifier(device), "damaged");
        directory(&self.root.join("heads"))?;
        let mut f = BufReader::new(file(&self.head_path(device))?);
        let mut line = Vec::new();
        (&mut f).take(MAX_HEADER).read_until(b'\n', &mut line)?;
        ensure!(line.last() == Some(&b'\n'), "damaged");
        let h: Header = serde_json::from_slice(&line).context("damaged")?;
        let head = h.head;
        ensure!(
            h.checksum == hash(&serde_json::to_vec(&head)?)
                && head.format != 0
                && head.collection == self.collection
                && head.writer == device
                && head.clock.len() <= MAX_DEVICES
                && head.clock.contains_key(device)
                && head
                    .clock
                    .iter()
                    .all(|(id, v)| identifier(id) && *v > 0 && *v < i64::MAX as u64)
                && head.bytes > 0
                && head.bytes < MAX_CATALOG
                && head.updated > 0
                && valid_hash(&head.digest),
            "damaged"
        );
        ensure!(head.format <= 2, "unsupported");
        ensure!(
            f.get_ref().metadata()?.len() == line.len() as u64 + head.bytes,
            "waiting"
        );
        Ok((head, f))
    }

    pub(super) fn read(&self, expected: &Head) -> Result<Catalog> {
        let (head, file) = self.read_head(&expected.writer)?;
        ensure!(&head == expected, "conflict_changed");
        let mut data = Vec::new();
        file.take(head.bytes + 1).read_to_end(&mut data)?;
        ensure!(
            data.len() as u64 == head.bytes && hash(&data) == head.digest,
            "damaged"
        );
        let state: serde_json::Value = serde_json::from_slice(&data).context("damaged")?;
        ensure!(
            state["format"].as_u64().is_none_or(|v| v <= 4),
            "unsupported"
        );
        let mut catalog = Catalog::new(state)?;
        ensure!(
            catalog.digest == head.digest
                && catalog.items == head.items
                && catalog.header_format() == head.format,
            "damaged"
        );
        // Verify the exact incoming v3 bytes before upgrading their format.
        // Recovery ZIPs must also protect board trash and precise strokes.
        if head.format == 1 && backup::archive_format(&catalog.state) == 4 {
            catalog.state["format"] = serde_json::json!(4);
            return Catalog::new(catalog.state);
        }
        Ok(catalog)
    }

    pub(super) fn check_publish(&self, device: &str) -> Result<()> {
        ensure!(identifier(device), "damaged");
        if let Some(meta) = metadata(&self.head_path(device))? {
            ensure!(meta.is_file() && !meta.permissions().readonly(), "io");
        }
        // Also check the ability to create a new head before replacing data.
        drop(temp(&self.root.join("heads"))?);
        Ok(())
    }

    pub(super) fn publish(
        &self,
        head: &Head,
        catalog: &Catalog,
        expected: &Heads,
        before_commit: impl FnOnce() -> Result<()>,
    ) -> Result<()> {
        ensure!(
            identifier(&head.writer) && head.clock.len() <= MAX_DEVICES,
            "damaged"
        );
        let mut f = temp(&self.root.join("heads"))?;
        // Verify the destination after opening the empty file, before writing
        // any catalog data. A removable drive may have changed mid-pass.
        self.check_collection()?;
        let header = Header {
            head: head.clone(),
            checksum: hash(&serde_json::to_vec(head)?),
        };
        // Batch JSON tokens into disk writes. Flush errors must abort before
        // syncing the staging file and checking whether it can be published.
        {
            let mut out = BufWriter::with_capacity(64 * 1024, f.as_file_mut());
            serde_json::to_writer(&mut out, &header)?;
            out.write_all(b"\n")?;
            serde_json::to_writer(&mut out, &catalog.state)?;
            out.flush()?;
        }
        f.as_file().sync_all()?;
        ensure!(self.heads()? == *expected, "conflict_changed");
        let path = self.head_path(&head.writer);
        // Keep the right to retry through staging, flushing and checking the
        // destination. Once the rename starts its outcome may be ambiguous.
        before_commit()?;
        if expected.contains_key(&head.writer) {
            f.persist(path)?;
        } else {
            f.persist_noclobber(path).context("conflict_changed")?;
        }
        Ok(())
    }

    // New objects are durable before any header can refer to them. Never
    // remove orphaned objects here: another offline writer may still need one.
    pub(super) fn transfer(
        &self,
        lib: &Shared,
        catalog: &Catalog,
        push: bool,
    ) -> Result<BTreeMap<String, u64>> {
        let local = lib.root.join("files");
        let remote = self.root.join("objects");
        directory(&local)?;
        self.check_collection()?;
        directory(&remote)?;
        let marker = push.then(|| {
            self.root
                .join(format!("collection-{}.polka", self.collection))
        });
        let (from, to) = if push {
            (&local, &remote)
        } else {
            (&remote, &local)
        };
        let scope = push.then(|| {
            Arc::new(Scope {
                session: lib.sync_token().0,
                collection: self.collection.clone(),
                local: local.clone(),
                external: remote.clone(),
            })
        });
        let mut sizes = BTreeMap::new();
        let mut total = 0;
        for id in backup::media(&catalog.state).context("damaged")? {
            ensure!(!id.bytes().any(|b| b.is_ascii_uppercase()), "damaged");
            let source =
                Object::open(&from.join(&id))?.context(if push { "damaged" } else { "waiting" })?;
            let length = source.meta.len();
            LIMITS
                .add_attachment(&mut total, length)
                .context("damaged")?;
            source.transfer(
                &id,
                to,
                scope.as_ref(),
                marker.as_deref(),
                (!push).then_some(lib),
            )?;
            sizes.insert(id, length);
        }
        Ok(sizes)
    }
}

struct Object {
    file: File,
    meta: Metadata,
}

impl Object {
    fn open(path: &Path) -> Result<Option<Self>> {
        let mut options = fs::OpenOptions::new();
        options.read(true);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            use windows_sys::Win32::Storage::FileSystem::{
                FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ,
            };
            // Inspect the link itself. Reject writers while reading an object.
            options
                .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
                .share_mode(FILE_SHARE_READ);
        }
        #[cfg(not(windows))]
        let prior = match metadata(path)? {
            Some(m) => {
                ensure!(m.is_file(), "invalid_folder");
                m
            }
            None => return Ok(None),
        };
        let file = match options.open(path) {
            Ok(f) => f,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e).context("waiting"),
        };
        let meta = file.metadata()?;
        check_metadata(path, &meta)?;
        ensure!(meta.is_file(), "invalid_folder");
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            ensure!(
                meta.dev() == prior.dev() && meta.ino() == prior.ino(),
                "waiting"
            );
        }
        Ok(Some(Self { file, meta }))
    }

    fn transfer(
        &self,
        id: &str,
        to: &Path,
        scope: Option<&Arc<Scope>>,
        marker: Option<&Path>,
        local: Option<&Shared>,
    ) -> Result<()> {
        let path = to.join(id);
        let source = scope.and_then(|_| Stamp::from(&self.file, &self.meta));
        // Never adopt a local object from an uncommitted ZIP restore. Keep
        // the gate out of cloud reads, checksums and uploads.
        let guard = || local.map(|lib| lib.media_gate.read().unwrap_or_else(|e| e.into_inner()));
        let existing = {
            let _media = guard();
            Self::open(&path)?
        };
        let other = if let Some(dest) = existing {
            ensure!(dest.meta.len() == self.meta.len(), "damaged");
            let before = scope.and_then(|_| Stamp::from(&dest.file, &dest.meta));
            if scope.is_some_and(|s| verified::matches(s, id, source, before)) {
                return Ok(());
            }
            self.copy_verified(id, std::io::sink())?;
            dest.copy_verified(id, std::io::sink())?;
            if before.is_some() {
                ensure!(Stamp::current(&dest.file) == before, "busy");
            }
            before
        } else {
            let mut staged = stage_object(to)?;
            // Only a new upload needs this extra stat. Reused objects and
            // downloads do not rescan the collection for each attachment.
            if let Some(marker) = marker {
                ensure!(
                    metadata(marker)?.is_some_and(|m| m.is_file()),
                    "invalid_folder"
                );
            }
            self.copy_verified(id, staged.as_file_mut())?;
            staged.as_file().sync_all()?;
            let _media = guard();
            match staged.persist_noclobber(&path) {
                // Capture identity from the handle that received the verified
                // bytes. A substituted path cannot inherit its cache entry.
                Ok(installed) => scope.and_then(|_| Stamp::current(&installed)),
                Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => {
                    let dest = Self::open(&path)?.context("waiting")?;
                    ensure!(dest.meta.len() == self.meta.len(), "damaged");
                    dest.copy_verified(id, std::io::sink())?;
                    None
                }
                Err(e) => return Err(e.into()),
            }
        };
        if let Some(scope) = scope {
            if source.is_some() {
                ensure!(Stamp::current(&self.file) == source, "busy");
            }
            verified::remember(scope, id, source, other);
        }
        Ok(())
    }

    fn copy_verified(&self, id: &str, to: impl Write) -> Result<()> {
        let length = self.meta.len();
        let (count, digest) = backup::copy_and_hash(&self.file, to, length)?;
        #[cfg(test)]
        HASHED_BYTES.with(|counter| counter.set(counter.get() + count));
        ensure!(length == count && digest == id, "damaged");
        Ok(())
    }
}

#[cfg(test)]
thread_local! {
    pub(super) static HASHED_BYTES:std::cell::Cell<u64>=const {std::cell::Cell::new(0)};
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Header {
    head: Head,
    checksum: String,
}

pub(super) fn save_conflict(
    lib: &Shared,
    catalog: &Catalog,
    local: bool,
    version: &str,
) -> Result<PathBuf> {
    // Both branches are archived from local handles. Backing up a local
    // branch must never publish its media to an unrelated cloud folder.
    directory(&lib.root.join("files"))?;
    let dir = std::path::absolute(lib.root.join("sync-conflicts"))?;
    if metadata(&dir)?.is_none() {
        make_dir(&dir)?;
    }
    directory(&dir)?;
    let zip = backup::snapshot_zip(lib, &catalog.state, LIMITS, |id| {
        Ok(Object::open(&lib.file(id)?)?.context("damaged")?.file)
    })
    .map_err(|e| {
        if e.is::<backup::InvalidMedia>() {
            e.context("damaged")
        } else {
            e
        }
    })?;
    zip.as_file().sync_all()?;
    let label = if local { "local" } else { "folder" };
    zip.persist_noclobber(dir.join(format!(
        "polka-{label}-{}-{}-{}-{}.zip",
        &version[..7],
        crate::store::now(),
        catalog.items,
        uuid()
    )))?;
    Ok(dir)
}
