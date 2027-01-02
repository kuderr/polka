//! Folder sync is a transport for data, never for a live SQLite connection.
//! The sole mutable file owned by a device is its own header + catalog. A
//! vector clock orders snapshots without relying on either machine's time.
mod files;
#[cfg(test)]
mod tests;
mod verified;

use crate::{
    backup::{self, MAX_CATALOG},
    store::{archive_catalog, hash, now, Shared},
};
use anyhow::{ensure, Context, Result};
use files::Folder;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

pub enum Action {
    Status,
    Connect(PathBuf),
    Tick,
    Disconnect,
    Resolve(String),
}

type Token = (String, u64);
type Clock = BTreeMap<String, u64>;
type Heads = BTreeMap<String, Head>;

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Head {
    format: u8,
    collection: String,
    writer: String,
    clock: Clock,
    updated: i64,
    digest: String,
    bytes: u64,
    items: usize,
}

struct Catalog {
    state: Value,
    digest: String,
    previous_digest: Option<String>,
    bytes: u64,
    items: usize,
    empty: bool,
}

impl Catalog {
    fn new(mut state: Value) -> Result<Self> {
        let legacy = state["format"] == 3;
        ensure!(legacy || state["format"] == 4, "damaged");
        let object = state.as_object_mut().context("damaged")?;
        // Opt in to shared fields. Credentials and future local preferences
        // must never leak when archive_snapshot evolves.
        const REQUIRED: [&str; 6] = ["folders", "items", "plans", "steps", "boards", "orders"];
        object.retain(|key, value| match key.as_str() {
            "format" | "entityTrash" => true,
            // Omit empty extensions in v3. Leave malformed values in place
            // so that no unsupported data can disappear during a transfer.
            "trashedBoards" => !value.as_array().is_some_and(Vec::is_empty),
            "tags" | "itemTags" => !legacy || !value.as_array().is_some_and(Vec::is_empty),
            key => REQUIRED.contains(&key),
        });
        backup::check_format(&state).context("damaged")?;
        let mut empty = state.get("entityTrash").is_none();
        for key in REQUIRED
            .into_iter()
            .chain(["trashedBoards", "tags", "itemTags"])
        {
            if !REQUIRED.contains(&key) && state.get(key).is_none() {
                continue;
            }
            let rows = state[key].as_array_mut().context("damaged")?;
            empty &= rows.is_empty() || (key == "plans" && rows.len() == 1 && rows[0]["id"] == 1);
            if matches!(
                key,
                "folders" | "items" | "plans" | "boards" | "trashedBoards" | "tags"
            ) {
                for row in rows {
                    let id = row["id"].as_i64().context("damaged")?;
                    ensure!(backup::valid_id(id), "damaged");
                    if key == "items" {
                        // Preview scheduling and retries belong to this machine.
                        row.as_object_mut().context("damaged")?.remove("state");
                    }
                }
            }
        }
        let items = state["items"].as_array().context("damaged")?.len();
        state.sort_all_objects();
        let data = serde_json::to_vec(&state)?;
        let bytes = data.len() as u64;
        ensure!(bytes < MAX_CATALOG, "damaged");
        Ok(Self {
            state,
            digest: hash(&data),
            previous_digest: None,
            bytes,
            items,
            empty,
        })
    }

    // Older builds stored precise geometry and removed boards under v3.
    // A matching ZIP or an upgraded local database must not look like
    // a second branch. Only do this extra pass on migration.
    fn recognize_previous(&mut self) -> Result<()> {
        if self.state["format"] == 4 {
            self.state["format"] = json!(3);
            if backup::check_format(&self.state).is_ok() {
                self.previous_digest = Some(hash(&serde_json::to_vec(&self.state)?));
            }
            self.state["format"] = json!(4);
        }
        Ok(())
    }

    fn matches(&self, digest: &str) -> bool {
        self.digest == digest || self.previous_digest.as_deref() == Some(digest)
    }

    // Older clients must stop when reading headers, before attempting to
    // resolve a conflict, publish their own branch or transfer attachments.
    fn header_format(&self) -> u8 {
        if self.state["format"] == 4 {
            2
        } else {
            1
        }
    }
}

fn covers(a: &Clock, b: &Clock) -> bool {
    b.iter()
        .all(|(k, n)| a.get(k).copied().unwrap_or_default() >= *n)
}
fn merge(clock: &mut Clock, heads: &Heads) {
    for h in heads.values() {
        for (writer, &n) in &h.clock {
            let known = clock.entry(writer.clone()).or_default();
            *known = (*known).max(n);
        }
    }
}

fn frontier(heads: &Heads) -> Vec<&Head> {
    heads
        .values()
        .filter(|h| {
            !heads
                .values()
                .any(|other| other.writer != h.writer && covers(&other.clock, &h.clock))
        })
        .collect()
}

// The cloud client can deliver files in any order, including a newer header
// before its dependencies. A gap or a rollback must never mean deletion.
fn complete(seen: &Heads, heads: &Heads) -> Result<()> {
    for prior in seen.values() {
        let h = heads.get(&prior.writer).context("waiting")?;
        ensure!(covers(&h.clock, &prior.clock), "waiting");
        ensure!(
            h == prior || h.clock[&h.writer] > prior.clock[&h.writer],
            "damaged"
        );
    }
    for h in heads.values() {
        for (writer, &seq) in &h.clock {
            if writer == &h.writer {
                continue;
            }
            let peer = heads.get(writer).context("waiting")?;
            ensure!(peer.clock[writer] >= seq, "waiting");
            if peer.clock[writer] == seq {
                ensure!(
                    h.clock != peer.clock && covers(&h.clock, &peer.clock),
                    "damaged"
                );
            }
        }
    }
    Ok(())
}

#[derive(Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Phase {
    Ready,
    Waiting,
    Conflict,
}

#[derive(Serialize, Deserialize)]
struct Version {
    id: String,
    local: bool,
    updated: i64,
    items: usize,
}

// Local-only checkpoint. The token avoids scanning the database on idle ticks.
// A new process compares a content digest instead of trusting an old revision.
#[derive(Serialize, Deserialize)]
struct Profile {
    path: PathBuf,
    collection: String,
    device: String,
    clock: Clock,
    seen: Heads,
    base: String,
    token: Token,
    pending: bool,
    updated: i64,
    state: Phase,
    challenge: String,
    versions: Vec<Version>,
    backups: Option<PathBuf>,
}

impl Profile {
    fn prepare(db: &Connection) -> Result<()> {
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS folder_sync(
            id INTEGER PRIMARY KEY CHECK(id=1), device TEXT NOT NULL, profile TEXT
        );
        CREATE TABLE IF NOT EXISTS folder_seed(
            id INTEGER PRIMARY KEY CHECK(id=1), proof TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS folder_floor(
            collection TEXT PRIMARY KEY, issued INTEGER NOT NULL DEFAULT 0,
            seen TEXT NOT NULL DEFAULT '{}'
        );",
        )?;
        db.execute(
            "INSERT OR IGNORE INTO folder_sync(id,device) VALUES(1,?)",
            [files::uuid()],
        )?;
        Ok(())
    }

    // Only the creator may seed a root without heads. Persist that fact
    // before exposing the collection marker and revoke it before publishing.
    // A disconnected device stores no path or cloud credentials in the proof.
    fn reserve(lib: &Shared, proof: String) -> Result<()> {
        let db = lib.conn()?;
        Self::prepare(&db)?;
        db.execute(
            "INSERT OR REPLACE INTO folder_seed(id,proof) VALUES(1,?)",
            [proof],
        )?;
        Ok(())
    }

    fn release_seed(&self, lib: &Shared, folder: &Folder) -> Result<()> {
        if self.pending && self.base.is_empty() {
            lib.conn()?.execute(
                "DELETE FROM folder_seed WHERE id=1 AND proof=?",
                [folder.proof()],
            )?;
        }
        Ok(())
    }

    // A disconnected device forgets the path, but never forgets which
    // versions existed there. A delayed cloud client cannot make it branch
    // from an already superseded snapshot on a later connection.
    fn disconnect(&self, lib: &Shared) -> Result<()> {
        let mut db = lib.conn()?;
        let tx = db.transaction()?;
        Self::prepare(&tx)?;
        tx.execute(
            "INSERT INTO folder_floor(collection,seen) VALUES(?,?)
             ON CONFLICT(collection) DO UPDATE SET seen=excluded.seen",
            params![self.collection, serde_json::to_string(&self.seen)?],
        )?;
        tx.execute("UPDATE folder_sync SET profile=NULL WHERE id=1", [])?;
        tx.commit()?;
        Ok(())
    }

    // Reserve BEFORE touching the shared file. A crash or I/O error between
    // rename and the local acknowledgement may leave a gap, never two
    // different versions with the same (writer, sequence).
    fn next_sequence(&self, lib: &Shared, clock: &Clock) -> Result<u64> {
        let latest = clock.get(&self.device).copied().unwrap_or_default();
        ensure!(latest < i64::MAX as u64 - 1, "damaged");
        let n = lib.conn()?.query_row(
            "INSERT INTO folder_floor(collection,issued) VALUES(?1,?2+1)
             ON CONFLICT(collection) DO UPDATE SET issued=max(issued,?2)+1
             RETURNING issued",
            params![self.collection, latest as i64],
            |row| row.get::<_, i64>(0),
        )?;
        ensure!((1..i64::MAX).contains(&n), "damaged");
        Ok(n as u64)
    }

    fn new(db: &Connection, path: PathBuf, folder: &Folder) -> Result<Self> {
        Self::prepare(db)?;
        let pending = db.query_row(
            "SELECT EXISTS(SELECT 1 FROM folder_seed WHERE id=1 AND proof=?)",
            [folder.proof()],
            |row| row.get(0),
        )?;
        let device = db.query_row("SELECT device FROM folder_sync WHERE id=1", [], |row| {
            row.get(0)
        })?;
        let seen: String = db.query_row(
            "SELECT coalesce((SELECT seen FROM folder_floor WHERE collection=?),'{}')",
            [&folder.collection],
            |row| row.get(0),
        )?;
        let p = Self {
            path,
            collection: folder.collection.clone(),
            device,
            clock: Clock::new(),
            seen: serde_json::from_str(&seen).context("damaged")?,
            base: String::new(),
            token: Token::default(),
            pending,
            updated: 0,
            state: Phase::Waiting,
            challenge: String::new(),
            versions: Vec::new(),
            backups: None,
        };
        p.save(db)?;
        Ok(p)
    }
    fn load(db: &Connection) -> Result<Option<Self>> {
        let exists: bool = db.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='folder_sync')",
            [],
            |row| row.get(0),
        )?;
        if !exists {
            return Ok(None);
        }
        let data: Option<String> = db.query_row(
            "SELECT (SELECT profile FROM folder_sync WHERE id=1)",
            [],
            |row| row.get(0),
        )?;
        data.map(|s| serde_json::from_str(&s).context("damaged"))
            .transpose()
    }
    fn save(&self, db: &Connection) -> Result<()> {
        db.execute(
            "UPDATE folder_sync SET profile=? WHERE id=1",
            params![serde_json::to_string(self)?],
        )?;
        Ok(())
    }
    fn status(&self) -> Value {
        let mut status = json!({"state":self.state,"path":self.path});
        if self.updated > 0 {
            status["updated"] = json!(self.updated);
        }
        if !self.versions.is_empty() {
            status["versions"] = json!(self.versions);
        }
        if let Some(dir) = &self.backups {
            status["backups"] = json!(dir);
        }
        status
    }
    fn waiting(&mut self, lib: &Shared) -> Result<Value> {
        if self.state != Phase::Waiting {
            self.versions.clear();
            self.challenge.clear();
            self.state = Phase::Waiting;
            self.save(&*lib.conn()?)?;
        }
        Ok(self.status())
    }
    fn accept(&mut self, heads: Heads, local: &Catalog, token: Token, pending: bool) {
        merge(&mut self.clock, &heads);
        self.seen = heads;
        self.base = local.digest.clone();
        self.token = token;
        self.pending = pending;
        self.updated = now();
        self.state = if pending {
            Phase::Waiting
        } else {
            Phase::Ready
        };
        self.challenge.clear();
        self.versions.clear();
    }
}

fn choice(challenge: &str, digest: &str) -> String {
    hash(format!("{challenge}/{digest}").as_bytes())
}

fn challenge(heads: &Heads, local: &Catalog) -> Result<String> {
    Ok(hash(&serde_json::to_vec(&(heads, &local.digest))?))
}

fn offer(lib: &Shared, p: &mut Profile, heads: Heads, local: &Catalog) -> Result<Value> {
    let key = challenge(&heads, local)?;
    if p.state != Phase::Conflict || p.challenge != key {
        let mut versions = vec![Version {
            id: choice(&key, &local.digest),
            local: true,
            updated: now(),
            items: local.items,
        }];
        let mut offered = BTreeSet::new();
        for head in frontier(&heads) {
            if !local.matches(&head.digest) && offered.insert(&head.digest) {
                versions.push(Version {
                    id: choice(&key, &head.digest),
                    local: false,
                    updated: head.updated,
                    items: head.items,
                });
            }
        }
        p.seen = heads;
        p.state = Phase::Conflict;
        p.versions = versions;
        p.challenge = key;
        p.save(&*lib.conn()?)?;
    }
    Ok(p.status())
}

struct Pass<'a> {
    lib: &'a Shared,
    p: &'a mut Profile,
    folder: &'a Folder,
    heads: Heads,
    token: Token,
}

pub(crate) fn connected(db: &Connection) -> Result<bool> {
    Ok(Profile::load(db)?.is_some())
}

pub(crate) fn replace_contents(
    tx: &rusqlite::Transaction<'_>,
    state: &Value,
    sizes: &BTreeMap<String, u64>,
) -> Result<()> {
    // Names must remain unique even during ON DELETE SET NULL.
    tx.execute_batch(
        "DELETE FROM board_trash;
         DELETE FROM boards;
         DELETE FROM folder_trash;
         DELETE FROM study_list_trash;
         DELETE FROM shelf_order;
         DELETE FROM steps;
         DELETE FROM plans WHERE id!=1;
         DELETE FROM tags;
         DELETE FROM items;
         UPDATE folders SET name=hex(randomblob(16)) || id;
         DELETE FROM folders;",
    )?;
    backup::insert_catalog(tx, state, |name| {
        sizes.get(name).copied().context("damaged")
    })
    .context("damaged")
}

fn replace_catalog(
    tx: &rusqlite::Transaction<'_>,
    remote: &Catalog,
    sizes: &BTreeMap<String, u64>,
) -> Result<()> {
    replace_contents(tx, &remote.state, sizes)?;
    // Reject unsupported fields and any non-round-trippable data before
    // committing, so a bad catalog cannot replace a working library.
    let state = serde_json::to_value(archive_catalog(tx, 0)?)?;
    ensure!(Catalog::new(state)?.digest == remote.digest, "damaged");
    Ok(())
}

impl Pass<'_> {
    // Two offline writers can publish identical boards under different
    // formats. Compare one verified v3 payload against the v4 digest, never
    // the coordinates approximately. Different digests within one format
    // are always independent branches.
    fn agreed_head<'a>(&self, incoming: &[&'a Head]) -> Result<Option<&'a Head>> {
        let current = incoming
            .iter()
            .copied()
            .max_by_key(|head| head.format)
            .context("damaged")?;
        let mut previous: Option<&Head> = None;
        for &head in incoming {
            if head.format == current.format {
                if head.digest != current.digest {
                    return Ok(None);
                }
            } else if previous.is_some_and(|prior| prior.digest != head.digest) {
                return Ok(None);
            } else {
                previous = Some(head);
            }
        }
        if let Some(head) = previous {
            if self.folder.read(head)?.digest != current.digest {
                return Ok(None);
            }
        }
        Ok(Some(current))
    }

    fn unchanged(&self) -> Result<()> {
        ensure!(self.lib.sync_token() == self.token, "busy");
        ensure!(self.folder.heads()? == self.heads, "conflict_changed");
        Ok(())
    }

    fn publish(&mut self, catalog: &Catalog) -> Result<Value> {
        self.folder.transfer(self.lib, catalog, true)?;
        let mut clock = self.p.clock.clone();
        merge(&mut clock, &self.heads);
        let seq = self.p.next_sequence(self.lib, &clock)?;
        clock.insert(self.p.device.clone(), seq);
        let head = Head {
            format: catalog.header_format(),
            collection: self.p.collection.clone(),
            writer: self.p.device.clone(),
            clock,
            updated: now(),
            digest: catalog.digest.clone(),
            bytes: catalog.bytes,
            items: catalog.items,
        };
        ensure!(self.lib.sync_token() == self.token, "busy");
        self.folder.publish(&head, catalog, &self.heads, || {
            ensure!(self.lib.sync_token() == self.token, "busy");
            self.p.release_seed(self.lib, self.folder)
        })?;
        self.heads.insert(head.writer.clone(), head);
        self.p
            .accept(self.heads.clone(), catalog, self.token.clone(), false);
        self.p.save(&*self.lib.conn()?)?;
        Ok(self.p.status())
    }

    fn apply(&mut self, remote: &Catalog, pending: bool) -> Result<Value> {
        let sizes = self.folder.transfer(self.lib, remote, false)?;
        self.unchanged()?;
        // Never hold the database lock during cloud I/O. Compare the token
        // inside the write lock too: a capture may have arrived in between.
        let mut db = self.lib.conn()?;
        ensure!(self.lib.sync_token() == self.token, "busy");
        let tx = db.transaction()?;
        replace_catalog(&tx, remote, &sizes)?;
        self.p
            .accept(self.heads.clone(), remote, self.token.clone(), pending);
        self.p.save(&tx)?;
        tx.commit()?;
        verified::forget(&self.token.0);
        self.lib.replaced(&db);
        self.token = self.lib.sync_token();
        let mut status = self.p.status();
        status["state"] = json!("changed");
        Ok(status)
    }

    fn resolve(&mut self, local: &Catalog, id: &str) -> Result<Value> {
        let key = challenge(&self.heads, local)?;
        ensure!(
            self.p.state == Phase::Conflict
                && self.p.challenge == key
                && self.p.versions.iter().any(|v| v.id == id),
            "conflict_changed"
        );

        // A known read-only writer must not change the local checkout.
        self.folder.check_publish(&self.p.device)?;
        // Save standalone, importable copies of every branch first. The
        // checkout can be retried if the cloud changes while copying media.
        self.p.backups = Some(files::save_conflict(
            self.lib,
            local,
            true,
            &choice(&key, &local.digest),
        )?);
        let mut saved = BTreeSet::new();
        let mut selected = None;
        for head in frontier(&self.heads) {
            if !local.matches(&head.digest) && saved.insert(&head.digest) {
                let other = self.folder.read(head)?;
                let sizes = self.folder.transfer(self.lib, &other, false)?;
                // A selected local branch may supersede this remote snapshot.
                // Verify that its recovery ZIP can actually be restored first.
                {
                    let mut db = self.lib.conn()?;
                    ensure!(self.lib.sync_token() == self.token, "busy");
                    let tx = db.transaction()?;
                    replace_catalog(&tx, &other, &sizes)?;
                    tx.rollback()?;
                }
                files::save_conflict(self.lib, &other, false, &choice(&key, &head.digest))?;
                if choice(&key, &head.digest) == id {
                    selected = Some(other);
                }
            }
        }
        self.unchanged()?;
        if choice(&key, &local.digest) == id {
            return self.publish(local);
        }
        let selected = selected.context("conflict_changed")?;
        // Persist the choice and a pending publication in the very same
        // transaction as the replacement. Even a failed write or a crash
        // here cannot lose the choice or leave the UI on a stale generation.
        let mut changed = self.apply(&selected, true)?;
        if self.publish(&selected).is_err() {
            // A late disk failure still requires the UI to reload, and the
            // durable pending state makes the next tick retry publication.
            changed["pending"] = json!(true);
        }
        Ok(changed)
    }

    fn step(&mut self, resolve: Option<&str>, allow_pull: bool) -> Result<Value> {
        if resolve.is_some() {
            ensure!(allow_pull, "busy");
            ensure!(
                self.p.state == Phase::Conflict && self.heads == self.p.seen,
                "conflict_changed"
            );
        }
        complete(&self.p.seen, &self.heads)?;
        if !self.heads.is_empty() {
            self.p.release_seed(self.lib, self.folder)?;
        }
        ensure!(!self.heads.is_empty() || self.p.pending, "waiting");
        if self.p.state == Phase::Ready && self.token == self.p.token && self.heads == self.p.seen {
            return Ok(self.p.status());
        }
        let mut local = Catalog::new(self.lib.archive_snapshot()?)?;
        let incoming: Vec<_> = frontier(&self.heads)
            .into_iter()
            .filter(|h| !covers(&self.p.clock, &h.clock))
            .collect();
        if incoming.iter().any(|h| h.format == 1)
            || (self.p.base != local.digest
                && self
                    .p
                    .seen
                    .values()
                    .any(|h| h.format == 1 && h.digest == self.p.base))
        {
            local.recognize_previous()?;
        }
        ensure!(self.lib.sync_token() == self.token, "busy");
        if let Some(id) = resolve {
            return self.resolve(&local, id);
        }
        let fresh = self.p.base.is_empty();
        let dirty = if fresh {
            !local.empty
        } else {
            self.p.pending || !local.matches(&self.p.base)
        };
        if incoming.is_empty() {
            if dirty || self.p.pending {
                return self.publish(&local);
            }
        } else if incoming.iter().any(|h| !local.matches(&h.digest)) {
            // A newly created, still empty folder may be seeded by the
            // second device. Later empty versions represent real deletions.
            if fresh
                && dirty
                && self.heads.len() == 1
                && incoming[0].clock[&incoming[0].writer] == 1
                && incoming[0].items == 0
                && self.folder.read(incoming[0])?.empty
            {
                return self.publish(&local);
            }
            let mut merged = Clock::new();
            for head in &incoming {
                for (writer, &seq) in &head.clock {
                    let n = merged.entry(writer.clone()).or_default();
                    *n = (*n).max(seq);
                }
            }
            if dirty || !covers(&merged, &self.p.clock) {
                return offer(self.lib, self.p, self.heads.clone(), &local);
            }
            let Some(agreed) = self.agreed_head(&incoming)? else {
                return offer(self.lib, self.p, self.heads.clone(), &local);
            };
            if !allow_pull {
                return self.p.waiting(self.lib);
            }
            let other = self.folder.read(agreed)?;
            return self.apply(&other, false);
        } else if self.p.pending {
            return self.publish(&local);
        } else if self.p.base != local.digest {
            // A ZIP restore can match the incoming digest before the cloud
            // delivers its objects. Validate this first checkout without
            // replacing the database or pushing a missing object. A peer
            // confirming an already accepted digest needs no media scan.
            for head in incoming {
                self.folder.read(head)?;
            }
            self.folder.transfer(self.lib, &local, false)?;
            self.unchanged()?;
        }
        self.p
            .accept(self.heads.clone(), &local, self.token.clone(), false);
        self.p.save(&*self.lib.conn()?)?;
        Ok(self.p.status())
    }
}

fn perform(lib: &Shared, action: Action, allow_pull: bool) -> Result<Value> {
    let mut profile = Profile::load(&*lib.conn()?)?;
    let off = json!({"state":"off"});
    let resolve = match action {
        Action::Status => return Ok(profile.as_ref().map(Profile::status).unwrap_or(off)),
        Action::Disconnect => {
            verified::forget(&lib.sync_token().0);
            if let Some(p) = profile {
                p.disconnect(lib)?;
            }
            return Ok(off);
        }
        Action::Connect(path) => {
            if let Some(p) = &profile {
                ensure!(p.path == path, "invalid_folder");
            } else {
                let folder = Folder::open(lib, &path, true)?;
                profile = Some(Profile::new(&*lib.conn()?, path, &folder)?);
            }
            None
        }
        Action::Tick => None,
        Action::Resolve(id) => Some(id),
    };
    let Some(mut p) = profile else {
        ensure!(resolve.is_none(), "conflict_changed");
        return Ok(off);
    };
    let step = (|| {
        let folder = Folder::open(lib, &p.path, false)?;
        ensure!(folder.collection == p.collection, "invalid_folder");
        let heads = folder.heads()?;
        Pass {
            lib,
            p: &mut p,
            folder: &folder,
            heads,
            token: lib.sync_token(),
        }
        .step(resolve.as_deref(), allow_pull)
    })();
    match step {
        Err(err) if err.to_string() == "waiting" => p.waiting(lib),
        other => other,
    }
}

/// The desktop serializes calls. Status and Disconnect are strictly local.
/// A changed result asks the caller to reload all views of this library.
pub fn run(lib: &Shared, action: Action, allow_pull: bool) -> Result<Value> {
    perform(lib, action, allow_pull).map_err(|err| {
        let code = err.to_string();
        match code.as_str() {
            "folder_missing" | "invalid_folder" | "busy" | "damaged" | "unsupported"
            | "conflict_changed" => {
                anyhow::anyhow!(code)
            }
            _ => anyhow::anyhow!("io"),
        }
    })
}
