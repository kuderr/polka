//! Each manifest directly addresses its objects. No parent commit, mutable
//! index or working tree is needed to read a version after a drive failure.
use super::{
    catalog::{Manifest, Prepared, MAX_MANIFEST},
    digest,
    disk::{self, Dir},
    identifier, uuid, Kind, DAY,
};
use crate::{
    backup::copy_and_hash,
    store::{hash, Shared, MB},
};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

pub(super) const FOLDER: &str = "Polka Backups";
const MARKER: &str = "library.polka";
const LEASE: &str = "writer.lock";
pub(super) const MAX_VERSIONS: usize = 4096;
const MAX_INDEX: u64 = 128 * MB as u64;

#[derive(Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(super) struct Location {
    pub base: PathBuf,
    library: String,
    pub(super) token: String,
}

pub(super) struct Vault {
    pub(super) root: Dir,
    pub(super) versions: Dir,
    pub objects: Dir,
    location: Location,
}

pub(super) struct Version {
    pub id: String,
    pub bytes: u64,
    pub manifest: Manifest,
}

#[derive(Default)]
pub(super) struct Listing {
    pub copies: Vec<Version>,
    pub damaged: bool,
    // A second process may see an interrupted deletion without access
    // to the original profile's journal. It must leave the pool alone.
    pub staged: BTreeSet<String>,
}

impl Listing {
    fn reserve(&self, bytes: u64) -> Result<()> {
        ensure!(
            bytes <= MAX_MANIFEST
                && self.copies.len() < MAX_VERSIONS
                && self.copies.iter().map(|v| v.bytes).sum::<u64>() + bytes <= MAX_INDEX,
            "too_large"
        );
        Ok(())
    }

    pub fn summaries(&self) -> Vec<Value> {
        self.copies.iter().map(|version| {
            let m = &version.manifest;
            json!({
                "id": version.id, "createdAt": m.created, "items": m.content.items,
                "boards": m.content.boards, "protected": m.kind == Kind::BeforeRestore,
                "kind": m.kind, "bytes": version.bytes + m.content.objects().map(|(_,n)| n).sum::<u64>(),
            })
        }).collect()
    }
}

fn marker(root: &Dir, library: &str) -> Result<String> {
    let bytes = root.bytes(MARKER, 128).context("invalid_folder")?;
    let text = std::str::from_utf8(&bytes).context("invalid_folder")?;
    let token = text
        .strip_prefix(&format!("Polka backups 1\n{library}\n"))
        .context("invalid_folder")?;
    ensure!(identifier(token), "invalid_folder");
    Ok(token.into())
}

impl Location {
    pub fn pick(lib: &Shared, path: &Path) -> Result<Self> {
        let base = disk::selected(path)?;
        ensure!(base.to_str().is_some(), "invalid_folder");
        super::guard_destination(lib, &base)?;
        let library = super::identity(lib)?;
        let path = base.join(FOLDER).join(&library);
        let token = if path.try_exists()? {
            marker(&Dir::open(&path)?, &library)?
        } else {
            uuid()
        };
        Ok(Self {
            base,
            library,
            token,
        })
    }

    // Reading another namespace always requires a native picker selection.
    pub fn browse(path: &Path) -> Result<Self> {
        let mut path = disk::selected(path)?;
        ensure!(path.to_str().is_some(), "invalid_folder");
        if path.ends_with(FOLDER) {
            let mut candidates = Vec::new();
            for entry in fs::read_dir(&path)? {
                let entry = entry?;
                if entry.file_name().to_str().is_some_and(identifier) && entry.file_type()?.is_dir()
                {
                    ensure!(candidates.is_empty(), "invalid_folder");
                    candidates.push(entry.path());
                }
            }
            path = candidates.pop().context("invalid_folder")?;
        }
        let library = path
            .file_name()
            .and_then(|s| s.to_str())
            .context("invalid_folder")?;
        let parent = path.parent().context("invalid_folder")?;
        ensure!(
            identifier(library) && parent.ends_with(FOLDER),
            "invalid_folder"
        );
        let token = marker(&Dir::open(&path)?, library)?;
        Ok(Self {
            base: parent.parent().context("invalid_folder")?.to_owned(),
            library: library.into(),
            token,
        })
    }

    pub fn path(&self) -> PathBuf {
        self.base.join(FOLDER).join(&self.library)
    }

    pub fn own(&self, lib: &Shared) -> Result<()> {
        ensure!(
            self.library == super::identity(lib)? && identifier(&self.token),
            "invalid_folder"
        );
        super::guard_destination(lib, &self.base)
    }

    pub fn open(&self, create: bool) -> Result<Vault> {
        ensure!(
            identifier(&self.library) && identifier(&self.token),
            "invalid_folder"
        );
        let parent = Dir::open(&self.base)?.child(FOLDER, create)?;
        if create && !self.path().try_exists()? {
            // A power loss during setup cannot leave an incomplete namespace
            // under the permanent library ID. Retry uses a fresh staging name.
            let stage = format!(".polka-{}.tmp", uuid());
            let root = parent.child(&stage, true)?;
            root.child("versions", true)?;
            root.child("objects", true)?;
            // Windows byte-range locks would also deny our marker readbacks.
            root.publish(LEASE, |_| Ok(()), |_| Ok(()))?;
            let text = format!("Polka backups 1\n{}\n{}", self.library, self.token);
            root.publish(
                MARKER,
                |file| Ok(file.write_all(text.as_bytes())?),
                |stage| {
                    ensure!(root.bytes(stage, 128)? == text.as_bytes(), "damaged");
                    Ok(())
                },
            )?;
            drop(root);
            parent.rename_new(&stage, &self.library)?;
        }
        let root = parent.child(&self.library, false)?;
        let versions = root.child("versions", false)?;
        let objects = root.child("objects", false)?;
        ensure!(
            marker(&root, &self.library)? == self.token,
            "invalid_folder"
        );
        Ok(Vault {
            root,
            versions,
            objects,
            location: self.clone(),
        })
    }
}

pub(super) fn verified(file: File, id: &str, size: u64) -> Result<()> {
    let (n, digest) = copy_and_hash(file, io::sink(), size)?;
    ensure!(n == size && digest == id, "damaged");
    Ok(())
}

impl Vault {
    pub fn lock(&self) -> Result<File> {
        let file = self.root.file(LEASE)?;
        fs2::FileExt::try_lock_exclusive(&file).context("busy")?;
        Ok(file)
    }

    pub(super) fn check(&self) -> Result<()> {
        self.root.check()?;
        self.versions.check()?;
        self.objects.check()?;
        ensure!(
            marker(&self.root, &self.location.library)? == self.location.token,
            "invalid_folder"
        );
        Ok(())
    }

    pub(super) fn read(&self, name: &str, id: &str) -> Result<Version> {
        let bytes = self.versions.bytes(name, MAX_MANIFEST).context("damaged")?;
        ensure!(hash(&bytes) == id, "damaged");
        let manifest: Manifest = serde_json::from_slice(&bytes).context("damaged")?;
        ensure!(manifest.version == 1, "unsupported");
        ensure!(
            manifest.token == self.location.token && manifest.created > 0,
            "damaged"
        );
        manifest.content.check()?;
        Ok(Version {
            id: id.into(),
            bytes: bytes.len() as u64,
            manifest,
        })
    }

    pub fn version(&self, id: &str) -> Result<Version> {
        ensure!(digest(id), "invalid");
        self.read(&format!("{id}.json"), id)
    }

    pub fn list(&self) -> Result<Listing> {
        self.check()?;
        let mut listing = Listing::default();
        let mut total = 0;
        for entry in fs::read_dir(&self.versions.path)? {
            let entry = entry?;
            let name = entry.file_name();
            if let Some(name) = name.to_str().filter(|s| super::removal::stage_file(s)) {
                ensure!(listing.staged.len() < MAX_VERSIONS, "damaged");
                listing.staged.insert(name.into());
                continue;
            }
            let Some(id) = name
                .to_str()
                .and_then(|s| s.strip_suffix(".json"))
                .filter(|id| digest(id))
            else {
                continue;
            };
            match self.version(id) {
                Ok(value) => {
                    total += value.bytes;
                    ensure!(
                        listing.copies.len() < MAX_VERSIONS && total <= MAX_INDEX,
                        "damaged"
                    );
                    listing.copies.push(value);
                }
                // A broken manifest cannot block opening other dates, but
                // makes an exhaustive reachability check impossible.
                Err(_) => listing.damaged = true,
            }
        }
        listing
            .copies
            .sort_by_key(|v| std::cmp::Reverse(v.manifest.created));
        Ok(listing)
    }

    pub fn load(&self, manifest: &Manifest) -> Result<Value> {
        let catalog = manifest.content.catalog(&self.objects)?;
        for (key, &size) in &manifest.content.files {
            verified(self.objects.file(key).context("damaged")?, key, size)?;
        }
        self.check()?;
        Ok(catalog)
    }

    // A verified, content-addressed object can be reused by any later
    // version. Never overwrite an unexpected file or follow a link.
    fn stage(
        &self,
        created: &mut BTreeMap<String, u64>,
        id: &str,
        size: u64,
        write: impl FnOnce(&mut File) -> Result<()>,
    ) -> Result<()> {
        if self.objects.path.join(id).try_exists()? {
            return Ok(());
        }
        self.objects.publish(id, write, |stage| {
            verified(self.objects.file(stage)?, id, size)
        })?;
        created.insert(id.to_owned(), size);
        Ok(())
    }

    fn rollback(&self, mut created: BTreeMap<String, u64>) -> Result<()> {
        let listing = self.list()?;
        if listing.damaged || !listing.staged.is_empty() {
            return Ok(());
        }
        for v in listing.copies {
            for (id, _) in v.manifest.content.objects() {
                created.remove(id);
            }
        }
        for (id, size) in created {
            if verified(self.objects.file(&id)?, &id, size).is_ok() {
                self.objects.remove(&id)?;
            }
        }
        Ok(())
    }

    pub fn manifest(&self, content: super::catalog::Content, kind: Kind, at: i64) -> Manifest {
        Manifest {
            version: 1,
            token: self.location.token.clone(),
            created: at,
            kind,
            content,
        }
    }

    pub fn publish(
        &self,
        lib: &Shared,
        list: &Listing,
        prepared: Prepared,
        kind: Kind,
        at: i64,
    ) -> Result<Version> {
        let mut created = BTreeMap::new();
        let result = (|| {
            let source = Dir::open(&lib.root.canonicalize()?)?.child("files", false)?;
            let manifest = self.manifest(prepared.content, kind, at);
            let bytes = serde_json::to_vec(&manifest)?;
            list.reserve(bytes.len() as u64)?;
            for (part, bytes) in manifest.content.chunks.iter().zip(prepared.compressed) {
                self.stage(&mut created, &part.hash, part.bytes, |file| {
                    Ok(file.write_all(&bytes)?)
                })?;
            }
            for (key, &size) in &manifest.content.files {
                self.stage(&mut created, key, size, |file| {
                    let input = source.file(key).context("damaged")?;
                    let (n, digest) = copy_and_hash(input, file, size)?;
                    ensure!(n == size && digest == *key, "damaged");
                    Ok(())
                })?;
            }
            let id = hash(&bytes);
            self.versions.publish(
                &format!("{id}.json"),
                |file| Ok(file.write_all(&bytes)?),
                |stage| {
                    // Validate the staged version through the same independent
                    // path that will be used to preview or restore it.
                    let saved = self.read(stage, &id)?;
                    self.load(&saved.manifest)?;
                    Ok(())
                },
            )?;
            let version = self.version(&id)?;
            self.check()?;
            Ok(version)
        })();
        if result.is_err() && !created.is_empty() {
            // A late fsync failure can leave a valid final manifest. Re-read
            // all references before undoing only this attempt's new objects.
            let _ = self.rollback(created);
        }
        result
    }

    pub fn prune(&self, current: &str, at: i64, days: u16) -> Result<()> {
        let listing = self.list()?;
        if listing.damaged
            || !listing.staged.is_empty()
            || !listing.copies.iter().any(|v| v.id == current)
        {
            return Ok(());
        }
        let cutoff = at.saturating_sub(i64::from(days) * DAY);
        let mut keep = BTreeSet::new();
        let mut expired = BTreeMap::new();
        for v in &listing.copies {
            let m = &v.manifest;
            if v.id == current || m.kind == Kind::BeforeRestore || m.created > cutoff {
                keep.extend(m.content.objects().map(|(key, _)| key));
            } else {
                // Only remove a manifest whose full digest still matches.
                self.version(&v.id)?;
                self.versions.remove(&format!("{}.json", v.id))?;
                expired.extend(m.content.objects());
            }
        }
        self.check()?;
        // Never vacuum the directory by filename. A ZIP, a foreign file,
        // a staged write and a protected object must all survive rotation.
        for (key, size) in expired {
            if !keep.contains(key) && verified(self.objects.file(key)?, key, size).is_ok() {
                self.objects.remove(key)?;
            }
        }
        Ok(())
    }
}
