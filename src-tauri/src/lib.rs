pub mod agents;
pub mod backup;
pub mod board;
pub mod extension;
pub mod folder_sync;
pub mod metadata;
mod related;
pub mod store;
#[cfg(test)]
mod tests;
use anyhow::{Context, Result};
use axum::{
    body::{Body, Bytes},
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{header, HeaderValue, Method, StatusCode, Uri},
    middleware::{from_fn_with_state, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use store::{Request, Shared, MB};
use subtle::ConstantTimeEq;
use tokio::{net::TcpListener, task::spawn_blocking};
use tower_http::{
    cors::{AllowOrigin, CorsLayer},
    set_header::SetResponseHeaderLayer,
};

#[derive(rust_embed::RustEmbed)]
#[folder = "../dist/"]
struct Site;
pub const PORT: u16 = 37841;
pub fn local_addr() -> String {
    std::env::var("POLKA_BIND").unwrap_or_else(|_| format!("127.0.0.1:{PORT}"))
}
// The non-privileged part of https://fetch.spec.whatwg.org/#port-blocking.
// Some Windows systems allocate ephemeral ports as low as 1024.
fn browser_port(port: u16) -> bool {
    !matches!(
        port,
        0..=1023 | 1719 | 1720 | 1723 | 2049 | 3659 | 4045 | 4190 | 5060 | 5061 | 6000 | 6566
        | 6665..=6669 | 6679 | 6697 | 10080
    )
}

pub async fn listener(addr: &str, fallback: bool) -> Result<TcpListener> {
    match TcpListener::bind(addr).await {
        Ok(l) => Ok(l),
        Err(_) if fallback => {
            let mut skipped = Vec::new();
            loop {
                let socket = TcpListener::bind("127.0.0.1:0").await?;
                if browser_port(socket.local_addr()?.port()) {
                    return Ok(socket);
                }
                // Do not get the same port twice. Drop all skipped sockets on return.
                skipped.push(socket);
            }
        }
        Err(e) => Err(e).context("Адрес занят. Проверьте POLKA_BIND"),
    }
}
pub async fn serve(listener: TcpListener, lib: Shared) -> Result<()> {
    let _ = backup::clean_orphans(&lib);
    // A locked session file can block MCP additions, but must never take down the library.
    if agents::announce(&lib, listener.local_addr()?).is_err() {
        eprintln!("Не удалось открыть сеанс MCP. Проверьте права на polka-mcp.session.");
    }
    metadata::start(lib.clone());
    axum::serve(listener, router(lib)).await?;
    Ok(())
}
fn router(lib: Shared) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list([
            HeaderValue::from_static("tauri://localhost"),
            HeaderValue::from_static("http://tauri.localhost"),
            HeaderValue::from_static("https://tauri.localhost"),
            HeaderValue::from_static("http://localhost:5173"),
        ]))
        .allow_methods([Method::POST, Method::GET])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE]);
    let api = Router::new()
        .route("/api/rpc", post(rpc).layer(DefaultBodyLimit::max(16 * MB)))
        .route(
            "/api/link-preview",
            post(related::preview).layer(DefaultBodyLimit::max(64 * 1024)),
        )
        .route(
            "/api/agent",
            post(agent).layer(DefaultBodyLimit::max(2 * MB)),
        )
        .route(
            "/api/capture",
            post(capture).layer(DefaultBodyLimit::max(12 * MB)),
        )
        .route("/api/connection", get(connection))
        .route(
            "/api/file",
            post(upload).layer(DefaultBodyLimit::max(128 * MB)),
        )
        .route("/api/media/{name}", get(media))
        .route("/api/backup", get(archive))
        .route(
            "/api/restore",
            post(restore).layer(DefaultBodyLimit::disable()),
        )
        .route_layer(from_fn_with_state(lib.clone(), auth))
        .layer(SetResponseHeaderLayer::overriding(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-store"),
        ));
    Router::new().merge(api)
        .route("/api/mcp-session",get(agents::proof))
        .route("/api/unlock", post(unlock).layer(DefaultBodyLimit::max(1024)))
        .fallback(site)
        .layer(cors)
        .layer(SetResponseHeaderLayer::overriding(header::X_CONTENT_TYPE_OPTIONS,HeaderValue::from_static("nosniff")))
        .layer(SetResponseHeaderLayer::overriding(header::X_FRAME_OPTIONS,HeaderValue::from_static("DENY")))
        .layer(SetResponseHeaderLayer::overriding(header::REFERRER_POLICY,HeaderValue::from_static("no-referrer")))
        .layer(SetResponseHeaderLayer::overriding(header::CONTENT_SECURITY_POLICY,HeaderValue::from_static(
            "default-src 'self'; worker-src 'self' blob:; connect-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-src 'none'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")))
        .with_state(lib)
}
async fn auth(State(lib): State<Shared>, req: axum::extract::Request, next: Next) -> Response {
    let key = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .unwrap_or("");
    let expected = match req.uri().path() {
        "/api/capture" => &lib.clip,
        "/api/agent" => &lib.agent_key,
        _ => &lib.key,
    };
    if key.len() != 64 || !bool::from(key.as_bytes().ct_eq(expected.as_bytes())) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({"error":"Проверьте ключ подключения"})),
        )
            .into_response();
    }
    next.run(req).await
}
#[derive(Deserialize)]
struct Pass {
    pass: String,
}
async fn unlock(State(lib): State<Shared>, Json(data): Json<Pass>) -> Response {
    let response = if lib.redeem(&data.pass) {
        Json(json!({"key":lib.key})).into_response()
    } else {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({"error":"Ссылка устарела. Откройте сайт заново из настроек Polka."})),
        )
            .into_response()
    };
    ([(header::CACHE_CONTROL, "no-store")], response).into_response()
}
async fn site(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    if path == "LICENSE.txt" {
        return include_str!("../../LICENSE").into_response();
    }
    if path == "Polka-Extension.zip" {
        return match extension::zip() {
            Ok(zip) => (
                [
                    (header::CONTENT_TYPE, "application/zip"),
                    (
                        header::CONTENT_DISPOSITION,
                        "attachment; filename=Polka-Extension.zip",
                    ),
                ],
                zip,
            )
                .into_response(),
            Err(_) => error("Расширение недоступно"),
        };
    }
    let path = if path.is_empty() { "index.html" } else { path };
    let Some(file) = Site::get(path) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mime = mime_guess::from_path(path)
        .first_or_octet_stream()
        .to_string();
    (
        [
            (header::CONTENT_TYPE, mime),
            (
                header::CACHE_CONTROL,
                if path.starts_with("assets/") {
                    "public, max-age=31536000, immutable".into()
                } else {
                    "no-cache".into()
                },
            ),
        ],
        file.data.into_owned(),
    )
        .into_response()
}
fn error(message: &str) -> Response {
    (StatusCode::BAD_REQUEST, Json(json!({"error":message}))).into_response()
}
async fn run<F>(job: F) -> Response
where
    F: FnOnce() -> Result<Value> + Send + 'static,
{
    run_json(move || Ok(serde_json::to_vec(&job()?)?)).await
}
async fn run_json<F>(job: F) -> Response
where
    F: FnOnce() -> Result<Vec<u8>> + Send + 'static,
{
    match spawn_blocking(job).await {
        Ok(Ok(body)) => ([(header::CONTENT_TYPE, "application/json")], body).into_response(),
        Ok(Err(e)) => error(&e.to_string()),
        Err(_) => error("Не удалось выполнить операцию"),
    }
}
async fn agent(State(lib): State<Shared>, Json(data): Json<agents::Action>) -> Response {
    run(move || agents::execute(&lib, data)).await
}
async fn rpc(State(lib): State<Shared>, Json(data): Json<Request>) -> Response {
    if data.op == "watch" {
        return Json(lib.watch(data.since, &data.instance).await).into_response();
    }
    if matches!(data.op.as_str(), "state" | "navigation") {
        return run_json(move || lib.catalog_bytes(&data)).await;
    }
    run(move || lib.execute(data)).await
}
async fn connection(State(lib): State<Shared>) -> Json<Value> {
    Json(json!({"clip":&lib.clip,"app":"polka","v":1}))
}
async fn capture(State(lib): State<Shared>, Json(data): Json<Request>) -> Response {
    if data.op == "verify" {
        return Json(json!({"ok":true})).into_response();
    }
    run(move||{
        anyhow::ensure!(!data.items.is_empty()&&data.items.len()<=250,"Нужно от 1 до 250 материалов");
        let value=lib.execute(Request{op:"add".into(),items:data.items,..Default::default()})?;
        Ok(json!({"count":value["count"],"repeated":value["duplicates"].as_array().map(|a|a.len()).unwrap_or_default()}))
    }).await
}
#[derive(Default, Deserialize)]
#[serde(default)]
struct Upload {
    folder: i64,
    plan: i64,
    name: String,
    cover: i64,
    generation: String,
}
async fn upload(State(app): State<Shared>, Query(query): Query<Upload>, data: Bytes) -> Response {
    run(move || {
        app.upload_checked(
            query.folder,
            &query.name,
            query.cover,
            &data,
            query.plan,
            &query.generation,
        )
    })
    .await
}
async fn media(State(lib): State<Shared>, Path(name): Path<String>) -> Response {
    let Ok(path) = lib.file(&name) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(file) = tokio::fs::File::open(path).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let stream = tokio_util::io::ReaderStream::new(file);
    (
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (header::CONTENT_DISPOSITION, "attachment"),
        ],
        Body::from_stream(stream),
    )
        .into_response()
}
async fn archive(State(app): State<Shared>) -> Response {
    match spawn_blocking(move || backup::backup(app)).await {
        Ok(Ok(file)) => {
            let file = tokio::fs::File::from_std(file.into_file());
            (
                [
                    (header::CONTENT_TYPE, "application/zip"),
                    (
                        header::CONTENT_DISPOSITION,
                        "attachment; filename=Polka.zip",
                    ),
                ],
                Body::from_stream(tokio_util::io::ReaderStream::new(file)),
            )
                .into_response()
        }
        _ => error("Не удалось подготовить копию. Проверьте свободное место и наличие вложений."),
    }
}
async fn restore(State(app): State<Shared>, data: Body) -> Response {
    use tokio::io::AsyncWriteExt;
    let Ok(tmp) = tempfile::NamedTempFile::new_in(&app.root) else {
        return error("Нет места для загрузки");
    };
    let (fd, path) = tmp.into_parts();
    let mut file = tokio::fs::File::from_std(fd);
    let mut stream = data.into_data_stream();
    let mut size: u64 = 0;
    use futures_util::StreamExt;
    while let Some(chunk) = stream.next().await {
        let Ok(chunk) = chunk else {
            return error("Передача архива прервана");
        };
        size += chunk.len() as u64;
        if let Err(e) = backup::LIMITS.check_container(size) {
            return error(&e.to_string());
        }
        if file.write_all(&chunk).await.is_err() {
            return error("Ошибка записи архива");
        }
    }
    if file.flush().await.is_err() {
        return error("Ошибка записи архива");
    }
    drop(file);
    run(move || Ok(json!({"count":backup::restore(app,std::fs::File::open(&path)?)?}))).await
}
