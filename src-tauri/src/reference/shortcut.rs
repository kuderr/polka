//! Preflight only the suggested Option-Shift-R. Keep the system's shortcut
//! list and Carbon handles inside the desktop process.
use core_foundation::{
    array::{CFArray, CFArrayRef},
    base::{CFType, TCFType},
    boolean::CFBoolean,
    dictionary::CFDictionary,
    number::CFNumber,
    string::CFString,
};
use std::{ffi::c_void, ptr};

// HIToolbox's Events.h and CarbonEvents.h. Always use the physical key,
// regardless of which input source is active.
const R: u32 = 0x0f;
const OPTION_SHIFT: u32 = (1 << 11) | (1 << 9);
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

fn system_uses_default(symbols: &Symbols) -> bool {
    let code = CFString::new("kHISymbolicHotKeyCode");
    let modifiers = CFString::new("kHISymbolicHotKeyModifiers");
    let enabled = CFString::new("kHISymbolicHotKeyEnabled");
    symbols.iter().any(|entry| {
        let number = |name: &CFString| entry.find(name)?.downcast::<CFNumber>()?.to_i64();
        number(&code) == Some(R.into())
            && number(&modifiers) == Some(OPTION_SHIFT.into())
            && entry
                .find(&enabled)
                .and_then(|v| v.downcast::<CFBoolean>())
                .is_some_and(bool::from)
    })
}

fn check(
    symbols: &Symbols,
    reserve: impl FnOnce(&mut Handle) -> i32,
    release: impl FnOnce(Handle) -> i32,
) -> Result<&'static str, ()> {
    if system_uses_default(symbols) {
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
pub fn reference_shortcut(window: tauri::WebviewWindow) -> Result<&'static str, ()> {
    if objc2::MainThreadMarker::new().is_none()
        || !window
            .url()
            .is_ok_and(|url| crate::main_origin(window.label(), &url))
    {
        return Err(());
    }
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
        |out| unsafe {
            RegisterEventHotKey(
                R,
                OPTION_SHIFT,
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
        let reserved = symbols(R, OPTION_SHIFT, true);
        assert_eq!(check(&reserved, |_| panic!(), |_| panic!()), Ok("system"));
        assert!(!system_uses_default(&symbols(R, OPTION_SHIFT, false)));
        assert!(!system_uses_default(&symbols(R, OPTION_SHIFT | 256, true)));
        assert!(!system_uses_default(&symbols(R + 1, OPTION_SHIFT, true)));
    }

    #[test]
    fn an_exclusive_owner_or_check_failure_prevents_assignment() {
        let free = symbols(R, OPTION_SHIFT, false);
        assert_eq!(
            check(&free, |_| HOT_KEY_EXISTS, |_| panic!()),
            Ok("occupied")
        );
        assert_eq!(check(&free, |_| -1, |_| panic!()), Err(()));
        assert_eq!(check(&free, |_| 0, |_| panic!()), Err(()));
        let fake = ptr::dangling_mut::<c_void>();
        let reserve = |out: &mut Handle| {
            *out = fake;
            0
        };
        assert_eq!(check(&free, reserve, |_| -1), Err(()));
        let mut released = false;
        let result = check(&free, reserve, |key| {
            assert_eq!(key, fake);
            released = true;
            0
        });
        assert!(released);
        assert_eq!(result, Ok("available"));
    }
}
