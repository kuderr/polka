use super::*;
use crate::{
    agents::{execute_with_access, Access, Action},
    backup,
    store::{generation, Library, Shared},
};
use std::io::{Cursor, Write};
use tempfile::{tempdir, TempDir};
use zip::{write::SimpleFileOptions, ZipWriter};

fn rpc(app: &Shared, value: Value) -> Result<Value> {
    app.execute(serde_json::from_value(value)?)
}

fn sample() -> Result<(TempDir, Shared)> {
    let dir = tempdir()?;
    let app = Library::open(dir.path().into())?;
    rpc(&app, json!({"op":"agentAccess","id":4}))?;
    rpc(&app, json!({"op":"previews","done":false}))?;
    rpc(
        &app,
        json!({"op":"add","items":[
            {"title":"First","body":"Keep\n\n- [x] A","url":"https://example.org/a"},
            {"title":"Private","body":"Hidden text"},
            {"title":"Third","url":"https://example.org/c"},
            {"title":"Fourth"}
        ]}),
    )?;
    Ok((dir, app))
}

fn version(app: &Shared, kind: &str, id: i64) -> Result<i64> {
    let db = app.conn()?;
    entity_version(&db, kind, id)
}

fn target(app: &Shared, kind: &str, id: i64) -> Result<Value> {
    Ok(json!({"id":id,"expected_version":version(app,kind,id)?}))
}

fn call(app: &Shared, tool: &str, mut args: Value) -> Result<Value> {
    if args.get("generation").is_none() {
        let db = app.conn()?;
        args["generation"] = json!(generation(&db)?);
    }
    execute_with_access(app, Action::parse(tool, args)?, Access::Full)
}

fn restore(app: &Shared, kind: &str, id: i64) -> Result<Value> {
    call(
        app,
        "restore_items",
        json!({"kind":kind,"items":[target(app,kind,id)?]}),
    )
}

fn item(app: &Shared, id: i64) -> Result<Value> {
    Ok(rpc(app, json!({"op":"state"}))?["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["id"] == id)
        .unwrap()
        .clone())
}

fn board(app: &Shared, name: &str, scope: i64) -> Result<Value> {
    rpc(
        app,
        json!({"op":"saveBoard","name":name,"scope":scope,"scene":{"nodes":[
        {"id":"a","kind":"card","item":1,"w":150,"h":180,"done":true},
        {"id":"b","kind":"card","item":2,"w":150,"h":180}
    ],"edges":[{"id":"edge","from":"a","to":"b"}]}}),
    )
}

fn folder(app: &Shared, name: &str, parent: i64) -> Result<i64> {
    Ok(
        rpc(app, json!({"op":"folder","name":name,"folder":parent}))?["id"]
            .as_i64()
            .unwrap(),
    )
}

fn plan(app: &Shared) -> Result<i64> {
    let id = rpc(app, json!({"op":"plan","name":"Reading"}))?["id"]
        .as_i64()
        .unwrap();
    rpc(app, json!({"op":"addSteps","plan":id,"ids":[1,2,3]}))?;
    rpc(app, json!({"op":"done","plan":id,"id":2,"done":true}))?;
    Ok(id)
}

fn steps(app: &Shared, id: i64) -> Result<Value> {
    let db = app.conn()?;
    let mut statement =
        db.prepare("SELECT item,position,done FROM steps WHERE plan=? ORDER BY position")?;
    let rows = statement
        .query_map([id], |r| Ok([r.get::<_, i64>(0)?, r.get(1)?, r.get(2)?]))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!(rows))
}

#[test]
fn material_patch_preserves_manual_fields_and_preview_is_read_only() -> Result<()> {
    let (_dir, app) = sample()?;
    let cover = app.store(b"synthetic thumbnail")?;
    let original = app.store(b"synthetic original")?;
    app.conn()?.execute(
        "UPDATE items SET cover=?,original_cover=?,manual=manual|2 WHERE id=2",
        params![cover, original],
    )?;
    rpc(&app, json!({"op":"previews","done":true}))?;
    let generation = generation(&*app.conn()?)?;
    let tag = rpc(
        &app,
        json!({"op":"createTag","generation":generation,"name":"Topic"}),
    )?["id"]
        .clone();
    let mut edit = target(&app, "material", 1)?;
    edit["cover_material_id"] = json!(2);
    edit["tag_ids"] = json!([tag]);
    edit["dry_run"] = json!(true);
    let before = app.archive_snapshot()?;
    let writes = app.conn()?.total_changes();
    let preview = call(&app, "update_material", edit.clone())?;
    assert_eq!(preview["fields"], json!(["cover", "tag_ids"]));
    assert!(!preview.to_string().contains(&cover));
    assert_eq!(app.conn()?.total_changes(), writes);
    assert_eq!(app.archive_snapshot()?, before);
    edit["dry_run"] = json!(false);
    let saved = call(&app, "update_material", edit.clone())?;
    assert_eq!(saved["version"], preview["version"]);
    assert_eq!(saved["preview_pending"], false);
    let after = item(&app, 1)?;
    assert_eq!(after["manual"], 3);
    assert_eq!(after["cover"], cover);
    assert_eq!(after["originalCover"], original);
    assert_eq!(after["body"], "Keep\n\n- [x] A");
    assert_eq!(after["title"], "First");
    assert_eq!(after["url"], "https://example.org/a");
    assert!(call(&app, "update_material", edit.clone()).is_err());
    edit["expected_version"] = saved["version"].clone();
    edit["url"] = json!("https://EXAMPLE.ORG/a");
    let token = app.sync_token();
    assert_eq!(
        call(&app, "update_material", edit.clone())?["changed"],
        false
    );
    assert_eq!(app.sync_token(), token);
    assert_eq!(item(&app, 1)?, after);
    edit["url"] = json!("https://example.org/fresh");
    edit.as_object_mut().unwrap().remove("cover_material_id");
    let result = call(&app, "update_material", edit)?;
    assert_eq!(result["preview_pending"], true);
    assert_eq!(item(&app, 1)?["state"], "pending");
    assert_eq!(item(&app, 1)?["cover"], cover);
    assert_eq!(item(&app, 1)?["title"], "First");
    let mut text = target(&app, "material", 1)?;
    text["body"] = json!("");
    text["cover_material_id"] = json!(0);
    let result = call(&app, "update_material", text)?;
    assert_eq!(result["tag_ids"], json!([tag]));
    assert_eq!(item(&app, 1)?["body"], "");
    assert_eq!(item(&app, 1)?["originalCover"], "");
    assert_eq!(item(&app, 1)?["cover"], "");
    Ok(())
}

#[test]
fn strict_patch_rejects_bad_sources_and_rolls_back_invalid_tags() -> Result<()> {
    let (_dir, app) = sample()?;
    rpc(&app, json!({"op":"trash","ids":[2],"trashed":true}))?;
    let snapshot = app.archive_snapshot()?;
    for (field, value) in [
        ("title", Value::Null),
        ("body", Value::Null),
        ("title", json!("  ")),
        ("title", json!("x".repeat(501))),
        ("url", json!("file:///tmp/no")),
        ("url", json!("https://user:pass@example.org/")),
        ("url", json!("https://example.org/c?utm_source=ignored")),
        ("tag_ids", json!([999])),
        ("cover_material_id", json!(2)),
        ("cover_material_id", json!("../../test")),
        ("cover_material_id", json!(4)),
        ("cover", json!("../../test")),
        ("manual", json!(0)),
        ("generation", json!("old")),
    ] {
        let mut args = target(&app, "material", 1)?;
        args["body"] = json!("must roll back");
        args[field] = value;
        assert!(call(&app, "update_material", args).is_err(), "{field}");
        assert_eq!(app.archive_snapshot()?, snapshot);
    }
    let mut note = target(&app, "material", 4)?;
    note["url"] = json!("https://example.org/card");
    assert!(call(&app, "update_material", note).is_err());
    let mut hidden = target(&app, "material", 2)?;
    hidden["body"] = json!("overwrite");
    assert!(call(&app, "update_material", hidden).is_err());
    Ok(())
}

#[test]
fn move_delete_restore_batches_are_atomic_and_report_only_live_boards() -> Result<()> {
    let (_dir, app) = sample()?;
    let destination = folder(&app, "Work", 0)?;
    let live = board(&app, "Live", 0)?;
    let private = board(&app, "Removed", 0)?;
    rpc(
        &app,
        json!({"op":"trashBoard","id":private["id"],"version":private["version"]}),
    )?;
    let targets = json!([target(&app, "material", 1)?, target(&app, "material", 2)?]);
    let mut args = json!({"items":targets,"folder":destination,"dry_run":true});
    let before = app.archive_snapshot()?;
    let preview = call(&app, "move_materials", args.clone())?;
    assert_eq!(preview["board_ids"], json!([live["id"]]));
    assert_eq!(preview["count"], 2);
    assert_eq!(app.archive_snapshot()?, before);
    args["dry_run"] = json!(false);
    args["items"][1]["expected_version"] = json!(777);
    assert!(call(&app, "move_materials", args.clone()).is_err());
    assert_eq!(app.archive_snapshot()?, before);
    args["items"] = targets;
    let moved = call(&app, "move_materials", args.clone())?;
    assert_eq!(moved["items"], preview["items"]);
    assert!(call(&app, "move_materials", args).is_err());
    let delete = json!({"items":[target(&app,"material",1)?,target(&app,"material",2)?]});
    let mut stale = delete.clone();
    stale["items"][1]["expected_version"] = json!(777);
    assert!(call(&app, "delete_materials", stale).is_err());
    assert_eq!(item(&app, 1)?["trashed"], 0);
    let result = call(&app, "delete_materials", delete)?;
    assert_eq!(result["board_ids"], json!([live["id"]]));
    assert_eq!(result["items"][0]["version"], version(&app, "material", 1)?);
    assert_ne!(item(&app, 1)?["trashed"], 0);
    let mut recover =
        json!({"kind":"material","items":[target(&app,"material",2)?,target(&app,"material",1)?]});
    rpc(
        &app,
        json!({"op":"add","items":[{"url":"https://example.org/a?utm_source=copy"}]}),
    )?;
    let before = app.archive_snapshot()?;
    assert!(call(&app, "restore_items", recover.clone()).is_err());
    assert_eq!(app.archive_snapshot()?, before);
    rpc(&app, json!({"op":"trash","ids":[5],"trashed":true}))?;
    recover["dry_run"] = json!(true);
    let preview = call(&app, "restore_items", recover.clone())?;
    assert!(!preview.to_string().contains("Private"));
    assert_ne!(item(&app, 1)?["trashed"], 0);
    recover["dry_run"] = json!(false);
    assert_eq!(call(&app, "restore_items", recover.clone())?["count"], 2);
    assert!(call(&app, "restore_items", recover).is_err());
    assert_eq!(item(&app, 2)?["folder"], destination);
    assert_eq!(item(&app, 1)?["trashed"], 0);
    Ok(())
}

#[test]
fn permissions_and_generation_are_rechecked_between_preview_and_commit() -> Result<()> {
    let (_dir, app) = sample()?;
    let mut args = json!({"items":[target(&app,"material",1)?],"dry_run":true});
    let preview = call(&app, "delete_materials", args.clone())?;
    args["generation"] = preview["generation"].clone();
    args["dry_run"] = json!(false);
    for cap in [Access::Read, Access::Add, Access::Write] {
        assert!(
            execute_with_access(&app, Action::parse("delete_materials", args.clone())?, cap)
                .is_err()
        );
    }
    rpc(&app, json!({"op":"agentAccess","id":3}))?;
    assert!(call(&app, "delete_materials", args.clone()).is_err());
    rpc(&app, json!({"op":"agentAccess","id":4}))?;
    app.conn()?.execute(
        "INSERT OR REPLACE INTO library_info(id,identity) VALUES(2,'other')",
        [],
    )?;
    assert!(call(&app, "delete_materials", args).is_err());
    assert_eq!(item(&app, 1)?["trashed"], 0);
    Ok(())
}

#[test]
fn study_reorder_keeps_sparse_hidden_slots_and_progress_is_per_list() -> Result<()> {
    let (_dir, app) = sample()?;
    let list = plan(&app)?;
    board(&app, "Progress", 0)?;
    rpc(&app, json!({"op":"addSteps","plan":1,"ids":[1,2,3]}))?;
    app.conn()?
        .execute("UPDATE steps SET position=position*3 WHERE plan=?", [list])?;
    let old = target(&app, "study_list", list)?;
    rpc(&app, json!({"op":"trash","ids":[2],"trashed":true}))?;
    assert_ne!(old["expected_version"], version(&app, "study_list", list)?);
    let mut reorder = target(&app, "study_list", list)?;
    let before = app.archive_snapshot()?;
    for bad in [
        json!([1]),
        json!([3, 3]),
        json!([3, 2, 1]),
        json!([2, 1]),
        json!([4, 1]),
    ] {
        reorder["items"] = bad;
        assert!(call(&app, "reorder_study_list", reorder.clone()).is_err());
    }
    reorder["items"] = json!([3, 1]);
    reorder["dry_run"] = json!(true);
    let preview = call(&app, "reorder_study_list", reorder.clone())?;
    assert_eq!(
        preview["moves"],
        json!([{"item":3,"from":9,"to":3},{"item":1,"from":3,"to":9}])
    );
    assert_eq!(app.archive_snapshot()?, before);
    reorder["dry_run"] = json!(false);
    let saved = call(&app, "reorder_study_list", reorder.clone())?;
    assert_eq!(steps(&app, list)?, json!([[3, 3, 0], [2, 6, 1], [1, 9, 0]]));
    assert!(call(&app, "reorder_study_list", reorder.clone()).is_err());
    reorder["expected_version"] = saved["version"].clone();
    assert_eq!(call(&app, "reorder_study_list", reorder)?["changed"], false);
    let mut progress = target(&app, "study_list", list)?;
    progress["done"] = json!(true);
    let before = app.archive_snapshot()?;
    for bad in [json!([]), json!([3, 2]), json!([3, 4]), json!([3, 3])] {
        progress["items"] = bad;
        assert!(call(&app, "set_study_progress", progress.clone()).is_err());
        assert_eq!(app.archive_snapshot()?, before);
    }
    progress["items"] = json!([3]);
    let saved = call(&app, "set_study_progress", progress.clone())?;
    assert_eq!(saved["step_ids"], json!([3]));
    progress["expected_version"] = saved["version"].clone();
    assert_eq!(
        call(&app, "set_study_progress", progress)?["changed"],
        false
    );
    assert_eq!(steps(&app, 1)?, json!([[1, 1, 0], [2, 2, 0], [3, 3, 0]]));
    assert_eq!(app.archive_snapshot()?["boards"][0]["done"], json!([1]));
    restore(&app, "material", 2)?;
    assert_eq!(steps(&app, list)?, json!([[3, 3, 1], [2, 6, 1], [1, 9, 0]]));
    Ok(())
}

#[test]
fn list_recovery_preserves_marks_and_hidden_slots_and_protects_today() -> Result<()> {
    let (_dir, app) = sample()?;
    let list = plan(&app)?;
    let mut today = target(&app, "study_list", 1)?;
    assert!(call(&app, "delete_study_list", today.clone()).is_err());
    today["name"] = json!("Renamed");
    assert!(call(&app, "update_study_list", today).is_err());
    assert!(rpc(&app, json!({"op":"deletePlan","id":1})).is_err());
    let mut rename = target(&app, "study_list", list)?;
    rename["name"] = json!("Course");
    call(&app, "update_study_list", rename)?;
    rpc(&app, json!({"op":"trash","ids":[2],"trashed":true}))?;
    let deleted = call(&app, "delete_study_list", target(&app, "study_list", list)?)?;
    assert_eq!(deleted["step_count"], 2);
    assert_eq!(steps(&app, list)?, json!([]));
    let state = rpc(&app, json!({"op":"state"}))?;
    // The owner's Trash index counts every recoverable reference, including
    // hidden cards. The agent's mutation receipt reports visible steps only.
    assert_eq!(
        state["entityTrash"]["studyLists"],
        json!([{"id":list,"version":deleted["version"],"name":"Course","count":3}])
    );
    assert!(state["entityTrash"]["studyLists"][0].get("steps").is_none());
    let archive = app.archive_snapshot()?;
    let removed = &archive["entityTrash"]["studyLists"][0];
    assert!(removed.get("count").is_none());
    assert_eq!(
        removed["steps"],
        json!([
            {"item":1,"position":1,"done":false},
            {"item":2,"position":2,"done":true},
            {"item":3,"position":3,"done":false}
        ])
    );
    rpc(&app, json!({"op":"plan","name":"Course"}))?;
    let preview = call(
        &app,
        "restore_items",
        json!({"kind":"study_list",
        "items":[target(&app,"study_list",list)?],"dry_run":true}),
    )?;
    assert_eq!(preview["warnings"], json!(["name_conflict"]));
    assert!(!preview.to_string().contains("Course"));
    assert_eq!(steps(&app, list)?, json!([]));
    let restored = restore(&app, "study_list", list)?;
    assert_eq!(restored["items"][0]["name"], "Course (2)");
    assert_eq!(restored["items"][0]["step_count"], 2);
    assert_eq!(steps(&app, list)?, json!([[1, 1, 0], [2, 2, 1], [3, 3, 0]]));
    assert_eq!(item(&app, 2)?["body"], "Hidden text");
    assert_ne!(item(&app, 2)?["trashed"], 0);
    let removed = rpc(&app, json!({"op":"deletePlan","id":list}))?;
    let db = app.conn()?;
    let library = generation(&db)?;
    drop(db);
    rpc(
        &app,
        json!({"op":"purgeGroup","mode":"study_list","id":list,
        "generation":library,"version":removed["version"]}),
    )?;
    assert!(restore(&app, "study_list", list).is_err());
    assert!(app.archive_snapshot()?.get("entityTrash").is_none());
    Ok(())
}

#[test]
fn folder_changes_preview_live_descendants_and_preserve_later_moves() -> Result<()> {
    let (_dir, app) = sample()?;
    let root = folder(&app, "Root", 0)?;
    let other = folder(&app, "Other", 0)?;
    let child = folder(&app, "Child", root)?;
    let nested = folder(&app, "Nested", child)?;
    let mut change = target(&app, "folder", root)?;
    change["parent"] = json!(nested);
    assert!(call(&app, "move_folder", change.clone()).is_err());
    change["parent"] = json!(other);
    call(&app, "move_folder", change)?;
    let mut rename = target(&app, "folder", root)?;
    rename["name"] = json!("Main");
    call(&app, "update_folder", rename)?;
    rpc(&app, json!({"op":"move","folder":root,"ids":[1,2,3]}))?;
    rpc(&app, json!({"op":"move","folder":nested,"ids":[4]}))?;
    rpc(&app, json!({"op":"arrange","scope":root,"ids":[4,3,1,2]}))?;
    let board_live = board(&app, "Sketch", root)?;
    let hidden = board(&app, "Hidden", root)?;
    board(&app, "Sketch", other)?;
    rpc(
        &app,
        json!({"op":"trashBoard","id":hidden["id"],"version":hidden["version"]}),
    )?;
    rpc(&app, json!({"op":"trash","ids":[2],"trashed":true}))?;
    let mut remove = target(&app, "folder", root)?;
    remove["dry_run"] = json!(true);
    let snapshot = app.archive_snapshot()?;
    let preview = call(&app, "delete_folder", remove.clone())?;
    assert_eq!(preview["contents"]["material"]["ids"], json!([1, 3]));
    assert_eq!(preview["contents"]["material"]["total"], 3);
    assert_eq!(preview["contents"]["folder"]["ids"], json!([child]));
    assert_eq!(preview["contents"]["folder"]["total"], 2);
    assert_eq!(
        preview["contents"]["board"]["ids"],
        json!([board_live["id"]])
    );
    assert_eq!(preview["parent"], other);
    assert_eq!(preview["warnings"], json!(["board_name_conflict"]));
    assert_eq!(preview["renamed_boards"].as_array().unwrap().len(), 1);
    assert_eq!(app.archive_snapshot()?, snapshot);
    remove["dry_run"] = json!(false);
    let removed = call(&app, "delete_folder", remove)?;
    assert_eq!(removed["version"], version(&app, "folder", root)?);
    let after = app.archive_snapshot()?;
    assert_eq!(after["boards"][0]["scope"], other);
    assert_ne!(after["boards"][0]["name"], "Sketch");
    assert_eq!(after["trashedBoards"][0]["scope"], other);
    assert_eq!(after["orders"], json!([]));
    assert_eq!(item(&app, 1)?["folder"], other);
    // A user moved one card away, then deliberately returned it to Other.
    rpc(&app, json!({"op":"move","folder":0,"ids":[3]}))?;
    rpc(&app, json!({"op":"move","folder":other,"ids":[3]}))?;
    folder(&app, "Main", other)?;
    let result = restore(&app, "folder", root)?;
    assert_eq!(result["items"][0]["name"], "Main (2)");
    assert_eq!(result["items"][0]["parent"], other);
    assert_eq!(result["warnings"], json!(["name_conflict"]));
    let after = app.archive_snapshot()?;
    assert_eq!(after["boards"][0]["scope"], root);
    assert_eq!(after["boards"][0]["name"], "Sketch");
    assert_eq!(after["boards"][0]["done"], json!([1]));
    assert_eq!(after["trashedBoards"][0]["scope"], root);
    assert_eq!(after["orders"][0]["ids"], json!([4, 3, 1, 2]));
    assert_eq!(item(&app, 1)?["folder"], root);
    assert_eq!(item(&app, 2)?["folder"], root);
    assert_eq!(item(&app, 3)?["folder"], other);
    assert_eq!(item(&app, 4)?["folder"], nested);
    assert!(after.get("entityTrash").is_none());
    Ok(())
}

#[test]
fn nested_removed_folders_recover_in_either_order_and_parent_purge_is_safe() -> Result<()> {
    for order in ["parent_first", "child_first", "separate", "purge"] {
        let (_dir, app) = sample()?;
        let root = folder(&app, "Root", 0)?;
        let child = folder(&app, "Child", root)?;
        let nested = folder(&app, "Nested", child)?;
        rpc(&app, json!({"op":"move","folder":child,"ids":[1]}))?;
        let child_deleted = rpc(&app, json!({"op":"deleteFolder","id":child}))?;
        let parent_deleted = rpc(&app, json!({"op":"deleteFolder","id":root}))?;
        assert_eq!(item(&app, 1)?["folder"], 0);
        let library = generation(&*app.conn()?)?;
        if order == "purge" {
            rpc(
                &app,
                json!({"op":"purgeGroup","mode":"folder","id":root,
                "generation":library,"version":parent_deleted["version"]}),
            )?;
            let result = rpc(
                &app,
                json!({"op":"restoreGroup","mode":"folder","id":child,
                "generation":library,"version":child_deleted["version"]}),
            )?;
            assert_eq!(result["parent"], 0);
            assert_eq!(result["warnings"], json!(["parent_unavailable"]));
        } else if order == "separate" {
            let interim = restore(&app, "folder", child)?;
            assert_eq!(interim["items"][0]["parent"], 0);
            assert_eq!(interim["warnings"], json!(["parent_unavailable"]));
            restore(&app, "folder", root)?;
            assert_eq!(folders::live(&*app.conn()?, child)?.0, root);
        } else {
            // A root-level decoy would cause a spurious rename if Child were restored first.
            folder(&app, "Child", 0)?;
            let mut ids = [root, child];
            if order == "child_first" {
                ids.reverse();
            }
            let items = ids
                .iter()
                .map(|id| target(&app, "folder", *id))
                .collect::<Result<Vec<_>>>()?;
            let result = call(
                &app,
                "restore_items",
                json!({"kind":"folder","items":items}),
            )?;
            for (index, id) in ids.iter().enumerate() {
                assert_eq!(
                    result["items"][index]["version"],
                    version(&app, "folder", *id)?
                );
            }
            assert_eq!(folders::live(&*app.conn()?, child)?, (root, "Child".into()));
            assert_eq!(result["warnings"], json!([]));
        }
        assert_eq!(folders::live(&*app.conn()?, nested)?.0, child);
        assert_eq!(item(&app, 1)?["folder"], child);
    }
    Ok(())
}

fn archive(state: &Value) -> Result<Cursor<Vec<u8>>> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    zip.start_file("library.json", SimpleFileOptions::default())?;
    zip.write_all(&serde_json::to_vec(state)?)?;
    Ok(zip.finish()?)
}

fn removed_groups(app: &Shared) -> Result<(i64, i64)> {
    let parent = folder(app, "Folder", 0)?;
    let _child = folder(app, "Subfolder", parent)?;
    let list = plan(app)?;
    rpc(app, json!({"op":"move","folder":parent,"ids":[1,2,3]}))?;
    rpc(app, json!({"op":"arrange","scope":parent,"ids":[3,2,1]}))?;
    board(app, "Graph", parent)?;
    rpc(app, json!({"op":"deleteFolder","id":parent}))?;
    rpc(app, json!({"op":"deletePlan","id":list}))?;
    Ok((parent, list))
}

#[test]
fn zip_and_folder_sync_keep_recovery_references_but_forget_purged_cards() -> Result<()> {
    use crate::folder_sync::{run, Action as Sync};
    let (dir, app) = sample()?;
    let (folder_id, list_id) = removed_groups(&app)?;
    rpc(&app, json!({"op":"trash","ids":[2],"trashed":true}))?;
    rpc(&app, json!({"op":"purge","ids":[2]}))?;
    let state = app.archive_snapshot()?;
    assert_eq!(state["format"], 4);
    let groups = &state["entityTrash"];
    assert_eq!(groups["folders"][0]["items"], json!([1, 3]));
    assert_eq!(groups["folders"][0]["order"]["ids"], json!([3, 1]));
    assert_eq!(
        groups["studyLists"][0]["steps"],
        json!([
            {"item":1,"position":1,"done":false},{"item":3,"position":3,"done":false}
        ])
    );
    assert!(!state.to_string().contains("Hidden text"));
    assert!(groups["folders"][0].get("version").is_none());
    let zip = backup::backup(app.clone())?;
    let copy = Library::open(dir.path().join("zip"))?;
    assert_eq!(backup::restore(copy.clone(), zip.reopen()?)?, 3);
    assert_eq!(copy.archive_snapshot()?["entityTrash"], *groups);
    let cloud = tempdir()?;
    let peer = Library::open(dir.path().join("peer"))?;
    let connect = |app: &Shared| run(app, Sync::Connect(cloud.path().into()), true);
    assert_eq!(connect(&copy)?["state"], "ready");
    assert_eq!(connect(&peer)?["state"], "changed");
    assert_eq!(peer.archive_snapshot()?["entityTrash"], *groups);
    rpc(&peer, json!({"op":"agentAccess","id":4}))?;
    restore(&peer, "folder", folder_id)?;
    restore(&peer, "study_list", list_id)?;
    assert_eq!(steps(&peer, list_id)?, json!([[1, 1, 0], [3, 3, 0]]));
    assert_eq!(item(&peer, 1)?["folder"], folder_id);
    let active = peer.archive_snapshot()?;
    assert!(active.get("entityTrash").is_none());
    assert_eq!(active["orders"][0]["ids"], json!([3, 1]));
    assert_eq!(active["boards"][0]["scope"], folder_id);
    assert_eq!(active["boards"][0]["done"], json!([1]));
    assert_eq!(run(&peer, Sync::Tick, true)?["state"], "ready");
    assert_eq!(run(&copy, Sync::Tick, true)?["state"], "changed");
    assert_eq!(steps(&copy, list_id)?, steps(&peer, list_id)?);
    Ok(())
}

#[test]
fn trash_only_transfer_reserves_ids_and_empty_recovery_advances_versions() -> Result<()> {
    let dir = tempdir()?;
    let app = Library::open(dir.path().join("source"))?;
    let id = folder(&app, "Original", 0)?;
    let list = rpc(&app, json!({"op":"plan","name":"Reading"}))?["id"]
        .as_i64()
        .unwrap();
    rpc(&app, json!({"op":"deleteFolder","id":id}))?;
    rpc(&app, json!({"op":"deletePlan","id":list}))?;
    let copy = Library::open(dir.path().join("target"))?;
    let zip = backup::backup(app.clone())?;
    assert_eq!(backup::restore(copy.clone(), zip.reopen()?)?, 0);
    assert!(backup::restore(copy.clone(), zip.reopen()?).is_err());
    rpc(&copy, json!({"op":"agentAccess","id":4}))?;
    assert!(folder(&copy, "New", 0)? > id);
    assert!(
        rpc(&copy, json!({"op":"plan","name":"New"}))?["id"]
            .as_i64()
            .unwrap()
            > list
    );
    for (kind, key) in [("folder", id), ("study_list", list)] {
        let version = version(&copy, kind, key)?;
        let result = restore(&copy, kind, key)?;
        assert!(result["items"][0]["version"].as_i64().unwrap() > version);
    }
    assert!(copy.archive_snapshot()?.get("entityTrash").is_none());
    Ok(())
}

#[test]
fn malformed_trash_archive_is_rejected_atomically() -> Result<()> {
    let (dir, app) = sample()?;
    removed_groups(&app)?;
    let state = app.archive_snapshot()?;
    let target = Library::open(dir.path().join("copy"))?;
    let before = target.archive_snapshot()?;
    let wrong = [
        ("/format", json!(3)),
        ("/entityTrash/folders/0/parent", json!(1)),
        ("/entityTrash/folders/0/parent", json!(999)),
        ("/entityTrash/folders/0/id", json!(2)),
        (
            "/entityTrash/folders/0/id",
            json!(9_007_199_254_740_000_i64),
        ),
        ("/entityTrash/folders/0/name", json!(" ")),
        ("/entityTrash/folders/0/items", json!([1, 1])),
        ("/entityTrash/folders/0/items", json!([1, 999])),
        ("/entityTrash/folders/0/children", json!([999])),
        ("/entityTrash/folders/0/boards/0/id", json!(999)),
        ("/entityTrash/folders/0/order/ids", json!([1, 2, 2])),
        ("/entityTrash/folders/0/order/ids", json!([999])),
        ("/entityTrash/folders/0/order/version", json!(0)),
        ("/entityTrash/studyLists/0/id", json!(1)),
        ("/entityTrash/studyLists/0/steps/0/item", json!(999)),
        ("/entityTrash/studyLists/0/steps/0/item", json!(2)),
        ("/entityTrash/studyLists/0/steps/0/position", json!(2)),
        ("/entityTrash/studyLists/0/steps/0/done", json!(1)),
    ];
    for (path, value) in wrong {
        let mut damaged = state.clone();
        *damaged.pointer_mut(path).unwrap() = value;
        assert!(
            backup::restore(target.clone(), archive(&damaged)?).is_err(),
            "{path}"
        );
        assert_eq!(target.archive_snapshot()?, before, "{path}");
    }
    let mut damaged = state.clone();
    damaged["entityTrash"]["folders"][0]["unexpected"] = json!(true);
    assert!(backup::restore(target.clone(), archive(&damaged)?).is_err());
    assert_eq!(backup::restore(target.clone(), archive(&state)?)?, 4);
    Ok(())
}

#[test]
fn migrate_a_copy_of_v3_with_folders_and_hidden_steps() -> Result<()> {
    let dir = tempdir()?;
    let old = dir.path().join("old.sqlite");
    let copy = dir.path().join("copy");
    std::fs::create_dir(&copy)?;
    Connection::open(&old)?.execute_batch(
        "PRAGMA user_version=3;
         CREATE TABLE folders(id INTEGER PRIMARY KEY AUTOINCREMENT,parent INTEGER REFERENCES folders(id) ON DELETE SET NULL,name TEXT NOT NULL);
         CREATE TABLE items(
            id INTEGER PRIMARY KEY AUTOINCREMENT,folder INTEGER REFERENCES folders(id) ON DELETE SET NULL,
            kind TEXT NOT NULL,title TEXT NOT NULL,url TEXT NOT NULL DEFAULT '',canonical TEXT NOT NULL DEFAULT '',
            body TEXT NOT NULL DEFAULT '',description TEXT NOT NULL DEFAULT '',filename TEXT NOT NULL DEFAULT '',
            attachment TEXT NOT NULL DEFAULT '',cover TEXT NOT NULL DEFAULT '',size INTEGER NOT NULL DEFAULT 0,
            state TEXT NOT NULL DEFAULT 'ready',created INTEGER NOT NULL,updated INTEGER NOT NULL,
            trashed INTEGER NOT NULL DEFAULT 0,manual INTEGER NOT NULL DEFAULT 0,original_cover TEXT NOT NULL DEFAULT '');
         CREATE TABLE plans(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE);
         CREATE TABLE steps(plan INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
            item INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,position INTEGER NOT NULL,
            done INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(plan,item));
         INSERT INTO folders VALUES(7,NULL,'Project');
         INSERT INTO items(id,folder,kind,title,created,updated,trashed) VALUES(3,7,'note','Private',1,1,123);
         INSERT INTO plans VALUES(5,'Old');
         INSERT INTO steps VALUES(5,3,7,1);",
    )?;
    std::fs::copy(old, copy.join("polka.sqlite"))?;
    let app = Library::open(copy.clone())?;
    assert_eq!(app.archive_snapshot()?["format"], 3);
    assert_eq!(
        app.conn()?
            .pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))?,
        4
    );
    rpc(&app, json!({"op":"deleteFolder","id":7}))?;
    rpc(&app, json!({"op":"deletePlan","id":5}))?;
    assert_eq!(app.archive_snapshot()?["format"], 4);
    drop(app);
    let app = Library::open(copy)?;
    rpc(&app, json!({"op":"agentAccess","id":4}))?;
    restore(&app, "folder", 7)?;
    restore(&app, "study_list", 5)?;
    assert_eq!(item(&app, 3)?["folder"], 7);
    assert_eq!(item(&app, 3)?["trashed"], 123);
    assert_eq!(steps(&app, 5)?, json!([[3, 7, 1]]));
    Ok(())
}

#[test]
fn folder_conflicts_roll_back_snapshots_and_subsequent_renames_win() -> Result<()> {
    let (_dir, app) = sample()?;
    let project = folder(&app, "Project", 0)?;
    let inside = folder(&app, "Same", project)?;
    folder(&app, "Same", 0)?;
    rpc(&app, json!({"op":"move","folder":project,"ids":[1]}))?;
    let before = app.archive_snapshot()?;
    let remove = target(&app, "folder", project)?;
    assert!(call(&app, "delete_folder", remove.clone()).is_err());
    assert_eq!(app.archive_snapshot()?, before);
    let mut rename = target(&app, "folder", inside)?;
    rename["name"] = json!("Unique");
    call(&app, "update_folder", rename)?;
    board(&app, "Kept", project)?;
    let removed = board(&app, "Purged", project)?;
    // The newly added boards changed the deletion preview.
    assert!(call(&app, "delete_folder", remove).is_err());
    call(&app, "delete_folder", target(&app, "folder", project)?)?;
    let after = app.archive_snapshot()?;
    rpc(
        &app,
        json!({"op":"renameBoard","id":1,"version":after["boards"][0]["version"],"name":"Later"}),
    )?;
    let trash = rpc(
        &app,
        json!({"op":"trashBoard","id":removed["id"],"version":after["boards"][1]["version"]}),
    )?;
    rpc(
        &app,
        json!({"op":"purgeBoard","id":removed["id"],"version":trash["version"]}),
    )?;
    let after = app.archive_snapshot()?;
    assert_eq!(
        after["entityTrash"]["folders"][0]["boards"],
        json!([{"id":1,"name":"Later"}])
    );
    restore(&app, "folder", project)?;
    assert_eq!(app.archive_snapshot()?["boards"][0]["name"], "Later");
    Ok(())
}

#[test]
fn a_mid_batch_failure_never_commits_a_partial_recovery() -> Result<()> {
    let (_dir, app) = sample()?;
    let first = folder(&app, "One", 0)?;
    let second = folder(&app, "Two", 0)?;
    rpc(&app, json!({"op":"move","folder":first,"ids":[1]}))?;
    rpc(&app, json!({"op":"move","folder":second,"ids":[2]}))?;
    for id in [first, second] {
        rpc(&app, json!({"op":"deleteFolder","id":id}))?;
    }
    let args = json!({"kind":"folder","items":[target(&app,"folder",first)?,target(&app,"folder",second)?]});
    let before = app.archive_snapshot()?;
    app.conn()?.execute_batch(
        "CREATE TEMP TRIGGER fail_second BEFORE UPDATE OF folder ON items WHEN OLD.id=2
         BEGIN SELECT RAISE(ABORT,'simulated write failure'); END;",
    )?;
    assert!(call(&app, "restore_items", args.clone()).is_err());
    assert_eq!(app.archive_snapshot()?, before);
    app.conn()?.execute_batch("DROP TRIGGER fail_second")?;
    call(&app, "restore_items", args)?;
    assert_eq!(item(&app, 1)?["folder"], first);
    assert_eq!(item(&app, 2)?["folder"], second);
    Ok(())
}

#[test]
fn replacing_a_link_warns_about_automatic_metadata_without_disclosing_it() -> Result<()> {
    let (_dir, app) = sample()?;
    let hash = app.store(b"automatic")?;
    app.conn()?.execute(
        "UPDATE items SET description='Cached excerpt',cover=? WHERE id=1",
        [&hash],
    )?;
    let mut edit = target(&app, "material", 1)?;
    edit["url"] = json!("https://example.org/new");
    edit["dry_run"] = json!(true);
    let preview = call(&app, "update_material", edit.clone())?;
    assert_eq!(preview["reset_fields"], json!(["description", "cover"]));
    assert_eq!(preview["warnings"], json!(["preview_reset"]));
    assert!(!preview.to_string().contains("Cached excerpt"));
    assert!(!preview.to_string().contains(&hash));
    assert_eq!(item(&app, 1)?["cover"], hash);
    edit["dry_run"] = json!(false);
    call(&app, "update_material", edit)?;
    let result = item(&app, 1)?;
    assert_eq!(result["cover"], "");
    assert_eq!(result["description"], "");
    assert_eq!(result["title"], "First");
    Ok(())
}

#[test]
fn promoting_a_same_name_child_is_safe_and_visibility_changes_expire_previews() -> Result<()> {
    let (_dir, app) = sample()?;
    let project = folder(&app, "Same", 0)?;
    let child = folder(&app, "Same", project)?;
    rpc(&app, json!({"op":"move","folder":project,"ids":[1]}))?;
    let mut args = target(&app, "folder", project)?;
    args["dry_run"] = json!(true);
    let preview = call(&app, "delete_folder", args.clone())?;
    assert_eq!(preview["contents"]["material"]["count"], 1);
    rpc(&app, json!({"op":"trash","ids":[1],"trashed":true}))?;
    args["dry_run"] = json!(false);
    let error = call(&app, "delete_folder", args).unwrap_err();
    assert!(error.is::<crate::store::Conflict>());
    let deleted = call(&app, "delete_folder", target(&app, "folder", project)?)?;
    assert_eq!(deleted["contents"]["material"]["count"], 0);
    assert_eq!(folders::live(&*app.conn()?, child)?, (0, "Same".into()));
    let result = restore(&app, "folder", project)?;
    assert_eq!(result["items"][0]["name"], "Same");
    assert_eq!(result["warnings"], json!([]));
    assert_eq!(
        folders::live(&*app.conn()?, child)?,
        (project, "Same".into())
    );
    Ok(())
}

#[tokio::test]
async fn ui_resaves_do_not_touch_timestamps_or_wake_subscribers() -> Result<()> {
    let (_dir, app) = sample()?;
    let project = folder(&app, "Project", 0)?;
    let list = plan(&app)?;
    rpc(&app, json!({"op":"move","folder":project,"ids":[1]}))?;
    let row = item(&app, 1)?;
    let edit = json!({"op":"edit","id":1,"title":row["title"],"body":row["body"],
        "url":row["url"],"version":row["updated"]});
    let snapshot = app.archive_snapshot()?;
    let (instance, revision) = app.sync_token();
    let wait = app.watch(revision, &instance);
    tokio::pin!(wait);
    assert!(futures_util::poll!(wait.as_mut()).is_pending());
    let initial = app.conn()?.total_changes();
    for request in [
        edit.clone(),
        json!({"op":"folder","id":project,"name":"Project","folder":0}),
        json!({"op":"plan","id":list,"name":"Reading"}),
        json!({"op":"move","ids":[1],"folder":project}),
        json!({"op":"moveBack","origins":[[1,project]],"folder":project}),
        json!({"op":"trash","ids":[1],"trashed":false}),
        json!({"op":"previews","done":false}),
        json!({"op":"order","plan":list,"ids":[1,2,3]}),
        json!({"op":"done","plan":list,"id":2,"done":true}),
    ] {
        rpc(&app, request.clone())?;
        assert_eq!(app.conn()?.total_changes(), initial, "{request}");
        assert_eq!(app.sync_token().1, revision, "{request}");
    }
    let mut stale = edit.clone();
    stale["version"] = json!(row["updated"].as_i64().unwrap() - 1);
    assert!(rpc(&app, stale).is_err());
    assert!(rpc(&app, json!({"op":"folder","id":99,"name":"Missing"})).is_err());
    assert!(rpc(&app, json!({"op":"order","plan":list,"ids":[3,2,3]})).is_err());
    assert_eq!(app.archive_snapshot()?, snapshot);
    assert!(futures_util::poll!(wait.as_mut()).is_pending());
    let mut revised = edit;
    revised["url"] = json!("https://example.org/new");
    rpc(&app, revised.clone())?;
    let notified = tokio::time::timeout(std::time::Duration::from_secs(2), wait).await?;
    assert_eq!(notified["rev"], revision + 1);
    let after = item(&app, 1)?;
    assert!(after["updated"].as_i64().unwrap() > row["updated"].as_i64().unwrap());
    assert!(rpc(&app, revised).is_err());
    assert_eq!(app.sync_token().1, revision + 1);
    rpc(&app, json!({"op":"trash","ids":[1],"trashed":true}))?;
    let hidden = item(&app, 1)?;
    let (_, revision) = app.sync_token();
    rpc(&app, json!({"op":"trash","ids":[1],"trashed":true}))?;
    assert_eq!(item(&app, 1)?, hidden);
    assert_eq!(app.sync_token().1, revision);
    Ok(())
}

#[test]
fn repeated_uploads_keep_cover_and_membership_notifications_precise() -> Result<()> {
    use base64::Engine;
    let (_dir, app) = sample()?;
    let image = include_bytes!("../../../icons/128x128.png");
    let screenshot = base64::engine::general_purpose::STANDARD.encode(image);
    let initial = app.sync_token().1;
    app.upload(0, "image.png", 1, image, 0)?;
    assert_eq!(app.sync_token().1, initial + 1);
    let card = item(&app, 1)?;
    app.upload(0, "same.png", 1, image, 0)?;
    rpc(
        &app,
        json!({"op":"add","items":[{"url":card["url"],"screenshot":screenshot}]}),
    )?;
    assert_eq!(app.sync_token().1, initial + 1);
    assert_eq!(item(&app, 1)?, card);
    assert!(app.upload(0, "same.png", 999, image, 0).is_err());
    let file = app.upload(0, "file.png", 0, image, 0)?;
    assert_eq!(file["count"], 1);
    assert_eq!(app.sync_token().1, initial + 2);
    assert_eq!(app.upload(0, "dupe.png", 0, image, 0)?["count"], 0);
    assert_eq!(app.sync_token().1, initial + 2);
    assert_eq!(app.upload(0, "dupe.png", 0, image, 1)?["count"], 0);
    assert_eq!(app.sync_token().1, initial + 3);
    assert_eq!(steps(&app, 1)?, json!([[file["ids"][0], 1, 0]]));
    assert_eq!(app.upload(0, "dupe.png", 0, image, 1)?["count"], 0);
    assert_eq!(app.sync_token().1, initial + 3);
    Ok(())
}
