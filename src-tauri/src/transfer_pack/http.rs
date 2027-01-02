use super::{reader, undo, writer, Failure, Selection, Shared, MAX_BYTES, MAX_CARDS};
use crate::{store::MB, unauthorized, Login};
use anyhow::{ensure, Context, Result};
use axum::{
    body::Body,
    extract::{
        rejection::{JsonRejection, QueryRejection},
        DefaultBodyLimit, Query, State,
    },
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::post,
    Extension, Json, Router,
};
use futures_util::StreamExt;
use serde::Deserialize;
use serde_json::{json, Value};
use std::fs::File;
use tokio::{io::AsyncWriteExt, sync::Semaphore, task::spawn_blocking};
use tokio_util::io::ReaderStream;

static TRANSFERS: Semaphore = Semaphore::const_new(2);

pub(crate) fn routes() -> Router<Shared> {
    Router::new()
        .route(
            "/api/share/preview",
            post(preview).layer(DefaultBodyLimit::max(2 * MB)),
        )
        .route(
            "/api/share/export",
            post(download).layer(DefaultBodyLimit::max(2 * MB)),
        )
        .route(
            "/api/share/inspect",
            post(inspect).layer(DefaultBodyLimit::disable()),
        )
        .route(
            "/api/share/import",
            post(apply).layer(DefaultBodyLimit::disable()),
        )
        .route(
            "/api/share/undo",
            post(revert).layer(DefaultBodyLimit::max(1024)),
        )
}

fn error(e: anyhow::Error) -> Response {
    let (code, message) = Failure::from_error(&e).message();
    (
        StatusCode::BAD_REQUEST,
        Json(json!({"error":message,"code":code})),
    )
        .into_response()
}

fn reply(result: Result<Response>) -> Response {
    result.unwrap_or_else(error)
}

fn json_response(value: Value) -> Result<Response> {
    Ok((
        [(header::CONTENT_TYPE, "application/json")],
        serde_json::to_vec(&value)?,
    )
        .into_response())
}

type Selected = Result<Json<Selection>, JsonRejection>;

async fn preview(
    State(app): State<Shared>,
    Extension(login): Extension<Login>,
    body: Selected,
) -> Response {
    prepare(app, login, body, false).await
}

async fn download(
    State(app): State<Shared>,
    Extension(login): Extension<Login>,
    body: Selected,
) -> Response {
    prepare(app, login, body, true).await
}

async fn prepare(app: Shared, login: Login, body: Selected, download: bool) -> Response {
    let Ok(Json(selection)) = body else {
        return error(Failure::Selection.into());
    };
    let Ok(permit) = TRANSFERS.try_acquire() else {
        return error(Failure::Busy.into());
    };
    if !login.active(&app).await {
        return unauthorized();
    }
    let lib = app.clone();
    let role = login.clone();
    let result = spawn_blocking(move || {
        let _permit = permit;
        ensure!(!download || !selection.digest.is_empty(), Failure::Changed);
        let disposition = if selection.is_markdown() {
            "attachment; filename=Polka.zip"
        } else {
            "attachment; filename=Polka.polka"
        };
        let key = role.key(&lib).context(Failure::Private)?;
        let prepared = writer::export_as(&lib, selection, key)?;
        if !download {
            return json_response(prepared.summary);
        }
        let file = prepared.archive.into_file();
        let size = file.metadata()?.len().to_string();
        let stream = ReaderStream::new(tokio::fs::File::from_std(file));
        Ok((
            [
                (header::CONTENT_TYPE, "application/zip"),
                (header::CONTENT_DISPOSITION, disposition),
                (header::CONTENT_LENGTH, &size),
            ],
            Body::from_stream(stream),
        )
            .into_response())
    })
    .await;
    if !login.active(&app).await {
        return unauthorized();
    }
    reply(result.unwrap_or_else(|_| Err(Failure::Storage.into())))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Import {
    digest: String,
    #[serde(default)]
    reuse: String,
}

impl Import {
    fn ids(&self) -> Result<Vec<i64>> {
        ensure!(super::blob_name(&self.digest), Failure::Changed);
        if self.reuse.is_empty() || self.reuse == "false" {
            return Ok(Vec::new());
        }
        let mut ids = Vec::new();
        for word in self.reuse.split(',') {
            ensure!(ids.len() < MAX_CARDS, Failure::Size);
            ids.push(word.parse().context(Failure::Match)?);
        }
        Ok(ids)
    }
}

async fn receive(app: &Shared, headers: HeaderMap, data: Body) -> Result<File> {
    if let Some(size) = headers.get(header::CONTENT_LENGTH) {
        ensure!(size.to_str()?.parse::<u64>()? <= MAX_BYTES, Failure::Size);
    }
    let mut file = tokio::fs::File::from_std(tempfile::tempfile_in(&app.root)?);
    let mut stream = data.into_data_stream();
    let mut bytes = 0;
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.context(Failure::Invalid)?;
        bytes += chunk.len() as u64;
        ensure!(bytes <= MAX_BYTES, Failure::Size);
        file.write_all(&chunk).await?;
    }
    file.flush().await?;
    Ok(file.into_std().await)
}

async fn inspect(
    State(app): State<Shared>,
    Extension(login): Extension<Login>,
    headers: HeaderMap,
    data: Body,
) -> Response {
    process(app, login, headers, data, None).await
}

async fn apply(
    State(app): State<Shared>,
    Extension(login): Extension<Login>,
    headers: HeaderMap,
    query: Result<Query<Import>, QueryRejection>,
    data: Body,
) -> Response {
    let Ok(Query(query)) = query else {
        return error(Failure::Invalid.into());
    };
    let ids = match query.ids() {
        Ok(ids) => ids,
        Err(e) => return error(e),
    };
    process(app, login, headers, data, Some((query.digest, ids))).await
}

async fn process(
    app: Shared,
    login: Login,
    headers: HeaderMap,
    data: Body,
    action: Option<(String, Vec<i64>)>,
) -> Response {
    let Ok(permit) = TRANSFERS.try_acquire() else {
        return error(Failure::Busy.into());
    };
    let file = match receive(&app, headers, data).await {
        Ok(file) => file,
        Err(e) => return error(e),
    };
    let lib = app.clone();
    let checked = match spawn_blocking(move || reader::zip(&lib, file)).await {
        Ok(Ok(checked)) => checked,
        Ok(Err(e)) => return error(e),
        Err(_) => return error(Failure::Invalid.into()),
    };
    // A named device might have been revoked during the upload or validation.
    if !login.active(&app).await {
        return unauthorized();
    }
    reply(
        spawn_blocking(move || {
            let _permit = permit;
            let result = match action {
                Some((digest, ids)) => checked.import(&app, &digest, &ids)?,
                None => checked.preview(&app)?,
            };
            json_response(result)
        })
        .await
        .unwrap_or_else(|_| Err(Failure::Storage.into())),
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Undo {
    undo: String,
}

async fn revert(
    State(app): State<Shared>,
    Extension(login): Extension<Login>,
    body: Result<Json<Undo>, JsonRejection>,
) -> Response {
    let Ok(Json(request)) = body else {
        return error(Failure::Undo.into());
    };
    if !login.active(&app).await {
        return unauthorized();
    }
    reply(
        spawn_blocking(move || json_response(undo(&app, &request.undo)?))
            .await
            .unwrap_or_else(|_| Err(Failure::Undo.into())),
    )
}
