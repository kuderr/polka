//! AppKit handles menu key equivalents before WKWebView. Route them to the
//! focused Polka window once, preserving the app's normal window-close path.
use objc2::MainThreadMarker;
use objc2_app_kit::{NSApplication, NSEventModifierFlags, NSEventType};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu, WINDOW_SUBMENU_ID},
    AppHandle, Emitter, Manager, Wry,
};

struct Commands {
    file: Submenu<Wry>,
    close: MenuItem<Wry>,
    reopen: MenuItem<Wry>,
}

pub fn create(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::default(app)?;
    let new = MenuItem::with_id(app, "tab-new", "New Tab", true, None::<&str>)?;
    let close = MenuItem::with_id(app, "tab-close", "Close Tab", true, Some("Cmd+W"))?;
    let reopen = MenuItem::with_id(
        app,
        "tab-restore",
        "Reopen Closed Tab",
        true,
        Some("Cmd+Shift+T"),
    )?;
    // The default menu registers Cmd+W twice, under File and Window.
    // Keep an explicit Close Window action without a competing accelerator.
    // Muda keeps mnemonic markers on an unattached template only.
    let original = PredefinedMenuItem::close_window(app, None)?
        .text()?
        .replace('&', "");
    for entry in menu.items()? {
        let Some(submenu) = entry.as_submenu() else {
            continue;
        };
        for item in submenu.items()? {
            let Some(predefined) = item.as_predefined_menuitem() else {
                continue;
            };
            if predefined.text()?.replace('&', "") != original {
                continue;
            }
            submenu.remove(predefined)?;
            if submenu.id().as_ref() == WINDOW_SUBMENU_ID {
                submenu.append(&MenuItem::with_id(
                    app,
                    "window-close",
                    &original,
                    true,
                    None::<&str>,
                )?)?;
            } else {
                submenu.append_items(&[&new, &close, &reopen])?;
                app.manage(Commands {
                    file: submenu.clone(),
                    close: close.clone(),
                    reopen: reopen.clone(),
                });
            }
        }
    }
    app.on_menu_event(|app, event| {
        let action = match event.id.as_ref() {
            "tab-new" => "new",
            "tab-close" => "close",
            "tab-restore" => "restore",
            "window-close" => "window",
            _ => return,
        };
        if let Some(main) = MainThreadMarker::new() {
            if NSApplication::sharedApplication(main)
                .currentEvent()
                .is_some_and(|e| e.r#type() == NSEventType::KeyDown && e.isARepeat())
            {
                return;
            }
        }
        let Some(window) = app
            .webview_windows()
            .into_values()
            .find(|win| win.is_focused().unwrap_or(false))
        else {
            return;
        };
        if window.label() == "main" && action != "window" {
            let _ = window.emit_to("main", "polka-tab-command", action);
        } else if action == "close" || action == "window" {
            let _ = window.close();
        }
    });
    Ok(menu)
}

pub fn update(app: &AppHandle, shortcut: bool, names: [String; 3]) -> tauri::Result<()> {
    if let Some(commands) = app.try_state::<Commands>() {
        let [new, close, reopen] = names;
        commands.close.set_text(close)?;
        commands.reopen.set_text(reopen)?;
        // With Muda 0.22, setting an accelerator to None leaves AppKit's
        // previous key equivalent installed. Replace the row on remap.
        let item = MenuItem::with_id(app, "tab-new", new, true, shortcut.then_some("Cmd+T"))?;
        if let Some(old) = commands.file.get("tab-new") {
            commands.file.remove(&old)?;
        }
        commands.file.prepend(&item)?;
        // AppKit matches the shifted letter in charactersIgnoringModifiers.
        // Muda installs a lowercase "t" for both key equivalents. Without
        // this fix ⇧⌘T misses the Restore command in NSMenu.
        app.run_on_main_thread(|| {
            let Some(main) = MainThreadMarker::new() else {
                return;
            };
            let Some(menu) = NSApplication::sharedApplication(main).mainMenu() else {
                return;
            };
            for top in menu.itemArray().iter() {
                let Some(submenu) = top.submenu() else {
                    continue;
                };
                for row in submenu.itemArray().iter() {
                    let key = row.keyEquivalent();
                    if key.to_string() == "t"
                        && row.keyEquivalentModifierMask()
                            == (NSEventModifierFlags::Command | NSEventModifierFlags::Shift)
                    {
                        row.setKeyEquivalent(&key.uppercaseString());
                    }
                }
            }
        })?;
    }
    Ok(())
}
