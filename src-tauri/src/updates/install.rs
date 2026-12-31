//! Shared by Windows and offline tests. Only the Windows adapter can select
//! how to lock the file, prompt the user and start the interactive wizard.
use super::{Asset, Result, Sha256};
use anyhow::ensure;
use sha2::Digest;
use std::{fs::File, path::PathBuf};
use tokio::sync::{Mutex, MutexGuard};

#[derive(Clone)]
pub(super) struct Download {
    pub path: PathBuf,
    pub version: String,
    pub asset: Asset,
}

impl Download {
    fn verify(&self, file: &mut File) -> Result<()> {
        let meta = file.metadata()?;
        ensure!(meta.is_file() && meta.len() == self.asset.size);
        let mut hasher = Sha256::new();
        let size = std::io::copy(file, &mut hasher)?;
        self.asset.verify(size, hasher)
    }
}

#[derive(Default)]
pub struct Session {
    ready: Mutex<Option<Download>>,
    quitting: Mutex<bool>,
}

impl Session {
    // Mirror the UI when a check or a new download begins. A cancelled
    // picker, failed check or newer release must not leave the old installer
    // available to other requests. Only installation also blocks capture.
    pub(super) fn begin_update(&self) -> Result<MutexGuard<'_, Option<Download>>, &'static str> {
        let mut ready = self.ready.try_lock().map_err(|_| "busy")?;
        *ready = None;
        Ok(ready)
    }

    // Reserve the transition before inspecting the capture window. Otherwise
    // a tray shortcut can create a new draft while setup is about to exit.
    pub fn capture_or_install(&self) -> Result<MutexGuard<'_, bool>, &'static str> {
        let quitting = self.quitting.try_lock().map_err(|_| "busy")?;
        if *quitting {
            return Err("busy");
        }
        Ok(quitting)
    }

    pub(super) async fn install<Protection>(
        &self,
        version: &str,
        available: impl FnOnce() -> bool,
        lock: impl FnOnce(&Download) -> Result<(File, Protection)> + Send + 'static,
        launch: impl FnOnce(&Download) -> Result<bool> + Send + 'static,
    ) -> Result<bool, &'static str> {
        let mut quitting = self.capture_or_install()?;
        if !available() {
            return Err("unavailable");
        }
        let mut ready = self.ready.try_lock().map_err(|_| "busy")?;
        let selected = ready
            .as_ref()
            .filter(|d| d.version == version)
            .cloned()
            .ok_or("no_download")?;
        let result = tokio::task::spawn_blocking(move || {
            // Each attempt, even a retry after Cancel, needs a fresh check.
            // Keep the write/delete lock through both confirmation and launch.
            let (mut file, _protection) = lock(&selected).map_err(|_| "verification_failed")?;
            selected
                .verify(&mut file)
                .map_err(|_| "verification_failed")?;
            launch(&selected).map_err(|_| "verified_launch_failed")
        })
        .await
        .unwrap_or(Err("verification_failed"));

        match result {
            Ok(true) => *quitting = true,
            Err("verification_failed") => *ready = None,
            _ => {}
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, path::Path};

    fn download(directory: &Path, version: &str) -> Result<Download> {
        let path = directory.join(format!("Polka-Setup-{version}.exe"));
        fs::write(&path, b"abc")?;
        let mut asset = super::super::tests::example("Polka-Setup.exe");
        asset.browser_download_url =
            format!("{}/v{version}/{}", super::super::DOWNLOADS, asset.name);
        Ok(Download {
            path,
            version: version.into(),
            asset,
        })
    }

    fn open(download: &Download) -> Result<(File, ())> {
        Ok((File::open(&download.path)?, ()))
    }

    #[tokio::test]
    async fn starting_another_check_or_picker_revokes_the_previous_install_permission() -> Result<()>
    {
        let directory = tempfile::tempdir()?;
        let session = Session::default();
        let package = download(directory.path(), "1.10.0")?;
        *session.begin_update().unwrap() = Some(package.clone());
        let updating = session.begin_update().unwrap();
        assert_eq!(
            session
                .install(&package.version, || true, open, |_| Ok(true))
                .await,
            Err("busy")
        );
        assert!(session.capture_or_install().is_ok());
        drop(updating);
        assert_eq!(
            session
                .install(&package.version, || true, open, |_| Ok(true))
                .await,
            Err("no_download")
        );
        assert_eq!(fs::read(&package.path)?, b"abc");
        Ok(())
    }

    #[tokio::test]
    async fn cancellation_rechecks_the_file_and_invalidates_changed_bytes() -> Result<()> {
        let directory = tempfile::tempdir()?;
        let session = Session::default();
        let package = download(directory.path(), "1.10.0")?;
        *session.begin_update().unwrap() = Some(package.clone());
        assert_eq!(
            session
                .install(&package.version, || true, open, |_| Ok(false))
                .await,
            Ok(false)
        );
        // A same-size edit must not be eligible for a manual fallback.
        fs::write(&package.path, b"abd")?;
        assert_eq!(
            session
                .install(&package.version, || true, open, |_| Ok(true))
                .await,
            Err("verification_failed")
        );
        assert_eq!(fs::read(&package.path)?, b"abd");
        fs::write(&package.path, b"abc")?;
        assert_eq!(
            session
                .install(&package.version, || true, open, |_| Ok(true))
                .await,
            Err("no_download")
        );
        assert!(session.capture_or_install().is_ok());
        Ok(())
    }

    #[tokio::test]
    async fn only_a_verified_file_can_offer_manual_setup_and_only_a_launch_can_quit() -> Result<()>
    {
        let directory = tempfile::tempdir()?;
        let session = Session::default();
        let package = download(directory.path(), "1.10.0")?;
        *session.begin_update().unwrap() = Some(package.clone());
        assert_eq!(
            session
                .install(
                    &package.version,
                    || true,
                    open,
                    |_| anyhow::bail!("shell refused")
                )
                .await,
            Err("verified_launch_failed")
        );
        assert!(session.capture_or_install().is_ok());
        assert_eq!(
            session
                .install(&package.version, || true, open, |_| Ok(true))
                .await,
            Ok(true)
        );
        assert_eq!(session.capture_or_install().unwrap_err(), "busy");
        assert_eq!(
            session
                .install(&package.version, || true, open, |_| Ok(true))
                .await,
            Err("busy")
        );
        Ok(())
    }

    #[tokio::test]
    async fn new_download_cannot_be_substituted_for_the_requested_version() -> Result<()> {
        let directory = tempfile::tempdir()?;
        let session = Session::default();
        let previous = download(directory.path(), "1.10.0")?;
        let current = download(directory.path(), "1.10.1")?;
        *session.begin_update().unwrap() = Some(previous.clone());
        *session.begin_update().unwrap() = Some(current.clone());
        assert_eq!(
            session
                .install(&previous.version, || true, open, |_| Ok(true))
                .await,
            Err("no_download")
        );
        let capture = session.capture_or_install().unwrap();
        assert_eq!(
            session
                .install(&current.version, || true, open, |_| Ok(true))
                .await,
            Err("busy")
        );
        drop(capture);
        assert_eq!(
            session
                .install(&current.version, || false, open, |_| Ok(true))
                .await,
            Err("unavailable")
        );
        fs::remove_file(&current.path)?;
        assert_eq!(
            session
                .install(&current.version, || true, open, |_| Ok(true))
                .await,
            Err("verification_failed")
        );
        assert!(session.capture_or_install().is_ok());
        Ok(())
    }
}
