//! Closing the key window normally promotes Polka's main window on macOS.
//! Return to the app that invoked quick capture while we still own focus.
use objc2::rc::Retained;
use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication, NSWorkspace};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

#[derive(Default)]
pub struct Origin(Mutex<Option<Retained<NSRunningApplication>>>);

fn capture_focused(app: &AppHandle) -> bool {
    app.get_webview_window("capture")
        .is_some_and(|window| window.is_focused().unwrap_or(false))
}

pub fn remember(app: &AppHandle) {
    // Repeating the shortcut in the same draft must keep its original target.
    if capture_focused(app) {
        return;
    }
    let previous = NSWorkspace::sharedWorkspace()
        .frontmostApplication()
        .filter(|app| *app != NSRunningApplication::currentApplication());
    *app.state::<Origin>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = previous;
}

pub fn restore(app: &AppHandle) {
    let previous = app
        .state::<Origin>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take();
    if let Some(previous) = previous {
        // A slow save may finish after the user has moved on to another window.
        if capture_focused(app)
            && NSRunningApplication::currentApplication().isActive()
            && !previous.isTerminated()
            && !previous.isHidden()
        {
            previous.activateWithOptions(NSApplicationActivationOptions::empty());
        }
    }
}
