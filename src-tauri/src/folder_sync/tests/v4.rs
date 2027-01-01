//! Exercise the real catalog writer, both readers and the conflict ZIP path.
use super::*;
use crate::store::{entity_version, generation};
use std::fs::File;

fn request(lib: &Shared, mut input: Value) -> Result<Value> {
    input["generation"] = json!(generation(&*lib.conn()?)?);
    if input["op"] == "saveBoard" {
        input["board_format"] = json!(4);
    }
    call(lib, input)
}

fn version(lib: &Shared, kind: &str, id: i64) -> Result<i64> {
    entity_version(&*lib.conn()?, kind, id)
}

fn populate(lib: &Shared) -> Result<()> {
    for input in [
        json!({"op":"folder","name":"Root"}),
        json!({"op":"folder","name":"Child","folder":1}),
        json!({"op":"createTag","name":"World","color":"#bbaacc"}),
        json!({"op":"createTag","name":"Свет"}),
        json!({"op":"add","folder":1,"plan":1,"items":[
            {"body":"Shared","tag_ids":[1,2]}, {"body":"Later","tag_ids":[2]}
        ]}),
    ] {
        request(lib, input)?;
    }
    lib.upload(1, "sample.txt", 0, b"fixture", 0)?;
    for input in [
        json!({"op":"arrange","scope":1,"ids":[3,1,2]}),
        json!({"op":"plan","name":"Practice"}),
        json!({"op":"addSteps","plan":2,"ids":[2,3,1]}),
        json!({"op":"done","plan":2,"id":2,"done":true}),
        json!({"op":"saveBoard","name":"Overview","scope":1,"scene":{
            "nodes":[{"id":"a","kind":"note","w":160,"h":60,"text":"Private history"}],
            "edges":[]
        }}),
        json!({"op":"saveBoard","name":"Detail","scope":1,"scene":{
            "nodes":[{"id":"b","kind":"card","item":2,"w":180,"h":140,"done":true},
                     {"id":"c","kind":"note","w":160,"h":60,"link":{"board":1,"node":"a"}}],
            "edges":[], "pins":[{"tag":1}]
        }}),
    ] {
        request(lib, input)?;
    }
    request(
        lib,
        json!({"op":"saveBoard","name":"Overview","scope":1,"id":1,
            "version":version(lib,"board",1)?,"scene":{
                "nodes":[{"id":"a","kind":"card","item":1,"x":12.25,"w":180,"h":140,"done":true},
                         {"id":"more","kind":"note","w":160,"h":60,"tagIds":[2],"link":{"board":2,"node":"b"}},
                         {"id":"shared","kind":"text","w":120,"h":70,"common":true}],
                "edges":[{"id":"ab","from":"a","to":"more","text":"Next","tagIds":[1]}],
                "pins":[{"tag":2,"color":"#112233"},{"tag":1}]
            }
        }),
    )?;
    request(lib, json!({"op":"trash","ids":[2],"trashed":true}))?;
    request(
        lib,
        json!({"op":"trashBoard","id":2,"version":version(lib,"board",2)?}),
    )?;
    request(
        lib,
        json!({"op":"deleteTag","id":2,"version":version(lib,"tag",2)?}),
    )?;
    request(lib, json!({"op":"deletePlan","id":2}))?;
    request(lib, json!({"op":"deleteFolder","id":1}))?;
    lib.conn()?.execute(
        "INSERT INTO agent_receipts VALUES('request','local-digest','local-result')",
        [],
    )?;
    Ok(())
}

fn assert_recovered(lib: &Shared) -> Result<()> {
    for (mode, id) in [("folder", 1), ("study_list", 2)] {
        let v = version(lib, mode, id)?;
        request(
            lib,
            json!({"op":"restoreGroup","mode":mode,"id":id,"version":v}),
        )?;
        assert!(version(lib, mode, id)? > v);
    }
    request(
        lib,
        json!({"op":"restoreBoard","id":2,"version":version(lib,"board",2)?}),
    )?;
    request(
        lib,
        json!({"op":"restoreTag","id":2,"version":version(lib,"tag",2)?}),
    )?;
    request(lib, json!({"op":"trash","ids":[2],"trashed":false}))?;
    let current = content(lib)?;
    assert_eq!(current["folders"][1]["parent"], 1);
    assert_eq!(current["orders"][0]["ids"], json!([3, 1, 2]));
    assert_eq!(current["orders"][0]["scope"], 1);
    assert_eq!(current["itemTags"], json!([[1, 1], [1, 2], [2, 2]]));
    assert_eq!(current["boards"][1]["scope"], 1);
    assert_eq!(current["boards"][1]["done"], json!([2]));
    assert_eq!(
        current["boards"][0]["scene"]["nodes"][1]["link"],
        json!({"board":2,"node":"b"})
    );
    assert_eq!(
        current["steps"][2],
        json!({"done":1,"item":2,"position":1,"plan":2})
    );
    assert!(current.get("entityTrash").is_none());
    assert!(current.get("trashedBoards").is_none());
    Ok(())
}

#[test]
fn restores_complete_graph_then_replaces_private_history_without_echo() -> Result<()> {
    let dir = tempdir()?;
    let cloud = tempdir()?;
    let source = Library::open(dir.path().join("source"))?;
    populate(&source)?;
    let snapshot = source.archive_snapshot()?;
    assert_eq!(snapshot["format"], 4);
    assert_eq!(snapshot["boards"][0]["done"], json!([1]));
    assert_eq!(snapshot["trashedBoards"][0]["done"], json!([2]));
    assert_eq!(snapshot["tags"][1]["trashed"], 1);
    assert_eq!(
        snapshot["entityTrash"]["folders"][0]["order"]["ids"],
        json!([3, 1, 2])
    );
    assert!(snapshot["tags"][0].get("version").is_none());

    let zip = backup::backup(source.clone())?;
    let mut reader = zip::ZipArchive::new(zip.reopen()?)?;
    let file: Value = serde_json::from_reader(reader.by_name("library.json")?)?;
    assert_eq!(file, snapshot);
    let encoded = file.to_string();
    for secret in [
        &source.key,
        &source.clip,
        "Private history",
        "local-result",
        "agentMode",
        "generation",
        "identity",
    ] {
        assert!(!encoded.contains(secret));
    }
    assert_eq!(connect(&source, cloud.path())?["state"], "ready");
    let heads = inspect(&source, cloud.path())?;
    assert_eq!(frontier(&heads)[0].format, 2);
    let peer = Library::open(dir.path().join("peer"))?;
    let copy = Library::open(dir.path().join("copy"))?;
    for (target, from_zip) in [(&copy, true), (&peer, false)] {
        let generation_before = generation(&*target.conn()?)?;
        let initial = target.sync_token();
        if from_zip {
            assert_eq!(backup::restore(target.clone(), zip.reopen()?)?, 3);
        } else {
            assert_eq!(connect(target, cloud.path())?["state"], "changed");
            assert_eq!(tick(target)?["state"], "ready");
            assert!(heads == inspect(target, cloud.path())?);
        }
        assert_ne!(generation(&*target.conn()?)?, generation_before);
        assert_ne!(target.sync_token().0, initial.0);
        assert!(call(
            target,
            json!({"op":"add","items":[{"body":"stale"}],"generation":generation_before})
        )
        .is_err());
        assert_eq!(content(target)?, content(&source)?);
        assert_eq!(fs::read(target.file(&hash(b"fixture"))?)?, b"fixture");
        assert_eq!(version(target, "tag", 2)?, 1);
        assert!(!target
            .conn()?
            .prepare("SELECT 1 FROM board_history UNION ALL SELECT 1 FROM agent_receipts")?
            .exists([])?);
        assert_recovered(target)?;
    }
    assert!(source
        .conn()?
        .prepare("SELECT 1 FROM board_history")?
        .exists([])?);
    let old = generation(&*source.conn()?)?;
    tick(&peer)?;
    assert_eq!(tick(&source)?["state"], "changed");
    assert_ne!(generation(&*source.conn()?)?, old);
    assert_eq!(content(&source)?, content(&peer)?);
    assert!(!source
        .conn()?
        .prepare("SELECT 1 FROM board_history UNION ALL SELECT 1 FROM agent_receipts")?
        .exists([])?);
    Ok(())
}

#[test]
fn legacy_digest_and_extensions_have_unambiguous_versions() -> Result<()> {
    let dir = tempdir()?;
    let lib = Library::open(dir.path().join("original"))?;
    let mut plain = lib.archive_snapshot()?;
    let catalog = Catalog::new(plain.clone())?;
    assert_eq!(catalog.header_format(), 1);
    assert!(catalog.empty);
    assert_eq!(catalog.digest,hash(r#"{"boards":[],"folders":[],"format":3,"items":[],"orders":[],"plans":[{"id":1,"name":"На сегодня"}],"steps":[]}"#.as_bytes()));
    for key in ["trashedBoards", "tags", "itemTags"] {
        assert!(plain.get(key).is_none());
        plain[key] = json!([]);
    }
    assert_eq!(Catalog::new(plain)?.digest, catalog.digest);
    for extension in [
        json!({"tags":[{}]}),
        json!({"itemTags":[[1,2]]}),
        json!({"entityTrash":{"folders":[{}]}}),
        json!({"boards":[{"scene":{"pins":[{"tag":1}]}}]}),
        json!({"boards":[{"scene":{"nodes":[{"common":true}]}}]}),
        json!({"boards":[{"scene":{"nodes":[{"link":{"board":9}}]}}]}),
        json!({"boards":[{"scene":{"nodes":[{"tagIds":[1]}]}}]}),
        json!({"boards":[{"scene":{"edges":[{"tagIds":[1]}]}}]}),
    ] {
        assert_eq!(backup::archive_format(&extension), 4);
        let mut downgraded = extension;
        for format in 1..=3 {
            downgraded["format"] = json!(format);
            assert!(backup::check_format(&downgraded).is_err());
        }
    }
    Ok(())
}

#[test]
fn metadata_only_libraries_resist_automatic_overwrite_and_survive_conflicts() -> Result<()> {
    for (kind, id) in [("tag", 1), ("folder", 1), ("study_list", 2)] {
        let dir = tempdir()?;
        let cloud = tempdir()?;
        let a = Library::open(dir.path().join("a"))?;
        let b = Library::open(dir.path().join("b"))?;
        let empty = backup::backup(a.clone())?;
        for (db, name) in [(&a, "First"), (&b, "Second")] {
            let op = match kind {
                "folder" => "folder",
                "study_list" => "plan",
                _ => "createTag",
            };
            request(db, json!({"op":op,"name":name}))?;
            let delete = match kind {
                "folder" => "deleteFolder",
                "study_list" => "deletePlan",
                _ => "deleteTag",
            };
            request(
                db,
                json!({"op":delete,"id":id,"version":version(db,kind,id)?}),
            )?;
            let original = content(db)?;
            assert_eq!(original["format"], 4);
            assert!(!Catalog::new(original.clone())?.empty);
            assert!(backup::restore(db.clone(), empty.reopen()?).is_err());
            assert_eq!(content(db)?, original);
        }
        let first = content(&a)?;
        let second = content(&b)?;
        connect(&a, cloud.path())?;
        let conflict = connect(&b, cloud.path())?;
        assert_eq!(conflict["state"], "conflict");
        assert_eq!(content(&b)?, second);
        let resolved = run(&b, choose(&conflict, false), true)?;
        assert_eq!(resolved["state"], "changed");
        assert_eq!(content(&b)?, first);
        let mut count = 0;
        for entry in fs::read_dir(resolved["backups"].as_str().unwrap())? {
            let entry = entry?;
            let local = entry
                .file_name()
                .to_string_lossy()
                .starts_with("polka-local-");
            let recovered = Library::open(dir.path().join(format!("saved-{count}")))?;
            backup::restore(recovered.clone(), File::open(entry.path())?)?;
            let expected = if local { &second } else { &first };
            assert_eq!(&content(&recovered)?, expected);
            let op = if kind == "tag" {
                "restoreTag"
            } else {
                "restoreGroup"
            };
            let v = version(&recovered, kind, id)?;
            request(&recovered, json!({"op":op,"mode":kind,"id":id,"version":v}))?;
            assert!(version(&recovered, kind, id)? > v);
            count += 1;
        }
        assert_eq!(count, 2);
    }
    Ok(())
}

// Recompute the header after deliberate changes. A bad digest would
// not exercise the schema validator or the transactional replacement path.
fn rewrite_head(root: &Path, original: &Head, format: u8, state: &Value) -> Result<()> {
    let mut head = original.clone();
    head.format = format;
    let data = serde_json::to_vec(state)?;
    head.bytes = data.len() as u64;
    head.digest = hash(&data);
    let checksum = hash(&serde_json::to_vec(&head)?);
    let mut out = serde_json::to_vec(&json!({"head":head,"checksum":checksum}))?;
    out.push(b'\n');
    out.extend(data);
    fs::write(root.join(format!("Polka/heads/{}.polka", head.writer)), out)?;
    Ok(())
}

#[test]
fn rejects_future_or_inconsistent_headers_before_copying_attachments() -> Result<()> {
    let temp = tempdir()?;
    let cloud = tempdir()?;
    let from = Library::open(temp.path().join("from"))?;
    let to = Library::open(temp.path().join("to"))?;
    populate(&from)?;
    connect(&from, cloud.path())?;
    let heads = inspect(&from, cloud.path())?;
    let head = frontier(&heads)[0];
    let data = content(&from)?;
    let before = to.sync_token();
    for (header, expected) in [(3, "unsupported"), (1, "damaged")] {
        rewrite_head(cloud.path(), head, header, &data)?;
        assert_eq!(
            connect(&to, cloud.path()).unwrap_err().to_string(),
            expected
        );
        assert_eq!(to.sync_token(), before);
        assert!(!to.file(&hash(b"fixture"))?.exists());
    }
    rewrite_head(cloud.path(), head, 2, &data)?;
    assert_eq!(tick(&to)?["state"], "changed");
    assert_eq!(content(&to)?, data);
    Ok(())
}

#[test]
fn malformed_v4_data_rolls_back_zip_and_folder_and_cannot_win_a_conflict() -> Result<()> {
    let temp = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(temp.path().join("a"))?;
    let b = Library::open(temp.path().join("b"))?;
    let copy = Library::open(temp.path().join("copy"))?;
    populate(&a)?;
    connect(&a, cloud.path())?;
    connect(&b, cloud.path())?;
    add(&a, "Different revision")?;
    tick(&a)?;
    let heads = inspect(&a, cloud.path())?;
    let head = frontier(&heads)[0];
    let state = content(&a)?;
    let before = content(&b)?;
    let token = b.sync_token();
    let empty = copy.archive_snapshot()?;
    let first = copy.sync_token();
    let generation_before = generation(&*b.conn()?)?;
    for (pointer, value) in [
        ("/format", json!(5)),
        ("/format", json!(3)),
        ("/tags/1/id", json!(1)),
        ("/itemTags/0", json!([1, 2])),
        ("/itemTags/0", json!([99, 1])),
        ("/items/0/id", json!(i64::MAX)),
        ("/folders/0/name", json!("x".repeat(91))),
        ("/steps/0/position", json!(i64::MAX)),
        ("/boards/0/scene/nodes/1/link/board", json!(55)),
        ("/boards/0/scene/edges/0/tagIds/0", json!(55)),
        ("/trashedBoards/0/scene/pins/0/tag", json!(55)),
        ("/entityTrash/folders/0/parent", json!(1)),
        ("/entityTrash/folders/0/boards/0/id", json!(55)),
        ("/entityTrash/studyLists/0/steps/0/item", json!(55)),
    ] {
        let mut bad = state.clone();
        *bad.pointer_mut(pointer).context("fixture missing path")? = value;
        let archive = backup::snapshot_zip(&a, &bad, backup::LIMITS, |key| {
            Ok(File::open(a.file(key)?)?)
        })?;
        assert!(
            backup::restore(copy.clone(), archive.reopen()?).is_err(),
            "{pointer}"
        );
        assert_eq!(copy.archive_snapshot()?, empty);
        assert_eq!(copy.sync_token(), first);
        assert!(!copy.file(&hash(b"fixture"))?.exists());
        rewrite_head(cloud.path(), head, 2, &bad)?;
        let error = if bad["format"] == 5 {
            "unsupported"
        } else {
            "damaged"
        };
        assert_eq!(tick(&b).unwrap_err().to_string(), error, "{pointer}");
        assert_eq!(b.sync_token(), token);
        assert_eq!(generation(&*b.conn()?)?, generation_before);
        assert_eq!(content(&b)?, before);
    }
    add(&b, "Keep my changes")?;
    let original = content(&b)?;
    let conflict = tick(&b)?;
    assert_eq!(conflict["state"], "conflict");
    let remote = inspect(&b, cloud.path())?;
    for local in [true, false] {
        assert_eq!(
            run(&b, choose(&conflict, local), true)
                .unwrap_err()
                .to_string(),
            "damaged"
        );
        assert_eq!(content(&b)?, original);
        assert!(remote == inspect(&b, cloud.path())?);
    }
    Ok(())
}

#[test]
fn pre_v4_board_trash_upgrades_without_echo_and_gets_a_protected_conflict_zip() -> Result<()> {
    legacy_board(false)
}

#[test]
fn v3_strokes_upgrade_losslessly_without_echo_or_false_conflicts() -> Result<()> {
    legacy_board(true)
}

#[test]
fn parallel_v3_and_v4_heads_agree_only_when_the_geometry_matches_exactly() -> Result<()> {
    let temp = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(temp.path().join("source"))?;
    call(
        &a,
        json!({"op":"saveBoard","name":"Coordinates","scene":{"nodes":[
        {"id":"a","kind":"note","x":1.0/3.0,"w":200,"h":100}
    ],"edges":[]}}),
    )?;
    connect(&a, cloud.path())?;
    let original = content(&a)?;
    let heads = inspect(&a, cloud.path())?;
    let mut legacy = frontier(&heads)[0].clone();
    legacy.writer = files::uuid();
    legacy.clock = Clock::from([(legacy.writer.clone(), 1)]);
    let mut prior = original.clone();
    prior["format"] = json!(3);
    rewrite_head(cloud.path(), &legacy, 1, &prior)?;
    let before = inspect(&a, cloud.path())?;
    let b = Library::open(temp.path().join("matching"))?;
    assert_eq!(connect(&b, cloud.path())?["state"], "changed");
    assert_eq!(content(&b)?, original);
    assert_eq!(tick(&b)?["state"], "ready");
    assert!(inspect(&b, cloud.path())? == before);

    prior["boards"][0]["scene"]["nodes"][0]["x"] = json!((1.0_f64 / 3.0).next_up());
    rewrite_head(cloud.path(), &legacy, 1, &prior)?;
    let c = Library::open(temp.path().join("different"))?;
    assert_eq!(connect(&c, cloud.path())?["state"], "conflict");
    assert!(content(&c)?["boards"].as_array().unwrap().is_empty());
    Ok(())
}

#[test]
fn only_high_precision_geometry_requires_new_readers() -> Result<()> {
    let node = json!({"x":-999_999.999_999_999_f64,"y":1e-9,
        "w":16_383.999_999_999_f64,"h":1.000_000_001_f64,"weight":63.999_999_999_f64,
        "points":[[-99_999.999_999_999_f64,0.125],[1e-9,-1e-9]]});
    let original = json!({"format":3,"boards":[{"scene":{"nodes":[node],"edges":[]},
        "id":9_000_000_000_000_001i64}],"items":[{"body":"1.1234567890123456"}]});
    assert_eq!(backup::archive_format(&original), 3);
    for (field, number) in [
        ("x", -0.000_000_000_1),
        ("y", 1.0 / 3.0),
        ("w", 129.000_000_000_1),
        ("h", 64.000_000_000_1),
        ("weight", 2.000_000_000_1),
        ("points/1/0", -1e-11),
        ("points/1/1", 0.123_456_789_012_345_6),
    ] {
        let mut state = original.clone();
        let pointer = format!("/boards/0/scene/nodes/0/{field}");
        *state.pointer_mut(&pointer).unwrap() = json!(number);
        assert_eq!(backup::archive_format(&state), 4, "{field}");
        backup::check_format(&state)?;
        assert_eq!(state.pointer(&pointer), Some(&json!(number)));
    }
    Ok(())
}

fn legacy_board(precise: bool) -> Result<()> {
    let temp = tempdir()?;
    let cloud = tempdir()?;
    let a = Library::open(temp.path().join("old"))?;
    let b = Library::open(temp.path().join("new"))?;
    let points: Vec<_> = if precise {
        (1..=512)
            .map(|n| [n as f64 / 3.7, n as f64 / -9.1])
            .collect()
    } else {
        vec![[1.0, 0.125]]
    };
    let board = call(
        &a,
        json!({"op":"saveBoard","name":"Earlier draft","scene":{"nodes":[
            {"id":"a","kind":"ink","w":200,"h":100,"points":points}
        ],"edges":[]}}),
    )?;
    if !precise {
        call(
            &a,
            json!({"op":"trashBoard","id":board["id"],"version":board["version"]}),
        )?;
    }
    connect(&a, cloud.path())?;
    let original = content(&a)?;
    assert_eq!(original["format"], 4);
    if precise {
        assert_eq!(
            original["boards"][0]["scene"]["nodes"][0]["points"],
            json!(points)
        );
    }
    let mut old = original.clone();
    old["format"] = json!(3);
    let heads = inspect(&a, cloud.path())?;
    let source = frontier(&heads)[0];
    rewrite_head(cloud.path(), source, 1, &old)?;
    let legacy = inspect(&a, cloud.path())?;
    // Simulate reopening a connected pre-upgrade SQLite library.
    let mut profile = get(&a)?;
    profile.seen = legacy.clone();
    profile.base = frontier(&legacy)[0].digest.clone();
    profile.token = Token::default();
    profile.save(&*a.conn()?)?;
    assert_eq!(tick(&a)?["state"], "ready");
    assert!(legacy == inspect(&a, cloud.path())?);
    let restored = Library::open(temp.path().join("matching-zip"))?;
    let legacy_zip = backup::snapshot_zip(&a, &old, backup::LIMITS, |_| unreachable!())?;
    backup::restore(restored.clone(), legacy_zip.reopen()?)?;
    assert_eq!(content(&restored)?, original);
    let before = restored.sync_token();
    assert_eq!(connect(&restored, cloud.path())?["state"], "ready");
    assert_eq!(restored.sync_token(), before);
    assert_eq!(connect(&b, cloud.path())?["state"], "changed");
    assert_eq!(content(&b)?, original);
    assert_eq!(tick(&b)?["state"], "ready");
    assert!(legacy == inspect(&b, cloud.path())?);

    let c = Library::open(temp.path().join("local"))?;
    add(&c, "An independent branch")?;
    let choice = connect(&c, cloud.path())?;
    assert_eq!(choice["state"], "conflict");
    let result = run(&c, choose(&choice, false), true)?;
    assert_eq!(result["state"], "changed");
    let mut saved = 0;
    for entry in fs::read_dir(result["backups"].as_str().unwrap())? {
        let entry = entry?;
        if entry
            .file_name()
            .to_string_lossy()
            .starts_with("polka-folder-")
        {
            let mut reader = zip::ZipArchive::new(File::open(entry.path())?)?;
            let catalog: Value = serde_json::from_reader(reader.by_name("library.json")?)?;
            assert_eq!(catalog, original);
            saved += 1;
        }
    }
    assert_eq!(saved, 1);
    assert_eq!(frontier(&inspect(&c, cloud.path())?)[0].format, 2);
    Ok(())
}
