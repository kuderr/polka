//! All managed names are generated locally or validated before use. Keep the
//! directory open throughout a pass. On Unix every mutation is relative to
//! that handle. Windows holds the directory without delete sharing and opens
//! files as reparse points, rejecting redirection and offline placeholders.
use anyhow::{ensure, Context, Result};
#[cfg(windows)]
use std::fs;
use std::fs::{File, Metadata};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

#[cfg(unix)]
use rustix::fs::{self as unix, AtFlags, Mode, OFlags};
#[cfg(windows)]
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
#[cfg(windows)]
use windows_sys::Win32::Storage::FileSystem::{
    FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ, FILE_SHARE_WRITE,
};

pub(super) fn allowed(meta: &Metadata) -> Result<()> {
    ensure!(!meta.is_symlink(), "invalid_folder");
    #[cfg(windows)]
    {
        let flags = meta.file_attributes();
        ensure!(flags & 0x400 == 0, "invalid_folder");
        ensure!(flags & (0x1000 | 0x40000 | 0x400000) == 0, "offline");
    }
    Ok(())
}

pub(super) fn selected(path: &Path) -> Result<PathBuf> {
    ensure!(path.is_absolute(), "invalid_folder");
    let meta = path.symlink_metadata().context("offline")?;
    allowed(&meta)?;
    ensure!(meta.is_dir(), "invalid_folder");
    path.canonicalize().context("offline")
}

fn leaf(name: &str) -> Result<()> {
    ensure!(
        !matches!(name, "" | "." | "..") && !name.contains(['/', '\\', ':', '\0']),
        "invalid_folder"
    );
    Ok(())
}

#[cfg(windows)]
fn windows_info(
    file: &File,
) -> Result<windows_sys::Win32::Storage::FileSystem::BY_HANDLE_FILE_INFORMATION> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
    };
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the File owns the live handle for this synchronous query.
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut info) } == 0 {
        return Err(io::Error::last_os_error().into());
    }
    Ok(info)
}

pub(super) struct Dir {
    pub path: PathBuf,
    handle: File,
}

impl Dir {
    pub fn open(path: &Path) -> Result<Self> {
        ensure!(selected(path)? == path, "invalid_folder");
        #[cfg(unix)]
        let handle = unix::open(
            path,
            OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NOFOLLOW | OFlags::DIRECTORY,
            Mode::empty(),
        )
        .map(File::from)
        .map_err(io::Error::from)?;
        #[cfg(windows)]
        let handle = fs::OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
            .open(path)?;
        allowed(&handle.metadata()?)?;
        Ok(Self {
            path: path.into(),
            handle,
        })
    }

    pub fn identity(&self) -> Result<(u64, u64)> {
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            let info = self.handle.metadata()?;
            Ok((info.dev(), info.ino()))
        }
        #[cfg(windows)]
        {
            let info = windows_info(&self.handle)?;
            Ok((
                u64::from(info.dwVolumeSerialNumber),
                u64::from(info.nFileIndexHigh) << 32 | u64::from(info.nFileIndexLow),
            ))
        }
    }

    pub fn child(&self, name: &str, create: bool) -> Result<Self> {
        leaf(name)?;
        let path = self.path.join(name);
        if create && !path.try_exists()? {
            #[cfg(unix)]
            unix::mkdirat(&self.handle, name, Mode::RWXU).map_err(io::Error::from)?;
            #[cfg(windows)]
            fs::create_dir(&path)?;
            self.flush()?;
        }
        #[cfg(unix)]
        let dir = Self {
            handle: unix::openat(
                &self.handle,
                name,
                OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NOFOLLOW | OFlags::DIRECTORY,
                Mode::empty(),
            )
            .map(File::from)
            .map_err(io::Error::from)
            .context("offline")?,
            path,
        };
        #[cfg(windows)]
        let dir = Self::open(&path)?;
        self.check()?;
        dir.check()?;
        Ok(dir)
    }

    // Do not report a successful run after a volume disappeared or a parent
    // was replaced, even if an old open handle is still writable.
    pub fn check(&self) -> Result<()> {
        allowed(&self.handle.metadata()?)?;
        ensure!(selected(&self.path)? == self.path, "invalid_folder");
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            let here = self.path.symlink_metadata()?;
            ensure!(self.identity()? == (here.dev(), here.ino()), "offline");
        }
        Ok(())
    }

    fn flush(&self) -> Result<()> {
        #[cfg(unix)]
        self.handle.sync_all()?;
        Ok(())
    }

    pub fn file(&self, name: &str) -> Result<File> {
        leaf(name)?;
        #[cfg(unix)]
        let file = unix::openat(
            &self.handle,
            name,
            OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NOFOLLOW | OFlags::NONBLOCK,
            Mode::empty(),
        )
        .map(File::from)
        .map_err(io::Error::from)?;
        #[cfg(windows)]
        let file = fs::OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(self.path.join(name))?;
        let meta = file.metadata()?;
        allowed(&meta)?;
        ensure!(meta.is_file(), "invalid_folder");
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            ensure!(meta.nlink() == 1, "invalid_folder");
        }
        #[cfg(windows)]
        ensure!(windows_info(&file)?.nNumberOfLinks == 1, "invalid_folder");
        Ok(file)
    }

    pub fn bytes(&self, name: &str, limit: u64) -> Result<Vec<u8>> {
        let file = self.file(name)?;
        let size = file.metadata()?.len();
        ensure!(size <= limit, "damaged");
        let mut data = Vec::new();
        file.take(size + 1).read_to_end(&mut data)?;
        ensure!(data.len() as u64 == size, "damaged");
        Ok(data)
    }

    pub fn remove(&self, name: &str) -> Result<()> {
        leaf(name)?;
        #[cfg(unix)]
        unix::unlinkat(&self.handle, name, AtFlags::empty()).map_err(io::Error::from)?;
        #[cfg(windows)]
        fs::remove_file(self.path.join(name))?;
        self.flush()
    }

    // Both names refer to directories held under the selected parent. Never
    // resolve an absolute parent path again between validation and exchange.
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    pub fn exchange(&self, stage: &str, name: &str) -> Result<()> {
        leaf(stage)?;
        leaf(name)?;
        self.check()?;
        unix::renameat_with(
            &self.handle,
            stage,
            &self.handle,
            name,
            unix::RenameFlags::EXCHANGE,
        )
        .map_err(io::Error::from)?;
        self.flush()
    }

    pub fn rename_new(&self, stage: &str, name: &str) -> Result<()> {
        leaf(stage)?;
        leaf(name)?;
        self.check()?;
        #[cfg(unix)]
        unix::renameat_with(
            &self.handle,
            stage,
            &self.handle,
            name,
            unix::RenameFlags::NOREPLACE,
        )
        .map_err(io::Error::from)?;
        #[cfg(windows)]
        {
            use std::os::windows::ffi::OsStrExt;
            use windows_sys::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_WRITE_THROUGH};
            let wide = |name: &str| {
                self.path
                    .join(name)
                    .as_os_str()
                    .encode_wide()
                    .chain(Some(0))
                    .collect::<Vec<_>>()
            };
            let from = wide(stage);
            let to = wide(name);
            // SAFETY: both owned NUL-terminated buffers outlive this call.
            if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), MOVEFILE_WRITE_THROUGH) } == 0 {
                return Err(io::Error::last_os_error().into());
            }
        }
        self.flush()
    }

    // Reopen the private staging file and verify it before publishing an
    // immutable name. No rename may replace an existing object or snapshot.
    pub fn publish(
        &self,
        name: &str,
        write: impl FnOnce(&mut File) -> Result<()>,
        verify: impl FnOnce(&str) -> Result<()>,
    ) -> Result<()> {
        let stage = format!(".polka-{}.tmp", uuid::Uuid::new_v4().simple());
        #[cfg(unix)]
        let mut file = unix::openat(
            &self.handle,
            stage.as_str(),
            OFlags::WRONLY | OFlags::CLOEXEC | OFlags::CREATE | OFlags::EXCL,
            Mode::RUSR | Mode::WUSR,
        )
        .map(File::from)
        .map_err(io::Error::from)?;
        #[cfg(windows)]
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .share_mode(0)
            .open(self.path.join(&stage))?;
        let result = (|| {
            write(&mut file)?;
            file.sync_all()?;
            drop(file);
            verify(&stage)?;
            self.rename_new(&stage, name)
        })();
        if result.is_err() {
            let _ = self.remove(&stage);
        }
        result
    }
}
