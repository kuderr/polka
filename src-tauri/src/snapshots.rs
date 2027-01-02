//! Verified local snapshots. The desktop uses a private sibling directory
//! by default. Only the native picker or the server owner can choose a path.
mod catalog;
mod locations;
mod removal;
mod space;
#[cfg(test)]
mod tests;
mod vault;

use crate::{
    folder_sync::{self, Action},
    managed_dir as disk, recovery,
    store::{now, Shared},
};
use anyhow::{bail, ensure, Context, Result};
use catalog::{Content, Manifest, Prepared};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use space::Sample;
use std::collections::BTreeMap;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use vault::{Listing, Location, FOLDER};

const DAY: i64 = 86_400_000;
const MAX_PROFILE: u64 = 1024 * 1024;
const RETENTION: [u16; 4] = [1, 7, 30, 90];

fn uuid() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

fn hex(s: &str, len: usize) -> bool {
    s.len() == len
        && s.bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

fn identifier(s: &str) -> bool {
    hex(s, 32)
}
fn digest(s: &str) -> bool {
    hex(s, 64)
}

fn identity(lib: &Shared) -> Result<String> {
    let value: String =
        lib.conn()?
            .query_row("SELECT identity FROM library_info WHERE id=1", [], |r| {
                r.get(0)
            })?;
    ensure!(identifier(&value), "damaged");
    Ok(value)
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Kind {
    Manual,
    Scheduled,
    BeforeRestore,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Frequency {
    Manual,
    #[serde(rename = "6h")]
    SixHours,
    Daily,
    Weekly,
}

impl Frequency {
    fn interval(self) -> Option<i64> {
        match self {
            Self::Manual => None,
            Self::SixHours => Some(DAY / 4),
            Self::Daily => Some(DAY),
            Self::Weekly => Some(7 * DAY),
        }
    }
}

#[derive(Clone, Copy, Serialize, Deserialize)]
struct Settings {
    frequency: Frequency,
    days: u16,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            frequency: Frequency::Daily,
            days: 1,
        }
    }
}

#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Profile {
    destination: Option<Location>,
    settings: Settings,
    latest: Option<String>,
    verified: Option<i64>,
    changed: Option<i64>,
    error: Option<String>,
    history: Vec<Sample>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    empty_since: Option<i64>,
    // A request interrupted by an unplugged disk must not prevent switching
    // to another destination, nor be applied to a different directory.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    removals: BTreeMap<String, removal::Journal>,
}

impl Profile {
    fn load(lib: &Shared, server: bool) -> Result<Self> {
        let name = profile_name(server);
        match lib.root.join(name).symlink_metadata() {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Self::default()),
            Err(e) => return Err(e.into()),
            Ok(meta) => disk::allowed(&meta)?,
        }
        let root = disk::Dir::open(&lib.root.canonicalize()?)?;
        let value: Self =
            serde_json::from_slice(&root.bytes(name, MAX_PROFILE)?).context("damaged")?;
        ensure!(RETENTION.contains(&value.settings.days), "damaged");
        Ok(value)
    }

    fn set_destination(&mut self, location: Location) {
        if self.destination.as_ref() != Some(&location) {
            *self = Self {
                destination: Some(location),
                settings: self.settings,
                removals: std::mem::take(&mut self.removals),
                ..Self::default()
            };
        }
    }

    fn active_removal(&self) -> Option<&removal::Journal> {
        self.removals.get(&self.destination.as_ref()?.removal_key())
    }

    fn next(&self, at: i64) -> Option<i64> {
        self.destination.as_ref()?;
        let interval = self.settings.frequency.interval()?;
        Some(
            self.verified
                .or(self.empty_since)
                .map_or(at, |t| t.saturating_add(interval)),
        )
    }
}

fn profile_name(server: bool) -> &'static str {
    if server {
        "server-backups.json"
    } else {
        "backups.json"
    }
}

fn separate(left: &Path, right: &Path) -> bool {
    !left.starts_with(right) && !right.starts_with(left)
}

fn disjoint_sync(base: &Path, sync: &Path) -> bool {
    !base.starts_with(sync) && separate(&base.join(FOLDER), sync)
}

fn guard_destination(lib: &Shared, base: &Path) -> Result<()> {
    let local = lib.root.canonicalize()?;
    ensure!(
        !base.starts_with(&local) && separate(&base.join(FOLDER), &local),
        "invalid_folder"
    );
    for parent in base.ancestors() {
        ensure!(
            !parent.ends_with(FOLDER)
                && !parent.ends_with("Polka Export")
                && !(parent.join("heads").is_dir() && parent.join("objects").is_dir()),
            "invalid_folder"
        );
    }
    ensure!(!base.join("Polka").join("heads").is_dir(), "invalid_folder");
    let status = folder_sync::run(lib, Action::Status, false)?;
    if let Some(path) = status["path"].as_str() {
        let path = PathBuf::from(path);
        ensure!(
            disjoint_sync(base, &path.canonicalize().unwrap_or(path)),
            "invalid_folder"
        );
    }
    Ok(())
}

/// The desktop serializes folder connections and snapshot configuration.
pub fn guard_sync_folder(lib: &Shared, path: &Path) -> Result<()> {
    let path = disk::selected(path)?;
    ensure!(
        !path.ancestors().any(|p| p.ends_with(FOLDER)),
        "invalid_folder"
    );
    if let Some(loc) = Profile::load(lib, false)?.destination {
        ensure!(disjoint_sync(&loc.base, &path), "invalid_folder");
    }
    Ok(())
}

struct Preview {
    id: String,
    catalog: Value,
    expires: std::time::Instant,
}

struct Choice {
    token: String,
    location: Location,
    identity: (u64, u64),
}

#[derive(Default)]
struct Session {
    preview: Option<Preview>,
    pending: Option<Choice>,
    sources: Vec<locations::Source>,
    deletion: Option<removal::Plan>,
    cached: Option<((String, u64), Content)>,
}

pub struct Manager {
    lib: Shared,
    server: Option<PathBuf>,
    session: Mutex<Session>,
}

// Only codes reach the webview or server logs. Never include a path, archive
// field, operating system message or SQLite statement.
fn code(err: &anyhow::Error) -> &'static str {
    if let Some(io) = err.downcast_ref::<io::Error>() {
        match io.kind() {
            io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => return "full",
            _ => {}
        }
    }
    match err.to_string().as_str() {
        "busy" => "busy",
        "invalid" => "invalid",
        "unavailable" => "unavailable",
        "invalid_folder" => "invalid_folder",
        "offline" => "offline",
        "damaged" => "damaged",
        "unsupported" => "unsupported",
        "stale" => "stale",
        "sync_active" => "sync_active",
        "references" => "references",
        "too_large" => "too_large",
        "full" => "full",
        _ => "io",
    }
}

fn state(error: &str) -> &'static str {
    match error {
        "offline" => "offline",
        "damaged" | "unsupported" | "invalid_folder" => "damaged",
        "full" => "full",
        _ => "io",
    }
}

impl Manager {
    pub fn new(lib: Shared, server: Option<PathBuf>) -> Arc<Self> {
        Arc::new(Self {
            lib,
            server,
            session: Mutex::default(),
        })
    }

    fn save(&self, profile: &Profile) -> Result<()> {
        let bytes = serde_json::to_vec(profile)?;
        ensure!((bytes.len() as u64) <= MAX_PROFILE, "too_large");
        let mut file = tempfile::NamedTempFile::new_in(&self.lib.root)?;
        file.write_all(&bytes)?;
        file.as_file().sync_all()?;
        file.persist(self.lib.root.join(profile_name(self.server.is_some())))
            .map_err(|e| e.error)?;
        #[cfg(unix)]
        std::fs::File::open(&self.lib.root)?.sync_all()?;
        Ok(())
    }

    fn capture(&self, session: &mut Session) -> Result<Prepared> {
        let token = self.lib.sync_token();
        let data = Prepared::capture(&self.lib)?;
        if self.lib.sync_token() == token {
            session.cached = Some((token, data.content.clone()));
        }
        Ok(data)
    }

    fn status(
        &self,
        session: &mut Session,
        profile: &Profile,
        pending: Option<&str>,
        at: i64,
    ) -> Result<Value> {
        let default_path = locations::default_base(&self.lib).ok();
        let mut status = json!({
            "isDefault":profile.destination.as_ref().is_some_and(|p| Some(&p.base) == default_path.as_ref()),
            "defaultPath":default_path, "defaultAvailable":default_path.is_some(), "canDelete":false,
            "state": "off", "path": null, "frequency": profile.settings.frequency,
            "days": profile.settings.days, "verifiedAt": profile.verified, "changedAt": profile.changed,
            "nextAt": profile.next(at), "copies": [], "space": null,
            "upgrades": recovery::migration_backups(&self.lib)?,
        });
        if let Some(token) = pending {
            status["pending"] = json!(token);
            status["sources"] = json!(session
                .sources
                .iter()
                .map(locations::Source::summary)
                .collect::<Vec<_>>());
        }
        let Some(location) = &profile.destination else {
            return Ok(status);
        };
        status["path"] = json!(location.base);
        let mut inspect = || -> Result<&'static str> {
            location.own(&self.lib)?;
            let list = if pending.is_some() && !location.path().try_exists()? {
                disk::Dir::open(&location.base)?;
                Listing::default()
            } else {
                location.open(false)?.list()?
            };
            status["copies"] = json!(list.summaries());
            let token = self.lib.sync_token();
            let content = match &session.cached {
                Some((revision, content)) if *revision == token => content.clone(),
                _ => self.capture(session)?.content,
            };
            let candidate = Manifest {
                version: 1,
                token: uuid(),
                created: at,
                kind: Kind::Manual,
                content,
            };
            let space = space::estimate(
                location,
                &list,
                &candidate,
                profile.settings,
                &profile.history,
            )?;
            status["space"] = json!(space);
            if space.damaged
                || profile
                    .latest
                    .as_ref()
                    .is_some_and(|id| !list.copies.iter().any(|v| v.id == *id))
            {
                return Ok("damaged");
            }
            status["canDelete"] = json!(
                pending.is_none()
                    && !list.copies.is_empty()
                    && list.staged.is_empty()
                    && profile.active_removal().is_none()
            );
            if space.full() {
                return Ok("full");
            }
            Ok(profile.error.as_deref().map_or("ready", state))
        };
        status["state"] = json!(inspect().unwrap_or_else(|e| state(code(&e))));
        Ok(status)
    }

    fn record(
        &self,
        session: &mut Session,
        profile: &mut Profile,
        kind: Kind,
        at: i64,
    ) -> Result<String> {
        let location = profile.destination.as_ref().context("unavailable")?;
        location.own(&self.lib)?;
        let vault = location.open(false)?;
        let _lease = vault.lock()?;
        let list = vault.list()?;
        ensure!(list.staged.is_empty(), "busy");
        let prepared = self.capture(session)?;
        let latest = list.copies.first();
        let unchanged = latest.filter(|v| {
            kind != Kind::BeforeRestore && v.manifest.content.digest == prepared.content.digest
        });
        let candidate = vault.manifest(prepared.content.clone(), kind, at);
        let space = space::estimate(
            location,
            &list,
            &candidate,
            profile.settings,
            &profile.history,
        )?;
        ensure!(!space.full(), "full");
        let (id, changed) = if let Some(v) = unchanged {
            // A successful no-op is still a full readback, not a timestamp
            // shortcut. A damaged shared object cannot earn a fresh date.
            vault.load(&v.manifest)?;
            (v.id.clone(), v.manifest.created)
        } else {
            let v = vault.publish(&self.lib, &list, prepared, kind, at)?;
            (v.id, v.manifest.created)
        };
        let mut success = profile.clone();
        if latest.is_some() && kind != Kind::BeforeRestore {
            let history = &mut success.history;
            history.retain(|s| s.at >= at.saturating_sub(28 * DAY));
            let frequency = if kind == Kind::Manual {
                Frequency::Manual
            } else {
                profile.settings.frequency
            };
            history.push(Sample {
                at,
                added: space.peak,
                frequency,
            });
            if history.len() > 360 {
                history.remove(0);
            }
        }
        success.latest = Some(id.clone());
        success.empty_since = None;
        success.verified = Some(at.max(now()));
        success.changed = Some(changed);
        success.error = None;
        self.save(&success)?;
        *profile = success;
        // A pre-restore snapshot must not prune the very date being read.
        // Do not reclaim anything if the old reference set was incomplete.
        if kind != Kind::BeforeRestore && !space.damaged {
            vault.prune(&id, at, profile.settings.days)?;
        }
        Ok(id)
    }

    fn create(
        &self,
        session: &mut Session,
        profile: &mut Profile,
        kind: Kind,
        at: i64,
    ) -> Result<String> {
        match self.record(session, profile, kind, at) {
            Ok(id) => Ok(id),
            Err(err) => {
                let error = code(&err).to_owned();
                if profile.destination.is_some() && profile.error.as_ref() != Some(&error) {
                    profile.error = Some(error);
                    let _ = self.save(profile);
                }
                Err(err)
            }
        }
    }

    fn configure(&self, profile: &mut Profile) -> Result<()> {
        let destination = profile.destination.as_ref().context("unavailable")?;
        destination.own(&self.lib)?;
        destination.open(true)?;
        if profile.active_removal().is_some() {
            return self.finish_removal(profile);
        }
        self.save(profile)
    }

    fn tick(&self, at: i64) -> Result<()> {
        let mut session = self
            .session
            .try_lock()
            .map_err(|_| anyhow::anyhow!("busy"))?;
        if session
            .preview
            .as_ref()
            .is_some_and(|p| p.expires <= std::time::Instant::now())
        {
            session.preview = None;
        }
        let mut profile = Profile::load(&self.lib, self.server.is_some())?;
        self.finish_removal(&mut profile)?;
        if let Some(path) = &self.server {
            let path = disk::selected(path)?;
            if !profile
                .destination
                .as_ref()
                .is_some_and(|dst| dst.base == path)
            {
                profile.set_destination(Location::pick(&self.lib, &path)?);
                self.configure(&mut profile)?;
            }
        }
        if profile.next(at).is_some_and(|due| due <= at) {
            session.deletion = None;
            self.create(&mut session, &mut profile, Kind::Scheduled, at)?;
        }
        Ok(())
    }

    /// Starts immediately, including after a missed interval. An unavailable
    /// disk is retried without advancing the last verified time.
    pub async fn watch(self: Arc<Self>) {
        let mut reported = None;
        loop {
            let manager = self.clone();
            let error = match tokio::task::spawn_blocking(move || manager.tick(now())).await {
                Ok(Ok(())) => None,
                Ok(Err(err)) => Some(code(&err)),
                Err(_) => Some("io"),
            };
            if self.server.is_some() && error != reported {
                if let Some(message) = error {
                    eprintln!("Polka backups · {message}");
                }
                reported = error;
            }
            tokio::time::sleep(Duration::from_secs(60)).await;
        }
    }

    fn run(
        &self,
        action: &str,
        id: Option<&str>,
        options: Value,
        picked: Option<PathBuf>,
    ) -> Result<Value> {
        ensure!(self.server.is_none(), "unavailable");
        let mut session = self
            .session
            .try_lock()
            .map_err(|_| anyhow::anyhow!("busy"))?;
        if action != "preview" {
            session.preview = None;
        }
        let deletion = if matches!(action, "status" | "list" | "preview" | "estimate") {
            None
        } else {
            session.deletion.take()
        };
        let mut profile = Profile::load(&self.lib, false)?;
        if let Err(err) = self.finish_removal(&mut profile) {
            if matches!(action, "create" | "delete" | "planDelete")
                || (action == "restore" && options["kind"] == "library")
            {
                return Err(err);
            }
            if matches!(action, "status" | "list") {
                profile.error = Some(code(&err).into());
            }
        }
        let at = now();
        match action {
            "status" => {}
            "list" => session.sources.clear(),
            "planDelete" => {
                let plan = self.plan_removal(&profile, options)?;
                let response = plan.response();
                session.deletion = Some(plan);
                return Ok(response);
            }
            "delete" => {
                self.delete(&mut profile, deletion.context("stale")?, options)?;
            }
            "choose" | "default" | "configure" | "estimate" => {
                if !options.is_null() {
                    let obj = options.as_object().context("invalid")?;
                    ensure!(
                        obj.keys()
                            .all(|k| matches!(k.as_str(), "pending" | "frequency" | "days")),
                        "invalid"
                    );
                    if obj.contains_key("days") || obj.contains_key("frequency") {
                        profile.settings =
                            serde_json::from_value(options.clone()).context("invalid")?;
                        ensure!(RETENTION.contains(&profile.settings.days), "invalid");
                    }
                }
                let pending = if matches!(action, "choose" | "default") {
                    session.pending = None;
                    session.sources.clear();
                    let selected = if action == "default" {
                        locations::default_base(&self.lib)?
                    } else {
                        picked.context("invalid_folder")?
                    };
                    let (location, sources) = locations::discover(&self.lib, &selected)?;
                    session.sources = sources;
                    let token = uuid();
                    let identity = disk::Dir::open(&location.base)?.identity()?;
                    session.pending = Some(Choice {
                        token: token.clone(),
                        location,
                        identity,
                    });
                    Some(token)
                } else {
                    options
                        .get("pending")
                        .map(|v| v.as_str().map(str::to_owned).context("invalid"))
                        .transpose()?
                };
                if let Some(token) = pending.as_deref() {
                    let candidate = session
                        .pending
                        .as_ref()
                        .filter(|choice| choice.token == token)
                        .context("stale")?;
                    ensure!(
                        disk::Dir::open(&candidate.location.base)?.identity()?
                            == candidate.identity,
                        "stale"
                    );
                    profile.set_destination(candidate.location.clone());
                }
                if action != "configure" {
                    return self.status(&mut session, &profile, pending.as_deref(), at);
                }
                if pending.is_some() {
                    self.configure(&mut profile)?;
                    session.pending = None;
                } else {
                    ensure!(profile.destination.is_some(), "unavailable");
                    self.save(&profile)?;
                }
            }
            "disconnect" => {
                profile = Profile {
                    removals: profile.removals,
                    ..Profile::default()
                };
                self.save(&profile)?;
                *session = Session::default();
            }
            "create" => {
                self.create(&mut session, &mut profile, Kind::Manual, at)?;
            }
            "browse" => {
                let location = Location::browse(&picked.context("invalid_folder")?)?;
                let source = locations::Source::open(location, profile.destination.as_ref())?;
                let result =
                    json!({"copies":source.summary()["copies"],"path":source.location.path()});
                session.sources = vec![source];
                return Ok(result);
            }
            "preview" | "restore" => {
                let id = id.filter(|id| digest(id)).context("invalid")?;
                let mut sources = session.sources.iter().filter(|source| source.contains(id));
                let source = sources.next();
                ensure!(sources.next().is_none(), "invalid_folder");
                let location = match source {
                    Some(source) => &source.location,
                    _ => {
                        let current = profile.destination.as_ref().context("unavailable")?;
                        current.own(&self.lib)?;
                        current
                    }
                };
                let vault = location.open(false)?;
                let version = vault.version(id)?;
                if action == "preview" {
                    // Paginating the same immutable manifest should not hash
                    // gigabytes again. A restore always reopens every object.
                    if let Some(recent) = &session.preview {
                        if recent.id == id && recent.expires > std::time::Instant::now() {
                            return recovery::preview(&self.lib, &recent.catalog, options);
                        }
                    }
                    session.preview = None;
                    let catalog = vault.load(&version.manifest)?;
                    let result = recovery::preview(&self.lib, &catalog, options)?;
                    let bytes: usize = version.manifest.content.chunks.iter().map(|c| c.raw).sum();
                    if bytes <= 16 * crate::store::MB {
                        session.preview = Some(Preview {
                            id: id.into(),
                            catalog,
                            expires: std::time::Instant::now() + Duration::from_secs(60),
                        });
                    }
                    return Ok(result);
                }
                let catalog = vault.load(&version.manifest)?;
                return recovery::restore(
                    &self.lib,
                    &catalog,
                    |key| {
                        ensure!(version.manifest.content.files.contains_key(key), "damaged");
                        vault.objects.file(key)
                    },
                    options,
                    || self.create(&mut session, &mut profile, Kind::BeforeRestore, now()),
                );
            }
            _ => bail!("unavailable"),
        }
        self.status(&mut session, &profile, None, now())
    }

    pub fn command(
        &self,
        action: &str,
        id: Option<&str>,
        options: Value,
        picked: Option<PathBuf>,
    ) -> Result<Value, String> {
        self.run(action, id, options, picked)
            .map_err(|err| code(&err).into())
    }
}
