use super::*;
use crate::{
    board,
    store::{generation, Library},
};
use tempfile::tempdir;

fn rpc(lib: &Library, args: Value) -> Result<Value> {
    let mut request: Request = serde_json::from_value(args)?;
    request.board_format = 4;
    if request.generation.is_empty() {
        let db = lib.conn()?;
        request.generation = generation(&db)?;
    }
    lib.execute(request)
}

fn version(lib: &Library, id: i64) -> Result<i64> {
    let db = lib.conn()?;
    entity_version(&db, "tag", id)
}

fn state(lib: &Library) -> Result<Value> {
    rpc(lib, json!({"op":"state","incremental":true}))
}

#[test]
fn upgrade_v3_copy_preserves_untagged_cards_and_board() -> Result<()> {
    // A real pre-tag schema, copied only after closing the fixture connection.
    let root = tempdir()?;
    let old = root.path().join("v3.sqlite");
    let copy = root.path().join("copy");
    std::fs::create_dir(&copy)?;
    Connection::open(&old)?.execute_batch(
        "PRAGMA user_version=3;
         CREATE TABLE folders(id INTEGER PRIMARY KEY AUTOINCREMENT,
            parent INTEGER REFERENCES folders(id) ON DELETE SET NULL, name TEXT NOT NULL);
         CREATE TABLE items(
            id INTEGER PRIMARY KEY AUTOINCREMENT,folder INTEGER REFERENCES folders(id) ON DELETE SET NULL,
            kind TEXT NOT NULL,title TEXT NOT NULL,url TEXT NOT NULL DEFAULT '',canonical TEXT NOT NULL DEFAULT '',
            body TEXT NOT NULL DEFAULT '',description TEXT NOT NULL DEFAULT '',filename TEXT NOT NULL DEFAULT '',
            attachment TEXT NOT NULL DEFAULT '',cover TEXT NOT NULL DEFAULT '',size INTEGER NOT NULL DEFAULT 0,
            state TEXT NOT NULL DEFAULT 'ready',created INTEGER NOT NULL,updated INTEGER NOT NULL,
            trashed INTEGER NOT NULL DEFAULT 0,manual INTEGER NOT NULL DEFAULT 0,original_cover TEXT NOT NULL DEFAULT '');
         CREATE TABLE boards(id INTEGER PRIMARY KEY AUTOINCREMENT,scope INTEGER NOT NULL,name TEXT NOT NULL,
            version INTEGER NOT NULL,scene TEXT NOT NULL,UNIQUE(scope,name));
         CREATE TABLE board_done(board INTEGER NOT NULL,item INTEGER NOT NULL,PRIMARY KEY(board,item)) WITHOUT ROWID;
         INSERT INTO items(id,kind,title,body,created,updated) VALUES(9,'note','v3','#literal',1,1);
         INSERT INTO boards VALUES(7,0,'Old',42,'{\"nodes\":[{\"id\":\"a\",\"kind\":\"card\",\"item\":9,\"w\":120,\"h\":80}],\"edges\":[]}');
         INSERT INTO board_done VALUES(7,9);",
    )?;
    std::fs::copy(&old, copy.join("polka.sqlite"))?;
    let lib = Library::open(copy.clone())?;
    let view = state(&lib)?;
    assert_eq!(view["items"][0]["body"], "#literal");
    assert_eq!(view["tags"], json!([]));
    assert_eq!(view["itemTags"], json!([]));
    let before = lib.archive_snapshot()?;
    assert_eq!(before["format"], 3);
    assert!(before.get("tags").is_none() && before.get("itemTags").is_none());
    assert_eq!(before["boards"][0]["done"], json!([9]));
    rpc(
        &lib,
        json!({"op":"setMaterialTags","ids":[9],"tag_names":["New"],"mode":"add"}),
    )?;
    drop(lib);
    let lib = Library::open(copy)?;
    let after = lib.archive_snapshot()?;
    assert_eq!(after["format"], 4);
    assert_eq!(after["itemTags"], json!([[9, 1]]));
    assert_eq!(after["boards"], before["boards"]);
    assert_eq!(after["items"], before["items"]);
    assert_eq!(
        lib.conn()?
            .pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))?,
        4
    );
    assert_eq!(
        Connection::open(old)?.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))?,
        3
    );
    Ok(())
}

#[test]
fn unicode_capture_preserves_display_and_skips_duplicate_urls() -> Result<()> {
    let root = tempdir()?;
    let lib = Library::open(root.path().to_owned())?;
    let create = json!({"op":"createTag","name":" #École ＸＲ  ","color":"#fFaA01"});
    assert!(lib
        .execute(serde_json::from_value(create.clone())?)
        .is_err());
    let saved = rpc(&lib, create)?;
    let before = state(&lib)?;
    let same = rpc(
        &lib,
        json!({"op":"createTag","name":"e\u{301}COLE xr","color":"#456789"}),
    )?;
    assert_eq!(same["id"], saved["id"]);
    assert_eq!(same["changed"], false);
    assert_eq!(state(&lib)?, before);
    assert_eq!(before["tags"][0]["name"], "École ＸＲ");
    assert_eq!(before["tags"][0]["color"], "#ffaa01");
    for invalid in [
        json!({"op":"createTag","name":" # "}),
        json!({"op":"createTag","name":"two\nlines"}),
        json!({"op":"createTag","name":"A".repeat(101)}),
        json!({"op":"createTag","name":"A","color":"#12gggg"}),
        json!({"op":"createTag","name":"A","generation":"replaced"}),
    ] {
        assert!(rpc(&lib, invalid).is_err());
    }
    let url = "https://example.org/lesson";
    rpc(
        &lib,
        json!({"op":"add","items":[{"url":url,"tag_ids":[1],"tag_names":["#école xr"]}]}),
    )?;
    let duplicate = rpc(
        &lib,
        json!({"op":"add","tag_names":["Global"],"items":[{"url":url,"tag_names":["Other"]}]}),
    )?;
    assert_eq!(duplicate["duplicates"], json!([1]));
    let view = state(&lib)?;
    assert_eq!(view["tags"].as_array().unwrap().len(), 1);
    assert_eq!(view["itemTags"], json!([[1, 1]]));
    assert!(rpc(
        &lib,
        json!({"op":"setMaterialTags","ids":[1,999],"tag_names":["Rollback"],"mode":"add"})
    )
    .is_err());
    assert!(rpc(
        &lib,
        json!({"op":"setMaterialTags","ids":[1],"tag_ids":[999],"mode":"replace"})
    )
    .is_err());
    assert_eq!(state(&lib)?, view);
    Ok(())
}

#[test]
fn deltas_and_reversible_visibility_reject_stale_edits() -> Result<()> {
    let root = tempdir()?;
    let lib = Library::open(root.path().to_owned())?;
    rpc(
        &lib,
        json!({"op":"add","items":[{"body":"First"},{"body":"Second"}],"tag_names":["Art"]}),
    )?;
    let before = state(&lib)?;
    let remove = json!({"op":"setMaterialTags","mode":"remove","ids":[2],"tag_ids":[1]});
    assert_eq!(rpc(&lib, remove.clone())?["count"], 1);
    let delta = rpc(
        &lib,
        json!({"op":"state","incremental":true,"since":before["rev"],"instance":before["instance"]}),
    )?;
    assert_eq!(delta["delta"], true);
    assert_eq!(delta["items"].as_array().unwrap().len(), 1);
    assert_eq!(delta["items"][0]["id"], 2);
    assert_eq!(delta["itemTags"], json!([]));
    assert_eq!(delta["tags"][0]["count"], 1);
    assert_eq!(rpc(&lib, remove)?["count"], 0);
    assert_eq!(state(&lib)?["rev"], delta["rev"]);
    let nav = rpc(&lib, json!({"op":"navigation","incremental":true}))?;
    assert_eq!(nav["tags"], delta["tags"]);
    assert!(nav.get("itemTags").is_none());
    assert!(rpc(&lib,json!({"op":"setMaterialTags","mode":"replace","ids":[1],"tag_ids":[],"previous_tag_ids":[]})).is_err());
    assert!(rpc(
        &lib,
        json!({"op":"updateTag","name":"Race","id":1,"version":before["tags"][0]["version"]})
    )
    .is_err());
    let deleted = rpc(
        &lib,
        json!({"op":"deleteTag","id":1,"version":version(&lib,1)?}),
    )?;
    assert!(rpc(
        &lib,
        json!({"op":"setMaterialTags","mode":"add","ids":[2],"tag_ids":[1]})
    )
    .is_err());
    rpc(
        &lib,
        json!({"op":"setMaterialTags","mode":"replace","ids":[1],"tag_names":["art"],"previous_tag_ids":[]}),
    )?;
    let live = state(&lib)?;
    assert_eq!(live["itemTags"], json!([[1, 1], [1, 2]]));
    let restored = rpc(
        &lib,
        json!({"op":"restoreTag","id":1,"version":deleted["version"]}),
    )?;
    assert_eq!(restored["name"], "Art (2)");
    assert_eq!(restored["id"], 1);
    rpc(&lib, json!({"op":"trash","ids":[1],"trashed":true}))?;
    assert!(state(&lib)?["tags"]
        .as_array()
        .unwrap()
        .iter()
        .all(|t| t["count"] == 0));
    rpc(&lib, json!({"op":"trash","ids":[1],"trashed":false}))?;
    assert_eq!(state(&lib)?["itemTags"], live["itemTags"]);
    rpc(&lib, json!({"op":"trash","ids":[1],"trashed":true}))?;
    rpc(&lib, json!({"op":"purge","ids":[1]}))?;
    assert_eq!(state(&lib)?["itemTags"], json!([]));
    Ok(())
}

#[test]
fn merge_repairs_hidden_and_live_graphs_and_rolls_back_a_failed_write() -> Result<()> {
    let root = tempdir()?;
    let lib = Library::open(root.path().to_owned())?;
    for (name, tint) in [("A", "#ff0000"), ("B", "#0000ff"), ("C", "")] {
        rpc(&lib, json!({"op":"createTag","name":name,"color":tint}))?;
    }
    rpc(
        &lib,
        json!({"op":"add","items":[{"body":"Live","tag_ids":[1,2]},{"body":"Hidden","tag_ids":[1]}]}),
    )?;
    let scene = json!({
        "pins":[{"tag":1,"color":"#ee0000"},{"tag":3},{"tag":2,"color":"#0000ee"}],
        "nodes":[{"id":"a","kind":"card","item":1,"w":120,"h":60,"done":true},
                 {"id":"b","kind":"note","text":"Local","w":80,"h":30,"tagIds":[1,3,2]}],
        "edges":[{"id":"wire","from":"a","to":"b","tagIds":[1]}]
    });
    let head = rpc(
        &lib,
        json!({"op":"saveBoard","name":"Active","scene":scene}),
    )?;
    let removed = rpc(
        &lib,
        json!({"op":"saveBoard","name":"Removed","scene":scene}),
    )?;
    rpc(
        &lib,
        json!({"op":"deleteBoard","id":2,"version":removed["version"]}),
    )?;
    rpc(&lib, json!({"op":"trash","ids":[2],"trashed":true}))?;
    let old = lib.archive_snapshot()?;
    let preview = json!({"op":"mergeTags","id":1,"to":2,"version":version(&lib,1)?,
        "to_version":version(&lib,2)?,"dry_run":true});
    let impact = rpc(&lib, preview.clone())?;
    assert_eq!(impact["count"], 2);
    assert_eq!(impact["duplicates"], 1);
    assert_eq!(impact["boards"], 1);
    assert_eq!(impact["pins"], 1);
    assert_eq!(impact["colorConflict"], true);
    assert_eq!(impact["pinConflicts"], 1);
    assert_eq!(lib.archive_snapshot()?, old);
    let mut commit = preview;
    commit["dry_run"] = json!(false);
    let mut stale = commit.clone();
    stale["to_version"] = json!(0);
    assert!(rpc(&lib, stale).is_err());
    lib.conn()?.execute_batch(
        "CREATE TEMP TRIGGER fail_merge BEFORE DELETE ON tags BEGIN SELECT RAISE(ABORT,'simulated failure'); END;"
    )?;
    assert!(rpc(&lib, commit.clone()).is_err());
    assert_eq!(lib.archive_snapshot()?, old);
    lib.conn()?.execute_batch("DROP TRIGGER fail_merge;")?;
    rpc(&lib, commit.clone())?;
    assert!(rpc(&lib, commit).is_err());
    let after = lib.archive_snapshot()?;
    assert_eq!(after["tags"].as_array().unwrap().len(), 2);
    assert_eq!(after["itemTags"], json!([[1, 2], [2, 2]]));
    let history = {
        let db = lib.conn()?;
        board::historical_scene(&db, 1, head["version"].as_i64().unwrap())?
    };
    for updated in [
        &after["boards"][0]["scene"],
        &after["trashedBoards"][0]["scene"],
        &history,
    ] {
        assert_eq!(
            updated["pins"],
            json!([{"tag":2,"color":"#0000ee"},{"tag":3}])
        );
        assert_eq!(updated["nodes"][1]["tagIds"], json!([2, 3]));
        assert_eq!(updated["edges"][0]["tagIds"], json!([2]));
        assert!(updated["nodes"][0].get("tagIds").is_none());
    }
    for field in ["boards", "trashedBoards"] {
        assert_eq!(after[field][0]["done"], json!([1]));
        assert!(after[field][0]["version"].as_i64() > old[field][0]["version"].as_i64());
    }
    assert_eq!(history["nodes"][0]["done"], true);
    let dictionary = state(&lib)?;
    assert_eq!(dictionary["tags"][0]["boards"], 1);
    assert_eq!(dictionary["tags"][0]["count"], 1);
    assert_eq!(dictionary["tags"][0]["pins"], 1);
    Ok(())
}

#[test]
fn archive_rejects_bad_edges_and_respects_hidden_memberships() -> Result<()> {
    let root = tempdir()?;
    let lib = Library::open(root.path().to_owned())?;
    rpc(&lib, json!({"op":"add","items":[{"body":"Archived"}]}))?;
    let initial = lib.archive_snapshot()?;
    let live = json!({"id":8,"name":"École","color":"#0102ab","trashed":0});
    let hidden = json!({"id":11,"name":"école","color":"","trashed":1});
    let valid = json!({"tags":[live,hidden],"itemTags":[[1,8],[1,11]]});
    for invalid in [
        json!({"tags":[live]}),
        json!({"itemTags":[[1,8]]}),
        json!({"tags":[live,live],"itemTags":[]}),
        json!({"tags":[live,{"id":10,"name":"e\u{301}cole","color":"","trashed":0}],"itemTags":[]}),
        json!({"tags":[{"id":-1,"name":"A","color":"","trashed":0}],"itemTags":[]}),
        json!({"tags":[{"id":1,"name":"A","color":"#ff","trashed":0}],"itemTags":[]}),
        json!({"tags":[{"id":1,"name":"A","color":"","trashed":2}],"itemTags":[]}),
        json!({"tags":[{"id":1,"name":"A","color":"","trashed":0,"version":3}],"itemTags":[]}),
        json!({"tags":[live],"itemTags":[[1,8],[1,8]]}),
        json!({"tags":[live],"itemTags":[[2,8]]}),
        json!({"tags":[live],"itemTags":[[1,9]]}),
        json!({"tags":[live],"itemTags":[[1,8,2]]}),
        json!({"tags":[live],"itemTags":[["1",8]]}),
    ] {
        {
            let mut db = lib.conn()?;
            let tx = db.transaction()?;
            assert!(restore(&tx, &invalid).is_err(), "accepted {invalid}");
        }
        assert_eq!(lib.archive_snapshot()?, initial);
    }
    {
        let mut db = lib.conn()?;
        let tx = db.transaction()?;
        restore(&tx, &valid)?;
        assert_eq!(live_ids(&tx, 1)?, vec![8]);
        tx.commit()?;
    }
    let exported = lib.archive_snapshot()?;
    assert_eq!(exported["tags"], valid["tags"]);
    assert_eq!(exported["itemTags"], valid["itemTags"]);
    let created = rpc(&lib, json!({"op":"createTag","name":"Next"}))?;
    assert!(created["id"].as_i64().unwrap() > 11);
    Ok(())
}

#[test]
fn board_index_tracks_pin_changes_but_not_node_moves() -> Result<()> {
    let root = tempdir()?;
    let lib = Library::open(root.path().to_owned())?;
    rpc(&lib, json!({"op":"createTag","name":"A"}))?;
    let scene = json!({"pins":[{"tag":1}],
        "nodes":[{"id":"note","kind":"note","text":"Local","w":80,"h":30,"tagIds":[1]}],
        "edges":[]});
    rpc(
        &lib,
        json!({"op":"saveBoard","name":"Directions","scene":scene}),
    )?;
    let saved = version(&lib, 1)?;
    let reindex = |path: &str, value: &str| -> Result<()> {
        lib.conn()?.execute(
            "UPDATE boards SET scene=json_set(scene,?1,json(?2)),version=version+1 WHERE id=1",
            [path, value],
        )?;
        Ok(())
    };
    reindex("$.nodes[0].x", "123")?;
    assert_eq!(version(&lib, 1)?, saved);
    reindex("$.pins[0].color", "\"#ff0000\"")?;
    assert!(version(&lib, 1)? > saved);
    reindex("$.pins", "[]")?;
    let row = &state(&lib)?["tags"][0];
    assert_eq!(row["pins"], 0);
    assert_eq!(row["boards"], 1);
    // Reopen a copy with the early derived index. The current migration must
    // rebuild the local object uses from the authoritative scene on disk.
    lib.conn()?.execute_batch(
        "DROP TRIGGER index_tags; DROP TRIGGER reindex_tags; DROP TABLE board_tags;
         CREATE TABLE board_tags(board INTEGER,tag INTEGER,position INTEGER,PRIMARY KEY(board,tag));"
    )?;
    drop(lib);
    let lib = Library::open(root.path().to_owned())?;
    assert_eq!(state(&lib)?["tags"][0]["boards"], 1);
    lib.conn()?.execute(
        "UPDATE boards SET scene=json_remove(scene,'$.nodes[0].tagIds') WHERE id=1",
        [],
    )?;
    assert_eq!(state(&lib)?["tags"][0]["boards"], 0);
    Ok(())
}

#[test]
fn mcp_versions_checked_for_every_target_and_page() -> Result<()> {
    let root = tempdir()?;
    let lib = Library::open(root.path().to_owned())?;
    rpc(
        &lib,
        json!({"op":"add","items":[{"body":"One"},{"body":"Two"}],"tag_names":["Old"]}),
    )?;
    let original = lib.archive_snapshot()?;
    {
        let mut db = lib.conn()?;
        let tx = db.transaction()?;
        let library = generation(&tx)?;
        let create = json!({"generation":library,"name":"New","color":"#aa00ff"});
        let second = agent_change(&tx, "create_tag", &create)?;
        assert_eq!(second["changed"], true);
        assert_eq!(agent_change(&tx, "create_tag", &create)?["changed"], false);
        let page = agent_read(&tx, "list_tags", &json!({"limit":1}))?;
        assert_eq!(page["total"], 2);
        assert_eq!(page["next_offset"], 1);
        assert_eq!(page["tags"][0]["name"], "New");
        assert_eq!(
            agent_read(&tx, "list_tags", &json!({"query":" #ＮＥＷ"}))?["total"],
            1
        );
        let one = entity_version(&tx, "material", 1)?;
        let two = entity_version(&tx, "material", 2)?;
        let mut batch = json!({"generation":library,"mode":"replace","tag_ids":[2],"items":[
            {"id":1,"expected_version":one},{"id":2,"expected_version":two+1}]});
        assert!(agent_change(&tx, "set_material_tags", &batch).is_err());
        assert_eq!(live_ids(&tx, 1)?, vec![1]);
        assert_eq!(entity_version(&tx, "material", 1)?, one);
        batch["items"][1]["expected_version"] = json!(two);
        let changed = agent_change(&tx, "set_material_tags", &batch)?;
        assert_eq!(changed["count"], 2);
        assert_eq!(changed["items"][0]["added"], json!([2]));
        assert_eq!(changed["items"][0]["removed"], json!([1]));
        assert!(agent_change(&tx, "set_material_tags", &batch).is_err());
        assert!(agent_read(
            &tx,
            "list_tags",
            &json!({"offset":1,"expected_version":page["version"]})
        )
        .is_err());
        for i in 0..2 {
            batch["items"][i]["expected_version"] = changed["items"][i]["version"].clone();
        }
        assert_eq!(
            agent_change(&tx, "set_material_tags", &batch)?["changed"],
            false
        );
        let mut omitted = batch.clone();
        omitted.as_object_mut().unwrap().remove("mode");
        assert!(agent_change(&tx, "set_material_tags", &omitted).is_err());
        let mut invalid = batch.clone();
        invalid["tag_ids"] = json!([2, 2]);
        assert!(agent_change(&tx, "set_material_tags", &invalid).is_err());
        let mut update = json!({"generation":library,"id":2,"expected_version":entity_version(&tx,"tag",2)?,
            "name":"Newer"});
        update["color"] = Value::Null;
        assert!(agent_change(&tx, "update_tag", &update).is_err());
        update.as_object_mut().unwrap().remove("color");
        let edited = agent_change(&tx, "update_tag", &update)?;
        assert_eq!(edited["color"], "#aa00ff");
        let deleted = agent_change(
            &tx,
            "delete_tag",
            &json!({"generation":library,
            "id":2,"expected_version":edited["version"]}),
        )?;
        assert_eq!(deleted["count"], 2);
        assert_eq!(agent_read(&tx, "list_tags", &json!({}))?["total"], 1);
        assert!(live_ids(&tx, 1)?.is_empty());
        let restored = agent_change(
            &tx,
            "restore_items",
            &json!({"generation":library,"kind":"tag",
            "items":[{"id":2,"expected_version":deleted["version"]}]}),
        )?;
        assert_eq!(restored["items"][0]["id"], 2);
        assert_eq!(live_ids(&tx, 1)?, vec![2]);
        let merged = agent_change(
            &tx,
            "merge_tags",
            &json!({"generation":library,"id":2,
            "expected_version":restored["items"][0]["version"],"to":1,
            "to_version":entity_version(&tx,"tag",1)?}),
        )?;
        assert_eq!(merged["reassigned"], 2);
        assert_eq!(merged["color_conflict"], true);
        assert_eq!(live_ids(&tx, 1)?, vec![1]);
        tx.rollback()?;
    }
    assert_eq!(lib.archive_snapshot()?, original);
    Ok(())
}

#[test]
fn mcp_previews_noop_retries_and_revocation_have_no_side_effects() -> Result<()> {
    use crate::agents::{execute_with_access, Access};
    let root = tempdir()?;
    let lib = Library::open(root.path().to_owned())?;
    rpc(&lib, json!({"op":"add","items":[{"body":"Live"}]}))?;
    let call = |tool: &str, args: Value, access: Access| {
        let action = serde_json::from_value(json!({"tool":tool,"arguments":args}))?;
        execute_with_access(&lib, action, access)
    };
    let library = state(&lib)?["identity"].clone();
    let create = json!({"generation":library,"request_id":"tag-1","name":"First"});
    assert!(call("create_tag", create.clone(), Access::Read).is_err());
    let saved = call("create_tag", create.clone(), Access::Add)?;
    let first = state(&lib)?;
    let replayed = call("create_tag", create, Access::Add)?;
    assert_eq!(replayed["id"], saved["id"]);
    assert_eq!(replayed["replayed"], true);
    assert_eq!(call("list_tags", json!({}), Access::Read)?["total"], 1);
    let mut batch = json!({"generation":library,"mode":"replace","tag_ids":[1],
        "items":[{"id":1,"expected_version":1}],"dry_run":true});
    assert!(call("set_material_tags", batch.clone(), Access::Full).is_err());
    assert_eq!(state(&lib)?, first);
    rpc(&lib, json!({"op":"agentAccess","id":4}))?;
    let before = state(&lib)?;
    let preview = call("set_material_tags", batch.clone(), Access::Write)?;
    assert_eq!(preview["dry_run"], true);
    assert_eq!(preview["items"][0]["added"], json!([1]));
    assert_eq!(state(&lib)?, before);
    batch["dry_run"] = json!(false);
    rpc(&lib, json!({"op":"agentAccess","id":1}))?;
    assert!(call("set_material_tags", batch.clone(), Access::Write).is_err());
    assert!(lib.archive_snapshot()?["itemTags"]
        .as_array()
        .unwrap()
        .is_empty());
    rpc(&lib, json!({"op":"agentAccess","id":3}))?;
    let committed = call("set_material_tags", batch.clone(), Access::Write)?;
    assert_eq!(committed["items"], preview["items"]);
    assert_eq!(state(&lib)?["itemTags"], json!([[1, 1]]));
    let after = state(&lib)?;
    batch["items"][0]["expected_version"] = committed["items"][0]["version"].clone();
    assert_eq!(
        call("set_material_tags", batch.clone(), Access::Write)?["changed"],
        false
    );
    batch["generation"] = json!("replaced");
    assert!(call("set_material_tags", batch, Access::Write).is_err());
    assert_eq!(state(&lib)?, after);
    Ok(())
}

#[test]
fn editor_is_atomic_and_duplicate_upload_keeps_original_tags() -> Result<()> {
    use crate::store::Upload;
    let root = tempdir()?;
    let lib = Library::open(root.path().to_owned())?;
    rpc(
        &lib,
        json!({"op":"add","items":[{"body":"Original","tag_names":["First"]}]}),
    )?;
    let before = state(&lib)?;
    let timestamp = before["items"][0]["updated"].as_i64().unwrap();
    let mut edit = json!({"op":"edit","id":1,"title":"Edited","body":"**Markdown**",
        "mode":"replace","version":timestamp+1,"previous_tag_ids":[1],"tag_names":["Second"]});
    assert!(rpc(&lib, edit.clone()).is_err());
    assert_eq!(state(&lib)?, before);
    edit["version"] = json!(timestamp);
    edit["previous_tag_ids"] = json!([]);
    assert!(rpc(&lib, edit.clone()).is_err());
    assert_eq!(state(&lib)?, before);
    edit["previous_tag_ids"] = json!([1]);
    rpc(&lib, edit)?;
    let after = state(&lib)?;
    assert_eq!(after["items"][0]["body"], "**Markdown**");
    assert_eq!(after["itemTags"], json!([[1, 2]]));
    let mut file = Upload {
        name: "example.txt".into(),
        generation: after["identity"].as_str().unwrap().into(),
        tag_ids: vec![2],
        tag_names: vec!["File".into()],
        ..Default::default()
    };
    assert_eq!(lib.upload_to(&file, b"local text")?["count"], 1);
    file.tag_names = vec!["Unused".into()];
    assert_eq!(
        lib.upload_to(&file, b"local text")?["duplicates"],
        json!([2])
    );
    let archive = lib.archive_snapshot()?;
    assert_eq!(archive["tags"].as_array().unwrap().len(), 3);
    assert_eq!(archive["itemTags"], json!([[1, 2], [2, 2], [2, 3]]));
    Ok(())
}

#[test]
fn assignment_limit_counts_hidden_edges_and_rolls_back_created_names() -> Result<()> {
    let root = tempdir()?;
    let lib = Library::open(root.path().to_owned())?;
    let names = (0..MAX_TAGS)
        .map(|i| format!("Tag {i}"))
        .collect::<Vec<_>>();
    rpc(
        &lib,
        json!({"op":"add","items":[{"body":"Full"}],"tag_names":names}),
    )?;
    rpc(
        &lib,
        json!({"op":"deleteTag","id":1,"version":version(&lib,1)?}),
    )?;
    let before = state(&lib)?;
    assert!(rpc(
        &lib,
        json!({"op":"setMaterialTags","ids":[1],"mode":"add","tag_names":["Too many"]})
    )
    .is_err());
    assert_eq!(state(&lib)?, before);
    rpc(
        &lib,
        json!({"op":"setMaterialTags","ids":[1],"mode":"replace","tag_names":["Fresh"]}),
    )?;
    assert_eq!(state(&lib)?["itemTags"], json!([[1, 1], [1, MAX_TAGS + 1]]));
    Ok(())
}

#[test]
fn color_groups_are_one_version_checked_idempotent_transaction() -> Result<()> {
    let root = tempdir()?;
    let lib = Library::open(root.path().to_owned())?;
    for name in ["Red", "Blue"] {
        rpc(&lib, json!({"op":"createTag","name":name}))?;
    }
    rpc(
        &lib,
        json!({"op":"add","items":[
            {"body":"Already tagged","tag_ids":[1]}, {"body":"Shared"}, {"body":"Other"}, {"body":"Outside"}
        ]}),
    )?;
    let map = rpc(
        &lib,
        json!({"op":"saveBoard","name":"Directions","scene":{
            "nodes":[
                {"id":"a","kind":"card","item":1,"w":120,"h":60},
                {"id":"b","kind":"card","item":2,"w":120,"h":60},
                {"id":"c","kind":"card","item":3,"w":120,"h":60}
            ],"edges":[
                {"id":"ab","from":"a","to":"b","tagIds":[1]},
                {"id":"bc","from":"b","to":"c","tagIds":[2]}
            ],"pins":[{"tag":1},{"tag":2}]
        }}),
    )?;
    let before = state(&lib)?;
    let op = "addMaterialTagGroups";
    let groups = json!([{"tag_id":1,"ids":[1,2]},{"tag_id":2,"ids":[2,3]}]);
    let request = json!({"op":op,"id":map["id"],"version":map["version"],"groups":groups});
    assert!(lib
        .execute(serde_json::from_value(request.clone())?)
        .is_err());
    let mut stale = request.clone();
    stale["version"] = json!(map["version"].as_i64().unwrap() + 1);
    assert!(rpc(&lib, stale).is_err());
    let mut switched = request.clone();
    switched["generation"] = json!("another-library");
    assert!(rpc(&lib, switched).is_err());
    for invalid in [
        json!([]),
        json!([{"tag_id":1,"ids":[]}]),
        json!([{"tag_id":1,"ids":[2]},{"tag_id":1,"ids":[3]}]),
        json!([{"tag_id":1,"ids":[2]},{"tag_id":2,"ids":[3,3]}]),
        json!([{"tag_id":1,"ids":[2]},{"tag_id":404,"ids":[3]}]),
        json!([{"tag_id":1,"ids":[2]},{"tag_id":2,"ids":[4]}]),
        json!([{"tag_id":1,"ids":[2]},{"tag_id":2,"ids":[3],"mode":"replace"}]),
    ] {
        let mut batch = request.clone();
        batch["groups"] = invalid;
        assert!(rpc(&lib, batch).is_err());
        assert_eq!(state(&lib)?, before);
    }
    // Fail on the very last edge, after both groups have already written.
    lib.conn()?.execute_batch(
        "CREATE TEMP TRIGGER fail_last_color BEFORE INSERT ON item_tags
            WHEN NEW.item=3 AND NEW.tag=2 BEGIN SELECT RAISE(ABORT,'last edge failed'); END;",
    )?;
    assert!(rpc(&lib, request.clone()).is_err());
    assert_eq!(state(&lib)?, before);
    lib.conn()?.execute_batch("DROP TRIGGER fail_last_color")?;
    let saved = rpc(&lib, request.clone())?;
    assert_eq!(saved, json!({"count":2,"assignments":3,"changed":true}));
    let after = state(&lib)?;
    assert_eq!(after["rev"], before["rev"].as_u64().unwrap() + 1);
    assert_eq!(after["itemTags"], json!([[1, 1], [2, 1], [2, 2], [3, 2]]));
    assert_eq!(after["boards"], before["boards"]);
    assert_eq!(
        rpc(&lib, request.clone())?,
        json!({"count":0,"assignments":0,"changed":false})
    );
    assert_eq!(state(&lib)?, after);
    assert!(serde_json::from_value::<crate::extension::Capture>(request.clone()).is_err());
    assert!(serde_json::from_value::<crate::agents::Action>(
        json!({"tool":op,"arguments":request})
    )
    .is_err());
    let mut agent: Request = serde_json::from_value(request)?;
    agent.agent = true;
    agent.generation = after["identity"].as_str().unwrap().into();
    assert!(lib.execute(agent).is_err());
    Ok(())
}

#[tokio::test]
async fn color_groups_enforce_batch_and_http_limits_before_writing() -> Result<()> {
    use crate::store::MB;
    let root = tempdir()?;
    let lib = Library::open(root.path().to_owned())?;
    rpc(&lib, json!({"op":"createTag","name":"A"}))?;
    rpc(&lib, json!({"op":"add","items":[{"body":"One"}]}))?;
    let before = state(&lib)?;
    let batch = |groups: Value| json!({"op":"addMaterialTagGroups","generation":before["identity"],"groups":groups});
    for (count, per_group) in [(129, 1), (1, 3001), (4, 2501)] {
        let groups = (1..=count)
            .map(|id| json!({"tag_id":id,"ids":(1..=per_group).collect::<Vec<_>>()}))
            .collect();
        let err = rpc(&lib, batch(Value::Array(groups))).unwrap_err();
        assert!(matches!(err.to_string().as_str(), INVALID | INVALID_BATCH));
    }
    // The full 10,000-endpoint preview fits the HTTP cap even with the
    // longest supported IDs. An oversized but valid JSON body must fail.
    let ids = (1..=2500).map(|n| MAX_ID - n).collect::<Vec<_>>();
    let groups = (1..=4)
        .map(|n| json!({"tag_id":MAX_ID-n,"ids":ids}))
        .collect();
    assert!(serde_json::to_vec(&batch(Value::Array(groups)))?.len() < 16 * MB);
    let valid = batch(json!([{"tag_id":1,"ids":[1]}]));
    let mut huge = serde_json::to_vec(&valid)?;
    huge.resize(16 * MB + 1, b' ');
    let app = crate::router(lib.clone());
    let socket = crate::listener("127.0.0.1:0", false).await?;
    let url = format!("http://{}/api/rpc", socket.local_addr()?);
    let task = tokio::spawn(async move { axum::serve(socket, app).await });
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(std::time::Duration::from_secs(10))
        .build()?;
    let post = |secret: &str, body: Vec<u8>| {
        client
            .post(&url)
            .bearer_auth(secret)
            .header("Content-Type", "application/json")
            .body(body)
            .send()
    };
    assert_eq!(
        post(&lib.key, huge).await?.status(),
        reqwest::StatusCode::PAYLOAD_TOO_LARGE
    );
    assert_eq!(
        post(&lib.clip, serde_json::to_vec(&valid)?).await?.status(),
        reqwest::StatusCode::UNAUTHORIZED
    );
    assert_eq!(state(&lib)?, before);
    let response = post(&lib.key, serde_json::to_vec(&valid)?).await?;
    assert!(response.status().is_success());
    assert_eq!(state(&lib)?["itemTags"], json!([[1, 1]]));
    task.abort();
    Ok(())
}
