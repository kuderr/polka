//! Only a desktop process with a local approval UI can offer pairing.
use crate::{browser_port, router, serve_app, store::Shared, PORT};
use anyhow::{ensure, Context, Result};
use axum::{
    extract::{DefaultBodyLimit, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::post,
    Json, Router,
};
use ring::hmac;
use serde::Deserialize;
use serde_json::json;
use std::{sync::Arc, time::Duration};
use tokio::{net::TcpListener, sync::Mutex};
use tower_http::set_header::SetResponseHeaderLayer;

pub fn desktop_port(value: Option<&str>) -> Result<u16> {
    let port = value
        .map(str::parse)
        .transpose()
        .context("Invalid POLKA_PORT")?
        .unwrap_or(PORT);
    ensure!(
        browser_port(port),
        "Choose a browser-compatible POLKA_PORT (1024–65535)"
    );
    Ok(port)
}

pub async fn listen(port: u16) -> Result<TcpListener> {
    TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port)).await.with_context(|| {
        format!("Polka cannot use 127.0.0.1:{port}. Free the port or set POLKA_PORT to another port.")
    })
}

#[derive(Clone)]
struct Pairing {
    library: Shared,
    approve: Arc<dyn Fn(&str) -> bool + Send + Sync>,
    prompt: Arc<Mutex<()>>,
}

pub async fn serve(
    listener: TcpListener,
    library: Shared,
    approve: impl Fn(&str) -> bool + Send + Sync + 'static,
) -> Result<()> {
    ensure!(
        listener.local_addr()?.ip().is_loopback(),
        "Pairing is local only"
    );
    let local = Router::new()
        .route("/api/extension/pair", post(pair))
        .route("/api/extension/probe", post(probe))
        .layer(DefaultBodyLimit::max(256))
        .layer(SetResponseHeaderLayer::overriding(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-store"),
        ))
        .with_state(Pairing {
            library: library.clone(),
            approve: Arc::new(approve),
            prompt: Arc::default(),
        });
    let app = router(library.clone()).merge(local);
    serve_app(listener, library, app).await
}

fn extension_origin(headers: &HeaderMap) -> bool {
    headers
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("chrome-extension://"))
        .is_some_and(|id| id.len() == 32 && id.bytes().all(|c| (b'a'..=b'p').contains(&c)))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Pair {
    code: String,
}

async fn pair(
    State(state): State<Pairing>,
    headers: HeaderMap,
    Json(request): Json<Pair>,
) -> Response {
    // Origin filters out web pages. Only explicit desktop approval grants access.
    if !extension_origin(&headers)
        || request.code.len() != 6
        || !request.code.bytes().all(|c| c.is_ascii_digit())
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Ok(guard) = state.prompt.try_lock_owned() else {
        return StatusCode::CONFLICT.into_response();
    };
    let approved = tokio::task::spawn_blocking(move || {
        // Keep the gate until the dialog closes, even if the request times out.
        let _guard = guard;
        (state.approve)(&request.code)
    });
    if !matches!(
        tokio::time::timeout(Duration::from_secs(60), approved).await,
        Ok(Ok(true))
    ) {
        return StatusCode::FORBIDDEN.into_response();
    }
    Json(json!({"clip": state.library.clip})).into_response()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Probe {
    nonce: String,
}

// An application can take over a port while Polka is closed. Prove the same
// add-only key is still in use before the extension sends any private data.
async fn probe(
    State(state): State<Pairing>,
    headers: HeaderMap,
    Json(request): Json<Probe>,
) -> Response {
    if !extension_origin(&headers) || !crate::store::valid_hash(&request.nonce) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let key = hmac::Key::new(hmac::HMAC_SHA256, state.library.clip.as_bytes());
    Json(json!({"proof": hmac::sign(&key, request.nonce.as_bytes()).as_ref()})).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::Library;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[tokio::test]
    async fn only_local_desktop_approval_can_issue_capture_access() -> Result<()> {
        let root = tempfile::tempdir()?;
        let lib = Library::open(root.path().to_owned())?;
        let listener = listen(0).await?;
        let base = format!("http://{}", listener.local_addr()?);
        let prompts = Arc::new(AtomicUsize::new(0));
        let seen = prompts.clone();
        let running = tokio::spawn(serve(listener, lib.clone(), move |code| {
            seen.fetch_add(1, Ordering::SeqCst);
            code == "123456"
        }));
        let client = reqwest::Client::builder().no_proxy().build()?;
        let pair = |origin: &str, code: &str| {
            client
                .post(format!("{base}/api/extension/pair"))
                .header(header::ORIGIN, origin)
                .header(header::CONTENT_TYPE, "application/json")
                .body(json!({"code":code}).to_string())
                .send()
        };
        let origin = "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        for bad in ["https://example.test", "chrome-extension://a", "null"] {
            assert_eq!(pair(bad, "123456").await?.status(), 403);
        }
        assert_eq!(pair(origin, "wrong").await?.status(), 403);
        assert_eq!(prompts.load(Ordering::SeqCst), 0);
        assert_eq!(pair(origin, "000001").await?.status(), 403);
        let granted = pair(origin, "123456").await?;
        assert_eq!(granted.headers()[header::CACHE_CONTROL], "no-store");
        let body: serde_json::Value = serde_json::from_slice(&granted.bytes().await?)?;
        assert!(body == json!({"clip": lib.clip}));
        assert_eq!(prompts.load(Ordering::SeqCst), 2);
        let probe = client
            .post(format!("{base}/api/extension/probe"))
            .header(header::ORIGIN, origin)
            .header(header::CONTENT_TYPE, "application/json")
            .body(json!({"nonce":"a".repeat(64)}).to_string())
            .send()
            .await?
            .bytes()
            .await?;
        let probe: serde_json::Value = serde_json::from_slice(&probe)?;
        let proof: Vec<u8> = serde_json::from_value(probe["proof"].clone())?;
        let key = hmac::Key::new(hmac::HMAC_SHA256, lib.clip.as_bytes());
        assert!(hmac::verify(&key, "a".repeat(64).as_bytes(), &proof).is_ok());
        assert!(hmac::verify(&key, "b".repeat(64).as_bytes(), &proof).is_err());
        assert_eq!(
            client
                .post(format!("{base}/api/rpc"))
                .bearer_auth(&lib.clip)
                .header(header::CONTENT_TYPE, "application/json")
                .body(json!({"op":"state"}).to_string())
                .send()
                .await?
                .status(),
            401
        );
        running.abort();
        let plain = listen(0).await?;
        let other = plain.local_addr()?;
        let server = tokio::spawn(crate::serve(plain, lib));
        assert_eq!(
            client
                .post(format!("http://{other}/api/extension/pair"))
                .header(header::ORIGIN, origin)
                .header(header::CONTENT_TYPE, "application/json")
                .body(json!({"code":"123456"}).to_string())
                .send()
                .await?
                .status(),
            404
        );
        server.abort();
        Ok(())
    }
}
