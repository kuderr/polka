//! The installed app and the standalone website can both provide a clean extension.
//! Keep the payload explicit so local development artifacts can never get bundled.
use anyhow::{ensure, Result};
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};

macro_rules! assets {
    ($($name:literal),+ $(,)?) => {
        pub const FILES: &[(&str, &[u8])] = &[
            ("LICENSE", include_bytes!("../../LICENSE")),
            $(($name, include_bytes!(concat!("../../extension/", $name)))),+
        ];
    };
}
assets!(
    "manifest.json",
    "32.png",
    "128.png",
    "background.js",
    "bridge.js",
    "options.css",
    "options.html",
    "options.js",
    "video.js",
    "privacy.js",
    "_locales/en/messages.json",
    "_locales/ru/messages.json",
    "_locales/es/messages.json",
    "_locales/pt_BR/messages.json",
    "_locales/de/messages.json",
    "_locales/fr/messages.json",
    "_locales/ja/messages.json",
    "_locales/zh_CN/messages.json",
);

pub fn zip() -> Result<Vec<u8>> {
    let mut archive = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for &(name, content) in FILES {
        archive.start_file(name, zip::write::SimpleFileOptions::default())?;
        archive.write_all(content)?;
    }
    Ok(archive.finish()?.into_inner())
}

// A stable path keeps the Chromium ID and settings between restarts.
// Use a fresh directory for a new build, never overwrite a local edit.
pub fn unpack(root: &Path) -> Result<PathBuf> {
    let out = root.join(concat!("Polka Extension ", env!("CARGO_PKG_VERSION")));
    if out.exists() {
        ensure!(
            out.symlink_metadata()?.is_dir(),
            "Путь для расширения занят"
        );
        for &(name, data) in FILES {
            let path = out.join(name);
            // Reject redirected locale directories as well as edited files.
            for parent in path.ancestors().skip(1).take_while(|p| *p != out) {
                ensure!(
                    parent
                        .symlink_metadata()
                        .is_ok_and(|f| f.is_dir() && !f.is_symlink()),
                    "Путь для расширения занят"
                );
            }
            ensure!(
                path.symlink_metadata()
                    .is_ok_and(|f| f.is_file() && f.len() == data.len() as u64)
                    && std::fs::read(path)? == data,
                "Папка расширения была изменена. Переместите её и попробуйте ещё раз."
            );
        }
    } else {
        let staging = tempfile::tempdir_in(root)?;
        for &(name, data) in FILES {
            let path = staging.path().join(name);
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            std::fs::write(path, data)?;
        }
        std::fs::rename(staging.path(), &out)?;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    #[test]
    fn install_matches_download_and_preserves_local_changes() {
        let root = tempfile::tempdir().unwrap();
        let dir = super::unpack(root.path()).unwrap();
        assert_eq!(super::unpack(root.path()).unwrap(), dir);
        let mut archive =
            zip::ZipArchive::new(std::io::Cursor::new(super::zip().unwrap())).unwrap();
        assert_eq!(archive.len(), super::FILES.len());
        use std::io::Read;
        for &(name, data) in super::FILES {
            let mut b = Vec::new();
            archive.by_name(name).unwrap().read_to_end(&mut b).unwrap();
            assert_eq!(b, data);
            assert_eq!(std::fs::read(dir.join(name)).unwrap(), b);
        }
        let locale = dir.join("_locales/ja/messages.json");
        std::fs::write(&locale, "edited").unwrap();
        assert!(super::unpack(root.path()).is_err());
        assert_eq!(std::fs::read_to_string(locale).unwrap(), "edited");
    }
}
