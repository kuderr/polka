use super::*;
use crate::store::generation;

fn write(lib: &Shared, mut file: Value) -> Result<Value> {
    file["op"] = json!("saveBoard");
    file["generation"] = json!(generation(&*lib.conn()?)?);
    file["board_format"] = json!(4);
    rpc(lib, file)
}

fn read(lib: &Shared, id: i64) -> Result<Value> {
    rpc(lib, json!({"op":"board","id":id}))
}

fn graph() -> Result<(TempDir, Shared)> {
    let (dir, lib) = sample()?;
    let identity = generation(&*lib.conn()?)?;
    rpc(
        &lib,
        json!({"op":"createTag","name":"World","generation":identity}),
    )?;
    rpc(&lib, create("Map"))?;
    let mut second = create("Details");
    second["scene"]["nodes"][2]["link"] = json!({"board":1,"node":"one"});
    write(&lib, second)?;
    let mut map = read(&lib, 1)?;
    map["scene"]["pins"] = json!([{"tag":1,"color":"#02af1a"}]);
    map["scene"]["nodes"][0]["common"] = json!(true);
    map["scene"]["nodes"][2]["tagIds"] = json!([1]);
    map["scene"]["nodes"][2]["link"] = json!({"board":2,"node":"note"});
    map["scene"]["edges"][0]["tagIds"] = json!([1]);
    write(&lib, map)?;
    Ok((dir, lib))
}

#[test]
fn validate_extended_scenes_and_do_not_let_old_tabs_strip_links() -> Result<()> {
    let (_dir, lib) = graph()?;
    let original = read(&lib, 1)?;
    let state = lib.archive_snapshot()?;
    let mut invalid = Vec::new();
    for pins in [
        json!([{"tag":1,"color":"#abcdef00"}]),
        json!([{"tag":1},{"tag":1}]),
        json!([{"tag":2}]),
        json!([{"tag":1,"name":"embedded tag"}]),
    ] {
        let mut file = original.clone();
        file["scene"]["pins"] = pins;
        invalid.push(file);
    }
    for (index, link) in [
        (2, json!({"board":2,"node":"missing"})),
        (2, json!({"board":3})),
        (2, json!({"board":2,"node":"path/to/node"})),
        (2, json!({"board":2,"url":"https://example.invalid"})),
        (2, json!({"board":1,"node":"note"})),
        (0, json!({"board":1})),
    ] {
        let mut file = original.clone();
        file["scene"]["nodes"][index]["link"] = link;
        invalid.push(file);
    }
    for (collection, index, ids) in [
        ("nodes", 2, json!([1, 1])),
        ("edges", 0, json!([100])),
        ("edges", 0, json!([-1])),
    ] {
        let mut file = original.clone();
        file["scene"][collection][index]["tagIds"] = ids;
        invalid.push(file);
    }
    for file in invalid {
        assert!(write(&lib, file.clone()).is_err(), "{file}");
    }
    let mut legacy = original.clone();
    legacy["op"] = json!("saveBoard");
    assert!(rpc(&lib, legacy.clone()).is_err());
    legacy["generation"] = json!(generation(&*lib.conn()?)?);
    for (key, index, field) in [
        ("nodes", 0, "common"),
        ("nodes", 2, "link"),
        ("edges", 0, "tagIds"),
    ] {
        let mut changed = legacy.clone();
        changed["scene"][key][index]
            .as_object_mut()
            .unwrap()
            .remove(field);
        assert!(rpc(&lib, changed).is_err());
    }
    let mut changed = legacy.clone();
    changed["scene"].as_object_mut().unwrap().remove("pins");
    assert!(rpc(&lib, changed).is_err());
    assert_eq!(lib.archive_snapshot()?, state);
    legacy["scene"]["nodes"][2]["text"] = json!("Caption");
    rpc(&lib, legacy)?;
    let mut file = read(&lib, 1)?;
    assert_eq!(file["scene"]["nodes"][2]["text"], "Caption");
    file["scene"].as_object_mut().unwrap().remove("pins");
    write(&lib, file)?;
    assert!(read(&lib, 1)?["scene"].get("pins").is_none());
    Ok(())
}

#[test]
fn archive_allows_cycles_and_forward_links_but_not_unknown_boards() -> Result<()> {
    let (_dir, lib) = graph()?;
    let state = lib.archive_snapshot()?;
    assert_eq!(state["format"], 4);
    let valid = backup::backup(lib.clone())?;
    let dir = tempdir()?;
    let target = Library::open(dir.path().into())?;
    let before = target.archive_snapshot()?;
    for (key, bad) in [
        ("link", json!({"board":3})),
        ("link", json!({"board":2,"node":"bad key"})),
        ("tagIds", json!([9])),
        ("unrecognized", json!(true)),
    ] {
        let mut corrupt = state.clone();
        corrupt["boards"][0]["scene"]["nodes"][2][key] = bad;
        assert!(backup::restore(target.clone(), archive(&corrupt)?).is_err());
        assert_eq!(target.archive_snapshot()?, before);
    }
    assert_eq!(backup::restore(target.clone(), valid.reopen()?)?, 3);
    for id in [1, 2] {
        assert_eq!(read(&target, id)?, read(&lib, id)?);
    }
    assert_eq!(versions(&*target.conn()?, 1)?["versions"], json!([]));
    let first = read(&target, 1)?;
    let mut second = read(&target, 2)?;
    second["scene"]["nodes"].as_array_mut().unwrap().pop();
    second["scene"]["edges"] = json!([]);
    write(&target, second)?;
    // The target board still exists and is the fallback for its lost anchor.
    write(&target, first.clone())?;
    assert_eq!(read(&target, 1)?["scene"], first["scene"]);
    Ok(())
}

#[test]
fn purge_scrubs_active_removed_and_recoverable_scenes() -> Result<()> {
    let (_dir, lib) = graph()?;
    let mut first = read(&lib, 1)?;
    let snapshot = first["version"].as_i64().unwrap();
    let mut other = first.clone();
    other["id"] = json!(0);
    other["version"] = json!(0);
    other["name"] = json!("Another source");
    let other = write(&lib, other)?;
    rpc(
        &lib,
        json!({"op":"trashBoard","id":other["id"],"version":other["version"]}),
    )?;
    let target = read(&lib, 2)?;
    let removed = rpc(
        &lib,
        json!({"op":"trashBoard","id":2,"version":target["version"]}),
    )?;
    first["scene"]["nodes"][2]["text"] = json!("My own label");
    let saved = write(&lib, first)?;
    let mut new_link = read(&lib, 1)?;
    new_link["scene"]["nodes"][2]["link"] = json!({"board":2});
    assert!(write(&lib, new_link).is_err());
    let trash = lib.archive_snapshot()?;
    assert_eq!(
        trash["trashedBoards"][1]["scene"]["nodes"][2]["link"]["board"],
        2
    );
    rpc(
        &lib,
        json!({"op":"purgeBoard","id":2,"version":removed["version"]}),
    )?;
    let live = read(&lib, 1)?;
    assert_ne!(saved["version"], live["version"]);
    assert_eq!(live["scene"]["nodes"][2]["text"], "My own label");
    assert!(live["scene"]["nodes"][2].get("link").is_none());
    rpc(&lib, json!({"op":"trash","ids":[1,2],"trashed":true}))?;
    rpc(&lib, json!({"op":"purge","ids":[1,2]}))?;
    let state = lib.archive_snapshot()?;
    let past = historical_scene(&*lib.conn()?, 1, snapshot)?;
    for scene in [
        &state["boards"][0]["scene"],
        &state["trashedBoards"][0]["scene"],
        &past,
    ] {
        assert_eq!(scene["nodes"].as_array().unwrap().len(), 1);
        assert_eq!(scene["nodes"][0]["id"], "note");
        assert!(scene["nodes"][0].get("link").is_none());
        assert_eq!(scene["nodes"][0]["tagIds"], json!([1]));
        assert_eq!(scene["pins"][0]["tag"], 1);
        assert_eq!(scene["edges"], json!([]));
    }
    assert_eq!(state["trashedBoards"][0]["done"], json!([]));
    assert!(marks(&lib, 1)?.is_empty());
    assert_eq!(
        lib.conn()?.query_row(
            "SELECT count(*) FROM board_history WHERE done!='[]'",
            [],
            |r| r.get::<_, i64>(0)
        )?,
        0
    );
    Ok(())
}

#[test]
fn unchanged_v4_saves_and_renames_do_not_advance_history_or_revision() -> Result<()> {
    let (_dir, lib) = graph()?;
    let original = read(&lib, 1)?;
    let history = versions(&*lib.conn()?, 1)?;
    let state = rpc(&lib, json!({"op":"state"}))?;
    let noop = write(&lib, original.clone())?;
    assert_eq!(noop["version"], original["version"]);
    assert_eq!(noop["changed"], false);
    let same_name = rpc(
        &lib,
        json!({"op":"renameBoard","id":1,"version":original["version"],"name":" Map "}),
    )?;
    assert_eq!(same_name["version"], original["version"]);
    assert_eq!(rpc(&lib, json!({"op":"state"}))?, state);
    assert_eq!(versions(&*lib.conn()?, 1)?, history);
    let mut edit = original.clone();
    edit["scene"]["nodes"][0]["done"] = json!(true);
    let changed = write(&lib, edit.clone())?;
    assert_ne!(changed["version"], original["version"]);
    assert_eq!(marks(&lib, 1)?, [1, 2]);
    // The stale request is identical to the new scene. Version checks still win.
    assert!(write(&lib, edit).is_err());
    let latest = read(&lib, 1)?;
    assert_eq!(write(&lib, latest)?["changed"], false);
    assert_eq!(
        versions(&*lib.conn()?, 1)?["versions"][0]["version"],
        original["version"]
    );
    Ok(())
}

#[test]
fn draft_copy_only_keeps_unavailable_assignments_still_present_at_commit() -> Result<()> {
    let (_dir, lib) = graph()?;
    let mut source = read(&lib, 1)?;
    source["scene"]["nodes"][0]["tagIds"] = json!([1]);
    let original = write(&lib, source)?;
    let target = read(&lib, 2)?;
    rpc(
        &lib,
        json!({"op":"trashBoard","id":2,"version":target["version"]}),
    )?;
    let generation = generation(&*lib.conn()?)?;
    let version = crate::store::entity_version(&*lib.conn()?, "tag", 1)?;
    rpc(
        &lib,
        json!({"op":"deleteTag","id":1,"version":version,"generation":generation}),
    )?;
    let mut draft = read(&lib, 1)?;
    draft["id"] = json!(0);
    draft["version"] = json!(0);
    draft["name"] = json!("Copy");
    draft["scene"]["nodes"][2]["text"] = json!("Unsaved notes");
    assert!(write(&lib, draft.clone()).is_err());
    draft["source_board"] = json!(1);
    let mut wrong_generation = draft.clone();
    wrong_generation["op"] = json!("saveBoard");
    wrong_generation["board_format"] = json!(4);
    wrong_generation["generation"] = json!("other");
    assert!(rpc(&lib, wrong_generation).is_err());
    for (path, replacement) in [
        ("/source_board", json!(2)),
        ("/scene/nodes/0/item", json!(3)),
        ("/scene/nodes/2/link/node", json!("one")),
        ("/scene/pins/0/color", json!("#010203")),
        ("/scene/edges/0/id", json!("reused")),
    ] {
        let mut invalid = draft.clone();
        *invalid.pointer_mut(path).unwrap() = replacement;
        assert!(write(&lib, invalid).is_err(), "{path}");
    }
    write(&lib, draft.clone())?;
    assert_eq!(read(&lib, 3)?["scene"], draft["scene"]);
    // Hiding a locally referenced tag expires the board version even though
    // its stored graph is unchanged. Do not bypass that guard to trash it.
    let current = read(&lib, 1)?;
    assert!(current["version"].as_i64() > original["version"].as_i64());
    let before = lib.archive_snapshot()?;
    assert!(rpc(
        &lib,
        json!({"op":"trashBoard","id":1,"version":original["version"]}),
    )
    .is_err());
    assert_eq!(lib.archive_snapshot()?, before);
    rpc(
        &lib,
        json!({"op":"trashBoard","id":1,"version":current["version"]}),
    )?;
    draft["name"] = json!("Copy from Trash");
    write(&lib, draft.clone())?;
    assert_eq!(read(&lib, 4)?["scene"], draft["scene"]);
    draft["source_board"] = json!(3);
    draft["name"] = json!("After a concurrent edit");
    let mut changed = read(&lib, 3)?;
    changed["scene"]["nodes"][2]
        .as_object_mut()
        .unwrap()
        .remove("link");
    write(&lib, changed)?;
    assert!(write(&lib, draft).is_err());
    let mut simple = create("Live references");
    simple["source_board"] = json!(900);
    write(&lib, simple)?;
    Ok(())
}

#[test]
fn tag_visibility_rejects_stale_saves_without_losing_hidden_scene_or_history() -> Result<()> {
    let (_dir, lib) = graph()?;
    let original = read(&lib, 1)?;
    let history = versions(&*lib.conn()?, 1)?["versions"].clone();
    let generation = generation(&*lib.conn()?)?;
    let visibility = |hidden| {
        let version = crate::store::entity_version(&*lib.conn()?, "tag", 1)?;
        rpc(
            &lib,
            json!({"op":if hidden {"deleteTag"} else {"restoreTag"},
                "id":1,"version":version,"generation":generation}),
        )
    };
    visibility(true)?;
    let hidden = read(&lib, 1)?;
    assert!(hidden["version"].as_i64() > original["version"].as_i64());
    assert_eq!(hidden["scene"], original["scene"]);
    assert_eq!(write(&lib, hidden.clone())?["changed"], false);
    let before = lib.archive_snapshot()?;
    assert!(write(&lib, original.clone()).is_err());
    assert_eq!(lib.archive_snapshot()?, before);
    assert_eq!(versions(&*lib.conn()?, 1)?["versions"], history);

    // A client that prepared a visible-only replacement while the tag was
    // hidden cannot strip references after another window restores that tag.
    let mut filtered = hidden.clone();
    filtered["scene"].as_object_mut().unwrap().remove("pins");
    filtered["scene"]["nodes"][2]
        .as_object_mut()
        .unwrap()
        .remove("tagIds");
    filtered["scene"]["edges"][0]
        .as_object_mut()
        .unwrap()
        .remove("tagIds");
    visibility(false)?;
    let restored = read(&lib, 1)?;
    assert!(restored["version"].as_i64() > hidden["version"].as_i64());
    let before = lib.archive_snapshot()?;
    assert!(write(&lib, filtered).is_err());
    assert_eq!(lib.archive_snapshot()?, before);
    assert_eq!(restored["scene"], original["scene"]);
    assert_eq!(versions(&*lib.conn()?, 1)?["versions"], history);

    visibility(true)?;
    let mut edit = read(&lib, 1)?;
    let previous = edit["version"].as_i64().unwrap();
    edit["scene"]["nodes"][2]["text"] = json!("Keep my local edit");
    let saved = write(&lib, edit.clone())?;
    assert_eq!(read(&lib, 1)?["scene"], edit["scene"]);
    assert_eq!(
        historical_scene(&*lib.conn()?, 1, previous)?,
        original["scene"]
    );
    assert_eq!(marks(&lib, 1)?, [1]);
    let removed = rpc(
        &lib,
        json!({"op":"trashBoard","id":1,"version":saved["version"]}),
    )?;
    let restored = rpc(
        &lib,
        json!({"op":"restoreBoard","id":1,"version":removed["version"]}),
    )?;
    assert!(restored["version"].as_i64() > removed["version"].as_i64());
    assert_eq!(read(&lib, 1)?["scene"], edit["scene"]);
    assert_eq!(marks(&lib, 1)?, [1]);
    assert_eq!(
        historical_scene(&*lib.conn()?, 1, previous)?,
        original["scene"]
    );
    let removed = rpc(
        &lib,
        json!({"op":"trashBoard","id":1,"version":restored["version"]}),
    )?;
    rpc(
        &lib,
        json!({"op":"purgeBoard","id":1,"version":removed["version"]}),
    )?;
    assert!(historical_scene(&*lib.conn()?, 1, previous).is_err());
    assert_eq!(
        rpc(&lib, json!({"op":"state"}))?["items"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
    Ok(())
}

#[test]
fn draft_copy_rechecks_each_hidden_tag_assignment_against_the_current_source() -> Result<()> {
    for (path, field) in [
        ("/scene", "pins"),
        ("/scene/nodes/0", "tagIds"),
        ("/scene/nodes/2", "tagIds"),
        ("/scene/edges/0", "tagIds"),
    ] {
        let (_dir, lib) = graph()?;
        let mut source = read(&lib, 1)?;
        source["scene"]["nodes"][0]["tagIds"] = json!([1]);
        write(&lib, source)?;
        let generation = generation(&*lib.conn()?)?;
        let version = crate::store::entity_version(&*lib.conn()?, "tag", 1)?;
        rpc(
            &lib,
            json!({"op":"deleteTag","id":1,"version":version,"generation":generation}),
        )?;
        let mut draft = read(&lib, 1)?;
        draft["id"] = json!(0);
        draft["version"] = json!(0);
        draft["source_board"] = json!(1);
        draft["name"] = json!("Keep my draft");
        draft["scene"]["nodes"][2]["text"] = json!("Unsaved text");
        let saved = write(&lib, draft.clone())?;
        assert_eq!(
            read(&lib, saved["id"].as_i64().unwrap())?["scene"],
            draft["scene"]
        );
        assert_eq!(marks(&lib, saved["id"].as_i64().unwrap())?, [1]);
        let mut changed = read(&lib, 1)?;
        changed
            .pointer_mut(path)
            .unwrap()
            .as_object_mut()
            .unwrap()
            .remove(field);
        write(&lib, changed)?;
        draft["name"] = json!("After a concurrent edit");
        let before = lib.archive_snapshot()?;
        let history = versions(&*lib.conn()?, 1)?;
        assert!(write(&lib, draft.clone()).is_err(), "{path}/{field}");
        assert_eq!(lib.archive_snapshot()?, before);
        assert_eq!(versions(&*lib.conn()?, 1)?, history);
        // The rejected copy remains available to its caller; refreshing only
        // the removed assignment lets the rest of that draft be saved.
        draft
            .pointer_mut(path)
            .unwrap()
            .as_object_mut()
            .unwrap()
            .remove(field);
        let saved = write(&lib, draft.clone())?;
        assert_eq!(
            read(&lib, saved["id"].as_i64().unwrap())?["scene"],
            draft["scene"]
        );
    }
    Ok(())
}

#[test]
fn tag_merge_preserves_hidden_metadata_marks_and_canonical_storage_across_versions() -> Result<()> {
    let (_dir, lib) = graph()?;
    let generation = generation(&*lib.conn()?)?;
    let tag_version = |id| crate::store::entity_version(&*lib.conn()?, "tag", id);
    for name in ["Target", "Temporary"] {
        rpc(
            &lib,
            json!({"op":"createTag","name":name,"generation":generation}),
        )?;
    }
    let mut previous = read(&lib, 1)?;
    let mut edit = previous.clone();
    edit["scene"]["pins"] = json!([{"tag":1,"color":"#02af1a"},{"tag":3}]);
    edit["scene"]["nodes"][0]["done"] = json!(true);
    edit["scene"]["nodes"][2]["tagIds"] = json!([1, 3]);
    edit["scene"]["nodes"].as_array_mut().unwrap().push(json!({
        "id":"freehand","kind":"ink","points":[[-1.25,4.5],[1.0,2.0]],"w":12,"h":12,"weight":3
    }));
    edit["scene"]["edges"][0]["tagIds"] = json!([3, 1]);
    edit["scene"]["edges"][0]["dashed"] = json!(true);
    write(&lib, edit.clone())?;
    edit["name"] = json!("Removed copy");
    edit["version"] = json!(0);
    edit["id"] = json!(0);
    write(&lib, edit)?;
    for id in [2, 3] {
        let version = read(&lib, id)?["version"].clone();
        rpc(&lib, json!({"op":"trashBoard","id":id,"version":version}))?;
    }
    rpc(
        &lib,
        json!({"op":"deleteTag","id":3,"version":tag_version(3)?,"generation":generation}),
    )?;
    rpc(&lib, json!({"op":"trash","ids":[1],"trashed":true}))?;
    let mut expected = read(&lib, 1)?;
    let before = versions(&*lib.conn()?, 1)?;
    rpc(
        &lib,
        json!({"op":"mergeTags","generation":generation,"id":1,"to":2,
        "version":tag_version(1)?,"to_version":tag_version(2)?}),
    )?;

    for file in [&mut previous, &mut expected] {
        file["scene"]["pins"][0]["tag"] = json!(2);
        file["scene"]["nodes"][2]["tagIds"][0] = json!(2);
        let edge_tags = file["scene"]["edges"][0]["tagIds"].as_array_mut().unwrap();
        *edge_tags.last_mut().unwrap() = json!(2);
        let version = file["version"].as_i64().unwrap();
        assert_eq!(historical_scene(&*lib.conn()?, 1, version)?, file["scene"]);
    }
    let after = versions(&*lib.conn()?, 1)?;
    assert_eq!(
        &after["versions"].as_array().unwrap()[1..],
        before["versions"].as_array().unwrap()
    );
    let trash = lib.archive_snapshot()?["trashedBoards"][1].clone();
    assert_eq!(trash["id"], 3);
    {
        let db = lib.conn()?;
        let mut query = db.prepare(
            "SELECT scene FROM boards WHERE id=1
             UNION ALL SELECT scene FROM board_trash WHERE id=3
             UNION ALL SELECT scene FROM board_history WHERE board=1",
        )?;
        for body in query.query_map([], |r| r.get::<_, String>(0))? {
            let body = body?;
            assert_eq!(Scene::from_storage(&body)?.encode()?, body);
        }
    }
    rpc(
        &lib,
        json!({"op":"restoreBoard","id":3,"version":trash["version"]}),
    )?;
    for id in [1, 3] {
        let file = read(&lib, id)?;
        assert_eq!(file["scene"], expected["scene"]);
        assert_eq!(marks(&lib, id)?, [1, 2]);
        assert_eq!(write(&lib, file)?["changed"], false);
    }
    assert_eq!(versions(&*lib.conn()?, 1)?, after);
    Ok(())
}

#[test]
fn tag_merge_rolls_back_if_a_historical_graph_cannot_round_trip() -> Result<()> {
    let (_dir, lib) = graph()?;
    let generation = generation(&*lib.conn()?)?;
    rpc(
        &lib,
        json!({"op":"createTag","name":"Target","generation":generation}),
    )?;
    let mut edit = read(&lib, 1)?;
    let snapshot = edit["version"].as_i64().unwrap();
    edit["scene"]["nodes"][2]["text"] = json!("Latest");
    write(&lib, edit)?;
    let tag_version = |id| crate::store::entity_version(&*lib.conn()?, "tag", id);
    let merge = json!({"op":"mergeTags","generation":generation,"id":1,"to":2,
        "version":tag_version(1)?,"to_version":tag_version(2)?});
    let before = lib.archive_snapshot()?;
    let history = versions(&*lib.conn()?, 1)?;
    let scene = || -> Result<String> {
        Ok(lib.conn()?.query_row(
            "SELECT scene FROM board_history WHERE board=1 AND version=?",
            [snapshot],
            |r| r.get(0),
        )?)
    };
    let original = scene()?;
    for field in ["future", "done"] {
        // Simulate an unsupported field or a misplaced inline completion mark.
        let mut damaged: Value = serde_json::from_str(&original)?;
        damaged["nodes"][0][field] = json!(true);
        let body = damaged.to_string();
        lib.conn()?.execute(
            "UPDATE board_history SET scene=? WHERE board=1 AND version=?",
            params![body, snapshot],
        )?;
        assert!(rpc(&lib, merge.clone()).is_err());
        assert_eq!(lib.archive_snapshot()?, before);
        assert_eq!(versions(&*lib.conn()?, 1)?, history);
        assert_eq!(scene()?, body);
    }
    Ok(())
}

#[test]
fn v3_compact_scene_keeps_precise_geometry_raw_bytes_and_version_on_first_save() -> Result<()> {
    let (dir, lib) = sample()?;
    let head = rpc(&lib, create("Legacy"))?;
    drop(lib);
    let compact = r#"{"edges":[],"nodes":[
        {"item":1,"id":"one","kind":"card","w":230,"h":110},
        {"kind":"ink","id":"pen","w":18,"h":8,"x":945.3556267083401,
         "points":[[945.3556267083401,-0.5],[1.0,2.0]]}]}"#;
    let path = dir.path().join("polka.sqlite");
    let old = Connection::open(&path)?;
    old.execute("UPDATE boards SET scene=? WHERE id=1", [compact])?;
    old.execute_batch(
        "DROP TABLE board_history; PRAGMA user_version=3; PRAGMA wal_checkpoint(TRUNCATE);",
    )?;
    drop(old);
    let copy = tempdir()?;
    std::fs::copy(path, copy.path().join("polka.sqlite"))?;
    let lib = Library::open(copy.path().into())?;
    let original = read(&lib, 1)?;
    let pen = &original["scene"]["nodes"][1];
    let x = 945.3556267083401;
    assert_eq!(pen["x"].as_f64(), Some(x));
    assert_eq!(pen["points"][0][0].as_f64(), Some(x));
    assert_eq!(original["scene"]["nodes"][0]["done"], true);
    let result = write(&lib, original.clone())?;
    assert_eq!(result["changed"], false);
    assert_eq!(result["version"], head["version"]);
    assert_eq!(versions(&*lib.conn()?, 1)?["versions"], json!([]));
    let raw: String = lib
        .conn()?
        .query_row("SELECT scene FROM boards WHERE id=1", [], |r| r.get(0))?;
    assert_eq!(raw, compact);
    let mut changed = original.clone();
    changed["scene"]["nodes"][1]["weight"] = json!(2.5);
    write(&lib, changed)?;
    let previous = historical_scene(&*lib.conn()?, 1, head["version"].as_i64().unwrap())?;
    assert_eq!(previous, original["scene"]);
    assert_eq!(read(&lib, 1)?["scene"]["nodes"][1]["points"], pen["points"]);
    Ok(())
}
