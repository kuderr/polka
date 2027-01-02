//! Read an attached Office file on demand, without writing a rendition,
//! unpacking to disk or granting the agent and capture roles file access.
mod document;
mod package;
mod slides;
#[cfg(test)]
mod tests;
mod workbook;
mod xml;

use crate::{
    managed_dir::Dir,
    store::{check_generation, hash, valid_hash, Shared, MB},
    Login,
};
use anyhow::{bail, ensure, Context, Result};
use axum::{
    extract::{Path, Query, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
    Extension,
};
use package::Package;
use serde::{Deserialize, Serialize};
use tokio::{
    sync::{Semaphore, SemaphorePermit},
    task::spawn_blocking,
};

const POSTER_ROWS: usize = 8;

fn excerpt(value: &str, chars: usize) -> &str {
    value
        .char_indices()
        .nth(chars)
        .map_or(value, |(end, _)| &value[..end])
}

#[derive(Deserialize)]
pub(super) struct Source {
    id: i64,
    generation: String,
    #[serde(default)]
    poster: bool,
}

#[derive(Serialize)]
struct Preview {
    #[serde(flatten)]
    content: Content,
    images: Vec<String>,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum Content {
    Slides(slides::Deck),
    Document { blocks: Vec<document::Block> },
    Workbook { sheets: Vec<workbook::Sheet> },
}

fn parse(data: &[u8], extension: &str, poster: bool) -> Result<Preview> {
    let mut package = Package::open(data, poster)?;
    let root = package.links("")?;
    // Only the expected Office main part is eligible. Embedded packages,
    // scripts, external objects and macro parts are never opened.
    let content = match (extension, root.first("officeDocument")) {
        ("pptx", Some("ppt/presentation.xml")) => Content::Slides(slides::read(&mut package)?),
        ("docx", Some("word/document.xml")) => Content::Document {
            blocks: document::read(&mut package)?,
        },
        ("xlsx", Some("xl/workbook.xml")) => Content::Workbook {
            sheets: workbook::read(&mut package)?,
        },
        _ => bail!("unsupported package"),
    };
    Ok(Preview {
        content,
        images: package.images,
    })
}

fn preview(lib: &Shared, name: &str, source: Source) -> Result<Vec<u8>> {
    ensure!(
        source.id > 0 && valid_hash(name) && !source.generation.is_empty(),
        "bad source"
    );
    let current = || -> Result<String> {
        let db = lib.conn()?;
        check_generation(&db, &source.generation)?;
        let file: String = db.query_row(
            "SELECT filename FROM items WHERE id=?1 AND attachment=?2 AND kind='file' AND trashed=0 AND state<>'missing'",
            rusqlite::params![source.id,name],
            |r| r.get(0),
        )?;
        let ext = file
            .rsplit_once('.')
            .context("no extension")?
            .1
            .to_ascii_lowercase();
        ensure!(
            matches!(ext.as_str(), "docx" | "pptx" | "xlsx"),
            "unsupported file"
        );
        Ok(ext)
    };
    let ext = current()?;
    let data = {
        let _guard = lib.media_gate.read().unwrap_or_else(|e| e.into_inner());
        Dir::open(&lib.root.canonicalize()?)?
            .child("files", false)?
            .bytes(name, package::MAX_ARCHIVE as u64)?
    };
    ensure!(hash(&data) == name, "damaged attachment");
    let file = parse(&data, &ext, source.poster)?;
    drop(data);
    ensure!(current()? == ext, "stale");
    let bytes = serde_json::to_vec(&file)?;
    let max = if source.poster { 6 * MB } else { 24 * MB };
    ensure!(bytes.len() <= max, "preview budget");
    Ok(bytes)
}

// Keep shelf requests out of both interactive reader slots. A cancelled
// request drops out of the wait queue before reading the attachment.
async fn slot(poster: bool) -> Option<SemaphorePermit<'static>> {
    static READERS: Semaphore = Semaphore::const_new(2);
    static POSTERS: Semaphore = Semaphore::const_new(1);
    if poster {
        POSTERS.acquire().await.ok()
    } else {
        READERS.try_acquire().ok()
    }
}

pub(super) async fn read(
    State(lib): State<Shared>,
    Path(name): Path<String>,
    Query(source): Query<Source>,
    Extension(login): Extension<Login>,
) -> Response {
    let Some(slot) = slot(source.poster).await else {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    };
    if source.poster && !login.active(&lib).await {
        return crate::unauthorized();
    }
    let library = lib.clone();
    let result = spawn_blocking(move || {
        let _slot = slot;
        preview(&library, &name, source)
    })
    .await;
    if !login.active(&lib).await {
        return crate::unauthorized();
    }
    match result {
        Ok(Ok(bytes)) => ([(header::CONTENT_TYPE, "application/json")], bytes).into_response(),
        _ => StatusCode::UNPROCESSABLE_ENTITY.into_response(),
    }
}
