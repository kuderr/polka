use super::*;
use crate::store::{generation, Library, Shared};
use tempfile::tempdir;

fn rpc(lib: &Shared, mut request: Value) -> Result<Value> {
    request["generation"] = json!(generation(&*lib.conn()?)?);
    request["board_format"] = json!(4);
    lib.execute(serde_json::from_value(request)?)
}
fn board(lib: &Shared, name: &str, nodes: Value) -> Result<i64> {
    Ok(rpc(
        lib,
        json!({"op":"saveBoard","name":name,"scene":{"nodes":nodes,"edges":[]}}),
    )?["id"]
        .as_i64()
        .unwrap())
}
fn note(id: &str) -> Value {
    json!({"id":id,"kind":"note","text":"Source\ncaption","w":200,"h":120})
}
fn link(id: &str, board: i64, target: Option<&str>) -> Value {
    let mut node = note(id);
    node["link"] = json!({"board":board});
    if let Some(target) = target {
        node["link"]["node"] = json!(target);
    }
    node
}
fn read(lib: &Shared, id: i64) -> Result<Value> {
    rpc(lib, json!({"op":"board","id":id}))
}
fn incoming(lib: &Shared, id: i64) -> Result<Value> {
    rpc(lib, json!({"op":"boardBacklinks","id":id}))
}

#[test]
fn live_backlinks_follow_lifecycle_without_mutating_scenes_or_versions() -> Result<()> {
    let dir = tempdir()?;
    let lib = Library::open(dir.path().into())?;
    let target = board(&lib, "Destination", json!([note("anchor")]))?;
    assert_eq!(
        incoming(&lib, target)?,
        json!({"links":[],"offset":0,"total":0})
    );
    let source = board(
        &lib,
        "Source",
        json!([link("z", target, None), link("a", target, Some("anchor"))]),
    )?;
    let mut destination = read(&lib, target)?;
    destination["op"] = json!("saveBoard");
    destination["scene"]["nodes"]
        .as_array_mut()
        .unwrap()
        .push(link("self", target, Some("anchor")));
    rpc(&lib, destination)?;
    let second = board(&lib, "Another", json!([link("b", target, None)]))?;
    let before = [
        read(&lib, target)?,
        read(&lib, source)?,
        read(&lib, second)?,
    ];
    let changes = lib.conn()?.total_changes();
    let page = incoming(&lib, target)?;
    assert_eq!(page["total"], 4);
    assert_eq!(page["links"][0]["board"], target);
    assert_eq!(
        page["links"][1],
        json!({"board":source,"node":"a","target":"anchor","text":"Source caption"})
    );
    assert!(page["links"][2].get("target").is_none());
    assert!(page.get("next").is_none());
    assert_eq!(
        before,
        [
            read(&lib, target)?,
            read(&lib, source)?,
            read(&lib, second)?
        ]
    );
    assert_eq!(changes, lib.conn()?.total_changes());
    rpc(
        &lib,
        json!({"op":"renameBoard","id":source,"version":before[1]["version"],"name":"Renamed"}),
    )?;
    assert_eq!(incoming(&lib, target)?, page); // Names come from library metadata, not this payload.
    let version = read(&lib, source)?["version"].clone();
    rpc(
        &lib,
        json!({"op":"trashBoard","id":source,"version":version}),
    )?;
    assert_eq!(incoming(&lib, target)?["total"], 2);
    let trash = rpc(&lib, json!({"op":"state"}))?["trashedBoards"]
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["id"] == source)
        .unwrap()
        .clone();
    rpc(
        &lib,
        json!({"op":"restoreBoard","id":source,"version":trash["version"]}),
    )?;
    assert_eq!(incoming(&lib, target)?, page);
    let version = read(&lib, source)?["version"].clone();
    rpc(
        &lib,
        json!({"op":"trashBoard","id":source,"version":version}),
    )?;
    let trash = rpc(&lib, json!({"op":"state"}))?["trashedBoards"]
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["id"] == source)
        .unwrap()
        .clone();
    rpc(
        &lib,
        json!({"op":"purgeBoard","id":source,"version":trash["version"]}),
    )?;
    assert_eq!(incoming(&lib, target)?["total"], 2);
    // Removing a target anchor does not erase the incoming reference.
    let mut destination = read(&lib, target)?;
    destination["op"] = json!("saveBoard");
    destination["scene"]["nodes"]
        .as_array_mut()
        .unwrap()
        .retain(|n| n["id"] != "anchor");
    rpc(&lib, destination)?;
    assert_eq!(incoming(&lib, target)?["links"][0]["target"], "anchor");
    let version = read(&lib, target)?["version"].clone();
    rpc(
        &lib,
        json!({"op":"trashBoard","id":target,"version":version}),
    )?;
    assert!(incoming(&lib, target).is_err());
    let trash = rpc(&lib, json!({"op":"state"}))?["trashedBoards"]
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["id"] == target)
        .unwrap()
        .clone();
    rpc(
        &lib,
        json!({"op":"restoreBoard","id":target,"version":trash["version"]}),
    )?;
    assert_eq!(incoming(&lib, target)?["total"], 2);
    assert!(incoming(&lib, 999_999).is_err());
    let mut request = json!({"op":"boardBacklinks","id":target,"generation":"stale"});
    assert!(lib
        .execute(serde_json::from_value(request.clone())?)
        .is_err());
    request["offset"] = json!(-1);
    assert!(serde_json::from_value::<crate::store::Request>(request).is_err());
    Ok(())
}

#[test]
fn backlink_paging_is_bounded_deterministic_and_contains_no_scene() -> Result<()> {
    let dir = tempdir()?;
    let lib = Library::open(dir.path().into())?;
    let target = board(&lib, "Target", json!([]))?;
    let nodes: Vec<_> = (0..137)
        .rev()
        .map(|i| {
            let mut node = link(&format!("link-{i:03}"), target, None);
            node["text"] = json!("x".repeat(400));
            node
        })
        .collect();
    board(&lib, "Many", json!(nodes))?;
    let first = incoming(&lib, target)?;
    assert_eq!(first["total"], 137);
    assert_eq!(first["links"].as_array().unwrap().len(), 60);
    assert_eq!(first["next"], 60);
    assert_eq!(first["links"][0]["node"], "link-000");
    let last = rpc(
        &lib,
        json!({"op":"boardBacklinks","id":target,"offset":60,"limit":1000}),
    )?;
    assert_eq!(last["links"].as_array().unwrap().len(), 77);
    assert_eq!(last["links"][0]["node"], "link-060");
    assert!(last.get("next").is_none());
    let capped = rpc(
        &lib,
        json!({"op":"boardBacklinks","id":target,"limit":1000}),
    )?;
    assert_eq!(capped["links"].as_array().unwrap().len(), 100);
    assert_eq!(capped["links"][0]["text"].as_str().unwrap().len(), 200);
    assert_eq!(capped["links"][0].as_object().unwrap().len(), 3);
    let past = rpc(
        &lib,
        json!({"op":"boardBacklinks","id":target,"offset":1000}),
    )?;
    assert_eq!(past["links"], json!([]));
    assert_eq!(past["total"], 137);
    Ok(())
}

#[test]
fn block_counts_and_exact_pages_are_derived_without_reverse_writes() -> Result<()> {
    let dir = tempdir()?;
    let lib = Library::open(dir.path().into())?;
    let target = board(
        &lib,
        "Target",
        json!([note("anchor"), note("Anchor"), note("removed")]),
    )?;
    let counts = |id| rpc(&lib, json!({"op":"boardBacklinks","id":id,"mode":"counts"}));
    assert_eq!(counts(target)?, json!({"counts":{}}));
    let nodes: Vec<_> = (0..151)
        .rev()
        .map(|i| {
            let node = match i {
                0..=136 => Some("anchor"),
                137..=141 => Some("Anchor"),
                142..=143 => Some("removed"),
                _ => None,
            };
            link(&format!("source-{i:03}"), target, node)
        })
        .collect();
    let source = board(&lib, "Source", json!(nodes))?;
    let mut destination = read(&lib, target)?;
    destination["op"] = json!("saveBoard");
    destination["scene"]["nodes"]
        .as_array_mut()
        .unwrap()
        .retain(|n| n["id"] != "removed");
    rpc(&lib, destination)?;
    let before = [read(&lib, target)?, read(&lib, source)?];
    let changes = lib.conn()?.total_changes();
    let expected = json!({"counts":{"anchor":137,"Anchor":5}});
    assert_eq!(counts(target)?, expected);
    // Summary is independent of pagination and contains no source payloads.
    assert_eq!(
        rpc(
            &lib,
            json!({"op":"boardBacklinks","id":target,"mode":"counts","offset":60,"limit":1})
        )?,
        expected
    );
    assert_eq!(incoming(&lib, target)?["total"], 151);
    let exact = |node: &str, offset, limit| {
        rpc(
            &lib,
            json!({
                "op":"boardBacklinks","id":target,"node":node,"offset":offset,"limit":limit
            }),
        )
    };
    let first = exact("anchor", 0, 60)?;
    assert_eq!(first["total"], 137);
    assert_eq!(first["next"], 60);
    assert_eq!(first["links"].as_array().unwrap().len(), 60);
    assert_eq!(first["links"][0]["node"], "source-000");
    let second = exact("anchor", 60, 60)?;
    assert_eq!(second["links"][0]["node"], "source-060");
    assert_eq!(second["next"], 120);
    let last = exact("anchor", 120, 60)?;
    assert_eq!(last["links"].as_array().unwrap().len(), 17);
    assert_eq!(last["links"][16]["node"], "source-136");
    assert!(last.get("next").is_none());
    for page in [&first, &second, &last] {
        for entry in page["links"].as_array().unwrap() {
            assert_eq!(entry["target"], "anchor");
            assert_eq!(entry["board"], source);
            assert_eq!(entry.as_object().unwrap().len(), 4);
        }
    }
    assert_eq!(
        exact("anchor", 0, 1000)?["links"].as_array().unwrap().len(),
        100
    );
    assert_eq!(exact("anchor", 0, 0)?["links"].as_array().unwrap().len(), 1);
    assert_eq!(exact("anchor", 1000, 60)?["links"], json!([]));
    assert_eq!(exact("Anchor", 0, 60)?["total"], 5);
    assert_eq!(exact("removed", 0, 60)?["total"], 2);
    for missing in ["", "ANCHOR", "anchor' OR 1=1 --"] {
        assert_eq!(
            exact(missing, 0, 60)?,
            json!({"links":[],"offset":0,"total":0})
        );
    }
    assert_eq!(counts(target)?, expected);
    assert_eq!(before, [read(&lib, target)?, read(&lib, source)?]);
    assert_eq!(changes, lib.conn()?.total_changes());
    assert!(lib
        .execute(serde_json::from_value(json!({
            "op":"boardBacklinks","id":target,"mode":"counts","generation":"stale"
        }))?)
        .is_err());
    rpc(
        &lib,
        json!({"op":"trashBoard","id":source,"version":before[1]["version"]}),
    )?;
    assert_eq!(counts(target)?, json!({"counts":{}}));
    assert_eq!(exact("anchor", 0, 60)?["total"], 0);
    assert!(counts(999_999).is_err());
    Ok(())
}
