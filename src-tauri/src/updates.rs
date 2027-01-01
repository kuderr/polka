//! Native update checks are opt-in. The renderer never supplies a URL or a
//! destination. A checksum verifies the bytes, not the identity of the publisher:
//! leave installation to the user and the operating system.
use anyhow::{anyhow, ensure, Context, Result};
use reqwest::{redirect, Client, Url};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
#[cfg(windows)]
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tokio::io::{AsyncWrite, AsyncWriteExt};

#[cfg(any(windows, test))]
mod install;
#[cfg(windows)]
pub mod windows;

const LATEST: &str = "https://api.github.com/repos/kuderr/polka/releases/latest";
const DOWNLOADS: &str = "https://github.com/kuderr/polka/releases/download";
const SUMS: &str = "SHA256SUMS.txt";
const MAX_PACKAGE: u64 = 200 * 1024 * 1024;
const MAX_MANIFEST: u64 = 64 * 1024;
const MAX_METADATA: u64 = 1024 * 1024;

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    assets: Vec<Asset>,
}

#[derive(Clone, Deserialize)]
struct Asset {
    name: String,
    state: String,
    size: u64,
    browser_download_url: String,
    digest: Option<String>,
}

fn package() -> Result<&'static str> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("windows", "x86_64") => Ok("Polka-Setup.exe"),
        ("macos", "x86_64" | "aarch64") => Ok("Polka-macOS-universal.dmg"),
        ("linux", "x86_64") => Ok("Polka-linux-amd64.deb"),
        _ => Err(anyhow!("unsupported platform")),
    }
}

fn version_numbers(label: &str) -> Result<[u32; 3]> {
    let mut parts = label.split('.');
    let mut numbers = [0; 3];
    for number in &mut numbers {
        let field = parts.next().context("missing component")?;
        *number = field.parse()?;
        ensure!(field == number.to_string(), "invalid component");
    }
    ensure!(parts.next().is_none(), "invalid version");
    Ok(numbers)
}

impl Release {
    fn newer_than(&self, current: &str) -> Result<Option<&str>> {
        ensure!(!self.draft && !self.prerelease, "not a stable release");
        let version = self.tag_name.strip_prefix('v').context("invalid tag")?;
        Ok((version_numbers(version)? > version_numbers(current)?).then_some(version))
    }

    fn asset(&self, name: &str, limit: u64) -> Result<&Asset> {
        let mut matches = self.assets.iter().filter(|a| a.name == name);
        let asset = matches.next().context("missing asset")?;
        ensure!(matches.next().is_none(), "ambiguous asset");
        ensure!(
            asset.browser_download_url == format!("{DOWNLOADS}/{}/{name}", self.tag_name)
                && asset.state == "uploaded"
                && (1..=limit).contains(&asset.size),
            "invalid asset"
        );
        asset.sha256()?;
        Ok(asset)
    }

    /// Check again at download time: a release may have changed since the user
    /// last checked. Never silently substitute a different version.
    fn selection(&self, current: &str, requested: &str) -> Result<(&Asset, &Asset)> {
        ensure!(
            self.newer_than(current)? == Some(requested),
            "version changed"
        );
        Ok((
            self.asset(package()?, MAX_PACKAGE)?,
            self.asset(SUMS, MAX_MANIFEST)?,
        ))
    }
}

impl Asset {
    fn sha256(&self) -> Result<&str> {
        let hex = self
            .digest
            .as_deref()
            .and_then(|d| d.strip_prefix("sha256:"))
            .context("missing digest")?;
        ensure!(
            hex.len() == 64 && hex.bytes().all(|c| c.is_ascii_hexdigit()),
            "invalid digest"
        );
        Ok(hex)
    }

    fn verify_manifest(&self, data: &[u8]) -> Result<()> {
        let mut hashes = std::str::from_utf8(data)?
            .lines()
            .filter_map(|line| line.split_once("  "))
            .filter_map(|(hash, name)| (name == self.name).then_some(hash));
        let hash = hashes.next().context("missing checksum")?;
        ensure!(
            hashes.next().is_none() && hash.eq_ignore_ascii_case(self.sha256()?),
            "checksum mismatch"
        );
        Ok(())
    }

    fn verify(&self, size: u64, hash: Sha256) -> Result<()> {
        ensure!(
            size == self.size
                && self
                    .sha256()?
                    .eq_ignore_ascii_case(&format!("{:x}", hash.finalize())),
            "invalid download"
        );
        Ok(())
    }

    async fn fetch(&self, client: &Client, mut destination: impl AsyncWrite + Unpin) -> Result<()> {
        let mut response = client
            .get(&self.browser_download_url)
            .timeout(Duration::from_secs(if self.name == SUMS {
                25
            } else {
                300
            }))
            .send()
            .await?;
        ensure!(response.status() == 200, "asset unavailable");
        if let Some(len) = response.content_length() {
            ensure!(len == self.size, "unexpected size");
        }
        let mut total = 0u64;
        let mut hash = Sha256::new();
        while let Some(chunk) = response.chunk().await? {
            total += chunk.len() as u64;
            ensure!(total <= self.size, "oversized download");
            hash.update(&chunk);
            destination.write_all(&chunk).await?;
        }
        destination.flush().await?;
        self.verify(total, hash)
    }
}

fn github(url: &Url) -> bool {
    url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
        && matches!(
            url.host_str(),
            Some(
                "github.com"
                    | "api.github.com"
                    | "release-assets.githubusercontent.com"
                    | "objects.githubusercontent.com"
            )
        )
}

fn client() -> Result<Client> {
    Ok(Client::builder()
        .user_agent("Polka-desktop")
        .https_only(true)
        .redirect(redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 5 && github(attempt.url()) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .referer(false)
        .connect_timeout(Duration::from_secs(10))
        .build()?)
}

async fn latest(client: &Client) -> Result<Release> {
    let mut response = client
        .get(LATEST)
        .timeout(Duration::from_secs(20))
        .send()
        .await?;
    ensure!(response.status() == 200, "release unavailable");
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        ensure!(
            (data.len() + chunk.len()) as u64 <= MAX_METADATA,
            "invalid response"
        );
        data.extend_from_slice(&chunk);
    }
    Ok(serde_json::from_slice(&data)?)
}

// Retain the operating system's protections for packages downloaded from the web.
#[cfg(windows)]
fn mark_download(path: &Path) -> Result<()> {
    let mut stream = path.as_os_str().to_owned();
    stream.push(":Zone.Identifier");
    std::fs::write(stream, b"[ZoneTransfer]\r\nZoneId=3\r\n")?;
    Ok(())
}

#[cfg(target_os = "macos")]
fn mark_download(path: &Path) -> Result<()> {
    use std::time::{SystemTime, UNIX_EPOCH};
    let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs();
    let status = std::process::Command::new("/usr/bin/xattr")
        .args([
            "-w",
            "com.apple.quarantine",
            &format!("0081;{now:x};Polka;"),
        ])
        .arg(path)
        .status()?;
    ensure!(status.success(), "cannot mark download");
    Ok(())
}

#[derive(Debug)]
enum DestinationError {
    Library,
    Exists,
}
impl std::fmt::Display for DestinationError {
    fn fmt(&self, out: &mut std::fmt::Formatter) -> std::fmt::Result {
        out.write_str(match self {
            Self::Library => "library_folder",
            Self::Exists => "file_exists",
        })
    }
}
impl std::error::Error for DestinationError {}

fn destination(folder: &Path, root: &Path, name: &str, version: &str) -> Result<PathBuf> {
    let folder = folder.canonicalize()?;
    ensure!(
        folder.is_dir() && !folder.starts_with(root.canonicalize()?),
        DestinationError::Library
    );
    let (base, ext) = name.rsplit_once('.').context("invalid package")?;
    let path = folder.join(format!("{base}-{version}.{ext}"));
    ensure!(!path.try_exists()?, DestinationError::Exists);
    Ok(path)
}

async fn save(
    client: &Client,
    release: &Release,
    current: &str,
    version: &str,
    folder: &Path,
    root: &Path,
) -> Result<PathBuf> {
    let (package, sums) = release.selection(current, version)?;
    let path = destination(folder, root, &package.name, version)?;
    let mut manifest = Vec::new();
    sums.fetch(client, &mut manifest).await?;
    package.verify_manifest(&manifest)?;
    let tmp = tempfile::NamedTempFile::new_in(path.parent().context("invalid destination")?)?;
    let mut file = tokio::fs::File::from_std(tmp.reopen()?);
    package.fetch(client, &mut file).await?;
    file.sync_all().await?;
    drop(file);
    #[cfg(any(windows, target_os = "macos"))]
    mark_download(tmp.path())?;
    tmp.persist_noclobber(&path)?;
    Ok(path)
}

#[tauri::command]
pub async fn check_update(window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    if window.label() != "main" {
        return Err("unavailable".into());
    }
    #[cfg(windows)]
    let session = window.state::<windows::Session>();
    #[cfg(windows)]
    let _ready = session.begin_update()?;
    let check = async {
        let release = latest(&client()?).await?;
        let current = env!("CARGO_PKG_VERSION");
        let Some(version) = release.newer_than(current)? else {
            return Ok::<_, anyhow::Error>(None);
        };
        release.selection(current, version)?;
        Ok(Some(version.to_owned()))
    };
    check.await.map_err(|_| "check_failed".into())
}

#[tauri::command]
pub async fn download_update(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    library: tauri::State<'_, polka_core::store::Shared>,
    version: String,
) -> Result<bool, String> {
    if window.label() != "main" || version_numbers(&version).is_err() {
        return Err("unavailable".into());
    }
    #[cfg(windows)]
    let session = window.state::<windows::Session>();
    #[cfg(windows)]
    let mut ready = session.begin_update()?;
    let handle = app.clone();
    let Some(folder) =
        tauri::async_runtime::spawn_blocking(move || handle.dialog().file().blocking_pick_folder())
            .await
            .map_err(|_| "picker_failed")?
    else {
        return Ok(false);
    };
    let folder = folder.into_path().map_err(|_| "invalid_folder")?;
    let download = async {
        let client = client()?;
        let release = latest(&client).await?;
        let path = save(
            &client,
            &release,
            env!("CARGO_PKG_VERSION"),
            &version,
            &folder,
            &library.root,
        )
        .await?;
        #[cfg(windows)]
        {
            let (asset, _) = release.selection(env!("CARGO_PKG_VERSION"), &version)?;
            *ready = Some(windows::Download {
                path: path.clone(),
                version,
                asset: asset.clone(),
            });
        }
        Ok::<_, anyhow::Error>(path)
    };
    // Never return signed redirect URLs, local paths or server response text to the renderer.
    let path = download.await.map_err(|e| {
        e.downcast_ref::<DestinationError>()
            .map(ToString::to_string)
            .unwrap_or_else(|| "download_failed".to_owned())
    })?;
    let _ = app.opener().reveal_item_in_dir(path);
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    const VERSION: &str = "1.10.0";
    const OLD: &str = "1.9.9";

    pub(super) fn example(name: &str) -> Asset {
        Asset {
            name: name.into(),
            state: "uploaded".into(),
            size: 3,
            browser_download_url: format!("{DOWNLOADS}/v{VERSION}/{name}"),
            digest: Some(format!("sha256:{:x}", Sha256::digest(b"abc"))),
        }
    }

    fn release() -> Release {
        Release {
            tag_name: format!("v{VERSION}"),
            draft: false,
            prerelease: false,
            assets: vec![example(package().unwrap()), example(SUMS)],
        }
    }

    #[test]
    fn stable_numeric_versions_only() {
        let mut r = release();
        assert_eq!(r.newer_than(OLD).unwrap(), Some(VERSION));
        assert_eq!(r.newer_than(VERSION).unwrap(), None);
        assert_eq!(r.newer_than("2.0.0").unwrap(), None);
        assert!(r.selection(OLD, "1.9.10").is_err());
        assert!(r.selection(VERSION, VERSION).is_err());
        for tag in [
            "v2.00.0",
            "v2.0.0-beta",
            "2.0.1",
            "v1.5",
            "v+1.6.1",
            "v3.0.0/..",
            "v3.2.1.0",
            "v99999999999.0.1",
        ] {
            r.tag_name = tag.into();
            assert!(r.newer_than(OLD).is_err());
        }
        let mut r = release();
        r.prerelease = true;
        assert!(r.newer_than(OLD).is_err());
        r.prerelease = false;
        r.draft = true;
        assert!(r.newer_than(OLD).is_err());
    }

    #[test]
    fn only_known_https_origins_and_unique_uploaded_assets() {
        for url in [
            "http://github.com/download",
            "https://github.com.example.com",
            "https://github.com@other.example",
            "https://user@github.com",
            "https://github.com:8080",
            "https://127.0.0.1",
            "file:///test",
        ] {
            assert!(!github(&Url::parse(url).unwrap()));
        }
        assert!(github(
            &Url::parse("https://release-assets.githubusercontent.com/asset").unwrap()
        ));
        let mut r = release();
        assert!(r.selection(OLD, VERSION).is_ok());
        r.assets.push(example(SUMS));
        assert!(r.selection(OLD, VERSION).is_err());
        r.assets.pop();
        r.assets[0].browser_download_url.push_str("?other");
        assert!(r.selection(OLD, VERSION).is_err());
        r.assets[0] = example(package().unwrap());
        r.assets[1].size = MAX_MANIFEST + 1;
        assert!(r.selection(OLD, VERSION).is_err());
        r.assets[1].size = 1;
        r.assets[0].size = MAX_PACKAGE + 1;
        assert!(r.selection(OLD, VERSION).is_err());
        r.assets[0].size = 0;
        assert!(r.selection(OLD, VERSION).is_err());
        r.assets[0].size = 1;
        r.assets[0].state = "starter".into();
        assert!(r.selection(OLD, VERSION).is_err());
        r.assets.pop();
        assert!(r.selection(OLD, VERSION).is_err());
    }

    #[test]
    fn both_checksums_and_exact_file_length_are_required() {
        let mut asset = example("test");
        let line = format!("{}  test\r\n", asset.sha256().unwrap());
        asset.verify_manifest(line.as_bytes()).unwrap();
        assert!(asset.verify_manifest(line.repeat(2).as_bytes()).is_err());
        assert!(asset
            .verify_manifest(line.replace("test", "test-extra").as_bytes())
            .is_err());
        assert!(asset.verify_manifest(b"abc  test\n").is_err());
        let hash = Sha256::new().chain_update(b"abc");
        asset.verify(3, hash.clone()).unwrap();
        assert!(asset.verify(1, hash).is_err());
        assert!(asset.verify(3, Sha256::new().chain_update(b"abd")).is_err());
        for value in [
            None,
            Some("sha1:123".into()),
            Some(format!("sha256:{}", "z".repeat(64))),
        ] {
            asset.digest = value;
            assert!(asset.sha256().is_err());
        }
    }

    #[test]
    fn do_not_replace_existing_files_or_save_into_the_library() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("Library");
        let files = root.join("files");
        fs::create_dir_all(&files).unwrap();
        let name = package().unwrap();
        assert!(destination(&files, &root, name, VERSION).is_err());
        assert!(destination(&root, &root, name, VERSION).is_err());
        let path = destination(temp.path(), &root, name, VERSION).unwrap();
        assert!(path
            .file_name()
            .unwrap()
            .to_string_lossy()
            .contains(VERSION));
        fs::write(&path, b"user").unwrap();
        assert!(destination(temp.path(), &root, name, VERSION).is_err());
        assert_eq!(fs::read(path).unwrap(), b"user");
    }

    #[tokio::test]
    #[ignore = "manual check with the public GitHub release, downloads but never launches the package"]
    async fn published_package() -> Result<()> {
        let client = client()?;
        let r = latest(&client).await?;
        let version = r.newer_than("0.0.0")?.context("no stable release")?;
        let dir = tempfile::tempdir()?;
        let root = dir.path().join("Library");
        fs::create_dir(&root)?;
        let path = save(&client, &r, "0.0.0", version, dir.path(), &root).await?;
        let bytes = fs::read(&path)?;
        let (asset, _) = r.selection("0.0.0", version)?;
        asset.verify(bytes.len() as u64, Sha256::new().chain_update(&bytes))?;
        #[cfg(windows)]
        {
            let zone = fs::read_to_string(format!("{}:Zone.Identifier", path.display()))?;
            assert!(zone.contains("ZoneId=3"));
        }
        eprintln!(
            "Verified {} {} ({} bytes)",
            r.tag_name,
            asset.name,
            bytes.len()
        );
        Ok(())
    }
}
