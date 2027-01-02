//! Tauri's ordinary show() makes the window key on macOS and activates
//! restored windows on Windows. These methods run only on the UI thread.
use tauri::WebviewWindow;

#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use objc2::rc::Retained;
    use objc2_app_kit::{
        NSApplicationActivationOptions, NSRunningApplication, NSWindow, NSWindowCollectionBehavior,
        NSWorkspace,
    };

    pub type Origin = Retained<NSRunningApplication>;

    fn native(window: &WebviewWindow) -> Result<&NSWindow, String> {
        let handle = window.ns_window().map_err(|e| e.to_string())?;
        // SAFETY: Tauri owns this NSWindow for the lifetime of the UI-thread
        // callback. We use its borrowed pointer only before returning to Tao.
        unsafe { handle.cast::<NSWindow>().as_ref() }.ok_or_else(|| "No reference window".into())
    }

    pub fn show(window: &WebviewWindow, picker: bool) -> Result<Option<Origin>, String> {
        let panel = native(window)?;
        if !panel.isVisible() {
            panel.setCollectionBehavior(
                panel.collectionBehavior()
                    | NSWindowCollectionBehavior::CanJoinAllSpaces
                    | NSWindowCollectionBehavior::FullScreenAuxiliary,
            );
            panel.orderFrontRegardless();
        }
        if !picker {
            return Ok(None);
        }
        let previous = NSWorkspace::sharedWorkspace()
            .frontmostApplication()
            .filter(|app| *app != NSRunningApplication::currentApplication());
        window.set_focus().map_err(|e| e.to_string())?;
        Ok(previous)
    }

    pub fn hide(window: &WebviewWindow, origin: Option<Origin>) -> Result<(), String> {
        let panel = native(window)?;
        if let Some(previous) = origin {
            if panel.isKeyWindow()
                && NSRunningApplication::currentApplication().isActive()
                && !previous.isTerminated()
                && !previous.isHidden()
            {
                previous.activateWithOptions(NSApplicationActivationOptions::empty());
            }
        }
        panel.orderOut(None);
        Ok(())
    }

    pub fn opacity(window: &WebviewWindow, percent: u8) -> Result<(), String> {
        native(window)?.setAlphaValue(f64::from(percent) / 100.);
        Ok(())
    }
}

#[cfg(windows)]
mod win {
    use super::*;
    use windows_sys::Win32::{Foundation::HWND, UI::WindowsAndMessaging::*};

    pub type Origin = (usize, u32);

    fn hwnd(window: &WebviewWindow) -> Result<HWND, String> {
        window
            .hwnd()
            .map(|handle| handle.0)
            .map_err(|e| e.to_string())
    }

    pub fn show(window: &WebviewWindow, picker: bool) -> Result<Option<Origin>, String> {
        let panel = hwnd(window)?;
        // SAFETY: Tauri's live HWND and the foreground HWND are queried on
        // the UI thread. Only the explicit picker may request activation.
        unsafe {
            if IsWindowVisible(panel) == 0 || IsIconic(panel) != 0 {
                ShowWindow(panel, SW_SHOWNOACTIVATE);
            }
            if !picker {
                return Ok(None);
            }
            let previous = GetForegroundWindow();
            let mut pid = 0;
            GetWindowThreadProcessId(previous, &mut pid);
            let activated = SetForegroundWindow(panel) != 0;
            Ok((activated && previous != panel && pid != 0).then_some((previous as usize, pid)))
        }
    }

    pub fn hide(window: &WebviewWindow, origin: Option<Origin>) -> Result<(), String> {
        let panel = hwnd(window)?;
        // SAFETY: Verify that the previous window still belongs to the same
        // process and never redirect focus after another app has taken it.
        unsafe {
            if let Some((previous, saved_pid)) = origin {
                let previous = previous as HWND;
                let mut pid = 0;
                GetWindowThreadProcessId(previous, &mut pid);
                if pid == saved_pid
                    && GetForegroundWindow() == panel
                    && IsWindowVisible(previous) != 0
                    && IsIconic(previous) == 0
                {
                    SetForegroundWindow(previous);
                }
            }
            ShowWindow(panel, SW_HIDE);
        }
        Ok(())
    }

    pub fn opacity(window: &WebviewWindow, percent: u8) -> Result<(), String> {
        let panel = hwnd(window)?;
        // SAFETY: Only add the alpha style on the panel's own HWND.
        unsafe {
            let style = GetWindowLongW(panel, GWL_EXSTYLE);
            if style & WS_EX_LAYERED as i32 == 0 {
                if percent == 100 {
                    return Ok(());
                }
                SetWindowLongW(panel, GWL_EXSTYLE, style | WS_EX_LAYERED as i32);
            }
            if SetLayeredWindowAttributes(
                panel,
                0,
                (u16::from(percent) * 255 / 100) as u8,
                LWA_ALPHA,
            ) == 0
            {
                return Err(std::io::Error::last_os_error().to_string());
            }
        }
        Ok(())
    }
}

#[cfg(target_os = "linux")]
mod linux {
    use super::*;
    use gtk::prelude::{GtkWindowExt, WidgetExt};

    pub type Origin = ();

    pub fn show(window: &WebviewWindow, picker: bool) -> Result<Option<Origin>, String> {
        let panel = window.gtk_window().map_err(|e| e.to_string())?;
        panel.set_focus_on_map(false);
        panel.show_all();
        if picker {
            panel.present();
        }
        Ok(None)
    }

    pub fn hide(window: &WebviewWindow, _: Option<Origin>) -> Result<(), String> {
        window.hide().map_err(|e| e.to_string())
    }

    pub fn opacity(window: &WebviewWindow, percent: u8) -> Result<(), String> {
        window
            .gtk_window()
            .map_err(|e| e.to_string())?
            .set_opacity(f64::from(percent) / 100.);
        Ok(())
    }
}

#[cfg(target_os = "linux")]
pub use linux::*;
#[cfg(target_os = "macos")]
pub use mac::*;
#[cfg(windows)]
pub use win::*;
