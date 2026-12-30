use super::{
    add, archive, backup, call, contents, json, open, snapshot, tempdir, Library, Result, Shared,
    Value,
};
use crate::folder_sync::{run, Action};

fn marked_board(db: &Shared, scope: i64) -> Result<Value> {
    add(db, json!([{"body":"Red"}, {"body":"Green"}]))?;
    call(
        db,
        json!({"op":"saveBoard","name":"План","scope":scope,"scene":{
            "nodes":[
                {"id":"a","kind":"card","item":1,"w":240,"h":180,"done":true},
                {"id":"b","kind":"card","item":2,"x":300,"w":240,"h":180,"done":true},
                {"id":"n","kind":"note","y":220,"w":180,"h":120,"text":"Продолжить"}
            ],
            "edges":[{"id":"an","from":"a","to":"n"},{"id":"nb","from":"n","to":"b"}]
        }}),
    )
}

fn note_board(db: &Shared, name: &str) -> Result<Value> {
    call(
        db,
        json!({"op":"saveBoard","name":name,"scene":{
            "nodes":[{"id":"n","kind":"note","w":180,"h":120,"text":name}],"edges":[]
        }}),
    )
}

fn read(db: &Shared, board: &Value) -> Result<Value> {
    call(db, json!({"op":"board","id":board["id"]}))
}

fn change(db: &Shared, op: &str, board: &Value) -> Result<Value> {
    call(
        db,
        json!({"op":op,"id":board["id"],"version":board["version"]}),
    )
}

#[test]
fn trash_hides_board_and_usages_but_preserves_scene_and_marks_after_restart() -> Result<()> {
    let (dir, db) = open();
    let board = marked_board(&db, 0)?;
    let original = read(&db, &board)?;
    let before = call(&db, json!({"op":"state","incremental":true}))?;
    assert_eq!(before["trashedBoards"], json!([]));
    let usages = json!({"op":"usages","id":1});
    assert_eq!(call(&db, usages.clone())?["boards"], json!([board["id"]]));

    let removed = change(&db, "trashBoard", &board)?;
    assert!(read(&db, &board).is_err());
    assert_eq!(call(&db, usages.clone())?["boards"], json!([]));
    let state = snapshot(&db);
    assert_eq!(state["items"], before["items"]);
    assert_eq!(state["boards"], json!([]));
    assert_eq!(
        state["trashedBoards"],
        json!([{
            "id":board["id"],"version":removed["version"],"scope":0,"name":"План"
        }])
    );
    let request = json!({"op":"state","incremental":true,
        "since":before["rev"],"instance":before["instance"]});
    let delta = call(&db, request.clone())?;
    assert_eq!(delta["delta"], true);
    assert_eq!(delta["boards"], json!([]));
    assert_eq!(delta["trashedBoards"], state["trashedBoards"]);
    let bytes = db.catalog_bytes(&serde_json::from_value(request)?)?;
    assert_eq!(serde_json::from_slice::<Value>(&bytes)?, delta);
    let full = db.archive_snapshot()?;
    assert_eq!(full["boards"], json!([]));
    assert_eq!(full["trashedBoards"][0]["done"], json!([1, 2]));
    assert_eq!(
        full["trashedBoards"][0]["scene"]["edges"],
        original["scene"]["edges"]
    );

    drop(db);
    let db = Library::open(dir.path().into())?;
    assert_eq!(snapshot(&db)["trashedBoards"], state["trashedBoards"]);
    let restored = change(&db, "restoreBoard", &state["trashedBoards"][0])?;
    assert_eq!(restored["id"], board["id"]);
    assert_eq!(read(&db, &board)?["scene"], original["scene"]);
    assert_eq!(call(&db, usages)?["boards"], json!([board["id"]]));
    assert_eq!(snapshot(&db)["trashedBoards"], json!([]));
    assert_eq!(snapshot(&db)["items"], before["items"]);
    Ok(())
}

#[test]
fn stale_commands_never_remove_or_restore_a_newer_board() -> Result<()> {
    let (_dir, db) = open();
    let board = marked_board(&db, 0)?;
    let current = call(
        &db,
        json!({"op":"renameBoard","id":board["id"],
        "version":board["version"],"name":"Занятия"}),
    )?;
    let active = snapshot(&db);
    for op in ["trashBoard", "deleteBoard"] {
        assert!(change(&db, op, &board).is_err());
    }
    assert!(change(&db, "purgeBoard", &current).is_err());
    assert_eq!(snapshot(&db), active);

    let removed = change(&db, "deleteBoard", &current)?;
    let trash = snapshot(&db);
    assert_eq!(trash["trashedBoards"][0]["id"], board["id"]);
    assert_eq!(trash["trashedBoards"][0]["name"], "Занятия");
    for op in ["restoreBoard", "purgeBoard"] {
        assert!(change(&db, op, &current).is_err());
    }
    assert_eq!(snapshot(&db), trash);
    let restored = change(&db, "restoreBoard", &removed)?;
    assert!(change(&db, "trashBoard", &current).is_err());
    let latest = change(&db, "trashBoard", &restored)?;
    assert!(change(&db, "purgeBoard", &removed).is_err());
    change(&db, "purgeBoard", &latest)?;
    assert!(change(&db, "restoreBoard", &latest).is_err());
    assert!(read(&db, &board).is_err());
    assert_eq!(snapshot(&db)["trashedBoards"], json!([]));
    assert_eq!(snapshot(&db)["items"], active["items"]);
    assert!(db.archive_snapshot()?.get("trashedBoards").is_none());
    Ok(())
}

#[test]
fn restore_preserves_other_boards_with_the_same_name() -> Result<()> {
    let (_dir, db) = open();
    let first = marked_board(&db, 0)?;
    let removed = change(&db, "trashBoard", &first)?;
    let second = note_board(&db, "План")?;
    let second_removed = change(&db, "trashBoard", &second)?;
    let trash = snapshot(&db);
    assert_eq!(trash["trashedBoards"].as_array().unwrap().len(), 2);
    assert_eq!(trash["trashedBoards"][0]["name"], "План");
    assert_eq!(trash["trashedBoards"][1]["name"], "План");

    let active = note_board(&db, "План")?;
    let keep = read(&db, &active)?;
    let second_restored = change(&db, "restoreBoard", &second_removed)?;
    assert_eq!(second_restored["name"], "План (2)");
    let restored = change(&db, "restoreBoard", &removed)?;
    assert_eq!(restored["name"], "План (3)");
    assert_eq!(read(&db, &first)?["name"], restored["name"]);
    assert_eq!(read(&db, &second)?["name"], second_restored["name"]);
    assert_eq!(read(&db, &active)?, keep);
    Ok(())
}

#[test]
fn archived_board_follows_parent_folder_and_loses_only_purged_cards() -> Result<()> {
    let (_dir, db) = open();
    call(&db, json!({"op":"folder","name":"Root"}))?;
    call(&db, json!({"op":"folder","name":"Child","folder":1}))?;
    let board = marked_board(&db, 2)?;
    let removed = change(&db, "trashBoard", &board)?;
    call(&db, json!({"op":"deleteFolder","id":2}))?;
    let moved = db.archive_snapshot()?["trashedBoards"][0].clone();
    assert_eq!(moved["scope"], 1);
    assert!(change(&db, "restoreBoard", &removed).is_err());
    call(&db, json!({"op":"trash","ids":[1],"trashed":true}))?;
    assert_eq!(db.archive_snapshot()?["trashedBoards"][0], moved);
    call(&db, json!({"op":"purge","ids":[1]}))?;
    assert!(change(&db, "restoreBoard", &moved).is_err());
    let cleaned = db.archive_snapshot()?["trashedBoards"][0].clone();
    assert_eq!(cleaned["done"], json!([2]));
    let mut scene = moved["scene"].clone();
    scene["nodes"].as_array_mut().unwrap().remove(0);
    scene["edges"].as_array_mut().unwrap().remove(0);
    assert_eq!(cleaned["scene"], scene);
    change(&db, "restoreBoard", &cleaned)?;
    let restored = read(&db, &board)?;
    assert_eq!(restored["scope"], 1);
    scene["nodes"][0]["done"] = json!(true);
    assert_eq!(restored["scene"], scene);
    assert_eq!(
        call(&db, json!({"op":"usages","id":2}))?["boards"],
        json!([board["id"]])
    );
    Ok(())
}

#[test]
fn zip_and_folder_restore_archived_boards_and_reserve_their_ids() -> Result<()> {
    for only_trash in [true, false] {
        let (_source, source) = open();
        let board = if only_trash {
            note_board(&source, "Набросок")?
        } else {
            note_board(&source, "Активная")?;
            marked_board(&source, 0)?
        };
        let original = read(&source, &board)?;
        change(&source, "trashBoard", &board)?;
        let archive = source.archive_snapshot()?;
        if only_trash {
            assert_eq!(archive["trashedBoards"][0]["done"], json!([]));
        }
        let (_copy, copy) = open();
        let zip = backup::backup(source.clone())?;
        assert_eq!(
            backup::restore(copy.clone(), zip.reopen()?)?,
            if only_trash { 0 } else { 2 }
        );
        assert!(backup::restore(copy.clone(), zip.reopen()?).is_err());

        let cloud = tempdir()?;
        let connect = |db: &Shared| run(db, Action::Connect(cloud.path().into()), true);
        let (_peer, peer) = open();
        assert_eq!(connect(&source)?["state"], "ready");
        assert_eq!(connect(&peer)?["state"], "changed");
        assert_eq!(run(&peer, Action::Tick, true)?["state"], "ready");
        for db in [&copy, &peer] {
            assert_eq!(contents(db), contents(&source));
            assert_eq!(
                db.archive_snapshot()?["trashedBoards"],
                archive["trashedBoards"]
            );
            let fresh = note_board(db, "Новая")?;
            assert!(fresh["id"].as_i64().unwrap() > board["id"].as_i64().unwrap());
            change(db, "restoreBoard", &snapshot(db)["trashedBoards"][0])?;
            assert_eq!(read(db, &board)?["scene"], original["scene"]);
            assert_eq!(read(db, &fresh)?["name"], "Новая");
        }
        assert_eq!(run(&peer, Action::Tick, true)?["state"], "ready");
        assert_eq!(run(&source, Action::Tick, true)?["state"], "changed");
        assert_eq!(contents(&source), contents(&peer));
        assert_eq!(read(&source, &board)?["scene"], original["scene"]);
    }
    Ok(())
}

#[test]
fn different_trash_only_libraries_conflict_instead_of_overwriting_each_other() -> Result<()> {
    let cloud = tempdir()?;
    let (_left, left) = open();
    let (_right, right) = open();
    for (db, name) in [(&left, "One"), (&right, "Two")] {
        let board = note_board(db, name)?;
        change(db, "trashBoard", &board)?;
    }
    let before = contents(&right);
    let connect = |db: &Shared| run(db, Action::Connect(cloud.path().into()), true);
    assert_eq!(connect(&left)?["state"], "ready");
    assert_eq!(connect(&right)?["state"], "conflict");
    assert_eq!(contents(&right), before);
    Ok(())
}

#[test]
fn zip_rejects_duplicate_board_ids_and_invalid_archived_marks_atomically() -> Result<()> {
    let (_source, source) = open();
    let board = marked_board(&source, 0)?;
    change(&source, "trashBoard", &board)?;
    note_board(&source, "Active")?;
    let original = source.archive_snapshot()?;
    let mut duplicate = original.clone();
    duplicate["trashedBoards"][0]["id"] = original["boards"][0]["id"].clone();
    let mut dangling = original;
    dangling["trashedBoards"][0]["done"] = json!([99]);
    let (_copy, copy) = open();
    let empty = snapshot(&copy);
    for malformed in [duplicate, dangling] {
        assert!(backup::restore(copy.clone(), archive(&malformed, &[])).is_err());
        assert_eq!(snapshot(&copy), empty);
    }
    Ok(())
}
