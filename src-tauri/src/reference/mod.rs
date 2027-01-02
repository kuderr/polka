//! A single, session-only reference panel. No library data or paths enter
//! the native window protocol. The panel verifies each pin on its connection.
mod platform;
#[cfg(target_os = "macos")]
pub mod shortcut;

use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const LABEL: &str = "reference";

pub fn title(locale: &str) -> &'static str {
    match locale {
        "ru" => "Окно референса",
        "es" => "Ventana de referencia",
        "pt-BR" => "Janela de referência",
        "fr" => "Fenêtre de référence",
        "de" => "Referenzfenster",
        "ja" => "参照ウィンドウ",
        "zh-CN" => "参考窗口",
        _ => "Reference window",
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Board,
    Item,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Member {
    node: String,
    item: u64,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Pin {
    kind: Kind,
    id: u64,
    generation: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    member: Option<Member>,
}

fn validate(pin: &Option<Pin>) -> Result<(), String> {
    if let Some(pin) = pin {
        if pin.id == 0
            || pin.generation.is_empty()
            || pin.generation.len() > 256
            || pin.member.as_ref().is_some_and(|m| {
                !matches!(pin.kind, Kind::Board)
                    || m.item == 0
                    || m.node.is_empty()
                    || m.node.len() > 512
            })
        {
            return Err("Invalid pin".into());
        }
    }
    Ok(())
}

#[derive(Clone, Default, Serialize)]
pub struct Request {
    sequence: u64,
    visible: bool,
    pin: Option<Pin>,
}

impl Request {
    fn change(&mut self, action: Action) {
        self.sequence += 1;
        match action {
            Action::Toggle(None) => self.visible = !self.visible,
            Action::Toggle(Some(pin)) => {
                self.pin = Some(pin);
                self.visible = true;
            }
            Action::Hide => self.visible = false,
            Action::Reset => {
                self.pin = None;
                self.visible = false;
            }
        }
    }

    fn select(&mut self, sequence: u64, pin: Option<Pin>) {
        if self.accepts(sequence) {
            self.pin = pin;
        }
    }

    fn accepts(&self, sequence: u64) -> bool {
        self.visible && self.sequence == sequence
    }
}

enum Action {
    Toggle(Option<Pin>),
    Hide,
    Reset,
}

#[derive(Default)]
pub struct Panel {
    // Creating a WebView can wait for the UI thread, so never hold a
    // synchronous lock across creation or wait for it in a window callback.
    queue: tokio::sync::Mutex<()>,
    request: Mutex<Request>,
    origin: Mutex<Option<platform::Origin>>,
}

fn require_panel(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == LABEL && window.url().is_ok_and(|url| super::bundled_origin(&url)) {
        return Ok(());
    }
    Err("Invalid window".into())
}

fn create(app: &AppHandle) -> Result<WebviewWindow, String> {
    let labels = app.state::<super::TrayLabels>();
    let title = title(&labels.locale.lock().unwrap_or_else(|e| e.into_inner()));
    let window =
        WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html?reference=1".into()))
            .title(title)
            .inner_size(540., 424.)
            .min_inner_size(320., 236.)
            .minimizable(false)
            .maximizable(false)
            .always_on_top(true)
            .visible_on_all_workspaces(true)
            .skip_taskbar(true)
            .center()
            .visible(false)
            .focused(false)
            // A hidden WebView still needs to receive the next reveal.
            .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Throttle)
            .on_navigation(|url| super::bundled_origin(url) && url.query() == Some("reference=1"))
            .disable_drag_drop_handler()
            .build()
            .map_err(|e| e.to_string())?;
    let handle = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Focused(false)) {
            // If another app takes focus, a later pointer click must not
            // restore a stale editor from the original picker invocation.
            handle
                .state::<Panel>()
                .origin
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .take();
        }
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let app = handle.clone();
            tauri::async_runtime::spawn(async move {
                let _ = dispatch(&app, Action::Hide).await;
            });
        }
    });
    Ok(window)
}

async fn on_main(
    window: WebviewWindow,
    task: impl FnOnce(&WebviewWindow) -> Result<(), String> + Send + 'static,
) -> Result<(), String> {
    let (sender, receiver) = tokio::sync::oneshot::channel();
    window
        .app_handle()
        .clone()
        .run_on_main_thread(move || {
            let _ = sender.send(task(&window));
        })
        .map_err(|e| e.to_string())?;
    receiver.await.map_err(|e| e.to_string())?
}

async fn dispatch(app: &AppHandle, action: Action) -> Result<(), String> {
    let panel = app.state::<Panel>();
    let _guard = panel.queue.lock().await;
    let window = match app.get_webview_window(LABEL) {
        Some(window) => window,
        None if matches!(action, Action::Toggle(_)) => create(app)?,
        None => return Ok(()),
    };
    let next = {
        let mut state = panel.request.lock().unwrap_or_else(|e| e.into_inner());
        state.change(action);
        state.clone()
    };
    if !next.visible {
        on_main(window.clone(), |window| {
            let panel = window.state::<Panel>();
            let origin = panel
                .origin
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .take();
            platform::hide(window, origin)
        })
        .await?;
    }
    // A window still loading can miss this event. It reads the same
    // request after subscribing and ignores any older reply.
    window
        .emit_to(LABEL, "polka-reference", next)
        .map_err(|e| e.to_string())
}

pub async fn toggle(app: &AppHandle, pin: Option<Pin>) -> Result<(), String> {
    validate(&pin)?;
    dispatch(app, Action::Toggle(pin)).await
}

// A tray-less main window is gone. Discard only the auxiliary panel,
// serialized with any in-flight creation. Quick capture may still be open.
pub async fn shutdown(app: &AppHandle) {
    let panel = app.state::<Panel>();
    let _guard = panel.queue.lock().await;
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.destroy();
    }
}

pub async fn reset(app: &AppHandle) -> Result<(), String> {
    dispatch(app, Action::Reset).await
}

#[tauri::command]
pub async fn reference(window: WebviewWindow, pin: Option<Pin>) -> Result<(), String> {
    if !window
        .url()
        .is_ok_and(|url| super::main_origin(window.label(), &url))
    {
        return Err("Invalid window".into());
    }
    toggle(window.app_handle(), pin).await
}

#[tauri::command]
pub fn reference_state(
    window: WebviewWindow,
    state: tauri::State<'_, Panel>,
) -> Result<Request, String> {
    require_panel(&window)?;
    Ok(state
        .request
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone())
}

// Keep the panel's own selection across a hidden or reloaded WebView.
// A reply from the previous library or an older pin must not replace it.
#[tauri::command]
pub fn reference_select(
    window: WebviewWindow,
    state: tauri::State<'_, Panel>,
    sequence: u64,
    pin: Option<Pin>,
) -> Result<(), String> {
    require_panel(&window)?;
    validate(&pin)?;
    state
        .request
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .select(sequence, pin);
    Ok(())
}

#[tauri::command]
pub async fn reference_hide(window: WebviewWindow, reset: Option<bool>) -> Result<(), String> {
    require_panel(&window)?;
    dispatch(
        window.app_handle(),
        if reset.unwrap_or(false) {
            Action::Reset
        } else {
            Action::Hide
        },
    )
    .await
}

// Reveal only after the WebView has replaced its old contents. A late
// reply from a hidden window must never steal focus from an editor.
#[tauri::command]
pub async fn reference_present(
    window: WebviewWindow,
    sequence: u64,
    picker: bool,
    opacity: u8,
) -> Result<(), String> {
    require_panel(&window)?;
    on_main(window, move |window| {
        let panel = window.state::<Panel>();
        if !panel
            .request
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .accepts(sequence)
        {
            return Ok(());
        }
        recover_position(window);
        let origin = platform::show(window, picker)?;
        *panel.origin.lock().unwrap_or_else(|e| e.into_inner()) = origin;
        platform::opacity(window, opacity.clamp(35, 100))
    })
    .await
}

#[tauri::command]
pub async fn reference_opacity(window: WebviewWindow, opacity: u8) -> Result<(), String> {
    require_panel(&window)?;
    on_main(window, move |window| {
        platform::opacity(window, opacity.clamp(35, 100))
    })
    .await
}

// Keep enough of the native title bar on one work area to drag it back.
// Physical pixels and signed origins matter on mixed-scale displays.
fn reachable(x: i32, y: i32, width: u32, area: &tauri::PhysicalRect<i32, u32>, scale: f64) -> bool {
    let right = i64::from(area.position.x) + i64::from(area.size.width);
    let bottom = i64::from(area.position.y) + i64::from(area.size.height);
    let overlap = right.min(i64::from(x) + i64::from(width)) - i64::from(x.max(area.position.x));
    overlap >= (96. * scale) as i64
        && y >= area.position.y
        && i64::from(y) + (18. * scale) as i64 <= bottom
}

fn recover_position(window: &WebviewWindow) {
    let (Ok(position), Ok(size), Ok(monitors)) = (
        window.outer_position(),
        window.outer_size(),
        window.available_monitors(),
    ) else {
        return;
    };
    if monitors.is_empty()
        || monitors.iter().any(|monitor| {
            reachable(
                position.x,
                position.y,
                size.width,
                monitor.work_area(),
                monitor.scale_factor(),
            )
        })
    {
        return;
    }
    if let Ok(Some(monitor)) = window.primary_monitor() {
        let area = monitor.work_area();
        let width = size.width.min(area.size.width);
        let height = size.height.min(area.size.height);
        if width < size.width || height < size.height {
            let _ = window.set_size(tauri::PhysicalSize::new(
                width.saturating_sub(32),
                height.saturating_sub(64),
            ));
        }
        let _ = window.set_position(tauri::PhysicalPosition::new(
            area.position.x + ((area.size.width - width) / 2) as i32,
            area.position.y + ((area.size.height - height) / 2) as i32,
        ));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_reference_request_supersedes_stale_opens_and_native_close() {
        let mut state = Request::default();
        state.change(Action::Toggle(None));
        assert!(state.visible && state.pin.is_none());
        let first = state.sequence;
        for kind in [Kind::Board, Kind::Item] {
            state.change(Action::Toggle(Some(Pin {
                id: 2,
                generation: "g".into(),
                kind,
                member: None,
            })));
            assert!(state.visible && state.pin.is_some() && !state.accepts(first));
        }
        let previous = state.sequence;
        state.change(Action::Hide);
        assert!(!state.accepts(previous) && state.pin.is_some());
        state.change(Action::Toggle(None));
        assert!(state.accepts(state.sequence) && state.pin.is_some());
        state.change(Action::Toggle(None));
        assert!(!state.visible);
        state.change(Action::Reset);
        assert!(!state.visible && state.pin.is_none());
    }

    #[test]
    fn cold_start_keeps_pin_when_hidden_before_subscription_and_reloads_selection() {
        let mut state = Request::default();
        let item = |id| {
            Some(Pin {
                kind: Kind::Item,
                id,
                generation: "g".into(),
                member: None,
            })
        };
        state.change(Action::Toggle(item(1)));
        let first = state.sequence;
        state.change(Action::Toggle(None));
        assert!(!state.visible && state.pin.as_ref().unwrap().id == 1);
        state.change(Action::Toggle(None));
        assert!(state.visible && state.pin.as_ref().unwrap().id == 1);
        state.select(state.sequence, item(2));
        state.select(first, item(1));
        assert_eq!(state.pin.as_ref().unwrap().id, 2);
        let sequence = state.sequence;
        state.change(Action::Reset);
        state.select(sequence, item(3));
        assert!(state.pin.is_none());
    }

    #[test]
    fn mixed_scale_title_bar_recovers_after_a_monitor_disappears() {
        let left = tauri::PhysicalRect {
            position: tauri::PhysicalPosition::new(-2560, -180),
            size: tauri::PhysicalSize::new(2560, 1440),
        };
        let primary = tauri::PhysicalRect {
            position: tauri::PhysicalPosition::new(0, 60),
            size: tauri::PhysicalSize::new(3024, 1900),
        };
        assert!(reachable(-500, 60, 920, &left, 1.));
        assert!(reachable(-500, 60, 920, &primary, 2.));
        assert!(reachable(-725, -30, 600, &left, 1.));
        assert!(!reachable(-725, -30, 600, &primary, 2.));
        assert!(!reachable(-570, 210, 600, &primary, 2.));
        assert!(!reachable(900, 0, 600, &primary, 2.));
        assert!(!reachable(900, 1940, 600, &primary, 2.));
    }
}
