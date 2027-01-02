use crate::metadata;
use anyhow::{anyhow, bail, ensure, Context, Result};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
mod folder_upload;
pub(crate) use folder_upload::FolderUpload;
mod long_notes;
pub(crate) mod material_filter;
mod versions;
pub(crate) use long_notes::alias as search_alias;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::Write;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex, RwLock,
    },
    time::{SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;
pub(crate) use versions::{check_generation, check_version, entity_version, generation, Conflict};

pub const MB: usize = 1024 * 1024;
pub type Shared = Arc<Library>;
pub struct Library {
    pub root: PathBuf,
    // Keep the optional WAL reader tied to this open library. Drop it before
    // the writer so SQLite can checkpoint on shutdown.
    archive_reader: Option<Mutex<Connection>>,
    pub db: Mutex<Connection>,
    // ZIP restore owns the DB first, then this gate until commit or rollback.
    // Never acquire the DB while holding a shared guard.
    pub(crate) media_gate: RwLock<()>,
    pub key: String,
    pub clip: String,
    pub(crate) agent_key: String,
    pub(crate) agent_keys: crate::agents::Keys,
    long_notes: long_notes::Index,
    rev: AtomicU64,
    notices: tokio::sync::Notify,
    // Changes are local to the current connection. A new process forces a full refresh.
    instance: RwLock<String>,
    changes_valid: std::sync::atomic::AtomicBool,
    passes: Mutex<std::collections::VecDeque<WebPass>>,
    _lock: fs::File,
}
struct WebPass {
    code: String,
    created: std::time::Instant,
    login: crate::Login,
}
pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}
pub fn default_dir() -> PathBuf {
    if let Some(s) = std::env::var_os("POLKA_DATA") {
        return s.into();
    }
    directories::BaseDirs::new()
        .expect("No app data directory")
        .data_local_dir()
        .join("Polka")
        .join("Library")
}
fn existing_key(path: &Path) -> Result<Option<String>> {
    let val = match fs::read_to_string(path) {
        Ok(value) => value,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.into()),
    };
    ensure!(
        val.len() == 64 && val.bytes().all(|v| v.is_ascii_hexdigit()),
        "Неверный формат ключа"
    );
    Ok(Some(val))
}

fn new_key(path: &Path) -> Result<String> {
    let val = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let mut f = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
    f.write_all(val.as_bytes())?;
    f.as_file().sync_all()?;
    f.persist_noclobber(path)?;
    Ok(val)
}
pub fn clean(s: &str, n: usize) -> String {
    s.trim().chars().filter(|c| *c != '\0').take(n).collect()
}
fn required(s: &str, n: usize) -> Result<String> {
    let s = clean(s, n);
    ensure!(!s.is_empty(), "Введите название");
    Ok(s)
}
pub fn hash(data: &[u8]) -> String {
    format!("{:x}", Sha256::digest(data))
}
pub fn valid_hash(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|x| x.is_ascii_hexdigit())
}
pub fn canonical(s: &str) -> Result<(String, String)> {
    ensure!(s.len() < 16384, "Слишком длинный адрес");
    stored_url(s)
}
// Percent-encoding a valid UTF-8 URL can expand each byte to three ASCII
// characters. An exported address must remain importable and editable.
pub fn stored_url(s: &str) -> Result<(String, String)> {
    ensure!(s.len() <= 3 * 16384, "Слишком длинный адрес");
    let mut url = url::Url::parse(s.trim()).context("Проверьте ссылку")?;
    ensure!(
        matches!(url.scheme(), "http" | "https")
            && url.host_str().is_some()
            && url.username().is_empty()
            && url.password().is_none(),
        "Нужна ссылка HTTP или HTTPS без логина и пароля"
    );
    let source = url.to_string();
    ensure!(source.len() <= 3 * 16384, "Слишком длинный адрес");
    let pairs = url
        .query()
        .unwrap_or("")
        .split('&')
        .filter(|v| {
            let k = v.split('=').next().unwrap_or("").to_ascii_lowercase();
            !k.starts_with("utm_")
                && !matches!(
                    k.as_str(),
                    "fbclid" | "gclid" | "yclid" | "mc_cid" | "mc_eid"
                )
        })
        .collect::<Vec<_>>()
        .join("&");
    url.set_query(if pairs.is_empty() { None } else { Some(&pairs) });
    if let Some(id) = metadata::youtube_id(&url) {
        let t = url
            .query_pairs()
            .find(|(k, _)| k == "t" || k == "start")
            .map(|(_, v)| v.into_owned())
            .unwrap_or_default();
        // Old libraries could already have both ?t=23s and #t=23s with
        // different notes. Keep distinct storage keys and compare by second
        // only for new inserts and edits. The query takes precedence.
        if t.is_empty() {
            if let Some(time) = url.fragment().and_then(fragment_time) {
                return Ok((source, format!("youtube:{id}#:{time}")));
            }
        }
        return Ok((source, format!("youtube:{id}:{t}")));
    }
    Ok((source, url.to_string()))
}
// YouTube accepts both seconds and h/m/s values. Compare these without
// changing stored keys: archives from earlier releases may contain multiple
// distinct, annotated cards for the same second. Never merge those on restore.
fn playhead(value: &str) -> Option<u64> {
    if !value.is_empty() && value.bytes().all(|c| c.is_ascii_digit()) {
        return value.parse().ok();
    }
    let mut rest = value;
    let mut result = 0u64;
    for (unit, multiplier) in [('h', 3600), ('m', 60), ('s', 1)] {
        if let Some((digits, tail)) = rest.split_once(unit) {
            if digits.is_empty() || !digits.bytes().all(|c| c.is_ascii_digit()) {
                return None;
            }
            result = result.checked_add(digits.parse::<u64>().ok()?.checked_mul(multiplier)?)?;
            rest = tail;
        }
    }
    (!value.is_empty() && rest.is_empty()).then_some(result)
}

fn fragment_time(fragment: &str) -> Option<String> {
    url::form_urlencoded::parse(fragment.as_bytes())
        .find(|(k, v)| (k == "t" || k == "start") && playhead(v).is_some())
        .map(|(_, v)| v.into_owned())
}

// The archive reader rebuilds keys from URLs. Apply the same rule once to
// existing databases, including cards in the trash. No item or note is merged.
fn migrate_fragment_times(db: &mut Connection) -> Result<()> {
    if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM prefs WHERE name='fragment_times')",
        [],
        |row| row.get::<_, bool>(0),
    )? {
        return Ok(());
    }
    let tx = db.transaction()?;
    {
        let mut select = tx.prepare(
            "SELECT id,url FROM items WHERE canonical GLOB 'youtube:*:' AND instr(url,'#')>0",
        )?;
        let mut rows = select.query([])?;
        let mut keys = Vec::new();
        while let Some(row) = rows.next()? {
            let url: String = row.get(1)?;
            if let Ok((_, key)) = stored_url(&url) {
                if key.starts_with("youtube:") && key.contains("#:") {
                    keys.push((row.get::<_, i64>(0)?, key));
                }
            }
        }
        drop(rows);
        let mut update = tx.prepare("UPDATE items SET canonical=? WHERE id=?")?;
        for (id, key) in keys {
            update.execute(params![key, id])?;
        }
    }
    tx.execute(
        "INSERT INTO prefs(name,value) VALUES('fragment_times',1)",
        [],
    )?;
    tx.commit()?;
    Ok(())
}

pub(crate) fn find_url(db: &Connection, key: &str) -> Result<Option<i64>> {
    let exact = db
        .prepare_cached("SELECT id FROM items WHERE canonical=? AND canonical<>'' AND trashed=0")?
        .query_row([key], |r| r.get(0))
        .optional()?;
    if exact.is_some() {
        return Ok(exact);
    }
    let Some((video, offset)) = key.strip_prefix("youtube:").and_then(|s| s.split_once(':')) else {
        return Ok(None);
    };
    let Some(second) = playhead(offset) else {
        return Ok(None);
    };
    // youtube_id has validated the ID. GLOB uses the canonical index for this
    // literal prefix and never interprets '_' in an ID as a wildcard.
    let mut q = db.prepare_cached(
        "SELECT id,canonical FROM items WHERE canonical<>'' AND trashed=0 AND canonical GLOB ? ORDER BY id"
    )?;
    let video = video.strip_suffix('#').unwrap_or(video);
    let mut rows = q.query([format!("youtube:{video}[:#]*")])?;
    while let Some(row) = rows.next()? {
        let other: String = row.get(1)?;
        if other.splitn(3, ':').nth(2).and_then(playhead) == Some(second) {
            return Ok(Some(row.get(0)?));
        }
    }
    Ok(None)
}

fn opt(id: i64) -> Option<i64> {
    (id > 0).then_some(id)
}
pub fn folder_exists(db: &Connection, id: i64) -> Result<()> {
    ensure!(
        id == 0
            || db.query_row(
                "SELECT EXISTS(SELECT 1 FROM folders WHERE id=?)",
                [id],
                |r| r.get::<_, bool>(0)
            )?,
        "Папка не найдена"
    );
    Ok(())
}
fn duplicate_attachment(db: &Connection, blob: &str) -> Result<Option<i64>> {
    Ok(db
        .query_row(
            "SELECT id FROM items WHERE attachment=? AND trashed=0",
            [blob],
            |r| r.get(0),
        )
        .optional()?)
}
fn insert_attachment(
    db: &Connection,
    folder: i64,
    name: &str,
    blob: &str,
    thumb: &str,
    size: usize,
) -> Result<i64> {
    let kind = if thumb.is_empty() { "file" } else { "image" };
    db.execute(
        "INSERT INTO items(folder,kind,title,filename,attachment,cover,size,created,updated)
         VALUES(?1,?2,?3,?3,?4,?5,?6,?7,?7)",
        params![opt(folder), kind, name, blob, thumb, size as i64, now()],
    )?;
    Ok(db.last_insert_rowid())
}
fn check_parent(db: &Connection, child: i64, mut parent: i64) -> Result<()> {
    ensure!(parent >= 0, "Некорректная папка");
    let mut seen = std::collections::HashSet::new();
    while parent != 0 {
        ensure!(
            child != parent && seen.insert(parent),
            "Нельзя переместить папку в себя или её подпапку"
        );
        parent = db
            .query_row(
                "SELECT ifnull(parent,0) FROM folders WHERE id=?",
                [parent],
                |r| r.get(0),
            )
            .context("Папка не найдена")?;
    }
    Ok(())
}
#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub(crate) struct Upload {
    pub folder: i64,
    pub plan: i64,
    pub name: String,
    pub cover: i64,
    pub generation: String,
    pub tag_ids: Vec<i64>,
    pub tag_names: Vec<String>,
}
#[derive(Default, Debug, Deserialize, Serialize, Clone)]
#[serde(default)]
pub struct Entry {
    pub title: String,
    pub url: String,
    pub body: String,
    pub screenshot: String,
    pub tag_ids: Vec<i64>,
    pub tag_names: Vec<String>,
}

#[derive(Default, Deserialize, Serialize, Debug)]
#[serde(default)]
pub struct Request {
    pub op: String,
    pub since: u64,
    pub incremental: bool,
    #[serde(rename = "itemRows")]
    pub item_rows: u8,
    #[serde(rename = "bodyPreview")]
    pub body_preview: u8,
    pub terms: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) filter: Option<material_filter::MaterialFilter>,
    pub count_only: bool,
    pub board_format: u8,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub history_token: String,
    pub source_board: i64,
    pub node: Option<String>,
    pub offset: u32,
    pub limit: Option<u32>,
    pub instance: String,
    pub generation: String,
    pub id: i64,
    pub folder: i64,
    pub name: String,
    pub url: String,
    pub title: String,
    pub body: String,
    pub items: Vec<Entry>,
    pub ids: Vec<i64>,
    pub origins: Vec<[i64; 2]>,
    pub tag_ids: Vec<i64>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) groups: Vec<crate::tags::MaterialTagGroup>,
    pub previous_tag_ids: Option<Vec<i64>>,
    pub tag_names: Vec<String>,
    pub color: String,
    pub mode: String,
    pub to_version: i64,
    pub dry_run: bool,
    #[serde(skip)]
    pub(crate) agent: bool,
    pub plan: i64,
    pub done: bool,
    pub trashed: bool,
    pub to: i64,
    pub version: i64,
    pub scope: i64,
    pub scene: Option<crate::board::Scene>,
}
pub(crate) fn list(db: &Connection, sql: &str, fields: &str) -> Result<Vec<Value>> {
    let names: Vec<_> = fields.split_whitespace().collect();
    let mut q = db.prepare(sql)?;
    let result = q
        .query_map([], |r| {
            let mut m = serde_json::Map::new();
            for (i, key) in names.iter().enumerate() {
                use rusqlite::types::ValueRef::*;
                let value = match r.get_ref(i)? {
                    Integer(n) => Value::from(n),
                    Text(t) => Value::from(String::from_utf8_lossy(t)),
                    _ => Value::Null,
                };
                m.insert((*key).to_owned(), value);
            }
            Ok(Value::Object(m))
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(result)
}
mod catalog;
pub(crate) use catalog::archive_catalog;
pub use catalog::snapshot;

pub fn previews(db: &Connection) -> Result<bool> {
    Ok(
        db.query_row("SELECT value FROM prefs WHERE name='previews'", [], |r| {
            r.get::<_, i64>(0)
        })? != 0,
    )
}
fn add_steps(db: &Connection, plan: i64, ids: &[i64]) -> Result<usize> {
    let mut n = 0;
    for id in ids {
        n+=db.execute("INSERT OR IGNORE INTO steps(plan,item,position) VALUES (?1,?2,(SELECT coalesce(max(position),0)+1 FROM steps WHERE plan=?1))",params![plan,id])?;
    }
    Ok(n)
}
fn result(count: usize, ids: &[i64], repeats: &[i64]) -> Value {
    json!({"count":count,"ids":ids,"duplicates":repeats})
}

impl Library {
    pub fn open(root: PathBuf) -> Result<Shared> {
        // Never treat arbitrary files in a custom path as orphaned Polka data.
        let database = root.join("polka.sqlite");
        let files = root.join("files");
        if files.exists() {
            ensure!(
                files.symlink_metadata()?.is_dir(),
                "Папка вложений недоступна"
            );
            ensure!(
                database.is_file() || fs::read_dir(&files)?.next().is_none(),
                "В каталоге уже есть вложения без базы. Укажите отдельную папку Polka"
            );
        }
        #[cfg(unix)]
        let private_folder = !root.exists() || fs::read_dir(&root)?.next().is_none();
        fs::create_dir_all(&files)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if private_folder {
                fs::set_permissions(&root, fs::Permissions::from_mode(0o700))?;
            }
        }
        let lock = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(root.join("instance.lock"))?;
        fs2::FileExt::try_lock_exclusive(&lock)
            .context("Библиотека уже открыта. Подключитесь к работающему серверу.")?;
        let mut db = Connection::open(&database)?;
        let version: i64 = db.pragma_query_value(None, "user_version", |r| r.get(0))?;
        ensure!(
            (0..=4).contains(&version),
            "Для этой библиотеки нужна более новая версия Polka"
        );
        // A nonempty database of unknown origin is not a fresh profile.
        if version == 0 {
            ensure!(
                !db.prepare("SELECT 1 FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'")?
                    .exists([])?,
                "Неизвестный формат базы. Укажите отдельную папку Polka"
            );
        }
        // Discover an unreadable or conflicting key before any upgrade.
        // Generate missing keys only after the database is ready.
        let access_path = root.join("access.key");
        let clip_path = root.join("capture.key");
        let access_key = existing_key(&access_path)?;
        let capture_key = existing_key(&clip_path)?;
        ensure!(
            access_key.is_none() || access_key != capture_key,
            "Для расширения нужен отдельный ключ"
        );
        if (1..4).contains(&version) {
            crate::recovery::upgrade(&mut db, &root, version)?;
        } else {
            Self::prepare_schema(&mut db, version)?;
        }
        // Keep the per-session change tracker and SQLite's temporary work in
        // memory. Large imports otherwise spill small writes for every card.
        // Set this before creating any TEMP objects. The library stays on disk
        // with WAL and synchronous=FULL.
        // A 4 MiB target on this connection reduces page spills while restoring
        // a large set of links in arbitrary URL order. Readers keep the default.
        db.execute_batch("PRAGMA temp_store=MEMORY; PRAGMA cache_size=-4096;")?;
        // Temporary triggers participate in the same transaction, including rollbacks
        // and implicit updates by foreign keys. New IDs are stamped after commit.
        db.execute_batch(
            "CREATE TEMP TABLE card_changes(id INTEGER PRIMARY KEY, rev INTEGER NOT NULL);
        CREATE INDEX temp.changes_revision ON card_changes(rev);",
        )?;
        for (event, record) in [("INSERT", "new"), ("UPDATE", "new"), ("DELETE", "old")] {
            db.execute_batch(&format!(
                "CREATE TEMP TRIGGER mark_{event} AFTER {event} ON main.items
            BEGIN INSERT INTO card_changes(id,rev) VALUES ({record}.id,0)
            ON CONFLICT(id) DO UPDATE SET rev=0; END;"
            ))?;
        }
        for (event, record) in [("INSERT", "new"), ("DELETE", "old")] {
            db.execute_batch(&format!(
                "CREATE TEMP TRIGGER mark_tag_{event} AFTER {event} ON main.item_tags
                 BEGIN INSERT INTO card_changes(id,rev) VALUES ({record}.item,0)
                   ON CONFLICT(id) DO UPDATE SET rev=0; END;"
            ))?;
        }
        let key = match access_key {
            Some(key) => key,
            None => new_key(&access_path)?,
        };
        let clip = match capture_key {
            Some(key) => key,
            None => new_key(&clip_path)?,
        };
        ensure!(key != clip, "Для расширения нужен отдельный ключ");
        Ok(Arc::new(Self {
            root,
            archive_reader: catalog::archive_reader(&database),
            db: Mutex::new(db),
            media_gate: RwLock::new(()),
            key,
            clip,
            agent_keys: Default::default(),
            agent_key: format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple()),
            long_notes: Default::default(),
            rev: AtomicU64::new(now() as u64),
            notices: tokio::sync::Notify::new(),
            instance: RwLock::new(Uuid::new_v4().simple().to_string()),
            changes_valid: std::sync::atomic::AtomicBool::new(true),
            passes: Mutex::new(std::collections::VecDeque::new()),
            _lock: lock,
        }))
    }
    pub(crate) fn prepare_schema(db: &mut Connection, version: i64) -> Result<()> {
        db.execute_batch(
            "PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;",
        )?;
        // Never leave an interrupted first launch looking like an unknown,
        // unversioned database. The base tables and their version commit together.
        let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        tx.execute_batch("CREATE TABLE IF NOT EXISTS folders(id INTEGER PRIMARY KEY AUTOINCREMENT,parent INTEGER REFERENCES folders(id) ON DELETE SET NULL,name TEXT NOT NULL);
        CREATE UNIQUE INDEX IF NOT EXISTS distinct_folder ON folders(coalesce(parent,0),name);
        CREATE TABLE IF NOT EXISTS items(
            id INTEGER PRIMARY KEY AUTOINCREMENT,folder INTEGER REFERENCES folders(id) ON DELETE SET NULL,
            kind TEXT NOT NULL,title TEXT NOT NULL,url TEXT NOT NULL DEFAULT '',canonical TEXT NOT NULL DEFAULT '',
            body TEXT NOT NULL DEFAULT '',description TEXT NOT NULL DEFAULT '',filename TEXT NOT NULL DEFAULT '',
            attachment TEXT NOT NULL DEFAULT '',cover TEXT NOT NULL DEFAULT '',size INTEGER NOT NULL DEFAULT 0,
            state TEXT NOT NULL DEFAULT 'ready',created INTEGER NOT NULL,updated INTEGER NOT NULL,
            trashed INTEGER NOT NULL DEFAULT 0,manual INTEGER NOT NULL DEFAULT 0);
        CREATE UNIQUE INDEX IF NOT EXISTS distinct_url ON items(canonical) WHERE canonical<>'' AND trashed=0;
        CREATE INDEX IF NOT EXISTS by_folder ON items(folder,trashed);
        -- Put id before the filters to preserve the order of tied timestamps.
        -- MCP can skip rows outside the folder or kind before reading their text.
        DROP INDEX IF EXISTS by_created;
        CREATE INDEX IF NOT EXISTS by_recent ON items(created,id,folder,kind) WHERE trashed=0;
        CREATE TABLE IF NOT EXISTS plans(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE);
        CREATE TABLE IF NOT EXISTS steps(plan INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,item INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,position INTEGER NOT NULL,done INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(plan,item));
        CREATE INDEX IF NOT EXISTS by_plan_position ON steps(plan, position);
        CREATE INDEX IF NOT EXISTS steps_by_item ON steps(item);
        CREATE INDEX IF NOT EXISTS by_state ON items(state,trashed);
        CREATE INDEX IF NOT EXISTS by_attachment ON items(attachment) WHERE trashed=0;
        CREATE TABLE IF NOT EXISTS prefs(name TEXT PRIMARY KEY,value INTEGER NOT NULL);
        INSERT OR IGNORE INTO plans VALUES(1,'На сегодня');
        INSERT OR IGNORE INTO prefs VALUES('previews',1);
        INSERT OR IGNORE INTO prefs VALUES('agents',2);
        UPDATE items SET state='pending' WHERE state='fetching';
        UPDATE items SET state='cover_pending' WHERE state='cover_fetching';")?;
        if version < 2 {
            tx.execute_batch("ALTER TABLE items ADD COLUMN original_cover TEXT NOT NULL DEFAULT ''; PRAGMA user_version=2;")?;
        }
        tx.commit()?;
        crate::board::migrate(db)?;
        crate::tags::migrate(db)?;
        crate::agents::entities::migrate(db)?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS agent_receipts(
            request_key TEXT PRIMARY KEY, digest TEXT NOT NULL, result TEXT NOT NULL);",
        )?;
        versions::migrate(db)?;
        migrate_fragment_times(db)?;
        Ok(())
    }

    pub fn conn(&self) -> Result<std::sync::MutexGuard<'_, Connection>> {
        self.db
            .lock()
            .map_err(|_| anyhow!("Ошибка состояния библиотеки"))
    }
    pub fn sync_token(&self) -> (String, u64) {
        let instance = self.instance.read().unwrap_or_else(|e| e.into_inner());
        (instance.clone(), self.rev.load(Ordering::SeqCst))
    }
    // Called with the connection still held after atomically replacing its contents.
    // Even matching item numbers may refer to a different branch of this library.
    pub fn replaced(&self, db: &Connection) {
        let mut instance = self.instance.write().unwrap_or_else(|e| e.into_inner());
        *instance = Uuid::new_v4().simple().to_string();
        self.changes_valid.store(
            db.execute("DELETE FROM card_changes", []).is_ok(),
            Ordering::SeqCst,
        );
        self.changed(db);
    }
    pub fn changed(&self, db: &Connection) {
        let revision = self.rev.fetch_add(1, Ordering::SeqCst) + 1;
        self.long_notes.invalidate();
        if db
            .execute(
                "UPDATE card_changes SET rev=? WHERE rev=0",
                [revision as i64],
            )
            .is_err()
        {
            self.changes_valid.store(false, Ordering::SeqCst);
        }
        self.notices.notify_waiters();
    }
    // Register before checking the revision so a concurrent commit cannot slip
    // between the check and the wait. No SQLite lock is held while a tab idles.
    pub async fn watch(&self, since: u64, instance: &str) -> Value {
        let changed = self.notices.notified();
        let (current, rev) = self.sync_token();
        if instance == current && since == rev {
            let _ = tokio::time::timeout(std::time::Duration::from_secs(15), changed).await;
        }
        let (instance, rev) = self.sync_token();
        json!({"instance":instance, "rev":rev})
    }
    // The short-lived code can only return the credential that issued it.
    pub(crate) fn open_web(&self, login: crate::Login) -> Result<Value> {
        let code = Uuid::new_v4().simple().to_string();
        let mut passes = self
            .passes
            .lock()
            .map_err(|_| anyhow!("Не получилось подготовить вход"))?;
        passes.retain(|p| p.created.elapsed().as_secs() < 60);
        if passes.len() >= 16 {
            passes.pop_front();
        }
        passes.push_back(WebPass {
            code: code.clone(),
            created: std::time::Instant::now(),
            login,
        });
        Ok(json!({"pass":code}))
    }
    pub(crate) fn redeem(&self, pass: &str) -> Option<crate::Login> {
        use subtle::ConstantTimeEq;
        if pass.len() != 32 {
            return None;
        }
        let mut pending = self.passes.lock().ok()?;
        let pos = pending
            .iter()
            .position(|p| bool::from(p.code.as_bytes().ct_eq(pass.as_bytes())))?;
        pending
            .remove(pos)
            .filter(|p| p.created.elapsed().as_secs() < 60)
            .map(|p| p.login)
    }
    pub fn file(&self, name: &str) -> Result<PathBuf> {
        ensure!(valid_hash(name), "Неверное имя файла");
        Ok(self.root.join("files").join(name))
    }
    pub fn store(&self, data: &[u8]) -> Result<String> {
        let id = hash(data);
        let p = self.file(&id)?;
        // A concurrent import may still have to undo a newly published file.
        let _media = self.media_gate.read().unwrap_or_else(|e| e.into_inner());
        if !p.exists() {
            let mut f = tempfile::NamedTempFile::new_in(p.parent().unwrap())?;
            f.write_all(data)?;
            f.as_file().sync_data()?;
            if let Err(e) = f.persist_noclobber(&p) {
                if !p.exists() {
                    return Err(e.into());
                }
            }
        }
        Ok(id)
    }
    pub fn upload(
        &self,
        folder: i64,
        filename: &str,
        cover_for: i64,
        data: &[u8],
        plan: i64,
    ) -> Result<Value> {
        self.upload_checked(folder, filename, cover_for, data, plan, "")
    }
    pub fn upload_checked(
        &self,
        folder: i64,
        filename: &str,
        cover_for: i64,
        data: &[u8],
        plan: i64,
        generation: &str,
    ) -> Result<Value> {
        self.upload_to(
            &Upload {
                folder,
                plan,
                name: filename.into(),
                cover: cover_for,
                generation: generation.into(),
                ..Default::default()
            },
            data,
        )
    }
    pub(crate) fn upload_to(&self, destination: &Upload, data: &[u8]) -> Result<Value> {
        let Upload {
            folder,
            plan,
            cover: cover_for,
            ..
        } = *destination;
        let filename = &destination.name;
        let generation = &destination.generation;
        let tagged = !destination.tag_ids.is_empty() || !destination.tag_names.is_empty();
        ensure!(
            !tagged || (cover_for == 0 && !generation.is_empty()),
            "Проверьте список тегов"
        );
        if !generation.is_empty() {
            let db = self.conn()?;
            check_generation(&db, generation)?;
        }
        ensure!(
            !data.is_empty() && data.len() <= 128 * MB,
            "Нужен непустой файл до 128 МБ"
        );
        let name = required(filename.rsplit(['/', '\\']).next().unwrap_or(""), 220)?;
        let thumb = metadata::thumbnail(data)
            .ok()
            .map(|b| self.store(&b))
            .transpose()?
            .unwrap_or_default();
        if cover_for != 0 {
            ensure!(
                !thumb.is_empty(),
                "Нужна обложка PNG, JPG, WebP, GIF или BMP"
            );
            let original = self.store(data)?;
            let db = self.conn()?;
            check_generation(&db, generation)?;
            let changed = db.execute(
                "UPDATE items SET cover=?1,manual=manual|2,updated=max(updated+1,?3),original_cover=?4
                 WHERE id=?2 AND (cover<>?1 OR (manual&2)=0 OR original_cover<>?4)",
                params![thumb, cover_for, now(), original],
            )?;
            if changed == 0 {
                ensure!(
                    db.prepare_cached("SELECT 1 FROM items WHERE id=?")?
                        .exists([cover_for])?,
                    "Материал не найден"
                );
            } else {
                self.changed(&db);
            }
            return Ok(json!({"count":1,"id":cover_for}));
        }
        let blob = self.store(data)?;
        let mut db = self.conn()?;
        let tx = db.transaction()?;
        check_generation(&tx, generation)?;
        folder_exists(&tx, folder)?;
        let dupe = duplicate_attachment(&tx, &blob)?;
        let before = tx.total_changes();
        let r = if let Some(id) = dupe {
            if plan > 0 {
                add_steps(&tx, plan, &[id])?;
            }
            result(0, &[], &[id])
        } else {
            let id = insert_attachment(&tx, folder, &name, &blob, &thumb, data.len())?;
            if plan > 0 {
                add_steps(&tx, plan, &[id])?;
            }
            if tagged {
                crate::tags::assign(
                    &tx,
                    &[id],
                    &destination.tag_ids,
                    &destination.tag_names,
                    "add",
                )?;
            }
            result(1, &[id], &[])
        };
        if tx.total_changes() == before {
            return Ok(r);
        }
        tx.commit()?;
        self.changed(&db);
        Ok(r)
    }
    pub fn execute(&self, req: Request) -> Result<Value> {
        if req.op == "filterMaterials" {
            return self.filter_materials(
                &req.generation,
                req.filter.context("Укажите фильтр")?,
                req.count_only,
            );
        }
        if req.op == "bodySearch" {
            return self.search_long_notes(&req.generation, &req.terms, &req.ids);
        }
        if req.op == "cardBody" {
            let db = self.conn()?;
            ensure!(
                !req.generation.is_empty(),
                "Библиотека изменилась. Скопируй ввод и открой окно заново."
            );
            check_generation(&db, &req.generation)?;
            let body = db
                .prepare_cached(
                    "SELECT body FROM items WHERE id=?1 AND updated=?2 AND (trashed<>0)=?3",
                )?
                .query_row(params![req.id, req.version, req.trashed], |row| {
                    row.get::<_, String>(0)
                })
                .optional()?
                .context(
                    "Материал изменился в другом окне. Скопируйте текст и откройте его заново",
                )?;
            return Ok(json!({"id": req.id, "updated": req.version, "body":body}));
        }
        let screenshots = if req.op == "add" {
            ensure!(
                !req.items.is_empty() && req.items.len() <= 1000,
                "За раз можно добавить до 1000 материалов"
            );
            req.items
                .iter()
                .map(|v| -> Result<(String, String)> {
                    if v.screenshot.is_empty() {
                        return Ok((String::new(), String::new()));
                    }
                    use base64::Engine;
                    let b = base64::engine::general_purpose::STANDARD
                        .decode(v.screenshot.split(',').next_back().unwrap_or(""))?;
                    Ok((self.store(&metadata::thumbnail(&b)?)?, self.store(&b)?))
                })
                .collect::<Result<Vec<_>>>()?
        } else {
            vec![]
        };
        let mut db = self.conn()?;
        if matches!(
            req.op.as_str(),
            "boardTimeline" | "boardSnapshot" | "boardCardText"
        ) {
            return crate::board::read_history(&db, &req);
        }
        if matches!(req.op.as_str(), "usages" | "board" | "boardBacklinks") {
            check_generation(&db, &req.generation)?;
            return match req.op.as_str() {
                "board" => crate::board::load(&db, req.id),
                "boardBacklinks" => crate::board::backlinks(&db, &req),
                _ => crate::board::usages(&db, req.id),
            };
        }
        if req.op == "state" || req.op == "navigation" {
            return self.catalog_value(&db, &req);
        }
        let tx = db.transaction()?;
        check_generation(&tx, &req.generation)?;
        let access = (req.op == "agentAccess").then_some(req.id);
        let preview = req.dry_run;
        ensure!(!preview || req.op == "mergeTags", "Неверная команда");
        let before = tx.total_changes();
        let out = if req.agent {
            apply_agent(&tx, req)?
        } else {
            apply(&tx, req, &screenshots)?
        };
        if preview || tx.total_changes() == before {
            return Ok(out);
        }
        tx.commit()?;
        if let Some(level) = access {
            crate::agents::refresh(self, level);
        }
        self.changed(&db);
        Ok(out)
    }
}

// Only typed MCP creation commands use this path. Never accept a raw RPC
// from an agent or give it the browser's attachment and settings permissions.
pub(crate) fn apply_agent(tx: &Transaction<'_>, mut req: Request) -> Result<Value> {
    ensure!(
        crate::agents::mode(tx)? >= 2,
        "Добавление через MCP выключено в настройках Polka"
    );
    ensure!(
        matches!(
            req.op.as_str(),
            "add" | "folder" | "plan" | "addSteps" | "saveBoard"
        ) && req.id == 0
            && req
                .items
                .iter()
                .all(|i| i.screenshot.is_empty() && i.tag_names.is_empty())
            && req.tag_names.is_empty()
            && req.groups.is_empty(),
        "Операция недоступна через MCP"
    );
    req.agent = true;
    apply_change(tx, req)
}

// A domain handler has already checked its typed operation, references,
// effective capabilities and expected versions in this same transaction.
pub(crate) fn apply_change(tx: &Transaction<'_>, req: Request) -> Result<Value> {
    check_generation(tx, &req.generation)?;
    let screenshots = vec![Default::default(); req.items.len()];
    apply(tx, req, &screenshots)
}

fn apply(tx: &Transaction<'_>, req: Request, screenshots: &[(String, String)]) -> Result<Value> {
    let id = req.id;
    let plan = req.plan;
    let folder = req.folder;
    let ids = &req.ids;
    let mut out = json!({"ok":true});
    match req.op.as_str() {
        "agentAccess" => {
            ensure!((0..=4).contains(&id), "Неверный режим доступа");
            tx.execute("UPDATE prefs SET value=? WHERE name='agents'", [id])?;
        }
        "createTag"
        | "setMaterialTags"
        | "addMaterialTagGroups"
        | "updateTag"
        | "mergeTags"
        | "deleteTag"
        | "restoreTag" => {
            ensure!(
                !req.generation.is_empty(),
                "Библиотека изменилась. Скопируй ввод и открой окно заново."
            );
            out = crate::tags::change(tx, &req)?;
        }
        "saveBoardPoint" | "applyBoardPoint" => out = crate::board::apply_history(tx, &req)?,
        "placeBoardCards" => out = crate::board::place_cards(tx, req)?,
        "arrange" | "saveBoard" | "renameBoard" | "moveBoard" | "deleteBoard" | "trashBoard"
        | "restoreBoard" | "purgeBoard" => out = crate::board::change(tx, &req)?,
        "add" => {
            folder_exists(tx, folder)?;
            let auto = previews(tx)?;
            let mut created = vec![];
            let mut duplicates = vec![];
            let mut ordered = vec![];
            for (idx, item) in req.items.into_iter().enumerate() {
                let mut title = clean(&item.title, 500);
                let manual =
                    (!title.is_empty() as i32) | if screenshots[idx].0.is_empty() { 0 } else { 2 };
                ensure!(
                    item.body.len() <= MB,
                    "Текст длиннее 1 МБ. Сохраните его файлом"
                );
                let body = clean(&item.body, MB);
                let link = item.url.trim();
                let (kind, source, canonical, state) = if !link.is_empty() {
                    let (url, canon) = canonical(link)?;
                    if let Some(id) = find_url(tx, &canon)? {
                        duplicates.push(id);
                        ordered.push(id);
                        if req.agent {
                            continue;
                        }
                        if !screenshots[idx].0.is_empty() {
                            tx.execute(
                                "UPDATE items SET cover=?1,manual=manual|2,updated=max(updated+1,?3),original_cover=?4
                                 WHERE id=?2 AND (cover<>?1 OR (manual&2)=0 OR original_cover<>?4)",
                                params![screenshots[idx].0, id, now(), screenshots[idx].1],
                            )?;
                        }
                        if !body.is_empty() {
                            let old: String =
                                tx.query_row("SELECT body FROM items WHERE id=?", [id], |row| {
                                    row.get(0)
                                })?;
                            if !old.split("\n\n").any(|part| part == body)
                                && old != body
                                && !old.ends_with(&format!("\n\n{body}"))
                            {
                                let updated = if old.is_empty() {
                                    body
                                } else {
                                    format!("{old}\n\n{body}")
                                };
                                ensure!(updated.len()<=MB,"В заметке не хватает места для новой цитаты. Добавьте её отдельно");
                                tx.execute("UPDATE items SET body=?1,updated=max(updated+1,?3) WHERE id=?2",params![updated,id,now()])?;
                            }
                        }
                        continue;
                    }
                    if title.is_empty() {
                        title = url::Url::parse(&url)?
                            .host_str()
                            .unwrap_or(link)
                            .trim_start_matches("www.")
                            .to_string()
                    }
                    (
                        "link",
                        url,
                        canon,
                        if auto && screenshots[idx].0.is_empty() {
                            "pending"
                        } else {
                            "ready"
                        },
                    )
                } else {
                    ensure!(
                        !body.is_empty() || !title.is_empty(),
                        "Напишите текст или вставьте ссылку"
                    );
                    if title.is_empty() {
                        title = clean(body.lines().next().unwrap_or("Заметка"), 100)
                    }
                    ("note", String::new(), String::new(), "ready")
                };
                tx.execute("INSERT INTO items(folder,kind,title,url,canonical,body,state,created,updated,manual,cover,original_cover) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?8,?9,?10,?11)",params![opt(folder),kind,title,source,canonical,body,state,now(),manual,screenshots[idx].0,screenshots[idx].1])?;
                let item_id = tx.last_insert_rowid();
                created.push(item_id);
                ordered.push(item_id);
                if !item.tag_ids.is_empty() || !item.tag_names.is_empty() {
                    crate::tags::assign(tx, &[item_id], &item.tag_ids, &item.tag_names, "add")?;
                }
            }
            if !req.tag_ids.is_empty() || !req.tag_names.is_empty() {
                crate::tags::assign(tx, &created, &req.tag_ids, &req.tag_names, "add")?;
            }
            if plan > 0 {
                add_steps(tx, plan, &ordered)?;
            }
            out = result(created.len(), &created, &duplicates);
            if req.agent {
                out["ordered"] = json!(ordered);
            }
        }
        "folder" | "moveFolder" => {
            if req.op == "moveFolder" {
                // A stale gesture must never rename a folder or undo a
                // concurrent reparenting, even if the ID still exists.
                ensure!(
                    id > 0 && !req.generation.is_empty() && tx.query_row(
                        "SELECT EXISTS(SELECT 1 FROM folders WHERE id=? AND coalesce(parent,0)=? AND name=?)",
                        params![id, req.scope, req.name],
                        |row| row.get::<_, bool>(0),
                    )?,
                    "Данные изменились в другом окне. Обновите библиотеку и повторите."
                );
            }
            check_parent(tx, id, folder)?;
            let name = required(&req.name, 90)?;
            let same:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM folders WHERE coalesce(parent,0)=?1 AND name=?2 AND id!=?3)",params![folder,name,id],|r|r.get(0))?;
            ensure!(!same, "Здесь уже есть такая папка");
            if id == 0 {
                tx.execute(
                    "INSERT INTO folders(parent,name) VALUES(?1,?2)",
                    params![opt(folder), name],
                )?;
                out = json!({"id":tx.last_insert_rowid()})
            } else if tx.execute(
                "UPDATE folders SET parent=?1,name=?2 WHERE id=?3 AND (parent IS NOT ?1 OR name<>?2)",
                params![opt(folder), name, id],
            )? == 0 {
                folder_exists(tx, id)?;
            }
        }
        "deleteFolder" | "deletePlan" => {
            let kind = if req.op == "deleteFolder" {
                "folder"
            } else {
                "study_list"
            };
            if req.version > 0 {
                check_version(tx, kind, id, req.version)?;
            }
            out = crate::agents::entities::trash_one(tx, kind, id)?;
        }
        "restoreGroup" | "purgeGroup" => {
            ensure!(
                !req.generation.is_empty(),
                "Библиотека изменилась. Скопируй ввод и открой окно заново."
            );
            out = if req.op == "restoreGroup" {
                crate::agents::entities::restore_one(tx, &req.mode, id, req.version)?
            } else {
                crate::agents::entities::purge_one(tx, &req.mode, id, req.version)?
            };
        }
        "edit" => {
            let before = tx.total_changes();
            if req.mode == "replace" {
                ensure!(
                    !req.generation.is_empty(),
                    "Библиотека изменилась. Скопируй ввод и открой окно заново."
                );
                let mut previous = req.previous_tag_ids.context("Проверьте список тегов")?;
                previous.sort_unstable();
                ensure!(
                    crate::tags::live_ids(tx, id)? == previous,
                    "Теги изменились в другом окне. Обновите полку"
                );
                crate::tags::assign(tx, &[id], &req.tag_ids, &req.tag_names, "replace")?;
            }
            let title = required(&req.title, 500)?;
            ensure!(req.body.len() <= MB, "Текст длиннее 1 МБ");
            if !req.url.trim().is_empty() {
                let (url, canonical) = if req.url.len() >= 16384
                    && tx.query_row(
                        "SELECT EXISTS(SELECT 1 FROM items WHERE id=? AND url=?)",
                        params![id, req.url],
                        |row| row.get::<_, bool>(0),
                    )? {
                    stored_url(&req.url)?
                } else {
                    canonical(&req.url)?
                };
                if canonical.starts_with("youtube:") {
                    ensure!(
                        find_url(tx, &canonical)?.is_none_or(|found| found == id),
                        "Такая ссылка уже есть на полке"
                    );
                }
                let auto = previews(tx)?;
                tx.execute(
                    "UPDATE items SET url=?1, canonical=?2, description='',
                          cover=CASE WHEN (manual&2)=0 THEN '' ELSE cover END,
                          state=CASE WHEN ?3 THEN 'pending' ELSE 'ready' END
                       WHERE id=?4 AND kind='link' AND url!=?1",
                    params![url, canonical, auto, id],
                )
                .context("Такая ссылка уже есть на полке")?;
            }
            // Tags or a source change also count as an edit. A plain resave
            // leaves both the timestamp and subscribers alone, but it still
            // has to pass the same existence and optimistic version checks.
            let edited = tx.execute(
                "UPDATE items SET manual=manual|iif(title<>?1,1,0),title=?1,body=?2,updated=max(updated+1,?3)
                 WHERE id=?4 AND trashed=0 AND (?5=0 OR updated=?5)
                 AND (?6 OR title<>?1 OR body<>?2)",
                params![title, req.body, now(), id, req.version, tx.total_changes() != before],
            )?;
            ensure!(
                edited == 1 || tx.prepare_cached(
                    "SELECT 1 FROM items WHERE id=?1 AND trashed=0 AND (?2=0 OR updated=?2)"
                )?.exists(params![id, req.version])?,
                "Материал изменился в другом окне. Скопируйте текст и откройте его заново"
            );
        }
        "move" => {
            folder_exists(tx, folder)?;
            let mut origins = Vec::new();
            let mut q = tx.prepare_cached(
                "UPDATE items SET folder=?1 WHERE id=?2 AND trashed=0 AND COALESCE(folder,0) != ?3",
            )?;
            let mut src =
                tx.prepare_cached("SELECT COALESCE(folder,0) FROM items WHERE id=? AND trashed=0")?;
            for i in ids {
                let old: i64 = src
                    .query_row([i], |r| r.get(0))
                    .context("Карточка удалена в другом окне")?;
                if q.execute(params![opt(folder), i, folder])? == 1 {
                    origins.push([*i, old]);
                }
            }
            out["origins"] = json!(origins);
        }
        "moveBack" => {
            let mut folders = std::collections::HashSet::new();
            let mut q = tx.prepare_cached(
                "UPDATE items SET folder=?1 WHERE id=?2 AND trashed=0 AND COALESCE(folder,0)=?3",
            )?;
            for [i, old] in req.origins {
                if folders.insert(old) {
                    folder_exists(tx, old)?;
                }
                if old == folder {
                    ensure!(
                        tx.prepare_cached(
                            "SELECT 1 FROM items WHERE id=? AND trashed=0 AND coalesce(folder,0)=?"
                        )?
                        .exists(params![i, folder])?,
                        "Карточки уже перемещены или удалены"
                    );
                    continue;
                }
                ensure!(
                    q.execute(params![opt(old), i, folder])? == 1,
                    "Карточки уже перемещены или удалены"
                );
            }
        }
        "trash" => {
            for i in ids {
                tx.execute(
                    "UPDATE items SET trashed=?1 WHERE id=?2 AND (trashed=0)<>(?1=0)",
                    params![if req.trashed { now() } else { 0 }, i],
                )
                .context("Такая ссылка уже есть на полке")?;
            }
        }
        "purge" => {
            let mut removed = std::collections::HashSet::new();
            for i in ids {
                if tx.execute("DELETE FROM items WHERE id=? AND trashed!=0", [i])? == 1 {
                    removed.insert(*i);
                }
            }
            crate::board::remove_items(tx, &removed)?;
            let mut forget =
                tx.prepare_cached("DELETE FROM entity_versions WHERE kind='material' AND id=?")?;
            for id in removed {
                forget.execute([id])?;
            }
        }
        "missingCovers" => {
            // A ZIP restore by itself never contacts any of its links. Only
            // queue the entries selected on the device, preserving all text.
            let count = if previews(tx)? && !ids.is_empty() {
                tx.execute(
                    "UPDATE items SET state='cover_pending'
                        WHERE id IN (SELECT value FROM json_each(?))
                        AND kind='link' AND trashed=0 AND cover='' AND original_cover=''
                        AND (manual&2)=0 AND state IN ('ready','missing')",
                    [serde_json::to_string(ids)?],
                )?
            } else {
                0
            };
            if count == 0 {
                return Ok(json!({"count":0}));
            }
            out = json!({"count":count});
        }
        "retry" => {
            tx.execute(
                "UPDATE items SET state='pending' WHERE kind='link' AND id=? AND state<>'pending'",
                [id],
            )?;
        }
        "previews" => {
            tx.execute(
                "UPDATE prefs SET value=?1 WHERE name='previews' AND value<>?1",
                [req.done],
            )?;
            if !req.done {
                tx.execute(
                        "UPDATE items SET state='ready' WHERE state IN ('pending','fetching','cover_pending','cover_fetching')",
                        [],
                    )?;
            }
        }
        "plan" => {
            let name = required(&req.name, 80)?;
            if id == 0 {
                tx.execute("INSERT INTO plans(name) VALUES(?)", [name])
                    .context("Такой список уже есть")?;
                let new_plan = tx.last_insert_rowid();
                let n = if req.agent {
                    add_steps(tx, new_plan, ids)?
                } else {
                    0
                };
                out = json!({"id":new_plan,"count":n})
            } else {
                ensure!(id != 1, "Нельзя переименовать стандартный список");
                tx.execute(
                    "UPDATE plans SET name=?1 WHERE id=?2 AND name<>?1",
                    params![name, id],
                )
                .context("Такой список уже есть")?;
            }
        }
        "addSteps" => out = json!({"count":add_steps(tx,plan,ids)?}),
        "removeSteps" => {
            for i in ids {
                tx.execute(
                    "DELETE FROM steps WHERE plan=? AND item=?",
                    params![plan, i],
                )?;
            }
        }
        "done" => {
            if ids.is_empty() {
                tx.execute(
                    "UPDATE steps SET done=?1 WHERE plan=?2 AND item=?3 AND done<>?1",
                    params![req.done, plan, id],
                )?;
            } else {
                // A board changes only steps with a known opposite state. A
                // missing, duplicate or concurrently changed step rolls the
                // entire batch back, including an explicit undo.
                ensure!(ids.len() <= 3000, "Выбери до 3000 карточек для одной доски");
                let mut mark =
                    tx.prepare("UPDATE steps SET done=?1 WHERE plan=?2 AND item=?3 AND done<>?1")?;
                for item in ids {
                    ensure!(
                        mark.execute(params![req.done, plan, item])? == 1,
                        "Список изменился. Обновите его"
                    );
                }
            }
        }
        "order" => {
            let mut positions = tx
                .prepare("SELECT item,position FROM steps WHERE plan=?")?
                .query_map([plan], |row| {
                    Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
                })?
                .collect::<rusqlite::Result<std::collections::HashMap<_, _>>>()?;
            ensure!(
                positions.len() == ids.len(),
                "Список изменился. Обновите его"
            );
            let mut update = tx.prepare("UPDATE steps SET position=? WHERE item=? AND plan=?")?;
            for (ix, i) in ids.iter().enumerate() {
                let position = ix as i64 + 1;
                if positions.remove(i).context("Шаг не найден")? != position {
                    ensure!(
                        update.execute(params![position, i, plan])? == 1,
                        "Шаг не найден"
                    );
                }
            }
        }
        _ => bail!("Неизвестная команда"),
    }
    Ok(out)
}
