use super::*;
use crate::{store::Library, transfer_pack::export};
use serde_json::{json, Value};

fn request(app: &Shared, data: Value) -> Result<Value> {
    app.execute(serde_json::from_value(data)?)
}

fn source(base: &Path) -> Result<Shared> {
    let source = Library::open(base.join("source"))?;
    request(
        &source,
        json!({"op":"add","items":[{"body":"Первый"},{"body":"Второй"}]}),
    )?;
    source.upload(0, "data.txt", 0, b"stored file", 0)?;
    Ok(source)
}

fn package(lib: &Shared) -> Result<Prepared> {
    export(
        lib,
        serde_json::from_value(json!({
            "name":"Разбор урока", "ids":[1,2,3], "generation":store::generation(&*lib.conn()?)?,
        }))?,
    )
}

fn change(lib: &Shared) -> Result<Prepared> {
    request(
        lib,
        json!({"op":"edit","id":2,"title":"Второй","body":"Изменённый текст"}),
    )?;
    package(lib)
}

fn unexpected(_: &Path) -> bool {
    panic!("Unexpected overwrite prompt")
}

#[test]
fn export_is_repeatable_and_import_rechecks_the_picked_files() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let base = tmp.path().canonicalize()?;
    let source = source(&base)?;
    let target = Library::open(base.join("target"))?;
    request(&target, json!({"op":"add","items":[{"body":"Existing"}]}))?;
    let first = package(&source)?;
    let dir = save(&source, &base, &first, unexpected)?.unwrap();
    assert_eq!(dir, base.join(NAME));
    assert_eq!(save(&source, &base, &first, unexpected)?, Some(dir.clone()));
    assert_eq!(current(&dir)?, first.summary["digest"]);
    let preview = inspect(&target, &dir)?.preview(&target)?;
    let second = change(&source)?;
    assert_eq!(save(&source, &base, &second, |_| false)?, None);
    assert_eq!(current(&dir)?, first.summary["digest"]);
    assert_eq!(save(&source, &base, &second, |_| true)?, Some(dir.clone()));
    let err = inspect(&target, &dir)?
        .import(&target, preview["digest"].as_str().unwrap(), &[])
        .unwrap_err();
    assert!(matches!(
        err.downcast_ref::<Failure>(),
        Some(Failure::Changed)
    ));
    assert_eq!(
        request(&target, json!({"op":"state"}))?["items"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    // Allow imports from a checkout, without reading its private Git metadata.
    fs::create_dir(dir.join(".git"))?;
    fs::write(dir.join(".git/config"), b"not part of this selection")?;
    fs::write(dir.join("cards/.DS_Store"), b"finder")?;
    let preview = inspect(&target, &dir)?.preview(&target)?;
    let copy = inspect(&target, &dir)?.import(&target, preview["digest"].as_str().unwrap(), &[])?;
    assert_eq!(copy["ids"], json!([2, 3, 4]));
    assert_eq!(
        request(&target, json!({"op":"state"}))?["items"]
            .as_array()
            .unwrap()
            .len(),
        4
    );
    assert_eq!(
        save(&source, &base, &first, unexpected)
            .unwrap_err()
            .to_string(),
        MODIFIED
    );
    assert_eq!(
        fs::read(dir.join(".git/config"))?,
        b"not part of this selection"
    );
    Ok(())
}

#[test]
fn foreign_files_edits_and_a_failed_write_keep_the_last_export() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let base = tmp.path().canonicalize()?;
    let lib = source(&base)?;
    let first = package(&lib)?;
    let dir = save(&lib, &base, &first, unexpected)?.unwrap();
    let second = change(&lib)?;
    let expected = second.summary["digest"].as_str().unwrap();
    assert!(publish(
        &lib.root,
        &base,
        expected,
        |_| true,
        |staged| { write_entry(staged, "manifest.json", 10, &mut b"short".as_slice()) }
    )
    .is_err());
    assert_eq!(current(&dir)?, first.summary["digest"]);
    let manual = dir.join("cards/1.json");
    let other = Library::open(base.join("unrelated"))?;
    assert_eq!(
        save(&other, &base, &second, unexpected)
            .unwrap_err()
            .to_string(),
        MODIFIED
    );
    assert_eq!(
        save(&lib, &base, &second, |_| {
            fs::write(&manual, b"manual edit during confirmation").unwrap();
            true
        })
        .unwrap_err()
        .to_string(),
        MODIFIED
    );
    assert_eq!(
        save(&lib, &base, &first, unexpected)
            .unwrap_err()
            .to_string(),
        MODIFIED
    );
    assert_eq!(fs::read(&manual)?, b"manual edit during confirmation");
    assert!(inspect(&lib, &dir).is_err());
    assert!(save(&lib, &dir, &second, unexpected).is_err());
    assert!(save(&lib, &lib.root, &second, unexpected).is_err());
    for name in [".git", "Polka Backups", "sync"] {
        let path = base.join(name);
        fs::create_dir(&path)?;
        if name == "sync" {
            fs::create_dir(path.join("objects"))?;
            fs::create_dir(path.join("heads"))?;
        }
        assert!(save(&lib, &path, &second, unexpected).is_err());
        assert!(!path.join(NAME).exists());
    }
    Ok(())
}

#[cfg(unix)]
#[test]
fn replacing_the_picked_parent_during_confirmation_cannot_redirect_an_export() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let root = tmp.path().canonicalize()?;
    let source = source(&root)?;
    let base = root.join("checkout");
    let moved = root.join("moved");
    fs::create_dir(&base)?;
    let first = package(&source)?;
    save(&source, &base, &first, unexpected)?;
    let updated = change(&source)?;
    let result = save(&source, &base, &updated, |_| {
        fs::rename(&base, &moved).unwrap();
        fs::create_dir(&base).unwrap();
        true
    });
    assert!(result.is_err());
    assert_eq!(fs::read_dir(&base)?.count(), 0);
    assert_eq!(current(&moved.join(NAME))?, first.summary["digest"]);
    Ok(())
}

#[cfg(unix)]
#[test]
fn refuse_links_to_an_external_file_or_redirected_tree() -> Result<()> {
    use std::os::unix::fs::symlink;
    let tmp = tempfile::tempdir()?;
    let base = tmp.path().canonicalize()?;
    let lib = source(&base)?;
    let first = package(&lib)?;
    let dir = save(&lib, &base, &first, unexpected)?.unwrap();
    let local = dir.join("manifest.json");
    let foreign = base.join("other.json");
    fs::rename(&local, &foreign)?;
    for hard in [true, false] {
        if hard {
            fs::hard_link(&foreign, &local)?;
        } else {
            symlink(&foreign, &local)?;
        }
        assert!(inspect(&lib, &dir).is_err());
        assert_eq!(
            save(&lib, &base, &first, unexpected)
                .unwrap_err()
                .to_string(),
            MODIFIED
        );
        fs::remove_file(&local)?;
    }
    fs::rename(&foreign, &local)?;
    let outside = base.join("elsewhere");
    fs::rename(&dir, &outside)?;
    symlink(&outside, &dir)?;
    assert!(inspect(&lib, &dir).is_err());
    assert_eq!(
        save(&lib, &base, &first, unexpected)
            .unwrap_err()
            .to_string(),
        MODIFIED
    );
    assert_eq!(current(&outside)?, first.summary["digest"]);
    Ok(())
}

#[test]
#[ignore = "optional integration with a local Git executable"]
fn one_changed_note_is_one_git_diff_and_both_revisions_can_be_imported() -> Result<()> {
    use std::process::Command;
    let tmp = tempfile::tempdir()?;
    let base = tmp.path().canonicalize()?;
    let lib = source(&base)?;
    let checkout = base.join("repository");
    fs::create_dir(&checkout)?;
    let git = |args: &[&str]| -> Result<String> {
        let mut cmd = Command::new("git");
        for (key, _) in std::env::vars_os() {
            if key.to_string_lossy().starts_with("GIT_") {
                cmd.env_remove(key);
            }
        }
        let output = cmd
            .current_dir(&checkout)
            .env("HOME", &base)
            .env("XDG_CONFIG_HOME", &base)
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", base.join("no-config"))
            .args([
                "-c",
                "core.hooksPath=.no-hooks",
                "-c",
                "user.name=Polka Test",
                "-c",
                "user.email=polka@example.invalid",
                "-c",
                "core.autocrlf=false",
            ])
            .args(args)
            .output()?;
        ensure!(
            output.status.success(),
            "Git: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        Ok(String::from_utf8(output.stdout)?.trim().to_owned())
    };
    git(&["init", "-q"])?;
    let dir = save(&lib, &checkout, &package(&lib)?, unexpected)?.unwrap();
    git(&["add", "--", NAME])?;
    git(&["commit", "-qm", "One"])?;
    assert_eq!(git(&["ls-files"])?.lines().count(), 5);
    save(&lib, &checkout, &change(&lib)?, |_| true)?;
    assert_eq!(git(&["diff", "--name-only"])?, "Polka Export/cards/2.json");
    assert!(git(&["diff"])?.contains("Изменённый текст"));
    git(&["add", "--", NAME])?;
    git(&["commit", "-qm", "Two"])?;
    for (revision, expected) in [("HEAD^", "Второй"), ("HEAD", "Изменённый текст")]
    {
        git(&["checkout", revision, "--", NAME])?;
        let target = Library::open(base.join(if revision == "HEAD" { "new" } else { "old" }))?;
        let pack = inspect(&target, &dir)?;
        let preview = pack.preview(&target)?;
        pack.import(&target, preview["digest"].as_str().unwrap(), &[])?;
        let state = request(&target, json!({"op":"state"}))?;
        let note = state["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|item| item["id"] == 2)
            .unwrap();
        assert_eq!(note["body"], expected);
    }
    Ok(())
}
