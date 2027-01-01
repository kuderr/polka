use super::*;
use crate::{
    agents::error,
    store::{generation, Request},
};
use serde_json::json;
use std::collections::BTreeMap;

fn files(path: &Path) -> Result<BTreeMap<String, String>> {
    let mut result = BTreeMap::new();
    for entry in std::fs::read_dir(path)? {
        let file = entry?.path();
        if file.is_file() {
            result.insert(
                file.file_name().unwrap().to_string_lossy().into_owned(),
                hash(&std::fs::read(file)?),
            );
        }
    }
    Ok(result)
}

fn offline(path: &Path, name: &str, args: Value, cap: Access) -> Result<Value> {
    match local(path, Action::parse(name, args)?, cap)? {
        Target::Done(value) => Ok(value),
        Target::Running(_) => anyhow::bail!("Unexpected running owner"),
    }
}

#[test]
fn offline_preview_never_initializes_migrates_or_writes_files() -> Result<()> {
    let root = tempfile::tempdir()?;
    let path = root.path().join("Тест # library");
    let empty = json!({"name":"Example","dry_run":true});
    assert!(offline(&path, "create_folder", empty.clone(), Access::Add).is_err());
    assert!(!path.exists());
    let app = Library::open(path.clone())?;
    let id = generation(&*app.conn()?)?;
    drop(app);
    let before = files(&path)?;
    assert_eq!(
        offline(&path, "library_overview", json!({}), Access::Full)?["access"],
        "read_add"
    );
    let mut args = json!({"generation":id,"request_id":"offline-1","items":[{"url":"https://example.org/a"},{"body":"sample"}],"dry_run":true});
    let preview = offline(&path, "add_materials", args.clone(), Access::Add)?;
    assert_eq!(preview["dry_run"], true);
    assert_eq!(preview["count"], 2);
    assert_eq!(files(&path)?, before);
    args["dry_run"] = json!(false);
    let added = offline(&path, "add_materials", args.clone(), Access::Add)?;
    let repeated = offline(&path, "add_materials", args, Access::Add)?;
    assert_eq!(repeated["ordered"], added["ordered"]);
    assert_eq!(repeated["replayed"], true);
    let app = Library::open(path.clone())?;
    assert_eq!(
        app.conn()?
            .query_row("SELECT count(*) FROM items", [], |r| r.get::<_, i64>(0))?,
        2
    );
    app.execute(Request {
        op: "agentAccess".into(),
        id: 1,
        ..Default::default()
    })?;
    drop(app);
    let err = offline(&path, "create_folder", empty.clone(), Access::Full).unwrap_err();
    assert_eq!(error(&err)["code"], "access_denied");
    let db = Connection::open(path.join("polka.sqlite"))?;
    db.pragma_update(None, "user_version", 3)?;
    drop(db);
    let prior = files(&path)?;
    assert!(offline(&path, "create_folder", empty, Access::Full).is_err());
    assert_eq!(files(&path)?, prior);
    Ok(())
}

#[test]
fn live_client_uses_an_owner_ticket_and_rechecks_after_revocation() -> Result<()> {
    let root = tempfile::tempdir()?;
    let path = root.path();
    let app = Library::open(path.into())?;
    announce(&app, "127.0.0.1:12345".parse()?)?;
    let attempt = || -> Result<Target> {
        local(
            path,
            Action::parse("create_folder", json!({"name":"Project"}))?,
            Access::Full,
        )
    };
    assert!(matches!(attempt()?, Target::Running(_)));
    let change = |id| {
        app.execute(Request {
            op: "agentAccess".into(),
            id,
            ..Default::default()
        })
    };
    change(4)?;
    let token = app.sync_token();
    let preview = offline(
        path,
        "create_folder",
        json!({"name":"Project","dry_run":true}),
        Access::Full,
    )?;
    assert_eq!(preview["changed"], true);
    assert_eq!(app.sync_token(), token);
    change(1)?;
    assert!(attempt().is_err());
    assert_eq!(
        offline(path, "library_overview", json!({}), Access::Full)?["access"],
        "read"
    );
    change(0)?;
    assert!(offline(path, "library_overview", json!({}), Access::Full).is_err());
    Ok(())
}

#[test]
fn offline_preview_reads_uncheckpointed_rows_without_rewriting_the_wal_index() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path();
    drop(Library::open(path.into())?);
    let writer = Connection::open(path.join("polka.sqlite"))?;
    writer.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true)?;
    writer.execute("INSERT INTO folders(name) VALUES ('In WAL')", [])?;
    drop(writer);
    assert!(path.join("polka.sqlite-wal").exists());
    for with_index in [true, false] {
        let index = path.join("polka.sqlite-shm");
        if !with_index && index.exists() {
            std::fs::remove_file(index)?;
        }
        let prior = files(path)?;
        let value = offline(path, "library_overview", json!({}), Access::Read)?;
        assert_eq!(value["folders"][0]["name"], "In WAL");
        let preview = offline(
            path,
            "create_folder",
            json!({"name":"Preview","parent":value["folders"][0]["id"],"dry_run":true}),
            Access::Add,
        )?;
        assert_eq!(preview["dry_run"], true);
        {
            let (db, _guard) = reader(path)?;
            assert!(db.execute("DELETE FROM folders", []).is_err());
        }
        assert_eq!(files(path)?, prior);
    }
    Ok(())
}
