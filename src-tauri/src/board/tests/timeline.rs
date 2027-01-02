use super::*;
use crate::store::generation;

fn get(lib: &Shared, id: i64) -> Result<Value> {
    rpc(lib, json!({"op":"board","id":id}))
}

fn request(lib: &Shared, id: i64, point: i64, op: &str) -> Result<Value> {
    Ok(
        json!({"op":op,"id":id,"version":get(lib,id)?["version"],"to_version":point,
              "generation":generation(&*lib.conn()?)?}),
    )
}

fn preview(lib: &Shared, id: i64, point: i64) -> Result<Value> {
    rpc(lib, request(lib, id, point, "boardSnapshot")?)
}

fn action(lib: &Shared, id: i64, point: i64, mode: &str, node: &str) -> Result<Value> {
    let mut r = request(lib, id, point, "applyBoardPoint")?;
    r["history_token"] = preview(lib, id, point)?["token"].take();
    r["node"] = json!(node);
    r["mode"] = json!(mode);
    Ok(r)
}

fn name(lib: &Shared, id: i64, point: i64, label: &str) -> Result<i64> {
    let mut r = action(lib, id, point, "", "")?;
    let version = r["version"].as_i64().unwrap();
    r["op"] = json!("saveBoardPoint");
    r["name"] = json!(label);
    rpc(lib, r)?;
    Ok(if point == 0 { version } else { point })
}

fn edit(lib: &Shared, mut board: Value) -> Result<()> {
    board["op"] = json!("saveBoard");
    board["generation"] = json!(generation(&*lib.conn()?)?);
    board["board_format"] = json!(4);
    rpc(lib, board)?;
    Ok(())
}

#[test]
fn old_profile_named_and_automatic_points_survive_restart_but_never_transfer() -> Result<()> {
    let (dir, lib) = sample()?;
    rpc(&lib, create("Board"))?;
    let first = get(&lib, 1)?;
    let mut board = first.clone();
    board["scene"]["nodes"][0]["x"] = json!(12.0);
    edit(&lib, board)?;
    drop(lib);
    let path = dir.path().join("polka.sqlite");
    let db = Connection::open(&path)?;
    db.execute_batch(
        "DROP TABLE board_point_text; DROP TABLE board_points; PRAGMA wal_checkpoint(TRUNCATE);",
    )?;
    drop(db);
    let copy = tempdir()?;
    std::fs::copy(&path, copy.path().join("polka.sqlite"))?;
    let lib = Library::open(copy.path().into())?;
    let point = first["version"].as_i64().unwrap();
    assert_eq!(preview(&lib, 1, point)?["limited"], json!([1, 2]));
    name(&lib, 1, point, "Legacy")?;
    let named = name(&lib, 1, 0, "Only here")?;
    let mut board = get(&lib, 1)?;
    board["scene"]["nodes"][2]["text"] = json!("Rewritten");
    edit(&lib, board)?;
    drop(lib);
    let lib = Library::open(copy.path().into())?;
    let before = rpc(&lib, json!({"op":"state"}))?;
    assert_eq!(before["boardHistory"], true);
    let timeline = rpc(&lib, request(&lib, 1, 0, "boardTimeline")?)?;
    assert_eq!(timeline["points"][0]["reason"], "auto");
    assert_eq!(timeline["points"][1]["label"], "Only here");
    assert_eq!(timeline["points"][2]["label"], "Legacy");
    assert_eq!(
        preview(&lib, 1, named)?["scene"]["nodes"][2]["text"],
        "Memo"
    );
    assert_eq!(rpc(&lib, json!({"op":"state"}))?, before);
    let catalog = lib.archive_snapshot()?;
    assert!(catalog.get("boardHistory").is_none());
    assert!(!catalog.to_string().contains("Only here"));
    let target_dir = tempdir()?;
    let target = Library::open(target_dir.path().into())?;
    backup::restore(target.clone(), backup::backup(lib.clone())?.reopen()?)?;
    assert_eq!(get(&target, 1)?["scene"], get(&lib, 1)?["scene"]);
    assert_eq!(
        rpc(&target, request(&target, 1, 0, "boardTimeline")?)?["points"],
        json!([])
    );
    let stale = action(&lib, 1, named, "restore", "")?;
    assert!(rpc(&target, stale).is_err());
    Ok(())
}

#[test]
fn restoring_one_matches_living_items_and_preserves_every_other_change() -> Result<()> {
    let (_dir, lib) = sample()?;
    let mut initial = create("Board");
    initial["scene"]["edges"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"other","from":"one","to":"two","text":"shared","dashed":true}));
    rpc(&lib, initial)?;
    let original = get(&lib, 1)?;
    let point = original["version"].as_i64().unwrap();
    let mut board = original.clone();
    board["scene"] = json!({"nodes":[
        {"id":"again","kind":"card","item":1,"x":750,"w":150,"h":180},
        {"id":"new","kind":"note","text":"Today","w":200,"h":120}],"edges":[]});
    edit(&lib, board)?;
    let today = get(&lib, 1)?;
    assert_eq!(
        rpc(&lib, request(&lib, 1, 0, "boardTimeline")?)?["points"][0]["reason"],
        "delete"
    );
    let snapshot = preview(&lib, 1, point)?;
    assert_eq!(snapshot["placements"]["two"]["skipped"], json!(["line"]));
    assert_eq!(snapshot["placements"]["one"]["live"], "again");
    let mut write = action(&lib, 1, point, "block", "two")?;
    for (field, invalid) in [
        ("generation", json!("")),
        ("generation", json!("wrong")),
        ("version", json!(1)),
        ("history_token", json!("bad")),
        ("id", json!(9)),
    ] {
        let mut bad = write.clone();
        bad[field] = invalid;
        assert!(rpc(&lib, bad).is_err());
    }
    assert_eq!(get(&lib, 1)?, today);
    rpc(&lib, write.clone())?;
    assert!(rpc(&lib, write.clone()).is_err());
    let partial = get(&lib, 1)?;
    assert_eq!(partial["scene"]["nodes"][0], today["scene"]["nodes"][0]);
    assert_eq!(partial["scene"]["nodes"][1], today["scene"]["nodes"][1]);
    assert_eq!(partial["scene"]["nodes"][2], original["scene"]["nodes"][0]);
    assert_eq!(partial["scene"]["edges"][0]["from"], "again");
    assert_eq!(partial["scene"]["edges"][0]["to"], "two");
    assert_eq!(partial["scene"]["edges"][0]["dashed"], true);
    assert_eq!(partial["scene"]["edges"].as_array().unwrap().len(), 1);
    write = action(&lib, 1, point, "block", "one")?;
    assert!(rpc(&lib, write.clone()).is_err());
    write["mode"] = json!("position");
    rpc(&lib, write)?;
    let moved = get(&lib, 1)?;
    assert_eq!(moved["scene"]["nodes"][0]["x"], 0.0);
    assert_eq!(moved["scene"]["nodes"][0]["id"], "again");
    assert!(marks(&lib, 1)?.is_empty());
    assert_eq!(moved["scene"]["edges"], partial["scene"]["edges"]);
    rpc(&lib, action(&lib, 1, point, "restore", "")?)?;
    assert_eq!(get(&lib, 1)?["scene"], original["scene"]);
    assert_eq!(marks(&lib, 1)?, [1]);
    let previous = moved["version"].as_i64().unwrap();
    assert_eq!(preview(&lib, 1, previous)?["scene"], moved["scene"]);
    assert_eq!(
        rpc(&lib, request(&lib, 1, 0, "boardTimeline")?)?["points"][0]["reason"],
        "restore"
    );
    Ok(())
}

#[test]
fn changed_text_requires_live_card_and_purge_also_invalidates_open_preview() -> Result<()> {
    let (_dir, lib) = sample()?;
    rpc(&lib, create("Board"))?;
    let point = name(&lib, 1, 0, "Read")?;
    let mut board = get(&lib, 1)?;
    board["scene"]["nodes"].as_array_mut().unwrap().remove(1);
    edit(&lib, board)?;
    rpc(
        &lib,
        json!({"op":"edit","id":1,"title":"Edited","body":"Today"}),
    )?;
    assert_eq!(preview(&lib, 1, point)?["changed"], json!([1]));
    let text = action(&lib, 1, point, "text", "one")?;
    let mut read = text.clone();
    read["op"] = json!("boardCardText");
    let comparison = rpc(&lib, read.clone())?;
    assert_eq!(comparison["before"]["body"], "A");
    assert_eq!(comparison["now"]["body"], "Today");
    let copy = rpc(&lib, text.clone())?["item"].as_i64().unwrap();
    let state = lib.archive_snapshot()?;
    assert_eq!(
        state["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|i| i["id"] == copy)
            .unwrap()["body"],
        "A"
    );
    rpc(&lib, json!({"op":"trash","ids":[1],"trashed":true}))?;
    assert!(rpc(&lib, text).is_err());
    assert!(rpc(&lib, read).is_err());
    assert_eq!(preview(&lib, 1, point)?["changed"], json!([]));
    assert!(rpc(&lib, action(&lib, 1, point, "block", "one")?).is_err());
    rpc(&lib, action(&lib, 1, point, "revive", "one")?)?;
    let action = action(&lib, 1, point, "restore", "")?;
    rpc(&lib, json!({"op":"trash","ids":[1],"trashed":true}))?;
    rpc(&lib, json!({"op":"purge","ids":[1]}))?;
    assert!(rpc(&lib, action).is_err());
    assert_eq!(
        preview(&lib, 1, point)?["scene"]["nodes"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert!(!lib
        .conn()?
        .prepare("SELECT 1 FROM board_point_text WHERE item=1")?
        .exists([])?);
    let board = get(&lib, 1)?;
    let discarded = rpc(
        &lib,
        json!({"op":"trashBoard","id":1,"version":board["version"]}),
    )?;
    rpc(
        &lib,
        json!({"op":"purgeBoard","id":1,"version":discarded["version"]}),
    )?;
    assert!(!lib
        .conn()?
        .prepare("SELECT 1 FROM board_points UNION ALL SELECT 1 FROM board_point_text")?
        .exists([])?);
    Ok(())
}

#[test]
fn variants_share_cards_and_can_reset_marks_or_detach_one() -> Result<()> {
    let (_dir, lib) = sample()?;
    rpc(&lib, create("Board"))?;
    let point = name(&lib, 1, 0, "Start")?;
    let original = get(&lib, 1)?;
    for (mode, source, expected) in [("variant", 0, vec![1]), ("template", point, vec![])] {
        let mut copy = action(&lib, 1, source, mode, "")?;
        copy["name"] = json!(mode);
        let id = rpc(&lib, copy.clone())?["id"].as_i64().unwrap();
        assert!(rpc(&lib, copy).is_err());
        assert_eq!(marks(&lib, id)?, expected);
        assert_eq!(get(&lib, id)?["scene"]["nodes"][1]["item"], 1);
    }
    assert_eq!(get(&lib, 1)?, original);
    assert_eq!(
        lib.archive_snapshot()?["items"].as_array().unwrap().len(),
        3
    );
    rpc(&lib, action(&lib, 2, 0, "detach", "one")?)?;
    let variant = get(&lib, 2)?;
    assert_eq!(variant["scene"]["nodes"][1]["item"], 4);
    assert_eq!(marks(&lib, 2)?, [4]);
    assert_eq!(get(&lib, 1)?, original);
    assert_eq!(get(&lib, 3)?["scene"]["nodes"][1]["item"], 1);
    Ok(())
}

#[test]
fn a_long_edit_burst_keeps_named_points_and_the_scene_before_a_delete() -> Result<()> {
    let (_dir, lib) = sample()?;
    rpc(&lib, create("Board"))?;
    let named = name(&lib, 1, 0, "Keep")?;
    let mut change = get(&lib, 1)?;
    let deleted = change["version"].as_i64().unwrap();
    change["scene"]["nodes"].as_array_mut().unwrap().remove(1);
    edit(&lib, change)?;
    for x in 1..36 {
        let mut change = get(&lib, 1)?;
        change["scene"]["nodes"][0]["x"] = json!(x);
        edit(&lib, change)?;
    }
    let timeline = rpc(&lib, request(&lib, 1, 0, "boardTimeline")?)?;
    assert_eq!(timeline["points"].as_array().unwrap().len(), 20);
    assert!(preview(&lib, 1, named).is_ok());
    assert!(preview(&lib, 1, deleted).is_ok());
    assert!(!lib
        .conn()?
        .prepare("PRAGMA foreign_key_check")?
        .exists([])?);
    Ok(())
}

#[test]
fn older_labels_and_material_previews_have_version_guards() -> Result<()> {
    let (_dir, lib) = sample()?;
    rpc(&lib, create("Board"))?;
    let first = name(&lib, 1, 0, "One")?;
    let mut stale = action(&lib, 1, first, "", "")?;
    stale["op"] = json!("saveBoardPoint");
    stale["name"] = json!("Stale label");
    name(&lib, 1, first, "Two")?;
    assert!(rpc(&lib, stale).is_err());
    let edit = action(&lib, 1, first, "variant", "")?;
    let mut stale_variant = edit;
    stale_variant["name"] = json!("Old");
    rpc(
        &lib,
        json!({"op":"edit","id":1,"title":"Updated","body":"New"}),
    )?;
    assert!(rpc(&lib, stale_variant).is_err());
    assert_eq!(
        lib.archive_snapshot()?["boards"].as_array().unwrap().len(),
        1
    );
    Ok(())
}

#[test]
fn large_notes_do_not_crowd_out_the_layout_or_expose_partial_text() -> Result<()> {
    let (_dir, lib) = sample()?;
    let long = "字".repeat(MB / 3);
    for id in [1, 2] {
        rpc(
            &lib,
            json!({"op":"edit","id":id,"title":"Long note","body":long}),
        )?;
    }
    rpc(&lib, create("Board"))?;
    let version = name(&lib, 1, 0, "Long notes")?;
    let point = preview(&lib, 1, version)?;
    assert_eq!(point["limited"], json!([2]));
    assert_eq!(point["scene"]["nodes"].as_array().unwrap().len(), 3);
    rpc(
        &lib,
        json!({"op":"edit","id":2,"title":"Short","body":"Now"}),
    )?;
    let mut secret = action(&lib, 1, version, "text", "two")?;
    assert!(rpc(&lib, secret.clone()).is_err());
    secret["op"] = json!("boardCardText");
    assert!(rpc(&lib, secret).is_err());
    let bytes = lib
        .conn()?
        .query_row("SELECT card_bytes FROM board_points", [], |row| {
            row.get::<_, i64>(0)
        })?;
    assert!(bytes >= MB as i64 && bytes <= 2 * MB as i64);
    Ok(())
}

#[test]
fn restored_links_keep_their_ids_in_trash_and_drop_purged_targets() -> Result<()> {
    let (_dir, lib) = sample()?;
    rpc(&lib, create("Map"))?;
    rpc(&lib, create("Other"))?;
    let mut source = get(&lib, 1)?;
    source["scene"]["nodes"][2]["link"] = json!({"board":2,"node":"one"});
    edit(&lib, source)?;
    let named = name(&lib, 1, 0, "With link")?;
    let mut empty = get(&lib, 1)?;
    empty["scene"] = json!({"nodes":[],"edges":[]});
    edit(&lib, empty)?;
    let removed = rpc(
        &lib,
        json!({"op":"trashBoard","id":2,"version":get(&lib,2)?["version"]}),
    )?;
    let mut variant = action(&lib, 1, named, "variant", "")?;
    variant["name"] = json!("Variant");
    rpc(&lib, variant)?;
    assert_eq!(get(&lib, 3)?["scene"]["nodes"][2]["link"]["board"], 2);
    rpc(&lib, action(&lib, 1, named, "restore", "")?)?;
    assert_eq!(get(&lib, 1)?["scene"]["nodes"][2]["link"]["node"], "one");
    rpc(
        &lib,
        json!({"op":"purgeBoard","id":2,"version":removed["version"]}),
    )?;
    for scene in [get(&lib, 1)?, get(&lib, 3)?, preview(&lib, 1, named)?] {
        assert!(scene["scene"]["nodes"][2].get("link").is_none());
    }
    Ok(())
}

#[test]
fn detached_link_keeps_its_source_and_tags_across_a_zip_round_trip() -> Result<()> {
    let (_dir, lib) = sample()?;
    rpc(&lib, json!({"op":"previews","done":false}))?;
    let url = "https://example.invalid/lesson";
    let generation = generation(&*lib.conn()?)?;
    rpc(
        &lib,
        json!({"op":"add","items":[{"url":url,"body":"Details","title":"Lesson","tag_names":["Week 2"]}],
               "generation":generation}),
    )?;
    let mut scene = create("Links");
    scene["scene"]["nodes"][1]["item"] = json!(4);
    rpc(&lib, scene)?;
    rpc(&lib, action(&lib, 1, 0, "detach", "one")?)?;
    let dir = tempdir()?;
    let restored = Library::open(dir.path().into())?;
    backup::restore(restored.clone(), backup::backup(lib.clone())?.reopen()?)?;
    let catalog = restored.archive_snapshot()?;
    let items = catalog["items"].as_array().unwrap();
    let original = items.iter().find(|i| i["id"] == 4).unwrap();
    let copy = items.iter().find(|i| i["id"] == 5).unwrap();
    assert_eq!(original["kind"], "link");
    assert_eq!(original["url"], url);
    assert_eq!(copy["kind"], "note");
    assert_eq!(copy["url"], "");
    assert_eq!(copy["body"], format!("{url}\n\nDetails"));
    assert_eq!(copy["title"], "Lesson");
    assert_eq!(catalog["itemTags"], json!([[4, 1], [5, 1]]));
    assert_eq!(marks(&restored, 1)?, [5]);
    Ok(())
}
