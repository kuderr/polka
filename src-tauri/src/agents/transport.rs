use super::{execute, mode, Action};
use crate::store::{default_dir, hash, Library, Shared, MB};
use anyhow::{bail, ensure, Context, Result};
use axum::extract::State;
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{io::Write, net::SocketAddr, path::Path, sync::Arc};
use tempfile::NamedTempFile;

const SESSION: &str = "polka-mcp.session";
#[derive(Serialize, Deserialize)]
struct Ticket {
    port: u16,
    token: String,
    ipv6: bool,
}
pub fn announce(lib: &Shared, addr: SocketAddr) -> Result<()> {
    // Per-process, scoped credential. Never put access.key in an agent config.
    let f = lib.root.join(SESSION);
    if !addr.ip().is_loopback() && !addr.ip().is_unspecified() {
        // A server deliberately bound only to a LAN address cannot offer local MCP.
        return Ok(());
    }
    let mut tmp = NamedTempFile::new_in(&lib.root)?;
    let ticket = Ticket {
        port: addr.port(),
        token: lib.agent_key.clone(),
        ipv6: addr.is_ipv6(),
    };
    tmp.write_all(&serde_json::to_vec(&ticket)?)?;
    tmp.persist(f)?;
    Ok(())
}
pub async fn proof(State(lib): State<Shared>) -> String {
    hash(lib.agent_key.as_bytes())
}
fn active_token(path: &Path) -> Result<Ticket> {
    let ticket: Ticket = serde_json::from_slice(&std::fs::read(path.join(SESSION))?)?;
    ensure!(
        ticket.port > 0 && crate::store::valid_hash(&ticket.token),
        "Нет активного сервера"
    );
    Ok(ticket)
}
fn reader(path: &Path) -> Result<Connection> {
    let db = path.join("polka.sqlite");
    ensure!(db.is_file(), "Сначала откройте Polka и создайте библиотеку");
    {
        let c = Connection::open_with_flags(db, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        let version: i64 = c.pragma_query_value(None, "user_version", |r| r.get(0))?;
        ensure!(
            version == 3,
            "Для MCP откройте библиотеку в актуальной версии Polka"
        );
        ensure!(mode(&c)? > 0, "Доступ MCP выключен в настройках Polka");
        Ok(c)
    }
}
pub(super) async fn check_prompt_access() -> Result<(), rmcp::ErrorData> {
    tokio::task::spawn_blocking(|| reader(&default_dir()).map(drop))
        .await
        .map_err(|_| rmcp::ErrorData::internal_error("Не удалось проверить доступ к Polka", None))?
        .map_err(|_| {
            rmcp::ErrorData::invalid_request(
                "Открой Polka и проверь доступ в разделе «Агенты · MCP»",
                None,
            )
        })
}
fn try_offline(path: &Path) -> Result<Option<Shared>> {
    ensure!(
        mode(&reader(path)?)? == 2,
        "Добавление через MCP выключено в настройках Polka"
    );
    match Library::open(path.to_owned()) {
        Ok(library) => Ok(Some(library)),
        Err(err)
            if err.downcast_ref::<std::io::Error>().is_some_and(|e| {
                e.kind() == std::io::ErrorKind::WouldBlock || e.raw_os_error() == Some(33)
            }) =>
        {
            Ok(None)
        }
        Err(err) => Err(err.context("Не удалось открыть библиотеку Polka")),
    }
}
enum Target {
    Local(Arc<Library>),
    Running(Ticket),
}
pub async fn send(client: &reqwest::Client, action: Action) -> Result<Value> {
    let bytes = serde_json::to_vec(&action)?;
    ensure!(
        bytes.len() <= 2 * MB,
        "Разделите запрос на несколько частей"
    );
    let path = default_dir();
    if !action.writes() {
        return tokio::task::spawn_blocking(move || {
            let mut connection = reader(&path)?;
            let tx = connection.transaction()?;
            super::library::read(&tx, action)
        })
        .await?;
    }
    let target = tokio::task::spawn_blocking(move || -> Result<Target> {
        if let Some(lib) = try_offline(&path)? {
            Ok(Target::Local(lib))
        } else {
            Ok(Target::Running(active_token(&path).context(
                "Сервер Polka ещё запускается. Повторите запрос.",
            )?))
        }
    })
    .await??;
    match target {
        Target::Local(lib) => {
            // Release the exclusive lock after each request. The desktop can open normally
            // even while the MCP client stays connected and idle.
            tokio::task::spawn_blocking(move || execute(&lib, action)).await?
        }
        Target::Running(ticket) => {
            let host = if ticket.ipv6 { "[::1]" } else { "127.0.0.1" };
            let base = format!("http://{host}:{}", ticket.port);
            let session = client
                .get(format!("{base}/api/mcp-session"))
                .send()
                .await
                .context("Нет соединения с локальной библиотекой")?
                .text()
                .await?;
            ensure!(
                session == hash(ticket.token.as_bytes()),
                "Сеанс Polka сменился. Повторите запрос."
            );
            let res = client
                .post(format!("{base}/api/agent"))
                .bearer_auth(ticket.token)
                .header("content-type", "application/json")
                .body(bytes)
                .send()
                .await
                .context("Нет соединения с библиотекой")?;
            let ok = res.status().is_success();
            let value: Value = serde_json::from_slice(&res.bytes().await?)
                .context("Не удалось разобрать ответ Polka")?;
            if !ok {
                bail!(
                    "{}",
                    value["error"]
                        .as_str()
                        .unwrap_or("Команда Polka не выполнена")
                )
            }
            Ok(value)
        }
    }
}
