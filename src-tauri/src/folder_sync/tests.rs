use super::*;
use crate::store::Library;
use std::fs;
use std::path::Path;
use tempfile::tempdir;

mod v4;

fn call(lib: &Shared, request: Value) -> Result<Value> {
    lib.execute(serde_json::from_value(request)?)
}
fn add(lib: &Shared, text: &str) -> Result<()> {
    call(lib, json!({"op":"add","items":[{"body":text}]}))?;
    Ok(())
}
fn content(lib: &Shared) -> Result<Value> {
    Ok(Catalog::new(lib.archive_snapshot()?)?.state)
}
fn connect(lib: &Shared, path: &Path) -> Result<Value> {
    run(lib, Action::Connect(path.into()), true)
}
fn tick(lib: &Shared) -> Result<Value> {
    run(lib, Action::Tick, true)
}
fn get(lib: &Shared) -> Result<Profile> {
    Profile::load(&*lib.conn()?)?.context("not connected")
}
fn choose(status: &Value, local: bool) -> Action {
    let versions = status["versions"].as_array().unwrap();
    let version = versions.iter().find(|v| v["local"] == local).unwrap();
    Action::Resolve(version["id"].as_str().unwrap().into())
}
fn inspect(lib: &Shared, path: &Path) -> Result<Heads> {
    Folder::open(lib, path, false)?.heads()
}
fn copy_folder(from: &Path, to: &Path) -> Result<()> {
    fs::create_dir_all(to)?;
    for item in fs::read_dir(from)? {
        let item = item?;
        let dest = to.join(item.file_name());
        if item.file_type()?.is_dir() {
            copy_folder(&item.path(), &dest)?;
        } else {
            fs::copy(item.path(), dest)?;
        }
    }
    Ok(())
}

// Frozen output from a synthetic Windows profile. A read/write round trip
// alone would miss incompatible changes to both the reader and the writer.
#[test]
fn imports_windows_v1_folder_and_replies_from_the_packaging_host() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let parent = cloud.path().join("Обмен · 資料");
    let root = parent.join("Polka");
    fs::create_dir_all(root.join("heads"))?;
    fs::create_dir(root.join("objects"))?;
    let collection = "e4c366ea9eb8408aaec4843e29c76ea7";
    let writer = "3c1d5c09b113421c8526b8d472f0d15f";
    fs::write(
        root.join(format!("collection-{collection}.polka")),
        format!("Polka folder 1\n{collection}\n"),
    )?;
    let head = root.join("heads").join(format!("{writer}.polka"));
    let data = include_str!("windows-v1.jsonl").trim_end();
    fs::write(&head, data)?;
    let file = "# Polka\r\nПример • 資料\r\n".as_bytes();
    let name = hash(file);
    fs::write(root.join("objects").join(&name), file)?;

    let host = Library::open(dir.path().join("receiver"))?;
    assert_eq!(connect(&host, &parent)?["state"], "changed");
    let v = content(&host)?;
    assert_eq!(v["folders"][0]["name"], "Пробная полка");
    assert_eq!(v["items"][0]["filename"], "План · 資料.md");
    assert_eq!(v["items"][1]["url"], "https://example.test/lesson#t=23");
    assert_eq!(v["steps"][1]["done"], 1);
    let board = &v["boards"][0]["scene"];
    assert_eq!(board["edges"][0]["text"], "Практика");
    assert_eq!(board["nodes"][0]["x"], -123.25);
    assert_eq!(fs::read(host.file(&name)?)?, file);

    add(&host, "Reply")?;
    assert_eq!(tick(&host)?["state"], "ready");
    assert_eq!(fs::read_to_string(head)?, data);
    let heads = inspect(&host, &parent)?;
    assert_eq!(heads.len(), 2);
    assert_eq!(frontier(&heads).len(), 1);
    assert_eq!(frontier(&heads)[0].clock[writer], 1);
    let other = Library::open(dir.path().join("other"))?;
    assert_eq!(connect(&other, &parent)?["state"], "changed");
    assert_eq!(content(&other)?, content(&host)?);
    Ok(())
}

#[test]
fn round_trip_preserves_device_settings_and_does_not_echo() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    assert_eq!(tick(&a)?, json!({"state":"off"}));
    call(&a, json!({"op":"folder","name":"Root"}))?;
    call(&a, json!({"op":"folder","name":"Child","parent":1}))?;
    call(
        &a,
        json!({"op":"add","folder":1,"plan":1,"items":[{"body":"Red"},{"body":"Green"}]}),
    )?;
    call(&a, json!({"op":"done","plan":1,"id":2,"done":true}))?;
    call(&a, json!({"op":"arrange","scope":1,"ids":[2,1]}))?;
    let scene = json!({"nodes":[
        {"id":"a","kind":"card","x":12.3,"y":0,"w":240,"h":180,"item":1},
        {"id":"b","kind":"note","w":120,"h":60,"text":"Узел"},
        {"id":"c","kind":"ink","w":120,"h":100,"points":[[2,2],[4,5]],"weight":3}
    ],"edges":[{"id":"d","from":"a","to":"b","start":"r","end":"l"}]});
    call(
        &a,
        json!({"op":"saveBoard","name":"Доска","scope":1,"scene":scene}),
    )?;
    let media = b"\x00\x01portable data\xFE";
    a.upload(1, "sample.bin", 0, media, 1)?;
    let blob = hash(media);
    let id_a = call(&a, json!({"op":"state"}))?["identity"].clone();
    let id_b = call(&b, json!({"op":"state"}))?["identity"].clone();
    call(&b, json!({"op":"previews","done":false}))?;
    b.conn()?
        .execute("UPDATE prefs SET value=0 WHERE name='agents'", [])?;
    let ready = connect(&a, cloud.path())?;
    assert_eq!(ready["state"], "ready");
    assert!(ready["updated"].as_i64().unwrap() > 0);
    let first = inspect(&a, cloud.path())?;
    let body = fs::read_to_string(
        cloud
            .path()
            .join("Polka/heads")
            .join(format!("{}.polka", get(&a)?.device)),
    )?;
    for secret in [
        &a.key,
        &a.clip,
        &a.agent_key,
        id_a.as_str().unwrap(),
        a.root.to_str().unwrap(),
        "previews",
        "agentMode",
        "instance",
        "identity",
    ] {
        assert!(!body.contains(secret));
    }
    assert_eq!(
        fs::read(cloud.path().join("Polka/objects").join(&blob))?,
        media
    );
    assert_eq!(
        run(&b, Action::Connect(cloud.path().into()), false)?["state"],
        "waiting"
    );
    assert_eq!(content(&b)?["items"], json!([]));
    let before = b.sync_token();
    assert_eq!(tick(&b)?["state"], "changed");
    assert_ne!(before, b.sync_token());
    assert_eq!(content(&a)?, content(&b)?);
    let view = call(&b, json!({"op":"state"}))?;
    assert_eq!(view["identity"], id_b);
    assert_eq!(view["previews"], false);
    assert_eq!(
        b.conn()?
            .query_row("SELECT value FROM prefs WHERE name='agents'", [], |r| r
                .get::<_, i64>(0))?,
        0
    );
    assert_eq!(fs::read(b.file(&blob)?)?, media);
    assert_eq!(run(&b, Action::Status, false)?["state"], "ready");
    assert_eq!(tick(&b)?["state"], "ready");
    assert!(first == inspect(&a, cloud.path())?);
    call(&b, json!({"op":"trash","ids":[2],"trashed":true}))?;
    call(&b, json!({"op":"purge","ids":[2]}))?;
    add(&b, "Вторая машина")?;
    assert_eq!(tick(&b)?["state"], "ready");
    assert_eq!(inspect(&a, cloud.path())?.len(), 2);
    drop(a);
    let a = Library::open(dir.path().join("a"))?;
    assert_eq!(tick(&a)?["state"], "changed");
    assert_eq!(content(&a)?, content(&b)?);
    assert_eq!(call(&a, json!({"op":"state"}))?["identity"], id_a);
    let generation = call(&a, json!({"op":"state","incremental":true}))?["generation"].clone();
    assert!(generation.is_string());
    assert!(call(
        &a,
        json!({"op":"add","items":[{"body":"stale"}],"generation":id_a})
    )
    .is_err());
    for i in 0..5 {
        add(&a, &format!("Line {i}"))?;
        tick(&a)?;
    }
    assert_eq!(inspect(&a, cloud.path())?.len(), 2);
    assert_eq!(fs::read_dir(cloud.path().join("Polka/objects"))?.count(), 1);
    assert_eq!(tick(&b)?["state"], "changed");
    assert_eq!(content(&a)?, content(&b)?);
    assert_eq!(run(&a, Action::Disconnect, false)?, json!({"state":"off"}));
    assert_eq!(tick(&a)?, json!({"state":"off"}));
    assert_eq!(connect(&a, cloud.path())?["state"], "ready");
    assert_eq!(inspect(&a, cloud.path())?.len(), 2);
    Ok(())
}

#[test]
fn matching_zip_waits_for_a_complete_folder_without_publishing_or_replacing() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    let data = b"normal";
    a.upload(0, "a.bin", 0, data, 0)?;
    connect(&a, cloud.path())?;
    let mut zip = backup::backup(a.clone())?;
    backup::restore(b.clone(), zip.as_file_mut())?;
    let original = content(&b)?;
    assert_eq!(original, content(&a)?);
    let token = b.sync_token();
    let object = cloud.path().join("Polka/objects").join(hash(data));
    fs::remove_file(&object)?;
    assert_eq!(connect(&b, cloud.path())?["state"], "waiting");
    assert!(!object.exists());
    fs::write(&object, b"broken")?;
    assert_eq!(tick(&b).unwrap_err().to_string(), "damaged");
    fs::write(&object, data)?;
    let head = cloud
        .path()
        .join(format!("Polka/heads/{}.polka", get(&a)?.device));
    let bytes = fs::read(&head)?;
    let mut broken = bytes.clone();
    *broken.last_mut().unwrap() = b'!';
    fs::write(&head, broken)?;
    assert_eq!(tick(&b).unwrap_err().to_string(), "damaged");
    fs::write(&head, &bytes)?;
    clear_bytes();
    assert_eq!(tick(&b)?["state"], "ready");
    assert_eq!(hashed_bytes(), 2 * data.len() as u64);
    assert_eq!(b.sync_token(), token);
    assert_eq!(content(&b)?, original);
    assert_eq!(inspect(&b, cloud.path())?.len(), 1);
    clear_bytes();
    assert_eq!(tick(&b)?["state"], "ready");
    assert_eq!(hashed_bytes(), 0);
    Ok(())
}

#[test]
fn confirming_an_already_verified_digest_does_not_reread_media() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    a.upload(0, "a.bin", 0, b"contents", 0)?;
    connect(&a, cloud.path())?;
    add(&b, "Unrelated")?;
    let conflict = connect(&b, cloud.path())?;
    assert_eq!(conflict["state"], "conflict");
    run(&b, choose(&conflict, false), true)?;
    assert_eq!(inspect(&a, cloud.path())?.len(), 2);
    clear_bytes();
    assert_eq!(tick(&a)?["state"], "ready");
    assert_eq!(hashed_bytes(), 0);
    Ok(())
}

#[test]
fn attaching_nonempty_library_requires_a_fresh_choice_and_keeps_both_archives() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    a.upload(0, "older.bin", 0, b"other", 0)?;
    b.upload(0, "local.bin", 0, b"mine", 0)?;
    connect(&a, cloud.path())?;
    let initial = connect(&b, cloud.path())?;
    assert_eq!(initial["state"], "conflict");
    assert_eq!(initial["versions"].as_array().unwrap().len(), 2);
    assert_ne!(content(&a)?, content(&b)?);
    assert_eq!(
        run(&b, choose(&initial, false), false)
            .unwrap_err()
            .to_string(),
        "busy"
    );
    add(&b, "mine too")?;
    assert_eq!(
        run(&b, choose(&initial, false), true)
            .unwrap_err()
            .to_string(),
        "conflict_changed"
    );
    let next = tick(&b)?;
    add(&a, "other too")?;
    tick(&a)?;
    assert_eq!(
        run(&b, choose(&next, true), true).unwrap_err().to_string(),
        "conflict_changed"
    );
    let latest = tick(&b)?;
    assert_eq!(
        run(&b, choose(&next, true), true).unwrap_err().to_string(),
        "conflict_changed"
    );
    let expected = [content(&a)?, content(&b)?];
    drop(b);
    let b = Library::open(dir.path().join("b"))?;
    assert_eq!(run(&b, Action::Status, false)?, latest);
    let selected = run(&b, choose(&latest, false), true)?;
    assert_eq!(selected["state"], "changed");
    assert!(!cloud
        .path()
        .join("Polka/objects")
        .join(hash(b"mine"))
        .exists());
    assert_eq!(content(&a)?, content(&b)?);
    assert_eq!(tick(&a)?["state"], "ready");
    assert_eq!(tick(&b)?["state"], "ready");
    assert_eq!(
        run(&b, Action::Status, false)?["backups"],
        selected["backups"]
    );
    let mut recovered = BTreeSet::new();
    for file in fs::read_dir(selected["backups"].as_str().unwrap())? {
        let file = file?;
        assert!(latest["versions"].as_array().unwrap().iter().any(|v| file
            .file_name()
            .to_string_lossy()
            .contains(&v["id"].as_str().unwrap()[..7])));
        let fresh = Library::open(dir.path().join(files::uuid()))?;
        backup::restore(fresh.clone(), fs::File::open(file.path())?)?;
        assert!(backup::restore(b.clone(), fs::File::open(file.path())?).is_err());
        let index = expected
            .iter()
            .position(|v| *v == content(&fresh).unwrap())
            .unwrap();
        recovered.insert(index);
        let data = if index == 0 {
            b"other".as_slice()
        } else {
            b"mine"
        };
        assert_eq!(fs::read(fresh.file(&hash(data))?)?, data);
        assert_eq!(tick(&fresh)?["state"], "off");
    }
    assert_eq!(recovered, BTreeSet::from([0, 1]));
    Ok(())
}

#[test]
fn offline_heads_converge_only_after_local_choice_and_delayed_delivery() -> Result<()> {
    let dir = tempdir()?;
    let left = tempdir()?;
    let right = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    add(&a, "Initial")?;
    connect(&a, left.path())?;
    copy_folder(left.path(), right.path())?;
    assert_eq!(connect(&b, right.path())?["state"], "changed");
    let device_a = get(&a)?.device;
    let device_b = get(&b)?.device;
    let file_a = format!("Polka/heads/{device_a}.polka");
    let file_b = format!("Polka/heads/{device_b}.polka");
    let old_a = fs::read(left.path().join(&file_a))?;
    add(&a, "A offline")?;
    add(&b, "B offline")?;
    tick(&a)?;
    tick(&b)?;
    let a_branch = content(&a)?;
    let b_branch = content(&b)?;
    assert_ne!(a_branch, b_branch);
    fs::copy(right.path().join(&file_b), left.path().join(&file_b))?;
    fs::copy(left.path().join(&file_a), right.path().join(&file_a))?;
    let conflict = tick(&a)?;
    assert_eq!(conflict["state"], "conflict");
    assert_eq!(tick(&b)?["state"], "conflict");
    assert_eq!(content(&a)?, a_branch);
    assert_eq!(content(&b)?, b_branch);
    let stale_b = fs::read(right.path().join(&file_b))?;
    let selected = run(&a, choose(&conflict, true), true)?;
    assert_eq!(selected["state"], "ready");
    assert_eq!(
        fs::read_dir(selected["backups"].as_str().unwrap())?.count(),
        2
    );
    assert_eq!(fs::read(left.path().join(&file_b))?, stale_b);
    assert_eq!(tick(&b)?["state"], "conflict");
    let final_a = fs::read(left.path().join(&file_a))?;
    fs::write(right.path().join(&file_a), &old_a)?;
    assert_eq!(tick(&b)?["state"], "waiting");
    assert_eq!(content(&b)?, b_branch);
    fs::write(right.path().join(&file_a), &final_a)?;
    assert_eq!(tick(&b)?["state"], "changed");
    assert_eq!(content(&b)?, a_branch);
    // A joining device sees A's selection before the cloud delivered B's file.
    let third = tempdir()?;
    let c = Library::open(dir.path().join("c"))?;
    copy_folder(left.path(), third.path())?;
    fs::remove_file(third.path().join(&file_b))?;
    assert_eq!(connect(&c, third.path())?["state"], "waiting");
    assert_eq!(content(&c)?["items"], json!([]));
    fs::write(third.path().join(&file_b), stale_b)?;
    assert_eq!(tick(&c)?["state"], "changed");
    assert_eq!(content(&c)?, a_branch);
    Ok(())
}

#[test]
fn empty_first_device_can_be_seeded_but_an_explicit_deletion_is_not_a_blank_folder() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    let c = Library::open(dir.path().join("c"))?;
    connect(&a, cloud.path())?;
    add(&b, "On second machine")?;
    assert_eq!(connect(&b, cloud.path())?["state"], "ready");
    assert_eq!(tick(&a)?["state"], "changed");
    assert_eq!(content(&b)?, content(&a)?);
    call(&b, json!({"op":"trash","ids":[1],"trashed":true}))?;
    call(&b, json!({"op":"purge","ids":[1]}))?;
    tick(&b)?;
    assert_eq!(run(&a, Action::Tick, false)?["state"], "waiting");
    assert_ne!(content(&b)?, content(&a)?);
    assert_eq!(tick(&a)?["state"], "changed");
    assert_eq!(content(&b)?, content(&a)?);
    add(&c, "Unrelated")?;
    assert_eq!(connect(&c, cloud.path())?["state"], "conflict");
    assert_ne!(content(&b)?, content(&c)?);
    Ok(())
}

#[test]
fn no_drive_no_marker_or_corrupt_media_never_discards_local_data() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    add(&a, "Before")?;
    connect(&a, cloud.path())?;
    connect(&b, cloud.path())?;
    let old = content(&b)?;
    let token = b.sync_token();
    let data = b"unavailable attachment";
    a.upload(0, "later.txt", 0, data, 0)?;
    tick(&a)?;
    let file = cloud.path().join("Polka/objects").join(hash(data));
    fs::remove_file(&file)?;
    assert_eq!(tick(&b)?["state"], "waiting");
    assert_eq!(content(&b)?, old);
    fs::write(&file, b"broken")?;
    assert_eq!(tick(&b).unwrap_err().to_string(), "damaged");
    assert_eq!(content(&b)?, old);
    assert!(!b.file(&hash(data))?.exists());
    fs::write(&file, data)?;
    let p = get(&a)?;
    let head = cloud
        .path()
        .join("Polka/heads")
        .join(format!("{}.polka", p.device));
    let bytes = fs::read(&head)?;
    let mut broken = bytes.clone();
    *broken.last_mut().unwrap() = b'!';
    fs::write(&head, &broken)?;
    assert_eq!(tick(&b).unwrap_err().to_string(), "damaged");
    fs::write(&head, &bytes)?;
    let marker = cloud
        .path()
        .join("Polka")
        .join(format!("collection-{}.polka", p.collection));
    let marker_data = fs::read(&marker)?;
    fs::remove_file(&marker)?;
    assert_eq!(tick(&b).unwrap_err().to_string(), "folder_missing");
    assert!(!marker.exists());
    fs::write(&marker, &marker_data)?;
    fs::rename(cloud.path().join("Polka"), cloud.path().join("gone"))?;
    assert_eq!(tick(&b).unwrap_err().to_string(), "folder_missing");
    assert!(!cloud.path().join("Polka").exists());
    assert_eq!(run(&b, Action::Status, false)?["state"], "waiting");
    assert_eq!(content(&b)?, old);
    assert_eq!(b.sync_token(), token);
    fs::rename(cloud.path().join("gone"), cloud.path().join("Polka"))?;
    assert_eq!(tick(&b)?["state"], "changed");
    assert_eq!(fs::read(b.file(&hash(data))?)?, data);
    assert_eq!(content(&b)?, content(&a)?);
    Ok(())
}

#[test]
fn invalid_schema_rolls_back_and_a_concurrent_capture_wins_the_lock() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    add(&a, "Original")?;
    connect(&a, cloud.path())?;
    connect(&b, cloud.path())?;
    let original = content(&b)?;
    let token = b.sync_token();
    let folder = Folder::open(&b, cloud.path(), false)?;
    let mut p = get(&b)?;
    let mut broken = original.clone();
    broken["items"][0]["folder"] = json!(777);
    let invalid = Catalog::new(broken)?;
    let mut pass = Pass {
        lib: &b,
        p: &mut p,
        folder: &folder,
        heads: folder.heads()?,
        token: token.clone(),
    };
    assert_eq!(
        pass.apply(&invalid, false).unwrap_err().to_string(),
        "damaged"
    );
    assert_eq!(b.sync_token(), token);
    assert_eq!(content(&b)?, original);
    let valid = Catalog::new(original)?;
    add(&b, "During I/O")?;
    assert_eq!(pass.apply(&valid, false).unwrap_err().to_string(), "busy");
    add(&a, "On A")?;
    tick(&a)?;
    assert_eq!(tick(&b)?["state"], "conflict");
    assert_eq!(content(&b)?["items"][0]["body"], "During I/O");
    Ok(())
}

#[test]
fn refuses_database_paths_foreign_directories_and_changed_collection_id() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    assert_eq!(
        connect(&a, &a.root).unwrap_err().to_string(),
        "invalid_folder"
    );
    assert_eq!(
        connect(&a, &a.root.join("files")).unwrap_err().to_string(),
        "invalid_folder"
    );
    fs::create_dir(cloud.path().join("Polka"))?;
    fs::write(cloud.path().join("Polka/other"), b"mine")?;
    assert_eq!(
        connect(&a, cloud.path()).unwrap_err().to_string(),
        "invalid_folder"
    );
    assert_eq!(fs::read(cloud.path().join("Polka/other"))?, b"mine");
    fs::rename(cloud.path().join("Polka"), cloud.path().join("other"))?;
    add(&a, "Here")?;
    connect(&a, cloud.path())?;
    assert_eq!(
        connect(&b, &cloud.path().join("Polka"))
            .unwrap_err()
            .to_string(),
        "invalid_folder"
    );
    fs::rename(cloud.path().join("Polka"), cloud.path().join("previous"))?;
    add(&b, "There")?;
    connect(&b, cloud.path())?;
    assert_eq!(tick(&a).unwrap_err().to_string(), "invalid_folder");
    assert_eq!(content(&a)?["items"][0]["body"], "Here");
    assert_eq!(content(&b)?["items"][0]["body"], "There");
    Ok(())
}

#[test]
fn swapping_the_collection_after_reading_heads_prevents_uploading_local_media() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    connect(&a, cloud.path())?;
    let data = b"only for the first collection";
    a.upload(0, "private.bin", 0, data, 0)?;
    let stale = Folder::open(&a, cloud.path(), false)?;
    let heads = stale.heads()?;
    let head = heads.values().next().unwrap();
    let previous = stale.read(head)?;
    let catalog = Catalog::new(a.archive_snapshot()?)?;
    fs::rename(cloud.path().join("Polka"), cloud.path().join("previous"))?;
    add(&b, "Other collection")?;
    connect(&b, cloud.path())?;
    let other_heads = inspect(&b, cloud.path())?;
    clear_bytes();
    assert_eq!(
        stale.transfer(&a, &catalog, true).unwrap_err().to_string(),
        "invalid_folder"
    );
    assert_eq!(hashed_bytes(), 0);
    assert_eq!(
        stale
            .publish(head, &previous, &heads, || Ok(()))
            .unwrap_err()
            .to_string(),
        "invalid_folder"
    );
    assert!(other_heads == inspect(&b, cloud.path())?);
    assert_eq!(fs::read_dir(cloud.path().join("Polka/objects"))?.count(), 0);
    assert_eq!(fs::read_dir(cloud.path().join("Polka/heads"))?.count(), 1);
    assert_eq!(fs::read(a.file(&hash(data))?)?, data);
    Ok(())
}

#[cfg(unix)]
#[test]
fn symlink_instead_of_an_object_is_refused() -> Result<()> {
    use std::os::unix::fs::symlink;
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    let data = b"do not follow";
    a.upload(0, "example.txt", 0, data, 0)?;
    connect(&a, cloud.path())?;
    let dst = cloud.path().join("Polka/objects").join(hash(data));
    fs::remove_file(&dst)?;
    symlink(a.file(&hash(data))?, &dst)?;
    assert_eq!(
        connect(&b, cloud.path()).unwrap_err().to_string(),
        "invalid_folder"
    );
    assert!(content(&b)?["items"].as_array().unwrap().is_empty());
    assert!(!b.file(&hash(data))?.exists());
    Ok(())
}

#[test]
fn fractional_ink_points_survive_a_round_trip() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    let points = (1..800)
        .map(|i| [i as f64 / 7.34, (i as f64 * 12.23).sin()])
        .collect::<Vec<_>>();
    let scene = json!({"nodes":[{"id":"a","kind":"ink","w":140,"h":60,"points":points,"weight":1.5}],"edges":[]});
    call(
        &a,
        json!({"op":"saveBoard","name":"Board","scope":0,"scene":scene}),
    )?;
    connect(&a, cloud.path())?;
    assert_eq!(connect(&b, cloud.path())?["state"], "changed");
    assert_eq!(content(&a)?, content(&b)?);
    Ok(())
}

#[test]
fn failed_first_write_preserves_the_creators_right_to_retry_after_disconnect() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    add(&a, "First")?;
    let folder = Folder::open(&a, cloud.path(), true)?;
    let mut profile = Profile::new(&*a.conn()?, cloud.path().into(), &folder)?;
    let heads = folder.heads()?;

    // Simulate a drive whose heads directory disappeared after enumeration,
    // before Polka could finish writing the very first snapshot.
    let target = cloud.path().join("Polka/heads");
    let parked = cloud.path().join("parked");
    fs::rename(&target, &parked)?;
    let mut pass = Pass {
        lib: &a,
        p: &mut profile,
        folder: &folder,
        heads,
        token: a.sync_token(),
    };
    assert!(pass.step(None, true).is_err());
    run(&a, Action::Disconnect, false)?;
    drop(a);
    fs::rename(&parked, &target)?;

    assert_eq!(connect(&b, cloud.path())?["state"], "waiting");
    let a = Library::open(dir.path().join("a"))?;
    assert_eq!(connect(&a, cloud.path())?["state"], "ready");
    assert_eq!(tick(&b)?["state"], "changed");
    assert_eq!(content(&a)?, content(&b)?);
    Ok(())
}

#[test]
fn an_interrupted_creator_can_bootstrap_but_missing_heads_are_not_a_reset() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    add(&a, "First")?;
    let folder = Folder::open(&a, cloud.path(), true)?;
    assert!(folder.heads()?.is_empty());
    drop(a); // the marker exists but the first connect did not finish
    assert_eq!(connect(&b, cloud.path())?["state"], "waiting");
    let a = Library::open(dir.path().join("a"))?;
    Profile::new(&*a.conn()?, cloud.path().into(), &folder)?;
    run(&a, Action::Disconnect, false)?;
    assert_eq!(connect(&a, cloud.path())?["state"], "ready");
    assert_eq!(tick(&b)?["state"], "changed");
    let name = format!("{}.polka", get(&a)?.device);
    let path = cloud.path().join("Polka/heads").join(name);
    let bytes = fs::read(&path)?;
    fs::remove_file(&path)?;
    assert_eq!(tick(&a)?["state"], "waiting");
    run(&a, Action::Disconnect, false)?;
    assert_eq!(connect(&a, cloud.path())?["state"], "waiting");
    assert!(!path.exists());
    fs::write(&path, bytes)?;
    assert_eq!(tick(&a)?["state"], "ready");
    assert_eq!(content(&a)?, content(&b)?);
    Ok(())
}

// Both peers have seen A2, then the cloud on A temporarily rolls back to
// A1. Disconnect + reconnect must neither trust A1 nor issue a different A2.
fn delayed_reconnect(b_edits: bool) -> Result<()> {
    let dir = tempdir()?;
    let left = tempdir()?;
    let right = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    add(&a, "v1")?;
    connect(&a, left.path())?;
    let writer = get(&a)?.device;
    let file = format!("Polka/heads/{writer}.polka");
    let v1 = fs::read(left.path().join(&file))?;
    add(&a, "v2")?;
    tick(&a)?;
    copy_folder(left.path(), right.path())?;
    connect(&b, right.path())?;
    assert_eq!(content(&b)?["items"][0]["body"], "v2");
    let v2 = fs::read(left.path().join(&file))?;
    fs::write(left.path().join(&file), &v1)?;
    assert_eq!(tick(&a)?["state"], "waiting");
    run(&a, Action::Disconnect, false)?;
    drop(a);
    let a = Library::open(dir.path().join("a"))?;
    add(&a, "v3")?;
    assert_eq!(connect(&a, left.path())?["state"], "waiting");
    assert_eq!(fs::read(left.path().join(&file))?, v1);
    assert_eq!(content(&a)?["items"][0]["body"], "v3");
    fs::write(left.path().join(&file), v2)?;
    let choices = tick(&a)?;
    assert_eq!(choices["state"], "conflict");
    assert_eq!(run(&a, choose(&choices, true), true)?["state"], "ready");
    assert_eq!(inspect(&a, left.path())?[&writer].clock[&writer], 3);
    if b_edits {
        // B1 derives from the old A2. It is concurrent with A3 and cannot
        // silently replace the version A just chose.
        add(&b, "From old v2")?;
        tick(&b)?;
        let other = format!("Polka/heads/{}.polka", get(&b)?.device);
        fs::copy(right.path().join(&other), left.path().join(&other))?;
        let again = tick(&a)?;
        assert_eq!(again["state"], "conflict");
        assert_eq!(content(&a)?["items"][0]["body"], "v3");
        assert_eq!(content(&b)?["items"][0]["body"], "From old v2");
        assert_eq!(run(&a, choose(&again, true), true)?["state"], "ready");
    }
    fs::copy(left.path().join(&file), right.path().join(&file))?;
    assert_eq!(tick(&b)?["state"], "changed");
    assert_eq!(content(&a)?, content(&b)?);
    assert_eq!(content(&b)?["items"][0]["body"], "v3");
    Ok(())
}

#[test]
fn reconnect_rejects_an_old_head_and_never_reuses_an_issued_version() -> Result<()> {
    delayed_reconnect(false)
}

#[test]
fn a_concurrent_edit_based_on_a_stale_head_cannot_undo_a_confirmed_choice() -> Result<()> {
    delayed_reconnect(true)
}

#[test]
fn reservation_survives_an_interrupted_publication_and_disconnect() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    add(&a, "v1")?;
    connect(&a, cloud.path())?;
    let profile = get(&a)?;
    assert_eq!(profile.next_sequence(&a, &profile.clock)?, 2);
    run(&a, Action::Disconnect, false)?;
    connect(&a, cloud.path())?;
    add(&a, "after interruption")?;
    tick(&a)?;
    assert_eq!(get(&a)?.clock[&profile.device], 3);
    Ok(())
}

#[test]
fn choosing_remote_requires_a_writable_head_before_replacing_local_data() -> Result<()> {
    let dir = tempdir()?;
    let left = tempdir()?;
    let right = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    add(&a, "Base")?;
    connect(&a, left.path())?;
    copy_folder(left.path(), right.path())?;
    connect(&b, right.path())?;
    add(&a, "A")?;
    tick(&a)?;
    add(&b, "B")?;
    tick(&b)?;
    let file = left
        .path()
        .join(format!("Polka/heads/{}.polka", get(&a)?.device));
    let other = format!("Polka/heads/{}.polka", get(&b)?.device);
    fs::copy(right.path().join(&other), left.path().join(&other))?;
    let conflict = tick(&a)?;
    let before = content(&a)?;
    let token = a.sync_token();
    let original = fs::metadata(&file)?.permissions();
    let mut ro = original.clone();
    ro.set_readonly(true);
    fs::set_permissions(&file, ro)?;
    let result = run(&a, choose(&conflict, false), true);
    fs::set_permissions(&file, original)?;
    assert_eq!(result.unwrap_err().to_string(), "io");
    assert_eq!(run(&a, Action::Status, false)?, conflict);
    assert_eq!(a.sync_token(), token);
    assert_eq!(content(&a)?, before);
    assert_eq!(run(&a, choose(&conflict, false), true)?["state"], "changed");
    assert_eq!(run(&a, Action::Status, false)?["state"], "ready");
    assert_eq!(content(&a)?, content(&b)?);
    Ok(())
}

#[test]
fn expanded_unicode_url_round_trips_through_the_folder_and_a_conflict_zip() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    let c = Library::open(dir.path().join("c"))?;
    call(&a, json!({"op":"previews","done":false}))?;
    let link = format!("https://example.invalid/{}", "ч".repeat(3000));
    call(&a, json!({"op":"add","items":[{"url":link}]}))?;
    let original = content(&a)?;
    assert!(original["items"][0]["url"].as_str().unwrap().len() > 16384);
    connect(&a, cloud.path())?;
    assert_eq!(connect(&b, cloud.path())?["state"], "changed");
    assert_eq!(content(&b)?, original);
    add(&b, "edited B")?;
    tick(&b)?;
    add(&a, "local edit")?;
    let before = content(&a)?;
    let conflict = tick(&a)?;
    let status = run(&a, choose(&conflict, false), true)?;
    let archive = fs::read_dir(status["backups"].as_str().unwrap())?
        .filter_map(Result::ok)
        .find(|e| e.file_name().to_string_lossy().contains("-local-"))
        .context("missing local backup")?;
    backup::restore(c.clone(), fs::File::open(archive.path())?)?;
    assert_eq!(content(&c)?, before);
    Ok(())
}

fn clear_bytes() {
    files::HASHED_BYTES.with(|n| n.set(0));
}
fn hashed_bytes() -> u64 {
    files::HASHED_BYTES.with(std::cell::Cell::get)
}

fn rewrite_same_stamp(path: &Path, data: &[u8]) -> Result<()> {
    use std::io::Write;
    let original = fs::metadata(path)?;
    assert_eq!(original.len(), data.len() as u64);
    let mut file = fs::OpenOptions::new().write(true).open(path)?;
    file.write_all(data)?;
    file.sync_all()?;
    file.set_modified(original.modified()?)?;
    drop(file);
    assert_eq!(fs::metadata(path)?.modified()?, original.modified()?);
    Ok(())
}

#[test]
fn rapid_note_edits_do_not_reread_previously_sent_media() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    const COUNT: usize = 12;
    const SIZE: usize = 128 * 1024;
    for n in 0..COUNT {
        a.upload(0, "bin.dat", 0, &vec![n as u8; SIZE], 0)?;
    }
    clear_bytes();
    connect(&a, cloud.path())?;
    assert_eq!(hashed_bytes(), (COUNT * SIZE) as u64);
    let cached = verified::count(&a.sync_token().0);
    let first = hash(&vec![0; SIZE]);
    let paths = [
        a.file(&first)?,
        cloud.path().join("Polka/objects").join(&first),
    ];
    let supported = paths.iter().all(|p| {
        fs::File::open(p)
            .ok()
            .and_then(|f| verified::Stamp::current(&f))
            .is_some()
    });
    if supported && !cfg!(target_os = "linux") {
        assert!(cached > 0);
    }
    // Unsupported metadata is allowed to fall back to hashing both files.
    // Count actual reads instead of using a flaky CI wall-time threshold.
    for index in 0..3 {
        add(&a, &format!("Note {index}"))?;
        let cached = verified::count(&a.sync_token().0);
        clear_bytes();
        assert_eq!(tick(&a)?["state"], "ready");
        assert!(hashed_bytes() <= ((COUNT - cached) * SIZE * 2) as u64);
        if supported {
            assert!(verified::count(&a.sync_token().0) > 0);
        }
    }
    assert_eq!(
        fs::read_dir(cloud.path().join("Polka/objects"))?.count(),
        COUNT
    );
    run(&a, Action::Disconnect, false)?;
    assert_eq!(verified::count(&a.sync_token().0), 0);
    connect(&a, cloud.path())?;
    add(&a, "Fresh connection")?;
    clear_bytes();
    tick(&a)?;
    assert_eq!(hashed_bytes(), (COUNT * SIZE * 2) as u64);
    drop(a);
    let a = Library::open(dir.path().join("a"))?;
    add(&a, "Fresh process")?;
    clear_bytes();
    tick(&a)?;
    assert_eq!(hashed_bytes(), (COUNT * SIZE * 2) as u64);
    Ok(())
}

#[test]
fn sender_detects_in_place_corruption_despite_same_length_and_mtime() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let data = b"normal";
    a.upload(0, "a.bin", 0, data, 0)?;
    connect(&a, cloud.path())?;
    let external = cloud.path().join("Polka/objects").join(hash(data));
    let local = a.file(&hash(data))?;
    for path in [&external, &local] {
        let before = inspect(&a, cloud.path())?;
        rewrite_same_stamp(path, b"broken")?;
        add(&a, "Do not publish while corrupt")?;
        assert_eq!(tick(&a).unwrap_err().to_string(), "damaged");
        assert!(before == inspect(&a, cloud.path())?);
        rewrite_same_stamp(path, data)?;
        assert_eq!(tick(&a)?["state"], "ready");
    }
    // An atomic replacement can preserve size and mtime, but not file ID.
    let replacement = dir.path().join("replacement");
    fs::write(&replacement, b"broken")?;
    fs::OpenOptions::new()
        .write(true)
        .open(&replacement)?
        .set_modified(fs::metadata(&external)?.modified()?)?;
    fs::rename(replacement, &external)?;
    add(&a, "Later")?;
    assert_eq!(tick(&a).unwrap_err().to_string(), "damaged");
    Ok(())
}

#[test]
fn a_download_never_uses_an_uploads_proof_even_for_existing_files() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    let b = Library::open(dir.path().join("b"))?;
    let data = b"normal";
    a.upload(0, "a.bin", 0, data, 0)?;
    connect(&a, cloud.path())?;
    let id = b.store(data)?;
    clear_bytes();
    assert_eq!(connect(&b, cloud.path())?["state"], "changed");
    assert_eq!(hashed_bytes(), 2 * data.len() as u64);
    add(&b, "On B")?;
    tick(&b)?;
    let old = content(&a)?;
    let external = cloud.path().join("Polka/objects").join(&id);
    let local = a.file(&id)?;
    for path in [&external, &local] {
        rewrite_same_stamp(path, b"broken")?;
        clear_bytes();
        assert_eq!(tick(&a).unwrap_err().to_string(), "damaged");
        assert!(hashed_bytes() >= data.len() as u64);
        assert_eq!(content(&a)?, old);
        rewrite_same_stamp(path, data)?;
    }
    clear_bytes();
    assert_eq!(tick(&a)?["state"], "changed");
    assert_eq!(hashed_bytes(), 2 * data.len() as u64);
    assert_eq!(content(&a)?, content(&b)?);
    Ok(())
}

#[test]
fn an_interrupted_transfer_reuses_only_completed_objects() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(dir.path().join("a"))?;
    a.upload(0, "a.bin", 0, b"first", 0)?;
    a.upload(0, "b.bin", 0, b"other", 0)?;
    let mut ids = [hash(b"first"), hash(b"other")];
    ids.sort();
    let local = a.file(&ids[1])?;
    let parked = dir.path().join("parked");
    fs::rename(&local, &parked)?;
    assert_eq!(
        connect(&a, cloud.path()).unwrap_err().to_string(),
        "damaged"
    );
    assert!(inspect(&a, cloud.path())?.is_empty());
    let objects = cloud.path().join("Polka/objects");
    let first = objects.join(&ids[0]);
    let modified = fs::metadata(&first)?.modified()?;
    assert!(!objects.join(&ids[1]).exists());
    let cached = verified::count(&a.sync_token().0);
    fs::rename(parked, local)?;
    clear_bytes();
    assert_eq!(tick(&a)?["state"], "ready");
    assert_eq!(hashed_bytes(), if cached == 1 { 5 } else { 15 });
    assert_eq!(fs::metadata(&first)?.modified()?, modified);
    assert_eq!(fs::read_dir(objects)?.count(), 2);
    Ok(())
}
