mod migration;
mod select;

use super::*;
use crate::{
    folder_sync::Action,
    store::{generation, hash},
};
use std::fs;
use tempfile::{tempdir, TempDir};

const ATTACHMENT: &[u8] = "local test file, тетрадь 1.4.0".as_bytes();

// Open only a disposable copy of the old database. The source schema itself
// comes from the released executable, without regenerating it via today's SQL.
fn legacy() -> Result<TempDir> {
    let source = tempdir()?;
    let old = source.path().join("polka.sqlite");
    Connection::open(&old)?.execute_batch(include_str!("tests/v14.sql"))?;
    let root = tempdir()?;
    fs::copy(old, root.path().join("polka.sqlite"))?;
    let files = root.path().join("files");
    fs::create_dir(&files)?;
    for bytes in [ATTACHMENT, b"test thumbnail", b"test original"] {
        fs::write(files.join(hash(bytes)), bytes)?;
    }
    Ok(root)
}

fn library() -> Result<(TempDir, Shared)> {
    let root = tempdir()?;
    let app = Library::open(root.path().to_owned())?;
    Ok((root, app))
}

fn snapshot(lib: &Shared) -> Result<Value> {
    let mut state = lib.archive_snapshot()?;
    state["rev"] = json!(0);
    Ok(state)
}

fn rpc(lib: &Shared, mut request: Value) -> Result<Value> {
    if request.get("generation").is_none() {
        request["generation"] = json!(generation(&*lib.conn()?)?);
    }
    lib.execute(serde_json::from_value(request)?)
}

fn options(lib: &Shared, state: &Value, kind: &str, id: i64) -> Result<Value> {
    let preview = preview(lib, state, json!({}))?;
    Ok(json!({"revision":preview["revision"],"confirm":true,"kind":kind,"id":id}))
}

fn file(lib: &Shared, name: &str) -> Result<File> {
    Ok(File::open(lib.file(name)?)?)
}

fn graph() -> Result<(TempDir, Shared)> {
    let root = legacy()?;
    let app = Library::open(root.path().to_owned())?;
    rpc(
        &app,
        json!({"op":"createTag","name":"Travel","color":"#12aabb"}),
    )?;
    rpc(
        &app,
        json!({"op":"setMaterialTags","ids":[2,3],"mode":"add","tag_ids":[1]}),
    )?;
    let mut board = rpc(&app, json!({"op":"board","id":1}))?;
    board["op"] = json!("saveBoard");
    board["board_format"] = json!(4);
    board["scene"]["pins"] = json!([{"tag":1}]);
    board["scene"]["nodes"][0]["tagIds"] = json!([1]);
    board["scene"]["nodes"][2]["link"] = json!({"board":1,"node":"file"});
    board["scene"]["edges"][0]["tagIds"] = json!([1]);
    rpc(&app, board)?;
    rpc(
        &app,
        json!({"op":"saveBoard","board_format":4,"scope":1,"name":"Other",
        "scene":{"nodes":[{"id":"other","kind":"note","w":120,"h":110,"text":"linked",
        "link":{"board":1,"node":"file"}}],"edges":[]}}),
    )?;
    Ok((root, app))
}

fn never() -> Result<String> {
    panic!("Unexpected checkpoint")
}

#[test]
fn full_restore_keeps_local_keys_invalidates_old_clients_and_can_go_back() -> Result<()> {
    let (_source_dir, source) = graph()?;
    let other = rpc(&source, json!({"op":"board","id":2}))?;
    rpc(
        &source,
        json!({"op":"trashBoard","id":2,"version":other["version"]}),
    )?;
    rpc(&source, json!({"op":"plan","name":"Removed plan"}))?;
    rpc(&source, json!({"op":"addSteps","plan":3,"ids":[1,2]}))?;
    rpc(&source, json!({"op":"deletePlan","id":3}))?;
    let state = snapshot(&source)?;
    assert_eq!(state["format"], 4);

    let (target_dir, target) = library()?;
    rpc(&target, json!({"op":"agentAccess","id":0}))?;
    rpc(
        &target,
        json!({"op":"add","items":[{"body":"Newer local text"}]}),
    )?;
    rpc(&target, json!({"op":"folder","name":"Newer project"}))?;
    let before = snapshot(&target)?;
    let old = rpc(&target, json!({"op":"state","incremental":true}))?;
    let old_generation = generation(&*target.conn()?)?;
    let keys = (target.key.clone(), target.clip.clone());
    let (_point_dir, point) = library()?;
    let confirmation = options(&target, &state, "library", 0)?;
    let result = restore(
        &target,
        &state,
        |name| file(&source, name),
        confirmation.clone(),
        || {
            let zip = backup::backup(target.clone())?;
            backup::restore(point.clone(), zip.reopen()?)?;
            assert_eq!(snapshot(&point)?, before);
            Ok("checkpoint".into())
        },
    )?;
    assert_eq!(result["checkpoint"], "checkpoint");
    let next = rpc(
        &target,
        json!({"op":"state","incremental":true,
        "instance":old["instance"],"since":old["rev"]}),
    )?;
    assert_ne!(old["instance"], next["instance"]);
    assert_eq!(old["identity"], next["identity"]);
    assert_ne!(next["generation"], old_generation);
    assert!(next["delta"].is_null());
    assert_eq!(next["agentMode"], 0);
    assert!(rpc(
        &target,
        json!({"op":"edit","id":1,"title":"Stale","generation":old_generation})
    )
    .is_err());
    assert!(rpc(
        &target,
        json!({"op":"trashBoard","id":1,"version":state["boards"][0]["version"],
        "generation":old_generation})
    )
    .is_err());
    assert!(target
        .upload_checked(0, "old.txt", 0, b"old", 0, &old_generation)
        .is_err());
    assert_eq!(
        restore(
            &target,
            &state,
            |name| file(&source, name),
            confirmation,
            never
        )
        .unwrap_err()
        .to_string(),
        "stale"
    );
    let mut expected = state.clone();
    expected["previews"] = before["previews"].clone();
    assert_eq!(snapshot(&target)?, expected);
    drop(target);
    let target = Library::open(target_dir.path().to_owned())?;
    assert_eq!((&target.key, &target.clip), (&keys.0, &keys.1));
    assert_eq!(snapshot(&target)?, expected);
    for name in backup::media(&state)? {
        assert_eq!(hash(&fs::read(target.file(&name)?)?), name);
    }
    let confirmation = options(&target, &before, "library", 0)?;
    restore(
        &target,
        &before,
        |name| file(&point, name),
        confirmation,
        || Ok("other".into()),
    )?;
    assert_eq!(snapshot(&target)?, before);
    Ok(())
}

#[test]
fn altered_preview_confirmation_and_checkpoint_fail_closed() -> Result<()> {
    let (_source_dir, source) = graph()?;
    let state = snapshot(&source)?;
    let (_target_dir, target) = library()?;
    rpc(&target, json!({"op":"add","items":[{"body":"Present"}]}))?;
    let before = snapshot(&target)?;
    let token = target.sync_token();
    let mut choice = options(&target, &state, "library", 0)?;
    choice["confirm"] = json!(false);
    assert_eq!(
        restore(&target, &state, |_| unreachable!(), choice.clone(), never)
            .unwrap_err()
            .to_string(),
        "invalid"
    );
    choice["confirm"] = json!(true);
    let mut other = state.clone();
    other["items"][0]["body"] = json!("Another snapshot");
    assert_eq!(
        restore(&target, &other, |_| unreachable!(), choice.clone(), never)
            .unwrap_err()
            .to_string(),
        "stale"
    );
    for id in ["", "io"] {
        let result = restore(
            &target,
            &state,
            |name| file(&source, name),
            choice.clone(),
            || {
                if id.is_empty() {
                    Ok(String::new())
                } else {
                    anyhow::bail!("io")
                }
            },
        );
        assert!(result.is_err());
        assert_eq!(snapshot(&target)?, before);
        assert_eq!(target.sync_token(), token);
    }
    let error = restore(
        &target,
        &state,
        |name| file(&source, name),
        choice,
        || {
            rpc(
                &target,
                json!({"op":"add","items":[{"body":"Saved while checking"}]}),
            )?;
            Ok("checkpoint".into())
        },
    )
    .unwrap_err();
    assert_eq!(error.to_string(), "stale");
    assert_eq!(
        snapshot(&target)?["items"][0]["body"],
        "Saved while checking"
    );
    assert_eq!(target.sync_token().0, token.0);
    assert!(fs::read_dir(target.root.join("files"))?.next().is_none());
    Ok(())
}

#[test]
fn malformed_catalog_bad_hash_and_failed_install_preserve_the_old_library() -> Result<()> {
    let (_source_dir, source) = graph()?;
    let state = snapshot(&source)?;
    let (_target_dir, target) = library()?;
    rpc(&target, json!({"op":"add","items":[{"body":"Present"}]}))?;
    let token = target.sync_token();
    let before = snapshot(&target)?;
    let original_generation = generation(&*target.conn()?)?;
    let mut bad = vec![];
    for field in ["format", "steps", "boards", "orders", "items"] {
        let mut copy = state.clone();
        match field {
            "format" => copy["format"] = json!(5),
            "steps" => copy["steps"][0]["item"] = json!(888),
            "boards" => copy["boards"][1]["scene"]["nodes"][0]["link"]["board"] = json!(9000),
            "orders" => copy["orders"][0]["ids"] = json!([1, 1, 2]),
            _ => copy["items"][0]["extra"] = json!("unsupported"),
        }
        bad.push(copy);
    }
    for catalog in bad {
        let choice = options(&target, &catalog, "library", 0)?;
        let error =
            restore(&target, &catalog, |name| file(&source, name), choice, never).unwrap_err();
        assert_eq!(error.to_string(), "damaged");
    }
    let choice = options(&target, &state, "library", 0)?;
    let key = hash(ATTACHMENT);
    let corrupt = vec![0; ATTACHMENT.len()];
    fs::write(source.file(&key)?, &corrupt)?;
    assert_eq!(
        restore(
            &target,
            &state,
            |name| file(&source, name),
            choice.clone(),
            never
        )
        .unwrap_err()
        .to_string(),
        "damaged"
    );
    fs::write(source.file(&key)?, ATTACHMENT)?;
    fs::write(target.file(&key)?, &corrupt)?;
    assert!(restore(
        &target,
        &state,
        |name| file(&source, name),
        choice,
        || Ok("point".into())
    )
    .is_err());
    assert_eq!(fs::read(target.file(&key)?)?, corrupt);
    assert_eq!(fs::read_dir(target.root.join("files"))?.count(), 1);
    assert_eq!(snapshot(&target)?, before);
    assert_eq!(target.sync_token(), token);
    assert_eq!(generation(&*target.conn()?)?, original_generation);
    Ok(())
}

#[test]
fn sync_connected_during_checkpoint_blocks_the_final_transaction() -> Result<()> {
    let (_source_dir, source) = library()?;
    let state = snapshot(&source)?;
    let (_target_dir, target) = library()?;
    rpc(&target, json!({"op":"add","items":[{"body":"Local"}]}))?;
    let before = snapshot(&target)?;
    let folder = tempdir()?;
    let choice = options(&target, &state, "library", 0)?;
    let error = restore(
        &target,
        &state,
        |_| unreachable!(),
        choice,
        || {
            folder_sync::run(&target, Action::Connect(folder.path().to_owned()), true)?;
            Ok("point".into())
        },
    )
    .unwrap_err();
    assert_eq!(error.to_string(), "sync_active");
    assert_eq!(snapshot(&target)?, before);
    assert_eq!(preview(&target, &state, json!({}))?["syncActive"], true);
    let choice = options(&target, &before, "card", 1)?;
    assert_eq!(
        restore(&target, &before, |_| unreachable!(), choice, never)
            .unwrap_err()
            .to_string(),
        "sync_active"
    );
    folder_sync::run(&target, Action::Disconnect, false)?;
    assert_eq!(preview(&target, &state, json!({}))?["syncActive"], false);
    Ok(())
}

fn workspace(lib: &Shared) -> Result<fs::DirEntry> {
    fs::read_dir(&lib.root)?
        .filter_map(|entry| entry.ok())
        .find(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .starts_with(".polka-recovery-")
        })
        .context("Missing staging area")
}

#[test]
fn unchanged_media_uses_no_extra_payload_space_and_is_checked_at_commit() -> Result<()> {
    let (_source_dir, source) = graph()?;
    let state = snapshot(&source)?;
    let (_target_dir, target) = graph()?;
    rpc(
        &target,
        json!({"op":"add","items":[{"body":"Original state"}]}),
    )?;
    let before = snapshot(&target)?;
    let key = hash(ATTACHMENT);
    let choice = options(&target, &state, "library", 0)?;
    let result = restore(
        &target,
        &state,
        |name| file(&source, name),
        choice,
        || {
            let staging = workspace(&target)?;
            assert!(fs::read_dir(staging.path())?.next().is_none());
            // Simulate a disk changing an existing file after the first read.
            fs::write(target.file(&key)?, vec![0; ATTACHMENT.len()])?;
            Ok("point".into())
        },
    );
    assert!(result.is_err());
    assert_eq!(snapshot(&target)?, before);
    fs::write(target.file(&key)?, ATTACHMENT)?;
    let choice = options(&target, &state, "library", 0)?;
    restore(
        &target,
        &state,
        |name| file(&source, name),
        choice,
        || Ok("point".into()),
    )?;
    assert_eq!(snapshot(&target)?, state);
    Ok(())
}

#[test]
fn damaged_staged_file_after_checkpoint_rolls_back_database_and_media() -> Result<()> {
    let (_source_dir, source) = graph()?;
    let state = snapshot(&source)?;
    let (_target_dir, target) = library()?;
    rpc(
        &target,
        json!({"op":"add","items":[{"body":"Original state"}]}),
    )?;
    let before = snapshot(&target)?;
    let token = target.sync_token();
    let choice = options(&target, &state, "library", 0)?;
    let result = restore(
        &target,
        &state,
        |name| file(&source, name),
        choice,
        || {
            let staging = workspace(&target)?;
            let path = staging.path().join(hash(ATTACHMENT));
            assert_eq!(fs::read(&path)?, ATTACHMENT);
            fs::write(path, vec![0; ATTACHMENT.len()])?;
            Ok("point".into())
        },
    );
    assert_eq!(result.unwrap_err().to_string(), "damaged");
    assert_eq!(snapshot(&target)?, before);
    assert_eq!(target.sync_token(), token);
    assert!(fs::read_dir(target.root.join("files"))?.next().is_none());
    Ok(())
}
