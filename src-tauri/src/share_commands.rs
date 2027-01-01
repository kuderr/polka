//! Native-only access to unpacked .polka selections. The webview never supplies
//! a path. Confirmation reopens the picked tree and rechecks the import plan.
use polka_core::{
    store::Shared,
    transfer_pack::{self, folder, Selection},
};
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

type Reply = Result<Value, Value>;

struct Pending {
    path: PathBuf,
    token: String,
    digest: String,
    created: Instant,
}

// One picker or import at a time. Only a short-lived ticket and the directory
// survive the preview. No copied media or open file handles wait on the user.
static PICKER: Mutex<Option<Pending>> = Mutex::new(None);

fn failure(code: &str) -> Value {
    json!({ "code": code, "error": "Polka Export" })
}

fn safe_error(error: anyhow::Error) -> Value {
    if error.to_string() == folder::MODIFIED {
        json!({ "error": folder::MODIFIED })
    } else {
        failure(transfer_pack::error_code(&error))
    }
}

fn pick(app: &AppHandle) -> Result<Option<PathBuf>, Value> {
    app.dialog()
        .file()
        .blocking_pick_folder()
        .map(|path| path.into_path().map_err(|_| failure("invalid")))
        .transpose()
}

fn prompt(locale: &str) -> &'static str {
    match locale {
        "ru" => "Заменить содержимое папки Polka Export новой подборкой?",
        "es" => "¿Sustituir el contenido de la carpeta Polka Export por la nueva selección?",
        "pt-BR" => "Substituir o conteúdo da pasta Polka Export pela nova seleção?",
        "de" => "Den Inhalt des Ordners „Polka Export“ durch die neue Auswahl ersetzen?",
        "fr" => "Remplacer le contenu du dossier Polka Export par la nouvelle sélection ?",
        "ja" => "「Polka Export」フォルダの内容を新しい選択内容に置き換えますか？",
        "zh-CN" => "用新选中的内容替换 Polka Export 文件夹中的内容？",
        _ => "Replace the contents of the Polka Export folder with the new selection?",
    }
}

async fn run(
    window: WebviewWindow,
    library: tauri::State<'_, Shared>,
    action: impl FnOnce(&AppHandle, &Shared, &mut Option<Pending>) -> Reply + Send + 'static,
) -> Reply {
    let url = window.url().map_err(|_| failure("private"))?;
    if !crate::main_origin(window.label(), &url) {
        return Err(failure("private"));
    }
    let lib = library.inner().clone();
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut pending = PICKER.try_lock().map_err(|_| failure("busy"))?;
        action(&app, &lib, &mut pending)
    })
    .await
    .map_err(|_| failure("storage"))?
}

#[tauri::command]
pub async fn share_export_folder(
    window: WebviewWindow,
    library: tauri::State<'_, Shared>,
    request: Selection,
    locale: String,
) -> Reply {
    run(window, library, move |app, lib, pending| {
        *pending = None;
        if request.digest.is_empty() || request.is_markdown() {
            return Err(failure("selection"));
        }
        let Some(parent) = pick(app)? else {
            return Ok(Value::Null);
        };
        let package = transfer_pack::export(lib, request).map_err(safe_error)?;
        let saved = folder::save(lib, &parent, &package, |_| {
            app.dialog()
                .message(prompt(&locale))
                .title("Polka")
                .kind(MessageDialogKind::Warning)
                .buttons(MessageDialogButtons::OkCancel)
                .blocking_show()
        })
        .map_err(safe_error)?;
        Ok(json!(saved.map(|p| p.to_string_lossy().into_owned())))
    })
    .await
}

#[tauri::command]
pub async fn share_inspect_folder(
    window: WebviewWindow,
    library: tauri::State<'_, Shared>,
) -> Reply {
    run(window, library, |app, lib, pending| {
        *pending = None;
        let Some(path) = pick(app)? else {
            return Ok(Value::Null);
        };
        let preview = folder::inspect(lib, &path)
            .and_then(|checked| checked.preview(lib))
            .map_err(safe_error)?;
        let token = uuid::Uuid::new_v4().simple().to_string();
        *pending = Some(Pending {
            path,
            token: token.clone(),
            digest: preview["digest"]
                .as_str()
                .ok_or_else(|| failure("invalid"))?
                .to_owned(),
            created: Instant::now(),
        });
        Ok(json!({ "token": token, "preview": preview }))
    })
    .await
}

fn consume(pending: &mut Option<Pending>, token: &str, digest: &str) -> Result<PathBuf, Value> {
    let ticket = pending.take().ok_or_else(|| failure("changed"))?;
    if ticket.created.elapsed() > Duration::from_secs(600)
        || ticket.token != token
        || ticket.digest != digest
    {
        return Err(failure("changed"));
    }
    Ok(ticket.path)
}

#[tauri::command]
pub async fn share_import_folder(
    window: WebviewWindow,
    library: tauri::State<'_, Shared>,
    token: String,
    digest: String,
    reuse: Vec<i64>,
) -> Reply {
    run(window, library, move |_, lib, pending| {
        let path = consume(pending, &token, &digest)?;
        folder::inspect(lib, &path)
            .and_then(|checked| checked.import(lib, &digest, &reuse))
            .map_err(safe_error)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_fresh_matching_confirmation_can_be_used_once() {
        let ticket = || {
            Some(Pending {
                path: "picked".into(),
                token: "secret".to_owned(),
                digest: "seen".to_owned(),
                created: Instant::now(),
            })
        };
        let mut pending = ticket();
        assert_eq!(
            consume(&mut pending, "secret", "seen").unwrap(),
            PathBuf::from("picked")
        );
        assert!(consume(&mut pending, "secret", "seen").is_err());
        let mut pending = ticket();
        assert!(consume(&mut pending, "secret", "changed").is_err());
        assert!(pending.is_none());
        assert!(consume(&mut ticket(), "different", "seen").is_err());
        let mut expired = ticket();
        expired.as_mut().unwrap().created -= Duration::from_secs(601);
        assert!(consume(&mut expired, "secret", "seen").is_err());
        assert!(!safe_error(anyhow::anyhow!("secret/path"))
            .to_string()
            .contains("secret"));
    }
}
