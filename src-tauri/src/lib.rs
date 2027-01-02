pub mod agents;
pub mod backup;
pub mod board;
mod catalog_response;
#[cfg(any(test, all(target_os = "linux", feature = "server")))]
pub mod devices;
pub mod extension;
pub mod folder_sync;
mod managed_dir;
mod media_range;
pub mod metadata;
mod office;
#[cfg(any(feature = "desktop", test))]
pub mod pairing;
pub mod recovery;
mod related;
#[cfg(all(feature = "desktop", target_os = "macos"))]
pub mod screenshot_text;
mod shelf_images;
pub mod snapshots;
pub mod store;
mod tags;
#[cfg(test)]
mod tests;
pub mod transfer_pack;
use anyhow::{Context, Result};
use axum::{
    body::{Body, Bytes},
    extract::{DefaultBodyLimit, Multipart, Path, Query, State},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode, Uri},
    middleware::{from_fn_with_state, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Extension, Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use store::{Request, Shared, Upload, MB};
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
#[cfg(any(feature = "desktop", test))]
// The non-privileged part of https://fetch.spec.whatwg.org/#port-blocking.
// Some Windows systems allocate ephemeral ports as low as 1024.
fn browser_port(port: u16) -> bool {
    !matches!(
        port,
        0..=1023 | 1719 | 1720 | 1723 | 2049 | 3659 | 4045 | 4190 | 5060 | 5061 | 6000 | 6566
        | 6665..=6669 | 6679 | 6697 | 10080
    )
}

pub async fn listener(addr: &str) -> Result<TcpListener> {
    TcpListener::bind(addr)
        .await
        .context("Адрес занят. Проверьте POLKA_BIND")
}
pub async fn serve(listener: TcpListener, lib: Shared) -> Result<()> {
    serve_app(listener, lib.clone(), router(lib)).await
}
#[cfg(all(target_os = "linux", feature = "server"))]
pub async fn serve_standalone(listener: TcpListener, lib: Shared) -> Result<()> {
    serve_app(
        listener,
        lib.clone(),
        router(lib).layer(Extension(Standalone)),
    )
    .await
}
async fn serve_app(listener: TcpListener, lib: Shared, app: Router) -> Result<()> {
    let _ = backup::clean_orphans(&lib);
    // A locked session file can block MCP additions, but must never take down the library.
    if agents::announce(&lib, listener.local_addr()?).is_err() {
        eprintln!("Не удалось открыть сеанс MCP. Проверьте права на polka-mcp.session.");
    }
    metadata::start(lib.clone());
    let port = catalog_response::Port(listener.local_addr()?.port());
    axum::serve(listener, app.layer(Extension(port))).await?;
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
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE, header::RANGE])
        .expose_headers([header::CONTENT_RANGE]);
    let api = Router::new()
        .route("/api/rpc", post(rpc).layer(DefaultBodyLimit::max(16 * MB)))
        .route_layer(catalog_response::compression())
        .route(
            "/api/link-preview",
            post(related::preview).layer(DefaultBodyLimit::max(64 * 1024)),
        )
        .route(
            "/api/agent",
            post(agent).layer(DefaultBodyLimit::max(agents::MAX_REQUEST)),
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
        .route(
            "/api/folder-file",
            post(folder_upload).layer(DefaultBodyLimit::max(129 * MB)),
        )
        .route(
            "/api/tagged-file",
            post(tagged_upload).layer(DefaultBodyLimit::max(129 * MB)),
        )
        .route(
            "/api/media/{name}",
            get(media).layer(Extension(shelf_images::ShelfImages::new())),
        )
        .route("/api/media/{name}/office", get(office::read))
        .route("/api/backup", get(archive))
        .merge(transfer_pack::routes())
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
#[derive(Clone)]
struct Standalone;

#[derive(Clone)]
enum Login {
    Owner,
    Capture,
    Agent,
    #[cfg(any(test, all(target_os = "linux", feature = "server")))]
    Device {
        secret: String,
        capture: bool,
    },
}
impl Login {
    async fn active(&self, _lib: &Shared) -> bool {
        match self {
            #[cfg(any(test, all(target_os = "linux", feature = "server")))]
            Self::Device { secret, capture } => devices::active(&_lib.root, secret, *capture).await,
            _ => true,
        }
    }
    fn key<'a>(&'a self, lib: &'a Shared) -> Option<&'a str> {
        match self {
            Self::Owner => Some(&lib.key),
            #[cfg(any(test, all(target_os = "linux", feature = "server")))]
            Self::Device {
                secret,
                capture: false,
            } => Some(secret),
            _ => None,
        }
    }
}
fn unauthorized() -> Response {
    (
        StatusCode::UNAUTHORIZED,
        Json(json!({"error":"Проверьте ключ подключения"})),
    )
        .into_response()
}
fn forbidden() -> Response {
    (
        StatusCode::FORBIDDEN,
        Json(json!({"error":"Для этой операции нужен ключ владельца"})),
    )
        .into_response()
}
async fn auth(State(lib): State<Shared>, mut req: axum::extract::Request, next: Next) -> Response {
    let key = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .unwrap_or("");
    let path = req.uri().path();
    if key.len() != 64 {
        return unauthorized();
    }
    // The local session credential selects the maximum capability. A
    // request body may never promote a read-only or legacy connection.
    if path == "/api/agent" {
        let Some(access) = agents::authenticate(&lib, key) else {
            return unauthorized();
        };
        req.extensions_mut().insert(access);
        req.extensions_mut().insert(Login::Agent);
        return next.run(req).await;
    }
    let (expected, role) = match path {
        "/api/capture" => (&lib.clip, Login::Capture),
        _ => (&lib.key, Login::Owner),
    };
    let login = if bool::from(key.as_bytes().ct_eq(expected.as_bytes())) {
        role
    } else {
        #[cfg(any(test, all(target_os = "linux", feature = "server")))]
        {
            if req.extensions().get::<Standalone>().is_none() || !store::valid_hash(key) {
                return unauthorized();
            }
            let login = Login::Device {
                secret: key.to_owned(),
                capture: path == "/api/capture",
            };
            if !login.active(&lib).await {
                return unauthorized();
            }
            if !matches!(
                path,
                "/api/rpc"
                    | "/api/link-preview"
                    | "/api/connection"
                    | "/api/capture"
                    | "/api/file"
                    | "/api/tagged-file"
                    | "/api/folder-file"
                    | "/api/backup"
                    | "/api/share/preview"
                    | "/api/share/export"
                    | "/api/share/inspect"
                    | "/api/share/import"
                    | "/api/share/undo"
            ) && !path.starts_with("/api/media/")
            {
                return forbidden();
            }
            login
        }
        #[cfg(not(any(test, all(target_os = "linux", feature = "server"))))]
        return unauthorized();
    };
    req.extensions_mut().insert(login);
    next.run(req).await
}
#[derive(Deserialize)]
struct Pass {
    pass: String,
}
async fn unlock(
    State(lib): State<Shared>,
    standalone: Option<Extension<Standalone>>,
    Json(data): Json<Pass>,
) -> Response {
    let login = lib.redeem(&data.pass);
    let key = match &login {
        Some(login)
            if (matches!(login, Login::Owner) || standalone.is_some())
                && login.active(&lib).await =>
        {
            login.key(&lib)
        }
        _ => None,
    };
    let response = match key {
        Some(key) => Json(json!({"key":key})).into_response(),
        None => (
            StatusCode::UNAUTHORIZED,
            Json(json!({"error":"Ссылка устарела. Откройте сайт заново из настроек Polka."})),
        )
            .into_response(),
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
async fn agent(
    State(lib): State<Shared>,
    Extension(access): Extension<agents::Access>,
    Json(data): Json<agents::Action>,
) -> Response {
    match spawn_blocking(move || agents::execute_with_access(&lib, data, access)).await {
        Ok(Ok(result)) => Json(result).into_response(),
        Ok(Err(err)) => (StatusCode::BAD_REQUEST, Json(agents::error(&err))).into_response(),
        Err(_) => error("Не удалось выполнить операцию"),
    }
}
async fn rpc(
    State(lib): State<Shared>,
    Extension(login): Extension<Login>,
    port: Option<Extension<catalog_response::Port>>,
    headers: axum::http::HeaderMap,
    Json(data): Json<Request>,
) -> Response {
    // Recheck after receiving a body and after long polling. A connection
    // established before revocation must not authorize later requests.
    if !login.active(&lib).await {
        return unauthorized();
    }
    if !matches!(login, Login::Owner)
        && !matches!(
            data.op.as_str(),
            "state"
                | "navigation"
                | "watch"
                | "openWeb"
                | "usages"
                | "filterMaterials"
                | "bodySearch"
                | "cardBody"
                | "board"
                | "boardBacklinks"
                | "boardTimeline"
                | "boardSnapshot"
                | "boardCardText"
                | "saveBoardPoint"
                | "applyBoardPoint"
                | "arrange"
                | "saveBoard"
                | "placeBoardCards"
                | "renameBoard"
                | "moveBoard"
                | "moveFolder"
                | "deleteBoard"
                | "trashBoard"
                | "restoreBoard"
                | "purgeBoard"
                | "add"
                | "folder"
                | "deleteFolder"
                | "restoreGroup"
                | "purgeGroup"
                | "createTag"
                | "setMaterialTags"
                | "addMaterialTagGroups"
                | "updateTag"
                | "mergeTags"
                | "deleteTag"
                | "restoreTag"
                | "edit"
                | "move"
                | "moveBack"
                | "trash"
                | "purge"
                | "missingCovers"
                | "retry"
                | "plan"
                | "deletePlan"
                | "addSteps"
                | "removeSteps"
                | "done"
                | "order"
        )
    {
        return forbidden();
    }
    if data.op == "openWeb" {
        return run(move || lib.open_web(login)).await;
    }
    if data.op == "watch" {
        let response = lib.watch(data.since, &data.instance).await;
        if !login.active(&lib).await {
            return unauthorized();
        }
        return Json(response).into_response();
    }
    if matches!(data.op.as_str(), "state" | "navigation") {
        let compress =
            data.compact_catalog() && port.is_some_and(|Extension(p)| p.remote(&headers));
        let mut response = catalog_response::serve(lib, data, login).await;
        if compress && response.status() == StatusCode::OK {
            response.extensions_mut().insert(catalog_response::Compress);
        }
        return response;
    }
    run(move || lib.execute(data)).await
}
async fn connection(State(lib): State<Shared>, Extension(login): Extension<Login>) -> Response {
    let clip = match login {
        Login::Owner => lib.clip.clone(),
        #[cfg(any(test, all(target_os = "linux", feature = "server")))]
        Login::Device {
            secret,
            capture: false,
        } => devices::clip_key(&secret),
        _ => return unauthorized(),
    };
    Json(json!({"clip":clip,"app":"polka","v":1})).into_response()
}
async fn capture(
    State(lib): State<Shared>,
    Extension(login): Extension<Login>,
    Json(data): Json<extension::Capture>,
) -> Response {
    if !login.active(&lib).await {
        return unauthorized();
    }
    run(move || extension::save(&lib, data)).await
}
async fn upload(
    State(app): State<Shared>,
    Extension(login): Extension<Login>,
    Query(query): Query<Upload>,
    data: Bytes,
) -> Response {
    if !login.active(&app).await {
        return unauthorized();
    }
    run(move || app.upload_to(&query, &data)).await
}

// Keep tag names out of the URL. The separate endpoint makes an older
// server fail the upload, so it cannot save a file without the chosen tags.
async fn tagged_upload(
    State(app): State<Shared>,
    Extension(login): Extension<Login>,
    form: Multipart,
) -> Response {
    let (destination, data) = match file_body::<Upload>(form, "Проверьте список тегов").await
    {
        Ok(upload) => upload,
        Err(message) => return error(message),
    };
    if !login.active(&app).await {
        return unauthorized();
    }
    run(move || app.upload_to(&destination, &data)).await
}

async fn folder_upload(
    State(app): State<Shared>,
    Extension(login): Extension<Login>,
    form: Multipart,
) -> Response {
    let (destination, data) =
        match file_body::<store::FolderUpload>(form, "Недопустимый путь к файлу").await
        {
            Ok(upload) => upload,
            Err(message) => return error(message),
        };
    if !login.active(&app).await {
        return unauthorized();
    }
    run(move || destination.commit(&app, &data)).await
}

async fn file_body<T: serde::de::DeserializeOwned>(
    mut form: Multipart,
    invalid: &'static str,
) -> std::result::Result<(T, Bytes), &'static str> {
    let Ok(Some(mut meta)) = form.next_field().await else {
        return Err(invalid);
    };
    if meta.name() != Some("metadata") {
        return Err(invalid);
    }
    let mut body = Vec::new();
    while let Some(chunk) = meta.chunk().await.map_err(|_| invalid)? {
        if body.len() + chunk.len() > 128 * 1024 {
            return Err(invalid);
        }
        body.extend_from_slice(&chunk);
    }
    // Reading chunks does not consume the field. Release its multipart lock
    // before asking for the file.
    drop(meta);
    let Ok(destination) = serde_json::from_slice::<T>(&body) else {
        return Err(invalid);
    };
    let Ok(Some(file)) = form.next_field().await else {
        return Err("Нужен непустой файл до 128 МБ");
    };
    if file.name() != Some("file") {
        return Err("Нужен непустой файл до 128 МБ");
    }
    let Ok(data) = file.bytes().await else {
        return Err("Нужен непустой файл до 128 МБ");
    };
    if !matches!(form.next_field().await, Ok(None)) {
        return Err("Неверная команда");
    }
    Ok((destination, data))
}
#[derive(Deserialize)]
struct MediaQuery {
    tile: Option<u8>,
}

async fn media(
    State(lib): State<Shared>,
    Path(name): Path<String>,
    Query(query): Query<MediaQuery>,
    headers: HeaderMap,
    Extension(images): Extension<std::sync::Arc<shelf_images::ShelfImages>>,
) -> Response {
    use tokio::io::AsyncSeekExt;
    let Ok(path) = lib.file(&name) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(mut file) = tokio::fs::File::open(path).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let tile = query.tile == Some(1);
    // Tiles can be re-encoded. A range is meaningful only on the original.
    if !tile && headers.contains_key(header::RANGE) && !headers.contains_key(header::IF_RANGE) {
        return media_range::serve(file, headers).await;
    }
    let stream = |file| Body::from_stream(tokio_util::io::ReaderStream::new(file));
    let body = if tile {
        match images.get(&name, &mut file).await {
            Some(bytes) => Body::from(bytes),
            None if file.rewind().await.is_ok() => stream(file),
            None => return StatusCode::INTERNAL_SERVER_ERROR.into_response(),
        }
    } else {
        stream(file)
    };
    (
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (header::CONTENT_DISPOSITION, "attachment"),
            (header::ACCEPT_RANGES, if tile { "none" } else { "bytes" }),
        ],
        body,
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
