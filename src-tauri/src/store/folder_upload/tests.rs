use super::*;
use crate::store::{generation, Library};
use anyhow::Result;

fn part(name: &str, id: i64) -> Part {
    Part {
        name: name.into(),
        id,
    }
}
fn file(app: &Shared, data: &[u8]) -> FolderUpload {
    let db = app.conn().unwrap();
    FolderUpload {
        generation: generation(&db).unwrap(),
        parents: vec![],
        folders: vec![part("Курс", 0), part("Практика", 0)],
        name: "Замеры.csv".into(),
        digest: hash(data),
    }
}
fn counts(app: &Shared) -> Result<[i64; 3]> {
    let db = app.conn()?;
    Ok([
        db.query_row("SELECT count(*) FROM folders", [], |r| r.get(0))?,
        db.query_row("SELECT count(*) FROM items", [], |r| r.get(0))?,
        std::fs::read_dir(app.root.join("files"))?.count() as i64,
    ])
}
#[test]
fn creates_only_paths_for_new_files_and_retries_safely() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let app = Library::open(tmp.path().into())?;
    let body = b"one,two";
    let uploaded = file(&app, body);
    assert_eq!(
        uploaded.commit(&app, body)?,
        json!({"ids":[1],"duplicates":[],"folders":[1,2]})
    );
    let mut copy = file(&app, body);
    copy.folders = vec![part("Other", 0)];
    let duplicate = json!({"ids":[],"duplicates":[1],"folders":[]});
    assert_eq!(uploaded.commit(&app, body)?, duplicate);
    assert_eq!(copy.commit(&app, body)?, duplicate);
    assert_eq!(counts(&app)?, [2, 1, 1]);
    let second = b"three";
    let mut next = file(&app, second);
    assert!(next.commit(&app, second).is_err());
    next.parents.push(part("Курс", 1));
    next.folders = vec![part("Практика", 2), part("Пример", 0)];
    assert_eq!(next.commit(&app, second)?["folders"], json!([2, 3]));
    assert_eq!(counts(&app)?, [3, 2, 2]);
    assert_eq!(std::fs::read(app.file(&hash(second))?)?, second);
    Ok(())
}

#[test]
fn refuses_stale_targets_and_rolls_back_empty_ancestors() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let app = Library::open(tmp.path().into())?;
    let body = b"body";
    let mut request = file(&app, body);
    request.folders[1].id = 32;
    assert!(request.commit(&app, body).is_err());
    assert_eq!(counts(&app)?, [0; 3]);
    app.conn()?
        .execute("INSERT INTO folders(name) VALUES('Renamed')", [])?;
    request.parents.push(part("Old", 1));
    request.folders[1].id = 0;
    assert!(request.commit(&app, body).is_err());
    request.parents[0].name = "Renamed".into();
    assert!(request.commit(&app, b"changed").is_err());
    request.generation = "old".into();
    assert!(request.commit(&app, body).is_err());
    request.generation.clear();
    assert!(request.commit(&app, body).is_err());
    assert_eq!(counts(&app)?, [1, 0, 0]);
    Ok(())
}

#[test]
fn refuses_unsafe_input_before_creating_anything() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let app = Library::open(tmp.path().into())?;
    let bytes = b"content";
    for path in [
        "",
        "../Archive",
        "..",
        ".env",
        "C:\\",
        "AppData",
        "node_modules",
        "id_rsa",
        "Bad.lnk",
        "Unsafe\u{202e}name",
        "token.key",
        "Users",
        &"a".repeat(91),
    ] {
        let mut request = file(&app, bytes);
        request.folders = vec![part(path, 0)];
        assert!(request.commit(&app, bytes).is_err(), "{path}");
    }
    for name in [
        "file/one",
        "a\\b",
        ".npmrc",
        "ACCESS.KEY",
        "creDentials.json",
        "polka.sqlite-wal",
        &"f".repeat(221),
    ] {
        let mut request = file(&app, bytes);
        request.name = name.to_string();
        assert!(request.commit(&app, bytes).is_err(), "{name}");
    }
    for secret in [&app.key, &app.agent_key, &app.clip] {
        assert!(file(&app, secret.as_bytes())
            .commit(&app, secret.as_bytes())
            .is_err());
    }
    for secret in [
        r#"{"client_secret":"example"}"#,
        "AWS_SECRET_ACCESS_KEY=example",
        "-----BEGIN OPENSSH PRIVATE KEY-----",
    ] {
        let data = secret.as_bytes();
        assert!(file(&app, data).commit(&app, data).is_err());
    }
    for body in [b"".as_slice(), b"note"] {
        let mut request = file(&app, body);
        if !body.is_empty() {
            request.folders.clear();
        }
        assert!(request.commit(&app, body).is_err());
    }
    assert_eq!(counts(&app)?, [0; 3]);
    Ok(())
}

#[test]
fn media_failure_rolls_back_the_database() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let app = Library::open(tmp.path().into())?;
    let data = b"good";
    let path = app.file(&hash(data))?;
    std::fs::write(&path, b"bad!")?;
    assert!(file(&app, data).commit(&app, data).is_err());
    assert_eq!(counts(&app)?, [0, 0, 1]);
    assert_eq!(std::fs::read(path)?, b"bad!");
    Ok(())
}
