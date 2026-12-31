//! Generation identifies one local incarnation of a library. Entity versions
//! identify changes *within* it. Both are checked in the writer transaction.
//! Keep the counters local, including tombstones for restorable IDs.
use anyhow::{bail, ensure, Result};
use rusqlite::{params, Connection, OptionalExtension};

#[derive(Debug)]
pub(crate) struct Conflict {
    pub kind: String,
    pub id: i64,
    pub current_version: Option<i64>,
}

impl std::fmt::Display for Conflict {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        out.write_str(if self.kind == "library" {
            "Библиотека изменилась. Скопируй ввод и открой окно заново."
        } else {
            "Данные изменились в другом окне. Обновите библиотеку и повторите."
        })
    }
}
impl std::error::Error for Conflict {}

pub(crate) fn generation(db: &Connection) -> Result<String> {
    Ok(db.query_row(
        "SELECT identity FROM library_info WHERE id IN (1,2) ORDER BY id DESC LIMIT 1",
        [],
        |row| row.get(0),
    )?)
}

// Legacy callers may omit this on operations that predate generations. New
// mutation protocols require a nonempty value separately.
pub(crate) fn check_generation(db: &Connection, expected: &str) -> Result<()> {
    if !expected.is_empty() && expected != generation(db)? {
        return Err(Conflict {
            kind: "library".into(),
            id: 0,
            current_version: None,
        }
        .into());
    }
    Ok(())
}

pub(crate) fn entity_version(db: &Connection, kind: &str, id: i64) -> Result<i64> {
    ensure!(id > 0, "Invalid ID");
    if kind == "board" {
        return Ok(db.prepare_cached(
            "SELECT version FROM boards WHERE id=?1 UNION ALL SELECT version FROM board_trash WHERE id=?1"
        )?.query_row([id], |r| r.get(0))?);
    }
    ensure!(
        matches!(kind, "material" | "folder" | "study_list" | "tag"),
        "Unknown entity type"
    );
    // All unmodified rows, including those from previous releases, start at 1.
    Ok(db
        .prepare_cached("SELECT version FROM entity_versions WHERE kind=? AND id=?")?
        .query_row(params![kind, id], |r| r.get(0))
        .optional()?
        .unwrap_or(1))
}

pub(crate) fn check_version(db: &Connection, kind: &str, id: i64, expected: i64) -> Result<()> {
    let current = entity_version(db, kind, id)?;
    if expected != current {
        bail!(Conflict {
            kind: kind.into(),
            id,
            current_version: Some(current)
        })
    }
    Ok(())
}

pub(super) fn migrate(db: &Connection) -> Result<()> {
    // Every writer in Polka uses this connection. Persistent triggers also
    // cover recovery of in-flight metadata jobs when the library is reopened.
    let tx = db.unchecked_transaction()?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS entity_versions(
        kind TEXT NOT NULL, id INTEGER NOT NULL, version INTEGER NOT NULL CHECK(version BETWEEN 1 AND 9007199254740991),
        PRIMARY KEY(kind,id)) WITHOUT ROWID;")?;
    for (table, kind, fields) in [
        ("items", "material", "folder kind title url canonical description filename attachment cover size state created manual original_cover"),
        ("folders", "folder", "parent name"),
        ("plans", "study_list", "name"),
        ("tags", "tag", "name normalized color trashed"),
    ] {
        // SQLite fires an UPDATE trigger even if every assigned value is
        // unchanged. The UI's updated timestamp alone is not a content edit.
        // IS NOT handles nullable parents and folders as well as ordinary text.
        let mut changed = fields.split_whitespace()
            .map(|column| format!("OLD.{column} IS NOT NEW.{column}"))
            .collect::<Vec<_>>().join(" OR ");
        if table == "items" {
            changed.push_str(" OR (OLD.trashed=0)<>(NEW.trashed=0)");
            // Keep large Markdown bodies out of the hot move, trash and
            // metadata paths. A mixed title/body edit still bumps just once.
            tx.execute_batch(&format!(
                "CREATE TRIGGER IF NOT EXISTS version_items_body AFTER UPDATE OF body ON items
                    WHEN NOT ({changed}) AND OLD.body IS NOT NEW.body
                    BEGIN {} END;", bump(kind,"NEW.id")
            ))?;
        }
        // Replace the early v4 unconditional UPDATE triggers once. Fresh
        // inserts need no extra disk row. Restoration reuses an ID and must
        // never make a pre-deletion version valid a second time.
        tx.execute_batch(&format!(
            "DROP TRIGGER IF EXISTS version_{table}_update;
             CREATE TRIGGER IF NOT EXISTS version_{table}_insert AFTER INSERT ON {table}
                BEGIN UPDATE entity_versions SET version=version+1 WHERE kind='{kind}' AND id=NEW.id; END;
             CREATE TRIGGER IF NOT EXISTS version_{table}_changed AFTER UPDATE ON {table}
                WHEN {changed} BEGIN {} END;
             CREATE TRIGGER IF NOT EXISTS version_{table}_delete AFTER DELETE ON {table}
                BEGIN {} END;",
             bump(kind,"NEW.id"),bump(kind,"OLD.id")
        ))?;
    }

    // Versions of a list include its step order and marks. Material tags are
    // part of both the material and the merge/delete preview for a tag.
    for (event, record) in [("INSERT", "NEW"), ("DELETE", "OLD")] {
        tx.execute_batch(&format!(
            "CREATE TRIGGER IF NOT EXISTS version_steps_{event} AFTER {event} ON steps
                BEGIN {} END;
             CREATE TRIGGER IF NOT EXISTS version_membership_{event} AFTER {event} ON item_tags
                BEGIN {} {} END;
             CREATE TRIGGER IF NOT EXISTS version_pin_{event} AFTER {event} ON board_tags
                BEGIN {} END;",
            bump("study_list", &format!("{record}.plan")),
            bump("material", &format!("{record}.item")),
            bump("tag", &format!("{record}.tag")),
            bump("tag", &format!("{record}.tag"))
        ))?;
    }
    tx.execute_batch(&format!(
        "CREATE TRIGGER IF NOT EXISTS version_pin_edit AFTER UPDATE OF position,color,uses ON board_tags
           WHEN OLD.position IS NOT NEW.position OR OLD.color<>NEW.color OR OLD.uses<>NEW.uses
           BEGIN {} END;
         CREATE TRIGGER IF NOT EXISTS version_step_edit AFTER UPDATE ON steps
           WHEN OLD.done<>NEW.done OR OLD.position<>NEW.position OR OLD.item<>NEW.item OR OLD.plan<>NEW.plan
           BEGIN {} END;
         DROP TRIGGER IF EXISTS version_item_visibility;
         CREATE TRIGGER IF NOT EXISTS version_material_visibility AFTER UPDATE OF trashed ON items
           WHEN (OLD.trashed=0)<>(NEW.trashed=0)
           BEGIN
             INSERT INTO entity_versions SELECT 'study_list',plan,2 FROM steps WHERE item=NEW.id
               ON CONFLICT(kind,id) DO UPDATE SET version=version+1;
             INSERT INTO entity_versions SELECT 'tag',tag,2 FROM item_tags WHERE item=NEW.id
               ON CONFLICT(kind,id) DO UPDATE SET version=version+1;
           END;
         CREATE TRIGGER IF NOT EXISTS version_visible_folder_items AFTER UPDATE OF trashed ON items
           WHEN NEW.folder>0 AND OLD.folder IS NEW.folder AND (OLD.trashed=0)<>(NEW.trashed=0)
           BEGIN {} END;
         CREATE TRIGGER IF NOT EXISTS version_tag_visibility AFTER UPDATE OF trashed ON tags
           WHEN OLD.trashed<>NEW.trashed
           BEGIN
             INSERT INTO entity_versions SELECT 'material',item,2 FROM item_tags WHERE tag=NEW.id
               ON CONFLICT(kind,id) DO UPDATE SET version=version+1;
           END;",
        bump("tag","NEW.tag"), bump("study_list","NEW.plan"), bump("folder","NEW.folder")
    ))?;

    // A board patch replaces visible pins and assignments. A restored tag
    // must not disappear under a patch prepared while that tag was hidden.
    // board_tags includes hidden local references but not inherited card tags.
    // Match board::bump without rewriting scenes, marks or history.
    tx.execute_batch(
        "CREATE TRIGGER IF NOT EXISTS version_board_tag_visibility AFTER UPDATE OF trashed ON tags
           WHEN OLD.trashed<>NEW.trashed
           BEGIN
             UPDATE boards SET version=CASE
               WHEN version >= 9007199254740000 THEN RAISE(ABORT,'Неверная версия доски')
               ELSE max(version+1,CAST(unixepoch('subsec')*1000 AS INTEGER)) END
               WHERE id IN (SELECT board FROM board_tags WHERE tag=NEW.id);
           END;",
    )?;

    // A folder's deletion preview depends on its direct contents. Updating
    // an unrelated card's text should not invalidate the preview.
    for (table, column) in [
        ("folders", "parent"),
        ("items", "folder"),
        ("boards", "scope"),
        ("board_trash", "scope"),
    ] {
        let old = format!("OLD.{column}");
        let new = format!("NEW.{column}");
        tx.execute_batch(&format!(
            "CREATE TRIGGER IF NOT EXISTS version_contents_{table}_insert AFTER INSERT ON {table}
               WHEN {new}>0 BEGIN {} END;
             CREATE TRIGGER IF NOT EXISTS version_contents_{table}_delete AFTER DELETE ON {table}
               WHEN {old}>0 BEGIN {} END;
             CREATE TRIGGER IF NOT EXISTS version_contents_{table}_from AFTER UPDATE OF {column} ON {table}
               WHEN {old}>0 AND {old} IS NOT {new} BEGIN {} END;
             CREATE TRIGGER IF NOT EXISTS version_contents_{table}_to AFTER UPDATE OF {column} ON {table}
               WHEN {new}>0 AND {old} IS NOT {new} BEGIN {} END;",
            bump("folder",&new), bump("folder",&old), bump("folder",&old), bump("folder",&new)
        ))?;
    }
    tx.commit()?;
    Ok(())
}

// All parameters are internal SQL identifiers or literals from migrate().
fn bump(kind: &str, id: &str) -> String {
    format!(
        "INSERT INTO entity_versions VALUES('{kind}',{id},2)
             ON CONFLICT(kind,id) DO UPDATE SET version=version+1;"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::Library;

    #[test]
    fn unchanged_values_leave_versions_stable_and_visibility_invalidates_direct_uses() -> Result<()>
    {
        let dir = tempfile::tempdir()?;
        let app = Library::open(dir.path().into())?;
        let db = app.conn()?;
        db.execute_batch(
            "INSERT INTO folders(id,name) VALUES(1,'Project'),(2,'Other');
             INSERT INTO items(id,folder,kind,title,body,created,updated)
                VALUES(1,1,'note','Lesson','Text',1,1);
             INSERT INTO steps(plan,item,position) VALUES(1,1,1);
             INSERT INTO tags(id,name,normalized) VALUES(1,'Tag','tag');
             INSERT INTO item_tags(item,tag) VALUES(1,1);",
        )?;
        let counters = || -> Result<[i64; 5]> {
            Ok([
                entity_version(&db, "material", 1)?,
                entity_version(&db, "folder", 1)?,
                entity_version(&db, "folder", 2)?,
                entity_version(&db, "study_list", 1)?,
                entity_version(&db, "tag", 1)?,
            ])
        };
        let mut expected = counters()?;
        db.execute_batch(
            "UPDATE items SET title=title,body=body,folder=folder,trashed=0,updated=updated+1;
             UPDATE folders SET name=name,parent=parent;
             UPDATE plans SET name=name;
             UPDATE steps SET done=done,position=position;
             UPDATE tags SET name=name,normalized=normalized,color=color,trashed=trashed;",
        )?;
        assert_eq!(counters()?, expected);
        for sql in [
            "UPDATE items SET body='New'",
            "UPDATE items SET title='Edited',body='Both',updated=updated+1",
            "UPDATE items SET state='pending'",
            "UPDATE items SET manual=manual|1",
        ] {
            db.execute(sql, [])?;
            expected[0] += 1;
            assert_eq!(counters()?, expected, "{sql}");
        }
        let base = expected[1];
        db.execute("UPDATE items SET trashed=17", [])?;
        for i in [0, 1, 3, 4] {
            expected[i] += 1;
        }
        assert_eq!(counters()?, expected);
        assert!(check_version(&db, "folder", 1, base).is_err());
        db.execute("UPDATE items SET trashed=18", [])?;
        assert_eq!(counters()?, expected);
        db.execute("UPDATE items SET trashed=0", [])?;
        for i in [0, 1, 3, 4] {
            expected[i] += 1;
        }
        assert_eq!(counters()?, expected);
        db.execute("UPDATE items SET folder=2", [])?;
        for i in [0, 1, 2] {
            expected[i] += 1;
        }
        assert_eq!(counters()?, expected);
        Ok(())
    }

    #[test]
    fn tag_visibility_only_expires_boards_with_local_references() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let app = Library::open(dir.path().into())?;
        let db = app.conn()?;
        db.execute_batch(
            r#"INSERT INTO tags(id,name,normalized) VALUES(1,'A','a'),(2,'B','b');
               INSERT INTO items(id,kind,title,body,created,updated)
                   VALUES(1,'note','Lesson','Text',1,1);
               INSERT INTO item_tags(item,tag) VALUES(1,1);
               INSERT INTO boards(id,scope,name,version,scene) VALUES
                   (1,0,'Pin',10,'{"nodes":[],"edges":[],"pins":[{"tag":1}]}'),
                   (2,0,'Note',10,'{"nodes":[{"id":"a","kind":"note","w":80,"h":60,"tagIds":[1]}],"edges":[]}'),
                   (3,0,'Wire',10,'{"nodes":[{"id":"a","kind":"note","w":80,"h":60},{"id":"b","kind":"note","w":80,"h":60}],"edges":[{"id":"e","from":"a","to":"b","tagIds":[1]}]}'),
                   (4,0,'Inherited',10,'{"nodes":[{"id":"a","kind":"card","item":1,"w":80,"h":60}],"edges":[]}'),
                   (5,0,'Other',10,'{"nodes":[],"edges":[],"pins":[{"tag":2}]}');"#,
        )?;
        let versions =
            || -> Result<Vec<i64>> { (1..=5).map(|id| entity_version(&db, "board", id)).collect() };
        let before = versions()?;
        db.execute(
            "UPDATE tags SET name='Alpha',normalized='alpha',trashed=0 WHERE id=1",
            [],
        )?;
        assert_eq!(versions()?, before);
        db.execute("UPDATE tags SET trashed=1 WHERE id=1", [])?;
        let hidden = versions()?;
        db.execute("UPDATE tags SET trashed=1 WHERE id=1", [])?;
        assert_eq!(versions()?, hidden);
        db.execute("UPDATE tags SET trashed=0 WHERE id=1", [])?;
        let live = versions()?;
        for i in 0..3 {
            assert!(before[i] < hidden[i] && hidden[i] < live[i]);
        }
        assert_eq!(before[3..], hidden[3..]);
        assert_eq!(before[3..], live[3..]);
        Ok(())
    }

    #[test]
    fn reopening_replaces_early_unconditional_triggers_only_once() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let app = Library::open(dir.path().into())?;
        app.conn()?.execute_batch(
            "INSERT INTO folders(id,name) VALUES(5,'Old');
             DROP TRIGGER version_folders_changed;
             CREATE TRIGGER version_folders_update AFTER UPDATE ON folders
             BEGIN INSERT INTO entity_versions VALUES('folder',NEW.id,42); END;",
        )?;
        drop(app);
        let app = Library::open(dir.path().into())?;
        let db = app.conn()?;
        db.execute("UPDATE folders SET name=name", [])?;
        assert_eq!(entity_version(&db, "folder", 5)?, 1);
        db.execute("UPDATE folders SET name='New'", [])?;
        assert_eq!(entity_version(&db, "folder", 5)?, 2);
        let schema =
            |db: &Connection| db.pragma_query_value(None, "schema_version", |r| r.get::<_, i64>(0));
        let version = schema(&db)?;
        drop(db);
        drop(app);
        let reopened = Library::open(dir.path().into())?;
        assert_eq!(schema(&*reopened.conn()?)?, version);
        Ok(())
    }
}
