use super::*;
use crate::store::generation;

fn batch(generation: &str) -> Value {
    json!({
        "op":"placeBoardCards","mode":"add","generation":generation,
        "name":"New board","scope":0,"ids":[3],"scene":{
            "nodes":[{"id":"third","kind":"card","item":3,"x":420,"y":-70,"w":236,"h":202}],
            "edges":[]
        }
    })
}

#[test]
fn shelf_placement_and_undo_preserve_layout_hidden_references_and_history() -> Result<()> {
    let (_dir, lib) = sample()?;
    let generation = generation(&*lib.conn()?)?;
    rpc(&lib, create("Map"))?;
    rpc(&lib, json!({"op":"trash","ids":[2],"trashed":true}))?;
    let read = || rpc(&lib, json!({"op":"board","id":1}));
    let before = read()?;
    let state = rpc(&lib, json!({"op":"state"}))?;
    assert_eq!(state["boardPlacement"], true);
    assert!(lib.archive_snapshot()?.get("boardPlacement").is_none());
    let mut add = batch(&generation);
    add["id"] = json!(1);
    add["version"] = before["version"].clone();
    for (field, invalid) in [
        ("generation", json!("")),
        ("generation", json!("wrong")),
        ("version", json!(1)),
        ("scope", json!(-1)),
        ("mode", json!("undo")),
        ("mode", json!("replace")),
        ("id", json!(2)),
        ("ids", json!([])),
        ("ids", json!([3, 3])),
        ("ids", json!([1])),
        ("ids", json!([3, 2])),
    ] {
        let mut bad = add.clone();
        bad[field] = invalid;
        assert!(rpc(&lib, bad).is_err());
    }
    for (field, invalid) in [
        ("id", json!("note")),
        ("kind", json!("note")),
        ("done", json!(true)),
        ("item", json!(1)),
        ("item", json!(2)),
        ("item", json!(42)),
    ] {
        let mut bad = add.clone();
        bad["scene"]["nodes"][0][field] = invalid;
        assert!(rpc(&lib, bad).is_err());
    }
    assert_eq!(before, read()?);
    add["ids"] = json!([1, 3]);
    let changed = rpc(&lib, add.clone())?;
    assert!(rpc(&lib, add.clone()).is_err());
    let after = read()?;
    assert_eq!(after["name"], "Map");
    assert_eq!(after["scene"]["edges"], before["scene"]["edges"]);
    assert_eq!(
        &after["scene"]["nodes"].as_array().unwrap()[..3],
        before["scene"]["nodes"].as_array().unwrap()
    );
    assert_eq!(after["scene"]["nodes"][3]["item"], 3);
    assert_eq!(marks(&lib, 1)?, vec![1]);
    let mut undo = add;
    undo["mode"] = json!("undo");
    undo["version"] = changed["version"].clone();
    let mut wrong = undo.clone();
    wrong["scene"]["nodes"][0]["id"] = json!("other");
    assert!(rpc(&lib, wrong).is_err());
    let undone = rpc(&lib, undo.clone())?;
    assert!(rpc(&lib, undo).is_err());
    assert_eq!(read()?["scene"], before["scene"]);
    assert_eq!(state["items"], rpc(&lib, json!({"op":"state"}))?["items"]);
    let versions = versions(&*lib.conn()?, 1)?;
    assert_eq!(versions["versions"][0]["version"], changed["version"]);
    assert_eq!(versions["versions"][1]["version"], before["version"]);
    assert_eq!(undone["version"], read()?["version"]);
    Ok(())
}

#[test]
fn placement_checks_the_whole_batch_even_when_only_a_card_has_changed() -> Result<()> {
    let (_dir, lib) = sample()?;
    let generation = generation(&*lib.conn()?)?;
    let mut add = batch(&generation);
    add["ids"] = json!([3, 1]);
    add["scene"]["nodes"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"first","kind":"card","item":1,"w":236,"h":202}));
    rpc(&lib, json!({"op":"trash","ids":[1],"trashed":true}))?;
    assert!(rpc(&lib, add.clone()).is_err());
    assert_eq!(rpc(&lib, json!({"op":"state"}))?["boards"], json!([]));
    rpc(&lib, json!({"op":"trash","ids":[1],"trashed":false}))?;
    let created = rpc(&lib, add.clone())?;
    assert!(rpc(&lib, add.clone()).is_err());
    let read = || rpc(&lib, json!({"op":"board","id":created["id"]}));
    let before = read()?;
    assert_eq!(before["scene"]["nodes"][0]["item"], 3);
    assert_eq!(before["scene"]["nodes"][1]["item"], 1);
    let mut undo = add;
    undo["mode"] = json!("undo");
    undo["id"] = created["id"].clone();
    undo["version"] = created["version"].clone();
    let renamed = rpc(
        &lib,
        json!({"op":"renameBoard","id":created["id"],"name":"Renamed","version":created["version"]}),
    )?;
    assert!(rpc(&lib, undo.clone()).is_err());
    assert_eq!(before["scene"], read()?["scene"]);
    rpc(
        &lib,
        json!({"op":"trashBoard","id":created["id"],"version":renamed["version"]}),
    )?;
    assert!(rpc(&lib, undo).is_err());
    Ok(())
}
