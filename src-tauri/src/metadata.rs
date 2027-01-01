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

pub(crate) fn scaled_image(bytes: &[u8], width: u32, height: u32) -> Result<image::DynamicImage> {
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
    if image.width() > width || image.height() > height {
        image = image.thumbnail(width, height)
    }
    Ok(image)
}
pub fn thumbnail(bytes: &[u8]) -> Result<Vec<u8>> {
    encode_thumbnail(bytes, 780, 620)
}
pub(crate) fn encode_thumbnail(bytes: &[u8], width: u32, height: u32) -> Result<Vec<u8>> {
    let image = scaled_image(bytes, width, height)?;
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
async fn load(
    mut url: Url,
    cap: usize,
    allow: impl Fn(&Url) -> bool,
) -> Result<(Url, Vec<u8>, String)> {
    for _ in 0..5 {
        ensure!(
            allow(&url)
                && matches!(url.scheme(), "http" | "https")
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
        // Settings can change while the resolver is waiting for DNS.
        ensure!(allow(&url), "Запрос отменён");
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
fn parse(doc: &str, base: &Url) -> (String, String, Vec<Url>) {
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
    let mut images = Vec::new();
    let mut add = |value: &str| {
        let value = value.trim();
        if value.is_empty() || value.len() > 4096 || images.len() >= 3 {
            return;
        }
        if let Ok(mut url) = base.join(value) {
            url.set_fragment(None);
            let name = url
                .path()
                .rsplit('/')
                .next()
                .unwrap_or("")
                .to_ascii_lowercase();
            if (url.scheme() == "https" || (url.scheme() == "http" && base.scheme() == "http"))
                && !name.ends_with(".svg")
                && !["favicon", "logo.", "avatar.", "spacer.", "pixel."]
                    .iter()
                    .any(|s| name.contains(s))
                && !images.contains(&url)
            {
                images.push(url);
            }
        }
    };
    let metas = [
        "meta[property='og:image:secure_url']",
        "meta[property='og:image']",
        "meta[property='og:image:url']",
        "meta[name='twitter:image']",
        "meta[property='twitter:image']",
        "meta[name='twitter:image:src']",
        "link[rel='image_src']",
        "meta[itemprop='image']",
    ];
    // Epic's documentation often shares one generic banner across many
    // articles. An illustration from the actual lesson is more informative.
    let docs =
        base.host_str() == Some("dev.epicgames.com") && base.path().contains("/documentation/");
    if !docs {
        for sel in metas {
            add(&find(&[sel]));
        }
    }
    for selector in [
        "article figure img, main figure img, img[itemprop='image']",
        "figure img, article img, main img",
    ] {
        let Ok(sel) = Selector::parse(selector) else {
            continue;
        };
        for el in h.select(&sel).take(16) {
            let attr = |name| el.value().attr(name);
            let size = |name| attr(name).and_then(|s| s.parse::<u32>().ok());
            if size("width").is_some_and(|w| w < 180) || size("height").is_some_and(|h| h < 96) {
                continue;
            }
            if let Some(src) = attr("data-src")
                .or_else(|| attr("data-lazy-src"))
                .or_else(|| attr("src"))
            {
                add(src);
            }
        }
    }
    if docs {
        add(&find(&metas));
    }
    (tidy(&title, 400), tidy(&desc, 1200), images)
}

// Tiny icons and ad strips make poor automatic previews. Explicit uploads
// and direct image links are intentionally left alone.
fn useful_photo(data: &[u8]) -> bool {
    ImageReader::new(Cursor::new(data))
        .with_guessed_format()
        .ok()
        .and_then(|reader| reader.into_dimensions().ok())
        .is_some_and(|(w, h)| {
            w >= 180 && h >= 96 && w <= h.saturating_mul(4) && h <= w.saturating_mul(3)
        })
}
async fn fetch_meta(u: &str, library: Shared) -> Result<(String, String, String)> {
    fetch_preview(
        Url::parse(u)?,
        |_| true,
        move |bytes| library.store(&thumbnail(bytes)?),
    )
    .await
}

// Each destination decides how to store a decoded image. Apply its extra URL
// checks before rewriting a YouTube link and at every hop of every download.
pub(crate) async fn fetch_preview(
    url: Url,
    allow: impl Fn(&Url) -> bool + Copy,
    render: impl Fn(&[u8]) -> Result<String> + Clone + Send + 'static,
) -> Result<(String, String, String)> {
    ensure!(allow(&url), "Нестандартный адрес");
    let (title, desc, preview, body) = if let Some(id) = youtube_id(&url) {
        let t=Url::parse(&format!("https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D{}&format=json",id))?;
        let json = match load(t, 100_000, allow).await {
            Ok((_, b, _)) => serde_json::from_slice::<serde_json::Value>(&b).unwrap_or_default(),
            _ => serde_json::Value::Null,
        };
        (
            tidy(json["title"].as_str().unwrap_or(""), 400),
            tidy(json["author_name"].as_str().unwrap_or(""), 200),
            vec![
                Url::parse(&format!("https://i.ytimg.com/vi/{id}/maxresdefault.jpg"))?,
                Url::parse(&format!("https://i.ytimg.com/vi/{id}/hqdefault.jpg"))?,
            ],
            None,
        )
    } else {
        let (base, bytes, ct) = load(url, 8 * MB, allow).await?;
        if ct.starts_with("image/") {
            (String::new(), String::new(), Vec::new(), Some(bytes))
        } else {
            ensure!(
                ct.is_empty() || ct.contains("html") || ct.contains("xml"),
                "Нет метаданных"
            );
            let (t, d, p) = parse(&String::from_utf8_lossy(&bytes), &base);
            (t, d, p, None)
        }
    };
    let cover = timeout(Duration::from_secs(10), async {
        let mut sources = preview.into_iter();
        let mut direct = body;
        loop {
            let bytes = if let Some(data) = direct.take() {
                data
            } else if let Some(src) = sources.next() {
                let Ok((_, bytes, _)) = load(src, 8 * MB, allow).await else {
                    continue;
                };
                if !useful_photo(&bytes) {
                    continue;
                }
                bytes
            } else {
                break String::new();
            };
            let render = render.clone();
            if let Ok(Ok(key)) = tokio::task::spawn_blocking(move || render(&bytes)).await {
                break key;
            }
        }
    })
    .await
    .unwrap_or_default();
    ensure!(
        !title.is_empty() || !desc.is_empty() || !cover.is_empty(),
        "Пустое превью"
    );
    Ok((title, desc, cover))
}
struct PreviewTask {
    id: i64,
    url: String,
    cover_only: bool,
    instance: String,
}
fn next(lib: &Shared) -> Result<Option<PreviewTask>> {
    let db = lib.conn()?;
    let task: Option<PreviewTask> = db
        .query_row(
            "SELECT id,url,state='cover_pending' FROM items
            WHERE state IN ('pending','cover_pending') AND trashed=0 ORDER BY id DESC LIMIT 1",
            [],
            |row| {
                Ok(PreviewTask {
                    id: row.get(0)?,
                    url: row.get(1)?,
                    cover_only: row.get(2)?,
                    instance: lib.sync_token().0,
                })
            },
        )
        .optional()?;
    if let Some(task) = task.as_ref() {
        let state = if task.cover_only {
            "cover_fetching"
        } else {
            "fetching"
        };
        db.execute(
            "UPDATE items SET state=? WHERE id=?",
            params![state, task.id],
        )?;
    }
    Ok(task)
}
fn finish(lib: &Shared, task: PreviewTask, result: Option<(String, String, String)>) -> Result<()> {
    let db = lib.conn()?;
    if task.instance != lib.sync_token().0 {
        return Ok(());
    }
    let state = if result.is_some() { "ready" } else { "missing" };
    let (t, d, c) = result.unwrap_or_default();
    let count = if task.cover_only {
        db.execute(
            "UPDATE items SET cover=CASE WHEN (manual&2)=0 AND cover='' THEN ?1 ELSE cover END,
            state=CASE WHEN ?1='' AND cover='' THEN 'missing' ELSE 'ready' END
            WHERE id=?2 AND state='cover_fetching' AND url=?3",
            params![c, task.id, task.url],
        )?
    } else {
        db.execute("UPDATE items SET title=CASE WHEN (manual&1)=0 AND ?1!='' THEN ?1 ELSE title END,
            description=CASE WHEN ?2!='' THEN ?2 ELSE description END,
            cover=CASE WHEN (manual&2)=0 AND ?3!='' THEN ?3 ELSE cover END,state=?4 WHERE id=?5 AND state='fetching' AND url=?6",
            params![t,d,c,state,task.id,task.url])?
    };
    if count > 0 {
        lib.changed(&db);
    }
    Ok(())
}
async fn worker(lib: Shared) {
    loop {
        let Some(task) = next(&lib).ok().flatten() else {
            sleep(Duration::from_millis(850)).await;
            continue;
        };
        let result = timeout(Duration::from_secs(20), fetch_meta(&task.url, lib.clone()))
            .await
            .ok()
            .and_then(Result::ok);
        let _ = finish(&lib, task, result);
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
    fn article_cover_candidates_are_relevant_bounded_and_relative() -> Result<()> {
        let doc = r#"<meta name="twitter:image" content="/shared.png">
            <main><img src="/logo.png"><img src="/ad.png" height="30">
            <figure><img data-src="../lesson.webp" src="/pixel.gif"></figure>
            <img src="../lesson.webp#fragment"><img src="/diagram.jpg">
            <img src="http://example.org/downgrade.png"><img src="data:image/png;base64,abc"></main>"#;
        let (_, _, normal) = parse(doc, &Url::parse("https://example.com/doc/")?);
        assert_eq!(
            normal.iter().map(Url::path).collect::<Vec<_>>(),
            ["/shared.png", "/lesson.webp", "/diagram.jpg"]
        );
        let (_, _, specific) = parse(
            doc,
            &Url::parse("https://dev.epicgames.com/documentation/lesson/")?,
        );
        assert_eq!(specific[0].path(), "/documentation/lesson.webp");
        assert_eq!(specific.len(), 3);
        for (w, h, ok) in [
            (88, 31, false),
            (770, 120, false),
            (100, 800, false),
            (640, 360, true),
            (800, 820, true),
        ] {
            let mut raw = Cursor::new(Vec::new());
            image::DynamicImage::new_rgb8(w, h).write_to(&mut raw, ImageFormat::Png)?;
            assert_eq!(useful_photo(raw.get_ref()), ok);
        }
        Ok(())
    }
    #[test]
    fn cover_recovery_only_uses_requested_missing_links_and_preserves_text() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let lib = crate::store::Library::open(temp.path().to_path_buf())?;
        let rpc = |value| lib.execute(serde_json::from_value(value)?);
        use serde_json::json;
        rpc(json!({"op":"previews","done":false}))?;
        rpc(json!({"op":"add","items":[
            {"url":"https://example.org/a","title":"A","body":"my note"},
            {"url":"https://example.org/b"},{"url":"https://example.org/c"},
            {"url":"https://example.org/d"},{"body":"unused"},{"url":"https://example.org/private"}
        ]}))?;
        rpc(json!({"op":"trash","ids":[3],"trashed":true}))?;
        lib.conn()?
            .execute("UPDATE items SET manual=manual|2 WHERE id=2", [])?;
        lib.conn()?
            .execute("UPDATE items SET cover='mine' WHERE id=4", [])?;
        let queue = || rpc(json!({"op":"missingCovers","ids":[1,2,3,4,5]}));
        assert_eq!(queue()?["count"], 0);
        rpc(json!({"op":"previews","done":true}))?;
        let original = rpc(json!({"op":"state"}))?["items"][5].clone();
        assert_eq!(queue()?["count"], 1);
        assert_eq!(queue()?["count"], 0);
        let task = next(&lib)?.unwrap();
        assert_eq!(task.id, 1);
        assert!(task.cover_only && next(&lib)?.is_none());
        rpc(json!({"op":"previews","done":false}))?;
        finish(
            &lib,
            task,
            Some(("New".into(), "Caption".into(), "cancelled".into())),
        )?;
        assert_eq!(rpc(json!({"op":"state"}))?["items"][5], original);
        rpc(json!({"op":"previews","done":true}))?;
        assert_eq!(queue()?["count"], 1);
        let task = next(&lib)?.unwrap();
        finish(
            &lib,
            task,
            Some(("New".into(), "Caption".into(), "photo".into())),
        )?;
        let mut expected = original;
        expected["cover"] = json!("photo");
        assert_eq!(rpc(json!({"op":"state"}))?["items"][5], expected);
        assert_eq!(queue()?["count"], 0);
        Ok(())
    }
    #[test]
    fn extract() {
        let (t,d,u)=parse("<title>Old</title><meta property='og:title' content='Лес &amp; свет'><meta name='description' content='Туман'><meta property='og:image' content='../a.jpg'>",&Url::parse("https://example.org/doc/").unwrap());
        assert_eq!(t, "Лес & свет");
        assert_eq!(d, "Туман");
        assert_eq!(u[0].as_str(), "https://example.org/a.jpg");
    }
}
