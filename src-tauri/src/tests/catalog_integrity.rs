use super::{add, call, json, open, snapshot, Library, Result, Shared, Value};
use crate::store::entity_version;

fn version(db: &Shared, kind: &str, id: i64) -> Result<i64> {
    entity_version(&*db.conn()?, kind, id)
}

#[test]
fn material_edits_and_tag_replacements_share_one_commit_and_one_delta() -> Result<()> {
    let (dir, db) = open();
    let generation = snapshot(&db)["identity"].clone();
    call(
        &db,
        json!({"op":"add","generation":generation,"items":[
        {"title":"First","body":"Original","tag_names":["Light"]},
        {"title":"Second","body":"Other","tag_names":["Light"]}]}),
    )?;
    let before = call(&db, json!({"op":"state","incremental":true}))?;
    assert_eq!(before["itemTags"], json!([[1, 1], [2, 1]]));
    let updated = before["items"][1]["updated"].as_i64().unwrap();
    let v = version(&db, "material", 1)?;
    let t = version(&db, "tag", 1)?;
    let mut edit = json!({"op":"edit","id":1,"title":"Changed","body":"A new note","version":updated-1,
                        "mode":"replace","tag_names":["Shadow"],"previous_tag_ids":[1],"generation":generation});
    // A conflicting edit cannot create orphan names, change versions or
    // leave a dirty row in the incremental feed.
    assert!(call(&db, edit.clone()).is_err());
    assert_eq!(version(&db, "material", 1)?, v);
    assert_eq!(version(&db, "tag", 1)?, t);
    assert_eq!(call(&db, json!({"op":"state","incremental":true}))?, before);
    edit["version"] = json!(updated);
    call(&db, edit.clone())?;
    let delta = call(
        &db,
        json!({"op":"state","incremental":true,"instance":before["instance"],"since":before["rev"]}),
    )?;
    assert_eq!(
        delta["rev"].as_u64().unwrap(),
        before["rev"].as_u64().unwrap() + 1
    );
    assert_eq!(delta["delta"], true);
    assert_eq!(delta["items"].as_array().unwrap().len(), 1);
    assert_eq!(delta["items"][0]["body"], "A new note");
    assert_eq!(delta["itemTags"], json!([[1, 2]]));
    let changed = version(&db, "material", 1)?;
    assert!(changed > v);
    assert!(version(&db, "tag", 1)? > t);
    // A tag-only peer change leaves updated untouched. The previous tag IDs
    // still protect the assignment.
    edit["version"] = delta["items"][0]["updated"].clone();
    edit["body"] = json!("Clobbered");
    assert!(call(&db, edit).is_err());
    assert_eq!(version(&db, "material", 1)?, changed);
    let unchanged = call(
        &db,
        json!({"op":"state","incremental":true,"instance":before["instance"],"since":delta["rev"]}),
    )?;
    assert_eq!(unchanged, json!({"rev":delta["rev"]}));
    drop(db);
    let again = Library::open(dir.path().into())?;
    assert_eq!(version(&again, "material", 1)?, changed);
    assert_eq!(snapshot(&again)["items"][1]["body"], "A new note");
    Ok(())
}

#[test]
fn body_previews_are_negotiated_and_never_accepted_as_complete_text() -> Result<()> {
    let (_dir, db) = open();
    let prefix = "☀".repeat(2047) + "🪐";
    let tail = "Искать здесь";
    let body = format!("{prefix}{tail}");
    add(
        &db,
        json!([{"title":"Long","body":body},{"title":"Exact","body":prefix}]),
    )?;
    let complete = snapshot(&db);
    let generation = &complete["identity"];
    let version = &complete["items"][1]["updated"];
    let bytes = db.catalog_bytes(&serde_json::from_value(
        json!({"op":"state","incremental":true,"itemRows":1,"bodyPreview":2}),
    )?)?;
    let ui: Value = serde_json::from_slice(&bytes)?;
    assert_eq!(ui["bodyPreview"], 2);
    let excerpt = "☀".repeat(1024);
    assert_eq!(ui["items"][0][5], prefix);
    assert_eq!(
        ui["items"][1][5],
        json!({"preview":excerpt,"bytes":body.len()})
    );
    let unknown = call(
        &db,
        json!({"op":"state","incremental":true,"bodyPreview":1}),
    )?;
    assert!(unknown.get("bodyPreview").is_none());
    assert_eq!(unknown["items"][1]["body"], body);
    assert_eq!(db.archive_snapshot()?["items"][1]["body"], body);
    assert_eq!(complete["items"][1]["body"], body);
    let read = json!({"op":"cardBody","id":1,"generation":generation,"version":version});
    assert_eq!(call(&db, read.clone())?["body"], body);
    for invalid in [json!(""), json!("different")] {
        let mut wrong = read.clone();
        wrong["generation"] = invalid;
        assert!(call(&db, wrong).is_err());
    }
    call(
        &db,
        json!({"op":"edit","id":1,"title":"Long","body":format!("{body} changed"),"version":version,"generation":generation}),
    )?;
    assert!(call(&db, read).is_err());
    let delta = call(
        &db,
        json!({"op":"state","incremental":true,"bodyPreview":2,"instance":ui["instance"],"since":ui["rev"]}),
    )?;
    assert_eq!(
        delta["items"][0]["body"],
        json!({"preview":excerpt,"bytes":body.len()+8})
    );
    let read = json!({"op":"cardBody","id":1,"generation":generation,"version":delta["items"][0]["updated"]});
    call(&db, json!({"op":"trash","ids":[1],"trashed":true}))?;
    assert!(call(&db, read.clone()).is_err());
    let mut trash = read;
    trash["trashed"] = json!(true);
    assert_eq!(call(&db, trash)?["body"], format!("{body} changed"));
    Ok(())
}

#[test]
fn mixed_capture_does_not_assign_batch_tags_to_duplicate_urls() -> Result<()> {
    let (_dir, db) = open();
    let generation = snapshot(&db)["identity"].clone();
    call(&db, json!({"op":"previews","done":false}))?;
    let url = "https://example.invalid/duplicate";
    add(&db, json!([{"url":url,"body":"Keep"}]))?;
    let original = version(&db, "material", 1)?;
    let result = call(
        &db,
        json!({"op":"add","generation":generation,"tag_names":["Shared"],"items":[
      {"url":url,"tag_names":["Ignored"]},
      {"body":"New","tag_names":["Single"]}]}),
    )?;
    assert_eq!(result["duplicates"], json!([1]));
    assert_eq!(result["ids"], json!([2]));
    let after = snapshot(&db);
    assert_eq!(after["items"][1]["body"], "Keep");
    assert_eq!(after["tags"].as_array().unwrap().len(), 2);
    assert_eq!(after["itemTags"], json!([[2, 1], [2, 2]]));
    assert_eq!(version(&db, "material", 1)?, original);
    let bad = json!({"op":"add","generation":generation,"items":[{"body":"Bad","tag_names":["Rollback"]},{"body":"Bad","tag_ids":[99999]}]});
    assert!(call(&db, bad).is_err());
    assert_eq!(snapshot(&db), after);
    // Browser capture may append a selected passage to a duplicate. This
    // must not silently replace the existing card's tags.
    add(
        &db,
        json!([{"url":url,"body":"A quote","tag_names":["Ignored"]}]),
    )?;
    let quoted = snapshot(&db);
    assert_eq!(quoted["items"][1]["body"], "Keep\n\nA quote");
    assert_eq!(quoted["itemTags"], after["itemTags"]);
    assert_eq!(quoted["tags"], after["tags"]);
    Ok(())
}
