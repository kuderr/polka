use super::*;
use crate::store::{generation, Library, Request, Shared};
use std::collections::HashSet;

fn open() -> Result<(tempfile::TempDir, Shared)> {
    let dir = tempfile::tempdir()?;
    let app = Library::open(dir.path().into())?;
    Ok((dir, app))
}
fn run(app: &Shared, cap: Access, name: &str, args: Value) -> Result<Value> {
    execute_with_access(app, Action::parse(name, args)?, cap)
}
fn owner(app: &Shared, level: i64) -> Result<()> {
    app.execute(Request {
        op: "agentAccess".into(),
        id: level,
        ..Default::default()
    })?;
    Ok(())
}
fn identity(app: &Shared) -> Result<String> {
    generation(&*app.conn()?)
}

#[test]
fn legacy_flags_and_new_flags_never_promote_access_by_accident() {
    let parse = |flags: &[&str]| Access::parse(flags.iter().map(|s| s.to_string()));
    assert_eq!(parse(&[]).unwrap(), Access::Add);
    assert_eq!(parse(&["--read-only"]).unwrap(), Access::Read);
    assert_eq!(parse(&["--access=read_only"]).unwrap(), Access::Read);
    assert_eq!(
        parse(&["--read-only", "--access", "full"]).unwrap(),
        Access::Read
    );
    assert_eq!(
        parse(&["--access", "full", "--read-only"]).unwrap(),
        Access::Read
    );
    for level in [Access::Read, Access::Add, Access::Write, Access::Full] {
        assert_eq!(parse(&["--access", level.name()]).unwrap(), level);
    }
    for value in [
        vec!["--access"],
        vec!["--access", "unknown"],
        vec!["--access=full", "--access=read"],
        vec!["--settings"],
    ] {
        assert!(parse(&value).is_err());
    }
}

#[test]
fn registry_and_wire_envelope_are_strict() {
    let mut names = HashSet::new();
    for spec in COMMANDS.iter() {
        let tool = &spec.tool;
        assert!(names.insert(tool.name.as_ref()));
        assert_eq!(
            tool.input_schema.get("type"),
            Some(&json!("object")),
            "{}",
            tool.name
        );
        assert_eq!(
            tool.input_schema.get("additionalProperties"),
            Some(&json!(false)),
            "{}",
            tool.name
        );
        assert_eq!(
            tool.annotations.as_ref().unwrap().read_only_hint,
            Some(spec.access == Access::Read)
        );
        if spec.access > Access::Read {
            assert!(
                tool.input_schema["properties"].get("dry_run").is_some(),
                "{}",
                tool.name
            );
        }
        if spec.access > Access::Add {
            assert!(
                tool.input_schema["required"]
                    .as_array()
                    .unwrap()
                    .contains(&json!("generation")),
                "{}",
                tool.name
            );
        }
        assert!(
            Action::parse(&tool.name, json!({"op":"erase","access":"full"})).is_err(),
            "{}",
            tool.name
        );
    }
    for (level, count) in [
        (Access::Read, 11),
        (Access::Add, 17),
        (Access::Write, 28),
        (Access::Full, 36),
    ] {
        assert_eq!(COMMANDS.iter().filter(|d| d.access <= level).count(), count);
    }
    for rejected in [
        json!({"tool":"purge","arguments":{"id":1}}),
        json!({"tool":"library_overview","access":"full"}),
        json!({"tool":"capture","arguments":{"items":[{"url":"https://example.org","screenshot":"secret"}]}}),
        json!({"tool":"add_materials","arguments":{"items":[{"body":"a"}],"agent":false}}),
        json!({"tool":"create_board","arguments":{"name":"x","blocks":[{"id":"a","text":"ok","link":{"board":1,"path":"x"}}]}}),
        json!({"tool":"delete_materials","arguments":{"items":[{"id":1}],"generation":"x"}}),
    ] {
        assert!(serde_json::from_value::<Action>(rejected).is_err());
    }
    let old: Action =
        serde_json::from_value(json!({"tool":"capture","arguments":{"items":[{"body":"text"}]}}))
            .unwrap();
    assert_eq!(old.access(), Access::Add);
    assert_eq!(old.name(), "add_materials");
}

#[test]
fn session_tokens_are_scoped_revocable_and_generated_only_when_enabled() -> Result<()> {
    let (dir, app) = open()?;
    announce(&app, "127.0.0.1:12345".parse()?)?;
    let path = dir.path().join("polka-mcp.session");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(path.metadata()?.permissions().mode() & 0o077, 0);
    }
    let ticket = || -> Result<Value> { Ok(serde_json::from_slice(&std::fs::read(&path)?)?) };
    let old = ticket()?;
    assert_eq!(
        authenticate(&app, old["read"].as_str().unwrap()),
        Some(Access::Read)
    );
    assert_eq!(
        authenticate(&app, old["token"].as_str().unwrap()),
        Some(Access::Add)
    );
    assert!(old.get("read_write").is_none() && old.get("full").is_none());
    for key in [&app.key, &app.clip] {
        assert!(authenticate(&app, key).is_none());
    }
    owner(&app, 4)?;
    let elevated = ticket()?;
    let edit = elevated["read_write"].as_str().unwrap();
    let full = elevated["full"].as_str().unwrap();
    assert_eq!(authenticate(&app, edit), Some(Access::Write));
    assert_eq!(authenticate(&app, full), Some(Access::Full));
    let args = json!({"id":1,"generation":identity(&app)?,"expected_version":1});
    for cap in [Access::Read, Access::Add, Access::Write] {
        let err = run(&app, cap, "delete_board", args.clone()).unwrap_err();
        assert_eq!(error(&err)["code"], "access_denied");
    }
    owner(&app, 1)?;
    assert!(authenticate(&app, edit).is_none() && authenticate(&app, full).is_none());
    assert_eq!(
        run(&app, Access::Full, "library_overview", json!({}))?["access"],
        "read"
    );
    owner(&app, 0)?;
    let err = run(&app, Access::Full, "library_overview", json!({})).unwrap_err();
    assert_eq!(error(&err)["code"], "access_denied");
    owner(&app, 4)?;
    assert!(authenticate(&app, full).is_none());
    assert_eq!(
        run(&app, Access::Add, "library_overview", json!({}))?["access"],
        "read_add"
    );
    Ok(())
}

#[test]
fn preview_and_retry_do_not_write_twice_or_notify_twice() -> Result<()> {
    let (_dir, app) = open()?;
    let generation = identity(&app)?;
    let args = json!({"generation":generation,"request_id":"new-note-42","items":[
        {"body":"private synthetic note"},{"url":"https://example.org/one","title":"Synthetic"}
    ]});
    let token = app.sync_token();
    let changes = app.conn()?.total_changes();
    let mut preview = args.clone();
    preview["dry_run"] = json!(true);
    let result = run(&app, Access::Add, "add_materials", preview)?;
    assert_eq!(result["dry_run"], true);
    assert_eq!(result["count"], 2);
    assert_eq!(app.conn()?.total_changes(), changes);
    assert_eq!(app.sync_token(), token);
    let counts = || -> Result<(i64, i64)> {
        Ok(app.conn()?.query_row(
            "SELECT (SELECT COUNT(*) FROM items),(SELECT COUNT(*) FROM agent_receipts)",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?)
    };
    assert_eq!(counts()?, (0, 0));
    let out = run(&app, Access::Add, "add_materials", args.clone())?;
    assert_eq!(out["changed"], true);
    assert_eq!(counts()?, (2, 1));
    let after = app.sync_token();
    assert_eq!(after.1, token.1 + 1);
    let again = run(&app, Access::Add, "add_materials", args.clone())?;
    assert_eq!(again["replayed"], true);
    assert_eq!(again["ordered"], out["ordered"]);
    assert_eq!(app.sync_token(), after);
    assert_eq!(counts()?, (2, 1));
    let receipt: String = app.conn()?.query_row(
        "SELECT request_key||digest||result FROM agent_receipts",
        [],
        |r| r.get(0),
    )?;
    for text in ["new-note-42", "private", "example.org", "Synthetic"] {
        assert!(!receipt.contains(text));
    }
    let mut changed = args.clone();
    changed["items"][0]["body"] = json!("different");
    assert!(run(&app, Access::Add, "add_materials", changed.clone()).is_err());
    changed["dry_run"] = json!(true);
    assert!(run(&app, Access::Add, "add_materials", changed).is_err());
    let mut preview = args.clone();
    preview["dry_run"] = json!(true);
    let replayed = run(&app, Access::Add, "add_materials", preview)?;
    assert_eq!(replayed["replayed"], true);
    assert_eq!(replayed["dry_run"], true);
    let mut wrong = args.clone();
    wrong["generation"] = json!("foreign");
    assert_eq!(
        error(&run(&app, Access::Full, "add_materials", wrong).unwrap_err())["code"],
        "conflict"
    );
    owner(&app, 1)?;
    assert_eq!(
        error(&run(&app, Access::Full, "add_materials", args).unwrap_err())["code"],
        "access_denied"
    );
    assert_eq!(counts()?, (2, 1));
    Ok(())
}

#[test]
fn retry_of_a_duplicate_creation_survives_later_user_edits() -> Result<()> {
    let (_dir, app) = open()?;
    owner(&app, 4)?;
    let generation = identity(&app)?;
    let create = json!({"generation":generation,"name":"Topic"});
    let original = run(&app, Access::Add, "create_tag", create.clone())?;
    let mut args = create;
    args["request_id"] = json!("duplicate-tag");
    let before = app.sync_token();
    let first = run(&app, Access::Add, "create_tag", args.clone())?;
    assert_eq!(first["changed"], false);
    assert_eq!(first["id"], original["id"]);
    assert_eq!(app.sync_token(), before);
    run(
        &app,
        Access::Write,
        "update_tag",
        json!({
            "generation":generation,"id":original["id"],"expected_version":original["version"],"name":"Edited"
        }),
    )?;
    let after = app.sync_token();
    let replay = run(&app, Access::Add, "create_tag", args.clone())?;
    assert_eq!(replay["id"], original["id"]);
    assert_eq!(replay["replayed"], true);
    args["name"] = json!("Different");
    assert!(run(&app, Access::Add, "create_tag", args).is_err());
    assert_eq!(app.sync_token(), after);

    let mut request =
        json!({"generation":generation,"items":[{"url":"https://example.org/duplicate"}]});
    let original = run(&app, Access::Add, "add_materials", request.clone())?;
    let id = &original["ids"][0];
    request["request_id"] = json!("duplicate-url");
    let before = app.sync_token();
    let first = run(&app, Access::Add, "add_materials", request.clone())?;
    assert_eq!(first["changed"], false);
    assert_eq!(first["duplicates"], json!([id]));
    assert_eq!(app.sync_token(), before);
    let card = run(&app, Access::Read, "read_material", json!({"id":id}))?;
    run(
        &app,
        Access::Full,
        "delete_materials",
        json!({
            "generation":generation, "items":[{"id":id,"expected_version":card["version"]}]
        }),
    )?;
    let after = app.sync_token();
    let replay = run(&app, Access::Add, "add_materials", request)?;
    assert_eq!(replay["replayed"], true);
    assert_eq!(replay["duplicates"], first["duplicates"]);
    assert_eq!(replay["ordered"], first["ordered"]);
    assert_eq!(app.sync_token(), after);
    Ok(())
}

#[test]
fn newly_supported_cross_references_require_generation() -> Result<()> {
    let (_dir, app) = open()?;
    let generation = identity(&app)?;
    let tag = run(
        &app,
        Access::Add,
        "create_tag",
        json!({"generation":generation,"name":"Topic"}),
    )?["id"]
        .clone();
    let board = run(
        &app,
        Access::Add,
        "create_board",
        json!({
            "name":"Legacy","blocks":[{"id":"a","text":"Legacy"}]
        }),
    )?["id"]
        .clone();
    let before = app.sync_token();
    for (name, mut args) in [
        (
            "add_materials",
            json!({"tag_ids":[tag],"items":[{"body":"Example"}]}),
        ),
        (
            "add_materials",
            json!({"items":[{"body":"Example","tag_ids":[tag]}]}),
        ),
        (
            "create_board",
            json!({"name":"Other","blocks":[{"id":"a","text":"Other"}],"pins":[{"tag":tag}]}),
        ),
        (
            "create_board",
            json!({"name":"Linked","blocks":[{"id":"a","text":"Link","link":{"board":board}}]}),
        ),
    ] {
        let err = run(&app, Access::Add, name, args.clone()).unwrap_err();
        let expected = if name == "create_board" {
            "Библиотека изменилась"
        } else {
            "идентификатор библиотеки"
        };
        assert!(err.to_string().contains(expected), "{err}");
        args["generation"] = json!(generation);
        args["dry_run"] = json!(true);
        assert_eq!(run(&app, Access::Add, name, args)?["changed"], true);
        assert_eq!(app.sync_token(), before);
    }
    Ok(())
}

#[test]
fn legacy_add_guards_generation_list_versions_and_duplicate_tags() -> Result<()> {
    let (_dir, app) = open()?;
    let generation = identity(&app)?;
    let tag = run(
        &app,
        Access::Add,
        "create_tag",
        json!({"generation":generation,"name":"Topic"}),
    )?["id"]
        .clone();
    let first = run(
        &app,
        Access::Add,
        "add_materials",
        json!({"items":[{"url":"https://example.org/a","body":"original"}]}),
    )?;
    let id = first["ids"][0].clone();
    let token = app.sync_token();
    let dup = run(
        &app,
        Access::Add,
        "add_materials",
        json!({
            "generation":generation,"tag_ids":[tag],"items":[{"url":"https://example.org/a","body":"new","tag_ids":[tag]}]
        }),
    )?;
    assert_eq!(dup["changed"], false);
    assert_eq!(dup["duplicates"], json!([id]));
    let live = run(&app, Access::Read, "read_material", json!({"id":id}))?;
    assert_eq!(live["body"], "original");
    assert_eq!(live["tag_ids"], json!([]));
    assert_eq!(app.sync_token(), token);
    let args = json!({"generation":generation,"plan":1,"items":[id],"expected_version":1});
    let applied = run(&app, Access::Add, "append_to_list", args.clone())?;
    assert_eq!(applied["added_steps"], json!([id]));
    let stale = error(&run(&app, Access::Add, "append_to_list", args).unwrap_err());
    assert_eq!(stale["code"], "conflict");
    assert_eq!(stale["kind"], "study_list");
    assert_eq!(stale["current_version"], applied["version"]);
    let after = app.sync_token();
    let no_change = run(
        &app,
        Access::Add,
        "append_to_list",
        json!({"plan":1,"items":[id]}),
    )?;
    assert_eq!(no_change["changed"], false);
    assert_eq!(no_change["added_steps"], json!([]));
    assert_eq!(app.sync_token(), after);
    let partial = json!({"generation":generation,"tag_ids":[tag],"items":[{"body":"ok"},{"url":"file:///x"}]});
    assert!(run(&app, Access::Add, "add_materials", partial).is_err());
    assert_eq!(app.sync_token(), after);
    assert_eq!(
        run(&app, Access::Read, "library_overview", json!({}))?["materials"],
        1
    );
    Ok(())
}

#[test]
fn create_board_preserves_positions_pins_links_and_explicit_ports() -> Result<()> {
    let (_dir, app) = open()?;
    let generation = identity(&app)?;
    let tag = run(
        &app,
        Access::Add,
        "create_tag",
        json!({"generation":generation,"name":"Direction"}),
    )?["id"]
        .clone();
    let other = run(
        &app,
        Access::Add,
        "create_board",
        json!({"name":"Other","blocks":[{"id":"landing","text":"Here"}]}),
    )?["id"]
        .clone();
    let args = json!({"name":"Example","generation":generation,
        "blocks":[{"id":"intro","text":"Goal","kind":"text","x":-420,"y":50,"common":true},
                  {"id":"next","text":"Explain","link":{"board":other,"node":"landing"},"tag_ids":[tag]}],
        "links":[{"id":"edge","from":"intro","to":"next","label":"Explore","start":"r","tone":"green","dashed":true,"tag_ids":[tag]}],
        "pins":[{"tag":tag,"color":"#010203"}]});
    let before = app.sync_token();
    let mut proposed = args.clone();
    proposed["validate"] = json!(true);
    assert!(run(&app, Access::Add, "create_board", proposed.clone()).is_err());
    proposed["dry_run"] = json!(true);
    let preview = run(&app, Access::Add, "create_board", proposed)?;
    assert_eq!(preview["validation"]["node_count"], 2);
    assert_eq!(preview["diff"]["nodes"]["added"], json!(["intro", "next"]));
    assert_eq!(preview["diff"]["edges"]["added"], json!(["edge"]));
    assert_eq!(app.sync_token(), before);
    let out = run(&app, Access::Add, "create_board", args)?;
    let page = run(
        &app,
        Access::Read,
        "read_board",
        json!({"id":out["id"],"full":true}),
    )?;
    let scene = &page["scene"];
    assert_eq!(scene["nodes"][0]["x"].as_f64(), Some(-420.0));
    assert_eq!(scene["nodes"][0]["y"].as_f64(), Some(50.0));
    assert_eq!(scene["nodes"][0]["kind"], "text");
    assert_eq!(scene["nodes"][0]["common"], true);
    assert_eq!(scene["nodes"][1]["link"]["board"], other);
    assert_eq!(scene["nodes"][1]["link"]["node"], "landing");
    assert_eq!(scene["nodes"][1]["tagIds"], json!([tag]));
    assert_eq!(scene["pins"][0]["tag"], tag);
    assert_eq!(scene["edges"][0]["id"], "edge");
    assert_eq!(scene["edges"][0]["start"], "r");
    assert_eq!(scene["edges"][0]["tone"], "green");
    assert_eq!(scene["edges"][0]["dashed"], true);
    owner(&app, 3)?;
    let before = app.sync_token();
    let preview = run(
        &app,
        Access::Write,
        "patch_board",
        json!({
            "id":out["id"],"expected_version":out["version"],"generation":generation,
            "operations":[{"op":"remove_node","id":"next"}],"dry_run":true,"validate":true
        }),
    )?;
    assert_eq!(preview["validation"]["node_count"], 1);
    assert_eq!(preview["validation"]["edge_count"], 0);
    assert_eq!(app.sync_token(), before);
    assert_eq!(
        run(&app, Access::Read, "read_board", json!({"id":out["id"]}))?["block_count"],
        2
    );
    Ok(())
}
