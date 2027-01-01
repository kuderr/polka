//! Send the initial shelf as it is encoded. Browser decoding and network I/O
//! overlap SQLite reads without holding the library lock across a network wait.
use super::{error, run_json, unauthorized, Login, Request, Shared};
use anyhow::Result;
use axum::{
    body::{Body, Bytes},
    http::{header, uri::Authority, Extensions, HeaderMap, StatusCode, Version},
    response::{IntoResponse, Response},
};
use futures_util::StreamExt;
use std::io::{self, BufWriter, Write};
use tokio::{
    sync::mpsc::{unbounded_channel, UnboundedSender},
    task::spawn_blocking,
};
use tower_http::compression::{predicate::Predicate, CompressionLayer, CompressionLevel};

#[derive(Clone, Copy)]
pub(super) struct Port(pub u16);

impl Port {
    // The Host port differs for the documented SSH forward. A direct local
    // client gains nothing from compression. This is only a bandwidth hint,
    // never an access decision.
    pub(super) fn remote(self, headers: &HeaderMap) -> bool {
        let Some(host) = headers
            .get(header::HOST)
            .and_then(|h| h.to_str().ok())
            .and_then(|h| h.parse::<Authority>().ok())
        else {
            return false;
        };
        let name = host.host();
        let local = name.eq_ignore_ascii_case("localhost")
            || name
                .trim_matches(['[', ']'])
                .parse::<std::net::IpAddr>()
                .is_ok_and(|ip| ip.is_loopback());
        !local || host.port_u16().is_some_and(|port| port != self.0)
    }
}

#[derive(Clone, Copy)]
pub(super) struct Compress;

// Compress after the database writer. The HTTP layer negotiates the codec,
// preserves cancellation and leaves errors, login responses and deltas alone.
pub(super) fn compression() -> CompressionLayer<impl Predicate> {
    CompressionLayer::new()
        .quality(CompressionLevel::Precise(1))
        .compress_when(
            |_: StatusCode, _: Version, _: &HeaderMap, ext: &Extensions| {
                ext.get::<Compress>().is_some()
            },
        )
}

const CHUNK: usize = 256 * 1024;

pub(super) async fn serve(lib: Shared, data: Request, login: Login) -> Response {
    if matches!(login, Login::Owner) && data.compact_catalog() {
        return stream(move |out| lib.write_catalog(&data, out)).await;
    }
    // A revocable device must still be authorized after waiting for the
    // snapshot. Do not send it any bytes until that check succeeds.
    let reader = lib.clone();
    let response = run_json(move || reader.catalog_bytes(&data)).await;
    if login.active(&lib).await {
        response
    } else {
        unauthorized()
    }
}

// One finite snapshot per response. Even if the client stops reading, at
// most the original response bytes are queued, plus the small writer buffer
// and per-chunk metadata. Never wait for queue space under the database lock.
// Disconnecting drops the receiver and stops encoding at the next write.
struct Pipe(UnboundedSender<Bytes>);
impl Write for Pipe {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        // BufWriter bypasses its own buffer for a single very large value.
        // Keep cancellation responsive even for full, unabridged Markdown.
        if self.0.is_closed() {
            return Err(io::ErrorKind::BrokenPipe.into());
        }
        let data = &data[..data.len().min(CHUNK)];
        self.0
            .send(Bytes::copy_from_slice(data))
            .map_err(|_| io::ErrorKind::BrokenPipe)?;
        Ok(data.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

async fn stream(job: impl FnOnce(&mut BufWriter<Pipe>) -> Result<()> + Send + 'static) -> Response {
    let (tx, mut rx) = unbounded_channel();
    let producer = spawn_blocking(move || {
        let mut out = BufWriter::with_capacity(CHUNK, Pipe(tx));
        let result = job(&mut out).and_then(|_| Ok(out.flush()?));
        // BufWriter would also flush a partial result on drop after an error.
        let _ = out.into_parts();
        result
    });
    let Some(first) = rx.recv().await else {
        return match producer.await {
            Ok(Err(err)) => error(&err.to_string()),
            _ => error("Не удалось выполнить операцию"),
        };
    };
    // Headers are committed after the first chunk. On a late encoding error
    // fail the transport rather than reporting a successful truncated body.
    let state = Some((Some(first), rx, producer));
    let chunks = futures_util::stream::unfold(state, |state| async move {
        let (first, mut rx, producer) = state?;
        let next = match first {
            Some(part) => Some(part),
            None => rx.recv().await,
        };
        if let Some(part) = next {
            return Some((Ok(part), Some((None, rx, producer))));
        }
        match producer.await {
            Ok(Ok(())) => None,
            _ => Some((Err(io::Error::from(io::ErrorKind::UnexpectedEof)), None)),
        }
    });
    (
        [(header::CONTENT_TYPE, "application/json")],
        // A streaming compressor can probe EOF again while finishing a frame.
        Body::from_stream(chunks.fuse()),
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::Library;
    use axum::{body::to_bytes, http::StatusCode};
    use serde_json::{json, Value};
    use std::time::Duration;
    use tokio::time::timeout;

    fn request() -> Request {
        serde_json::from_value(json!({
            "op":"state", "incremental":true, "itemRows":1, "bodyPreview":2
        }))
        .unwrap()
    }

    #[tokio::test]
    async fn stalled_reader_allows_writes_and_receives_one_consistent_snapshot() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let lib = Library::open(dir.path().into())?;
        let generation = crate::store::generation(&*lib.conn()?)?;
        // Keep the shortened Unicode excerpts larger than four chunks.
        let note = "🧊".repeat(2200);
        let items: Vec<_> = (0..300)
            .map(|id| json!({"title":format!("A{id}"),"body":note,"tag_names":["Blue"]}))
            .collect();
        lib.execute(serde_json::from_value(json!({
            "op":"add", "items":items, "generation":generation
        }))?)?;
        let expected = lib.catalog_bytes(&request())?;
        assert!(expected.len() > CHUNK * 4);
        let response = serve(lib.clone(), request(), Login::Owner).await;
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(response.headers()[header::CONTENT_TYPE], "application/json");
        let writer = lib.clone();
        let write = spawn_blocking(move || {
            writer.execute(serde_json::from_value(json!({
                "op":"add", "items":[{"body":"Later"}], "generation":generation
            }))?)
        });
        let next = timeout(Duration::from_secs(5), write).await???;
        assert_eq!(next["count"], 1);
        let body = to_bytes(response.into_body(), expected.len()).await?;
        assert!(body.as_ref() == expected);
        let decoded: Value = serde_json::from_slice(&body)?;
        assert_eq!(decoded["items"].as_array().unwrap().len(), 300);
        assert!(decoded["items"][0][5]["preview"].is_string());
        assert_eq!(decoded["itemTags"].as_array().unwrap().len(), 300);
        Ok(())
    }

    #[tokio::test]
    async fn failed_encoding_returns_an_error_before_or_after_headers() -> Result<()> {
        let early = stream(|out| {
            out.write_all(b"partial")?;
            anyhow::bail!("read failed")
        })
        .await;
        assert_eq!(early.status(), StatusCode::BAD_REQUEST);
        let error = to_bytes(early.into_body(), 1024).await?;
        assert_eq!(
            serde_json::from_slice::<Value>(&error)?,
            json!({"error":"read failed"})
        );
        let late = stream(|out| {
            out.write_all(b"partial")?;
            out.flush()?;
            anyhow::bail!("read failed")
        })
        .await;
        assert_eq!(late.status(), StatusCode::OK);
        assert!(to_bytes(late.into_body(), 1024).await.is_err());
        Ok(())
    }

    #[tokio::test]
    async fn disconnect_stops_the_producer_at_the_next_chunk() -> Result<()> {
        let (resume, gate) = std::sync::mpsc::channel();
        let (finish, done) = tokio::sync::oneshot::channel();
        let response = stream(move |out| {
            out.write_all(b"start")?;
            out.flush()?;
            gate.recv_timeout(Duration::from_secs(5))?;
            let result = out.write_all(&vec![0; CHUNK]);
            let _ = finish.send(result.err().map(|e| e.kind()));
            Ok(())
        })
        .await;
        drop(response);
        resume.send(())?;
        let error = timeout(Duration::from_secs(5), done).await??;
        assert_eq!(error, Some(io::ErrorKind::BrokenPipe));
        Ok(())
    }

    #[test]
    fn a_single_large_value_cannot_bypass_the_chunk_size() -> Result<()> {
        let (tx, mut rx) = unbounded_channel();
        let mut out = BufWriter::with_capacity(CHUNK, Pipe(tx));
        out.write_all(&vec![1; CHUNK * 2 + 23])?;
        out.flush()?;
        for expected in [CHUNK, CHUNK, 23] {
            assert_eq!(rx.try_recv()?.len(), expected);
        }
        assert!(rx.is_empty());
        Ok(())
    }

    #[tokio::test]
    async fn revoked_device_never_gets_a_partial_catalog() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let lib = Library::open(dir.path().into())?;
        // Simulate a device that was active in the router but has since
        // disappeared from the registry.
        let login = Login::Device {
            secret: "0".repeat(64),
            capture: false,
        };
        let response = serve(lib, request(), login).await;
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        Ok(())
    }
}
