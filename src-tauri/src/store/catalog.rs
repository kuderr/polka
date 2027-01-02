//! One SQLite projection for full snapshots, deltas and quick capture.
//! The HTTP path serializes rows directly into the response writer. Only callers
//! that edit a snapshot (e.g. ZIP export) need the whole object tree in memory.
use super::{list, long_notes::INLINE_LIMIT, previews, Library, Request};
use anyhow::{Context, Result};
use rusqlite::{types::ValueRef, Connection, OpenFlags, OptionalExtension, Row};
use serde::{
    ser::{Error, SerializeMap, SerializeSeq},
    Serialize, Serializer,
};
use serde_json::{json, Value};
use std::{
    path::Path,
    sync::{atomic::Ordering, Mutex},
};

const EXCERPT: usize = 1024;

#[derive(Serialize)]
struct Catalog<'db> {
    #[serde(flatten)]
    fields: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    items: Option<Cards<'db>>,
    #[serde(rename = "itemTags", skip_serializing_if = "Option::is_none")]
    item_tags: Option<ItemTags<'db>>,
}

struct Cards<'db> {
    db: &'db Connection,
    since: Option<u64>,
    positional: bool,
    preview: bool,
}

// Serialize sparse memberships directly alongside the cards under the same
// read lock. A large shelf can have many more pairs than cards. Only archive
// writers need an editable Value for these pairs.
struct ItemTags<'db> {
    db: &'db Connection,
    since: Option<u64>,
}

impl Serialize for ItemTags<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let sql = if self.since.is_some() {
            "SELECT item,tag FROM item_tags WHERE item IN
             (SELECT id FROM card_changes WHERE rev>?) ORDER BY item,tag"
        } else {
            "SELECT item,tag FROM item_tags ORDER BY item,tag"
        };
        let mut stmt = self.db.prepare_cached(sql).map_err(S::Error::custom)?;
        let mut rows = stmt
            .query(rusqlite::params_from_iter(self.since.map(|s| s as i64)))
            .map_err(S::Error::custom)?;
        let mut out = serializer.serialize_seq(None)?;
        while let Some(row) = rows.next().map_err(S::Error::custom)? {
            out.serialize_element(&[
                row.get::<_, i64>(0).map_err(S::Error::custom)?,
                row.get::<_, i64>(1).map_err(S::Error::custom)?,
            ])?;
        }
        out.end()
    }
}

const COLUMNS: [&str; 17] = [
    "id",
    "folder",
    "kind",
    "title",
    "url",
    "body",
    "description",
    "filename",
    "attachment",
    "cover",
    "size",
    "state",
    "created",
    "updated",
    "trashed",
    "manual",
    "originalCover",
];

struct Card<'a> {
    row: &'a Row<'a>,
    positional: bool,
    preview: bool,
}

struct Cell<'a>(ValueRef<'a>, bool);

impl Serialize for Cell<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self.0 {
            ValueRef::Integer(n) => serializer.serialize_i64(n),
            // Inspect only the beginning of a large note. The marked object
            // cannot be mistaken for an editable, complete string.
            ValueRef::Text(t) if self.1 && t.len() > INLINE_LIMIT => {
                let body = std::str::from_utf8(t).map_err(S::Error::custom)?;
                // Only shorten notes already covered by full-text search.
                let mut chars = body.chars();
                if chars.nth(EXCERPT - 1).is_some() {
                    let at = body.len() - chars.as_str().len();
                    if chars.nth(INLINE_LIMIT - EXCERPT).is_none() {
                        return serializer.serialize_str(body);
                    }
                    let mut map = serializer.serialize_map(Some(2))?;
                    map.serialize_entry("bytes", &t.len())?;
                    map.serialize_entry("preview", &body[..at])?;
                    return map.end();
                }
                serializer.serialize_str(body)
            }
            ValueRef::Text(t) => serializer.serialize_str(&String::from_utf8_lossy(t)),
            _ => serializer.serialize_unit(),
        }
    }
}

impl Serialize for Card<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let cell = |i: usize| {
            self.row
                .get_ref(i)
                .map(|value| Cell(value, self.preview && i == 5))
                .map_err(S::Error::custom)
        };
        if self.positional {
            let mut cells = serializer.serialize_seq(Some(COLUMNS.len()))?;
            for i in 0..COLUMNS.len() {
                cells.serialize_element(&cell(i)?)?;
            }
            return cells.end();
        }
        let mut map = serializer.serialize_map(Some(COLUMNS.len()))?;
        for (i, key) in COLUMNS.iter().enumerate() {
            map.serialize_entry(key, &cell(i)?)?;
        }
        map.end()
    }
}

impl Serialize for Cards<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let filter = if self.since.is_some() {
            "WHERE id IN (SELECT id FROM card_changes WHERE rev>?)"
        } else {
            ""
        };
        let sql = format!("SELECT id,ifnull(folder,0),kind,title,url,body,description,filename,attachment,cover,size,
            CASE state WHEN 'cover_pending' THEN 'pending' WHEN 'cover_fetching' THEN 'fetching' ELSE state END,
            created,updated,trashed,manual,original_cover FROM items {filter} ORDER BY id DESC");
        let mut stmt = self.db.prepare_cached(&sql).map_err(S::Error::custom)?;
        let mut rows = stmt
            .query(rusqlite::params_from_iter(self.since.map(|s| s as i64)))
            .map_err(S::Error::custom)?;
        let mut out = serializer.serialize_seq(None)?;
        while let Some(row) = rows.next().map_err(S::Error::custom)? {
            out.serialize_element(&Card {
                row,
                positional: self.positional,
                preview: self.preview,
            })?;
        }
        out.end()
    }
}

pub fn snapshot(db: &Connection, rev: u64) -> Result<Value> {
    Ok(serde_json::to_value(read_state(
        db,
        rev,
        None,
        View::Shelf,
    )?)?)
}

#[derive(PartialEq)]
enum View {
    Navigation,
    Shelf,
    Archive,
}

fn read_state(db: &Connection, rev: u64, since: Option<u64>, view: View) -> Result<Catalog<'_>> {
    let mut result = json!({"rev":rev,"format":3,
        "folders":list(db,"SELECT id,ifnull(parent,0),name FROM folders ORDER BY id","id parent name")?,
        "plans":list(db,"SELECT id,name FROM plans ORDER BY id","id name")?,
        "steps":list(db,"SELECT plan,item,position,done FROM steps ORDER BY plan,position","plan item position done")?,
        "previews":previews(db)?});
    if view != View::Archive {
        result["agentMode"] = json!(crate::agents::mode(db)?);
        result["agentModeMax"] = json!(4);
    }
    if view == View::Navigation {
        result["items"] = json!([]);
    } else {
        crate::board::append(db, &mut result, view == View::Archive)?;
    }
    crate::tags::append(db, &mut result, view == View::Archive)?;
    if view == View::Archive {
        crate::agents::entities::append_archive(db, &mut result)?;
        result["format"] = json!(crate::backup::archive_format(&result));
    } else if view == View::Shelf {
        result["materialFilters"] = json!(true);
        let has_trash = crate::agents::entities::has_trash(db)?;
        result["hasEntityTrash"] = json!(has_trash);
        if has_trash {
            result["entityTrash"] = crate::agents::entities::trash_index(db)?;
        }
    }
    if let Some(s) = since {
        let mut query=db.prepare("SELECT id FROM card_changes WHERE rev>? AND NOT EXISTS (SELECT 1 FROM items WHERE items.id=card_changes.id)")?;
        let gone = query
            .query_map([s as i64], |r| r.get::<_, i64>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        result["removed"] = Value::from(gone);
        result["delta"] = json!(true);
    }
    Ok(Catalog {
        fields: result,
        item_tags: (view == View::Shelf).then_some(ItemTags { db, since }),
        items: (view != View::Navigation).then_some(Cards {
            db,
            since,
            positional: false,
            preview: false,
        }),
    })
}

pub(crate) fn archive_catalog(db: &Connection, rev: u64) -> Result<impl Serialize + '_> {
    read_state(db, rev, None, View::Archive)
}

fn archive(db: &Connection, rev: u64) -> Result<Value> {
    Ok(serde_json::to_value(archive_catalog(db, rev)?)?)
}

// A library on a filesystem without WAL support keeps the existing serialized
// path. Open once alongside the writer, never by reopening a path mid-export.
pub(super) fn archive_reader(database: &Path) -> Option<Mutex<Connection>> {
    let reader = Connection::open_with_flags(database, OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    let mode: String = reader
        .pragma_query_value(None, "journal_mode", |r| r.get(0))
        .ok()?;
    mode.eq_ignore_ascii_case("wal").then(|| Mutex::new(reader))
}

impl Request {
    // Deltas, archive writers and older clients keep named fields.
    pub(crate) fn compact_catalog(&self) -> bool {
        self.item_rows == 1 && self.op == "state" && self.incremental && self.since == 0
    }
}

impl Library {
    pub fn archive_snapshot(&self) -> Result<Value> {
        self.read_archive(archive)
    }

    pub(crate) fn read_archive<T>(
        &self,
        read: impl FnOnce(&Connection, u64) -> Result<T>,
    ) -> Result<T> {
        let Some(reader) = &self.archive_reader else {
            let writer = self.conn()?;
            return read(&writer, self.rev.load(Ordering::SeqCst));
        };
        // Never queue a second backup while holding the writer. BEGIN is
        // deferred, so pin the WAL snapshot with a real read before capturing
        // its revision. Subsequent commits can proceed during serialization.
        let mut reader = reader.lock().ok().context("Archive reader unavailable")?;
        let tx = reader.transaction()?;
        let rev = {
            let _writer = self.conn()?;
            tx.query_row("SELECT 1 FROM library_info WHERE id=1", [], |_| Ok(()))?;
            self.rev.load(Ordering::SeqCst)
        };
        read(&tx, rev)
    }

    fn catalog<'db>(&self, db: &'db Connection, req: &Request) -> Result<Catalog<'db>> {
        let rev = self.rev.load(Ordering::SeqCst);
        let navigation = req.op == "navigation";
        let (instance, _) = self.sync_token();
        let same = req.instance == instance;
        if req.since == rev && (!req.incremental || same) {
            return Ok(Catalog {
                fields: json!({"rev":rev}),
                items: None,
                item_tags: None,
            });
        }
        if !req.incremental && !navigation {
            return read_state(db, rev, None, View::Shelf);
        }
        let partial = req.incremental
            && same
            && req.since > 0
            && req.since < rev
            && !navigation
            && self.changes_valid.load(Ordering::SeqCst);
        let projection = if navigation {
            View::Navigation
        } else {
            View::Shelf
        };
        let mut view = read_state(db, rev, partial.then_some(req.since), projection)?;
        view.fields["instance"] = json!(instance);
        if req.body_preview == 2 {
            if let Some(cards) = &mut view.items {
                cards.preview = true;
                view.fields["bodyPreview"] = json!(2);
            }
        }
        // Older profiles only have the stable UI identity (id 1). The
        // optional second row rotates when a folder snapshot is applied.
        let generation: Option<String> = db
            .query_row("SELECT identity FROM library_info WHERE id=2", [], |row| {
                row.get(0)
            })
            .optional()?;
        if let Some(value) = generation {
            view.fields["generation"] = json!(value);
        }
        if navigation {
            view.fields["identity"] = json!(db.query_row(
                "SELECT identity FROM library_info WHERE id=1",
                [],
                |row| row.get::<_, String>(0)
            )?);
        }
        Ok(view)
    }

    pub(super) fn catalog_value(&self, db: &Connection, req: &Request) -> Result<Value> {
        Ok(serde_json::to_value(self.catalog(db, req)?)?)
    }

    fn wire_catalog<'db>(&self, db: &'db Connection, req: &Request) -> Result<Catalog<'db>> {
        let mut catalog = self.catalog(db, req)?;
        if req.compact_catalog() {
            if let Some(cards) = &mut catalog.items {
                cards.positional = true;
                catalog.fields["itemRows"] = json!(1);
                catalog.fields["itemColumns"] = json!(COLUMNS);
            }
        }
        Ok(catalog)
    }

    pub(crate) fn write_catalog(&self, req: &Request, sink: impl std::io::Write) -> Result<()> {
        let db = self.conn()?;
        serde_json::to_writer(sink, &self.wire_catalog(&db, req)?)?;
        Ok(())
    }

    pub(crate) fn catalog_bytes(&self, req: &Request) -> Result<Vec<u8>> {
        let db = self.conn()?;
        let catalog = self.wire_catalog(&db, req)?;
        let mut bytes = Vec::new();
        // Keep the bounded initial reservation for buffered device responses.
        if req.compact_catalog() && catalog.items.is_some() {
            let count: i64 = db.query_row("SELECT count(*) FROM items", [], |r| r.get(0))?;
            bytes.reserve_exact((count as usize).saturating_mul(100).min(16 * super::MB));
        }
        serde_json::to_writer(&mut bytes, &catalog)?;
        Ok(bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shorter_previews_keep_the_full_search_boundary() -> Result<()> {
        for unit in ["z", "ё", "🎨"] {
            for length in [1023, 1024, 1025, 2047, 2048, 2049, 8192] {
                let body = unit.repeat(length);
                for preview in [false, true] {
                    let actual =
                        serde_json::to_value(Cell(ValueRef::Text(body.as_bytes()), preview))?;
                    if length <= INLINE_LIMIT || !preview {
                        assert_eq!(actual, json!(body));
                    } else {
                        assert_eq!(
                            actual,
                            json!({"preview":unit.repeat(EXCERPT),"bytes":body.len()})
                        );
                    }
                }
            }
        }
        Ok(())
    }

    #[test]
    fn streamed_tags_match_archive_and_follow_only_changed_cards() -> Result<()> {
        let root = tempfile::tempdir()?;
        let lib = Library::open(root.path().to_owned())?;
        let read = |params: Value| -> Result<Value> {
            let req = serde_json::from_value(params)?;
            Ok(serde_json::from_slice(&lib.catalog_bytes(&req)?)?)
        };
        let generation = {
            let db = lib.conn()?;
            crate::store::generation(&db)?
        };
        lib.execute(serde_json::from_value(json!({
            "op":"add","generation":generation,"items":[
                {"body":"A","tag_names":["Red","Blue"]},
                {"body":"B"},
                {"body":"C","tag_names":["Red"]}
            ]
        }))?)?;
        let full = read(json!({"op":"state","incremental":true,"itemRows":1}))?;
        assert_eq!(full["itemTags"], json!([[1, 1], [1, 2], [3, 1]]));
        assert_eq!(lib.archive_snapshot()?["itemTags"], full["itemTags"]);
        let navigation = read(json!({"op":"navigation","incremental":true}))?;
        assert!(navigation.get("itemTags").is_none());
        assert_eq!(navigation["tags"], full["tags"]);

        lib.execute(serde_json::from_value(json!({
            "op":"setMaterialTags","ids":[1],"tag_ids":[1],
            "mode":"remove","generation":generation
        }))?)?;
        let delta = read(json!({"op":"state","incremental":true,
            "since":full["rev"],"instance":full["instance"]}))?;
        assert_eq!(delta["itemTags"], json!([[1, 2]]));
        assert_eq!(delta["items"].as_array().unwrap().len(), 1);
        assert_eq!(delta["items"][0]["id"], 1);
        let unchanged = read(json!({"op":"state","incremental":true,
            "since":delta["rev"],"instance":delta["instance"]}))?;
        assert_eq!(unchanged, json!({"rev":delta["rev"]}));
        Ok(())
    }

    #[test]
    fn positional_rows_are_opt_in_and_match_the_initial_shelf() -> Result<()> {
        let root = tempfile::tempdir()?;
        let lib = Library::open(root.path().to_owned())?;
        let read = |params: Value| -> Result<Value> {
            let req = serde_json::from_value(params)?;
            Ok(serde_json::from_slice(&lib.catalog_bytes(&req)?)?)
        };
        let request = json!({"op":"state","incremental":true,"itemRows":1});
        let empty = read(request.clone())?;
        assert_eq!(empty["items"], json!([]));
        assert_eq!(empty["itemColumns"], json!(COLUMNS));

        for op in [
            json!({"op":"previews","done":false}),
            json!({"op":"folder","name":"Folder"}),
            json!({"op":"add","folder":1,"items":[
                {"title":"Quotes \" \\ 照明","body":"Текст\n\t🧊"},
                {"title":"Title","url":"https://example.org/article","body":"Annotation"}
            ]}),
            json!({"op":"trash","ids":[1],"trashed":true}),
        ] {
            lib.execute(serde_json::from_value(op)?)?;
        }
        let named = read(json!({"op":"state","incremental":true}))?;
        let mut packed = read(request.clone())?;
        assert_eq!(packed["itemRows"], 1);
        assert_eq!(packed["itemColumns"], json!(COLUMNS));
        assert_eq!(packed["items"][0][0], 2);
        let mut rows = Vec::new();
        for row in packed["items"].as_array().unwrap() {
            let values = row.as_array().unwrap();
            assert_eq!(values.len(), COLUMNS.len());
            let mut item = json!({});
            for (key, value) in COLUMNS.iter().zip(values) {
                item[*key] = value.clone();
            }
            rows.push(item);
        }
        packed["items"] = Value::Array(rows);
        packed.as_object_mut().unwrap().remove("itemRows");
        packed.as_object_mut().unwrap().remove("itemColumns");
        assert_eq!(packed, named);
        let mut unknown = request;
        unknown["itemRows"] = json!(2);
        assert_eq!(read(unknown)?, named);
        for mut args in [
            json!({"op":"navigation","incremental":true}),
            json!({"op":"state"}),
            json!({"op":"state","incremental":true,"since":empty["rev"],"instance":empty["instance"]}),
            json!({"op":"state","incremental":true,"since":named["rev"],"instance":named["instance"]}),
        ] {
            let legacy = read(args.clone())?;
            args["itemRows"] = json!(1);
            assert_eq!(read(args)?, legacy);
        }
        let archive = lib.archive_snapshot()?;
        assert_eq!(archive["items"], named["items"]);
        assert!(archive.get("itemRows").is_none());
        Ok(())
    }

    #[test]
    fn archive_pins_revision_without_blocking_a_save() -> Result<()> {
        let root = tempfile::tempdir()?;
        let lib = Library::open(root.path().to_owned())?;
        let before = lib.archive_snapshot()?;
        let during = lib.read_archive(|reader, rev| {
            assert!(reader.is_readonly(rusqlite::MAIN_DB)?);
            assert!(lib.db.try_lock().is_ok(), "writer held during backup");
            lib.execute(serde_json::from_value(json!({
                "op": "add", "items": [{"body":"saved during backup"}]
            }))?)?;
            archive(reader, rev)
        })?;
        assert_eq!(during, before);
        let after = lib.archive_snapshot()?;
        assert_eq!(after["items"][0]["body"], "saved during backup");
        assert_ne!(after["rev"], before["rev"]);
        Ok(())
    }
}
