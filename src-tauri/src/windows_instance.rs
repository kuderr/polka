//! Windows shares a single Tauri instance across versions and install paths.
//! Before Tauri forwards the launch, explain when that would open an older UI.
#[cfg(windows)]
use std::ptr::null_mut;
#[cfg(windows)]
use windows_sys::Win32::{
    Foundation::CloseHandle,
    Globalization::GetUserDefaultUILanguage,
    Storage::FileSystem::{
        GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW, VS_FFI_SIGNATURE,
        VS_FIXEDFILEINFO,
    },
    System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    },
    UI::WindowsAndMessaging::{
        FindWindowW, GetWindowThreadProcessId, MessageBoxW, IDRETRY, MB_ICONINFORMATION,
        MB_RETRYCANCEL, MB_SETFOREGROUND,
    },
};

type Version = [u16; 3];

#[cfg(windows)]
pub(super) fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

#[cfg(windows)]
fn file_version(path: &[u16]) -> Option<Version> {
    if path.last() != Some(&0) {
        return None;
    }
    // SAFETY: all string arguments are NUL terminated. The buffer remains alive
    // while the root fixed-length version record is copied from it.
    unsafe {
        let size = GetFileVersionInfoSizeW(path.as_ptr(), null_mut());
        if size == 0 || size > 1_048_576 {
            return None;
        }
        let mut bytes = vec![0u8; size as usize];
        if GetFileVersionInfoW(path.as_ptr(), 0, size, bytes.as_mut_ptr().cast()) == 0 {
            return None;
        }
        let mut ptr = null_mut();
        let mut len = 0;
        if VerQueryValueW(
            bytes.as_ptr().cast(),
            wide("\\").as_ptr(),
            &mut ptr,
            &mut len,
        ) == 0
            || ptr.is_null()
            || (len as usize) < std::mem::size_of::<VS_FIXEDFILEINFO>()
        {
            return None;
        }
        let info = ptr.cast::<VS_FIXEDFILEINFO>().read_unaligned();
        (info.dwSignature == VS_FFI_SIGNATURE as u32).then_some([
            (info.dwFileVersionMS >> 16) as u16,
            info.dwFileVersionMS as u16,
            (info.dwFileVersionLS >> 16) as u16,
        ])
    }
}

#[cfg(windows)]
fn running_version(id: &str) -> Option<Version> {
    // Match the message target created by tauri-plugin-single-instance 2.x.
    // Recheck unknown or disappearing processes before offering a retry.
    let class = wide(&format!("{id}-sic"));
    let name = wide(&format!("{id}-siw"));
    let mut pid = 0;
    let mut path = vec![0u16; 32768];
    let mut count = path.len() as u32;
    // SAFETY: the OS writes at most count wide characters. The only process
    // handle acquired here has query-only rights and is closed on both paths.
    unsafe {
        let window = FindWindowW(class.as_ptr(), name.as_ptr());
        if window.is_null() || GetWindowThreadProcessId(window, &mut pid) == 0 {
            return None;
        }
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return None;
        }
        let ok = QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut count);
        CloseHandle(process);
        if ok == 0 || count as usize >= path.len() {
            return None;
        }
    }
    file_version(&path[..=count as usize])
}

// The single-instance plugin publishes its mutex just before the message window.
// Match its bounded retry so two launches during startup cannot skip this check.
#[cfg(windows)]
fn instance_busy(id: &str) -> bool {
    #[cfg(windows)]
    use windows_sys::Win32::{
        Foundation::{GetLastError, ERROR_FILE_NOT_FOUND},
        System::Threading::{OpenMutexW, SYNCHRONIZATION_SYNCHRONIZE},
    };
    // Keep the buffer alive until after GetLastError. Freeing a temporary
    // between these calls can overwrite the thread's last error.
    let name = wide(&format!("{id}-sim"));
    // SAFETY: NUL-terminated name, query-only handle, no ownership or waits.
    unsafe {
        let handle = OpenMutexW(SYNCHRONIZATION_SYNCHRONIZE, 0, name.as_ptr());
        if handle.is_null() {
            return GetLastError() != ERROR_FILE_NOT_FOUND;
        }
        CloseHandle(handle);
        true
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Instance {
    Absent,
    Known(Version),
    Unknown,
}

#[cfg(windows)]
fn inspect_instance(id: &str) -> Instance {
    for attempt in 0..=40 {
        if !instance_busy(id) {
            return Instance::Absent;
        }
        if let Some(version) = running_version(id) {
            return Instance::Known(version);
        }
        if attempt != 40 {
            std::thread::sleep(std::time::Duration::from_millis(25));
        }
    }
    Instance::Unknown
}

// Do not forward to an older or unidentified session. Retry always inspects
// the current owner again, including when a different copy won the mutex.
fn allow_launch_with(
    current: Version,
    mut inspect: impl FnMut() -> Instance,
    mut retry: impl FnMut(Option<Version>) -> bool,
) -> bool {
    loop {
        let version = match inspect() {
            Instance::Absent => return true,
            Instance::Known(version) if version >= current => return true,
            Instance::Known(version) => Some(version),
            Instance::Unknown => None,
        };
        if !retry(version) {
            return false;
        }
    }
}

#[cfg(windows)]
pub fn allow_launch(id: &str) -> bool {
    let current: Version = [
        env!("CARGO_PKG_VERSION_MAJOR").parse().unwrap(),
        env!("CARGO_PKG_VERSION_MINOR").parse().unwrap(),
        env!("CARGO_PKG_VERSION_PATCH").parse().unwrap(),
    ];
    allow_launch_with(
        current,
        || inspect_instance(id),
        |version| {
            let russian = unsafe { GetUserDefaultUILanguage() } & 0x3ff == 0x19;
            let new = env!("CARGO_PKG_VERSION");
            let text = match version {
                Some([major, minor, patch]) => {
                    let old = format!("{major}.{minor}.{patch}");
                    if russian {
                        format!("Polka {old} ещё работает. Чтобы открыть {new}, сохраните изменения и выберите «Настройки → Выйти из Polka» в старом окне или «Выйти» в меню значка в трее.\n\nЗатем нажмите «Повторить».")
                    } else {
                        format!("Polka {old} is still running. To open {new}, save your work and choose Settings → Quit Polka in the old window, or Quit from the tray icon.\n\nThen select Retry.")
                    }
                }
                None if russian => "Другая копия Polka ещё запускается или её версия недоступна. Подождите и нажмите «Повторить». Если это окно появится снова, сохраните изменения и выйдите из Polka через настройки или меню значка в трее.".to_owned(),
                None => "Another copy of Polka is starting or its version is unavailable. Wait a moment and select Retry. If you see this window again, save your work and quit Polka from Settings or the tray menu.".to_owned(),
            };
            // A second process must never force an older session to quit.
            let choice = unsafe {
                MessageBoxW(
                    null_mut(),
                    wide(&text).as_ptr(),
                    wide("Polka").as_ptr(),
                    MB_RETRYCANCEL | MB_ICONINFORMATION | MB_SETFOREGROUND,
                )
            };
            choice == IDRETRY
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn older_portable_and_unknown_copies_require_explicit_retry() {
        let old = [1, 3, 0];
        let current = [1, 4, 0];
        for (running, shown) in [(Instance::Known(old), Some(old)), (Instance::Unknown, None)] {
            let mut attempts = 0;
            assert!(!allow_launch_with(
                current,
                || running,
                |version| {
                    assert_eq!(version, shown);
                    attempts += 1;
                    false
                }
            ));
            assert_eq!(attempts, 1);
        }
        let mut sequence = [Instance::Known(old), Instance::Unknown, Instance::Absent].into_iter();
        let mut asked = vec![];
        assert!(allow_launch_with(
            current,
            || sequence.next().unwrap(),
            |version| {
                asked.push(version);
                true
            }
        ));
        assert_eq!(asked, [Some(old), None]);
    }

    #[test]
    fn same_or_newer_instance_uses_normal_single_instance_forwarding() {
        for running in [
            Instance::Absent,
            Instance::Known([1, 4, 0]),
            Instance::Known([1, 10, 0]),
            Instance::Known([2, 0, 0]),
        ] {
            assert!(allow_launch_with(
                [1, 4, 0],
                || running,
                |_| panic!("unexpected prompt")
            ));
        }
    }

    #[cfg(windows)]
    #[test]
    fn reads_windows_versions_without_launching_another_copy() {
        let root = std::env::var("SystemRoot").unwrap();
        assert!(file_version(&wide(&format!(r"{root}\System32\kernel32.dll"))).unwrap()[0] >= 6);
        assert!(file_version(&[]).is_none());
        assert!(file_version(&wide("")).is_none());
        assert!(running_version("polka.unused.test.instance").is_none());
        assert!(matches!(
            inspect_instance("polka.unused.test.instance"),
            Instance::Absent
        ));
    }
}
