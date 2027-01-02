use super::*;
use crate::{
    backup,
    store::{entity_version, generation, hash, Library},
};
use std::fs;
use tempfile::tempdir;

fn request(lib: &Shared, mut input: Value) -> Result<Value> {
    input["generation"] = json!(generation(&*lib.conn()?)?);
    lib.execute(serde_json::from_value(input)?)
}

fn add(lib: &Shared, text: &str) -> Result<()> {
    request(lib, json!({"op":"add","items":[{"body":text}]}))?;
    Ok(())
}

fn manager(path: &Path) -> Result<Arc<Manager>> {
    Ok(Manager::new(Library::open(path.into())?, None))
}

fn status(m: &Manager) -> Result<Value> {
    m.run("status", None, Value::Null, None)
}

fn choose(m: &Manager, path: &Path) -> Result<Value> {
    m.run("choose", None, Value::Null, Some(path.into()))
}

fn connect(m: &Manager, path: &Path) -> Result<Location> {
    let candidate = choose(m, path)?;
    m.run(
        "configure",
        None,
        json!({"pending":candidate["pending"]}),
        None,
    )?;
    Profile::load(&m.lib, false)?
        .destination
        .context("not configured")
}

fn create(m: &Manager, at: i64, kind: Kind) -> Result<String> {
    m.create(
        &mut m.session.lock().unwrap(),
        &mut Profile::load(&m.lib, false)?,
        kind,
        at,
    )
}

fn normalized(lib: &Shared) -> Result<Value> {
    let mut state = lib.archive_snapshot()?;
    state["rev"] = json!(0);
    Ok(state)
}

#[test]
fn picking_and_forecasting_are_read_only_until_explicit_save() -> Result<()> {
    let local = tempdir()?;
    let disk = tempdir()?;
    let m = manager(local.path())?;
    add(&m.lib, "Later")?;
    let off = status(&m)?;
    assert_eq!(off["state"], "off");
    assert_eq!(off["frequency"], "daily");
    assert_eq!(off["days"], 1);
    assert_eq!(off["upgrades"], json!([]));
    let at = now() + DAY;
    m.tick(at)?;
    assert!(m.run("create", None, Value::Null, None).is_err());
    assert!(m
        .run("configure", None, json!({"path":disk.path()}), None)
        .is_err());
    let first = choose(&m, disk.path())?;
    assert_eq!(first["space"]["current"], 0);
    assert!(first["space"]["peak"].as_u64().unwrap() > 0);
    let next = choose(&m, disk.path())?;
    assert!(m
        .run("configure", None, json!({"pending":first["pending"]}), None)
        .is_err());
    for days in RETENTION {
        for frequency in ["manual", "6h", "daily", "weekly"] {
            let estimate = m.run(
                "estimate",
                None,
                json!({"days":days,"frequency":frequency,"pending":next["pending"]}),
                None,
            )?;
            assert_eq!(estimate["days"], days);
            assert_eq!(estimate["frequency"], frequency);
        }
    }
    for bad in [
        json!({"days":0,"frequency":"daily"}),
        json!({"days":1,"frequency":"1h"}),
    ] {
        assert!(m.run("configure", None, bad, None).is_err());
    }
    assert_eq!(status(&m)?["state"], "off");
    assert!(!local.path().join(profile_name(false)).exists());
    assert_eq!(fs::read_dir(disk.path())?.count(), 0);
    Ok(())
}

#[test]
fn schedule_catches_up_once_after_restart_and_rechecks_an_unchanged_catalog() -> Result<()> {
    let local = tempdir()?;
    let disk = tempdir()?;
    let m = manager(local.path())?;
    add(&m.lib, "First")?;
    let location = connect(&m, disk.path())?;
    let start = now() + DAY;
    m.tick(start)?;
    let first = status(&m)?;
    assert_eq!(first["state"], "ready");
    assert_eq!(first["copies"][0]["kind"], "scheduled");
    assert_eq!(first["nextAt"], start + DAY);
    assert_eq!(first["space"]["peak"], 0);
    drop(m);
    let m = manager(local.path())?;
    m.tick(start + DAY - 1)?;
    assert_eq!(status(&m)?["verifiedAt"], start);
    m.tick(start + 5 * DAY)?;
    let current = status(&m)?;
    assert_eq!(current["copies"], first["copies"]);
    assert_eq!(current["verifiedAt"], start + 5 * DAY);
    assert_eq!(current["changedAt"], start);
    assert_eq!(location.open(false)?.list()?.copies.len(), 1);
    m.run(
        "configure",
        None,
        json!({"frequency":"manual","days":1}),
        None,
    )?;
    add(&m.lib, "Second")?;
    m.tick(start + 7 * DAY)?;
    assert_eq!(status(&m)?["verifiedAt"], start + 5 * DAY);
    m.run("configure", None, json!({"frequency":"6h","days":7}), None)?;
    m.tick(start + 5 * DAY + DAY / 4)?;
    assert_eq!(status(&m)?["copies"].as_array().unwrap().len(), 2);
    m.run(
        "configure",
        None,
        json!({"frequency":"weekly","days":1}),
        None,
    )?;
    assert_eq!(status(&m)?["copies"].as_array().unwrap().len(), 2);
    m.tick(start + 12 * DAY)?;
    assert_eq!(status(&m)?["copies"].as_array().unwrap().len(), 2);
    m.tick(start + 13 * DAY)?;
    assert_eq!(status(&m)?["copies"].as_array().unwrap().len(), 1);
    m.run("disconnect", None, Value::Null, None)?;
    m.tick(start + 100 * DAY)?;
    assert_eq!(status(&m)?["state"], "off");
    assert_eq!(location.open(false)?.list()?.copies.len(), 1);
    Ok(())
}

#[test]
fn changed_card_reuses_unmodified_groups_and_physical_files() -> Result<()> {
    let local = tempdir()?;
    let disk = tempdir()?;
    let m = manager(local.path())?;
    {
        let db = m.lib.conn()?;
        db.execute_batch(
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<650)
           INSERT INTO items(kind,title,body,created,updated)
           SELECT 'note','Card '||i,'Repeat for compression '||i,1,1 FROM n",
        )?;
        m.lib.changed(&db);
    }
    m.lib.upload(0, "test.bin", 0, b"one physical object", 0)?;
    let location = connect(&m, disk.path())?;
    let at = now() + DAY;
    let first = create(&m, at, Kind::Manual)?;
    let vault = location.open(false)?;
    let earlier = vault.version(&first)?;
    let before = vault.load(&earlier.manifest)?;
    assert_eq!(earlier.manifest.content.format, 3);
    assert_eq!(earlier.manifest.content.chunks.len(), 4);
    let key = hash(b"one physical object");
    let file = vault.objects.path.join(&key);
    let stamp = file.metadata()?.modified()?;
    {
        let db = m.lib.conn()?;
        db.execute("UPDATE items SET title='Edited' WHERE id=123", [])?;
        m.lib.changed(&db);
    }
    let second = create(&m, at + 1, Kind::Manual)?;
    let later = vault.version(&second)?;
    assert_eq!(
        earlier
            .manifest
            .content
            .chunks
            .iter()
            .zip(&later.manifest.content.chunks)
            .filter(|(a, b)| a.hash != b.hash)
            .count(),
        1
    );
    assert_eq!(file.metadata()?.modified()?, stamp);
    assert_eq!(fs::read(&file)?, b"one physical object");
    assert_eq!(vault.load(&earlier.manifest)?, before);
    assert_eq!(vault.load(&later.manifest)?, normalized(&m.lib)?);
    let protected = create(&m, at + 2, Kind::BeforeRestore)?;
    let foreign = vault.objects.path.join(hash(b"not managed"));
    fs::write(&foreign, b"not managed")?;
    let zip = location.path().join("manual.zip");
    fs::write(&zip, b"manual")?;
    add(&m.lib, "Another change")?;
    let latest = create(&m, at + 2 * DAY, Kind::Scheduled)?;
    assert!(vault.version(&first).is_err());
    assert!(vault.version(&second).is_err());
    assert_eq!(vault.list()?.copies.len(), 2);
    assert_eq!(
        vault.load(&vault.version(&protected)?.manifest)?,
        vault.load(&later.manifest)?
    );
    assert_eq!(
        vault.load(&vault.version(&latest)?.manifest)?,
        normalized(&m.lib)?
    );
    assert_eq!(fs::read(foreign)?, b"not managed");
    assert_eq!(fs::read(zip)?, b"manual");
    assert_eq!(file.metadata()?.modified()?, stamp);
    Ok(())
}

#[test]
fn offline_or_replaced_drive_does_not_reset_the_last_success_or_create_directories() -> Result<()> {
    let root = tempdir()?;
    let disk = root.path().join("external");
    let detached = root.path().join("detached");
    fs::create_dir(&disk)?;
    let m = manager(&root.path().join("live"))?;
    let location = connect(&m, &disk)?;
    let at = now() + DAY;
    let first = create(&m, at, Kind::Manual)?;
    fs::rename(&disk, &detached)?;
    add(&m.lib, "New")?;
    assert!(m.tick(at + DAY).is_err());
    assert!(!disk.exists());
    let inactive = status(&m)?;
    assert_eq!(inactive["state"], "offline");
    assert_eq!(inactive["verifiedAt"], at);
    assert!(inactive["space"].is_null());
    fs::create_dir(&disk)?;
    assert!(m.tick(at + DAY + 1).is_err());
    assert_eq!(fs::read_dir(&disk)?.count(), 0);
    fs::remove_dir(&disk)?;
    fs::rename(&detached, &disk)?;
    assert!(location.open(false)?.version(&first).is_ok());
    m.tick(at + DAY + 2)?;
    assert_eq!(status(&m)?["verifiedAt"], at + DAY + 2);
    assert_eq!(status(&m)?["state"], "ready");
    Ok(())
}

#[test]
fn format_four_survives_disaster_recovery_selection_and_rollback() -> Result<()> {
    let dir = tempdir()?;
    let disk = tempdir()?;
    let source = manager(&dir.path().join("source"))?;
    for op in [
        json!({"op":"folder","name":"Root"}),
        json!({"op":"createTag","name":"Physics","color":"#bbaacc"}),
        json!({"op":"add","folder":1,"plan":1,"items":[{"body":"First","tag_ids":[1]},{"body":"Second"}]}),
        json!({"op":"done","plan":1,"id":2,"done":true}),
        json!({"op":"arrange","scope":1,"ids":[2,1]}),
        json!({"op":"saveBoard","name":"Study","scope":1,"board_format":4,
            "scene":{"nodes":[{"id":"a","kind":"card","item":1,"w":180,"h":140,"done":true}],"edges":[]}}),
        json!({"op":"saveBoard","name":"Removed","scope":1,"board_format":4,
            "scene":{"nodes":[{"id":"b","kind":"note","w":140,"h":90,"link":{"board":1,"node":"a"}}],"edges":[]}}),
        json!({"op":"trashBoard","id":2}),
        json!({"op":"trash","ids":[2],"trashed":true}),
    ] {
        let mut op = op;
        if op["op"] == "trashBoard" {
            op["version"] = json!(entity_version(&*source.lib.conn()?, "board", 2)?);
        }
        request(&source.lib, op)?;
    }
    source
        .lib
        .upload(1, "raw.txt", 0, b"private attachment", 0)?;
    let expected = normalized(&source.lib)?;
    assert_eq!(expected["format"], 4);
    let loc = connect(&source, disk.path())?;
    let result = source.run("create", None, Value::Null, None)?;
    let id = result["copies"][0]["id"].as_str().unwrap();
    let vault = loc.open(false)?;
    let content = vault.load(&vault.version(id)?.manifest)?;
    assert_eq!(content, expected);
    let encoded = content.to_string();
    for secret in [
        &source.lib.key,
        &source.lib.clip,
        "agentMode",
        "generation",
        "identity",
        "deviceKeys",
    ] {
        assert!(!encoded.contains(secret));
    }
    let archive = backup::snapshot_zip(&source.lib, &content, backup::LIMITS, |k| {
        vault.objects.file(k)
    })?;
    let clean = Library::open(dir.path().join("portable"))?;
    assert_eq!(backup::restore(clean.clone(), archive.reopen()?)?, 3);
    assert_eq!(normalized(&clean)?, expected);

    let target = manager(&dir.path().join("replacement"))?;
    add(&target.lib, "Current")?;
    let original = normalized(&target.lib)?;
    let borrowed = target.run("browse", None, Value::Null, Some(disk.path().join(FOLDER)))?;
    assert_eq!(borrowed["copies"], result["copies"]);
    let preview = target.run("preview", Some(id), json!({"query":"First"}), None)?;
    assert_eq!(preview["items"], 3);
    assert_eq!(preview["boards"], 2);
    assert_eq!(normalized(&target.lib)?, original);
    let restore = |id: &str, rev: &Value| {
        target.run(
            "restore",
            Some(id),
            json!({
                "kind":"library","confirm":true,"revision":rev
            }),
            None,
        )
    };
    assert_eq!(
        code(&restore(id, &preview["revision"]).unwrap_err()),
        "unavailable"
    );
    assert_eq!(normalized(&target.lib)?, original);
    let own = connect(&target, disk.path())?;
    assert_ne!(own.path(), loc.path());
    assert_eq!(status(&target)?["copies"], json!([]));
    let copied = target.run(
        "restore",
        Some(id),
        json!({
            "kind":"card","id":1,"confirm":true,"revision":preview["revision"]
        }),
        None,
    )?;
    assert_ne!(copied["id"], 1);
    let after_copy = normalized(&target.lib)?;
    assert_eq!(after_copy["items"].as_array().unwrap().len(), 2);
    assert_eq!(
        code(&restore(id, &preview["revision"]).unwrap_err()),
        "stale"
    );
    let preview = target.run("preview", Some(id), json!({}), None)?;
    let applied = restore(id, &preview["revision"])?;
    assert_eq!(normalized(&target.lib)?, expected);
    assert_eq!(
        fs::read(target.lib.file(&hash(b"private attachment"))?)?,
        b"private attachment"
    );
    let checkpoint = applied["checkpoint"]
        .as_str()
        .context("missing checkpoint")?;
    let rollback = target.run("preview", Some(checkpoint), json!({}), None)?;
    restore(checkpoint, &rollback["revision"])?;
    assert_eq!(normalized(&target.lib)?, after_copy);
    assert_eq!(status(&target)?["copies"][0]["protected"], true);
    assert_eq!(status(&source)?["copies"], result["copies"]);
    Ok(())
}

#[test]
fn corrupt_media_and_damaged_groups_never_advance_success_or_prune_healthy_dates() -> Result<()> {
    let local = tempdir()?;
    let disk = tempdir()?;
    let m = manager(local.path())?;
    let location = connect(&m, disk.path())?;
    let at = now() + DAY;
    add(&m.lib, "Healthy")?;
    let good = create(&m, at, Kind::Manual)?;
    m.lib.upload(0, "current.txt", 0, b"correct", 0)?;
    let later = create(&m, at + 1, Kind::Manual)?;
    let vault = location.open(false)?;
    let attachment = vault.objects.path.join(hash(b"correct"));
    fs::write(&attachment, b"damaged")?;
    let live = normalized(&m.lib)?;
    assert_eq!(
        code(&create(&m, at + 2 * DAY, Kind::Scheduled).unwrap_err()),
        "damaged"
    );
    assert_eq!(status(&m)?["verifiedAt"], at + 1);
    assert_eq!(status(&m)?["state"], "damaged");
    assert!(m.run("preview", Some(&later), json!({}), None).is_err());
    assert!(m.run("preview", Some(&good), json!({}), None).is_ok());
    fs::write(&attachment, b"correct")?;
    let version = vault.version(&later)?;
    let block = vault
        .objects
        .path
        .join(&version.manifest.content.chunks.last().unwrap().hash);
    let original = fs::read(&block)?;
    fs::write(&block, vec![1; original.len()])?;
    assert!(create(&m, at + 2 * DAY, Kind::Scheduled).is_err());
    assert_eq!(vault.list()?.copies.len(), 2);
    assert_eq!(normalized(&m.lib)?, live);
    fs::write(&block, original)?;
    let manifest = location
        .path()
        .join("versions")
        .join(format!("{later}.json"));
    fs::write(&manifest, b"broken")?;
    assert_eq!(status(&m)?["state"], "damaged");
    assert_eq!(status(&m)?["copies"][0]["id"], good);
    add(&m.lib, "Third")?;
    create(&m, at + 3 * DAY, Kind::Scheduled)?;
    assert!(vault.version(&good).is_ok());
    assert_eq!(fs::read(manifest)?, b"broken");
    Ok(())
}

#[test]
fn stage_failure_or_bad_source_cannot_publish_or_overwrite_a_manifest() -> Result<()> {
    let local = tempdir()?;
    let disk = tempdir()?;
    let m = manager(local.path())?;
    let location = connect(&m, disk.path())?;
    let at = now() + DAY;
    let healthy = create(&m, at, Kind::Manual)?;
    let directory = disk::Dir::open(&location.path().join("versions"))?;
    let fail = directory.publish(
        "interrupted.json",
        |out| {
            out.write_all(b"partial write")?;
            Err(io::Error::from(io::ErrorKind::StorageFull).into())
        },
        |_| Ok(()),
    );
    assert_eq!(code(&fail.unwrap_err()), "full");
    let name = format!("{healthy}.json");
    assert!(directory
        .publish(&name, |out| Ok(out.write_all(b"overwrite")?), |_| Ok(()))
        .is_err());
    assert_eq!(fs::read_dir(&directory.path)?.count(), 1);
    let objects = location.path().join("objects");
    let count = fs::read_dir(&objects)?.count();
    m.lib.upload(0, "source.txt", 0, b"actual", 0)?;
    fs::write(m.lib.file(&hash(b"actual"))?, b"broken")?;
    assert_eq!(
        code(&create(&m, at + 2 * DAY, Kind::Manual).unwrap_err()),
        "damaged"
    );
    assert_eq!(status(&m)?["verifiedAt"], at);
    let vault = location.open(false)?;
    assert_eq!(vault.list()?.copies.len(), 1);
    assert_eq!(fs::read_dir(objects)?.count(), count);
    vault.load(&vault.version(&healthy)?.manifest)?;
    Ok(())
}

#[test]
fn incompatible_manifest_unsafe_names_and_extreme_sizes_are_rejected() -> Result<()> {
    let local = tempdir()?;
    let disk = tempdir()?;
    let m = manager(local.path())?;
    let location = connect(&m, disk.path())?;
    let vault = location.open(false)?;
    let id = create(&m, now(), Kind::Manual)?;
    let mut invalid = vault.version(&id)?.manifest;
    invalid.version = 2;
    let bytes = serde_json::to_vec(&invalid)?;
    let future = hash(&bytes);
    fs::write(
        location
            .path()
            .join("versions")
            .join(format!("{future}.json")),
        bytes,
    )?;
    assert_eq!(code(&vault.version(&future).err().unwrap()), "unsupported");
    assert!(vault.version("../access.key").is_err());
    let mut content = invalid.content;
    content.files.insert("../access.key".into(), 5);
    assert!(content.check().is_err());
    content.files.clear();
    content
        .files
        .insert(hash(b"oversized"), backup::MAX_CATALOG + 1);
    assert!(content.check().is_err());
    content.files.clear();
    content.chunks[0].raw = 1;
    content.chunks[0].bytes = crate::store::MB as u64;
    assert!(content.check().is_err());
    content.chunks[0].raw = usize::MAX;
    assert!(content.check().is_err());
    assert!(vault.version(&id).is_ok());
    Ok(())
}

#[test]
fn server_is_independent_and_writes_only_to_the_opted_in_location() -> Result<()> {
    let local = tempdir()?;
    let desktop = tempdir()?;
    let disk = tempdir()?;
    let m = manager(local.path())?;
    connect(&m, desktop.path())?;
    let server = Manager::new(m.lib.clone(), Some(disk.path().into()));
    assert!(server.run("status", None, Value::Null, None).is_err());
    let at = now() + DAY;
    server.tick(at)?;
    let profile = Profile::load(&m.lib, true)?;
    assert_eq!(profile.verified, Some(at));
    assert_eq!(profile.settings.days, 1);
    assert_eq!(status(&m)?["copies"], json!([]));
    assert_eq!(
        profile
            .destination
            .unwrap()
            .open(false)?
            .list()?
            .copies
            .len(),
        1
    );
    Ok(())
}

#[test]
fn active_sync_working_data_and_export_destinations_are_excluded() -> Result<()> {
    let root = tempdir()?;
    let m = manager(&root.path().join("data"))?;
    assert!(choose(&m, &m.lib.root).is_err());
    let export = root.path().join("Polka Export").join("cards");
    fs::create_dir_all(&export)?;
    assert!(choose(&m, &export).is_err());
    let sync = root.path().join("cloud");
    fs::create_dir(&sync)?;
    folder_sync::run(&m.lib, Action::Connect(sync.clone()), true)?;
    assert!(choose(&m, &sync).is_err());
    assert!(choose(&m, &sync.join("Polka")).is_err());
    assert!(choose(&m, &sync.join("Polka").join("objects")).is_err());
    let disk = root.path().join("local");
    fs::create_dir(&disk)?;
    connect(&m, &disk)?;
    assert!(guard_sync_folder(&m.lib, &disk).is_err());
    assert!(guard_sync_folder(&m.lib, &disk.join(FOLDER)).is_err());
    Ok(())
}

#[cfg(unix)]
#[test]
fn symbolic_links_hard_links_and_a_substituted_pool_are_rejected() -> Result<()> {
    use std::os::unix::fs::symlink;
    let root = tempdir()?;
    let disk = tempdir()?;
    let m = manager(&root.path().join("live"))?;
    let link = root.path().join("link");
    symlink(disk.path(), &link)?;
    assert!(choose(&m, &link).is_err());
    let location = connect(&m, disk.path())?;
    m.lib.upload(0, "safe.txt", 0, b"same bytes", 0)?;
    let at = now() + DAY;
    let first = create(&m, at, Kind::Manual)?;
    let objects = location.path().join("objects");
    let key = hash(b"same bytes");
    let file = objects.join(&key);
    let foreign = root.path().join("unrelated");
    fs::write(&foreign, b"same bytes")?;
    fs::remove_file(&file)?;
    symlink(&foreign, &file)?;
    assert!(create(&m, at + DAY, Kind::Scheduled).is_err());
    assert!(m.run("preview", Some(&first), json!({}), None).is_err());
    fs::remove_file(&file)?;
    fs::hard_link(&foreign, &file)?;
    assert!(create(&m, at + DAY, Kind::Scheduled).is_err());
    let moved = root.path().join("moved");
    fs::rename(&objects, &moved)?;
    symlink(root.path(), &objects)?;
    add(&m.lib, "Do not redirect")?;
    assert!(create(&m, at + DAY, Kind::Scheduled).is_err());
    assert_eq!(fs::read(&foreign)?, b"same bytes");
    assert_eq!(status(&m)?["verifiedAt"], at);
    Ok(())
}

#[test]
fn restoration_distrusts_a_previously_previewed_file() -> Result<()> {
    let dir = tempdir()?;
    let disk = tempdir()?;
    let m = manager(dir.path())?;
    m.lib.upload(0, "item.txt", 0, b"correct", 0)?;
    let loc = connect(&m, disk.path())?;
    let id = create(&m, now(), Kind::Manual)?;
    add(&m.lib, "Later")?;
    let before = normalized(&m.lib)?;
    let preview = m.run("preview", Some(&id), json!({}), None)?;
    let filtered = m.run("preview", Some(&id), json!({"query":"item.txt"}), None)?;
    assert_eq!(preview["revision"], filtered["revision"]);
    fs::write(
        loc.path().join("objects").join(hash(b"correct")),
        b"corrupt",
    )?;
    let recovery = m.run(
        "restore",
        Some(&id),
        json!({
            "kind":"library","confirm":true,"revision":preview["revision"]
        }),
        None,
    );
    assert_eq!(code(&recovery.unwrap_err()), "damaged");
    assert_eq!(normalized(&m.lib)?, before);
    assert_eq!(loc.open(false)?.list()?.copies.len(), 1);
    Ok(())
}

#[test]
fn interrupted_setup_is_invisible_and_a_writer_lease_prevents_racing_cleanup() -> Result<()> {
    let root = tempdir()?;
    let disk = tempdir()?;
    let m = manager(root.path())?;
    let partial = disk.path().join(FOLDER).join(".polka-incomplete.tmp");
    fs::create_dir_all(&partial)?;
    fs::write(partial.join("unrelated"), b"keep")?;
    let location = connect(&m, disk.path())?;
    let vault = location.open(false)?;
    let lease = vault.lock()?;
    assert_eq!(code(&create(&m, now(), Kind::Manual).unwrap_err()), "busy");
    assert!(status(&m)?["verifiedAt"].is_null());
    drop(lease);
    create(&m, now(), Kind::Manual)?;
    assert_eq!(fs::read(partial.join("unrelated"))?, b"keep");
    assert!(vault.objects.file("../library.polka").is_err());
    assert!(vault.objects.child("..", false).is_err());
    Ok(())
}

#[test]
fn replacing_a_selected_directory_before_save_keeps_the_old_schedule() -> Result<()> {
    let dir = tempdir()?;
    let m = manager(&dir.path().join("live"))?;
    let active = dir.path().join("active");
    let other = dir.path().join("pending");
    fs::create_dir(&active)?;
    fs::create_dir(&other)?;
    let saved = connect(&m, &active)?;
    let choice = choose(&m, &other)?;
    fs::rename(&other, dir.path().join("unmounted"))?;
    fs::create_dir(&other)?;
    let result = m.run(
        "configure",
        None,
        json!({
            "pending":choice["pending"],"frequency":"weekly","days":90
        }),
        None,
    );
    assert_eq!(code(&result.unwrap_err()), "stale");
    assert_eq!(fs::read_dir(&other)?.count(), 0);
    assert_eq!(status(&m)?["frequency"], "daily");
    m.tick(now())?;
    assert_eq!(saved.open(false)?.list()?.copies.len(), 1);
    Ok(())
}

#[test]
fn valid_hashes_do_not_hide_broken_references_during_publication() -> Result<()> {
    let root = tempdir()?;
    let disk = tempdir()?;
    let m = manager(root.path())?;
    add(&m.lib, "Known good")?;
    let location = connect(&m, disk.path())?;
    let id = create(&m, now(), Kind::Manual)?;
    let vault = location.open(false)?;
    let mut broken = normalized(&m.lib)?;
    broken["steps"] = json!([{"plan":1,"item":999,"position":1,"done":1}]);
    let raw = serde_json::to_vec(&broken)?;
    let compressed = zstd::bulk::compress(&raw, 4)?;
    let orphan = vault.objects.path.join(hash(&compressed));
    let mut prepared = Prepared::capture(&m.lib)?;
    prepared.content.digest = hash(&raw);
    prepared.content.chunks = vec![catalog::Chunk {
        raw: raw.len(),
        bytes: compressed.len() as u64,
        hash: hash(&compressed),
    }];
    prepared.compressed = vec![compressed];
    let _lease = vault.lock()?;
    let result = vault.publish(&m.lib, &vault.list()?, prepared, Kind::Manual, now() + DAY);
    assert_eq!(
        code(&result.err().context("unexpected publication")?),
        "damaged"
    );
    assert_eq!(vault.list()?.copies.len(), 1);
    assert!(!orphan.exists());
    assert_eq!(
        vault.load(&vault.version(&id)?.manifest)?,
        normalized(&m.lib)?
    );
    Ok(())
}

mod management;
