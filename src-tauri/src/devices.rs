//! Devices are separate from SQLite, sync snapshots and backups. Only the
//! standalone Linux server enables this module's authentication path.
use crate::store::{hash, now, valid_hash};
use anyhow::{ensure, Result};
use ring::hmac;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs::{self, File, OpenOptions},
    io::Read,
    path::Path,
};
use subtle::ConstantTimeEq;
use tempfile::NamedTempFile;
use uuid::Uuid;

const REGISTRY: &str = "devices.json";
const MAX_DEVICES: usize = 64;
const MAX_SIZE: u64 = 64 * 1024;

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Registry {
    version: u8,
    devices: Vec<Device>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Device {
    id: String,
    name: String,
    created: i64,
    login_hash: String,
    clip_hash: String,
}

// The extension receives a separate, stable add-only credential. Neither
// credential can be recovered from the on-disk list of verifiers.
pub(crate) fn clip_key(secret: &str) -> String {
    use std::fmt::Write;
    let key = hmac::Key::new(hmac::HMAC_SHA256, secret.as_bytes());
    let tag = hmac::sign(&key, b"polka:capture:v1");
    let mut output = String::with_capacity(64);
    for b in tag.as_ref() {
        write!(&mut output, "{b:02x}").expect("write to string");
    }
    output
}

fn private(meta: &fs::Metadata, directory: bool) -> Result<()> {
    ensure!(
        if directory {
            meta.is_dir()
        } else {
            meta.is_file()
        },
        "Expected a regular directory or file"
    );
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::MetadataExt;
        ensure!(
            meta.uid() == rustix::process::geteuid().as_raw()
                && meta.mode() & 0o077 == 0
                && (directory || meta.nlink() == 1),
            "Device access requires a private library and files owned by this user"
        );
    }
    Ok(())
}

fn open_private(path: &Path, lock: bool) -> std::io::Result<File> {
    let mut options = OpenOptions::new();
    options.read(true).write(lock).create(lock);
    #[cfg(target_os = "linux")]
    {
        use rustix::fs::OFlags;
        use std::os::unix::fs::OpenOptionsExt;
        options
            .mode(0o600)
            .custom_flags((OFlags::NOFOLLOW | OFlags::NONBLOCK).bits() as i32);
    }
    options.open(path)
}

fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name == name.trim()
        && name.chars().count() <= 64
        && !name.chars().any(|c| {
            c.is_control() || matches!(c, '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
}

impl Registry {
    fn load(root: &Path) -> Result<Self> {
        private(&root.symlink_metadata()?, true)?;
        let file = match open_private(&root.join(REGISTRY), false) {
            Ok(f) => f,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return Ok(Self {
                    version: 1,
                    devices: vec![],
                })
            }
            Err(e) => return Err(e.into()),
        };
        private(&file.metadata()?, false)?;
        let mut bytes = vec![];
        file.take(MAX_SIZE + 1).read_to_end(&mut bytes)?;
        ensure!(
            bytes.len() as u64 <= MAX_SIZE,
            "Device registry is too large"
        );
        let value: Self = serde_json::from_slice(&bytes)
            .map_err(|_| anyhow::anyhow!("Invalid device registry"))?;
        ensure!(
            value.version == 1 && value.devices.len() <= MAX_DEVICES,
            "Unsupported device registry"
        );
        let mut ids = HashSet::new();
        let mut hashes = HashSet::new();
        for entry in &value.devices {
            ensure!(
                entry.id.len() == 32
                    && entry.id.bytes().all(|b| b.is_ascii_hexdigit())
                    && ids.insert(&entry.id)
                    && valid_name(&entry.name)
                    && entry.created > 0
                    && valid_hash(&entry.login_hash)
                    && hashes.insert(&entry.login_hash)
                    && valid_hash(&entry.clip_hash)
                    && hashes.insert(&entry.clip_hash),
                "Invalid device record"
            );
        }
        Ok(value)
    }

    fn save(&self, root: &Path) -> Result<()> {
        let mut temp = NamedTempFile::new_in(root)?;
        serde_json::to_writer(&mut temp, self)?;
        temp.as_file().sync_all()?;
        temp.persist(root.join(REGISTRY))?;
        #[cfg(target_os = "linux")]
        File::open(root)?.sync_all()?;
        Ok(())
    }

    fn add(&mut self, name: &str) -> Result<String> {
        ensure!(
            valid_name(name),
            "Use a device name of 1 to 64 printable characters"
        );
        ensure!(
            self.devices.len() < MAX_DEVICES,
            "Revoke a device before adding another"
        );
        ensure!(
            !self.devices.iter().any(|d| d.name == name),
            "Device name already registered"
        );
        let key = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        self.devices.push(Device {
            id: Uuid::new_v4().simple().to_string(),
            name: name.into(),
            created: now(),
            login_hash: hash(key.as_bytes()),
            clip_hash: hash(clip_key(&key).as_bytes()),
        });
        Ok(key)
    }
}

// Read a bounded snapshot on every device authorization. Concurrent CLI
// updates publish by atomic rename. No database or session lock is held.
pub(crate) async fn active(root: &Path, secret: &str, capture: bool) -> bool {
    let root = root.to_owned();
    let digest = hash(secret.as_bytes());
    tokio::task::spawn_blocking(move || {
        Registry::load(&root).is_ok_and(|registry| {
            registry.devices.iter().any(|device| {
                let expected = if capture {
                    &device.clip_hash
                } else {
                    &device.login_hash
                };
                bool::from(digest.as_bytes().ct_eq(expected.as_bytes()))
            })
        })
    })
    .await
    .unwrap_or(false)
}

#[cfg(target_os = "linux")]
pub fn command(root: &Path, args: &[std::ffi::OsString]) -> Result<()> {
    use anyhow::Context;
    use fs2::FileExt;
    use std::io::{ErrorKind, Write};
    ensure!(root.is_absolute(), "Use an absolute POLKA_DATA path");
    private(
        &root
            .symlink_metadata()
            .context("Start Polka once to create the library")?,
        true,
    )?;
    ensure!(
        root.join("polka.sqlite").symlink_metadata()?.is_file()
            && root.join("access.key").symlink_metadata()?.is_file(),
        "Expected an initialized Polka library"
    );
    // All CLI writers serialize on a stable inode separate from instance.lock.
    let lock = open_private(&root.join("devices.lock"), true)?;
    private(&lock.metadata()?, false)?;
    lock.lock_exclusive()?;
    let mut registry = Registry::load(root)?;
    match args {
        [op] if op == "list" => {
            println!("ID\tCREATED_MS\tNAME");
            for device in registry.devices {
                println!("{}\t{}\t{}", device.id, device.created, device.name);
            }
        }
        [op, id] if op == "revoke" => {
            let index = registry
                .devices
                .iter()
                .position(|d| Some(d.id.as_str()) == id.to_str())
                .context("Unknown device ID")?;
            registry.devices.remove(index);
            registry.save(root)?;
            println!("Device revoked.");
        }
        [op, name, flag, output] if op == "add" && flag == "--output" => {
            let secret = registry.add(name.to_str().context("Use a UTF-8 device name")?)?;
            let path = Path::new(output);
            ensure!(path.is_absolute(), "Use an absolute output path");
            let parent = path
                .parent()
                .context("Use a new file outside the library")?
                .canonicalize()?;
            ensure!(
                !parent.starts_with(root.canonicalize()?),
                "Keep the new key outside the library"
            );
            let mut temp = NamedTempFile::new_in(&parent)?;
            temp.write_all(secret.as_bytes())?;
            temp.as_file().sync_all()?;
            temp.persist_noclobber(path).map_err(|err| {
                if err.error.kind() == ErrorKind::AlreadyExists {
                    anyhow::anyhow!("Output already exists")
                } else {
                    anyhow::anyhow!("Could not save the key file")
                }
            })?;
            registry.save(root)?;
            println!("Device added. Keep the new key file private.");
        }
        _ => anyhow::bail!(
            "Usage: polka-server --device add NAME --output /absolute/file | list | revoke ID"
        ),
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{router, store::Library, Standalone};
    use axum::Extension;
    use serde_json::{json, Value};

    async fn body(response: reqwest::Response) -> Result<Value> {
        Ok(serde_json::from_slice(
            &response.error_for_status()?.bytes().await?,
        )?)
    }

    #[tokio::test]
    async fn registry_keeps_only_verifiers_and_fails_closed() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let root = temp.path().join("library");
        let _lib = Library::open(root.clone())?;
        let mut registry = Registry::load(&root)?;
        assert!(registry.add("bad\nname").is_err());
        let key = registry.add("Тестовый телефон")?;
        assert!(registry.add("Тестовый телефон").is_err());
        let clip = clip_key(&key);
        registry.save(&root)?;
        let path = root.join(REGISTRY);
        let text = fs::read_to_string(&path)?;
        assert!(!text.contains(&key) && !text.contains(&clip));
        assert!(active(&root, &key, false).await && active(&root, &clip, true).await);
        assert!(!active(&root, &clip, false).await && !active(&root, &key, true).await);
        fs::write(&path, b"{}")?;
        assert!(!active(&root, &key, false).await);
        fs::write(&path, vec![b' '; (MAX_SIZE + 1) as usize])?;
        assert!(Registry::load(&root).is_err());
        Ok(())
    }

    #[tokio::test]
    async fn device_scope_web_pass_and_embedded_server() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let root = temp.path().join("library");
        let lib = Library::open(root.clone())?;
        let mut registry = Registry::load(&root)?;
        let key = registry.add("Browser")?;
        let other = registry.add("Laptop")?;
        registry.save(&root)?;
        let http = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(std::time::Duration::from_secs(5))
            .build()?;
        for standalone in [false, true] {
            let app = router(lib.clone());
            let app = if standalone {
                app.layer(Extension(Standalone))
            } else {
                app
            };
            let socket = crate::listener("127.0.0.1:0", false).await?;
            let base = format!("http://{}", socket.local_addr()?);
            let task = tokio::spawn(async move { axum::serve(socket, app).await });
            let info = |token: &str| {
                http.get(format!("{base}/api/connection"))
                    .bearer_auth(token)
                    .send()
            };
            let rpc = |token: &str, op: &str| {
                http.post(format!("{base}/api/rpc"))
                    .bearer_auth(token)
                    .header("Content-Type", "application/json")
                    .body(json!({"op":op}).to_string())
                    .send()
            };
            let unlock = |pass: Value| {
                http.post(format!("{base}/api/unlock"))
                    .header("Content-Type", "application/json")
                    .body(pass.to_string())
                    .send()
            };
            assert!(info(&lib.key).await?.status().is_success());
            assert_eq!(
                info(&key).await?.status(),
                if standalone { 200 } else { 401 }
            );
            if standalone {
                let info_data = body(info(&key).await?).await?;
                assert!(info_data["clip"] == clip_key(&key));
                assert!(info_data["clip"] != lib.clip);
                assert_eq!(info(&clip_key(&key)).await?.status(), 401);
                for op in ["agentAccess", "previews", "unknown"] {
                    assert_eq!(rpc(&key, op).await?.status(), 403);
                }
                let pass = body(rpc(&key, "openWeb").await?).await?;
                let redeemed = body(unlock(pass.clone()).await?).await?;
                assert!(redeemed["key"] == key);
                assert_eq!(unlock(pass).await?.status(), 401);
                let unused = body(rpc(&key, "openWeb").await?).await?;
                registry.devices.remove(0);
                registry.save(&root)?;
                assert_eq!(unlock(unused).await?.status(), 401);
                assert_eq!(info(&key).await?.status(), 401);
                assert_eq!(info(&other).await?.status(), 200);
            }
            let owner_pass = body(rpc(&lib.key, "openWeb").await?).await?;
            assert!(body(unlock(owner_pass).await?).await?["key"] == lib.key);
            task.abort();
            let _ = task.await;
        }
        Ok(())
    }
}
