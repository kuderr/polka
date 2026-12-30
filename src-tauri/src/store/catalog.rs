//! One SQLite projection for full snapshots, deltas and quick capture.
//! The HTTP path serializes rows directly into the response buffer. Only callers
//! that edit a snapshot (e.g. ZIP export) need the whole object tree in memory.
use super::{list, previews, Library, Request};
use anyhow::Result;
use rusqlite::{types::ValueRef, Connection, OptionalExtension, Row};
use serde::{
    ser::{Error, SerializeMap, SerializeSeq},
    Serialize, Serializer,
};
use serde_json::{json, Value};
use std::sync::atomic::Ordering;

#[derive(Serialize)]
struct Catalog<'db> {
    #[serde(flatten)]
    fields: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    items: Option<Cards<'db>>,
}

struct Cards<'db> {
    db: &'db Connection,
    since: Option<u64>,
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

struct Card<'row>(&'row Row<'row>);

impl Serialize for Card<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(Some(COLUMNS.len()))?;
        for (i, key) in COLUMNS.iter().enumerate() {
            match self.0.get_ref(i).map_err(S::Error::custom)? {
                ValueRef::Integer(n) => map.serialize_entry(key, &n)?,
                ValueRef::Text(t) => map.serialize_entry(key, &String::from_utf8_lossy(t))?,
                _ => map.serialize_entry(key, &())?,
            }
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
            out.serialize_element(&Card(row))?;
        }
        out.end()
    }
}

pub fn snapshot(db: &Connection, rev: u64) -> Result<Value> {
    Ok(serde_json::to_value(read_state(db, rev, None, false)?)?)
}

fn read_state(
    db: &Connection,
    rev: u64,
    since: Option<u64>,
    navigation: bool,
) -> Result<Catalog<'_>> {
    let mut result = json!({"rev":rev,"format":3,
        "folders":list(db,"SELECT id,ifnull(parent,0),name FROM folders ORDER BY id","id parent name")?,
        "plans":list(db,"SELECT id,name FROM plans ORDER BY id","id name")?,
        "steps":list(db,"SELECT plan,item,position,done FROM steps ORDER BY plan,position","plan item position done")?,
        "previews":previews(db)?,"agentMode":crate::agents::mode(db)?});
    if navigation {
        result["items"] = json!([]);
    } else {
        crate::board::append(db, &mut result, false)?;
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
        items: (!navigation).then_some(Cards { db, since }),
    })
}

impl Library {
    fn catalog<'db>(&self, db: &'db Connection, req: &Request) -> Result<Catalog<'db>> {
        let rev = self.rev.load(Ordering::SeqCst);
        let navigation = req.op == "navigation";
        let (instance, _) = self.sync_token();
        let same = req.instance == instance;
        if req.since == rev && (!req.incremental || same) {
            return Ok(Catalog {
                fields: json!({"rev":rev}),
                items: None,
            });
        }
        if !req.incremental && !navigation {
            return read_state(db, rev, None, false);
        }
        let partial = req.incremental
            && same
            && req.since > 0
            && req.since < rev
            && !navigation
            && self.changes_valid.load(Ordering::SeqCst);
        let mut view = read_state(db, rev, partial.then_some(req.since), navigation)?;
        view.fields["instance"] = json!(instance);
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

    pub(crate) fn catalog_bytes(&self, req: &Request) -> Result<Vec<u8>> {
        let db = self.conn()?;
        Ok(serde_json::to_vec(&self.catalog(&db, req)?)?)
    }
}
