//! Optional previews for links in the editor. They are disposable local data and
//! never become attachments, board references or part of an exported library.
use crate::{
    metadata,
    store::{hash, previews, valid_hash, Shared},
};
use anyhow::{ensure, Context, Result};
use axum::{extract::State, Json};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{codecs::jpeg::JpegEncoder, ImageFormat, ImageReader};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    future::Future,
    io::{Cursor, Read, Write},
    path::Path,
    sync::Mutex,
    time::Duration,
};
use tokio::{sync::Semaphore, task::spawn_blocking, time::timeout};
use url::{Host, Url};

const CACHE: &str = "link-previews";
const CAPACITY: usize = 256;
const MAX_BYTES: usize = 128 * 1024;
const JPEG: &str = "data:image/jpeg;base64,";
static DOWNLOADS: Semaphore = Semaphore::const_new(2);
static WRITER: Mutex<()> = Mutex::new(());

#[derive(Deserialize)]
pub(crate) struct Request {
    url: String,
    #[serde(default)]
    fetch: bool,
}

#[derive(Default, Debug, PartialEq, Deserialize, Serialize)]
pub(crate) struct Preview {
    title: String,
    description: String,
    image: String,
}

// Check each decoded layer, including nested URLs. A public redirector can
// carry an unlisted video ID or an access token in its query string.
pub(crate) fn access_data(text: &str) -> bool {
    let mut value = text.to_owned();
    for _ in 0..=3 {
        let lower = value.to_lowercase().replace('+', " ");
        let mut vimeo = false;
        for (start, _) in lower.match_indices("//") {
            let destination = &lower[start + 2..];
            let host = destination
                .split(['/', '?', '#'])
                .next()
                .unwrap_or_default();
            if host.contains('@') {
                return true;
            }
            let domain = host
                .split(':')
                .next()
                .unwrap_or_default()
                .trim_end_matches('.');
            if domain == "vimeo.com" || domain.ends_with(".vimeo.com") {
                vimeo = true;
                let path = destination[host.len()..]
                    .split(['?', '#'])
                    .next()
                    .unwrap_or_default();
                let mut segments = path
                    .trim_start_matches('/')
                    .trim_start_matches("video/")
                    .split('/');
                if segments.next().is_some_and(|id| id.parse::<u64>().is_ok())
                    && segments.next().is_some_and(|part| !part.is_empty())
                {
                    return true;
                }
            }
        }
        if lower.contains("bearer ")
            || lower.contains("private key")
            || lower
                .split(|c: char| !c.is_ascii_hexdigit())
                .any(|s| s.len() >= 64)
            || lower
                .split(['/', '?', '&', '#', ';', '=', ' ', ':'])
                .any(|s| {
                    s.len() >= 13
                        && ["sk-", "ghp_", "github_pat_", "xoxb-", "xoxp-"]
                            .iter()
                            .any(|prefix| s.starts_with(prefix))
                })
        {
            return true;
        }
        for (i, _) in lower.match_indices(['=', ':']) {
            let field = lower[..i]
                .trim_end()
                .rsplit(['/', '?', '&', '#', ';', '=', ' ', ':'])
                .next()
                .unwrap_or("")
                .replace(['-', '_'], "");
            if matches!(
                field.as_str(),
                "key"
                    | "apikey"
                    | "accesskey"
                    | "clip"
                    | "login"
                    | "username"
                    | "pass"
                    | "password"
                    | "pwd"
                    | "bearer"
                    | "пароль"
                    | "secret"
                    | "clientsecret"
                    | "token"
                    | "accesstoken"
                    | "privatetoken"
                    | "sharetoken"
                    | "refreshtoken"
                    | "idtoken"
                    | "sessiontoken"
                    | "session"
                    | "sessionid"
                    | "auth"
                    | "authorization"
                    | "authkey"
                    | "code"
                    | "sig"
                    | "signature"
                    | "awsaccesskeyid"
                    | "keypairid"
                    | "hdnea"
                    | "hdnts"
                    | "jwt"
                    | "xamzsignature"
                    | "xamzcredential"
                    | "xamzsecuritytoken"
                    | "xgoogsignature"
                    | "xgoogcredential"
                    | "xgoogsecuritytoken"
            ) || (vimeo && field == "h")
            {
                return true;
            }
        }
        if !value.contains('%') {
            return false;
        }
        // Decode one layer as a single form value to preserve URL separators.
        let encoded = format!("v={}", value.replace('&', "%26").replace('+', "%2B"));
        let decoded = url::form_urlencoded::parse(encoded.as_bytes())
            .next()
            .unwrap()
            .1
            .into_owned();
        if value == decoded {
            return false;
        }
        value = decoded;
    }
    true
}

pub(crate) fn allowed(url: &Url) -> bool {
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || url.as_str().len() > 3 * 16384
    {
        return false;
    }
    match url.host() {
        Some(Host::Domain(domain)) => {
            let domain = domain.trim_end_matches('.');
            if !domain.contains('.')
                || domain == "home.arpa"
                || domain.ends_with(".home.arpa")
                || matches!(
                    domain.rsplit('.').next(),
                    Some(
                        "local"
                            | "localhost"
                            | "internal"
                            | "home"
                            | "lan"
                            | "test"
                            | "invalid"
                            | "onion"
                            | "example"
                    )
                )
            {
                return false;
            }
        }
        Some(Host::Ipv4(ip)) if metadata::public_ip(ip.into()) => {}
        Some(Host::Ipv6(ip)) if metadata::public_ip(ip.into()) => {}
        _ => return false,
    }
    !access_data(url.as_str())
}

fn miniature(bytes: &[u8]) -> Result<String> {
    let image = metadata::scaled_image(bytes, 320, 180)?.into_rgb8();
    let mut jpeg = Vec::new();
    JpegEncoder::new_with_quality(&mut jpeg, 80).encode_image(&image)?;
    Ok(format!("{JPEG}{}", STANDARD.encode(jpeg)))
}

fn local_metadata(path: &Path) -> Result<fs::Metadata> {
    let info = path.symlink_metadata()?;
    ensure!(!info.is_symlink());
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // A junction or cloud placeholder does not belong to this local cache.
        ensure!(info.file_attributes() & 0x400 == 0);
    }
    Ok(info)
}

fn read(path: &Path) -> Result<Preview> {
    ensure!(local_metadata(path.parent().unwrap())?.is_dir());
    let info = local_metadata(path)?;
    ensure!(info.is_file() && info.len() <= MAX_BYTES as u64);
    let mut bytes = Vec::new();
    fs::File::open(path)?
        .take(MAX_BYTES as u64 + 1)
        .read_to_end(&mut bytes)?;
    ensure!(bytes.len() <= MAX_BYTES);
    let preview: Preview = serde_json::from_slice(&bytes)?;
    ensure!(preview.title.chars().count() <= 400 && preview.description.chars().count() <= 1200);
    if !preview.image.is_empty() {
        let jpeg = STANDARD.decode(preview.image.strip_prefix(JPEG).context("JPEG")?)?;
        ensure!(jpeg.starts_with(&[0xff, 0xd8]) && jpeg.ends_with(&[0xff, 0xd9]));
        let (w, h) =
            ImageReader::with_format(Cursor::new(jpeg), ImageFormat::Jpeg).into_dimensions()?;
        ensure!((1..=320).contains(&w) && (1..=180).contains(&h));
    }
    Ok(preview)
}

fn write(path: &Path, preview: &Preview) -> Result<()> {
    let bytes = serde_json::to_vec(preview)?;
    ensure!(bytes.len() <= MAX_BYTES);
    let _writer = WRITER.lock().unwrap_or_else(|e| e.into_inner());
    let dir = path.parent().unwrap();
    fs::create_dir_all(dir)?;
    ensure!(local_metadata(dir)?.is_dir());
    let mut entries = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let p = entry.path();
        if p == path
            || !p
                .file_name()
                .and_then(|n| n.to_str())
                .and_then(|s| s.strip_suffix(".json"))
                .is_some_and(valid_hash)
        {
            continue;
        }
        let info = entry.metadata()?;
        if info.is_file() {
            entries.push((info.modified()?, p));
        }
    }
    let mut file = tempfile::NamedTempFile::new_in(dir)?;
    file.write_all(&bytes)?;
    file.flush()?;
    entries.sort_unstable();
    for (_, old) in entries.iter().rev().skip(CAPACITY - 1) {
        fs::remove_file(old)?;
    }
    file.persist(path)?;
    Ok(())
}

async fn enabled(lib: &Shared, instance: &str) -> bool {
    let lib = lib.clone();
    let instance = instance.to_owned();
    spawn_blocking(move || {
        lib.conn()
            .is_ok_and(|db| lib.sync_token().0 == instance && previews(&db).unwrap_or_default())
    })
    .await
    .unwrap_or_default()
}

// A settings change, restore or edit advances the revision. Recheck consent
// before any further DNS lookup or download, without waiting on a busy writer.
fn permitted(lib: &Shared, initial: &(String, u64), url: &Url) -> bool {
    let current = lib.sync_token();
    allowed(url)
        && (current == *initial
            || (current.0 == initial.0
                && lib
                    .db
                    .try_lock()
                    .is_ok_and(|db| previews(&db).unwrap_or_default())))
}

async fn resolve<F: Future<Output = Result<Preview>>>(
    lib: Shared,
    request: Request,
    fetch: impl FnOnce(Url) -> F,
) -> Preview {
    if request.url.len() >= 16384
        || request
            .url
            .chars()
            .any(|c| c.is_whitespace() || c.is_control())
    {
        return Preview::default();
    }
    let Ok(url) = Url::parse(&request.url) else {
        return Preview::default();
    };
    if !allowed(&url) {
        return Preview::default();
    }
    let key = hash(url.as_str().as_bytes());
    let path = lib.root.join(CACHE).join(format!("{key}.json"));
    if request.fetch {
        let instance = lib.sync_token().0;
        let update = async {
            let _slot = DOWNLOADS.acquire().await.ok()?;
            if !enabled(&lib, &instance).await {
                return None;
            }
            let preview = fetch(url).await.ok()?;
            enabled(&lib, &instance).await.then_some(preview)
        };
        if let Ok(Some(preview)) = timeout(Duration::from_secs(20), update).await {
            return spawn_blocking(move || {
                let _ = write(&path, &preview);
                preview
            })
            .await
            .unwrap_or_default();
        }
    }
    spawn_blocking(move || read(&path).unwrap_or_default())
        .await
        .unwrap_or_default()
}

pub(crate) async fn preview(State(lib): State<Shared>, Json(data): Json<Request>) -> Json<Preview> {
    let initial = lib.sync_token();
    Json(
        resolve(lib.clone(), data, |url| async move {
            let (title, description, image) =
                metadata::fetch_preview(url, |u| permitted(&lib, &initial, u), miniature).await?;
            Ok(Preview {
                title,
                description,
                image,
            })
        })
        .await,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::Library;
    use serde_json::json;

    const URL: &str = "https://example.org/study?lesson=summer";

    fn request(fetch: bool) -> Request {
        Request {
            url: URL.into(),
            fetch,
        }
    }

    async fn offline(_: Url) -> Result<Preview> {
        panic!("this request must not reach the network")
    }

    fn set_previews(lib: &Shared, done: bool) -> Result<()> {
        lib.execute(serde_json::from_value(
            json!({"op":"previews","done":done}),
        )?)?;
        Ok(())
    }

    #[tokio::test]
    async fn blocks_private_addresses_and_credentials_before_download() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let lib = Library::open(temp.path().to_owned())?;
        for url in [
            "file:///test",
            "http://localhost",
            "http://test.localhost.",
            "http://printer.local/",
            "https://local.home.arpa/",
            "https://home.arpa/",
            "http://127.1",
            "http://10.0.0.1",
            "http://[::1]",
            "https://example.org:8443",
            "https://user:pass@example.org",
            "https://example.org/?%2574oken=demo",
            "https://example.org/?private_token=demo",
            "https://example.org/?accessKey=demo",
            "https://example.org/?shareToken=demo",
            "https://example.org/?next=%253Fprivate%255Ftoken%253Ddemo",
            "https://example.org/?url=https%3A%2F%2Fvimeo.com%2F123456%2Fprivate",
            "https://example.org/?next=https%3A%2F%2Fplayer.vimeo.com%2Fvideo%2F123456%3Fh%3Dprivate",
            "https://example.org/?X-Amz-Signature=demo",
            "https://example.org/?next=https%3A%2F%2Fserver.example.org%2F%3Fapi_key%3Ddemo",
            "https://example.org/#clip=demo",
            "https://example.org/?secret=demo",
            "https://example.org/?login=demo",
            "https://example.org/?bearer=demo",
            "https://vimeo.com/123456/private",
            "https://player.vimeo.com/video/123456?h=private",
            "https://youtu.be/0123456789A?code=demo",
        ] {
            let input = Request {
                url: url.into(),
                fetch: true,
            };
            assert_eq!(
                resolve(lib.clone(), input, offline).await,
                Preview::default()
            );
        }
        for url in [URL, "https://example.org/урок#глава", "https://youtu.be/0123456789A#t=23s",
            "https://example.org/?next=https%3A%2F%2Fvimeo.com%2F123456%23t%3D12s",
            "https://example.org/private_token?title=shareToken&h=320",
            "https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D0123456789A&format=json",
            "https://vimeo.com/123456#t=12s"] {
            assert!(allowed(&Url::parse(url)?));
        }
        assert!(!temp.path().join(CACHE).exists());
        Ok(())
    }

    #[tokio::test]
    async fn cache_is_local_and_refresh_requires_consent() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let lib = Library::open(temp.path().to_owned())?;
        let initial: Request = serde_json::from_value(json!({"url": URL}))?;
        assert_eq!(
            resolve(lib.clone(), initial, offline).await,
            Preview::default()
        );
        set_previews(&lib, false)?;
        assert_eq!(
            resolve(lib.clone(), request(true), offline).await,
            Preview::default()
        );
        assert!(!temp.path().join(CACHE).exists());

        set_previews(&lib, true)?;
        let before = lib.sync_token();
        let check = lib.clone();
        let data = resolve(lib.clone(), request(true), |url| async move {
            assert_eq!(url.as_str(), URL);
            assert!(check.db.try_lock().is_ok());
            let mut png = Cursor::new(Vec::new());
            image::DynamicImage::new_rgba8(640, 360).write_to(&mut png, ImageFormat::Png)?;
            Ok(Preview {
                title: "Урок света".into(),
                description: "Черновик".into(),
                image: miniature(png.get_ref())?,
            })
        })
        .await;
        assert_eq!(before, lib.sync_token());
        let image = STANDARD.decode(data.image.strip_prefix(JPEG).unwrap())?;
        let decoded = image::load_from_memory_with_format(&image, ImageFormat::Jpeg)?;
        assert_eq!((decoded.width(), decoded.height()), (320, 180));
        assert_eq!(
            read(
                &temp
                    .path()
                    .join(CACHE)
                    .join(format!("{}.json", hash(URL.as_bytes())))
            )?,
            data
        );
        assert!(fs::read_dir(temp.path().join("files"))?.next().is_none());
        let backup = crate::backup::backup(lib.clone())?;
        let mut zip = zip::ZipArchive::new(backup.as_file())?;
        assert_eq!(zip.len(), 1);
        zip.by_name("library.json")?;
        assert_eq!(resolve(lib.clone(), request(false), offline).await, data);
        let failed = resolve(lib.clone(), request(true), |_| async {
            anyhow::bail!("offline")
        })
        .await;
        assert_eq!(failed, data);
        let canceled = resolve(lib.clone(), request(true), |_| async {
            set_previews(&lib, false)?;
            Ok(Preview {
                title: "Rejected update".into(),
                ..Default::default()
            })
        })
        .await;
        assert_eq!(canceled, data);
        assert_eq!(resolve(lib, request(true), offline).await, data);
        Ok(())
    }

    #[test]
    fn stops_at_the_next_hop_when_consent_or_library_changes() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let lib = Library::open(temp.path().to_owned())?;
        let initial = lib.sync_token();
        let next = Url::parse("https://images.example.org/cover.jpg")?;
        assert!(permitted(&lib, &initial, &next));
        assert!(!permitted(&lib, &initial, &next.join("?sig=demo")?));
        set_previews(&lib, false)?;
        assert!(!permitted(&lib, &initial, &next));
        set_previews(&lib, true)?;
        assert!(permitted(&lib, &initial, &next));
        {
            let db = lib.conn()?;
            lib.replaced(&db);
        }
        assert!(!permitted(&lib, &initial, &next));
        Ok(())
    }

    #[tokio::test]
    async fn concurrent_refreshes_share_two_download_slots() -> Result<()> {
        use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
        let temp = tempfile::tempdir()?;
        let lib = Library::open(temp.path().to_owned())?;
        let active = AtomicUsize::new(0);
        let peak = AtomicUsize::new(0);
        let jobs = (0..6).map(|_| {
            resolve(lib.clone(), request(true), |_| async {
                peak.fetch_max(active.fetch_add(1, SeqCst) + 1, SeqCst);
                tokio::time::sleep(Duration::from_millis(10)).await;
                active.fetch_sub(1, SeqCst);
                Ok(Preview {
                    title: "Updated".into(),
                    ..Default::default()
                })
            })
        });
        for result in futures_util::future::join_all(jobs).await {
            assert_eq!(result.title, "Updated");
        }
        assert!(peak.load(SeqCst) <= 2);
        assert_eq!(resolve(lib, request(false), offline).await.title, "Updated");
        assert_eq!(fs::read_dir(temp.path().join(CACHE))?.count(), 1);
        Ok(())
    }

    #[test]
    fn bounded_cache_preserves_other_files_and_rejects_malformed_entries() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let path = temp.path().join(format!("{}.json", hash(URL.as_bytes())));
        let unrelated = temp.path().join("notes.json");
        fs::write(&unrelated, b"local")?;
        for index in 0..CAPACITY {
            fs::write(temp.path().join(format!("{index:064x}.json")), b"{}")?;
        }
        let mut data = Preview {
            title: "First".into(),
            ..Default::default()
        };
        write(&path, &data)?;
        data.title = "Updated".into();
        write(&path, &data)?;
        assert_eq!(fs::read_dir(temp.path())?.count(), CAPACITY + 1);
        assert_eq!(fs::read(unrelated)?, b"local");
        assert!(write(
            &path,
            &Preview {
                title: "x".repeat(MAX_BYTES + 1),
                ..Default::default()
            }
        )
        .is_err());
        assert_eq!(read(&path)?, data);
        for image in [
            "https://example.org/img",
            "data:image/svg+xml,<svg/>",
            "data:image/jpeg;base64,AAAA",
        ] {
            data.image = image.into();
            fs::write(&path, serde_json::to_vec(&data)?)?;
            assert!(read(&path).is_err());
        }
        fs::write(&path, vec![0; MAX_BYTES + 1])?;
        assert!(read(&path).is_err());
        Ok(())
    }

    #[tokio::test]
    async fn only_full_key_can_read_link_previews() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let lib = Library::open(temp.path().to_owned())?;
        set_previews(&lib, false)?;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let endpoint = format!("http://{}/api/link-preview", listener.local_addr()?);
        let app = crate::router(lib.clone());
        let task = tokio::spawn(async move { axum::serve(listener, app).await });
        let client = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(5))
            .build()?;
        let send = |key: &str, content: String| {
            client
                .post(&endpoint)
                .bearer_auth(key)
                .header("Content-Type", "application/json")
                .body(content)
                .send()
        };
        let body = json!({"url":URL}).to_string();
        for key in ["", &lib.clip, &lib.agent_key] {
            assert_eq!(send(key, body.clone()).await?.status(), 401);
        }
        let response = send(&lib.key, body).await?;
        assert_eq!(response.status(), 200);
        assert_eq!(response.headers()["cache-control"], "no-store");
        let preview: serde_json::Value = serde_json::from_slice(&response.bytes().await?)?;
        assert_eq!(preview, json!({"title":"","description":"","image":""}));
        assert_eq!(send(&lib.key, "x".repeat(65537)).await?.status(), 413);
        task.abort();
        Ok(())
    }
}
