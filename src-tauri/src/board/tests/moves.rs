use super::*;
use crate::store::generation;

#[test]
fn moving_an_imported_board_keeps_identity_progress_history_and_shared_cards() -> Result<()> {
    let (dir, lib) = sample()?;
    let generation = generation(&*lib.conn()?)?;
    let source = rpc(&lib, json!({"op":"folder","name":"Imported"}))?["id"].clone();
    let dest = rpc(&lib, json!({"op":"folder","name":"Course"}))?["id"].clone();
    rpc(&lib, json!({"op":"move","folder":source,"ids":[1,2]}))?;
    let mut scene = create("Light");
    scene["scope"] = source.clone();
    rpc(&lib, scene.clone())?;
    scene["scope"] = dest.clone();
    rpc(&lib, scene)?;
    let first = rpc(&lib, json!({"op":"board","id":1}))?;
    let token = rpc(
        &lib,
        json!({"op":"boardSnapshot","id":1,"generation":generation,"version":first["version"]}),
    )?["token"]
        .clone();
    let checkpoint = rpc(
        &lib,
        json!({"op":"saveBoardPoint","id":1,"generation":generation,"version":first["version"],"name":"Named","history_token":token}),
    )?;
    let request = json!({"op":"moveBoard","id":1,"scope":dest,"generation":generation,"version":checkpoint["version"]});
    for (field, val) in [
        ("id", json!(0)),
        ("version", first["version"].clone()),
        ("generation", json!("")),
        ("generation", json!("different")),
        ("scope", json!(-2)),
        ("scope", json!(888888)),
    ] {
        let mut bad = request.clone();
        bad[field] = val;
        assert!(rpc(&lib, bad).is_err());
    }
    let before = rpc(&lib, json!({"op":"state"}))?;
    let moved = rpc(&lib, request.clone())?;
    assert_eq!(moved["name"], "Light · 2");
    assert_eq!(moved["scope"], dest);
    assert_eq!(moved["id"], 1);
    assert!(rpc(&lib, request).is_err());
    let after = rpc(&lib, json!({"op":"state"}))?;
    assert_eq!(after["items"], before["items"]);
    assert_eq!(after["treeMoves"], true);
    let unchanged = rpc(
        &lib,
        json!({"op":"moveBoard","id":1,"version":moved["version"],"scope":dest,"generation":generation}),
    )?;
    assert_eq!(unchanged["changed"], false);
    assert_eq!(unchanged["version"], moved["version"]);
    rpc(&lib, json!({"op":"deleteFolder","id":source}))?;
    drop(lib);
    let lib = Library::open(dir.path().into())?;
    let final_board = rpc(&lib, json!({"op":"board","id":1}))?;
    assert_eq!(final_board["scope"], dest);
    assert_eq!(final_board["scene"], first["scene"]);
    assert_eq!(marks(&lib, 1)?, vec![1]);
    let points = rpc(
        &lib,
        json!({"op":"boardTimeline","id":1,"generation":generation,"version":moved["version"]}),
    )?;
    assert!(points.to_string().contains("Named"));
    let state = rpc(&lib, json!({"op":"state"}))?;
    assert!(state["items"]
        .as_array()
        .unwrap()
        .iter()
        .all(|i| i["folder"] == 0));
    let mut version = moved["version"].clone();
    for scope in [-1, 0] {
        let v = rpc(
            &lib,
            json!({"op":"moveBoard","id":1,"scope":scope,"version":version,"generation":generation}),
        )?;
        assert_eq!(v["scope"], scope);
        version = v["version"].clone();
    }
    Ok(())
}

#[test]
fn tree_gestures_cannot_overwrite_a_rename_or_reparent_into_descendants() -> Result<()> {
    let (_dir, lib) = sample()?;
    let generation = generation(&*lib.conn()?)?;
    for (name, folder) in [("Parent", 0), ("Child", 1), ("Grandchild", 2), ("Other", 0)] {
        rpc(&lib, json!({"op":"folder","name":name,"folder":folder}))?;
    }
    let change = json!({"op":"moveFolder","id":1,"scope":0,"folder":4,"name":"Parent","generation":generation});
    for (field, val) in [
        ("id", json!(0)),
        ("scope", json!(4)),
        ("generation", json!("")),
        ("generation", json!("unknown")),
        ("name", json!("Unintended rename")),
        ("folder", json!(1)),
        ("folder", json!(3)),
        ("folder", json!(-1)),
        ("folder", json!(11111)),
    ] {
        let mut bad = change.clone();
        bad[field] = val;
        assert!(rpc(&lib, bad).is_err());
    }
    rpc(&lib, change.clone())?;
    assert!(rpc(&lib, change).is_err());
    let state = rpc(&lib, json!({"op":"state"}))?;
    let rows = state["folders"].as_array().unwrap();
    assert_eq!(rows.len(), 4);
    assert_eq!(rows.iter().find(|f| f["id"] == 1).unwrap()["parent"], 4);
    assert_eq!(rows.iter().find(|f| f["id"] == 3).unwrap()["parent"], 2);
    Ok(())
}
