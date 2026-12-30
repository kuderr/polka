use crate::store::{clean, Shared, MB};
use anyhow::{bail, ensure, Context, Result};
use image::{ImageFormat, ImageReader};
use reqwest::{header, redirect, Client};
use rusqlite::{params, OptionalExtension};
use scraper::{Html, Selector};
use std::{
    io::Cursor,
    net::{IpAddr, Ipv4Addr},
    time::Duration,
};
use tokio::{
    net::lookup_host,
    time::{sleep, timeout},
};
use url::Url;

pub fn thumbnail(bytes: &[u8]) -> Result<Vec<u8>> {
    ensure!(
        bytes.len() <= 40 * MB,
        "Слишком большое изображение для превью"
    );
    let reader = ImageReader::new(Cursor::new(bytes)).with_guessed_format()?;
    let (w, h) = reader.into_dimensions()?;
    ensure!(
        (w as u64) * (h as u64) <= 40_000_000 && w > 0 && h > 0,
        "Недопустимый размер изображения"
    );
    let mut reader = ImageReader::new(Cursor::new(bytes)).with_guessed_format()?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(190 * 1024 * 1024);
    reader.limits(limits);
    let mut image = reader.decode()?;
    if image.width() > 780 || image.height() > 620 {
        image = image.thumbnail(780, 620)
    }
    let mut buf = Cursor::new(Vec::new());
    let format = if image.color().has_alpha() {
        ImageFormat::Png
    } else {
        ImageFormat::Jpeg
    };
    image.write_to(&mut buf, format)?;
    Ok(buf.into_inner())
}
pub fn youtube_id(u: &Url) -> Option<String> {
    let host = u
        .host_str()?
        .trim_start_matches("www.")
        .trim_start_matches("m.");
    let mut p = u.path_segments()?;
    let id = if host == "youtu.be" {
        p.next()?.to_owned()
    } else if matches!(host, "youtube.com" | "youtube-nocookie.com") {
        match p.next()? {
            "watch" => u.query_pairs().find(|(k, _)| k == "v")?.1.into_owned(),
            "shorts" | "embed" | "live" => p.next()?.to_owned(),
            _ => return None,
        }
    } else {
        return None;
    };
    (id.len() == 11
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-'))
    .then_some(id)
}
fn public_v4(i: Ipv4Addr) -> bool {
    let [a, b, c, _] = i.octets();
    !(i.is_private()
        || i.is_loopback()
        || i.is_link_local()
        || i.is_documentation()
        || a == 0
        || a >= 224
        || (a == 100 && (64..=127).contains(&b))
        || (a == 198 && (18..=19).contains(&b))
        || (a == 192 && b == 0 && c == 0)
        || (a == 192 && b == 88 && c == 99))
}
pub fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(i) => public_v4(i),
        IpAddr::V6(i) => {
            let s = i.segments();
            (s[0] & 0xe000) == 0x2000
                && s[0] != 0x2002
                && !(s[0] == 0x2001 && (s[1] <= 0x1ff || s[1] == 0xdb8))
        }
    }
}
async fn load(mut url: Url, cap: usize) -> Result<(Url, Vec<u8>, String)> {
    for _ in 0..5 {
        ensure!(
            matches!(url.scheme(), "http" | "https")
                && url.username().is_empty()
                && url.password().is_none()
                && url.port().is_none(),
            "Нестандартный адрес"
        );
        let host = url
            .host_str()
            .context("Нет адреса")?
            .trim_matches(['[', ']'])
            .to_owned();
        ensure!(
            !host.ends_with(".local") && host != "localhost" && host.contains(['.', ':']),
            "Нужен внешний адрес"
        );
        let addresses = lookup_host((host.as_str(), url.port_or_known_default().unwrap_or(443)))
            .await?
            .collect::<Vec<_>>();
        ensure!(
            !addresses.is_empty() && addresses.iter().all(|a| public_ip(a.ip())),
            "Локальный адрес"
        );
        let client = Client::builder()
            .no_proxy()
            .redirect(redirect::Policy::none())
            .resolve_to_addrs(&host, &addresses)
            .timeout(Duration::from_secs(8))
            .connect_timeout(Duration::from_secs(4))
            .user_agent("Mozilla/5.0 (compatible; Polka/1.0; local bookmark preview)")
            .build()?;
        let r = client
            .get(url.clone())
            .header(
                header::ACCEPT,
                "text/html, image/*, application/json;q=0.9, */*;q=0.5",
            )
            .header(header::ACCEPT_LANGUAGE, "ru,en;q=0.8")
            .send()
            .await?;
        if r.status().is_redirection() {
            let next = url.join(
                r.headers()
                    .get(header::LOCATION)
                    .context("Нет редиректа")?
                    .to_str()?,
            )?;
            ensure!(
                !(url.scheme() == "https" && next.scheme() == "http"),
                "Небезопасный редирект"
            );
            url = next;
            continue;
        }
        let mut r = r.error_for_status()?;
        let ct = r
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|h| h.to_str().ok())
            .unwrap_or("")
            .to_ascii_lowercase();
        let limit = if ct.starts_with("text/html") {
            cap.min(850_000)
        } else {
            cap
        };
        let mut bytes = Vec::new();
        while let Some(c) = r.chunk().await? {
            let available = limit.saturating_sub(bytes.len());
            bytes.extend_from_slice(&c[..available.min(c.len())]);
            if bytes.len() >= limit {
                break;
            }
        }
        return Ok((url, bytes, ct));
    }
    bail!("Слишком много перенаправлений")
}
fn tidy(v: &str, len: usize) -> String {
    clean(&v.split_whitespace().collect::<Vec<_>>().join(" "), len)
}
fn parse(doc: &str, base: &Url) -> (String, String, Option<Url>) {
    let h = Html::parse_document(doc);
    let find = |selectors: &[&str]| {
        for sel in selectors {
            let Ok(s) = Selector::parse(sel) else {
                continue;
            };
            for el in h.select(&s) {
                let t = el
                    .value()
                    .attr("content")
                    .or_else(|| el.value().attr("href"))
                    .map(|x| x.to_string())
                    .unwrap_or_else(|| el.text().collect::<String>());
                if !t.trim().is_empty() {
                    return t;
                }
            }
        }
        String::new()
    };
    let title = find(&[
        "meta[property='og:title']",
        "meta[name='twitter:title']",
        "title",
        "h1",
    ]);
    let desc = find(&[
        "meta[property='og:description']",
        "meta[name='description']",
        "meta[name='twitter:description']",
    ]);
    let cover = find(&[
        "meta[property='og:image:secure_url']",
        "meta[property='og:image']",
        "meta[name='twitter:image']",
        "link[rel='image_src']",
    ]);
    let image = if cover.trim().is_empty() {
        None
    } else {
        base.join(cover.trim()).ok()
    };
    (tidy(&title, 400), tidy(&desc, 1200), image)
}
async fn fetch_meta(u: &str, library: Shared) -> Result<(String, String, String)> {
    let url = Url::parse(u)?;
    let (title, desc, preview, body) = if let Some(id) = youtube_id(&url) {
        let t=Url::parse(&format!("https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D{}&format=json",id))?;
        let json = match load(t, 100_000).await {
            Ok((_, b, _)) => serde_json::from_slice::<serde_json::Value>(&b).unwrap_or_default(),
            _ => serde_json::Value::Null,
        };
        (
            tidy(json["title"].as_str().unwrap_or(""), 400),
            tidy(json["author_name"].as_str().unwrap_or(""), 200),
            Some(Url::parse(&format!(
                "https://i.ytimg.com/vi/{}/hqdefault.jpg",
                id
            ))?),
            None,
        )
    } else {
        let (base, bytes, ct) = load(url, 8 * MB).await?;
        if ct.starts_with("image/") {
            (String::new(), String::new(), None, Some(bytes))
        } else {
            ensure!(
                ct.is_empty() || ct.contains("html") || ct.contains("xml"),
                "Нет метаданных"
            );
            let (t, d, p) = parse(&String::from_utf8_lossy(&bytes), &base);
            (t, d, p, None)
        }
    };
    let data = if let Some(src) = preview {
        timeout(Duration::from_secs(8), load(src, 8 * MB))
            .await
            .ok()
            .and_then(Result::ok)
            .map(|(_, b, _)| b)
    } else {
        body
    };
    let cover = if let Some(bytes) = data {
        tokio::task::spawn_blocking(move || thumbnail(&bytes).and_then(|b| library.store(&b)))
            .await?
            .unwrap_or_default()
    } else {
        String::new()
    };
    ensure!(
        !title.is_empty() || !desc.is_empty() || !cover.is_empty(),
        "Пустое превью"
    );
    Ok((title, desc, cover))
}
fn next(lib: &Shared) -> Result<Option<(i64, String)>> {
    let db = lib.conn()?;
    let task: Option<(i64, String)> = db
        .query_row(
            "SELECT id,url FROM items WHERE state='pending' AND trashed=0 ORDER BY id DESC LIMIT 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    if let Some((id, _)) = task.as_ref() {
        db.execute("UPDATE items SET state='fetching' WHERE id=?", [id])?;
    }
    Ok(task)
}
async fn worker(lib: Shared) {
    loop {
        let Some((id, url)) = next(&lib).ok().flatten() else {
            sleep(Duration::from_millis(850)).await;
            continue;
        };
        let result = timeout(Duration::from_secs(20), fetch_meta(&url, lib.clone()))
            .await
            .ok()
            .and_then(Result::ok);
        if let Ok(db) = lib.conn() {
            let state = if result.is_some() { "ready" } else { "missing" };
            let (t, d, c) = result.unwrap_or_default();
            let _=db.execute("UPDATE items SET title=CASE WHEN (manual&1)=0 AND ?1!='' THEN ?1 ELSE title END,
                description=CASE WHEN ?2!='' THEN ?2 ELSE description END,
                cover=CASE WHEN (manual&2)=0 AND ?3!='' THEN ?3 ELSE cover END,state=?4 WHERE id=?5 AND state='fetching' AND url=?6",
                params![t,d,c,state,id,url]);
            lib.changed(&db)
        };
    }
}
pub fn start(lib: Shared) {
    for _ in 0..3 {
        tokio::spawn(worker(lib.clone()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn address_checks() {
        for s in [
            "127.0.0.1",
            "169.254.169.254",
            "10.1.1.1",
            "192.168.10.3",
            "172.16.0.2",
            "::1",
            "fc00::1",
            "::ffff:127.0.0.1",
            "100.65.0.1",
            "0.0.0.0",
            "fe80::2",
        ] {
            assert!(!public_ip(s.parse().unwrap()), "{s}")
        }
        assert!(public_ip("93.184.216.34".parse().unwrap()));
    }
    #[test]
    fn extract() {
        let (t,d,u)=parse("<title>Old</title><meta property='og:title' content='Лес &amp; свет'><meta name='description' content='Туман'><meta property='og:image' content='../a.jpg'>",&Url::parse("https://example.org/doc/").unwrap());
        assert_eq!(t, "Лес & свет");
        assert_eq!(d, "Туман");
        assert_eq!(u.unwrap().as_str(), "https://example.org/a.jpg");
    }
}
