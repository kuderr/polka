use super::*;
use crate::recovery::migration::upgrade_with_space;
use std::io::Read;

#[test]
fn restores_the_verified_pre_upgrade_zip_and_never_rotates_it() -> Result<()> {
    let root = legacy()?;
    let path = root.path();
    let app = Library::open(path.to_owned())?;
    assert_eq!(
        app.conn()?
            .pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))?,
        4
    );
    assert_eq!(
        app.conn()?
            .pragma_query_value(None, "foreign_keys", |r| r.get::<_, i64>(0))?,
        1
    );
    assert_eq!(
        app.conn()?
            .pragma_query_value(None, "journal_mode", |r| r.get::<_, String>(0))?,
        "wal"
    );
    let about = migration_backups(&app)?;
    assert_eq!(about.as_array().unwrap().len(), 1);
    assert_eq!(about[0]["version"], "1.4.0");
    let archive = about[0]["path"].as_str().unwrap();
    let mut zip = zip::ZipArchive::new(File::open(archive)?)?;
    assert_eq!(zip.len(), 4);
    let mut catalog = String::new();
    zip.by_name("library.json")?.read_to_string(&mut catalog)?;
    for key in [&app.key, &app.clip, &app.agent_key] {
        assert!(!catalog.contains(key));
    }
    let before: Value = serde_json::from_str(&catalog)?;
    assert_eq!(before["format"], 3);
    assert_eq!(before["steps"][0]["done"], 1);
    assert_eq!(before["orders"][0]["ids"], json!([3, 2, 1]));
    assert_eq!(before["boards"][0]["done"], json!([3]));
    assert_eq!(before["boards"][0]["scene"]["edges"][0]["from"], "file");
    assert_eq!(before, snapshot(&app)?);
    let (_copy, copy) = library()?;
    backup::restore(copy.clone(), File::open(archive)?)?;
    assert_eq!(snapshot(&copy)?, before);
    for name in backup::media(&before)? {
        assert_eq!(hash(&fs::read(copy.file(&name)?)?), name);
    }
    rpc(
        &app,
        json!({"op":"add","items":[{"body":"New after migration"}]}),
    )?;
    drop(app);
    let reopened = Library::open(path.to_owned())?;
    assert_eq!(migration_backups(&reopened)?, about);
    assert_eq!(rows(&snapshot(&reopened)?, "items").len(), 5);
    assert_eq!(rows(&snapshot(&copy)?, "items").len(), 4);
    Ok(())
}

#[test]
fn budget_bad_media_and_failed_trial_leave_the_original_schema_intact() -> Result<()> {
    let root = legacy()?;
    let path = root.path().join("polka.sqlite");
    let untouched = fs::read(&path)?;
    {
        let mut db = Connection::open(&path)?;
        let error = upgrade_with_space(&mut db, root.path(), 3, 0).unwrap_err();
        assert!(error.to_string().contains("МиБ"));
    }
    assert_eq!(fs::read(&path)?, untouched);
    let media = root.path().join("files").join(hash(ATTACHMENT));
    fs::write(&media, vec![0; ATTACHMENT.len()])?;
    assert!(Library::open(root.path().to_owned()).is_err());
    assert_eq!(fs::read(&path)?, untouched);
    assert!(!root.path().join("before-upgrade").exists());
    fs::write(media, ATTACHMENT)?;
    // The catalog is sound but an incompatible table prevents creation
    // of the current index. Failure here happens after ZIP verification.
    Connection::open(&path)?
        .execute_batch("DROP INDEX by_recent; CREATE TABLE by_recent(conflict);")?;
    let old = fs::read(&path)?;
    assert!(Library::open(root.path().to_owned()).is_err());
    assert_eq!(fs::read(&path)?, old);
    assert_eq!(
        Connection::open(path)?.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))?,
        3
    );
    let archive = fs::read_dir(root.path().join("before-upgrade"))?
        .next()
        .unwrap()?
        .path();
    let (_copy, copy) = library()?;
    assert_eq!(backup::restore(copy, File::open(archive)?)?, 4);
    Ok(())
}

#[test]
fn bad_key_or_unknown_schema_never_upgrades_the_database() -> Result<()> {
    let root = legacy()?;
    let old = root.path().join("polka.sqlite");
    let original = fs::read(&old)?;
    fs::write(root.path().join("capture.key"), b"invalid")?;
    assert!(Library::open(root.path().to_owned()).is_err());
    assert_eq!(fs::read(&old)?, original);
    assert!(!root.path().join("access.key").exists());
    assert!(!root.path().join("before-upgrade").exists());
    let other = tempdir()?;
    let foreign = other.path().join("polka.sqlite");
    Connection::open(&foreign)?.execute_batch("CREATE TABLE unrelated(user_text);")?;
    let original = fs::read(&foreign)?;
    assert!(Library::open(other.path().to_owned()).is_err());
    assert_eq!(fs::read(&foreign)?, original);
    Ok(())
}

#[test]
fn upgrade_includes_uncheckpointed_wal_rows_and_rebuilds_card_references() -> Result<()> {
    let source = legacy()?;
    let old = Connection::open(source.path().join("polka.sqlite"))?;
    old.execute_batch(
        "PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;
         UPDATE items SET body='Saved in the WAL' WHERE id=1;
         DELETE FROM board_cards WHERE item=3;
         UPDATE prefs SET value=0 WHERE name='agents';",
    )?;
    let copy = legacy()?;
    for name in ["polka.sqlite", "polka.sqlite-wal"] {
        fs::copy(source.path().join(name), copy.path().join(name))?;
    }
    drop(old);
    let lib = Library::open(copy.path().to_owned())?;
    let content = snapshot(&lib)?;
    assert_eq!(content["items"][3]["body"], "Saved in the WAL");
    assert_eq!(
        crate::board::usages(&*lib.conn()?, 3)?["boards"],
        json!([1])
    );
    assert_eq!(crate::agents::mode(&*lib.conn()?)?, 0);
    let archive = migration_backups(&lib)?;
    let (_dir, restored) = library()?;
    backup::restore(
        restored.clone(),
        File::open(archive[0]["path"].as_str().unwrap())?,
    )?;
    assert_eq!(snapshot(&restored)?, content);
    Ok(())
}
