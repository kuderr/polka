use super::*;

fn plan(m: &Manager, ids: &[&str]) -> Result<Value> {
    m.run("planDelete", None, json!({"ids":ids}), None)
}

fn confirmation(plan: &Value) -> Value {
    json!({"ids":plan["ids"],"token":plan["token"],"confirm":true})
}

fn delete(m: &Manager, options: Value) -> Result<Value> {
    m.run("delete", None, options, None)
}

fn configure(m: &Manager, candidate: &Value) -> Result<Value> {
    m.run(
        "configure",
        None,
        json!({"pending":candidate["pending"],"frequency":"daily","days":1}),
        None,
    )
}

#[tokio::test]
async fn ordinary_desktop_starts_private_backups_without_webview_and_honors_disconnect(
) -> Result<()> {
    let dir = tempdir()?;
    let path = dir.path().join("Library");
    let lib = Library::open(path.clone())?;
    add(&lib, "Saved before startup")?;
    let m = Manager::start_desktop(lib, false);
    let initial = status(&m)?;
    assert_eq!(initial["state"], "ready");
    assert_eq!(initial["isDefault"], true);
    assert_eq!(initial["defaultAvailable"], true);
    assert_eq!(initial["defaultPath"], json!(dir.path().canonicalize()?));
    assert_eq!(initial["frequency"], "daily");
    assert_eq!(initial["days"], 1);
    assert_eq!(initial["canDelete"], false);
    let expected = dir.path().join(FOLDER).join(identity(&m.lib)?);
    assert!(expected.is_dir());
    let versions = expected.join("versions");
    let worker = tokio::spawn(m.clone().watch());
    tokio::time::timeout(Duration::from_secs(10), async {
        // Wait for the worker to start writing before probing its lease. It
        // uses try_lock too. Reading the profile during its atomic replacement
        // can open an unlinked file, which the managed directory rejects.
        while fs::read_dir(&versions)?.next().transpose()?.is_none()
            || m.session.try_lock().is_err()
        {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        Ok::<_, std::io::Error>(())
    })
    .await??;
    worker.abort();
    let _ = worker.await;
    assert!(Profile::load(&m.lib, false)?.verified.is_some());
    let current = status(&m)?;
    assert_eq!(current["copies"][0]["kind"], "scheduled");
    assert_eq!(current["copies"][0]["items"], 1);
    assert_eq!(current["canDelete"], true);
    let disconnected = m.run("disconnect", None, Value::Null, None)?;
    assert_eq!(disconnected["state"], "off");
    assert_eq!(disconnected["canDelete"], false);
    drop(m);
    let m = Manager::start_desktop(Library::open(path)?, false);
    m.tick(now() + 3 * DAY)?;
    assert_eq!(status(&m)?["state"], "off");
    let proposed = m.run("default", None, Value::Null, None)?;
    assert_eq!(proposed["sources"][0]["own"], true);
    assert_eq!(proposed["sources"][0]["copies"], current["copies"]);
    assert_eq!(proposed["canDelete"], false);
    assert_eq!(status(&m)?["state"], "off");
    assert_eq!(configure(&m, &proposed)?["copies"], current["copies"]);
    Ok(())
}

#[test]
fn explicit_data_paths_require_an_action_and_existing_schedules_win_on_restart() -> Result<()> {
    let dir = tempdir()?;
    let other = tempdir()?;
    let path = dir.path().join("Library");
    let m = Manager::start_desktop(Library::open(path.clone())?, true);
    m.tick(now())?;
    assert_eq!(status(&m)?["state"], "off");
    assert!(!dir.path().join(FOLDER).exists());
    let pending = m.run("default", None, Value::Null, None)?;
    assert!(!dir.path().join(FOLDER).exists());
    configure(&m, &pending)?;
    let named = choose(&m, other.path())?;
    m.run(
        "configure",
        None,
        json!({
            "pending":named["pending"],"frequency":"manual","days":90
        }),
        None,
    )?;
    drop(m);
    let m = Manager::start_desktop(Library::open(path)?, false);
    m.tick(now() + DAY)?;
    let original = status(&m)?;
    assert_eq!(original["frequency"], "manual");
    assert_eq!(original["days"], 90);
    assert_eq!(original["path"], json!(other.path().canonicalize()?));
    assert_eq!(original["isDefault"], false);
    assert!(original["nextAt"].is_null());
    assert_eq!(original["copies"], json!([]));
    let pending = m.run("default", None, Value::Null, None)?;
    assert_eq!(pending["isDefault"], true);
    assert_eq!(status(&m)?["path"], original["path"]);
    assert_eq!(configure(&m, &pending)?["isDefault"], true);
    Ok(())
}

#[test]
fn default_rejects_shared_temp_and_sync_parents() -> Result<()> {
    let root = tempdir()?;
    let m = manager(root.path())?;
    assert_eq!(status(&m)?["defaultAvailable"], false);
    assert!(m.run("default", None, Value::Null, None).is_err());
    let profile = tempdir()?;
    let lib = Library::open(profile.path().join("Library"))?;
    folder_sync::run(&lib, Action::Connect(profile.path().into()), true)?;
    let m = Manager::start_desktop(lib, false);
    assert_eq!(status(&m)?["state"], "off");
    assert_eq!(status(&m)?["defaultAvailable"], false);
    assert!(!profile.path().join(FOLDER).exists());
    Ok(())
}

#[test]
fn one_picker_finds_distinct_histories_without_switching_or_writing_other_libraries() -> Result<()>
{
    let home = tempdir()?;
    let disk = tempdir()?;
    let live = tempdir()?;
    let a = manager(&home.path().join("a"))?;
    let b = manager(&home.path().join("b"))?;
    let m = manager(&home.path().join("c"))?;
    let parent = disk.path().canonicalize()?;
    let origin = connect(&a, &parent)?;
    let second = connect(&b, &parent)?;
    let current = connect(&m, live.path())?;
    add(&a.lib, "Library A")?;
    add(&b.lib, "Library B")?;
    add(&m.lib, "Mine")?;
    let id_a = create(&a, now(), Kind::Manual)?;
    let id_b = create(&b, now(), Kind::Manual)?;
    let id_m = create(&m, now(), Kind::Manual)?;
    for selection in [&parent, &parent.join(FOLDER)] {
        let candidate = choose(&m, selection)?;
        assert_eq!(candidate["path"], json!(parent));
        assert_eq!(candidate["sources"].as_array().unwrap().len(), 2);
        for source in candidate["sources"].as_array().unwrap() {
            assert_eq!(source["own"], false);
        }
        assert_eq!(candidate["canDelete"], false);
        for id in [&id_a, &id_b] {
            assert_eq!(m.run("preview", Some(id), json!({}), None)?["items"], 1);
            assert!(plan(&m, &[id]).is_err());
        }
    }
    let one = choose(&m, &origin.path())?;
    assert_eq!(one["sources"].as_array().unwrap().len(), 1);
    assert_eq!(one["sources"][0]["path"], json!(origin.path()));
    assert_eq!(one["sources"][0]["copies"][0]["id"], id_a);
    assert_eq!(status(&m)?["path"], json!(current.base));
    assert_eq!(status(&m)?["copies"][0]["id"], id_m);
    assert!(!parent.join(FOLDER).join(identity(&m.lib)?).exists());
    let preview = m.run("preview", Some(&id_a), json!({}), None)?;
    m.run(
        "restore",
        Some(&id_a),
        json!({
            "kind":"card","confirm":true,"id":1,"revision":preview["revision"]
        }),
        None,
    )?;
    assert_eq!(normalized(&m.lib)?["items"].as_array().unwrap().len(), 2);
    let changed = configure(&m, &one)?;
    assert_eq!(changed["path"], json!(parent));
    assert_eq!(changed["copies"], json!([]));
    create(&m, now(), Kind::Manual)?;
    assert_eq!(origin.open(false)?.list()?.copies.len(), 1);
    assert_eq!(second.open(false)?.list()?.copies.len(), 1);
    let own = choose(&m, &current.path())?;
    assert_eq!(own["sources"][0]["own"], true);
    m.run("preview", Some(&id_m), json!({}), None)?;
    assert!(plan(&m, &[&id_m]).is_err());
    m.run("list", None, Value::Null, None)?;
    assert!(m.run("preview", Some(&id_m), json!({}), None).is_err());
    Ok(())
}

#[test]
fn deleting_dates_charges_shared_data_once_and_reverifies_the_new_latest() -> Result<()> {
    let home = tempdir()?;
    let disk = tempdir()?;
    let m = manager(home.path())?;
    let location = connect(&m, disk.path())?;
    let t = now() - 1000;
    let common = vec![42; 160 * 1024];
    m.lib.upload(0, "shared.bin", 0, &common, 0)?;
    let first = create(&m, t, Kind::Manual)?;
    add(&m.lib, "Second")?;
    let second = create(&m, t + 1, Kind::Manual)?;
    let guard = create(&m, t + 2, Kind::BeforeRestore)?;
    let exclusive = vec![82; 128 * 1024];
    m.lib.upload(0, "latest.bin", 0, &exclusive, 0)?;
    let latest = create(&m, t + 3, Kind::Manual)?;
    let objects = location.path().join("objects");
    let foreign = objects.join(hash(b"unrelated"));
    let manual_zip = location.path().join("Polka.zip");
    fs::write(&foreign, b"unrelated")?;
    fs::write(&manual_zip, b"portable")?;
    let before = status(&m)?;
    let pending = plan(&m, &[&first, &latest])?;
    assert_eq!(pending["protected"], 0);
    assert_eq!(pending["last"], false);
    assert!(pending["bytes"].as_u64().unwrap() >= exclusive.len() as u64);
    assert_eq!(status(&m)?["copies"], before["copies"]);
    let after = delete(&m, confirmation(&pending))?;
    assert_eq!(
        before["space"]["current"].as_u64().unwrap() - after["space"]["current"].as_u64().unwrap(),
        pending["bytes"]
    );
    assert_eq!(after["copies"].as_array().unwrap().len(), 2);
    assert_eq!(after["copies"][0]["id"], guard);
    assert_eq!(after["changedAt"], t + 2);
    assert!(after["verifiedAt"].as_i64().unwrap() >= before["verifiedAt"].as_i64().unwrap());
    assert_eq!(after["nextAt"], after["verifiedAt"].as_i64().unwrap() + DAY);
    assert!(objects.join(hash(&common)).exists());
    assert!(!objects.join(hash(&exclusive)).exists());
    let either = plan(&m, &[&second])?;
    let both = plan(&m, &[&second, &guard])?;
    assert!(either["bytes"].as_u64().unwrap() < common.len() as u64);
    assert!(both["bytes"].as_u64().unwrap() > common.len() as u64);
    assert_eq!(both["protected"], 1);
    assert_eq!(both["last"], true);
    for flag in ["confirmProtected", "confirmLast"] {
        let p = plan(&m, &[&second, &guard])?;
        let mut attempt = confirmation(&p);
        attempt[flag] = json!(true);
        assert_eq!(code(&delete(&m, attempt).unwrap_err()), "invalid");
        assert_eq!(code(&delete(&m, confirmation(&p)).unwrap_err()), "stale");
    }
    let p = plan(&m, &[&second, &guard])?;
    let mut confirmed = confirmation(&p);
    confirmed["confirmProtected"] = json!(true);
    confirmed["confirmLast"] = json!(true);
    let at = now();
    let empty = delete(&m, confirmed.clone())?;
    assert_eq!(empty["copies"], json!([]));
    assert_eq!(empty["canDelete"], false);
    assert!(empty["verifiedAt"].is_null() && empty["changedAt"].is_null());
    assert!(Profile::load(&m.lib, false)?.latest.is_none());
    assert_eq!(
        after["space"]["current"].as_u64().unwrap() - empty["space"]["current"].as_u64().unwrap(),
        p["bytes"]
    );
    let due = empty["nextAt"].as_i64().unwrap();
    assert!(due >= at + DAY);
    assert_eq!(code(&delete(&m, confirmed).unwrap_err()), "stale");
    assert_eq!(fs::read(&foreign)?, b"unrelated");
    assert_eq!(fs::read(&manual_zip)?, b"portable");
    assert!(!objects.join(hash(&common)).exists());
    drop(m);
    let m = manager(home.path())?;
    m.tick(due - 1)?;
    assert_eq!(status(&m)?["copies"], json!([]));
    m.tick(due)?;
    assert_eq!(status(&m)?["canDelete"], true);
    Ok(())
}

#[test]
fn confirmation_is_one_use_and_bound_to_selection_store_and_concurrent_changes() -> Result<()> {
    let home = tempdir()?;
    let disk = tempdir()?;
    let m = manager(home.path())?;
    let location = connect(&m, disk.path())?;
    add(&m.lib, "First")?;
    let first = create(&m, now() - 1000, Kind::Manual)?;
    assert!(plan(&m, &[]).is_err());
    assert!(plan(&m, &[&first, &first]).is_err());
    assert!(plan(&m, &["../access.key"]).is_err());
    let a = plan(&m, &[&first])?;
    add(&m.lib, "Another version")?;
    let second = create(&m, now(), Kind::Manual)?;
    let mut stale = confirmation(&a);
    stale["confirmLast"] = json!(true);
    assert_eq!(code(&delete(&m, stale).unwrap_err()), "stale");
    let b = plan(&m, &[&first])?;
    let mut modified = confirmation(&b);
    modified["ids"] = json!([second]);
    assert_eq!(code(&delete(&m, modified).unwrap_err()), "stale");
    assert_eq!(code(&delete(&m, confirmation(&b)).unwrap_err()), "stale");
    let c = plan(&m, &[&first])?;
    let d = plan(&m, &[&first])?;
    assert_eq!(code(&delete(&m, confirmation(&c)).unwrap_err()), "stale");
    assert_eq!(code(&delete(&m, confirmation(&d)).unwrap_err()), "stale");
    let e = plan(&m, &[&first])?;
    let lease = location.open(false)?.lock()?;
    assert_eq!(code(&delete(&m, confirmation(&e)).unwrap_err()), "busy");
    drop(lease);
    assert_eq!(code(&delete(&m, confirmation(&e)).unwrap_err()), "stale");
    let f = plan(&m, &[&first])?;
    // Even a replacement with an identical set of manifest bytes must not
    // inherit an approval for another directory.
    let versions = location.path().join("versions");
    let previous = location.path().join("original");
    fs::rename(&versions, &previous)?;
    fs::create_dir(&versions)?;
    for item in fs::read_dir(&previous)? {
        let item = item?;
        fs::copy(item.path(), versions.join(item.file_name()))?;
    }
    assert_eq!(code(&delete(&m, confirmation(&f)).unwrap_err()), "stale");
    assert_eq!(fs::read_dir(&previous)?.count(), 2);
    assert_eq!(fs::read_dir(&versions)?.count(), 2);
    let g = plan(&m, &[&first])?;
    let mut false_choice = confirmation(&g);
    false_choice["confirm"] = json!(false);
    assert_eq!(code(&delete(&m, false_choice).unwrap_err()), "invalid");
    let restart = plan(&m, &[&first])?;
    drop(m);
    let m = manager(home.path())?;
    assert_eq!(
        code(&delete(&m, confirmation(&restart)).unwrap_err()),
        "stale"
    );
    let before = status(&m)?;
    let p = plan(&m, &[&first])?;
    let after = delete(&m, confirmation(&p))?;
    assert_eq!(before["verifiedAt"], after["verifiedAt"]);
    assert_eq!(before["changedAt"], after["changedAt"]);
    assert_eq!(before["nextAt"], after["nextAt"]);
    assert_eq!(after["copies"][0]["id"], second);
    Ok(())
}

#[test]
fn deleting_the_latest_never_promotes_a_corrupt_survivor() -> Result<()> {
    let home = tempdir()?;
    let disk = tempdir()?;
    let m = manager(home.path())?;
    let location = connect(&m, disk.path())?;
    add(&m.lib, "Earlier")?;
    let a = create(&m, now() - 1000, Kind::Manual)?;
    add(&m.lib, "Newest")?;
    let b = create(&m, now(), Kind::Manual)?;
    let vault = location.open(false)?;
    let group = vault
        .version(&a)?
        .manifest
        .content
        .chunks
        .last()
        .unwrap()
        .hash
        .clone();
    let path = vault.objects.path.join(group);
    let old = fs::read(&path)?;
    let p = plan(&m, &[&b])?;
    fs::write(&path, vec![0; old.len()])?;
    let receipt = fs::read(home.path().join(profile_name(false)))?;
    assert_eq!(code(&delete(&m, confirmation(&p)).unwrap_err()), "damaged");
    assert_eq!(fs::read(home.path().join(profile_name(false)))?, receipt);
    assert_eq!(vault.list()?.copies.len(), 2);
    vault.load(&vault.version(&b)?.manifest)?;
    fs::write(&path, old)?;
    let latest = vault.objects.path.join(
        &vault
            .version(&b)?
            .manifest
            .content
            .chunks
            .last()
            .unwrap()
            .hash,
    );
    let old = fs::read(&latest)?;
    let p = plan(&m, &[&a])?;
    fs::write(&latest, vec![0; old.len()])?;
    assert_eq!(code(&delete(&m, confirmation(&p)).unwrap_err()), "damaged");
    assert_eq!(vault.list()?.copies.len(), 2);
    vault.load(&vault.version(&a)?.manifest)?;
    fs::write(&latest, old)?;
    let p = plan(&m, &[&b])?;
    let manifest = vault.versions.path.join(format!("{a}.json"));
    fs::write(&manifest, b"not a manifest")?;
    assert!(delete(&m, confirmation(&p)).is_err());
    assert_eq!(status(&m)?["canDelete"], false);
    assert!(plan(&m, &[&b]).is_err());
    assert_eq!(fs::read(&manifest)?, b"not a manifest");
    vault.load(&vault.version(&b)?.manifest)?;
    Ok(())
}

#[test]
fn restarts_undo_incomplete_staging_and_finish_committed_cleanup_safely() -> Result<()> {
    let home = tempdir()?;
    let disk = tempdir()?;
    let m = manager(home.path())?;
    let location = connect(&m, disk.path())?;
    let t = now() - 1000;
    m.lib.upload(0, "common.bin", 0, b"common bytes", 0)?;
    let a = create(&m, t, Kind::Manual)?;
    add(&m.lib, "B")?;
    let b = create(&m, t + 1, Kind::Manual)?;
    add(&m.lib, "C")?;
    let c = create(&m, t + 2, Kind::Manual)?;
    let vault = location.open(false)?;
    let before = status(&m)?;
    let batch = uuid();
    let hidden = |id: &str| format!(".removing-{batch}-{id}.tmp");
    let interrupted = |manager: &Manager, committed| -> Result<()> {
        let mut profile = Profile::load(&manager.lib, false)?;
        profile.removals.insert(
            location.removal_key(),
            serde_json::from_value(json!({
                "batch":batch,"ids":[a,b],"committed":committed
            }))?,
        );
        manager.save(&profile)
    };
    interrupted(&m, false)?;
    vault
        .versions
        .rename_new(&format!("{a}.json"), &hidden(&a))?;
    // The opt-in server uses different settings and cannot finish a desktop
    // transaction. It must not rotate files needed by a pending rollback.
    let server = Manager::new(m.lib.clone(), Some(location.base.clone()));
    assert_eq!(code(&server.tick(t + 2 * DAY).unwrap_err()), "busy");
    assert!(vault.versions.path.join(hidden(&a)).exists());
    drop(server);
    drop(m);
    let m = manager(home.path())?;
    assert_eq!(status(&m)?["copies"], before["copies"]);
    assert!(Profile::load(&m.lib, false)?.active_removal().is_none());
    let alternate = vault.version(&a)?.manifest;
    let unique_b = vault
        .version(&b)?
        .manifest
        .content
        .chunks
        .last()
        .unwrap()
        .hash
        .clone();
    for id in [&a, &b] {
        vault
            .versions
            .rename_new(&format!("{id}.json"), &hidden(id))?;
    }
    interrupted(&m, true)?;
    // Simulate interruption after deleting one exclusively held object and
    // the arrival of another manifest reusing the first date's objects.
    vault.objects.remove(&unique_b)?;
    let mut arrived = alternate;
    arrived.created = t - 1;
    let data = serde_json::to_vec(&arrived)?;
    let another = hash(&data);
    fs::write(vault.versions.path.join(format!("{another}.json")), data)?;
    drop(m);
    let m = manager(home.path())?;
    m.tick(now())?;
    assert!(Profile::load(&m.lib, false)?.active_removal().is_none());
    assert_eq!(vault.list()?.copies.len(), 2);
    assert!(!vault.versions.path.join(hidden(&a)).exists());
    assert!(!vault.versions.path.join(hidden(&b)).exists());
    for id in [&c, &another] {
        vault.load(&vault.version(id)?.manifest)?;
    }
    assert_eq!(
        fs::read(vault.objects.path.join(hash(b"common bytes")))?,
        b"common bytes"
    );
    Ok(())
}

#[test]
fn an_unplugged_drive_mid_removal_does_not_lock_out_another_destination() -> Result<()> {
    let home = tempdir()?;
    let disk = tempdir()?;
    let original = disk.path().join("original");
    let unplugged = disk.path().join("disconnected");
    let other = disk.path().join("other");
    fs::create_dir(&original)?;
    fs::create_dir(&other)?;
    let m = manager(home.path())?;
    let source = manager(&disk.path().join("old profile"))?;
    connect(&source, &other)?;
    add(&source.lib, "Read-only date")?;
    let foreign = create(&source, now(), Kind::Manual)?;
    let location = connect(&m, &original)?;
    add(&m.lib, "Current")?;
    let a = create(&m, now() - 1000, Kind::Manual)?;
    let batch = uuid();
    let mut profile = Profile::load(&m.lib, false)?;
    profile.removals.insert(
        location.removal_key(),
        serde_json::from_value(json!({"batch":batch,"ids":[a],"committed":false}))?,
    );
    m.save(&profile)?;
    location
        .open(false)?
        .versions
        .rename_new(&format!("{a}.json"), &format!(".removing-{batch}-{a}.tmp"))?;
    fs::rename(&original, &unplugged)?;
    assert_eq!(status(&m)?["state"], "offline");
    let candidate = choose(&m, &other)?;
    let preview = m.run("preview", Some(&foreign), json!({}), None)?;
    // A full replacement requires a writable destination for its rollback
    // point. Recovering a separate card can proceed without the old drive.
    let restore = |kind, id| {
        m.run(
            "restore",
            Some(&foreign),
            json!({"kind":kind,"id":id,"revision":preview["revision"],"confirm":true}),
            None,
        )
    };
    assert_eq!(code(&restore("library", 0).unwrap_err()), "offline");
    restore("card", 1)?;
    configure(&m, &candidate)?;
    let replacement = Profile::load(&m.lib, false)?.destination.unwrap();
    let b = create(&m, now(), Kind::Manual)?;
    let mut clone = location.clone();
    clone.base = disk.path().canonicalize()?.join("copied");
    fs::create_dir(&clone.base)?;
    clone.open(true)?;
    connect(&m, &clone.base)?;
    let pending = Profile::load(&m.lib, false)?;
    assert!(pending.active_removal().is_none());
    assert_eq!(pending.removals.len(), 1);
    m.run("disconnect", None, Value::Null, None)?;
    drop(m);
    let m = manager(home.path())?;
    assert_eq!(status(&m)?["state"], "off");
    fs::rename(&unplugged, &original)?;
    let chosen = choose(&m, &original)?;
    assert_eq!(chosen["copies"], json!([]));
    let reconnected = configure(&m, &chosen)?;
    assert_eq!(reconnected["copies"][0]["id"], a);
    assert!(Profile::load(&m.lib, false)?.removals.is_empty());
    let vault = replacement.open(false)?;
    assert_eq!(vault.list()?.copies.len(), 1);
    vault.load(&vault.version(&b)?.manifest)?;
    Ok(())
}

#[cfg(unix)]
#[test]
fn replacing_a_planned_object_with_links_never_removes_the_external_file() -> Result<()> {
    use std::os::unix::fs::symlink;

    let home = tempdir()?;
    let disk = tempdir()?;
    let m = manager(home.path())?;
    let location = connect(&m, disk.path())?;
    let bytes = b"outside the pool";
    m.lib.upload(0, "data.bin", 0, bytes, 0)?;
    let id = create(&m, now(), Kind::Manual)?;
    let object = location.path().join("objects").join(hash(bytes));
    let outside = disk.path().join("unrelated");
    fs::write(&outside, bytes)?;
    for hard in [true, false] {
        let p = plan(&m, &[&id])?;
        let mut options = confirmation(&p);
        options["confirmLast"] = json!(true);
        fs::remove_file(&object)?;
        if hard {
            fs::hard_link(&outside, &object)?;
        } else {
            symlink(&outside, &object)?;
        }
        assert!(delete(&m, options).is_err());
        assert!(plan(&m, &[&id]).is_err());
        assert_eq!(fs::read(&outside)?, bytes);
        assert!(object.symlink_metadata().is_ok());
        location.open(false)?.version(&id)?;
        fs::remove_file(&object)?;
        fs::write(&object, bytes)?;
    }
    Ok(())
}
