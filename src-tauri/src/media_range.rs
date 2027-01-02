//! Single byte ranges for authenticated attachment reads. The existing media
//! handler checks the key and resolves the hash before handing us the file.
use axum::{
    body::Body,
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use std::ops::Range;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio_util::io::ReaderStream;

fn bounds(value: &str, len: u64) -> Option<Range<u64>> {
    fn number(value: &str) -> Option<u64> {
        if !value.bytes().all(|n| n.is_ascii_digit()) {
            return None;
        }
        value.parse().ok()
    }
    let (unit, bytes) = value.trim().split_once('=')?;
    if !unit.eq_ignore_ascii_case("bytes") {
        return None;
    }
    let (start, end) = bytes.split_once('-')?;
    let range = match (start, end) {
        ("", suffix) => len.saturating_sub(number(suffix)?)..len,
        (first, "") => number(first)?..len,
        (first, last) => number(first)?..number(last)?.saturating_add(1).min(len),
    };
    (!range.is_empty()).then_some(range)
}

pub(crate) async fn serve(mut file: tokio::fs::File, headers: HeaderMap) -> Response {
    let Ok(meta) = file.metadata().await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let len = meta.len();
    let mut values = headers.get_all(header::RANGE).iter();
    let Some(range) = values
        .next()
        .filter(|_| values.next().is_none())
        .and_then(|v| v.to_str().ok())
        .and_then(|v| bounds(v, len))
    else {
        return (
            StatusCode::RANGE_NOT_SATISFIABLE,
            [(header::CONTENT_RANGE, format!("bytes */{len}"))],
        )
            .into_response();
    };
    if file
        .seek(std::io::SeekFrom::Start(range.start))
        .await
        .is_err()
    {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    let count = range.end - range.start;
    (
        StatusCode::PARTIAL_CONTENT,
        [
            (header::ACCEPT_RANGES, "bytes".to_owned()),
            (header::CONTENT_TYPE, "application/octet-stream".to_owned()),
            (header::CONTENT_DISPOSITION, "attachment".to_owned()),
            (
                header::CONTENT_RANGE,
                format!("bytes {}-{}/{len}", range.start, range.end - 1),
            ),
            (header::CONTENT_LENGTH, count.to_string()),
        ],
        Body::from_stream(ReaderStream::new(file.take(count))),
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn one_bounded_original_region() {
        assert_eq!(bounds("bytes=2-6", 9), Some(2..7));
        assert_eq!(bounds("bytes=2-99", 9), Some(2..9));
        assert_eq!(bounds("bytes=8-", 9), Some(8..9));
        assert_eq!(bounds("bytes=-2", 9), Some(7..9));
        assert_eq!(bounds("bytes=-99", 9), Some(0..9));
        assert_eq!(bounds("bytes=0-18446744073709551615", 9), Some(0..9));
        for value in [
            "bytes=9-",
            "bytes=5-4",
            "bytes=-0",
            "bytes=-",
            "bytes=+1-",
            "bytes=0-0,2-3",
            "pages=1-2",
        ] {
            assert!(bounds(value, 9).is_none());
        }
        assert!(bounds("bytes=0-", 0).is_none());
    }
}
