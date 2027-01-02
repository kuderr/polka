use super::*;
use crate::{
    agents::{execute_with_access, Access, Action},
    board,
    store::{generation, Library, Shared},
};
use tempfile::{tempdir, TempDir};

fn read(app: &Shared, name: &str, args: Value) -> Result<Value> {
    execute_with_access(app, Action::parse(name, args)?, Access::Read)
}

fn add_board(db: &Connection, id: i64, name: &str, mut scene: Value) -> Result<()> {
    for node in scene["nodes"].as_array_mut().unwrap() {
        for (field, default) in [("x", 0), ("y", 0), ("w", 236), ("h", 202)] {
            if node.get(field).is_none() {
                node[field] = json!(default);
            }
        }
    }
    db.execute(
        "INSERT INTO boards(id,scope,name,version,scene) VALUES(?,0,?,7,?)",
        (id, name, scene.to_string()),
    )?;
    Ok(())
}

fn sample() -> Result<(TempDir, Shared)> {
    let dir = tempdir()?;
    let app = Library::open(dir.path().into())?;
    {
        let db = app.conn()?;
        db.execute_batch(
            "INSERT INTO folders VALUES(1,NULL,'Project'),(2,1,'Child');
             INSERT INTO items(id,folder,kind,title,body,created,updated,trashed) VALUES
              (1,1,'note','Gate','Тёплый 🌿 [source](https://example.org)',10,10,0),
              (2,2,'note','Gate','Тёплый room',20,20,0),
              (3,1,'note','After','After',30,30,0),
              (4,1,'note','private title','private body',40,40,1),
              (5,1,'note','Intro','Intro',50,50,0),
              (6,NULL,'note','Inbox','Inbox',60,60,0);
             INSERT INTO tags VALUES(11,'World','world','#123456',0),
              (12,'3D','3d','#ab1234',0),(13,'Other','other','',0),
              (99,'private tag','private tag','',1);
             INSERT INTO item_tags VALUES(1,11),(1,12),(1,99),(2,11),(3,12),(4,11),(5,99);
             INSERT INTO steps VALUES(1,1,1,1),(1,4,2,1),(1,2,3,0);
             INSERT INTO board_trash VALUES(7,0,'private board',5,'{\"nodes\":[],\"edges\":[]}','[]');")?;
        add_board(
            &db,
            1,
            "First",
            json!({
                "nodes":[{"id":"other","kind":"card","item":1},{"id":"elsewhere","kind":"card","item":5}],
                "edges":[{"id":"unrelated","from":"elsewhere","to":"other","text":"not this route"}]
            }),
        )?;
        add_board(
            &db,
            2,
            "Second",
            json!({
                "pins":[{"tag":11},{"tag":99},{"tag":12,"color":"#fedcba"}],
                "nodes":[{"id":"anchor","kind":"card","item":1,"x":1.25},
                    {"id":"before","kind":"card","item":2,"tagIds":[11,99]},
                    {"id":"after","kind":"card","item":3},
                    {"id":"memo","kind":"note","text":"Check the hinge","tone":"mint"},
                    {"id":"secret","kind":"card","item":4,"tone":"ink","tagIds":[11]},
                    {"id":"gone","kind":"note","text":"private destination","link":{"board":7}},
                    {"id":"target","kind":"note","text":"Route","link":{"board":1,"node":"other"}},
                    {"id":"missing","kind":"note","text":"Moved","link":{"board":1,"node":"absent"}},
                    {"id":"ink","kind":"ink","weight":3,"points":[[0,0],[12,38]]}],
                "edges":[
                    {"id":"first","from":"before","to":"anchor","text":"Prerequisite","dashed":true,
                        "tone":"green","start":"r","end":"l","tagIds":[11,99]},
                    {"id":"last","from":"anchor","to":"after","text":"Next step"},
                    {"id":"hint","from":"memo","to":"anchor","text":"Detail","plain":true},
                    {"id":"unknown","from":"secret","to":"anchor","text":"Prerequisite"}]
            }),
        )?;
        db.execute("INSERT INTO board_done VALUES(2,1),(2,4)", [])?;
    }
    Ok((dir, app))
}

fn ids(value: &Value) -> Value {
    Value::Array(
        value
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["id"].clone())
            .collect(),
    )
}

#[test]
fn search_respects_direct_scope_folder_names_and_normalized_text() -> Result<()> {
    let (_dir, app) = sample()?;
    let search = |args| read(&app, "search_materials", args);
    let direct = search(json!({"folder":1,"include_subfolders":false,"tag_ids":[11]}))?;
    assert_eq!(ids(&direct["items"]), json!([1]));
    assert!(direct["next_offset"].is_null());
    for args in [
        json!({"folder":1,"include_subfolders":true,"tag_ids":[11]}),
        json!({"folder":1,"tag_ids":[11]}),
    ] {
        assert_eq!(ids(&search(args)?["items"]), json!([2, 1]));
    }
    assert_eq!(
        ids(&search(json!({"folder":0,"include_subfolders":false}))?["items"]),
        json!([6])
    );
    assert!(search(json!({"include_subfolders":false})).is_err());
    assert!(search(json!({"folder":999,"include_subfolders":false})).is_err());
    let first = search(json!({"query":"PROJECT gate","limit":1}))?;
    assert_eq!(
        search(json!({"query":"\u{feff}PROJECT\u{feff}gate\u{feff}","limit":1}))?,
        first
    );
    assert_eq!(
        search(json!({"query":"PROJECT\u{85}gate"}))?["items"],
        json!([])
    );
    assert_eq!(ids(&first["items"]), json!([2]));
    assert_eq!(first["next_offset"], 1);
    let second = search(json!({"query":"project gate","limit":1,"offset":1}))?;
    assert_eq!(ids(&second["items"]), json!([1]));
    assert!(second["next_offset"].is_null());
    assert_eq!(
        ids(&search(json!({"query":"child project тёплый"}))?["items"]),
        json!([2])
    );
    assert_eq!(
        ids(&search(json!({"query":"project"}))?["items"]),
        json!([5, 3, 2, 1])
    );
    app.conn()?.execute_batch(
        "UPDATE folders SET name='Cafe\u{301}' WHERE id=1;
         UPDATE items SET title='ÉTUDE' WHERE id=2;",
    )?;
    for query in ["café étude", "CAFE\u{301} E\u{301}TUDE"] {
        assert_eq!(ids(&search(json!({"query":query}))?["items"]), json!([2]));
    }
    let terms = format!("{}café", "room ".repeat(31));
    assert_eq!(ids(&search(json!({"query":terms}))?["items"]), json!([2]));
    assert!(search(json!({"query":format!("{terms} one")})).is_err());
    Ok(())
}

#[test]
fn searches_and_study_steps_share_live_memberships_and_versions() -> Result<()> {
    let (_dir, app) = sample()?;
    let overview = read(&app, "library_overview", json!({}))?;
    assert_eq!(overview["access"], "read");
    assert_eq!(overview["materials"], 5);
    assert_eq!(overview["tag_ids"], json!([11, 12, 13]));
    assert_eq!(overview["library_id"], overview["generation"]);
    assert_eq!(ids(&overview["boards"]), json!([1, 2]));
    assert_eq!(overview["boards"][0]["version"], 7);
    assert!(overview["folders"][0]["version"].as_i64().unwrap() > 0);
    assert_eq!(overview["study_lists"][0]["count"], 2);
    assert_eq!(overview["study_lists"][0]["completed"], 1);

    let search = |args| read(&app, "search_materials", args);
    let first =
        search(json!({"folder":1,"query":"ТЕПЛЫЙ","kind":"note","tag_ids":[11,12],"limit":1}))?;
    assert_eq!(ids(&first["items"]), json!([2]));
    assert_eq!(first["next_offset"], 1);
    let next = search(
        json!({"folder":1,"query":"ТЕПЛЫЙ","tag_ids":[11,12],"offset":first["next_offset"]}),
    )?;
    assert_eq!(ids(&next["items"]), json!([1]));
    assert!(next["next_offset"].is_null());
    let all = search(json!({"tag_ids":[12,11],"tag_mode":"all"}))?;
    assert_eq!(ids(&all["items"]), json!([1]));
    assert_eq!(all["items"][0]["tag_ids"], json!([11, 12]));
    let untagged = search(json!({"tag_mode":"untagged"}))?;
    assert_eq!(ids(&untagged["items"]), json!([6, 5]));
    assert_eq!(
        ids(&search(json!({"tag_mode":"untagged","folder":0}))?["items"]),
        json!([6])
    );
    for args in [
        json!({"tag_ids":[99]}),
        json!({"tag_ids":[11,11]}),
        json!({"tag_mode":"all"}),
        json!({"tag_mode":"untagged","tag_ids":[11]}),
        json!({"tag_ids":vec![11;129]}),
    ] {
        assert!(search(args).is_err());
    }

    let plan = read(&app, "read_study_list", json!({"id":1}))?;
    assert_eq!(plan["version"], overview["study_lists"][0]["version"]);
    assert_eq!(ids(&plan["steps"]), json!([1, 2]));
    assert_eq!(plan["steps"][1]["position"], 3);
    assert_eq!(plan["steps"][0]["done"], true);
    assert_eq!(plan["steps"][0]["tag_ids"], json!([11, 12]));
    assert_eq!(plan["steps"][0]["version"], all["items"][0]["version"]);
    app.conn()?
        .execute("UPDATE steps SET done=1 WHERE plan=1 AND item=2", [])?;
    assert!(read(
        &app,
        "read_study_list",
        json!({"id":1,"expected_version":plan["version"]})
    )
    .is_err());
    Ok(())
}

#[test]
fn anchored_context_never_combines_routes_or_follows_urls() -> Result<()> {
    let (_dir, app) = sample()?;
    let reference = read(&app, "library_overview", json!({}))?["library_id"].clone();
    let before = app.conn()?.total_changes();
    let unanchored = read(&app, "read_material", json!({"id":1}))?;
    assert_eq!(unanchored["context"]["ambiguous"], true);
    assert_eq!(unanchored["context"]["connections"], json!([]));
    assert_eq!(ids(&unanchored["context"]["boards"]), json!([1, 2]));
    assert_eq!(unanchored["context"]["study_lists"][0]["done"], true);
    let mut args = json!({"library_id":reference,"material_id":1,"board_id":2,"node_id":"anchor",
        "context_limit":2,"offset":7,"limit":1});
    let material = read(&app, "read_material", args.clone())?;
    assert_eq!(material["body"], "🌿");
    assert_eq!(material["next_offset"], 8);
    assert_eq!(material["tag_ids"], json!([11, 12]));
    let context = &material["context"];
    assert_eq!(context["board_name"], "Second");
    assert_eq!(context["ambiguous"], false);
    assert_eq!(context["next_offset"], 2);
    let connections = &context["connections"];
    assert_eq!(connections[0]["direction"], "incoming");
    assert_eq!(connections[0]["neighbor"]["item"], 2);
    assert_eq!(connections[0]["label"], "Prerequisite");
    assert_eq!(connections[1]["direction"], "outgoing");
    assert_eq!(connections[1]["neighbor"]["item"], 3);
    assert_eq!(connections[1]["edge_id"], "last");
    assert_eq!(connections[1]["board_id"], 2);
    assert!(!material.to_string().contains("not this route"));
    args["context_offset"] = context["next_offset"].clone();
    args["board_version"] = context["board_version"].clone();
    let tail = read(&app, "read_material", args.clone())?;
    assert!(tail["context"]["next_offset"].is_null());
    assert_eq!(tail["context"]["connections"][0]["direction"], "undirected");
    assert_eq!(
        tail["context"]["connections"][0]["neighbor"]["text"],
        "Check the hinge"
    );
    assert_eq!(
        tail["context"]["connections"][1]["neighbor"]["unavailable"],
        true
    );
    assert!(!tail.to_string().contains("private"));
    for (field, bad) in [
        ("library_id", json!("different")),
        ("library_id", json!("")),
        ("board_id", json!(1)),
        ("node_id", json!("before")),
        ("material_id", json!(2)),
        ("board_version", json!(6)),
        ("expected_version", json!(500)),
    ] {
        let mut stale = args.clone();
        stale[field] = bad;
        assert!(read(&app, "read_material", stale).is_err());
    }
    assert!(read(&app, "read_material", json!({"id":1,"node_id":"anchor"})).is_err());
    assert!(read(&app, "read_material", json!({"id":4})).is_err());
    assert_eq!(app.conn()?.total_changes(), before);

    // With only one board there is no ambiguity. The first matching edge
    // still has to be found beyond the compact board's 100-entry page.
    let mut edges: Vec<_> = (0..105)
        .map(|id| json!({"id":format!("e{id}"),"from":"a","to":"b"}))
        .collect();
    edges.push(json!({"id":"far","from":"a","to":"inbox","text":"Follow"}));
    {
        let db = app.conn()?;
        add_board(
            &db,
            3,
            "Long",
            json!({"nodes":[
            {"id":"a","kind":"note"},{"id":"b","kind":"note"},{"id":"inbox","kind":"card","item":6}],
            "edges":edges}),
        )?;
    }
    let long = read(&app, "read_material", json!({"id":6}))?;
    assert_eq!(long["context"]["connections"][0]["edge_id"], "far");
    app.conn()?
        .execute("UPDATE prefs SET value=0 WHERE name='agents'", [])?;
    assert!(read(&app, "read_material", args).is_err());
    Ok(())
}

#[test]
fn markdown_pages_preserve_the_complete_saved_body_and_exact_board_context() -> Result<()> {
    let (_dir, app) = sample()?;
    let mut body = String::from("# Учебный план 🌿\n\n- [x] Проверено\n- [ ] 次の手順\n\n");
    for index in 0..11 {
        body.push_str(&format!(
            "## Source {index}\n\n[Повтор](https://example.org/lesson?t=23)\n\n```markdown\n- [x] literal task\n[source](https://example.org/code)\n```\n\n{}\n\n",
            "Текст 日本語 e\u{301} 🌿\t".repeat(150)
        ));
    }
    body.push_str("[Повтор](https://example.org/lesson?t=23)\n\n  Last line  \n");
    app.conn()?
        .execute("UPDATE items SET body=? WHERE id=1", [&body])?;
    let (generation, version) = {
        let db = app.conn()?;
        (
            generation(&db)?,
            crate::store::entity_version(&db, "material", 1)?,
        )
    };
    let before = app.conn()?.total_changes();
    let args = json!({"id":1,"library_id":generation,"expected_version":version,
        "board_id":2,"node_id":"anchor","board_version":7,"limit":997});
    let mut offset = 0;
    let mut complete = String::new();
    loop {
        let mut page_args = args.clone();
        page_args["offset"] = json!(offset);
        let page = read(&app, "read_material", page_args)?;
        assert_eq!(page["characters"], body.chars().count());
        assert_eq!(page["version"], version);
        assert_eq!(page["context"]["board_id"], 2);
        assert_eq!(page["context"]["node_id"], "anchor");
        assert!(!page["context"].to_string().contains("not this route"));
        let text = page["body"].as_str().unwrap();
        complete.push_str(text);
        match page["next_offset"].as_u64() {
            Some(next) => {
                assert_eq!(next as usize, offset + text.chars().count());
                offset = next as usize;
            }
            None => break,
        }
    }
    assert_eq!(complete, body);
    let batch = read(
        &app,
        "batch_read_materials",
        json!({"ids":[1],"body_limit":16000}),
    )?;
    let card = &batch["items"][0];
    assert_eq!(card["body"], body.chars().take(16000).collect::<String>());
    let mut tail_args = args;
    tail_args["offset"] = card["next_offset"].clone();
    tail_args["limit"] = json!(16000);
    let tail = read(&app, "read_material", tail_args)?;
    assert_eq!(
        tail["body"],
        body.chars().skip(16000).take(16000).collect::<String>()
    );
    assert_eq!(app.conn()?.total_changes(), before);
    Ok(())
}

#[test]
fn batch_keeps_duplicates_and_caps_serialized_bytes() -> Result<()> {
    let (_dir, app) = sample()?;
    let batch = read(&app, "batch_read_materials", json!({"ids":[3,1,1,4,12345]}))?;
    assert_eq!(ids(&batch["items"]), json!([3, 1, 1, 4, 12345]));
    assert_eq!(batch["items"][1]["tag_ids"], json!([11, 12]));
    assert_eq!(batch["items"][1], batch["items"][2]);
    assert_eq!(batch["items"][3], json!({"id":4,"unavailable":true}));
    assert!(!batch.to_string().contains("private"));
    app.conn()?
        .execute("UPDATE items SET body=? WHERE id=1", ["🌿".repeat(16001)])?;
    let mut args = json!({"ids":vec![1;10],"body_limit":16000});
    let mut seen = 0;
    loop {
        let page = read(&app, "batch_read_materials", args.clone())?;
        assert!(serde_json::to_vec(&page)?.len() <= 256 * 1024);
        assert_eq!(page["items"][0]["next_offset"], 16000);
        seen += page["items"].as_array().unwrap().len();
        if page["next_offset"].is_null() {
            break;
        }
        assert_eq!(page["next_offset"], seen);
        args["offset"] = page["next_offset"].clone();
    }
    assert_eq!(seen, 10);
    for args in [
        json!({"ids":[]}),
        json!({"ids":[-3]}),
        json!({"ids":vec![1;101]}),
        json!({"ids":[1],"library_id":"wrong"}),
        json!({"ids":[1],"offset":2}),
    ] {
        assert!(read(&app, "batch_read_materials", args).is_err());
    }
    Ok(())
}

fn next_page(previous: &Value, limit: usize) -> Value {
    json!({"id":previous["id"],"full":true,"offset":previous["next_offset"],
        "expected_version":previous["version"],"cursor":previous["next_cursor"],
        "generation":previous["generation"],"limit":limit})
}

#[test]
fn full_read_receipts_bind_every_page_and_live_reference() -> Result<()> {
    let (_dir, app) = sample()?;
    let compact = read(&app, "read_board", json!({"id":2}))?;
    assert_eq!(compact["blocks"][0]["title"], "Gate");
    assert_eq!(compact["blocks"][0]["tag_ids"], json!([11, 12]));
    assert_eq!(compact["links"][0]["label"], "Prerequisite");
    assert_eq!(compact["links"][2]["arrow"], false);
    assert_eq!(compact["blocks"][8]["points"], 2);
    assert!(compact.get("read_token").is_none());
    assert!(!compact.to_string().contains("private"));
    let compact_next = read(&app, "read_board", json!({"id":2,"offset":2,"limit":2}))?;
    assert_eq!(ids(&compact_next["blocks"]), json!(["after", "memo"]));
    assert_eq!(ids(&compact_next["links"]), json!(["hint", "unknown"]));
    assert_eq!(compact_next["next_offset"], 4);
    let compact_last = read(&app, "read_board", json!({"id":2,"offset":8,"limit":2}))?;
    assert_eq!(compact_last["blocks"][0]["points"], 2);
    assert_eq!(compact_last["links"], json!([]));
    assert!(compact_last["next_offset"].is_null());
    let first = read(&app, "read_board", json!({"id":2,"full":true,"limit":2}))?;
    assert_eq!(first["version"], 7);
    assert_eq!(first["scene"]["nodes"][0]["done"], true);
    assert_eq!(first["materials"][0]["tag_ids"], json!([11, 12]));
    assert_eq!(first["materials"][0]["node_id"], "anchor");
    assert!(first.get("read_token").is_none());
    assert_eq!(first["next_offset"], 2);
    let continuation = next_page(&first, 3);
    for (key, bad) in [
        ("expected_version", json!(6)),
        ("generation", json!("different")),
        ("id", json!(1)),
        ("offset", json!(3)),
        ("cursor", json!("wrong")),
        ("cursor", Value::Null),
        ("generation", Value::Null),
        ("expected_version", Value::Null),
        ("full", json!(false)),
    ] {
        let mut args = continuation.clone();
        args[key] = bad;
        assert!(read(&app, "read_board", args).is_err());
    }
    let mut scene = first["scene"].clone();
    let mut last = first.clone();
    while !last["next_offset"].is_null() {
        assert!(last.get("read_token").is_none());
        last = read(&app, "read_board", next_page(&last, 3))?;
        for key in ["nodes", "edges"] {
            scene[key]
                .as_array_mut()
                .unwrap()
                .extend_from_slice(last["scene"][key].as_array().unwrap());
        }
    }
    let token = last["read_token"].as_str().unwrap();
    let db = app.conn()?;
    assert_eq!(scene, BoardEdit::load(&db, 2)?.visible);
    assert_eq!(scene["nodes"][8]["points"], json!([[0, 0], [12, 38]]));
    assert_eq!(scene["edges"][0]["start"], "r");
    assert_eq!(scene["edges"][0]["dashed"], true);
    BoardEdit::load(&db, 2)?.verify_complete(token)?;
    assert!(BoardEdit::load(&db, 1)?.verify_complete(token).is_err());
    assert!(BoardEdit::load(&db, 2)?
        .verify_complete(first["next_cursor"].as_str().unwrap())
        .is_err());
    db.execute("UPDATE items SET title='New title' WHERE id=2", [])?;
    assert!(BoardEdit::load(&db, 2)?.verify_complete(token).is_err());
    drop(db);
    assert!(read(&app, "read_board", continuation).is_err());
    let fresh = read(&app, "read_board", json!({"id":2,"full":true}))?;
    let db = app.conn()?;
    db.execute("UPDATE boards SET version=version+1 WHERE id=2", [])?;
    assert!(BoardEdit::load(&db, 2)?
        .verify_complete(fresh["read_token"].as_str().unwrap())
        .is_err());
    Ok(())
}

#[test]
fn unavailable_targets_are_opaque_and_round_trip_without_guessing_ids() -> Result<()> {
    let (_dir, app) = sample()?;
    let full = read(&app, "read_board", json!({"id":2,"full":true}))?;
    assert!(!full.to_string().contains("private"));
    let scene = &full["scene"];
    assert_eq!(
        scene["pins"],
        json!([{"tag":11},{"tag":12,"color":"#fedcba"}])
    );
    assert_eq!(scene["nodes"][1]["tagIds"], json!([11]));
    assert_eq!(scene["edges"][0]["tagIds"], json!([11]));
    assert_eq!(scene["nodes"][4]["unavailable"], true);
    assert_eq!(scene["nodes"][5]["link_unavailable"], true);
    for index in [4, 5] {
        for key in ["item", "done", "tone", "link", "text", "tagIds"] {
            assert!(scene["nodes"][index].get(key).is_none());
        }
    }

    let db = app.conn()?;
    let mut edited = scene.clone();
    edited["nodes"][3]["text"] = json!("Revised note");
    edited["nodes"][4]["x"] = json!(0.0);
    BoardEdit::load(&db, 2)?.restore_protected(&mut edited)?;
    let mut expected = board::load(&db, 2)?["scene"].clone();
    expected["nodes"][3]["text"] = json!("Revised note");
    assert_eq!(edited, expected);
    assert_eq!(edited["nodes"][4]["done"], true);

    let mut missing = scene.clone();
    missing["nodes"].as_array_mut().unwrap().remove(5);
    assert!(BoardEdit::load(&db, 2)?
        .restore_protected(&mut missing)
        .is_err());
    let mut guessed = scene.clone();
    guessed["nodes"][4]["item"] = json!(4);
    assert!(BoardEdit::load(&db, 2)?
        .restore_protected(&mut guessed)
        .is_err());
    let mut guessed = scene.clone();
    guessed["nodes"][1]["tagIds"] = json!([11, 99]);
    assert!(BoardEdit::load(&db, 2)?
        .restore_protected(&mut guessed)
        .is_err());

    let snapshot = board_snapshot(&db, 2, None)?;
    let nodes = &snapshot["scene"]["nodes"];
    assert_eq!(snapshot["generation"], generation(&db)?);
    assert!(!snapshot.to_string().contains("private"));
    assert_eq!(nodes[4]["unavailable"], true);
    assert!(nodes[4].get("item").is_none());
    assert_eq!(nodes[5]["link_unavailable"], true);
    assert_eq!(nodes[6]["link_title"], "First");
    assert!(nodes[6].get("node_missing").is_none());
    assert_eq!(nodes[7]["node_missing"], true);
    assert_eq!(
        nodes[0]["preview"],
        "Тёплый 🌿 [source](https://example.org)"
    );
    assert_eq!(nodes[0]["material_kind"], "note");
    assert_eq!(nodes[0]["done"], true);
    assert_eq!(snapshot["scene"]["pins"][0]["color"], "#123456");
    assert_eq!(snapshot["scene"]["pins"][1]["color"], "#fedcba");
    let world = board_snapshot(&db, 2, Some(11))?;
    let hidden = world["scene"]["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|node| node["id"] == "secret")
        .unwrap();
    assert_eq!(hidden["unavailable"], true);
    assert_eq!(hidden["direction_ids"], json!([11]));
    assert!(hidden.get("tagIds").is_none());
    assert!(hidden.get("item").is_none());
    let filtered = board_snapshot(&db, 2, Some(12))?;
    assert_eq!(filtered["scene"]["pins"][0]["number"], 2);
    assert_eq!(
        ids(&filtered["scene"]["nodes"]),
        json!(["anchor", "after", "memo"])
    );
    assert_eq!(ids(&filtered["scene"]["edges"]), json!(["last", "hint"]));
    for tag in [0, 13, 99] {
        assert!(board_snapshot(&db, 2, Some(tag)).is_err());
    }
    Ok(())
}

#[test]
fn directions_keep_explicit_endpoints_without_expanding_their_branches() -> Result<()> {
    let mut graph = json!({
        "pins":[{"tag":11},{"tag":12}],
        "nodes":[
            {"id":"start","kind":"note","common":true,"tagIds":[12]},
            {"id":"shared","kind":"card","tag_ids":[11,12]},
            {"id":"world","kind":"card","tag_ids":[11]},
            {"id":"code","kind":"card","tag_ids":[11],"tagIds":[12]},
            {"id":"extra","kind":"card","tag_ids":[12]},
            {"id":"isolated","kind":"card","tag_ids":[11],"tagIds":[13]},
            {"id":"plain","kind":"note"},
            {"id":"ambiguous","kind":"note"},{"id":"link","kind":"note","link":{"board":1}},
            {"id":"single","kind":"note"}],
        "edges":[
            {"id":"enter","from":"start","to":"shared"},
            {"id":"go","from":"shared","to":"world"},
            {"id":"force","from":"world","to":"code","tagIds":[11]},
            {"id":"away","from":"code","to":"extra"},
            {"id":"implicit","from":"shared","to":"code"},
            {"id":"memo","from":"shared","to":"plain"},
            {"id":"a","from":"world","to":"ambiguous"},
            {"id":"b","from":"shared","to":"ambiguous"},
            {"id":"remote","from":"world","to":"link"},
            {"id":"hidden","from":"shared","to":"world","tagIds":[13]},
            {"id":"attach","from":"single","to":"code"}]
    });
    let mut overview = graph.clone();
    direction::project(&mut overview, None)?;
    assert_eq!(overview["nodes"][1]["direction_ids"], json!([11, 12]));
    assert_eq!(overview["nodes"][3]["direction_ids"], json!([11, 12]));
    assert_eq!(overview["nodes"][5]["direction_ids"], json!([]));
    assert_eq!(overview["edges"][4]["direction_ids"], json!([12]));
    direction::project(&mut graph, Some(11))?;
    assert_eq!(
        ids(&graph["nodes"]),
        json!(["start", "shared", "world", "code", "plain"])
    );
    assert_eq!(
        ids(&graph["edges"]),
        json!(["enter", "go", "force", "memo"])
    );

    let mut many = json!({"pins":(1..=128).map(|id|json!({"tag":id})).collect::<Vec<_>>(),
        "nodes":[{"id":"final","tagIds":[128]}],"edges":[]});
    direction::project(&mut many, Some(128))?;
    assert_eq!(many["nodes"][0]["direction_ids"], json!([128]));
    Ok(())
}

#[test]
fn full_pages_preserve_large_unicode_notes_and_trailing_edges() -> Result<()> {
    let dir = tempdir()?;
    let app = Library::open(dir.path().into())?;
    let note = "見本🌿".repeat(6000);
    let nodes: Vec<_> = (0..35)
        .map(|i| json!({"id":format!("n{i}"),"kind":"note","text":note}))
        .collect();
    let edges: Vec<_> = (0..90)
        .map(|i| json!({"id":format!("e{i}"),"from":"n1","to":"n2","text":"詳細"}))
        .collect();
    {
        let db = app.conn()?;
        add_board(&db, 1, "Large", json!({"nodes":nodes,"edges":edges}))?;
        add_board(&db, 2, "Empty", json!({"nodes":[],"edges":[]}))?;
    }
    let empty = read(&app, "read_board", json!({"id":2,"full":true}))?;
    assert!(empty["read_token"].is_string());
    let mut page = read(&app, "read_board", json!({"id":1,"full":true,"limit":100}))?;
    assert!(page["next_offset"].as_u64().unwrap() < 35);
    let mut count = 0;
    let mut edge_count = 0;
    loop {
        for node in page["scene"]["nodes"].as_array().unwrap() {
            assert_eq!(node["text"], note);
            assert_eq!(node["id"], format!("n{count}"));
            count += 1;
        }
        for edge in page["scene"]["edges"].as_array().unwrap() {
            assert_eq!(edge["id"], format!("e{edge_count}"));
            edge_count += 1;
        }
        if page["next_offset"].is_null() {
            break;
        }
        page = read(&app, "read_board", next_page(&page, 25))?;
    }
    assert_eq!((count, edge_count), (35, 90));
    assert!(page["read_token"].is_string());
    assert!(page["scene"]["nodes"].as_array().unwrap().is_empty());
    Ok(())
}

#[test]
fn generation_and_visibility_changes_invalidate_an_in_progress_transfer() -> Result<()> {
    let (_dir, app) = sample()?;
    let page = read(&app, "read_board", json!({"id":2,"full":true,"limit":1}))?;
    let continuation = next_page(&page, 10);
    // A restore can reuse every integer ID. Check the opaque library ID
    // independently of the board and material versions.
    app.conn()?.execute(
        "INSERT OR REPLACE INTO library_info VALUES(2,'new-library')",
        [],
    )?;
    assert!(read(&app, "read_board", continuation).is_err());
    assert!(read(
        &app,
        "read_material",
        json!({"id":1,"library_id":page["library_id"]})
    )
    .is_err());

    let fresh = read(&app, "read_board", json!({"id":2,"full":true,"limit":1}))?;
    app.conn()?
        .execute("UPDATE tags SET trashed=1 WHERE id=11", [])?;
    assert!(read(&app, "read_board", next_page(&fresh, 10)).is_err());
    let current = read(&app, "read_board", json!({"id":2,"full":true}))?;
    assert_eq!(
        current["scene"]["pins"],
        json!([{"tag":12,"color":"#fedcba"}])
    );
    assert_eq!(current["materials"][0]["tag_ids"], json!([12]));
    let db = app.conn()?;
    assert!(check_version(&db, "board", 7, Some(123))
        .unwrap_err()
        .downcast_ref::<crate::store::Conflict>()
        .is_none());
    Ok(())
}

#[test]
fn revoking_access_between_pages_denies_the_remaining_read() -> Result<()> {
    let (_dir, app) = sample()?;
    let first = read(&app, "read_board", json!({"id":2,"full":true,"limit":1}))?;
    assert!(first["next_cursor"].is_string());
    let next = next_page(&first, 50);
    // The parsed action outlives the capability used to start the read.
    let action = Action::parse("read_board", next)?;
    app.execute(serde_json::from_value(json!({"op":"agentAccess","id":0}))?)?;
    let error = execute_with_access(&app, action, Access::Full).unwrap_err();
    assert_eq!(crate::agents::error(&error)["code"], "access_denied");
    Ok(())
}

#[test]
fn zip_restore_reusing_the_same_ids_and_versions_rejects_old_receipts() -> Result<()> {
    let dir = tempdir()?;
    let app = Library::open(dir.path().into())?;
    app.execute(serde_json::from_value(
        json!({"op":"add","items":[{"body":"Original"}]}),
    )?)?;
    app.execute(serde_json::from_value(
        json!({"op":"saveBoard","name":"Board","scene":{
            "nodes":[{"id":"a","kind":"card","item":1,"w":236,"h":202},
                {"id":"b","kind":"note","text":"Follow","w":236,"h":202}],
            "edges":[{"id":"ab","from":"a","to":"b"}]
        }}),
    )?)?;
    let first = read(&app, "read_board", json!({"id":1,"full":true,"limit":1}))?;
    let full = read(&app, "read_board", json!({"id":1,"full":true}))?;
    let zip = crate::backup::backup(app.clone())?;
    app.conn()?
        .execute_batch("DELETE FROM boards; DELETE FROM items;")?;
    assert_eq!(crate::backup::restore(app.clone(), zip.reopen()?)?, 1);
    let restored = read(&app, "read_board", json!({"id":1,"full":true}))?;
    assert_eq!(restored["scene"], full["scene"]);
    assert_eq!(restored["version"], full["version"]);
    assert_ne!(restored["generation"], full["generation"]);
    assert_ne!(restored["read_token"], full["read_token"]);
    let mut next = next_page(&first, 50);
    assert!(read(&app, "read_board", next.clone()).is_err());
    next["generation"] = restored["generation"].clone();
    assert!(read(&app, "read_board", next).is_err());
    assert!(read(
        &app,
        "read_material",
        json!({"id":1,"board_id":1,"node_id":"a",
        "library_id":first["library_id"]})
    )
    .is_err());
    let db = app.conn()?;
    assert!(BoardEdit::load(&db, 1)?
        .verify_complete(full["read_token"].as_str().unwrap())
        .is_err());
    BoardEdit::load(&db, 1)?.verify_complete(restored["read_token"].as_str().unwrap())?;
    Ok(())
}
