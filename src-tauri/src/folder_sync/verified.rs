//! Upload hints only. New copies, downloads and recovery archives always
//! verify SHA-256. No cache state crosses an application or library session.
use std::collections::BTreeMap;
use std::fs::{File, Metadata};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

#[derive(Eq, PartialEq, Ord, PartialOrd)]
pub(super) struct Scope {
    pub session: String,
    pub collection: String,
    pub local: PathBuf,
    pub external: PathBuf,
}

#[derive(Eq, PartialEq, Clone, Copy)]
pub(super) struct Stamp {
    volume: u64,
    identity: [u8; 16],
    length: u64,
    created: std::time::SystemTime,
    modified: std::time::SystemTime,
    changed: (i64, i64),
}

impl Stamp {
    pub fn from(file: &File, meta: &Metadata) -> Option<Self> {
        let (volume, identity, changed) = native(file, meta)?;
        Some(Self {
            volume,
            identity,
            length: meta.len(),
            created: meta.created().ok()?,
            modified: meta.modified().ok()?,
            changed,
        })
    }

    pub fn current(file: &File) -> Option<Self> {
        Self::from(file, &file.metadata().ok()?)
    }
}

type Identity = (u64, [u8; 16], (i64, i64));

// Older Linux kernels may assign the same ctime to every write within
// one scheduler tick. A freshly stamped object needs a later full check
// before it qualifies for reuse, even if a writer restored its mtime.
#[cfg(any(target_os = "linux", test))]
fn settled(seconds: i64, nanos: i64, now: std::time::SystemTime) -> Option<()> {
    use std::time::{Duration, UNIX_EPOCH};
    let change = Duration::new(seconds.try_into().ok()?, nanos.try_into().ok()?);
    let elapsed = now.duration_since(UNIX_EPOCH).ok()?.checked_sub(change)?;
    (elapsed >= Duration::from_millis(32)).then_some(())
}

#[cfg(unix)]
fn native(_file: &File, meta: &Metadata) -> Option<Identity> {
    use std::os::unix::fs::MetadataExt;
    // A one-second timestamp is too coarse for multiple quick writes.
    if meta.ino() == 0 || meta.ctime_nsec() == 0 {
        return None;
    }
    #[cfg(target_os = "linux")]
    settled(
        meta.ctime(),
        meta.ctime_nsec(),
        std::time::SystemTime::now(),
    )?;
    Some((
        meta.dev(),
        u128::from(meta.ino()).to_le_bytes(),
        (meta.ctime(), meta.ctime_nsec()),
    ))
}

#[cfg(windows)]
fn native(file: &File, _meta: &Metadata) -> Option<Identity> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{
        FileBasicInfo, FileIdInfo, GetFileInformationByHandleEx, FILE_BASIC_INFO, FILE_ID_INFO,
    };
    let mut basic = FILE_BASIC_INFO::default();
    let mut id = FILE_ID_INFO::default();
    // SAFETY: the borrowed File keeps the handle alive during both calls.
    // Each information class uses its matching windows-sys output structure
    // and exact buffer size. The API retains neither pointer.
    let ok = unsafe {
        GetFileInformationByHandleEx(
            file.as_raw_handle(),
            FileBasicInfo,
            std::ptr::addr_of_mut!(basic).cast(),
            std::mem::size_of::<FILE_BASIC_INFO>() as u32,
        ) != 0
            && GetFileInformationByHandleEx(
                file.as_raw_handle(),
                FileIdInfo,
                std::ptr::addr_of_mut!(id).cast(),
                std::mem::size_of::<FILE_ID_INFO>() as u32,
            ) != 0
    };
    if !ok
        || basic.ChangeTime <= 0
        || basic.ChangeTime % 10_000_000 == 0
        || id.VolumeSerialNumber == 0
        || id.FileId.Identifier == [0; 16]
    {
        return None;
    }
    Some((
        id.VolumeSerialNumber,
        id.FileId.Identifier,
        (basic.ChangeTime, 0),
    ))
}

#[cfg(not(any(windows, unix)))]
fn native(_file: &File, _meta: &Metadata) -> Option<Identity> {
    None
}

// Digest first avoids repeatedly comparing two paths when searching. The
// fixed bound includes all devices and instances in the process.
type Key = (String, Arc<Scope>);
type Pair = (Stamp, Stamp);
static VERIFIED: Mutex<BTreeMap<Key, Pair>> = Mutex::new(BTreeMap::new());
const LIMIT: usize = 16_384;

pub(super) fn matches(
    scope: &Arc<Scope>,
    id: &str,
    local: Option<Stamp>,
    remote: Option<Stamp>,
) -> bool {
    let Ok(mut map) = VERIFIED.lock() else {
        return false;
    };
    let key = (id.to_owned(), scope.clone());
    if let (Some(a), Some(b)) = (local, remote) {
        if map.get(&key) == Some(&(a, b)) {
            return true;
        }
    }
    map.remove(&key);
    false
}

pub(super) fn remember(scope: &Arc<Scope>, id: &str, local: Option<Stamp>, remote: Option<Stamp>) {
    let (Some(a), Some(b)) = (local, remote) else {
        return;
    };
    if let Ok(mut map) = VERIFIED.lock() {
        if map.len() < LIMIT {
            map.insert((id.to_owned(), scope.clone()), (a, b));
        }
    }
}

pub(super) fn forget(session: &str) {
    if let Ok(mut map) = VERIFIED.lock() {
        map.retain(|(_, scope), _| scope.session != session);
    }
}

#[cfg(test)]
pub(super) fn count(session: &str) -> usize {
    VERIFIED
        .lock()
        .unwrap()
        .keys()
        .filter(|(_, scope)| scope.session == session)
        .count()
}

#[test]
fn same_tick_and_future_stamps_do_not_qualify_for_reuse() {
    use std::time::{Duration, UNIX_EPOCH};
    let then = UNIX_EPOCH + Duration::new(500, 1000);
    for delta in [0, 1, 10, 31] {
        assert!(settled(500, 1000, then + Duration::from_millis(delta)).is_none());
    }
    assert!(settled(501, 1000, then).is_none());
    assert!(settled(500, 1000, then + Duration::from_millis(32)).is_some());
}
