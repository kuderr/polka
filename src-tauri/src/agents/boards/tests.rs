use crate::{
    agents::{execute_with_access, Access, Action},
    store::{generation, Library, Shared},
};
use anyhow::Result;
use serde_json::{json, Value};
use tempfile::{tempdir, TempDir};

struct Fixture {
    _dir: TempDir,
    db: Shared,
    generation: String,
}

impl Fixture {
    fn new() -> Result<Self> {
        let dir = tempdir()?;
        let db = Library::open(dir.path().into())?;
        let generation = generation(&*db.conn()?)?;
        let fixture = Self {
            _dir: dir,
            db,
            generation,
        };
        fixture.rpc(json!({"op":"agentAccess","id":4}))?;
        fixture.rpc(
            json!({"op":"add","items":[{"body":"First"},{"body":"Second"},{"body":"Private"}]}),
        )?;
        fixture.rpc(json!({"op":"createTag","name":"World"}))?;
        fixture.rpc(json!({"op":"createTag","name":"3D"}))?;
        fixture.rpc(json!({"op":"saveBoard","name":"Map","scene":{
            "pins":[{"tag":2,"color":"#55aa66"},{"tag":1}],
            "nodes":[
                {"id":"a","kind":"card","item":1,"w":230,"h":110,"done":true,"tone":"paper","common":true},
                {"id":"b","kind":"note","text":"Goal","x":400,"w":125,"h":80,"tone":"mint","tagIds":[1]},
                {"id":"c","kind":"card","item":2,"x":800,"w":150,"h":180,"tagIds":[2]}
            ],"edges":[
                {"id":"ab","from":"a","to":"b","text":"first","start":"r","end":"l","dashed":true,"tagIds":[1]},
                {"id":"bc","from":"b","to":"c"}
            ]}}))?;
        Ok(fixture)
    }

    fn rpc(&self, mut request: Value) -> Result<Value> {
        request["generation"] = json!(self.generation);
        request["board_format"] = json!(4);
        self.db.execute(serde_json::from_value(request)?)
    }

    fn agent(&self, name: &str, mut input: Value) -> Result<Value> {
        if input.get("generation").is_none() {
            input["generation"] = json!(self.generation);
        }
        execute_with_access(&self.db, Action::parse(name, input)?, Access::Full)
    }

    fn load(&self) -> Result<Value> {
        self.rpc(json!({"op":"board","id":1}))
    }

    fn full(&self) -> Result<Value> {
        self.agent("read_board", json!({"id":1,"full":true}))
    }

    fn history(&self) -> Result<Value> {
        self.agent("list_board_versions", json!({"id":1}))
    }
}

#[test]
fn patch_previews_diff_then_commits_all_edits_exactly_once() -> Result<()> {
    let f = Fixture::new()?;
    let old = f.load()?;
    let before = f.rpc(json!({"op":"state"}))?;
    let mut edit = json!({"id":1,"generation":f.generation,"expected_version":old["version"],"dry_run":true,
    "operations":[
        {"op":"move_node","id":"a","x":5,"y":7},
        {"op":"update_node","id":"b","changes":{"text":"Done","tone":"blue"}},
        {"op":"update_edge","id":"ab","changes":{"start":"b","end":"t","plain":true}},
        {"op":"remove_node","id":"c"},
        {"op":"add_edge","edge":{"id":"bd","from":"b","to":"d","text":"check"}},
        {"op":"add_node","node":{"id":"d","kind":"note","x":720,"y":1,"w":231,"h":120,"tagIds":[2]}},
        {"op":"move_edge","id":"bd","from":"a","to":"d"},
        {"op":"set_pins","pins":[{"tag":1}]}
    ]});
    edit["validate"] = json!(true);
    let preview = f.agent("patch_board", edit.clone())?;
    assert_eq!(preview["dry_run"], true);
    assert_eq!(preview["validation"]["node_count"], 3);
    assert_eq!(preview["validation"]["edge_count"], 2);
    assert_eq!(preview["diff"]["nodes"]["added"], json!(["d"]));
    assert_eq!(preview["diff"]["nodes"]["updated"], json!(["a", "b"]));
    assert_eq!(preview["diff"]["nodes"]["removed"], json!(["c"]));
    assert_eq!(preview["diff"]["edges"]["removed"], json!(["bc"]));
    assert_eq!(preview["diff"]["pins_changed"], true);
    assert_eq!(f.rpc(json!({"op":"state"}))?, before);
    assert_eq!(f.history()?["versions"], json!([]));
    edit["dry_run"] = json!(false);
    assert!(f.agent("patch_board", edit.clone()).is_err());
    edit["validate"] = json!(false);
    assert!(execute_with_access(
        &f.db,
        Action::parse("patch_board", edit.clone())?,
        Access::Add
    )
    .is_err());
    let mut stale = edit.clone();
    stale["generation"] = json!("different-library");
    assert!(f.agent("patch_board", stale).is_err());
    f.rpc(json!({"op":"agentAccess","id":2}))?;
    assert!(f.agent("patch_board", edit.clone()).is_err());
    f.rpc(json!({"op":"agentAccess","id":4}))?;
    let result = f.agent("patch_board", edit.clone())?;
    assert_eq!(preview["diff"], result["diff"]);
    assert_eq!(result["base_version"], old["version"]);
    assert_ne!(result["version"], old["version"]);
    assert!(f.agent("patch_board", edit).is_err());
    let saved = f.load()?;
    let scene = &saved["scene"];
    assert_eq!(scene["nodes"][0]["done"], true);
    assert_eq!(scene["nodes"][0]["common"], true);
    assert_eq!(scene["nodes"][1]["tagIds"], json!([1]));
    assert_eq!(scene["edges"][0]["dashed"], true);
    assert_eq!(scene["edges"][0]["plain"], true);
    assert_eq!(scene["edges"][1]["from"], "a");
    assert_eq!(f.rpc(json!({"op":"usages","id":2}))?["boards"], json!([]));
    assert_eq!(f.rpc(json!({"op":"state"}))?["items"], before["items"]);
    let noop = f.agent(
        "patch_board",
        json!({"id":1,"expected_version":saved["version"],
        "operations":[{"op":"move_node","id":"a","x":5,"y":7}]}),
    )?;
    assert_eq!(noop["changed"], false);
    assert_eq!(f.history()?["versions"].as_array().unwrap().len(), 1);
    assert_eq!(f.load()?, saved);
    Ok(())
}

#[test]
fn strict_schemas_and_invalid_final_graph_roll_back() -> Result<()> {
    let f = Fixture::new()?;
    let old = f.load()?;
    for bad in [
        json!({"op":"remove_node","id":"a","unknown":true}),
        json!({"op":"update_node","id":"b","changes":{"id":"hijack"}}),
        json!({"op":"update_node","id":"b","changes":{"done":null}}),
        json!({"op":"update_node","id":"b","changes":{"done":false}}),
        json!({"op":"update_node","id":"b","changes":{"link":{"board":900}}}),
        json!({"op":"update_edge","id":"ab","changes":{"start":"wrong"}}),
        json!({"op":"move_node","id":"missing","x":1,"y":2}),
        json!({"op":"move_node","id":"b","x":1000001,"y":2}),
        json!({"op":"add_node","node":{"id":"new","kind":"note","x":0,"y":0,"w":1,"h":1,"unrecognized":true}}),
        json!({"op":"add_edge","edge":{"id":"b","from":"a","to":"c"}}),
        json!({"op":"add_edge","edge":{"id":"new","from":"a","to":"missing"}}),
        json!({"op":"set_pins","pins":[{"tag":1},{"tag":1}]}),
    ] {
        let args = json!({"id":1,"expected_version":old["version"],"operations":[
            {"op":"move_node","id":"a","x":1,"y":1},bad
        ]});
        assert!(f.agent("patch_board", args).is_err(), "{bad}");
        assert_eq!(f.load()?, old);
    }
    f.db.conn()?.execute_batch(
        "CREATE TEMP TRIGGER fail_agent_mark BEFORE INSERT ON board_done WHEN NEW.item=2
         BEGIN SELECT RAISE(ABORT,'simulated failure'); END;",
    )?;
    assert!(f
        .agent(
            "patch_board",
            json!({"id":1,"expected_version":old["version"],
        "operations":[{"op":"update_node","id":"c","changes":{"done":true}}]})
        )
        .is_err());
    assert_eq!(f.load()?, old);
    assert_eq!(f.history()?["versions"], json!([]));
    Ok(())
}

#[test]
fn replacement_requires_a_complete_read_and_confirmation_for_omissions() -> Result<()> {
    let f = Fixture::new()?;
    let old = f.load()?;
    let first = f.agent("read_board", json!({"id":1,"full":true,"limit":2}))?;
    assert!(first.get("read_token").is_none());
    let last = f.agent(
        "read_board",
        json!({"id":1,"full":true,"offset":first["next_offset"],
        "cursor":first["next_cursor"],"expected_version":old["version"]}),
    )?;
    let mut edit = json!({"id":1,"expected_version":old["version"],"scene":last["scene"],"read_token":"bogus"});
    assert!(f.agent("update_board", edit.clone()).is_err());
    edit["read_token"] = last["read_token"].clone();
    assert!(f.agent("update_board", edit.clone()).is_err());
    edit["dry_run"] = json!(true);
    let preview = f.agent("update_board", edit.clone())?;
    assert_eq!(preview["diff"]["nodes"]["removed"], json!(["a", "b"]));
    assert_eq!(f.load()?, old);
    edit["dry_run"] = json!(false);
    edit["scene"] = old["scene"].clone();
    assert_eq!(f.agent("update_board", edit.clone())?["changed"], false);
    edit["scene"].as_object_mut().unwrap().remove("pins");
    let card = edit["scene"]["nodes"][0].as_object_mut().unwrap();
    for key in ["done", "tone", "common"] {
        card.remove(key);
    }
    edit["scene"]["nodes"][1]["text"] = json!("New goal");
    edit["scene"]["edges"][0]
        .as_object_mut()
        .unwrap()
        .remove("dashed");
    let saved = f.agent("update_board", edit.clone())?;
    assert_eq!(saved["id"], 1);
    let current = f.load()?;
    assert_eq!(current["scene"]["nodes"][0], old["scene"]["nodes"][0]);
    assert_eq!(current["scene"]["pins"], old["scene"]["pins"]);
    assert_eq!(current["scene"]["edges"], old["scene"]["edges"]);
    assert_eq!(current["scene"]["nodes"][1]["text"], "New goal");
    edit["expected_version"] = current["version"].clone();
    assert!(f.agent("update_board", edit.clone()).is_err());
    edit["read_token"] = f.full()?["read_token"].clone();
    edit["allow_removals"] = json!(true);
    edit["scene"] = last["scene"].clone();
    let result = f.agent("update_board", edit)?;
    assert_eq!(result["diff"], preview["diff"]);
    assert_eq!(f.load()?["scene"]["nodes"].as_array().unwrap().len(), 1);
    Ok(())
}

#[test]
fn restoring_a_tag_expires_a_patch_based_on_redacted_pins_and_assignments() -> Result<()> {
    let f = Fixture::new()?;
    let visible = f.full()?;
    let tag = crate::store::entity_version(&*f.db.conn()?, "tag", 1)?;
    let deleted = f.agent("delete_tag", json!({"id":1,"expected_version":tag}))?;
    let hidden = f.full()?;
    let patch = json!({
        "id":1,"expected_version":hidden["version"],
        "pins":[{"tag":2,"color":"#55aa66"}],
        "operations":[
            {"op":"update_node","id":"b","changes":{"tagIds":[2]}},
            {"op":"update_edge","id":"ab","changes":{"tagIds":[2]}}
        ]
    });
    let mut preview = patch.clone();
    preview["dry_run"] = json!(true);
    assert_eq!(f.agent("patch_board", preview.clone())?["changed"], true);
    let mut restore = json!({
        "kind":"tag","items":[{"id":1,"expected_version":deleted["version"]}],"dry_run":true
    });
    f.agent("restore_items", restore.clone())?;
    assert_eq!(f.full()?, hidden);
    restore["dry_run"] = json!(false);
    f.agent("restore_items", restore)?;
    let restored = f.full()?;
    assert_eq!(restored["scene"], visible["scene"]);
    for request in [patch, preview] {
        let err = f.agent("patch_board", request).unwrap_err();
        let conflict = err.downcast_ref::<crate::store::Conflict>().unwrap();
        assert_eq!(conflict.kind, "board");
        assert_eq!(conflict.current_version, restored["version"].as_i64());
    }
    assert_ne!(visible["version"], hidden["version"]);
    assert_ne!(hidden["version"], restored["version"]);
    assert_eq!(f.full()?, restored);
    assert_eq!(f.history()?["versions"], json!([]));
    Ok(())
}

#[test]
fn unavailable_references_survive_edits_without_leaking_or_becoming_targets() -> Result<()> {
    let f = Fixture::new()?;
    let target =
        f.rpc(json!({"op":"saveBoard","name":"Secret board","scene":{"nodes":[],"edges":[]}}))?;
    let mut before = f.load()?;
    before["op"] = json!("saveBoard");
    before["scene"]["nodes"][1]["text"] = json!("Private caption");
    before["scene"]["nodes"][1]["link"] = json!({"board":target["id"]});
    f.rpc(before)?;
    let complete = f.full()?;
    f.rpc(json!({"op":"trash","ids":[1,3],"trashed":true}))?;
    f.rpc(json!({"op":"trashBoard","id":target["id"],"version":target["version"]}))?;
    let tag_version = crate::store::entity_version(&*f.db.conn()?, "tag", 1)?;
    f.rpc(json!({"op":"deleteTag","id":1,"version":tag_version}))?;
    let old = f.load()?;
    let full = f.full()?;
    assert_eq!(full["scene"]["nodes"][0]["unavailable"], true);
    assert!(full["scene"]["nodes"][0].get("item").is_none());
    assert!(full["scene"]["nodes"][0].get("done").is_none());
    assert_eq!(full["scene"]["nodes"][1]["link_unavailable"], true);
    assert!(!full.to_string().contains("Private caption"));
    assert!(!full.to_string().contains("Secret board"));
    assert!(full["scene"]["edges"][0].get("tagIds").is_none());
    assert_eq!(full["scene"]["pins"], json!([{"tag":2,"color":"#55aa66"}]));
    let mut update = json!({"id":1,"expected_version":old["version"],"scene":full["scene"],
        "read_token":complete["read_token"],"allow_removals":true});
    assert!(f.agent("update_board", update.clone()).is_err());
    update["read_token"] = full["read_token"].clone();
    update["scene"]["nodes"][0]["item"] = json!(1);
    assert!(f.agent("update_board", update.clone()).is_err());
    update["scene"] = full["scene"].clone();
    update["scene"]["nodes"].as_array_mut().unwrap().remove(0);
    assert!(f.agent("update_board", update.clone()).is_err());
    for operation in [
        json!({"op":"remove_node","id":"a"}),
        json!({"op":"move_node","id":"b","x":1,"y":1}),
        json!({"op":"remove_edge","id":"ab"}),
        json!({"op":"update_node","id":"c","changes":{"tagIds":[1]}}),
        json!({"op":"add_node","node":{"id":"other","kind":"card","item":3,"x":1,"y":1,"w":2,"h":3}}),
    ] {
        let p = json!({"id":1,"expected_version":old["version"],"operations":[operation]});
        assert!(f.agent("patch_board", p).is_err(), "{operation}");
    }
    assert_eq!(f.load()?, old);
    update["scene"] = full["scene"].clone();
    update["scene"]["nodes"][2]["x"] = json!(901);
    update["scene"]["pins"] = json!([]);
    let stamp = f.agent("update_board", update)?;
    let edit = f.load()?;
    assert_eq!(edit["scene"]["nodes"][0], old["scene"]["nodes"][0]);
    assert_eq!(edit["scene"]["nodes"][1], old["scene"]["nodes"][1]);
    assert_eq!(edit["scene"]["pins"], json!([{"tag":1}]));
    assert_eq!(edit["scene"]["edges"], old["scene"]["edges"]);
    let next = f.agent(
        "patch_board",
        json!({"id":1,"expected_version":stamp["version"],
        "operations":[{"op":"move_node","id":"c","x":908,"y":2}]}),
    )?;
    assert_eq!(next["changed"], true);
    assert_eq!(f.load()?["scene"]["nodes"][1], old["scene"]["nodes"][1]);
    Ok(())
}

#[test]
fn recover_a_scene_as_new_head_without_moving_or_renaming_it() -> Result<()> {
    let f = Fixture::new()?;
    let original = f.load()?;
    let saved = f.agent(
        "patch_board",
        json!({"id":1,"expected_version":original["version"],"operations":[
            {"op":"remove_edge","id":"ab"},{"op":"update_node","id":"a","changes":{"done":false}}
        ]}),
    )?;
    let renamed =
        f.rpc(json!({"op":"renameBoard","id":1,"version":saved["version"],"name":"Renamed"}))?;
    let history = f.history()?;
    assert_eq!(history["versions"][0]["version"], original["version"]);
    assert_eq!(history["version"], renamed["version"]);
    let mut restore =
        json!({"id":1,"version":original["version"],"expected_version":saved["version"]});
    assert!(f.agent("restore_board_version", restore.clone()).is_err());
    restore["expected_version"] = renamed["version"].clone();
    restore["dry_run"] = json!(true);
    let preview = f.agent("restore_board_version", restore.clone())?;
    assert_eq!(preview["diff"]["edges"]["added"], json!(["ab"]));
    assert_eq!(f.history()?, history);
    restore["dry_run"] = json!(false);
    let restored = f.agent("restore_board_version", restore)?;
    assert!(restored["version"].as_i64() > renamed["version"].as_i64());
    assert_eq!(f.load()?["name"], "Renamed");
    assert_eq!(f.load()?["scene"], original["scene"]);
    let history = f.history()?;
    assert_eq!(history["versions"][0]["version"], renamed["version"]);
    assert_eq!(history["versions"][1]["version"], original["version"]);
    let mut head = restored;
    for x in 1..=22 {
        head = f.agent(
            "patch_board",
            json!({"id":1,"expected_version":head["version"],
            "operations":[{"op":"move_node","id":"a","x":x,"y":0}]}),
        )?;
    }
    assert_eq!(f.history()?["versions"].as_array().unwrap().len(), 20);
    assert!(f
        .agent(
            "restore_board_version",
            json!({"id":1,"expected_version":head["version"],
        "version":original["version"]})
        )
        .is_err());
    Ok(())
}

#[test]
fn board_trash_is_versioned_atomic_and_retains_history_until_purge() -> Result<()> {
    let f = Fixture::new()?;
    let original = f.load()?;
    let saved = f.agent(
        "patch_board",
        json!({"id":1,"expected_version":original["version"],
        "operations":[{"op":"move_node","id":"b","x":20,"y":25}]}),
    )?;
    let prior = f.load()?;
    let delete = json!({"id":1,"expected_version":saved["version"]});
    let removed = f.agent("delete_board", delete.clone())?;
    assert_eq!(removed["trash_id"], 1);
    assert!(f.agent("delete_board", delete).is_err());
    assert!(f.full().is_err());
    assert!(f.history().is_err());
    assert_eq!(f.rpc(json!({"op":"usages","id":1}))?["boards"], json!([]));
    let other = f.rpc(json!({"op":"saveBoard","name":"Map","scene":{"nodes":[],"edges":[]}}))?;
    let mut restore = json!({"kind":"board","items":[
        {"id":1,"expected_version":removed["version"]},
        {"id":other["id"],"expected_version":other["version"]}
    ]});
    // The second valid version belongs to a live board. Restore of the first
    // must not escape when that later check fails.
    assert!(f.agent("restore_items", restore.clone()).is_err());
    assert!(f.load().is_err());
    restore["items"].as_array_mut().unwrap().pop();
    restore["dry_run"] = json!(true);
    let preview = f.agent("restore_items", restore.clone())?;
    assert_eq!(preview["restored"][0]["name"], "Map (2)");
    assert!(f.load().is_err());
    restore["dry_run"] = json!(false);
    let result = f.agent("restore_items", restore)?;
    assert_eq!(result["restored"][0]["id"], 1);
    assert_eq!(result["restored"][0]["name"], "Map (2)");
    assert_eq!(f.load()?["scene"], prior["scene"]);
    assert_eq!(f.history()?["versions"][0]["version"], original["version"]);
    let removed = f.agent(
        "delete_board",
        json!({"id":1,"expected_version":f.load()?["version"]}),
    )?;
    f.rpc(json!({"op":"purgeBoard","id":1,"version":removed["version"]}))?;
    assert_eq!(
        f.db.conn()?.query_row(
            "SELECT count(*) FROM board_history WHERE board=1",
            [],
            |r| r.get::<_, i64>(0)
        )?,
        0
    );
    Ok(())
}

#[test]
fn restored_history_never_reparents_a_board_when_a_folder_is_deleted() -> Result<()> {
    let f = Fixture::new()?;
    f.rpc(json!({"op":"folder","name":"Folder"}))?;
    let board = f.rpc(json!({"op":"saveBoard","name":"Map","scope":1,"scene":{
        "nodes":[{"id":"goal","kind":"note","text":"Original","w":200,"h":100}],
        "edges":[]
    }}))?;
    let changed = f.agent(
        "patch_board",
        json!({"id":board["id"],"expected_version":board["version"],
        "operations":[{"op":"update_node","id":"goal","changes":{"text":"New"}}]}),
    )?;
    f.rpc(json!({"op":"deleteFolder","id":1}))?;
    let current = f.rpc(json!({"op":"board","id":board["id"]}))?;
    assert_eq!(current["scope"], 0);
    assert_ne!(current["name"], "Map");
    assert_ne!(current["version"], changed["version"]);
    f.agent(
        "restore_board_version",
        json!({"id":board["id"],"expected_version":current["version"],"version":board["version"]}),
    )?;
    let restored = f.rpc(json!({"op":"board","id":board["id"]}))?;
    assert_eq!(restored["scope"], current["scope"]);
    assert_eq!(restored["name"], current["name"]);
    assert_eq!(restored["scene"]["nodes"][0]["text"], "Original");
    Ok(())
}

#[test]
fn link_edits_keep_omitted_fields_and_require_live_anchors() -> Result<()> {
    let f = Fixture::new()?;
    let target = f.rpc(json!({"op":"saveBoard","name":"Target","scene":{
        "nodes":[{"id":"anchor","kind":"card","item":3,"w":120,"h":110}],"edges":[]
    }}))?;
    f.rpc(json!({"op":"trash","ids":[3],"trashed":true}))?;
    let link = json!({"board":target["id"],"node":"anchor"});
    let add = json!({"id":1,"expected_version":f.load()?["version"],"operations":[
        {"op":"update_node","id":"b","changes":{"link":link}}
    ]});
    assert!(f.agent("patch_board", add.clone()).is_err());
    f.rpc(json!({"op":"trash","ids":[3],"trashed":false}))?;
    let linked = f.agent("patch_board", add)?;
    let full = f.full()?;
    let mut scene = full["scene"].clone();
    scene["nodes"][1].as_object_mut().unwrap().remove("link");
    scene["nodes"][1]["text"] = json!("Open the next map");
    let updated = f.agent(
        "update_board",
        json!({"id":1,"expected_version":linked["version"],
        "read_token":full["read_token"],"scene":scene}),
    )?;
    assert_eq!(f.load()?["scene"]["nodes"][1]["link"], link);
    f.agent(
        "patch_board",
        json!({"id":1,"expected_version":updated["version"],"pins":[],
        "operations":[{"op":"update_node","id":"b","changes":{"link":null,"tagIds":[]}}]}),
    )?;
    let file = f.load()?;
    let note = &file["scene"]["nodes"][1];
    assert!(note.get("link").is_none());
    assert!(note.get("tagIds").is_none());
    assert!(file["scene"].get("pins").is_none());
    assert_eq!(note["text"], "Open the next map");
    Ok(())
}

#[test]
fn unchanged_integer_and_compact_v3_values_keep_raw_scene_version_and_history() -> Result<()> {
    let f = Fixture::new()?;
    let compact = r#"{"edges":[{"id":"ab","from":"a","to":"b"}],"nodes":[
        {"id":"a","kind":"card","w":230,"h":110,"x":0,"y":0,"item":1},
        {"id":"b","kind":"note","w":180,"h":80,"text":"Goal","x":945.3556267083401},
        {"id":"ink","kind":"ink","w":50,"h":30,"points":[[2,1],[9,0.5]]}]}"#;
    f.db.conn()?
        .execute("UPDATE boards SET scene=? WHERE id=1", [compact])?;
    f.rpc(json!({"op":"trash","ids":[1],"trashed":true}))?;
    let before = f.full()?;
    assert_eq!(before["scene"]["nodes"][0]["unavailable"], true);
    let version = &before["version"];
    let result = f.agent("update_board",json!({
        "id":1,"expected_version":version,"read_token":before["read_token"],"scene":before["scene"]
    }))?;
    assert_eq!(result["changed"], false);
    assert_eq!(result["diff"]["nodes"]["updated"], json!([]));
    assert_eq!(result["diff"]["edges"]["updated"], json!([]));
    let patch = |x| json!({"id":1,"expected_version":version,"operations":[{"op":"move_node","id":"b","x":x,"y":0}]});
    assert_eq!(
        f.agent("patch_board", patch(945.3556267083401))?["changed"],
        false
    );
    assert_eq!(f.history()?["versions"], json!([]));
    let raw: String =
        f.db.conn()?
            .query_row("SELECT scene FROM boards WHERE id=1", [], |r| r.get(0))?;
    assert_eq!(raw, compact);
    let result = f.agent("patch_board", patch(945.35562670834))?;
    assert_eq!(result["changed"], true);
    assert_eq!(result["diff"]["nodes"]["updated"], json!(["b"]));
    assert_eq!(result["diff"]["edges"]["updated"], json!([]));
    Ok(())
}

#[test]
fn historical_replacement_cannot_change_edges_of_an_unavailable_card() -> Result<()> {
    let f = Fixture::new()?;
    let original = f.load()?;
    let saved = f.agent(
        "patch_board",
        json!({
            "id":1,"expected_version":original["version"],"operations":[
                {"op":"update_edge","id":"ab","changes":{"text":"Current label"}}
            ]
        }),
    )?;
    let request = json!({"id":1,"expected_version":saved["version"],"version":original["version"]});
    f.rpc(json!({"op":"trash","ids":[1],"trashed":true}))?;
    assert!(f.agent("restore_board_version", request.clone()).is_err());
    assert_eq!(f.load()?["scene"]["edges"][0]["text"], "Current label");
    f.rpc(json!({"op":"trash","ids":[1],"trashed":false}))?;
    f.agent("restore_board_version", request)?;
    assert_eq!(f.load()?["scene"], original["scene"]);
    Ok(())
}
