use super::*;

fn copied<'a>(state: &'a Value, key: &str, id: &Value) -> &'a Value {
    rows(state, key)
        .iter()
        .find(|row| row["id"] == *id)
        .unwrap()
}

fn pick(lib: &Shared, source: &Shared, state: &Value, kind: &str, id: i64) -> Result<Value> {
    let confirmation = options(lib, state, kind, id)?;
    let result = restore(lib, state, |name| file(source, name), confirmation, never)?;
    assert_eq!(result["kind"], kind);
    assert!(result.get("checkpoint").is_none());
    Ok(result["id"].clone())
}

#[test]
fn card_copy_never_overwrites_a_new_annotation_or_restarts_previews() -> Result<()> {
    let (_source_dir, source) = graph()?;
    let state = snapshot(&source)?;
    let (_target_dir, target) = library()?;
    rpc(&target, json!({"op":"previews","done":false}))?;
    rpc(
        &target,
        json!({"op":"add","items":[{"url":"https://example.invalid/lesson","body":"Today's words"}]}),
    )?;
    rpc(&target, json!({"op":"createTag","name":"Other"}))?;
    let before = snapshot(&target)?;
    let identity = generation(&*target.conn()?)?;
    let token = target.sync_token();
    let preview = preview(
        &target,
        &state,
        json!({"query":"original caption","kind":"card"}),
    )?;
    assert_eq!(preview["rows"][0]["asNote"], true);
    let id = pick(&target, &source, &state, "card", 2)?;
    let current = snapshot(&target)?;
    let new = copied(&current, "items", &id);
    assert_eq!(new["kind"], "note");
    assert_eq!(
        new["body"],
        "https://example.invalid/lesson\n\nOriginal caption"
    );
    assert_eq!(new["folder"], 0);
    assert_eq!(new["state"], "ready");
    assert_eq!(current["items"][1], before["items"][0]);
    assert_eq!(current["itemTags"], json!([[id, 2]]));
    assert_eq!(generation(&*target.conn()?)?, identity);
    assert_eq!(target.sync_token().0, token.0);
    assert_eq!(target.sync_token().1, token.1 + 1);
    assert!(fs::read_dir(target.root.join("files"))?.next().is_none());

    let id = pick(&target, &source, &state, "card", 1)?;
    let current = snapshot(&target)?;
    let new = copied(&current, "items", &id);
    assert_eq!(new["cover"], hash(b"test thumbnail"));
    assert_eq!(new["originalCover"], hash(b"test original"));
    assert_eq!(fs::read_dir(target.root.join("files"))?.count(), 2);
    let id = pick(&target, &source, &state, "card", 4)?;
    assert_eq!(copied(&snapshot(&target)?, "items", &id)["trashed"], 0);

    let mut queued = state.clone();
    queued["items"][2]["state"] = json!("fetching");
    let (_fresh_dir, fresh) = library()?;
    let id = pick(&fresh, &source, &queued, "card", 2)?;
    let restored = snapshot(&fresh)?;
    assert_eq!(copied(&restored, "items", &id)["kind"], "link");
    assert_eq!(copied(&restored, "items", &id)["state"], "ready");
    let (_copy_dir, copy) = library()?;
    backup::restore(copy.clone(), backup::backup(target.clone())?.reopen()?)?;
    assert_eq!(snapshot(&copy)?, snapshot(&target)?);
    Ok(())
}

#[test]
fn board_copy_remaps_cards_tags_marks_and_self_links_without_changing_the_source() -> Result<()> {
    let (_dir, app) = graph()?;
    let state = snapshot(&app)?;
    rpc(
        &app,
        json!({"op":"edit","id":2,"title":"Changed title",
        "url":"https://example.invalid/lesson","body":"Current"}),
    )?;
    let before = snapshot(&app)?;
    let id = pick(&app, &app, &state, "board", 1)?;
    let now = snapshot(&app)?;
    let board = copied(&now, "boards", &id);
    assert_eq!(board["scope"], 0);
    assert_eq!(
        board["scene"]["nodes"][2]["link"],
        json!({"board":id,"node":"file"})
    );
    assert_eq!(
        board["scene"]["edges"],
        state["boards"][0]["scene"]["edges"]
    );
    assert_eq!(board["scene"]["pins"], state["boards"][0]["scene"]["pins"]);
    let file_id = &board["scene"]["nodes"][0]["item"];
    let link_id = &board["scene"]["nodes"][1]["item"];
    assert_eq!(board["done"], json!([file_id]));
    assert_eq!(
        copied(&now, "items", file_id)["attachment"],
        hash(ATTACHMENT)
    );
    assert_eq!(
        copied(&now, "items", link_id)["body"],
        "https://example.invalid/lesson\n\nOriginal caption"
    );
    assert_eq!(copied(&now, "items", &json!(2))["body"], "Current");
    assert_eq!(&rows(&now, "boards")[..2], rows(&before, "boards"));
    assert_eq!(&rows(&now, "items")[2..], rows(&before, "items"));
    assert_eq!(now["steps"], before["steps"]);
    assert_eq!(now["orders"], before["orders"]);
    assert_eq!(
        crate::board::usages(&*app.conn()?, file_id.as_i64().unwrap())?["boards"],
        json!([id])
    );
    let duplicate = pick(&app, &app, &state, "board", 1)?;
    assert_ne!(
        copied(&snapshot(&app)?, "boards", &duplicate)["name"],
        board["name"]
    );
    let (_round_dir, round) = library()?;
    backup::restore(round.clone(), backup::backup(app.clone())?.reopen()?)?;
    assert_eq!(snapshot(&round)?, snapshot(&app)?);
    Ok(())
}

#[test]
fn external_board_links_must_still_resolve_to_the_original_target() -> Result<()> {
    let (_dir, source) = graph()?;
    let state = snapshot(&source)?;
    let (_target_dir, target) = library()?;
    let before = snapshot(&target)?;
    let rejected = pick(&target, &source, &state, "board", 2).unwrap_err();
    assert_eq!(rejected.to_string(), "references");
    assert_eq!(snapshot(&target)?, before);
    let id = pick(&source, &source, &state, "board", 2)?;
    assert_eq!(
        copied(&snapshot(&source)?, "boards", &id)["scene"]["nodes"][0]["link"],
        json!({"board":1,"node":"file"})
    );
    rpc(
        &source,
        json!({"op":"renameBoard","id":1,"name":"Other version",
        "version":state["boards"][0]["version"]}),
    )?;
    assert_eq!(
        pick(&source, &source, &state, "board", 2)
            .unwrap_err()
            .to_string(),
        "references"
    );
    Ok(())
}

#[test]
fn preview_paginates_searches_full_text_and_distinguishes_changes_from_removals() -> Result<()> {
    let (_dir, app) = library()?;
    let items: Vec<_> = (0..51)
        .map(|id| json!({"body":format!("Card {id}")}))
        .collect();
    rpc(&app, json!({"op":"add","items":items}))?;
    rpc(
        &app,
        json!({"op":"add","items":[{"body":format!("{} ИСКОМЫЙ", "я".repeat(3000))}]}),
    )?;
    let state = snapshot(&app)?;
    rpc(
        &app,
        json!({"op":"edit","id":1,"title":"Later","body":"Later"}),
    )?;
    rpc(&app, json!({"op":"add","items":[{"body":"After"}]}))?;
    let before = app.sync_token();
    let first = preview(&app, &state, json!({}))?;
    let second = preview(&app, &state, json!({"offset":50}))?;
    assert_eq!(first["total"], 52);
    assert_eq!(rows(&first, "rows").len(), 50);
    assert_eq!(rows(&second, "rows").len(), 2);
    assert_eq!(first["revision"], second["revision"]);
    assert_eq!(second["added"], 0);
    assert_eq!(second["changed"], 1);
    assert_eq!(second["removed"], 1);
    assert_eq!(second["rows"][1]["status"], "changed");
    let text = preview(&app, &state, json!({"query":"искомый"}))?;
    assert_eq!(text["total"], 1);
    assert_eq!(
        text["rows"][0]["detail"].as_str().unwrap().chars().count(),
        400
    );
    assert_eq!(before, app.sync_token());
    Ok(())
}

#[test]
fn full_detail_and_board_copy_keep_hidden_cards_hidden() -> Result<()> {
    let (_dir, app) = graph()?;
    rpc(&app, json!({"op":"trash","ids":[2],"trashed":true}))?;
    let state = snapshot(&app)?;
    let token = app.sync_token();
    let info = preview(&app, &state, json!({"focus":{"kind":"board","id":1}}))?;
    assert_eq!(
        info["revision"],
        preview(&app, &state, json!({}))?["revision"]
    );
    let text = info["detail"]["body"].as_str().unwrap();
    for label in ["text.txt", "Заметка доски", "edge"] {
        assert!(text.contains(label));
    }
    assert!(!text.contains("example.invalid"));
    let card = preview(&app, &state, json!({"focus":{"kind":"card","id":2}}))?;
    assert_eq!(card["detail"]["body"], "Original caption");
    assert_eq!(card["detail"]["url"], "https://example.invalid/lesson");
    assert_eq!(app.sync_token(), token);
    let id = pick(&app, &app, &state, "board", 1)?;
    let now = snapshot(&app)?;
    let board = copied(&now, "boards", &id);
    let hidden = copied(&now, "items", &board["scene"]["nodes"][1]["item"]);
    assert_ne!(hidden["trashed"], 0);
    assert_eq!(hidden["kind"], "link");
    assert_eq!(hidden["body"], "Original caption");
    let (_round_dir, round) = library()?;
    backup::restore(round.clone(), backup::backup(app.clone())?.reopen()?)?;
    assert_eq!(snapshot(&round)?, now);
    Ok(())
}
