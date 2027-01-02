//! Check each requested reference shortcut. Keep the system shortcut
//! list and Carbon handles inside the desktop process.
use core_foundation::{
    array::{CFArray, CFArrayRef},
    base::{CFType, TCFType},
    boolean::CFBoolean,
    dictionary::CFDictionary,
    number::CFNumber,
    string::CFString,
};
use core_graphics::event::KeyCode;
use std::{ffi::c_void, ptr};
use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut};

const EXCLUSIVE: u32 = 1;
const HOT_KEY_EXISTS: i32 = -9878;
type Symbols = CFArray<CFDictionary<CFString, CFType>>;
type Handle = *mut c_void;

#[repr(C)]
struct HotKeyId {
    signature: u32,
    id: u32,
}

#[link(name = "Carbon", kind = "framework")]
extern "C" {
    fn CopySymbolicHotKeys(keys: *mut CFArrayRef) -> i32;
    fn GetApplicationEventTarget() -> Handle;
    fn RegisterEventHotKey(
        code: u32,
        modifiers: u32,
        id: HotKeyId,
        target: Handle,
        options: u32,
        key: *mut Handle,
    ) -> i32;
    fn UnregisterEventHotKey(key: Handle) -> i32;
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct Chord {
    code: u32,
    modifiers: u32,
}

// Parse the same string passed to the plugin. Carbon expects the physical
// ANSI key position even when the current input source is not Latin.
fn chord(key: &str) -> Result<Chord, ()> {
    let shortcut: Shortcut = key.parse().map_err(|_| ())?;
    let code = match shortcut.key {
        Code::KeyA => KeyCode::ANSI_A,
        Code::KeyB => KeyCode::ANSI_B,
        Code::KeyC => KeyCode::ANSI_C,
        Code::KeyD => KeyCode::ANSI_D,
        Code::KeyE => KeyCode::ANSI_E,
        Code::KeyF => KeyCode::ANSI_F,
        Code::KeyG => KeyCode::ANSI_G,
        Code::KeyH => KeyCode::ANSI_H,
        Code::KeyI => KeyCode::ANSI_I,
        Code::KeyJ => KeyCode::ANSI_J,
        Code::KeyK => KeyCode::ANSI_K,
        Code::KeyL => KeyCode::ANSI_L,
        Code::KeyM => KeyCode::ANSI_M,
        Code::KeyN => KeyCode::ANSI_N,
        Code::KeyO => KeyCode::ANSI_O,
        Code::KeyP => KeyCode::ANSI_P,
        Code::KeyQ => KeyCode::ANSI_Q,
        Code::KeyR => KeyCode::ANSI_R,
        Code::KeyS => KeyCode::ANSI_S,
        Code::KeyT => KeyCode::ANSI_T,
        Code::KeyU => KeyCode::ANSI_U,
        Code::KeyV => KeyCode::ANSI_V,
        Code::KeyW => KeyCode::ANSI_W,
        Code::KeyX => KeyCode::ANSI_X,
        Code::KeyY => KeyCode::ANSI_Y,
        Code::KeyZ => KeyCode::ANSI_Z,
        Code::Digit0 => KeyCode::ANSI_0,
        Code::Digit1 => KeyCode::ANSI_1,
        Code::Digit2 => KeyCode::ANSI_2,
        Code::Digit3 => KeyCode::ANSI_3,
        Code::Digit4 => KeyCode::ANSI_4,
        Code::Digit5 => KeyCode::ANSI_5,
        Code::Digit6 => KeyCode::ANSI_6,
        Code::Digit7 => KeyCode::ANSI_7,
        Code::Digit8 => KeyCode::ANSI_8,
        Code::Digit9 => KeyCode::ANSI_9,
        Code::Backquote => KeyCode::ANSI_GRAVE,
        Code::Backslash => KeyCode::ANSI_BACKSLASH,
        Code::BracketLeft => KeyCode::ANSI_LEFT_BRACKET,
        Code::BracketRight => KeyCode::ANSI_RIGHT_BRACKET,
        Code::Comma => KeyCode::ANSI_COMMA,
        Code::Equal => KeyCode::ANSI_EQUAL,
        Code::Minus => KeyCode::ANSI_MINUS,
        Code::Period => KeyCode::ANSI_PERIOD,
        Code::Quote => KeyCode::ANSI_QUOTE,
        Code::Semicolon => KeyCode::ANSI_SEMICOLON,
        Code::Slash => KeyCode::ANSI_SLASH,
        Code::Delete => KeyCode::FORWARD_DELETE,
        Code::Enter => KeyCode::RETURN,
        Code::Space => KeyCode::SPACE,
        Code::F1 => KeyCode::F1,
        Code::F2 => KeyCode::F2,
        Code::F3 => KeyCode::F3,
        Code::F4 => KeyCode::F4,
        Code::F5 => KeyCode::F5,
        Code::F6 => KeyCode::F6,
        Code::F7 => KeyCode::F7,
        Code::F8 => KeyCode::F8,
        Code::F9 => KeyCode::F9,
        Code::F10 => KeyCode::F10,
        Code::F11 => KeyCode::F11,
        Code::F12 => KeyCode::F12,
        Code::F13 => KeyCode::F13,
        Code::F14 => KeyCode::F14,
        Code::F15 => KeyCode::F15,
        Code::F16 => KeyCode::F16,
        Code::F17 => KeyCode::F17,
        Code::F18 => KeyCode::F18,
        Code::F19 => KeyCode::F19,
        Code::F20 => KeyCode::F20,
        _ => return Err(()),
    };
    // Carbon Events.h uses different bits from NSEvent and keyboard-types.
    let mut modifiers = 0u32;
    if shortcut.mods.intersects(Modifiers::SUPER | Modifiers::META) {
        modifiers |= 1 << 8;
    }
    if shortcut.mods.contains(Modifiers::SHIFT) {
        modifiers |= 1 << 9;
    }
    if shortcut.mods.contains(Modifiers::ALT) {
        modifiers |= 1 << 11;
    }
    if shortcut.mods.contains(Modifiers::CONTROL) {
        modifiers |= 1 << 12;
    }
    // Never try to reserve plain typing or single-modifier editing keys.
    if modifiers.count_ones() < 2
        && !(modifiers == 0
            && matches!(
                shortcut.key,
                Code::F13
                    | Code::F14
                    | Code::F15
                    | Code::F16
                    | Code::F17
                    | Code::F18
                    | Code::F19
                    | Code::F20
            ))
    {
        return Err(());
    }
    Ok(Chord {
        code: code.into(),
        modifiers,
    })
}

fn system_uses(symbols: &Symbols, requested: Chord) -> bool {
    let code = CFString::new("kHISymbolicHotKeyCode");
    let modifiers = CFString::new("kHISymbolicHotKeyModifiers");
    let enabled = CFString::new("kHISymbolicHotKeyEnabled");
    symbols.iter().any(|entry| {
        let number = |name: &CFString| entry.find(name)?.downcast::<CFNumber>()?.to_i64();
        number(&code) == Some(requested.code.into())
            && number(&modifiers) == Some(requested.modifiers.into())
            && entry
                .find(&enabled)
                .and_then(|v| v.downcast::<CFBoolean>())
                .is_some_and(bool::from)
    })
}

fn check(
    symbols: &Symbols,
    requested: Chord,
    reserve: impl FnOnce(&mut Handle) -> i32,
    release: impl FnOnce(Handle) -> i32,
) -> Result<&'static str, ()> {
    if system_uses(symbols, requested) {
        return Ok("system");
    }
    // The global-shortcut plugin normally requests a shared subscription,
    // which can succeed even behind another app's exclusive reservation.
    // No listener is installed for this probe. Release synchronously before
    // replying to the WebView, so Polka never keeps an exclusive binding.
    let mut key = ptr::null_mut();
    match reserve(&mut key) {
        HOT_KEY_EXISTS => Ok("occupied"),
        0 if !key.is_null() && release(key) == 0 => Ok("available"),
        _ => Err(()),
    }
}

#[tauri::command]
pub fn reference_shortcut(window: tauri::WebviewWindow, key: &str) -> Result<&'static str, ()> {
    if objc2::MainThreadMarker::new().is_none()
        || !window
            .url()
            .is_ok_and(|url| crate::main_origin(window.label(), &url))
    {
        return Err(());
    }
    let requested = chord(key)?;
    let mut keys = ptr::null();
    // SAFETY: this synchronous command runs on the main thread. Carbon
    // returns an owned array of dictionaries, released by Symbols on drop.
    if unsafe { CopySymbolicHotKeys(&mut keys) } != 0 || keys.is_null() {
        return Err(());
    }
    let symbols = unsafe { Symbols::wrap_under_create_rule(keys) };
    let id = HotKeyId {
        signature: u32::from_be_bytes(*b"Plka"),
        id: 0,
    };
    // SAFETY: check calls release exactly once with the non-null handle
    // just returned by a successful reservation, on this same thread.
    check(
        &symbols,
        requested,
        |out| unsafe {
            RegisterEventHotKey(
                requested.code,
                requested.modifiers,
                id,
                GetApplicationEventTarget(),
                EXCLUSIVE,
                out,
            )
        },
        |key| unsafe { UnregisterEventHotKey(key) },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const R: u32 = 0x0f;
    const OPTION_SHIFT: u32 = (1 << 11) | (1 << 9);
    const DEFAULT: Chord = Chord {
        code: R,
        modifiers: OPTION_SHIFT,
    };

    #[test]
    fn preflights_the_physical_key_and_modifiers_sent_to_the_plugin() {
        for (binding, code, modifiers) in [
            ("Alt+Shift+R", R, OPTION_SHIFT),
            ("Alt+Shift+U", 0x20, OPTION_SHIFT),
            ("CommandOrControl+Shift+Space", 0x31, 0x0300),
            ("Ctrl+Alt+Digit0", 0x1d, 0x1800),
            ("CommandOrControl+Alt+BracketLeft", 0x21, 0x0900),
            ("F13", 0x69, 0),
        ] {
            assert_eq!(chord(binding), Ok(Chord { code, modifiers }), "{binding}");
        }
        for invalid in ["R", "Alt+R", "F1", "F21", "NotAKey", "Alt+Shift+ArrowUp"] {
            assert_eq!(chord(invalid), Err(()));
        }
    }

    fn symbols(code: u32, modifiers: u32, enabled: bool) -> Symbols {
        CFArray::from_CFTypes(&[CFDictionary::from_CFType_pairs(&[
            (
                CFString::new("kHISymbolicHotKeyCode"),
                CFNumber::from(code as i32).as_CFType(),
            ),
            (
                CFString::new("kHISymbolicHotKeyModifiers"),
                CFNumber::from(modifiers as i32).as_CFType(),
            ),
            (
                CFString::new("kHISymbolicHotKeyEnabled"),
                CFBoolean::from(enabled).as_CFType(),
            ),
        ])])
    }

    #[test]
    fn never_probes_an_enabled_system_key() {
        let custom = chord("Alt+Shift+U").unwrap();
        let other = symbols(custom.code, custom.modifiers, true);
        assert!(system_uses(&other, custom));
        assert!(!system_uses(&other, DEFAULT));
        assert_eq!(
            check(&other, custom, |_| panic!(), |_| panic!()),
            Ok("system")
        );
        let reserved = symbols(R, OPTION_SHIFT, true);
        assert_eq!(
            check(&reserved, DEFAULT, |_| panic!(), |_| panic!()),
            Ok("system")
        );
        assert!(!system_uses(&symbols(R, OPTION_SHIFT, false), DEFAULT));
        assert!(!system_uses(&symbols(R, OPTION_SHIFT | 256, true), DEFAULT));
        assert!(!system_uses(&symbols(R + 1, OPTION_SHIFT, true), DEFAULT));
    }

    #[test]
    fn an_exclusive_owner_or_check_failure_prevents_assignment() {
        let free = symbols(R, OPTION_SHIFT, false);
        assert_eq!(
            check(&free, DEFAULT, |_| HOT_KEY_EXISTS, |_| panic!()),
            Ok("occupied")
        );
        assert_eq!(check(&free, DEFAULT, |_| -1, |_| panic!()), Err(()));
        assert_eq!(check(&free, DEFAULT, |_| 0, |_| panic!()), Err(()));
        let fake = ptr::dangling_mut::<c_void>();
        let reserve = |out: &mut Handle| {
            *out = fake;
            0
        };
        assert_eq!(check(&free, DEFAULT, reserve, |_| -1), Err(()));
        let mut released = false;
        let result = check(&free, DEFAULT, reserve, |key| {
            assert_eq!(key, fake);
            released = true;
            0
        });
        assert!(released);
        assert_eq!(result, Ok("available"));
    }
}
