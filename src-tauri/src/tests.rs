mod board_trash;
mod catalog_integrity;

#[test]
fn encoded_addresses_remain_editable_after_normalization() -> Result<()> {
    let (_dir, db) = open();
    let raw = format!("https://example.invalid/{}", "ч".repeat(3000));
    let (encoded, key) = crate::store::canonical(&raw)?;
    assert!(encoded.len() > 16384);
    assert_eq!(crate::store::stored_url(&encoded)?, (encoded.clone(), key));
    assert!(crate::store::canonical(&encoded).is_err());
    assert!(
        crate::store::stored_url(&format!("https://example.org/{}", "a".repeat(49152))).is_err()
    );
    add(&db, json!([{"url":raw}]))?;
    call(
        &db,
        json!({"op":"edit","id":1,"title":"Updated","url":encoded}),
    )?;
    assert_eq!(snapshot(&db)["items"][0]["title"], "Updated");
    Ok(())
}

#[test]
fn sync_replacement_forces_full_refresh_and_protects_old_drafts() -> Result<()> {
    let (_dir, db) = open();
    add(&db, json!([{"body":"First"}]))?;
    let before = call(&db, json!({"op":"state","incremental":true}))?;
    assert_eq!(db.sync_token().0, before["instance"]);
    {
        let conn = db.conn()?;
        conn.execute("INSERT INTO library_info VALUES(2,'second')", [])?;
        conn.execute("UPDATE items SET body='Second' WHERE id=1", [])?;
        db.replaced(&conn);
    }
    let fresh = call(
        &db,
        json!({"op":"state","incremental":true,"since":before["rev"],"instance":before["instance"]}),
    )?;
    assert_ne!(fresh["instance"], before["instance"]);
    assert_eq!(fresh["identity"], before["identity"]);
    assert_eq!(fresh["generation"], "second");
    assert!(fresh["delta"].is_null());
    assert_eq!(fresh["items"][0]["body"], "Second");
    assert!(call(
        &db,
        json!({"op":"trash","ids":[1],"trashed":true,"generation":before["identity"]})
    )
    .is_err());
    assert!(db
        .upload_checked(
            0,
            "old.txt",
            0,
            b"test",
            0,
            before["identity"].as_str().unwrap()
        )
        .is_err());
    assert_eq!(fresh, call(&db, json!({"op":"state","incremental":true}))?);
    call(
        &db,
        json!({"op":"edit","id":1,"title":"Updated","body":"Third","generation":fresh["generation"]}),
    )?;
    let delta = call(
        &db,
        json!({"op":"state","incremental":true,"since":fresh["rev"],"instance":fresh["instance"]}),
    )?;
    assert_eq!(delta["delta"], true);
    assert_eq!(delta["items"][0]["body"], "Third");
    Ok(())
}

#[test]
fn deltas_include_updates_deletes_and_restart_boundaries() -> Result<()> {
    let (dir, db) = open();
    call(&db, json!({"op":"folder","name":"Root"}))?;
    call(
        &db,
        json!({"op":"add","folder":1,"items":[{"body":"Red"},{"body":"Green"},{"body":"Blue"}]}),
    )?;
    let first = call(&db, json!({"op":"state","incremental":true}))?;
    let request =
        json!({"op":"state","instance":first["instance"],"since":first["rev"],"incremental":true});
    assert_eq!(call(&db, request.clone())?, json!({"rev":first["rev"]}));
    assert!(add(&db, json!([{"body":"Rollback"},{"url":"file:///x"}])).is_err());
    call(&db, json!({"op":"trash","ids":[3],"trashed":true}))?;
    call(&db, json!({"op":"purge","ids":[3]}))?;
    call(
        &db,
        json!({"op":"edit","id":2,"title":"Edited","body":"Green"}),
    )?;
    let partial = call(&db, request.clone())?;
    assert_eq!(partial["delta"], true);
    assert_eq!(partial["removed"], json!([3]));
    assert_eq!(partial["items"].as_array().unwrap().len(), 1);
    assert_eq!(partial["items"][0]["title"], "Edited");
    call(&db, json!({"op":"deleteFolder","id":1}))?;
    let cascade = call(&db, request.clone())?;
    assert_eq!(cascade["items"].as_array().unwrap().len(), 2);
    assert_eq!(cascade["items"][0]["folder"], 0);
    let nav = call(&db, json!({"op":"navigation","incremental":true}))?;
    assert_eq!(nav["items"], json!([]));
    drop(db);
    let other = Library::open(dir.path().into())?;
    let after = call(&other, request)?;
    assert_ne!(after["instance"], first["instance"]);
    assert!(after.get("delta").is_none());
    assert_eq!(after["items"].as_array().unwrap().len(), 2);
    Ok(())
}

use crate::{
    backup,
    store::{canonical, hash, Library, Request, Shared},
};
use anyhow::Result;
use serde_json::{json, Value};
use std::io::{Cursor, Read, Write};
use tempfile::{tempdir, TempDir};
use zip::{write::SimpleFileOptions, ZipWriter};

fn open() -> (TempDir, Shared) {
    let dir = tempdir().unwrap();
    let lib = Library::open(dir.path().into()).unwrap();
    (dir, lib)
}
fn call(db: &Shared, v: Value) -> Result<Value> {
    db.execute(serde_json::from_value::<Request>(v)?)
}
#[tokio::test]
async fn revision_watch_wakes_every_reader_and_handles_restarts() -> Result<()> {
    use std::time::Duration;
    let (_dir, db) = open();
    let first = call(&db, json!({"op":"state","incremental":true}))?;
    let instance = first["instance"].as_str().unwrap();
    let rev = first["rev"].as_u64().unwrap();
    let readers = async { tokio::join!(db.watch(rev, instance), db.watch(rev, instance)) };
    tokio::pin!(readers);
    tokio::select! {
        biased;
        _ = &mut readers => panic!("a quiet library should keep waiting"),
        _ = tokio::task::yield_now() => {}
    }
    assert!(db.db.try_lock().is_ok());
    add(&db, json!([{"body":"a new note"}]))?;
    let expected = json!({"instance":instance, "rev":rev + 1});
    let (a, b) = tokio::time::timeout(Duration::from_secs(2), readers).await?;
    assert_eq!(a, expected);
    assert_eq!(b, expected);
    for args in [(rev, instance), (rev + 1, "other-instance")] {
        assert_eq!(
            tokio::time::timeout(Duration::from_secs(2), db.watch(args.0, args.1)).await?,
            expected
        );
    }
    Ok(())
}

fn snapshot(db: &Shared) -> Value {
    call(db, json!({"op":"state"})).unwrap()
}
fn contents(db: &Shared) -> Value {
    let mut value = snapshot(db);
    value.as_object_mut().unwrap().remove("rev");
    value.as_object_mut().unwrap().remove("identity");
    value
}
fn add(db: &Shared, entries: Value) -> Result<Value> {
    call(db, json!({"op":"add","items":entries}))
}
fn archive(v: &Value, files: &[(&str, &[u8])]) -> Cursor<Vec<u8>> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let opt = SimpleFileOptions::default();
    zip.start_file("library.json", opt).unwrap();
    zip.write_all(&serde_json::to_vec(v).unwrap()).unwrap();
    for (name, data) in files {
        zip.start_file(format!("files/{name}"), opt).unwrap();
        zip.write_all(data).unwrap()
    }
    let mut buf = zip.finish().unwrap();
    buf.set_position(0);
    buf
}
#[test]
fn urls_keep_meaning_and_omit_trackers_only_for_matching() -> Result<()> {
    let raw = "https://example.com/doc?utm_source=abc&chapter=1#show";
    let (stored, c) = canonical(raw)?;
    assert_eq!(stored, raw);
    assert_eq!(c, "https://example.com/doc?chapter=1#show");
    assert_ne!(c, canonical("https://example.com/doc?chapter=1#notes")?.1);
    let short = canonical("https://youtu.be/AbCde123_45?t=90")?.1;
    assert_eq!(
        short,
        canonical("https://www.youtube.com/watch?v=AbCde123_45&start=90&feature=share")?.1
    );
    assert_ne!(short, canonical("https://youtu.be/AbCde123_45?t=92")?.1);
    for raw in [
        "file:///tmp/test",
        "javascript:alert(1)",
        "https://user:name@example.org/",
        "",
    ] {
        assert!(canonical(raw).is_err())
    }
    Ok(())
}
#[test]
fn youtube_seconds_share_one_card_but_old_annotations_survive_restore() -> Result<()> {
    let (_dir, db) = open();
    let t = |time: &str| format!("https://youtu.be/AbCde123_45?t={time}");
    let first = add(&db, json!([{"url":t("1m34s"),"title":"Lighting"}]))?["ids"][0].clone();
    for offset in ["94", "94s", "01m34s", "0h1m34s"] {
        assert_eq!(
            add(&db, json!([{"url":t(offset)}]))?["duplicates"],
            json!([first])
        );
    }
    let next = add(&db, json!([{"url":t("95")},{"url":t("1h3m8s")}]))?;
    assert_eq!(next["count"], 2);
    assert_eq!(add(&db, json!([{"url":t("3788")}]))?["count"], 0);
    assert!(call(
        &db,
        json!({"op":"edit","id":next["ids"][0],"title":"Other","url":t("94")})
    )
    .is_err());
    for v in ["94s1m", "18446744073709551615h", "1m34s1s", "", "94x"] {
        assert_eq!(add(&db, json!([{"url":t(v)}]))?["count"], 1);
    }
    // A previous version was able to save both spellings in one library.
    let mut old = snapshot(&db);
    let mut parallel = old["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|it| it["id"] == first)
        .unwrap()
        .clone();
    parallel["id"] = json!(200);
    parallel["url"] = json!(t("94"));
    parallel["body"] = json!("My other notes");
    old["items"].as_array_mut().unwrap().push(parallel);
    let (_dir2, restored) = open();
    backup::restore(restored.clone(), archive(&old, &[]))?;
    assert_eq!(snapshot(&restored)["items"][0]["body"], "My other notes");
    assert_eq!(add(&restored, json!([{"url":t("94s")}]))?["count"], 0);
    Ok(())
}

#[test]
fn youtube_fragments_keep_distinct_seconds_and_legacy_notes() -> Result<()> {
    let (dir, db) = open();
    let base = "https://youtu.be/AbCde123_45";
    let at = |part: &str| format!("{base}{part}");
    let first = add(&db, json!([{"url":at("#t=23s"),"body":"fragment note"}]))?["ids"][0].clone();
    assert_eq!(
        add(&db, json!([{"url":at("?t=23")},{"url":at("#start=23")}]))?["count"],
        0
    );
    assert_eq!(
        add(&db, json!([{"url":at("#t=35s")},{"url":at("#t=1m4s")}]))?["count"],
        2
    );
    assert_eq!(
        add(
            &db,
            json!([{"url":at("?start=64")},{"url":at("?t=35#t=119s")}])
        )?["count"],
        0
    );
    assert!(call(
        &db,
        json!({"op":"edit","id":first,"title":"Overlap","url":at("?t=35")})
    )
    .is_err());

    // Simulate 1.2, where the base URL and a fragment shared a key, while a
    // query for the same playhead could have its own, separately annotated row.
    {
        let conn = db.conn()?;
        conn.execute("DELETE FROM prefs WHERE name='fragment_times'", [])?;
        conn.execute(
            "UPDATE items SET canonical='youtube:AbCde123_45:' WHERE id=?",
            [first.as_i64().unwrap()],
        )?;
        conn.execute("INSERT INTO items (kind,title,url,canonical,body,created,updated) VALUES('link','Second',?,'youtube:AbCde123_45:23s','query note',1,1)",[at("?t=23s")])?;
    }
    drop(db);
    let reopened = Library::open(dir.path().into())?;
    assert_eq!(add(&reopened, json!([{"url":base}]))?["count"], 1);
    assert_eq!(
        add(&reopened, json!([{"url":at("#t=23s")}]))?["duplicates"],
        json!([first])
    );
    let old = snapshot(&reopened);
    let (_dir2, restored) = open();
    backup::restore(restored.clone(), archive(&old, &[]))?;
    assert_eq!(
        add(
            &restored,
            json!([{"url":at("#t=0m23s")},{"url":at("?t=35")}])
        )?["count"],
        0
    );
    let state = snapshot(&restored);
    let items = state["items"].as_array().unwrap();
    assert_eq!(items.len(), 5);
    for text in ["fragment note", "query note"] {
        assert_eq!(items.iter().filter(|item| item["body"] == text).count(), 1);
    }
    Ok(())
}

#[test]
fn storage_is_exclusive_and_keys_survive_restart() -> Result<()> {
    let (dir, db) = open();
    assert!(Library::open(dir.path().into()).is_err());
    assert_ne!(&db.clip, &db.key);
    let key = db.key.clone();
    let clip = db.clip.clone();
    let state = snapshot(&db);
    assert_eq!(
        call(&db, json!({"op":"state","since":state["rev"]}))?,
        json!({"rev":state["rev"]})
    );
    call(&db, json!({"op":"previews","done":false}))?;
    add(&db, json!([{"url":"https://example.org"}]))?;
    assert_eq!(snapshot(&db)["items"][0]["state"], "ready");
    let expected = contents(&db);
    drop(db);
    let new = Library::open(dir.path().into())?;
    assert_eq!(new.key, key);
    assert_eq!(new.clip, clip);
    assert_eq!(expected, contents(&new));
    Ok(())
}
#[test]
fn upgrades_v1_without_losing_items_and_rejects_future_db() -> Result<()> {
    let (dir, db) = open();
    add(&db, json!([{"body":"Архивная заметка"}]))?;
    // A real v1 database predates the trigger which references original_cover.
    db.conn()?.execute_batch(
        "DROP TRIGGER version_items_body;
         DROP TRIGGER version_items_changed;
         ALTER TABLE items DROP COLUMN original_cover;
         PRAGMA user_version=1;",
    )?;
    drop(db);
    let upgraded = Library::open(dir.path().into())?;
    assert_eq!(snapshot(&upgraded)["items"][0]["body"], "Архивная заметка");
    assert_eq!(snapshot(&upgraded)["items"][0]["originalCover"], "");
    let v = crate::store::entity_version(&*upgraded.conn()?, "material", 1)?;
    upgraded
        .conn()?
        .execute("UPDATE items SET title='New title' WHERE id=1", [])?;
    assert_eq!(
        crate::store::entity_version(&*upgraded.conn()?, "material", 1)?,
        v + 1
    );
    upgraded.conn()?.execute_batch("PRAGMA user_version=15;")?;
    drop(upgraded);
    assert!(Library::open(dir.path().into()).is_err());
    Ok(())
}
#[test]
fn recent_index_upgrades_once_and_preserves_scoped_search_pages() -> Result<()> {
    let (dir, db) = open();
    call(&db, json!({"op":"previews","done":false}))?;
    call(&db, json!({"op":"folder","name":"Проект"}))?;
    call(&db, json!({"op":"folder","name":"Детали","folder":1}))?;
    call(
        &db,
        json!({"op":"add","folder":1,"items":[
            {"body":"Лёд"}, {"url":"https://example.org/","title":"Лёд"}
        ]}),
    )?;
    call(
        &db,
        json!({"op":"add","folder":2,"items":[
            {"body":"Ледник"}, {"body":"Лёд в корзине"}, {"body":"ЛЁД"}
        ]}),
    )?;
    add(&db, json!([{"body":"Лёд во входящих"}]))?;
    call(&db, json!({"op":"trash","ids":[4],"trashed":true}))?;
    db.conn()?.execute_batch(
        "UPDATE items SET created=100;
         DROP INDEX by_recent;
         CREATE INDEX by_created ON items(created) WHERE trashed=0;",
    )?;
    let before = contents(&db);
    let search = |lib: &Shared, folder, offset| {
        crate::agents::execute(
            lib,
            crate::agents::Action::Search(serde_json::from_value(
                json!({"folder":folder,"query":"лЁд","kind":"note","limit":2,"offset":offset}),
            )?),
        )
    };
    let first = search(&db, 1, 0)?;
    let second = search(&db, 1, 2)?;
    assert_eq!(first["items"][0]["id"], 5);
    assert_eq!(first["items"][1]["id"], 3);
    assert_eq!(first["next_offset"], 2);
    assert_eq!(second["items"][0]["id"], 1);
    assert!(second["next_offset"].is_null());
    drop(db);

    let db = Library::open(dir.path().into())?;
    assert_eq!(contents(&db), before);
    assert_eq!(search(&db, 1, 0)?, first);
    assert_eq!(search(&db, 1, 2)?, second);
    assert_eq!(search(&db, 0, 0)?["items"][0]["id"], 6);
    let schema = |lib: &Shared| -> Result<i64> {
        Ok(lib
            .conn()?
            .pragma_query_value(None, "schema_version", |r| r.get(0))?)
    };
    let version = schema(&db)?;
    {
        let conn = db.conn()?;
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM sqlite_schema WHERE name='by_created'",
                [],
                |r| r.get::<_, i64>(0)
            )?,
            0
        );
        // The narrow projection isolates the ordered filter keys. Reading a
        // matched card still requires the table for its title and text.
        let mut plan = conn.prepare(
            "EXPLAIN QUERY PLAN SELECT id,coalesce(folder,0),kind FROM items
             WHERE trashed=0 ORDER BY created DESC,id DESC",
        )?;
        let steps = plan
            .query_map([], |r| r.get::<_, String>(3))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        assert!(
            steps.iter().any(|s| s.contains("COVERING INDEX by_recent")),
            "{steps:?}"
        );
        assert!(
            !steps.iter().any(|s| s.contains("TEMP B-TREE")),
            "{steps:?}"
        );
    }
    drop(db);
    let again = Library::open(dir.path().into())?;
    assert_eq!(schema(&again)?, version);
    assert_eq!(contents(&again), before);
    Ok(())
}

#[test]
fn failed_recent_index_upgrade_keeps_the_old_index() -> Result<()> {
    let (dir, db) = open();
    add(&db, json!([{"body":"Unchanged"}]))?;
    // Force CREATE INDEX to fail after DROP INDEX has run.
    db.conn()?.execute_batch(
        "DROP INDEX by_recent;
         CREATE INDEX by_created ON items(created) WHERE trashed=0;
         CREATE TABLE by_recent(conflict);",
    )?;
    drop(db);
    assert!(Library::open(dir.path().into()).is_err());
    {
        let conn = rusqlite::Connection::open(dir.path().join("polka.sqlite"))?;
        assert_eq!(
            conn.query_row(
                "SELECT count(*) FROM sqlite_schema WHERE name='by_created'",
                [],
                |r| r.get::<_, i64>(0)
            )?,
            1
        );
        conn.execute_batch("DROP TABLE by_recent;")?;
    }
    let recovered = Library::open(dir.path().into())?;
    assert_eq!(snapshot(&recovered)["items"][0]["body"], "Unchanged");
    Ok(())
}

#[test]
fn editing_a_trashed_link_rolls_back_the_url_change_too() -> Result<()> {
    let (_dir, db) = open();
    call(&db, json!({"op":"previews","done":false}))?;
    add(
        &db,
        json!([{"url":"https://example.org/first","title":"First"}]),
    )?;
    let version = snapshot(&db)["items"][0]["updated"].as_i64().unwrap();
    let edit = |version| {
        call(
            &db,
            json!({
                "op":"edit","id":1,"url":"https://example.org/second","title":"Second","body":"Edited","version":version
            }),
        )
    };
    call(&db, json!({"op":"trash","ids":[1],"trashed":true}))?;
    let trashed = snapshot(&db);
    assert!(edit(version).is_err());
    assert!(edit(0).is_err());
    assert_eq!(snapshot(&db), trashed);
    call(&db, json!({"op":"trash","ids":[1],"trashed":false}))?;
    edit(version)?;
    assert_eq!(
        snapshot(&db)["items"][0]["url"],
        "https://example.org/second"
    );
    Ok(())
}

#[test]
fn nested_folders_reparent_and_cannot_cycle() -> Result<()> {
    let (_dir, db) = open();
    for (idx, name) in ["Корень", "Средняя", "Конечная"].iter().enumerate() {
        call(&db, json!({"op":"folder","name":name,"folder":idx}))?;
    }
    assert!(call(&db, json!({"op":"folder","id":1,"folder":3,"name":"Цикл"})).is_err());
    assert!(call(&db, json!({"op":"folder","folder":1,"name":"Средняя"})).is_err());
    call(
        &db,
        json!({"op":"add","items":[{"body":"Место"}],"folder":2}),
    )?;
    call(&db, json!({"op":"deleteFolder","id":2}))?;
    let v = snapshot(&db);
    assert_eq!(v["folders"][1]["parent"], 1);
    assert_eq!(v["items"][0]["folder"], 1);
    call(&db, json!({"op":"deleteFolder","id":1}))?;
    assert_eq!(snapshot(&db)["items"][0]["folder"], 0);
    assert_eq!(snapshot(&db)["folders"][0]["parent"], 0);
    Ok(())
}
#[test]
fn batches_are_atomic_and_quotes_do_not_replace_notes() -> Result<()> {
    let (_dir, db) = open();
    let mut links = vec![];
    for i in 0..12 {
        links.push(json!({"url":format!("https://example.org/{}?utm_medium={i}",i%10)}))
    }
    let r = add(&db, json!(links))?;
    assert_eq!(r["count"], 10);
    assert_eq!(r["duplicates"], json!([1, 2]));
    let before = snapshot(&db);
    assert!(add(&db, json!([{"body":"No commit"},{"url":"file:///bad"}])).is_err());
    assert_eq!(snapshot(&db), before);
    let url = "https://example.org/9";
    call(
        &db,
        json!({"op":"edit","id":10,"title":"Моя подпись","body":"Ручная заметка","version":before["items"][0]["updated"]}),
    )?;
    assert!(call(&db,json!({"op":"edit","id":10,"title":"Из другого окна","version":before["items"][0]["updated"]})).is_err());
    add(
        &db,
        json!([{"url":url,"body":"Новая цитата"},{"url":url,"body":"Новая цитата"}]),
    )?;
    let v = snapshot(&db);
    assert_eq!(v["items"][0]["title"], "Моя подпись");
    assert_eq!(v["items"][0]["body"], "Ручная заметка\n\nНовая цитата");
    assert_eq!(v["items"][0]["manual"], 1);
    Ok(())
}
#[test]
fn board_progress_batches_respect_the_selected_list_and_undo_atomically() -> Result<()> {
    let (_dir, db) = open();
    call(
        &db,
        json!({"op":"add","plan":1,"items":[{"body":"a"},{"body":"b"},{"body":"c"}]}),
    )?;
    let plan = call(&db, json!({"op":"plan","name":"Reading"}))?["id"].clone();
    call(&db, json!({"op":"addSteps","plan":plan,"ids":[1,2]}))?;
    let request = |ids: Vec<i64>, done: bool| {
        call(&db, json!({"op":"done","plan":plan,"ids":ids,"done":done}))
    };
    let completed = || -> Result<i64> {
        Ok(db
            .conn()?
            .query_row("SELECT COUNT(*) FROM steps WHERE done=1", [], |r| r.get(0))?)
    };
    assert!(request(vec![1, 3], true).is_err());
    assert!(request(vec![1, 1], true).is_err());
    assert_eq!(completed()?, 0);
    request(vec![1, 2], true)?;
    assert_eq!(completed()?, 2);
    call(&db, json!({"op":"done","plan":plan,"id":2,"done":false}))?;
    assert!(request(vec![1, 2], false).is_err());
    assert_eq!(completed()?, 1);
    request(vec![1], false)?;
    assert_eq!(completed()?, 0);
    Ok(())
}

#[test]
fn ordered_plans_persist_and_trash_can_be_undone() -> Result<()> {
    let (dir, db) = open();
    add(&db, json!([{"url":"https://example.org/1"}]))?;
    call(
        &db,
        json!({"op":"add","plan":1,"items":[{"body":"А"},{"url":"https://example.org/1"},{"body":"Б"}]}),
    )?;
    let steps = |lib: &Shared| {
        snapshot(lib)["steps"]
            .as_array()
            .unwrap()
            .iter()
            .map(|s| s["item"].as_i64().unwrap())
            .collect::<Vec<_>>()
    };
    assert_eq!(steps(&db), vec![2, 1, 3]);
    call(&db, json!({"op":"order","plan":1,"ids":[3,2,1]}))?;
    assert!(call(&db, json!({"op":"order","plan":1,"ids":[3,2,2]})).is_err());
    assert_eq!(steps(&db), vec![3, 2, 1]);
    call(&db, json!({"op":"done","plan":1,"id":2,"done":true}))?;
    let pid = call(&db, json!({"op":"plan","name":"Маршрут"}))?["id"].clone();
    call(&db, json!({"op":"addSteps","plan":pid,"ids":[3,2,1,1]}))?;
    assert!(call(&db, json!({"op":"deletePlan","id":1})).is_err());
    call(&db, json!({"op":"trash","ids":[3],"trashed":true}))?;
    drop(db);
    let db = Library::open(dir.path().into())?;
    assert_eq!(steps(&db), vec![3, 2, 1, 3, 2, 1]);
    assert_eq!(snapshot(&db)["steps"][1]["done"], 1);
    assert_eq!(snapshot(&db)["steps"][4]["done"], 0);
    call(&db, json!({"op":"trash","ids":[3],"trashed":false}))?;
    call(&db, json!({"op":"purge","ids":[3]}))?;
    assert_eq!(snapshot(&db)["items"].as_array().unwrap().len(), 3);
    call(&db, json!({"op":"trash","ids":[2],"trashed":true}))?;
    call(&db, json!({"op":"purge","ids":[2]}))?;
    assert_eq!(steps(&db), vec![3, 1, 3, 1]);
    Ok(())
}
#[test]
fn copy_preserves_originals_and_excludes_keys() -> Result<()> {
    use base64::Engine;
    let (_dir, db) = open();
    let image = include_bytes!("../icons/128x128.png");
    let pdf = b"%PDF-1.6\n%%EOF";
    let shot = base64::engine::general_purpose::STANDARD.encode(image);
    call(&db, json!({"op":"folder","name":"Лекции"}))?;
    add(
        &db,
        json!([{"url":"https://example.org/page","screenshot":shot,"body":"Блокнот"}]),
    )?;
    let id = db.upload(1, "../рисунок.png", 0, image, 1)?;
    assert_eq!(id["count"], 1);
    assert_eq!(db.upload(0, "копия.png", 0, image, 0)?["count"], 0);
    db.upload(1, "План.pdf", 0, pdf, 1)?;
    let state = contents(&db);
    assert_eq!(state["items"][1]["filename"], "рисунок.png");
    assert_eq!(state["items"][2]["originalCover"], hash(image));
    let mut zip = backup::backup(db.clone())?;
    let mut bytes = Vec::new();
    zip.read_to_end(&mut bytes)?;
    for secret in [&db.key, &db.clip] {
        assert!(!bytes.windows(secret.len()).any(|v| v == secret.as_bytes()))
    }
    let (_other, new) = open();
    assert_eq!(backup::restore(new.clone(), Cursor::new(&bytes))?, 3);
    assert_eq!(contents(&new), state);
    assert_eq!(std::fs::read(new.file(&hash(image))?)?, image);
    assert_eq!(std::fs::read(new.file(&hash(pdf))?)?, pdf);
    assert!(backup::restore(new.clone(), Cursor::new(&bytes)).is_err());
    assert_ne!(new.key, db.key);
    assert!(!new.file("../access.key").is_ok());
    Ok(())
}
#[test]
fn invalid_archives_rollback_including_damaged_files() -> Result<()> {
    let (_dir, db) = open();
    let empty = contents(&db);
    let mut v = empty.clone();
    v["format"] = json!(900);
    assert!(backup::restore(db.clone(), archive(&v, &[])).is_err());
    v["format"] = json!(2);
    v["folders"] = json!([{"id":1,"name":"a","parent":2},{"id":2,"name":"b","parent":1}]);
    assert!(backup::restore(db.clone(), archive(&v, &[])).is_err());
    assert_eq!(empty, contents(&db));
    let (_second, other) = open();
    other.upload(0, "a.bin", 0, b"first", 0)?;
    other.upload(0, "b.bin", 0, b"second", 0)?;
    let (a, b) = (hash(b"first"), hash(b"second"));
    assert!(backup::restore(
        db.clone(),
        archive(&contents(&other), &[(&a, b"first"), (&b, b"broken")])
    )
    .is_err());
    assert_eq!(empty, contents(&db));
    assert_eq!(std::fs::read_dir(db.root.join("files"))?.count(), 0);
    let mut legacy = contents(&other);
    legacy["format"] = json!(1);
    for item in legacy["items"].as_array_mut().unwrap() {
        item.as_object_mut().unwrap().remove("originalCover");
    }
    assert_eq!(
        backup::restore(
            db.clone(),
            archive(&legacy, &[(&a, b"first"), (&b, b"second")])
        )?,
        2
    );
    assert_eq!(contents(&db), contents(&other));
    Ok(())
}

#[test]
fn does_not_take_ownership_of_other_files() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let files = dir.path().join("files");
    std::fs::create_dir_all(&files)?;
    let unrelated = files.join("c".repeat(64));
    std::fs::write(&unrelated, b"unrelated data")?;
    assert!(Library::open(dir.path().to_path_buf()).is_err());
    assert_eq!(std::fs::read(unrelated)?, b"unrelated data");
    assert!(!dir.path().join("polka.sqlite").exists());
    Ok(())
}

#[test]
fn shelf_and_boards_survive_upgrade_backup_and_concurrent_writes() -> Result<()> {
    let (dir, db) = open();
    call(&db, json!({"op":"folder","name":"Root"}))?;
    call(
        &db,
        json!({"op":"add","folder":1,"items":[{"body":"Red"},{"body":"Green"}]}),
    )?;
    let mut legacy = contents(&db);
    legacy["format"] = json!(2);
    for k in ["boards", "orders"] {
        legacy.as_object_mut().unwrap().remove(k);
    }
    let (_copy, copy) = open();
    assert_eq!(backup::restore(copy.clone(), archive(&legacy, &[]))?, 2);
    assert_eq!(contents(&copy), contents(&db));
    drop(db);
    {
        let sql = rusqlite::Connection::open(dir.path().join("polka.sqlite"))?;
        sql.execute_batch("DROP TABLE boards; DROP TABLE shelf_order; DROP TABLE library_info; PRAGMA user_version=2;")?;
    }
    let db = Library::open(dir.path().into())?;
    assert_eq!(contents(&db), contents(&copy));
    let before = call(&db, json!({"op":"state","incremental":true}))?;
    let ord = json!({"op":"arrange","scope":1,"ids":[2,1]});
    call(&db, ord.clone())?;
    assert!(call(&db, ord).is_err());
    let scene = json!({"nodes":[
        {"id":"a","kind":"card","x":12,"y":0,"w":240,"h":180,"item":1},
        {"id":"b","kind":"note","x":320,"y":80,"w":160,"h":150,"tone":"mint","text":"Готово"},
        {"id":"c","kind":"ink","w":120,"h":100,"points":[[2,2],[4,5]],"weight":3}
    ],"edges":[{"id":"d","from":"a","to":"b","text":"начать","start":"r","end":"l"}]});
    let create = json!({"op":"saveBoard","name":"План","scope":1,"scene":scene});
    let board = call(&db, create.clone())?;
    assert!(call(&db, create.clone()).is_err());
    let rename =
        json!({"op":"renameBoard","id":board["id"],"name":"Схема","version":board["version"]});
    let updated = call(&db, rename.clone())?;
    assert!(call(&db, rename).is_err());
    let mut edit = create.clone();
    edit["version"] = updated["version"].clone();
    edit["id"] = board["id"].clone();
    call(&db, edit.clone())?;
    assert!(call(&db, edit).is_err());
    let view = call(
        &db,
        json!({"op":"state","since":before["rev"],"instance":before["instance"],"incremental":true}),
    )?;
    assert_eq!(view["orders"][0]["ids"], json!([2, 1]));
    assert_eq!(view["boards"][0]["name"], "Схема");
    assert!(view["boards"][0].get("scene").is_none());
    let read = json!({"op":"board","id":1});
    let content = call(&db, read.clone())?;
    assert_eq!(content["scene"]["nodes"][0]["item"], 1);
    let mut bytes = Vec::new();
    backup::backup(db.clone())?.read_to_end(&mut bytes)?;
    let (_backup, restored) = open();
    assert_eq!(backup::restore(restored.clone(), Cursor::new(bytes))?, 2);
    assert_eq!(contents(&db), contents(&restored));
    assert_ne!(snapshot(&db)["identity"], snapshot(&restored)["identity"]);
    assert_eq!(content, call(&restored, read.clone())?);
    assert_eq!(
        call(&restored, json!({"op":"usages","id":1}))?["boards"],
        json!([1])
    );
    call(&db, json!({"op":"trash","ids":[1],"trashed":true}))?;
    assert_eq!(content, call(&db, read.clone())?);
    call(&db, json!({"op":"purge","ids":[1]}))?;
    let purged = call(&db, read.clone())?;
    assert_eq!(purged["scene"]["nodes"].as_array().unwrap().len(), 2);
    assert_eq!(purged["scene"]["edges"], json!([]));
    assert_eq!(contents(&db)["orders"][0]["ids"], json!([2]));
    call(
        &db,
        json!({"op":"saveBoard","name":"Схема","scope":0,"scene":{"nodes":[],"edges":[]}}),
    )?;
    call(&db, json!({"op":"deleteFolder","id":1}))?;
    assert_eq!(call(&db, read.clone())?["scope"], 0);
    assert_ne!(call(&db, read.clone())?["name"], "Схема");
    assert_eq!(contents(&db)["orders"], json!([]));
    assert!(call(
        &db,
        json!({"op":"deleteBoard","id":1,"version":purged["version"]})
    )
    .is_err());
    call(
        &db,
        json!({"op":"deleteBoard","id":1,"version":call(&db,read.clone())?["version"]}),
    )?;
    assert!(call(&db, read).is_err());
    assert_eq!(contents(&db)["items"].as_array().unwrap().len(), 1);
    Ok(())
}

#[test]
fn invalid_board_and_order_are_atomic() -> Result<()> {
    let (_dir, db) = open();
    add(&db, json!([{"body":"Card"}]))?;
    let before = snapshot(&db);
    for ids in [json!([1, 1]), json!([99])] {
        assert!(call(&db, json!({"op":"arrange","ids":ids})).is_err());
    }
    for bad in [
        json!({"nodes":[{"id":"a","kind":"card","w":1,"h":1,"item":2}],"edges":[]}),
        json!({"nodes":[{"id":"a","kind":"note","w":1,"h":1,"tone":"url(x)"}],"edges":[]}),
        json!({"nodes":[{"id":"b","kind":"ink","w":10,"h":2}],"edges":[]}),
        json!({"nodes":[],"edges":[{"id":"e","from":"a","to":"b"}]}),
        json!({"nodes":[{"id":"a","kind":"rect","w":1,"h":1,"html":"unknown"}],"edges":[]}),
    ] {
        assert!(call(&db, json!({"op":"saveBoard","name":"Тест","scene":bad})).is_err());
    }
    assert_eq!(before, snapshot(&db));
    Ok(())
}
#[test]
fn cancel_move_group_is_atomic() -> Result<()> {
    let (_dir, db) = open();
    call(&db, json!({"op":"folder","name":"Root"}))?;
    call(&db, json!({"op":"folder","name":"Next"}))?;
    add(&db, json!([{"body":"First"}]))?;
    call(
        &db,
        json!({"op":"add","folder":1,"items":[{"body":"Second"}]}),
    )?;
    let before = contents(&db);
    let response = call(&db, json!({"op":"move","folder":2,"ids":[1,2]}))?;
    let cancel = json!({"op":"moveBack","folder":2,"origins":response["origins"]});
    call(&db, cancel.clone())?;
    assert_eq!(contents(&db), before);
    call(&db, json!({"op":"move","folder":2,"ids":[1]}))?;
    assert!(call(&db, cancel).is_err());
    assert_eq!(contents(&db)["items"][1]["folder"], 2);
    Ok(())
}

#[tokio::test]
async fn desktop_port_is_stable_and_only_accepts_a_browser_compatible_override() {
    use crate::pairing::desktop_port;
    assert_eq!(desktop_port(None).unwrap(), crate::PORT);
    assert_eq!(desktop_port(Some("37842")).unwrap(), 37842);
    for invalid in ["", "0", "80", "10080", "6667", "65536", "0.0.0.0:37841"] {
        assert!(desktop_port(Some(invalid)).is_err());
    }
    let taken = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = taken.local_addr().unwrap().port();
    assert!(crate::pairing::listen(port).await.is_err());
    drop(taken);
    let addr = crate::pairing::listen(port)
        .await
        .unwrap()
        .local_addr()
        .unwrap();
    assert!(addr.ip().is_loopback());
    assert_eq!(addr.port(), port);
}

#[test]
fn card_usages_are_indexed_after_upgrade_and_follow_the_scene() -> Result<()> {
    let (dir, db) = open();
    add(&db, json!([{"body":"Red"},{"body":"Green"}]))?;
    let mut req = json!({"op":"saveBoard","name":"Root","scene":{"nodes":[
        {"id":"a","kind":"card","w":200,"h":180,"item":1}
    ],"edges":[]}});
    let board = call(&db, req.clone())?;
    drop(db);
    // Simulate a v3 library whose boards predate the optional index.
    {
        let sql = rusqlite::Connection::open(dir.path().join("polka.sqlite"))?;
        sql.execute_batch(
            "DROP TRIGGER index_board; DROP TRIGGER reindex_board; DROP TABLE board_cards;",
        )?;
    }
    let db = Library::open(dir.path().into())?;
    let lookup = |id| call(&db, json!({"op":"usages","id":id}));
    let before = snapshot(&db)["rev"].clone();
    assert_eq!(lookup(1)?["boards"], json!([1]));
    assert_eq!(lookup(2)?["boards"], json!([]));
    assert_eq!(snapshot(&db)["rev"], before);
    req["id"] = board["id"].clone();
    req["version"] = board["version"].clone();
    req["scene"]["nodes"][0]["item"] = json!(2);
    let next = call(&db, req.clone())?;
    assert_eq!(lookup(1)?["boards"], json!([]));
    assert_eq!(lookup(2)?["boards"], json!([1]));
    assert!(call(&db, req).is_err());
    call(
        &db,
        json!({"op":"deleteBoard","id":1,"version":next["version"]}),
    )?;
    assert_eq!(lookup(2)?["boards"], json!([]));
    assert!(lookup(99).is_err());
    Ok(())
}

#[test]
fn catalog_wire_matches_snapshots_deltas_and_quick_capture() -> Result<()> {
    let (_dir, db) = open();
    let read = |args: Value| -> Result<Value> {
        let wire: Value =
            serde_json::from_slice(&db.catalog_bytes(&serde_json::from_value(args.clone())?)?)?;
        assert_eq!(wire, call(&db, args)?);
        Ok(wire)
    };
    let before = read(json!({"op":"state","incremental":true}))?;
    assert_eq!(before["items"], json!([]));
    let delta = json!({"op":"state","incremental":true,"since":before["rev"],"instance":before["instance"]});
    assert_eq!(read(delta.clone())?, json!({"rev":before["rev"]}));
    let title = "Quotes \" \\ 照明";
    let body = "Шаг 1\nタグ 🧊\n\tGo";
    add(&db, json!([{"title":title,"body":body}]))?;
    let item = read(delta.clone())?;
    assert_eq!(item["delta"], true);
    let note = &item["items"][0];
    assert_eq!(note["id"], 1);
    assert_eq!(note["title"], title);
    assert_eq!(note["body"], body);
    assert_eq!(note["folder"], 0);
    assert_eq!(note["originalCover"], "");
    assert_eq!(note.as_object().unwrap().len(), 17);
    add(&db, json!([{"body":"second"}]))?;
    let complete = read(json!({"op":"state"}))?;
    assert_eq!(complete["items"], read(delta.clone())?["items"]);
    assert_eq!(complete["items"][0]["id"], 2);
    let navigation = read(json!({"op":"navigation","incremental":true}))?;
    assert_eq!(navigation["items"], json!([]));
    assert_eq!(navigation["identity"], complete["identity"]);
    assert!(navigation.get("boards").is_none());
    call(&db, json!({"op":"trash","ids":[1],"trashed":true}))?;
    call(&db, json!({"op":"purge","ids":[1]}))?;
    let removed = read(delta)?;
    assert_eq!(removed["removed"], json!([1]));
    assert_eq!(removed["items"].as_array().unwrap().len(), 1);
    Ok(())
}
