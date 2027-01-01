//! The installed app and the standalone website can both provide a clean extension.
//! Keep the payload explicit so local development artifacts can never get bundled.
use crate::store::{Entry, Request, Shared};
use anyhow::{ensure, Context, Result};
use serde::{de::IgnoredAny, Deserialize};
use serde_json::{json, Value};
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};

// Do not deserialize extension input into a general RPC request. In particular,
// a guessed tag ID must never become a way to inspect or edit the library.
#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct CaptureItem {
    title: String,
    url: String,
    body: String,
    screenshot: String,
}

#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub(crate) struct Capture {
    op: String,
    items: Vec<CaptureItem>,
    tagged_items: Vec<CaptureItem>,
    tag_names: Vec<String>,
    // Older untagged clients can include these. Always add to Inbox.
    ids: Option<IgnoredAny>,
    folder: Option<IgnoredAny>,
}

pub(crate) fn save(lib: &Shared, data: Capture) -> Result<Value> {
    if data.op == "verify" {
        ensure!(
            data.items.is_empty()
                && data.tagged_items.is_empty()
                && data.tag_names.is_empty()
                && data.folder.is_none()
                && data.ids.is_none(),
            "Неверная команда"
        );
        return Ok(json!({"ok":true}));
    }
    // 1.4 accepts any operation with `items` as a regular save and silently
    // ignores extra fields. A separate envelope makes older servers fail closed.
    let tagged = data.op == "addTagged";
    let items = if tagged {
        ensure!(
            data.items.is_empty()
                && data.folder.is_none()
                && data.ids.is_none()
                && !data.tag_names.is_empty(),
            "Проверьте теги для сохранения"
        );
        crate::tags::validate_names(&data.tag_names).context("Проверьте теги для сохранения")?;
        data.tagged_items
    } else {
        ensure!(
            data.tag_names.is_empty() && data.tagged_items.is_empty(),
            "Проверьте теги для сохранения"
        );
        data.items
    };
    ensure!(
        (1..=250).contains(&items.len()),
        "Нужно от 1 до 250 материалов"
    );
    let value = lib.execute(Request {
        op: "add".into(),
        items: items
            .into_iter()
            .map(|item| Entry {
                title: item.title,
                url: item.url,
                body: item.body,
                screenshot: item.screenshot,
                ..Entry::default()
            })
            .collect(),
        tag_names: data.tag_names,
        ..Request::default()
    })?;
    // Never return matches, IDs, names or tag conflicts to an add-only token.
    Ok(json!({
        "count": value["count"],
        "repeated": value["duplicates"].as_array().map_or(0, Vec::len)
    }))
}

macro_rules! assets {
    ($($name:literal),+ $(,)?) => {
        pub const FILES: &[(&str, &[u8])] = &[
            ("LICENSE", include_bytes!("../../LICENSE")),
            $(($name, include_bytes!(concat!("../../extension/", $name)))),+
        ];
    };
}
assets!(
    "manifest.json",
    "32.png",
    "128.png",
    "background.js",
    "bridge.js",
    "feedback.js",
    "options.css",
    "options.html",
    "options.js",
    "video.js",
    "privacy.js",
    "_locales/en/messages.json",
    "_locales/ru/messages.json",
    "_locales/es/messages.json",
    "_locales/pt_BR/messages.json",
    "_locales/de/messages.json",
    "_locales/fr/messages.json",
    "_locales/ja/messages.json",
    "_locales/zh_CN/messages.json",
);

pub fn zip() -> Result<Vec<u8>> {
    let mut archive = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for &(name, content) in FILES {
        archive.start_file(name, zip::write::SimpleFileOptions::default())?;
        archive.write_all(content)?;
    }
    Ok(archive.finish()?.into_inner())
}

// A stable path keeps the Chromium ID and settings between restarts.
// Use a fresh directory for a new build, never overwrite a local edit.
pub fn unpack(root: &Path) -> Result<PathBuf> {
    let out = root.join(concat!("Polka Extension ", env!("CARGO_PKG_VERSION")));
    if out.exists() {
        ensure!(
            out.symlink_metadata()?.is_dir(),
            "Путь для расширения занят"
        );
        for &(name, data) in FILES {
            let path = out.join(name);
            // Reject redirected locale directories as well as edited files.
            for parent in path.ancestors().skip(1).take_while(|p| *p != out) {
                ensure!(
                    parent
                        .symlink_metadata()
                        .is_ok_and(|f| f.is_dir() && !f.is_symlink()),
                    "Путь для расширения занят"
                );
            }
            ensure!(
                path.symlink_metadata()
                    .is_ok_and(|f| f.is_file() && f.len() == data.len() as u64)
                    && std::fs::read(path)? == data,
                "Папка расширения была изменена. Переместите её и попробуйте ещё раз."
            );
        }
    } else {
        let staging = tempfile::tempdir_in(root)?;
        for &(name, data) in FILES {
            let path = staging.path().join(name);
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            std::fs::write(path, data)?;
        }
        std::fs::rename(staging.path(), &out)?;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tagged_capture_is_append_only_and_returns_only_counts() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let lib = crate::store::Library::open(dir.path().into())?;
        let capture = |v| save(&lib, serde_json::from_value(v)?);
        let state = || {
            lib.execute(Request {
                op: "state".into(),
                ..Request::default()
            })
        };
        assert_eq!(capture(json!({"op":"verify"}))?, json!({"ok":true}));
        let first = json!({"url":"https://lesson.invalid/first"});
        // A legacy request cannot choose a folder or invoke a different RPC.
        capture(json!({"op":"purge","ids":[1],"folder":99,"items":[first]}))?;
        let second = json!({"url":"https://lesson.invalid/second"});
        let tagged = |items: Value, names: Value| {
            capture(json!({"op":"addTagged","tagged_items":items,"tag_names":names}))
        };
        assert_eq!(
            tagged(json!([first, second]), json!(["#World", "WORLD", "夜 景"]))?,
            json!({"count":1,"repeated":1})
        );
        let before = state()?;
        assert_eq!(before["items"][1]["folder"], 0);
        assert_eq!(before["tags"].as_array().unwrap().len(), 2);
        assert_eq!(before["itemTags"], json!([[2, 1], [2, 2]]));
        assert_eq!(
            tagged(json!([second]), json!(["Not created"]))?,
            json!({"count":0,"repeated":1})
        );
        let third = json!({"url":"https://lesson.invalid/third"});
        for invalid in [
            json!({"op":"state"}),
            json!({"op":"verify","items":[third]}),
            json!({"op":"addTagged","items":[third],"tag_names":["X"]}),
            json!({"op":"addTagged","tagged_items":[third],"tag_names":["X"],"ids":[1]}),
            json!({"op":"addTagged","tagged_items":[third],"tag_names":["X"],"folder":1}),
            json!({"op":"addTagged","tagged_items":[third],"tag_names":["X"],"tag_ids":[1]}),
            json!({"op":"addTagged","tagged_items":[{"body":"Text","tag_ids":[1]}],"tag_names":["X"]}),
            json!({"items":[{"body":"Text","tag_names":["X"]}]}),
            json!({"items":[{"body":"Text","tag_ids":[1]}]}),
            json!({"items":[third],"tag_ids":[1]}),
            json!({"items":[third],"tag_names":["X"]}),
        ] {
            assert!(capture(invalid).is_err());
        }
        for invalid in [
            json!([]),
            json!(["#"]),
            json!(["valid", "x".repeat(101)]),
            json!(vec!["X"; 129]),
        ] {
            assert!(tagged(json!([third]), invalid).is_err());
        }
        assert!(tagged(json!(vec![third.clone(); 251]), json!(["X"])).is_err());
        assert!(tagged(json!([third,{"url":"file:///invalid"}]), json!(["X"])).is_err());
        assert_eq!(state()?, before);
        Ok(())
    }

    #[test]
    fn install_matches_download_and_preserves_local_changes() {
        let root = tempfile::tempdir().unwrap();
        let dir = super::unpack(root.path()).unwrap();
        assert_eq!(super::unpack(root.path()).unwrap(), dir);
        let mut archive =
            zip::ZipArchive::new(std::io::Cursor::new(super::zip().unwrap())).unwrap();
        assert_eq!(archive.len(), super::FILES.len());
        use std::io::Read;
        for &(name, data) in super::FILES {
            let mut b = Vec::new();
            archive.by_name(name).unwrap().read_to_end(&mut b).unwrap();
            assert_eq!(b, data);
            assert_eq!(std::fs::read(dir.join(name)).unwrap(), b);
        }
        let locale = dir.join("_locales/ja/messages.json");
        std::fs::write(&locale, "edited").unwrap();
        assert!(super::unpack(root.path()).is_err());
        assert_eq!(std::fs::read_to_string(locale).unwrap(), "edited");
    }
}
