//! A picker selection grants temporary read access to existing histories.
//! Configuration always targets the working library's own namespace.
use super::{disk, guard_destination, identifier, Location, Manager, Profile, Shared, FOLDER};
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

const MAX_SOURCES: usize = 64;
const MAX_VISIBLE: usize = 16_384;

pub(super) fn default_base(lib: &Shared) -> Result<PathBuf> {
    let root = disk::selected(&std::path::absolute(&lib.root)?)?;
    let base = root.parent().context("invalid_folder")?;
    // A custom POLKA_DATA may be a direct child of a drive, /tmp, or a
    // shared scratch directory. Never suggest those as a private default.
    ensure!(
        base.parent().is_some() && base.to_str().is_some(),
        "invalid_folder"
    );
    ensure!(
        fs::canonicalize(std::env::temp_dir()).ok().as_deref() != Some(base),
        "invalid_folder"
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        ensure!(
            base.symlink_metadata()?.mode() & 0o002 == 0,
            "invalid_folder"
        );
    }
    guard_destination(lib, base)?;
    if base.join(FOLDER).try_exists()? {
        disk::Dir::open(&base.join(FOLDER))?;
    }
    Ok(base.to_owned())
}

impl Manager {
    // The standalone server and MCP never call this entry point. Merely
    // opening a custom profile does not opt it in to a sibling directory.
    pub fn desktop(lib: Shared) -> std::sync::Arc<Self> {
        Self::start_desktop(lib, std::env::var_os("POLKA_DATA").is_some())
    }

    pub(super) fn start_desktop(lib: Shared, custom: bool) -> std::sync::Arc<Self> {
        let manager = Self::new(lib, None);
        if !custom
            && matches!(
                manager.lib.root.join(super::profile_name(false)).symlink_metadata(),
                Err(err) if err.kind() == std::io::ErrorKind::NotFound
            )
        {
            // An existing settings file also represents an explicit
            // disconnect. A read-only disk must not prevent opening Polka.
            let setup = default_base(&manager.lib)
                .and_then(|base| Location::pick(&manager.lib, &base))
                .and_then(|destination| {
                    manager.configure(&mut Profile {
                        destination: Some(destination),
                        ..Profile::default()
                    })
                });
            if let Err(error) = setup {
                eprintln!("Polka backups · {}", super::code(&error));
            }
        }
        manager
    }
}

pub(super) struct Source {
    pub location: Location,
    ids: BTreeSet<String>,
    summary: Value,
}

impl Source {
    pub fn open(location: Location, own: Option<&Location>) -> Result<Self> {
        let list = location.open(false)?.list()?;
        ensure!(!list.damaged || !list.copies.is_empty(), "damaged");
        let summary = json!({
            "id": location.path().file_name().context("invalid_folder")?.to_str().context("invalid_folder")?,
            "path": location.path(), "copies": list.summaries(), "own": Some(&location) == own,
        });
        let ids = list.copies.into_iter().map(|v| v.id).collect();
        Ok(Self {
            location,
            ids,
            summary,
        })
    }

    pub fn contains(&self, id: &str) -> bool {
        self.ids.contains(id)
    }

    pub fn summary(&self) -> &Value {
        &self.summary
    }
}

pub(super) fn discover(lib: &Shared, path: &Path) -> Result<(Location, Vec<Source>)> {
    let selected = disk::selected(path)?;
    let parent = selected.parent();
    let exact = parent.is_some_and(|p| p.ends_with(FOLDER));
    let base = if exact {
        ensure!(
            selected
                .file_name()
                .and_then(|s| s.to_str())
                .is_some_and(identifier),
            "invalid_folder"
        );
        parent.and_then(Path::parent).context("invalid_folder")?
    } else if selected.ends_with(FOLDER) {
        parent.context("invalid_folder")?
    } else {
        &selected
    };
    let own = Location::pick(lib, base)?;
    let directory = base.join(FOLDER);
    let mut sources = Vec::new();
    if exact {
        let source = Source::open(Location::browse(&selected)?, Some(&own))?;
        if !source.ids.is_empty() {
            sources.push(source);
        }
    } else if directory.try_exists()? {
        let root = disk::Dir::open(&directory)?;
        let mut count = 0;
        let mut visible = 0;
        for entry in fs::read_dir(&directory)? {
            let entry = entry?;
            if !entry.file_name().to_str().is_some_and(identifier) || !entry.file_type()?.is_dir() {
                continue;
            }
            count += 1;
            ensure!(count <= MAX_SOURCES, "too_large");
            // Ignore unrelated or incomplete siblings. An explicitly picked
            // library still reports a broken marker or an unavailable disk.
            let Ok(source) =
                Location::browse(&entry.path()).and_then(|loc| Source::open(loc, Some(&own)))
            else {
                continue;
            };
            if !source.ids.is_empty() {
                visible += source.ids.len();
                ensure!(visible <= MAX_VISIBLE, "too_large");
                sources.push(source);
            }
        }
        root.check()?;
        sources.sort_by_cached_key(|s| s.location.path());
    }
    Ok((own, sources))
}
