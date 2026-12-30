//! Files in the shared folder are untrusted. Only read fixed, single-component
//! names. The database, credentials and conflict archives always stay local.
use super::{Catalog, Head, Heads, MAX_CATALOG};
use crate::store::{hash, valid_hash, Shared, MB};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs::{self, File, Metadata};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use tempfile::NamedTempFile;

const MAX_HEADER: u64 = 64 * 1024;
const MAX_DEVICES: usize = 256;
const MAX_BLOB: u64 = 128 * MB as u64;
const MAX_TOTAL: u64 = 16 * 1024 * 1024 * 1024;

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
    ensure!(!m.is_symlink(), "invalid_folder");
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // A cloud placeholder can also be a reparse point. Junctions redirect
        // paths and are never accepted, even when their target is a directory.
        let flags = m.file_attributes();
        if flags & 0x400 != 0 && fs::read_link(path).is_ok() {
            anyhow::bail!("invalid_folder")
        }
        if flags & (0x1000 | 0x40000 | 0x400000) != 0 {
            anyhow::bail!("waiting")
        }
    }
    Ok(Some(m))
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

    pub(super) fn heads(&self) -> Result<Heads> {
        directory(&self.root)?;
        ensure!(
            Self::collection(&self.root, false)? == self.collection,
            "invalid_folder"
        );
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
                && head.format == 1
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
        let catalog = Catalog::new(serde_json::from_slice(&data).context("damaged")?)?;
        ensure!(
            catalog.digest == head.digest && catalog.items == head.items,
            "damaged"
        );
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

    pub(super) fn publish(&self, head: &Head, catalog: &Catalog, expected: &Heads) -> Result<()> {
        ensure!(
            identifier(&head.writer) && head.clock.len() <= MAX_DEVICES,
            "damaged"
        );
        let mut f = temp(&self.root.join("heads"))?;
        let header = Header {
            head: head.clone(),
            checksum: hash(&serde_json::to_vec(head)?),
        };
        serde_json::to_writer(f.as_file_mut(), &header)?;
        f.write_all(b"\n")?;
        serde_json::to_writer(f.as_file_mut(), &catalog.state)?;
        f.as_file().sync_all()?;
        ensure!(self.heads()? == *expected, "conflict_changed");
        let path = self.head_path(&head.writer);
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
        directory(&self.root)?;
        directory(&remote)?;
        let (from, to) = if push {
            (&local, &remote)
        } else {
            (&remote, &local)
        };
        let mut sizes = BTreeMap::new();
        let mut total = 0;
        for id in crate::backup::media(&catalog.state).context("damaged")? {
            ensure!(!id.bytes().any(|b| b.is_ascii_uppercase()), "damaged");
            let source = from.join(&id);
            let dest = to.join(&id);
            let length = metadata(&source)?
                .context(if push { "damaged" } else { "waiting" })?
                .len();
            total += length.min(MAX_BLOB + 1);
            ensure!(length <= MAX_BLOB && total <= MAX_TOTAL, "damaged");
            if metadata(&dest)?.is_none() {
                let mut staged = temp(to)?;
                copy_verified(&source, &id, length, staged.as_file_mut())?;
                staged.as_file().sync_all()?;
                if let Err(e) = staged.persist_noclobber(&dest) {
                    if e.error.kind() != std::io::ErrorKind::AlreadyExists {
                        return Err(e.into());
                    }
                    verify(&dest, &id, length)?;
                }
            } else {
                verify(&source, &id, length)?;
                verify(&dest, &id, length)?;
            }
            sizes.insert(id, length);
        }
        Ok(sizes)
    }
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Header {
    head: Head,
    checksum: String,
}

fn copy_verified(source: &Path, id: &str, length: u64, mut to: impl Write) -> Result<()> {
    let mut input = file(source)?.take(length + 1);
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
    ensure!(
        length == count && format!("{:x}", digest.finalize()) == id,
        "damaged"
    );
    Ok(())
}

// Re-check every changed blob. Re-hashing multiple gigabytes of unchanged
// media on every text edit would otherwise keep the disk permanently busy.
// This bounded, process-local cache is never consulted for new copies.
fn verify(path: &Path, id: &str, length: u64) -> Result<()> {
    use std::sync::{Mutex, OnceLock};
    use std::time::SystemTime;
    type Stamps = BTreeMap<PathBuf, (SystemTime, Option<SystemTime>, u64)>;
    static VERIFIED: OnceLock<Mutex<Stamps>> = OnceLock::new();
    let cache = VERIFIED.get_or_init(Mutex::default);
    let m = metadata(path)?.context("waiting")?;
    ensure!(m.is_file() && m.len() == length, "damaged");
    let stamp = m.modified().ok().map(|t| (t, m.created().ok(), length));
    if stamp.is_some() && cache.lock().ok().and_then(|c| c.get(path).copied()) == stamp {
        return Ok(());
    }
    copy_verified(path, id, length, std::io::sink())?;
    if let (Ok(mut map), Some(stamp)) = (cache.lock(), stamp) {
        if map.len() >= 32_768 {
            map.clear();
        }
        map.insert(path.to_owned(), stamp);
    }
    Ok(())
}

pub(super) fn save_conflict(
    lib: &Shared,
    catalog: &Catalog,
    local: bool,
    version: &str,
) -> Result<PathBuf> {
    // The local branch may be rejected by the user. Backing it up must
    // never publish those media to a previously unrelated cloud folder.
    if local {
        directory(&lib.root.join("files"))?;
        let mut total = 0;
        for id in crate::backup::media(&catalog.state).context("damaged")? {
            let path = lib.file(&id)?;
            let length = metadata(&path)?.context("damaged")?.len();
            total += length.min(MAX_BLOB + 1);
            ensure!(length <= MAX_BLOB && total <= MAX_TOTAL, "damaged");
            verify(&path, &id, length)?;
        }
    }
    let dir = std::path::absolute(lib.root.join("sync-conflicts"))?;
    if metadata(&dir)?.is_none() {
        make_dir(&dir)?;
    }
    directory(&dir)?;
    let zip = crate::backup::snapshot_zip(lib, &catalog.state)?;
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
