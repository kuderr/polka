use super::*;
use crate::store::{Library, Request};
use std::io::Read;

type Entries = BTreeMap<String, Vec<u8>>;

fn request(app: &Shared, data: Value) -> Result<Value> {
    app.execute(serde_json::from_value::<Request>(data)?)
}

fn selected(app: &Shared, ids: &[i64]) -> Result<Selection> {
    let generation = store::generation(&*app.conn()?)?;
    Ok(serde_json::from_value(
        json!({"generation":generation, "ids":ids, "name":"Разбор урока"}),
    )?)
}

fn entries(pack: &Prepared) -> Result<Entries> {
    let mut files = Entries::new();
    pack.visit_files(|name, size, input| {
        let mut bytes = Vec::new();
        input.read_to_end(&mut bytes)?;
        assert_eq!(size, bytes.len() as u64);
        assert!(files.insert(name.into(), bytes).is_none());
        Ok(())
    })?;
    Ok(files)
}

fn open(app: &Shared, files: &Entries) -> Result<Checked> {
    read_entries(
        app,
        files
            .iter()
            .map(|(name, data)| Ok((name.clone(), data.len() as u64, data.as_slice()))),
    )
}

#[test]
fn archive_and_directory_round_trip_and_one_note_changes_one_path() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let app = Library::open(dir.path().join("source"))?;
    let other = Library::open(dir.path().join("target"))?;
    request(
        &app,
        json!({"op":"add","items":[{"body":"Первый"},{"body":"Второй"}]}),
    )?;
    app.upload(0, "📄.txt", 0, b"stored file", 0)?;
    let selection = || selected(&app, &[3, 1, 2]);
    let first = export(&app, selection()?)?;
    let mut bytes = Vec::new();
    first.archive.reopen()?.read_to_end(&mut bytes)?;
    let mut again = Vec::new();
    export(&app, selection()?)?
        .archive
        .reopen()?
        .read_to_end(&mut again)?;
    assert_eq!(bytes, again);
    let summary = first.preview()?;
    assert_eq!(summary["bytes"], bytes.len());
    let before = entries(&first)?;
    assert_eq!(before.len(), 5);
    assert_eq!(
        summary["unpackedBytes"],
        before.values().map(Vec::len).sum::<usize>()
    );
    for (name, data) in &before {
        assert!(valid_path(name));
        if name.ends_with(".json") {
            assert!(data.starts_with(b"{\n  \"") && data.ends_with(b"\n"));
        }
    }

    let checked = reader::zip(&other, first.archive.reopen()?)?;
    let preview = checked.preview(&other)?;
    let by_name = open(&other, &before)?;
    assert_eq!(preview["digest"], by_name.preview(&other)?["digest"]);
    let imported = by_name.import(&other, preview["digest"].as_str().unwrap(), &[])?;
    assert_eq!(imported["ids"].as_array().unwrap().len(), 3);
    undo(&other, imported["undo"].as_str().unwrap())?;
    assert_eq!(request(&other, json!({"op":"state"}))?["items"], json!([]));
    request(
        &app,
        json!({"op":"edit","id":2,"title":"Второй","body":"Новый текст"}),
    )?;
    let after = entries(&export(&app, selection()?)?)?;
    let changed = before
        .keys()
        .filter(|key| before[*key] != after[*key])
        .cloned()
        .collect::<Vec<_>>();
    assert_eq!(changed, ["cards/2.json"]);
    Ok(())
}

fn modify(files: &Entries, path: &str, change: impl FnOnce(&mut Value)) -> Result<Entries> {
    let mut broken = files.clone();
    let mut value: Value = serde_json::from_slice(&files[path])?;
    change(&mut value);
    broken.insert(path.to_owned(), serde_json::to_vec(&value)?);
    Ok(broken)
}

#[test]
fn rejects_paths_lengths_extra_fields_and_wrong_hashes_without_touching_destination() -> Result<()>
{
    let root = tempfile::tempdir()?;
    let source = Library::open(root.path().join("from"))?;
    let target = Library::open(root.path().join("to"))?;
    source.upload(0, "chapter.txt", 0, b"correct", 0)?;
    target.upload(0, "own.txt", 0, b"already here", 0)?;
    let snapshot = target.archive_snapshot()?;
    let files = entries(&export(&source, selected(&source, &[1])?)?)?;
    let key = store::hash(b"correct");
    let path = format!("files/{key}");
    let card = "cards/1.json";

    for name in [
        "",
        "../manifest.json",
        "/manifest.json",
        "manifest.json.",
        "Manifest.json",
        "cards/01.json",
        "cards/+1.json",
        "boards/0.json",
        "boards/9007199254740992.json",
        "../files/payload",
        "files/../../escape",
        "files\\1",
        "C:\\outside",
        "cards//1.json",
        ".git/config",
        "cards/1.json\0evil",
        "files/%2F",
        "cards/1.json:secret",
        "cards/1.json/",
        &format!("files/{}", key.to_uppercase()),
    ] {
        assert!(!valid_path(name));
        let mut bad = files.clone();
        bad.insert(name.into(), b"x".to_vec());
        assert!(open(&target, &bad).is_err());
    }
    let missing = |name: &str| {
        let mut bad = files.clone();
        bad.remove(name);
        bad
    };
    for bad in [
        missing(&path),
        missing(card),
        missing("manifest.json"),
        modify(&files, "manifest.json", |m| m["cards"] = json!([1, 1]))?,
        modify(&files, "manifest.json", |m| m["version"] = json!(2))?,
        modify(&files, "manifest.json", |m| {
            m["identity"] = json!("private")
        })?,
        modify(&files, card, |c| c["size"] = json!(800))?,
        modify(&files, card, |c| c["id"] = json!(9))?,
        modify(&files, card, |c| c["filename"] = json!("../x.txt"))?,
        modify(&files, card, |c| c["filename"] = json!("C:\\Users\\raw"))?,
        modify(&files, card, |c| c["filename"] = json!("C:drive"))?,
        modify(&files, card, |c| c["kind"] = json!("image"))?,
        modify(&files, card, |c| c["cover"] = json!(key))?,
        modify(&files, card, |c| c["body"] = json!("hidden"))?,
        modify(&files, card, |c| c["trashed"] = json!(0))?,
        modify(&files, card, |c| c["attachment"] = json!("../outside"))?,
    ] {
        assert!(open(&target, &bad).is_err());
    }
    let mut bad = files.clone();
    bad.insert(path.clone(), b"changed".to_vec());
    assert!(open(&target, &bad).is_err());
    let mut bad = files.clone();
    bad.insert(
        format!("files/{}", store::hash(b"extra")),
        b"extra".to_vec(),
    );
    assert!(open(&target, &bad).is_err());

    // Repeated paths must be rejected even when a ZIP reader might otherwise
    // represent them as one entry in a name map.
    let mut rows = files
        .iter()
        .map(|(name, data)| (name.clone(), data.len() as u64, data.as_slice()))
        .collect::<Vec<_>>();
    rows.push(rows[0].clone());
    assert!(read_entries(&target, rows.into_iter().map(Ok)).is_err());

    struct NeverRead;
    impl Read for NeverRead {
        fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
            panic!("a rejected length must be checked before reading")
        }
    }
    for (name, len) in [
        (path.as_str(), u64::MAX),
        (card, MAX_JSON + 1),
        (card, 0),
        (path.as_str(), MAX_ENTRY_BYTES + 1),
    ] {
        assert!(read_entries(&target, [Ok((name.to_owned(), len, NeverRead))]).is_err());
    }
    for len in [6, 8] {
        assert!(read_entries(&target, [Ok((path.clone(), len, b"correct".as_slice()))]).is_err());
    }
    assert_eq!(target.archive_snapshot()?, snapshot);
    assert!(!target.file(&key)?.exists());
    Ok(())
}

#[test]
fn package_board_refs_resolve_only_inside_the_package() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let source = Library::open(dir.path().join("source"))?;
    let target = Library::open(dir.path().join("target"))?;
    request(&source, json!({"op":"add","items":[{"body":"Lesson"}]}))?;
    request(
        &target,
        json!({"op":"add","items":[{"body":"First"},{"body":"Never link this material"}]}),
    )?;
    request(
        &target,
        json!({"op":"saveBoard","name":"First","scene":{"nodes":[],"edges":[]}}),
    )?;
    request(
        &target,
        json!({"op":"saveBoard","name":"Second","scene":{"nodes":[],"edges":[]}}),
    )?;
    let snapshot = target.archive_snapshot()?;
    let mut files = entries(&export(&source, selected(&source, &[1])?)?)?;
    files = modify(&files, "manifest.json", |m| m["boards"] = json!([1]))?;
    let path = "boards/1.json";
    let board = json!({
        "id":1, "name":"Test", "scene":{
            "nodes":[
                {"id":"a","kind":"card","w":200,"h":180,"item":1},
                {"id":"b","kind":"note","w":200,"h":180,"text":"Jump","link":{"board":1,"node":"a"}}
            ],
            "edges":[{"id":"c","from":"a","to":"b"}]
        }
    });
    files.insert(path.into(), serde_json::to_vec(&board)?);
    let valid = open(&target, &files)?;
    assert_eq!(
        valid.preview(&target)?["boards"][0]["scene"]["nodes"][0]["item"],
        1
    );
    for broken in [
        modify(&files, path, |b| b["scene"]["nodes"][0]["item"] = json!(2))?,
        modify(&files, path, |b| b["scene"]["nodes"][0]["id"] = json!("b"))?,
        modify(&files, path, |b| {
            b["scene"]["nodes"][0]["x"] = json!(1_000_001)
        })?,
        modify(&files, path, |b| {
            b["scene"]["nodes"][0]["done"] = json!(true)
        })?,
        modify(&files, path, |b| {
            b["scene"]["nodes"][0]["tagIds"] = json!([1])
        })?,
        modify(&files, path, |b| {
            b["scene"]["nodes"][1]["link"]["board"] = json!(2)
        })?,
        modify(&files, path, |b| {
            b["scene"]["nodes"][1]["link"]["node"] = json!("b")
        })?,
        modify(&files, path, |b| {
            b["scene"]["nodes"][1]["link"]["node"] = json!("c")
        })?,
        modify(&files, path, |b| {
            b["scene"]["edges"][0]["to"] = json!("missing")
        })?,
        modify(&files, path, |b| b["scene"]["pins"] = json!([{"tag":1}]))?,
        modify(&files, path, |b| {
            b["scene"]["nodes"] = json!(vec![json!({}); 3001])
        })?,
        modify(&files, path, |b| b["scope"] = json!(2))?,
        modify(&files, path, |b| b["version"] = json!(333))?,
    ] {
        assert!(
            open(&target, &broken).is_err(),
            "unexpectedly accepted {}",
            String::from_utf8_lossy(&broken[path])
        );
    }
    assert_eq!(target.archive_snapshot()?, snapshot);
    Ok(())
}

#[test]
fn commit_failure_reverts_catalog_and_only_newly_installed_media() -> Result<()> {
    let root = tempfile::tempdir()?;
    let source = Library::open(root.path().join("from"))?;
    let target = Library::open(root.path().join("to"))?;
    for data in [b"new file", b"existing"] {
        source.upload(0, "data.txt", 0, data, 0)?;
    }
    target.upload(0, "own-data.txt", 0, b"existing", 0)?;
    let current = target.archive_snapshot()?;
    let pack = export(&source, selected(&source, &[1, 2])?)?;
    let checked = reader::zip(&target, pack.archive.reopen()?)?;
    let preview = checked.preview(&target)?;
    let digest = preview["digest"].as_str().unwrap();
    target.conn()?.execute_batch(
        "CREATE TABLE blocked(folder INTEGER REFERENCES folders(id) DEFERRABLE INITIALLY DEFERRED);
         CREATE TRIGGER reject_share AFTER INSERT ON items
         BEGIN INSERT INTO blocked VALUES(-1); END;",
    )?;
    let error = checked.import(&target, digest, &[]).unwrap_err();
    assert!(error.to_string().contains("FOREIGN KEY"), "{error}");
    assert_eq!(target.archive_snapshot()?, current);
    assert!(!target.file(&store::hash(b"new file"))?.exists());
    assert_eq!(
        std::fs::read(target.file(&store::hash(b"existing"))?)?,
        b"existing"
    );
    target
        .conn()?
        .execute_batch("DROP TRIGGER reject_share; DROP TABLE blocked;")?;
    let checked = reader::zip(&target, pack.archive.reopen()?)?;
    let receipt = checked.import(&target, digest, &[])?;
    assert_eq!(receipt["ids"].as_array().unwrap().len(), 2);
    assert_eq!(
        std::fs::read(target.file(&store::hash(b"new file"))?)?,
        b"new file"
    );
    Ok(())
}

#[test]
fn rejects_aliases_symlinks_inconsistent_headers_and_unknown_versions() -> Result<()> {
    use std::io::{Cursor, Write};
    use zip::write::SimpleFileOptions;
    let dir = tempfile::tempdir()?;
    let app = Library::open(dir.path().join("source"))?;
    request(
        &app,
        json!({"op":"add","items":[{"body":"a"},{"body":"b"}]}),
    )?;
    let pack = export(&app, selected(&app, &[1, 2])?)?;
    let mut bytes = vec![];
    pack.archive.reopen()?.read_to_end(&mut bytes)?;
    let reject = |bytes| reader::zip(&app, Cursor::new(bytes)).is_err();
    let mut aliases = bytes.clone();
    for (pos, _) in bytes
        .windows(12)
        .enumerate()
        .filter(|(_, name)| *name == b"cards/2.json")
    {
        aliases[pos + 6] = b'1';
    }
    assert!(reject(aliases));
    let central = bytes.windows(4).position(|s| s == b"PK\x01\x02").unwrap();
    let mut link = bytes.clone();
    link[central + 5] = 3;
    link[central + 38..central + 42].copy_from_slice(&(0o120777u32 << 16).to_le_bytes());
    assert!(reject(link));
    let mut mismatched = bytes.clone();
    mismatched[30] = b'/';
    assert!(reject(mismatched));
    let mut encrypted = bytes.clone();
    encrypted[6] |= 1;
    encrypted[central + 8] |= 1;
    assert!(reject(encrypted));
    let mut overcount = bytes.clone();
    let trailer = bytes.len() - 22;
    overcount[trailer + 8..trailer + 12].fill(0xff);
    assert!(reject(overcount));
    let mut header = bytes.clone();
    header.extend(b"extra");
    assert!(reject(header));

    let mut input = zip::ZipWriter::new(Cursor::new(vec![]));
    input.start_file("manifest.json", SimpleFileOptions::default())?;
    input.write_all(br#"{"format":"polka","version":2,"futureLayout":{}}"#)?;
    let error = reader::zip(&app, input.finish()?).err().unwrap();
    assert_eq!(error_code(&error), "version");
    Ok(())
}

#[test]
fn duplicate_is_never_truncated_and_explicit_reuse_preserves_receiver() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let source = Library::open(dir.path().join("source"))?;
    let target = Library::open(dir.path().join("target"))?;
    request(&source, json!({"op":"previews","done":false}))?;
    request(&target, json!({"op":"previews","done":false}))?;
    let url = "https://example.org/study";
    request(
        &source,
        json!({"op":"add","items":[{"title":"Author","url":url,"body":"x".repeat(MB)},{"body":"note"}]}),
    )?;
    request(
        &target,
        json!({"op":"add","items":[{"title":"Receiver","url":url,"body":"Keep"}]}),
    )?;
    let before = target.archive_snapshot()?;
    let generation = store::generation(&*source.conn()?)?;
    let input =
        serde_json::from_value(json!({"generation":generation,"ids":[1,2],"includeNotes":true}))?;
    let pack = export(&source, input)?;
    let checked = reader::zip(&target, pack.archive.reopen()?)?;
    let proposed = checked.preview(&target)?;
    let digest = proposed["digest"].as_str().unwrap();
    assert!(proposed["matches"][0]["copyBody"].is_null());
    let invalid = checked.import(&target, digest, &[]).unwrap_err();
    assert_eq!(error_code(&invalid), "match");
    assert_eq!(target.archive_snapshot()?, before);
    let valid = reader::zip(&target, pack.archive.reopen()?)?;
    let result = valid.import(&target, digest, &[1])?;
    assert_eq!(result["ids"].as_array().unwrap().len(), 1);
    let after = target.archive_snapshot()?;
    assert_eq!(after["items"][1], before["items"][0]);
    Ok(())
}

#[tokio::test]
async fn full_device_can_inspect_but_revocation_during_upload_blocks_commit() -> Result<()> {
    use crate::{devices, router, Standalone};
    use axum::Extension;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let dir = tempfile::tempdir()?;
    let app = Library::open(dir.path().join("receiver"))?;
    request(&app, json!({"op":"add","items":[{"body":"Original"}]}))?;
    let baseline = app.archive_snapshot()?;
    let candidate = export(&app, selected(&app, &[1])?)?;
    let mut bytes = vec![];
    candidate.archive.reopen()?.read_to_end(&mut bytes)?;

    let device = store::hash(b"isolated test device");
    let capture = devices::clip_key(&device);
    let path = app.root.join("devices.json");
    let mut file = tempfile::NamedTempFile::new_in(&app.root)?;
    serde_json::to_writer(
        &mut file,
        &json!({"version":1,"devices":[{
            "id":uuid::Uuid::new_v4().simple().to_string(),"created":store::now(),"name":"Reader",
            "login_hash":store::hash(device.as_bytes()),"clip_hash":store::hash(capture.as_bytes())
        }]}),
    )?;
    file.persist(&path)?;
    let socket = crate::listener("127.0.0.1:0").await?;
    let addr = socket.local_addr()?;
    let api = router(app.clone()).layer(Extension(Standalone));
    let server = tokio::spawn(async move { axum::serve(socket, api).await });
    let timeout = std::time::Duration::from_secs(8);
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(timeout)
        .build()?;
    let inspect = |key: &str| {
        client
            .post(format!("http://{addr}/api/share/inspect"))
            .bearer_auth(key)
            .body(bytes.clone())
            .send()
    };
    assert_eq!(inspect(&capture).await?.status(), 401);
    let response: Value =
        serde_json::from_slice(&inspect(&device).await?.error_for_status()?.bytes().await?)?;
    let digest = response["digest"].as_str().unwrap();
    // The automatic 100 Continue is sent when the authenticated handler first
    // polls the body. Revoke at that barrier, without a timing-dependent sleep.
    let mut stream = tokio::net::TcpStream::connect(addr).await?;
    let headers = format!(
        "POST /api/share/import?digest={digest} HTTP/1.1\r\nHost: {addr}\r\nAuthorization: Bearer {device}\r\nExpect: 100-continue\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        bytes.len()
    );
    stream.write_all(headers.as_bytes()).await?;
    let mut head = [0; 25];
    tokio::time::timeout(timeout, stream.read_exact(&mut head)).await??;
    assert_eq!(&head, b"HTTP/1.1 100 Continue\r\n\r\n");
    std::fs::remove_file(path)?;
    stream.write_all(&bytes).await?;
    let mut response = Vec::new();
    tokio::time::timeout(timeout, stream.read_to_end(&mut response)).await??;
    assert!(response.starts_with(b"HTTP/1.1 401 "));
    assert_eq!(app.archive_snapshot()?, baseline);
    server.abort();
    let _ = server.await;
    Ok(())
}
