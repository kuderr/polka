use super::{library, mode, Access, Action, Denied};
use crate::store::{default_dir, hash, valid_hash, Library, Shared};
use anyhow::{ensure, Context, Result};
use axum::extract::State;
use fs2::FileExt;
use rusqlite::{config::DbConfig, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{fs::File, io::Write, net::SocketAddr, path::Path, sync::Mutex};
use subtle::ConstantTimeEq;
use tempfile::NamedTempFile;

const SESSION: &str = "polka-mcp.session";

// The legacy token can never authorize more than additive operations. Give
// elevated clients independent random capabilities, not a mutable request flag.
#[derive(Serialize, Deserialize)]
struct Ticket {
    port: u16,
    token: String,
    ipv6: bool,
    read: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    read_write: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    full: Option<String>,
}

impl Ticket {
    fn key(&self, access: Access) -> Option<&str> {
        match access {
            Access::Read => Some(&self.read),
            Access::Add => Some(&self.token),
            Access::Write => self.read_write.as_deref(),
            Access::Full => self.full.as_deref(),
        }
    }

    fn issue(&mut self, lib: &Library, max: i64) -> Result<()> {
        fn random() -> String {
            format!(
                "{}{}",
                uuid::Uuid::new_v4().simple(),
                uuid::Uuid::new_v4().simple()
            )
        }
        // Invalidate previously issued elevated credentials before updating
        // the private session file. A failed refresh must fail closed.
        let allowed = Access::from_mode(max);
        self.read = random();
        self.read_write = (allowed >= Some(Access::Write)).then(random);
        self.full = (allowed >= Some(Access::Full)).then(random);
        let mut tmp = NamedTempFile::new_in(&lib.root)?;
        tmp.write_all(&serde_json::to_vec(self)?)?;
        tmp.persist(lib.root.join(SESSION))?;
        Ok(())
    }
}

#[derive(Default)]
pub(crate) struct Keys(Mutex<Option<Ticket>>);

pub(crate) fn announce(lib: &Shared, addr: SocketAddr) -> Result<()> {
    if !addr.ip().is_loopback() && !addr.ip().is_unspecified() {
        return Ok(());
    }
    let db = lib.conn()?;
    let mut keys = lib.agent_keys.0.lock().unwrap_or_else(|e| e.into_inner());
    let ticket = keys.insert(Ticket {
        port: addr.port(),
        token: lib.agent_key.clone(),
        ipv6: addr.is_ipv6(),
        read: String::new(),
        read_write: None,
        full: None,
    });
    ticket.issue(lib, mode(&db)?)
}

pub(crate) fn refresh(lib: &Library, max: i64) {
    let mut keys = lib.agent_keys.0.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(ticket) = keys.as_mut() {
        if ticket.issue(lib, max).is_err() {
            eprintln!("Не удалось обновить сеанс MCP. Проверьте права на polka-mcp.session.");
        }
    }
}

pub(crate) fn authenticate(lib: &Library, key: &str) -> Option<Access> {
    if key.len() != 64 {
        return None;
    }
    let keys = lib.agent_keys.0.lock().ok()?;
    let ticket = keys.as_ref()?;
    [Access::Read, Access::Add, Access::Write, Access::Full]
        .into_iter()
        .find(|&access| {
            ticket
                .key(access)
                .is_some_and(|s| bool::from(key.as_bytes().ct_eq(s.as_bytes())))
        })
}

pub(crate) async fn proof(State(lib): State<Shared>) -> String {
    hash(lib.agent_key.as_bytes())
}

fn active_token(path: &Path) -> Result<Ticket> {
    let ticket: Ticket = serde_json::from_slice(&std::fs::read(path.join(SESSION))?)?;
    ensure!(
        ticket.port > 0 && valid_hash(&ticket.token),
        "Нет активного сервера"
    );
    Ok(ticket)
}

fn busy(err: &std::io::Error) -> bool {
    err.kind() == std::io::ErrorKind::WouldBlock || err.raw_os_error() == Some(33)
}

fn verify(db: &Connection) -> Result<Access> {
    let version: i64 = db.pragma_query_value(None, "user_version", |r| r.get(0))?;
    ensure!(
        version == 4,
        "Для MCP откройте библиотеку в актуальной версии Polka"
    );
    Access::from_mode(mode(db)?).ok_or_else(|| Denied.into())
}

// On a cleanly closed library a regular SQLite WAL reader can create -wal
// and -shm files. Immutable reads are safe only under the app's shared lock,
// with no pending journal. A live owner requires a normal WAL snapshot.
fn reader(path: &Path) -> Result<(Connection, Option<File>)> {
    let file = path.join("polka.sqlite");
    ensure!(
        file.is_file(),
        "Сначала откройте Polka и создайте библиотеку"
    );
    let lock = File::open(path.join("instance.lock"))?;
    let shared = match FileExt::try_lock_shared(&lock) {
        Ok(()) => Some(lock),
        Err(e) if busy(&e) => None,
        Err(e) => return Err(e.into()),
    };
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY;
    let db = if shared.is_none() || path.join("polka.sqlite-journal").try_exists()? {
        Connection::open_with_flags(file, flags)?
    } else if path.join("polka.sqlite-wal").try_exists()? {
        // A stopped process can leave committed pages in the WAL. Immutable
        // mode would miss them and a normal reader can rewrite the -shm file.
        // Under the instance lock, let SQLite use its private heap index.
        // The exclusive SQLite lock needs a writable handle. Disable writes
        // and close-time checkpointing before SQLite reads the first page.
        let db = Connection::open_with_flags(file, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        db.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true)?;
        db.execute_batch("PRAGMA query_only=ON;PRAGMA locking_mode=EXCLUSIVE")?;
        db
    } else {
        let path = std::fs::canonicalize(file)?;
        let mut uri = url::Url::from_file_path(path)
            .map_err(|_| anyhow::anyhow!("Проверьте путь к библиотеке"))?;
        uri.set_query(Some("immutable=1"));
        Connection::open_with_flags(uri.as_str(), flags | OpenFlags::SQLITE_OPEN_URI)?
    };
    db.execute_batch("PRAGMA query_only=ON;PRAGMA temp_store=MEMORY")?;
    verify(&db)?;
    Ok((db, shared))
}

pub(super) async fn listing(cap: Access) -> Option<Access> {
    tokio::task::spawn_blocking(move || -> Result<Access> {
        let (db, _lock) = reader(&default_dir())?;
        Ok(verify(&db)?.min(cap))
    })
    .await
    .ok()?
    .ok()
}

pub(super) async fn check_prompt_access() -> Result<(), rmcp::ErrorData> {
    if listing(Access::Read).await.is_none() {
        return Err(rmcp::ErrorData::invalid_request(
            "Открой Polka и проверь доступ в разделе «Агенты · MCP»",
            None,
        ));
    }
    Ok(())
}

#[derive(Debug)]
pub(super) struct RemoteError(pub Value);
impl std::fmt::Display for RemoteError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(
            self.0["error"]
                .as_str()
                .unwrap_or("Команда Polka не выполнена"),
        )
    }
}
impl std::error::Error for RemoteError {}

enum Target {
    Done(Value),
    Running(Ticket),
}

// Take exactly the owner's exclusive lock, and only for the lifetime of a
// write. An MCP process never initializes a new profile, migrates a schema,
// rotates keys, repairs metadata or starts background tasks just to run a tool.
fn local(path: &Path, action: Action, access: Access) -> Result<Target> {
    let args = action.write_args()?;
    let read = action.access() == Access::Read || args["dry_run"] == true;
    if read {
        let prepared = {
            let (mut db, _lock) = reader(path)?;
            library::prepare(&mut db, action, args, access, None)?
        };
        return Ok(Target::Done(prepared.finish()?));
    }
    let lock = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(path.join("instance.lock"))?;
    match FileExt::try_lock_exclusive(&lock) {
        Ok(()) => {
            let mut db = Connection::open_with_flags(
                path.join("polka.sqlite"),
                OpenFlags::SQLITE_OPEN_READ_WRITE,
            )?;
            verify(&db)?.min(access).require(action.access())?;
            db.execute_batch(
                "PRAGMA foreign_keys=ON;PRAGMA synchronous=FULL;PRAGMA temp_store=MEMORY",
            )?;
            Ok(Target::Done(
                library::prepare(&mut db, action, args, access, None)?.finish()?,
            ))
        }
        Err(err) if busy(&err) => {
            let (db, _reader) = reader(path)?;
            verify(&db)?.min(access).require(action.access())?;
            Ok(Target::Running(active_token(path).context(
                "Сервер Polka ещё запускается. Повторите запрос.",
            )?))
        }
        Err(err) => Err(err.into()),
    }
}

pub(super) async fn send(client: &reqwest::Client, action: Action, cap: Access) -> Result<Value> {
    let required = action.access();
    cap.require(required)?;
    let bytes = serde_json::to_vec(&action)?;
    ensure!(
        bytes.len() <= action.limit(),
        "Разделите запрос на несколько частей"
    );
    let path = default_dir();
    let target = tokio::task::spawn_blocking(move || local(&path, action, cap)).await??;
    let ticket = match target {
        Target::Done(value) => return Ok(value),
        Target::Running(ticket) => ticket,
    };
    // Use the narrowest sufficient credential even for a fully trusted client.
    let key = ticket
        .key(required)
        .filter(|s| valid_hash(s))
        .ok_or(Denied)?;
    let host = if ticket.ipv6 { "[::1]" } else { "127.0.0.1" };
    let base = format!("http://{host}:{}", ticket.port);
    let session = client
        .get(format!("{base}/api/mcp-session"))
        .send()
        .await?
        .error_for_status()?
        .text()
        .await?;
    ensure!(
        session == hash(ticket.token.as_bytes()),
        "Сеанс Polka сменился. Повторите запрос."
    );
    let res = client
        .post(format!("{base}/api/agent"))
        .bearer_auth(key)
        .header("content-type", "application/json")
        .body(bytes)
        .send()
        .await?;
    let ok = res.status().is_success();
    let value: Value =
        serde_json::from_slice(&res.bytes().await?).context("Не удалось разобрать ответ Polka")?;
    if !ok {
        return Err(RemoteError(value).into());
    }
    Ok(value)
}

#[cfg(test)]
mod tests;
