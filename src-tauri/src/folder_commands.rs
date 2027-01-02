//! Native-only folder access. The web client, extension and MCP cannot supply
//! a path, choose a directory, or resolve a conflict on the user's behalf.
use polka_core::{
    folder_sync::{self, Action},
    store::Shared,
};
use serde_json::Value;
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::Duration,
};
use tauri::{Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

pub(crate) static RUNNING: Mutex<()> = Mutex::new(());
static ACTIVE: AtomicBool = AtomicBool::new(false);

// Desktop WebViews can suspend timers while the main window is in the tray.
// Continue publishing saved changes from Quick Capture, the extension and
// MCP, but never pull a snapshot without an interactive editor safety check.
pub fn watch_hidden(app: tauri::AppHandle, lib: Shared) {
    tauri::async_runtime::spawn(async move {
        let mut retry = false;
        loop {
            let (instance, rev) = lib.sync_token();
            lib.watch(rev, &instance).await;
            if !ACTIVE.load(Ordering::Acquire) || (!retry && lib.sync_token().1 == rev) {
                continue;
            }
            retry = false;
            tokio::time::sleep(Duration::from_millis(1400)).await;
            if app.get_webview_window("main").is_some_and(|w| {
                w.is_visible().unwrap_or(true) && !w.is_minimized().unwrap_or(false)
            }) {
                continue;
            }
            let db = lib.clone();
            retry = tauri::async_runtime::spawn_blocking(move || {
                let Ok(_guard) = RUNNING.try_lock() else {
                    return true;
                };
                if !ACTIVE.load(Ordering::Acquire) {
                    return false;
                }
                let revision = db.sync_token();
                match folder_sync::run(&db, Action::Tick, false) {
                    Ok(value) => value["state"] == "waiting" || db.sync_token() != revision,
                    Err(_) => true,
                }
            })
            .await
            .unwrap_or(true);
        }
    });
}

// Try a last push even when quitting inside the debounce window. An offline
// cloud client must not hold up shutdown. The local database is authoritative
// until the next successful pass, including after an interrupted transfer.
pub fn finish(lib: Shared) {
    if !ACTIVE.load(Ordering::Acquire) {
        return;
    }
    let (done, result) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _guard = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
        if ACTIVE.load(Ordering::Acquire) {
            let _ = folder_sync::run(&lib, Action::Tick, false);
        }
        let _ = done.send(());
    });
    let _ = result.recv_timeout(Duration::from_millis(2500));
}

#[tauri::command]
pub async fn sync_folder(
    window: WebviewWindow,
    library: tauri::State<'_, Shared>,
    action: String,
    allow_pull: bool,
    id: Option<String>,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("unavailable".into());
    }
    let lib = library.inner().clone();
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = RUNNING.try_lock().map_err(|_| "busy")?;
        if action == "pause" {
            ACTIVE.store(false, Ordering::Release);
            return Ok(Value::Null);
        }
        let command = match action.as_str() {
            "status" => Action::Status,
            "connect" => match app.dialog().file().blocking_pick_folder() {
                Some(folder) => {
                    let path = folder.into_path().map_err(|_| "invalid_folder")?;
                    polka_core::snapshots::guard_sync_folder(&lib, &path)
                        .map_err(|_| "invalid_folder")?;
                    Action::Connect(path)
                }
                None => return Ok(Value::Null),
            },
            "tick" => Action::Tick,
            "disconnect" => Action::Disconnect,
            "resolve" => Action::Resolve(id.ok_or("conflict_changed")?),
            _ => return Err("unavailable".into()),
        };
        let safe = allow_pull && app.get_webview_window("capture").is_none();
        if matches!(command, Action::Resolve(_)) && !safe {
            return Err("busy".into());
        }
        let control = matches!(
            command,
            Action::Status | Action::Connect(_) | Action::Disconnect
        );
        let status = folder_sync::run(&lib, command, safe);
        if control {
            if let Ok(ref value) = status {
                ACTIVE.store(value["state"] != "off", Ordering::Release);
            }
        }
        status.map_err(|err| match err.to_string().as_str() {
            code @ ("folder_missing" | "invalid_folder" | "damaged" | "unsupported"
            | "conflict_changed" | "busy") => code.to_owned(),
            _ => "io".to_owned(),
        })
    })
    .await
    .map_err(|_| "io".to_owned())?
}
