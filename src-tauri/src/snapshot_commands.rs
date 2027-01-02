//! The native picker owns all filesystem input. No URL, agent request or
//! serialized command option can substitute a path for a picker selection.
use polka_core::snapshots::Manager as Backups;
use serde_json::Value;
use std::sync::Arc;
use tauri::{Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use crate::main_origin;

#[tauri::command]
pub async fn snapshots(
    window: WebviewWindow,
    backups: tauri::State<'_, Arc<Backups>>,
    action: String,
    id: Option<String>,
    options: Option<Value>,
) -> Result<Value, String> {
    if !main_origin(window.label(), &window.url().map_err(|_| "unavailable")?) {
        return Err("unavailable".into());
    }
    let app = window.app_handle().clone();
    let manager = backups.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let picked = if matches!(action.as_str(), "choose" | "browse") {
            let Some(folder) = app.dialog().file().blocking_pick_folder() else {
                return Ok(Value::Null);
            };
            Some(folder.into_path().map_err(|_| "invalid_folder")?)
        } else {
            None
        };
        // A new sync connection cannot race a backup destination check or
        // resume sync between a restore confirmation and its commit.
        let _sync = if matches!(action.as_str(), "configure" | "restore") {
            Some(
                crate::folder_commands::RUNNING
                    .try_lock()
                    .map_err(|_| "busy")?,
            )
        } else {
            None
        };
        if action == "restore" && app.get_webview_window("capture").is_some() {
            return Err("busy".into());
        }
        manager.command(
            &action,
            id.as_deref(),
            options.unwrap_or(Value::Null),
            picked,
        )
    })
    .await
    .map_err(|_| "io".to_owned())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_main_local_webview_can_access_snapshots() {
        for origin in [
            "tauri://localhost",
            "http://tauri.localhost",
            "https://tauri.localhost",
        ] {
            let url = url::Url::parse(origin).unwrap();
            assert!(main_origin("main", &url));
            assert!(!main_origin("capture", &url));
        }
        for origin in [
            "http://localhost:37842",
            "https://example.test",
            "https://tauri.localhost.example.test",
            "http://tauri.localhost:8000",
        ] {
            assert!(!main_origin("main", &url::Url::parse(origin).unwrap()));
        }
    }
}
