#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#[cfg(target_os = "macos")]
mod capture_focus;
mod folder_commands;
mod reference;
mod share_commands;
mod snapshot_commands;
#[cfg(target_os = "macos")]
mod tab_menu;
mod updates;
#[cfg(any(windows, test))]
mod windows_instance;
use polka_core::{
    pairing,
    store::{default_dir, Library},
};
use serde::Serialize;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_dialog::DialogExt;

// Filesystem pickers belong to the bundled main window only.
fn main_origin(label: &str, url: &url::Url) -> bool {
    label == "main" && bundled_origin(url)
}

fn bundled_origin(url: &url::Url) -> bool {
    matches!(
        (url.scheme(), url.host_str(), url.port()),
        ("tauri", Some("localhost"), None) | ("http" | "https", Some("tauri.localhost"), None)
    ) || (cfg!(debug_assertions) && url.origin().ascii_serialization() == "http://localhost:5173")
}

#[derive(Clone, Serialize)]
struct Local {
    base: String,
    key: String,
    root: String,
    files: String,
    launcher: String,
    tray: bool,
    #[cfg(target_os = "macos")]
    #[serde(rename = "imageText")]
    image_text: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    profile: Option<String>,
}

struct TrayLabels {
    actions: [MenuItem<tauri::Wry>; 4],
    capture: std::sync::Mutex<&'static str>,
    locale: std::sync::Mutex<String>,
}

#[tauri::command]
fn set_language(
    app: tauri::AppHandle,
    labels: tauri::State<'_, TrayLabels>,
    locale: String,
    tabs: Option<(bool, [String; 3])>,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    if let Some((shortcut, names)) = tabs {
        tab_menu::update(&app, shortcut, names).map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "macos"))]
    let _ = tabs;
    let [open, add, quit, capture] = match locale.as_str() {
        "ru" => [
            "Открыть Polka",
            "Быстро добавить",
            "Выйти",
            "Добавить в Polka",
        ],
        "es" => ["Abrir Polka", "Captura rápida", "Salir", "Añadir a Polka"],
        "pt-BR" => ["Abrir Polka", "Captura rápida", "Sair", "Adicionar à Polka"],
        "fr" => ["Ouvrir Polka", "Ajout rapide", "Quitter", "Ajouter à Polka"],
        "de" => [
            "Polka öffnen",
            "Schnell hinzufügen",
            "Beenden",
            "Zu Polka hinzufügen",
        ],
        "ja" => ["Polka を開く", "クイック追加", "終了", "Polka に追加"],
        "zh-CN" => ["打开 Polka", "快速添加", "退出", "添加到 Polka"],
        _ => ["Open Polka", "Quick capture", "Quit", "Add to Polka"],
    };
    let reference = reference::title(&locale);
    if let Some(window) = app.get_webview_window("reference") {
        window.set_title(reference).map_err(|e| e.to_string())?;
    }
    *labels.locale.lock().unwrap_or_else(|e| e.into_inner()) = locale;
    *labels.capture.lock().unwrap_or_else(|e| e.into_inner()) = capture;
    if let Some(window) = app.get_webview_window("capture") {
        window.set_title(capture).map_err(|e| e.to_string())?;
    }
    for (item, text) in labels.actions.iter().zip([open, add, reference, quit]) {
        item.set_text(text).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn bootstrap(window: tauri::WebviewWindow, state: tauri::State<'_, Local>) -> Local {
    let mut local = state.inner().clone();
    if window.label() == "reference" {
        local.root.clear();
        local.files.clear();
        local.launcher.clear();
        local.profile = None;
    }
    local
}

#[cfg(target_os = "macos")]
#[tauri::command]
async fn recognize_image(
    window: tauri::WebviewWindow,
    library: tauri::State<'_, polka_core::store::Shared>,
    generation: String,
    id: i64,
    original: String,
) -> Result<Vec<polka_core::screenshot_text::Word>, &'static str> {
    if !main_origin(window.label(), &window.url().map_err(|_| "unavailable")?) {
        return Err("unavailable");
    }
    // The viewer may overlap a background request. Decode one original at
    // a time and keep both the UI thread and the library writer free.
    static SLOT: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
    let permit = SLOT.acquire().await.map_err(|_| "unavailable")?;
    let db = library.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        polka_core::screenshot_text::recognize(&db, &generation, id, &original)
            .map_err(|_| "unavailable")
    })
    .await
    .map_err(|_| "unavailable")?
}

fn approve_extension(app: &tauri::AppHandle, code: &str) -> bool {
    let labels = app.state::<TrayLabels>();
    let locale = labels
        .locale
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    let question = match locale.as_str() {
        "ru" => "Разрешить расширению добавлять материалы в локальную библиотеку? Подтверди, только если код в расширении совпадает.",
        "de" => "Darf die Erweiterung Einträge zur lokalen Bibliothek hinzufügen? Nur bestätigen, wenn der Code in der Erweiterung übereinstimmt.",
        "es" => "¿Permitir que la extensión añada elementos a la biblioteca local? Confirma solo si el código coincide con el de la extensión.",
        "pt-BR" => "Permitir que a extensão adicione itens à biblioteca local? Confirme apenas se o código for igual ao da extensão.",
        "fr" => "Autoriser l’extension à ajouter des éléments à la bibliothèque locale ? Confirmez uniquement si le code correspond à celui de l’extension.",
        "ja" => "拡張機能がローカルライブラリに追加することを許可しますか？ 拡張機能のコードと一致する場合のみ許可してください。",
        "zh-CN" => "允许扩展程序向本地资料库添加内容吗？请仅在扩展程序中显示的代码与此处一致时确认。",
        _ => "Allow the extension to add items to your local library? Confirm only if this code matches the one in the extension.",
    };
    app.dialog()
        .message(format!("{question}\n\n{code}"))
        .title("Polka")
        .buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancel)
        .blocking_show()
}

fn reveal(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        let _ = w.emit("polka-refresh", ());
    }
}
#[tauri::command]
async fn quick(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(windows)]
    let session = app.state::<updates::windows::Session>();
    #[cfg(windows)]
    let _capture = session.capture_or_install()?;
    #[cfg(target_os = "macos")]
    capture_focus::remember(&app);
    if let Some(w) = app.get_webview_window("capture") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        let _ = w.emit("polka-focus", ());
        return Ok(());
    }
    let labels = app.state::<TrayLabels>();
    let title = *labels.capture.lock().unwrap_or_else(|e| e.into_inner());
    WebviewWindowBuilder::new(
        &app,
        "capture",
        WebviewUrl::App("index.html?capture=1".into()),
    )
    .title(title)
    .inner_size(530., 292.)
    .min_inner_size(370., 240.)
    .always_on_top(true)
    .skip_taskbar(true)
    .center()
    .focused(true)
    .disable_drag_drop_handler()
    .build()
    .map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
fn show_library(app: tauri::AppHandle) {
    reveal(&app)
}
#[tauri::command]
fn open_files_folder(
    app: tauri::AppHandle,
    library: tauri::State<'_, polka_core::store::Shared>,
) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    // The WebView cannot supply a path. Only open this library's media directory.
    let folder = library.root.join("files");
    if !folder.symlink_metadata().is_ok_and(|m| m.is_dir()) {
        return Err("Папка вложений недоступна".into());
    }
    app.opener()
        .open_path(folder.display().to_string(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn extension_folder(
    app: tauri::AppHandle,
    library: tauri::State<'_, polka_core::store::Shared>,
    reveal: bool,
) -> Result<String, String> {
    use tauri_plugin_opener::OpenerExt;
    let path = polka_core::extension::unpack(&library.root).map_err(|e| e.to_string())?;
    let path = path.canonicalize().map_err(|e| e.to_string())?;
    let path = path.to_string_lossy().to_string();
    #[cfg(target_os = "windows")]
    let path = path.trim_start_matches(r"\\?\").to_owned();
    if reveal {
        app.opener()
            .open_path(path.clone(), None::<String>)
            .map_err(|e| e.to_string())?;
    }
    Ok(path)
}
#[tauri::command]
async fn can_switch(app: tauri::AppHandle, reset_reference: Option<bool>) -> Result<bool, String> {
    if app.get_webview_window("capture").is_some() {
        return Ok(false);
    }
    if reset_reference.unwrap_or(false) {
        reference::reset(&app).await?;
    }
    Ok(true)
}
#[tauri::command]
fn quit(app: tauri::AppHandle) {
    app.exit(0)
}

// Large local exports never pass through the WebView's ArrayBuffer bridge.
#[tauri::command]
async fn export_local(
    app: tauri::AppHandle,
    library: tauri::State<'_, polka_core::store::Shared>,
    hash: String,
    name: String,
) -> Result<bool, String> {
    let db = library.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let suggested: String = name
            .chars()
            .filter(|c| !c.is_control() && !r#"<>:"/\|?*"#.contains(*c))
            .take(220)
            .collect();
        let Some(dest) = app
            .dialog()
            .file()
            .set_file_name(suggested)
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = dest.into_path().map_err(|e| e.to_string())?;
        let parent = path.parent().ok_or("Нет папки назначения")?;
        if parent
            .canonicalize()
            .map_err(|e| e.to_string())?
            .starts_with(db.root.canonicalize().map_err(|e| e.to_string())?)
        {
            return Err("Для копии выберите папку вне рабочей библиотеки".into());
        }
        let mut output = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
        if hash.is_empty() {
            let mut archive = polka_core::backup::backup(db).map_err(|e| e.to_string())?;
            std::io::copy(archive.as_file_mut(), output.as_file_mut())
                .map_err(|e| e.to_string())?;
        } else {
            let file = db.file(&hash).map_err(|e| e.to_string())?;
            let mut src = std::fs::File::open(file).map_err(|e| e.to_string())?;
            std::io::copy(&mut src, output.as_file_mut()).map_err(|e| e.to_string())?;
        }
        output.as_file_mut().sync_all().map_err(|e| e.to_string())?;
        output.persist(path).map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn download(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<bool, String> {
    use base64::Engine;
    use tauri::ipc::InvokeBody;
    let fname = request
        .headers()
        .get("x-name")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| base64::engine::general_purpose::STANDARD.decode(v).ok())
        .and_then(|b| String::from_utf8(b).ok())
        .unwrap_or("Polka.zip".to_owned());
    let fname: String = fname
        .chars()
        .filter(|c| !c.is_control() && !r#"<>:"/\|?*"#.contains(*c))
        .take(220)
        .collect();
    let data = match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        _ => return Err("Ожидался файл".into()),
    };
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(dest) = app
            .dialog()
            .file()
            .set_file_name(fname)
            .blocking_save_file()
        {
            let p = dest.into_path().map_err(|e| e.to_string())?;
            std::fs::write(p, data).map_err(|e| e.to_string())?;
            Ok(true)
        } else {
            Ok(false)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

fn main() {
    if std::env::args_os().nth(1).is_some_and(|s| s == "--mcp") {
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .expect("MCP runtime");
        let result = runtime.block_on(polka_core::agents::serve_stdio());
        runtime.shutdown_timeout(std::time::Duration::from_secs(1));
        if let Err(e) = result {
            eprintln!("Polka MCP · {e}");
            std::process::exit(1);
        }
        return;
    }
    let context = tauri::generate_context!();
    #[cfg(windows)]
    if !windows_instance::allow_launch(&context.config().identifier) {
        return;
    }
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(tab_menu::create);
    let result = builder
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            reveal(app)
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .with_denylist(&["capture", "reference"])
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            bootstrap,
            set_language,
            updates::check_update,
            updates::download_update,
            #[cfg(windows)]
            updates::windows::install_update,
            quick,
            reference::reference,
            #[cfg(target_os = "macos")]
            reference::shortcut::reference_shortcut,
            reference::reference_state,
            reference::reference_select,
            reference::reference_present,
            reference::reference_opacity,
            reference::reference_hide,
            show_library,
            can_switch,
            folder_commands::sync_folder,
            share_commands::share_export_folder,
            share_commands::share_inspect_folder,
            share_commands::share_import_folder,
            snapshot_commands::snapshots,
            #[cfg(target_os = "macos")]
            recognize_image,
            open_files_folder,
            extension_folder,
            quit,
            export_local,
            download
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.manage(capture_focus::Origin::default());
            #[cfg(windows)]
            app.manage(updates::windows::Session::default());
            let lib = Library::open(default_dir())?;
            app.manage(lib.clone());
            app.manage(reference::Panel::default());
            let backups = polka_core::snapshots::Manager::desktop(lib.clone());
            app.manage(backups.clone());
            tauri::async_runtime::spawn(backups.watch());
            folder_commands::watch_hidden(app.handle().clone(), lib.clone());
            let port = pairing::desktop_port(std::env::var("POLKA_PORT").ok().as_deref());
            let socket =
                match port.and_then(|port| tauri::async_runtime::block_on(pairing::listen(port))) {
                    Ok(socket) => socket,
                    Err(err) => {
                        let handle = app.handle().clone();
                        app.dialog()
                            .message(err.to_string())
                            .title("Polka")
                            .show(move |_| handle.exit(1));
                        return Ok(());
                    }
                };
            let show = MenuItem::with_id(app, "show", "Открыть Polka", true, None::<&str>)?;
            let insert = MenuItem::with_id(app, "quick", "Быстро добавить", true, None::<&str>)?;
            let reference =
                MenuItem::with_id(app, "reference", reference::title("ru"), true, None::<&str>)?;
            let exit = MenuItem::with_id(app, "exit", "Выйти", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &insert, &reference, &exit])?;
            app.manage(TrayLabels {
                actions: [show, insert, reference, exit],
                capture: std::sync::Mutex::new("Добавить в Polka"),
                locale: std::sync::Mutex::new(String::new()),
            });
            let tray = TrayIconBuilder::new()
                .tooltip("Polka")
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => reveal(app),
                    "quick" => {
                        let a = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = quick(a).await;
                        });
                    }
                    "reference" => {
                        let app = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = reference::toggle(&app, None).await;
                        });
                    }
                    "exit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        reveal(tray.app_handle())
                    }
                })
                .build(app);
            app.manage(Local {
                base: format!("http://{}", socket.local_addr()?),
                key: lib.key.clone(),
                root: std::path::absolute(&lib.root)?.display().to_string(),
                files: std::path::absolute(lib.root.join("files"))?
                    .display()
                    .to_string(),
                launcher: std::env::current_exe()?.display().to_string(),
                tray: tray.is_ok(),
                #[cfg(target_os = "macos")]
                image_text: polka_core::screenshot_text::available(),
                profile: if std::env::var_os("POLKA_DATA").is_some() {
                    Some(std::path::absolute(&lib.root)?.display().to_string())
                } else {
                    None
                },
            });
            let desktop = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let _ = pairing::serve(socket, lib, move |code| approve_extension(&desktop, code))
                    .await;
            });
            if let Some(w) = app.get_webview_window("main") {
                #[cfg(target_os = "macos")]
                {
                    unsafe extern "C" {
                        fn polka_watch_main_fullscreen(handle: *mut std::ffi::c_void);
                    }
                    // SAFETY: setup runs on AppKit's main thread with the live main window.
                    unsafe { polka_watch_main_fullscreen(w.ns_window()?) };
                }
                if tray.is_ok() {
                    let win = w.clone();
                    w.on_window_event(move |event| {
                        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                            api.prevent_close();
                            let _ = win.emit("polka-pause", ());
                            let _ = win.hide();
                        }
                    });
                } else {
                    // A hidden auxiliary window must not keep a tray-less process alive.
                    let handle = app.handle().clone();
                    w.on_window_event(move |event| {
                        if matches!(event, tauri::WindowEvent::Destroyed) {
                            let app = handle.clone();
                            tauri::async_runtime::spawn(async move {
                                reference::shutdown(&app).await;
                            });
                        }
                    });
                }
                w.show()?;
            }
            Ok(())
        })
        .build(context)
        .map(|app| {
            app.run(|handle, event| {
                #[cfg(target_os = "macos")]
                if let tauri::RunEvent::WindowEvent {
                    label,
                    event: tauri::WindowEvent::CloseRequested { .. },
                    ..
                } = &event
                {
                    if label == "capture" {
                        capture_focus::restore(handle);
                    }
                }
                if matches!(event, tauri::RunEvent::Exit) {
                    if let Some(lib) = handle.try_state::<polka_core::store::Shared>() {
                        folder_commands::finish(lib.inner().clone());
                    }
                }
            });
        });
    if let Err(err) = result {
        eprintln!("Не удалось открыть Polka: {err}");
        #[cfg(target_os = "windows")]
        unsafe {
            #[link(name = "user32")]
            extern "system" {
                fn MessageBoxW(hwnd: usize, text: *const u16, title: *const u16, flags: u32)
                    -> i32;
            }
            let text:Vec<u16>=format!("Не удалось открыть Polka.\n{err}\nЗакройте другой экземпляр сервера или откройте его сайт.").encode_utf16().chain([0]).collect();
            let title: Vec<u16> = "Polka".encode_utf16().chain([0]).collect();
            MessageBoxW(0, text.as_ptr(), title.as_ptr(), 0x10);
        }
    }
}
