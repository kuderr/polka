//! Interactive setup only. The WebView can refer to an already verified
//! download in this process, never provide an executable path or arguments.
pub(super) use super::install::Download;
pub use super::install::Session;
use super::Result;
use anyhow::ensure;
use std::{
    fs::{File, OpenOptions},
    io::Read,
    os::windows::{
        ffi::OsStrExt,
        fs::{MetadataExt, OpenOptionsExt},
    },
    path::Path,
    ptr::null,
};
use tauri::Manager;
use windows_sys::Win32::{
    Foundation::{CloseHandle, GetLastError, ERROR_CANCELLED, HWND},
    Globalization::GetUserDefaultUILanguage,
    Storage::FileSystem::{
        FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ,
    },
    System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED},
    UI::{
        Shell::{ShellExecuteExW, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW},
        WindowsAndMessaging::{
            MessageBoxW, IDOK, MB_DEFBUTTON2, MB_ICONINFORMATION, MB_OKCANCEL, SW_SHOWNORMAL,
        },
    },
};

// Hold a read-only handle denying writes and deletion through ShellExecuteEx.
// Do not use any command interpreter, file association supplied by the UI,
// or option suppressing Windows' zone, reputation or elevation checks.
fn lock_download(download: &Download) -> Result<(File, File)> {
    let path = &download.path;
    ensure!(path.canonicalize()? == *path);
    let file = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    ensure!(file.metadata()?.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0);
    let mut zone = path.as_os_str().to_owned();
    zone.push(":Zone.Identifier");
    // A named stream has its own sharing mode. Keep its handle as well,
    // so the Internet zone cannot be removed while the prompt is open.
    const ZONE: &[u8] = b"[ZoneTransfer]\r\nZoneId=3\r\n";
    let mut stream = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(zone)?;
    let mut mark = [0; ZONE.len()];
    stream.read_exact(&mut mark)?;
    ensure!(mark.as_slice() == ZONE && stream.read(&mut [0])? == 0);
    Ok((file, stream))
}

fn question(lang: u16, version: &str) -> String {
    let message = match lang & 0x3ff {
        0x19 => "Открыть установщик Polka {version} и выйти из приложения?\n\nКонтрольная сумма совпала. Цифровая подпись издателя не проверена.",
        0x0a => "¿Abrir el instalador de Polka {version} y salir de la aplicación?\n\nLa suma de comprobación coincide. No se ha verificado la firma digital del editor.",
        0x16 => "Abrir o instalador do Polka {version} e sair do aplicativo?\n\nA soma de verificação confere. A assinatura digital do fornecedor não foi verificada.",
        0x07 => "Installationsprogramm für Polka {version} öffnen und die App beenden?\n\nDie Prüfsumme stimmt. Die digitale Signatur des Herausgebers wurde nicht geprüft.",
        0x0c => "Ouvrir le programme d’installation de Polka {version} et quitter l’application ?\n\nLa somme de contrôle correspond. La signature numérique de l’éditeur n’a pas été vérifiée.",
        0x11 => "Polka {version} のインストーラーを開いてアプリを終了しますか？\n\nチェックサムは一致しました。発行元のデジタル署名は未確認です。",
        0x04 => "要打开 Polka {version} 安装程序并退出应用吗？\n\n校验和匹配。尚未验证发布者的数字签名。",
        _ => "Open the Polka {version} installer and quit the app?\n\nThe checksum matches. The publisher’s digital signature hasn’t been verified.",
    };
    message.replace("{version}", version)
}

fn shell_path(path: &Path) -> Result<Vec<u16>> {
    // ShellExecute expects a regular drive path. Network shares and device
    // namespaces can only be opened manually by the user in Explorer.
    let mut name: Vec<_> = path.as_os_str().encode_wide().collect();
    if name.starts_with(&[92, 92, 63, 92]) {
        name.drain(..4);
    }
    ensure!(
        name.len() >= 4
            && name[0] <= 127
            && (name[0] as u8).is_ascii_alphabetic()
            && name[1..3] == [58, 92]
            && !name[3..].contains(&58)
            && !name.contains(&0)
    );
    name.push(0);
    Ok(name)
}

fn launch(owner: HWND, download: &Download) -> Result<bool> {
    let filename = shell_path(&download.path)?;
    let message = question(unsafe { GetUserDefaultUILanguage() }, &download.version);
    let text = crate::windows_instance::wide(&message);
    let title = crate::windows_instance::wide("Polka");
    // SAFETY: the owner is the calling window. All UTF-16 buffers stay alive
    // through these calls. The default action is Cancel.
    let choice = unsafe {
        MessageBoxW(
            owner,
            text.as_ptr(),
            title.as_ptr(),
            MB_OKCANCEL | MB_DEFBUTTON2 | MB_ICONINFORMATION,
        )
    };
    if choice != IDOK {
        return Ok(false);
    }
    let verb = crate::windows_instance::wide("open");
    let parameters = crate::windows_instance::wide("/FROMPOLKA");
    let mut info = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOASYNC | SEE_MASK_NOCLOSEPROCESS,
        hwnd: owner,
        lpVerb: verb.as_ptr(),
        lpFile: filename.as_ptr(),
        lpParameters: parameters.as_ptr(),
        nShow: SW_SHOWNORMAL,
        ..Default::default()
    };
    // SAFETY: a successful COM initialization is paired on this thread. The
    // returned process handle, if any, belongs to us and is closed exactly once.
    unsafe {
        ensure!(CoInitializeEx(null(), COINIT_APARTMENTTHREADED as u32) >= 0);
        let ok = ShellExecuteExW(&mut info) != 0;
        let error = GetLastError();
        CoUninitialize();
        if !ok && error == ERROR_CANCELLED {
            return Ok(false);
        }
        ensure!(ok && !info.hProcess.is_null(), "setup did not start");
        CloseHandle(info.hProcess);
    }
    Ok(true)
}

#[tauri::command]
pub async fn install_update(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    session: tauri::State<'_, Session>,
    version: String,
) -> Result<bool, String> {
    let owner = window.hwnd().map_err(|_| "unavailable")?.0 as isize;
    let started = session
        .install(
            &version,
            || window.label() == "main" && app.get_webview_window("capture").is_none(),
            lock_download,
            move |download| launch(owner as HWND, download),
        )
        .await?;
    if started {
        app.exit(0);
    }
    Ok(started)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[tokio::test]
    async fn setup_requires_an_unlocked_download_with_an_intact_zone_mark() -> Result<()> {
        let session = Session::default();
        let dir = tempfile::tempdir()?;
        let path = dir.path().canonicalize()?.join("Polka-Setup-1.10.0.exe");
        let download = Download {
            path: path.clone(),
            version: "1.10.0".into(),
            asset: super::super::tests::example("Polka-Setup.exe"),
        };
        fs::write(&path, b"abc")?;
        assert!(lock_download(&download).is_err());
        super::super::mark_download(&path)?;
        let locked = lock_download(&download)?;
        assert!(fs::write(&path, b"def").is_err());
        assert!(fs::remove_file(&path).is_err());
        let zone = format!("{}:Zone.Identifier", path.display());
        assert!(fs::write(&zone, b"changed").is_err());
        drop(locked);
        fs::write(&zone, b"changed")?;
        assert!(lock_download(&download).is_err());
        super::super::mark_download(&path)?;
        let writer = OpenOptions::new().write(true).open(&path)?;
        *session.begin_update().unwrap() = Some(download.clone());
        assert_eq!(
            session
                .install("1.10.0", || true, lock_download, |_| Ok(true))
                .await,
            Err("verification_failed")
        );
        drop(writer);
        *session.begin_update().unwrap() = Some(download.clone());
        let cancelled = session
            .install(
                "1.10.0",
                || true,
                lock_download,
                |download| {
                    assert!(fs::write(&download.path, b"def").is_err());
                    assert!(fs::remove_file(&download.path).is_err());
                    Ok(false)
                },
            )
            .await;
        assert_eq!(cancelled, Ok(false));
        fs::write(&path, b"def")?;
        super::super::mark_download(&path)?;
        assert_eq!(
            session
                .install("1.10.0", || true, lock_download, |_| Ok(true))
                .await,
            Err("verification_failed")
        );
        Ok(())
    }

    #[test]
    fn shell_only_accepts_drive_paths_and_prompts_show_the_version() {
        for name in [
            r"\\example\files\setup.exe",
            r"\\?\UNC\server\folder\file.exe",
            r"\\.\pipe\name",
            r"C:\a:x.exe",
            "cmd.exe",
        ] {
            assert!(shell_path(Path::new(name)).is_err());
        }
        assert_eq!(
            shell_path(Path::new(r"\\?\C:\Мои файлы\Polka.exe")).unwrap(),
            crate::windows_instance::wide(r"C:\Мои файлы\Polka.exe")
        );
        for lang in [0x419, 0x409, 0x407, 0x40a, 0x40c, 0x416, 0x411, 0x804] {
            assert!(question(lang, "1.7.3").contains("Polka 1.7.3"));
        }
    }
}
