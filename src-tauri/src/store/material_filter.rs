//! One live membership query for the shelf and search_materials. Rule names,
//! UI preferences and the current set of matches never enter the library.
use super::{check_generation, folder_exists, now, Library};
use anyhow::{ensure, Context, Result};
use jiff::{tz::TimeZone, Timestamp, ToSpan};
use rmcp::schemars;
use rusqlite::{params, CachedStatement, Connection, Rows};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Default, PartialEq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum TagMode {
    #[default]
    Any,
    All,
    Untagged,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub(crate) struct MaterialFilter {
    pub folder: Option<i64>,
    pub include_subfolders: Option<bool>,
    pub kind: Option<String>,
    pub tag_ids: Vec<i64>,
    pub tag_mode: TagMode,
    pub added_days: Option<u16>,
    pub time_zone: Option<String>,
    pub as_of_ms: Option<i64>,
}

#[derive(Debug, Serialize)]
pub(crate) struct DateWindow {
    start_ms: i64,
    end_ms: i64,
}

pub(crate) struct MaterialQuery<'db> {
    statement: CachedStatement<'db>,
    filter: MaterialFilter,
    required: i64,
    ids: String,
    pub window: Option<DateWindow>,
}

impl MaterialFilter {
    fn window(&self) -> Result<Option<DateWindow>> {
        let Some(days) = self.added_days else {
            ensure!(
                self.time_zone.is_none() && self.as_of_ms.is_none(),
                "Укажите период в днях"
            );
            return Ok(None);
        };
        ensure!((1..=366).contains(&days), "Укажите от 1 до 366 дней");
        let name = self.time_zone.as_deref().unwrap_or("UTC");
        ensure!(name.len() <= 100, "Неизвестный часовой пояс");
        let zone = TimeZone::get(name).context("Неизвестный часовой пояс")?;
        ensure!(!zone.is_unknown(), "Неизвестный часовой пояс");
        // Resolve each civil midnight independently. A clock change can make
        // a seven-day interval shorter or longer than 168 hours.
        let today = Timestamp::from_millisecond(self.as_of_ms.unwrap_or_else(now))?
            .to_zoned_datetime(zone.clone())
            .date();
        let start = today.checked_sub((i32::from(days) - 1).days())?;
        let end = today.tomorrow()?;
        Ok(Some(DateWindow {
            start_ms: start
                .to_zoned_datetime(zone.clone())?
                .timestamp()
                .as_millisecond(),
            end_ms: end.to_zoned_datetime(zone)?.timestamp().as_millisecond(),
        }))
    }

    pub(crate) fn prepare<'db>(
        self,
        db: &'db Connection,
        columns: &'static str,
    ) -> Result<MaterialQuery<'db>> {
        ensure!(
            matches!(
                self.kind.as_deref().unwrap_or(""),
                "" | "link" | "note" | "image" | "file"
            ),
            "Неизвестный тип"
        );
        if let Some(id) = self.folder {
            folder_exists(db, id)?;
        } else {
            ensure!(self.include_subfolders != Some(false), "Укажите папку");
        }
        ensure!(self.tag_ids.len() <= 128, "За раз до 128 тегов");
        let required = match self.tag_mode {
            TagMode::Any => usize::from(!self.tag_ids.is_empty()),
            TagMode::All => {
                ensure!(!self.tag_ids.is_empty(), "Укажите теги для поиска");
                self.tag_ids.len()
            }
            TagMode::Untagged => {
                ensure!(
                    self.tag_ids.is_empty(),
                    "Не указывайте теги при поиске без тегов"
                );
                0
            }
        };
        let ids = serde_json::to_string(&self.tag_ids)?;
        if required > 0 {
            let live: i64 = db.query_row(
                "SELECT count(*) FROM tags WHERE trashed=0 AND id IN (SELECT value FROM json_each(?))",
                [&ids],
                |r| r.get(0),
            )?;
            ensure!(
                live == self.tag_ids.len() as i64,
                "Повтор или недоступный тег"
            );
        }
        let window = self.window()?;
        let statement = db.prepare_cached(&format!(
            "WITH RECURSIVE tree(id) AS (
                SELECT ?1 UNION SELECT f.id FROM folders f JOIN tree t ON f.parent=t.id WHERE ?6
             )
             SELECT {columns} FROM items
             WHERE trashed=0 AND (?1 IS NULL OR coalesce(folder,0) IN (SELECT id FROM tree))
             AND (?2='' OR kind=?2)
             AND (?3=0 OR id IN (SELECT item FROM item_tags WHERE tag IN (SELECT value FROM json_each(?4))
                                  GROUP BY item HAVING count(*)>=?3))
             AND (?5=0 OR NOT EXISTS (SELECT 1 FROM item_tags it JOIN tags t ON t.id=it.tag
                                        WHERE it.item=items.id AND t.trashed=0))
             AND (?7 IS NULL OR (created>=?7 AND created<?8))
             ORDER BY created DESC,id DESC"
        ))?;
        Ok(MaterialQuery {
            statement,
            filter: self,
            required: required as i64,
            ids,
            window,
        })
    }
}

impl MaterialQuery<'_> {
    pub(crate) fn rows(&mut self) -> Result<Rows<'_>> {
        Ok(self.statement.query(params![
            self.filter.folder,
            self.filter.kind.as_deref().unwrap_or(""),
            self.required,
            self.ids,
            self.filter.tag_mode == TagMode::Untagged,
            self.filter.include_subfolders.unwrap_or(true),
            self.window.as_ref().map(|w| w.start_ms),
            self.window.as_ref().map(|w| w.end_ms),
        ])?)
    }
}

impl Library {
    pub(super) fn filter_materials(
        &self,
        generation: &str,
        filter: MaterialFilter,
        count_only: bool,
    ) -> Result<Value> {
        ensure!(!generation.is_empty(), "Укажите идентификатор библиотеки");
        self.read_archive(|db, rev| {
            check_generation(db, generation)?;
            // Never project bodies or attachments into this read. The shelf
            // already owns the catalog and the editor only needs a count.
            let mut query = filter.prepare(db, if count_only { "count(*)" } else { "id" })?;
            let mut result =
                json!({"generation":generation, "rev":rev,"instance":self.sync_token().0});
            if let Some(window) = &query.window {
                result["added_window"] = json!(window);
            }
            let mut rows = query.rows()?;
            if count_only {
                result["count"] =
                    json!(rows.next()?.context("Нет результата")?.get::<_, i64>(0)?);
            } else {
                let mut ids = Vec::new();
                while let Some(row) = rows.next()? {
                    ids.push(row.get::<_, i64>(0)?);
                }
                result["ids"] = json!(ids);
            }
            Ok(result)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::Request;
    use tempfile::tempdir;

    fn ms(time: &str) -> i64 {
        time.parse::<Timestamp>().unwrap().as_millisecond()
    }

    #[test]
    fn local_days_roll_over_across_zone_changes_and_both_dst_transitions() -> Result<()> {
        let span = |reference: &str, zone: &str| -> Result<_> {
            let rule = MaterialFilter {
                added_days: Some(7),
                time_zone: Some(zone.into()),
                as_of_ms: Some(ms(reference)),
                ..Default::default()
            };
            let window = rule.window()?.unwrap();
            Ok((window.start_ms, window.end_ms))
        };
        let zone = "America/New_York";
        let last = "2026-03-09T03:59:59.999Z";
        assert_eq!(
            span(last, zone)?,
            (ms("2026-03-02T05:00Z"), ms("2026-03-09T04:00Z"))
        );
        assert_eq!(
            span("2026-03-09T04:00Z", zone)?,
            (ms("2026-03-03T05:00Z"), ms("2026-03-10T04:00Z"))
        );
        assert_eq!(
            span(last, "Asia/Tokyo")?,
            (ms("2026-03-02T15:00Z"), ms("2026-03-09T15:00Z"))
        );
        assert_eq!(
            span("2026-11-02T04:59Z", zone)?,
            (ms("2026-10-26T04:00Z"), ms("2026-11-02T05:00Z"))
        );
        Ok(())
    }

    #[test]
    fn shelf_and_agent_use_the_same_interval_ids_count_and_order_without_writes() -> Result<()> {
        let dir = tempdir()?;
        let app = Library::open(dir.path().into())?;
        let generation = {
            let db = app.conn()?;
            db.execute_batch(
                "INSERT INTO folders VALUES(1,NULL,'Study'),(2,1,'Child');
                 INSERT INTO tags VALUES(1,'Art','art','',0);
                 UPDATE prefs SET value=1 WHERE name='agents';",
            )?;
            let start = ms("2026-10-26T04:00Z");
            let end = ms("2026-11-02T05:00Z");
            for (id, created) in [start - 1, start, end - 1, end, start]
                .into_iter()
                .enumerate()
            {
                let id = (id + 1) as i64;
                db.execute(
                    "INSERT INTO items(id,folder,kind,title,created,updated)
                     VALUES(?1,?2,'note','Card',?3,?4)",
                    params![id, if id == 2 { 2 } else { 1 }, created, end],
                )?;
                db.execute("INSERT INTO item_tags VALUES(?,1)", [id])?;
            }
            super::super::generation(&db)?
        };
        let token = app.sync_token();
        let filter = json!({"added_days":7, "time_zone":"America/New_York",
            "as_of_ms":ms("2026-11-02T04:59Z"), "kind":"note", "tag_ids":[1], "folder":1});
        let shelf = |filter: &Value, generation: &str, count: bool| {
            app.execute(Request {
                op: "filterMaterials".into(),
                generation: generation.into(),
                filter: Some(serde_json::from_value(filter.clone())?),
                count_only: count,
                ..Default::default()
            })
        };
        let all = shelf(&filter, &generation, false)?;
        assert_eq!(all["ids"], json!([3, 5, 2]));
        assert_eq!(shelf(&filter, &generation, true)?["count"], 3);
        let mut direct = filter.clone();
        direct["include_subfolders"] = json!(false);
        assert_eq!(shelf(&direct, &generation, false)?["ids"], json!([3, 5]));
        let mut other = filter.clone();
        other["kind"] = json!("image");
        assert_eq!(shelf(&other, &generation, false)?["ids"], json!([]));
        assert!(shelf(&filter, "old", false).is_err());
        assert!(shelf(&filter, "", false).is_err());
        let mut mcp = filter.clone();
        mcp["limit"] = json!(2);
        let search = |args| {
            crate::agents::execute_with_access(
                &app,
                crate::agents::Action::Search(serde_json::from_value(args)?),
                crate::agents::Access::Read,
            )
        };
        let first = search(mcp.clone())?;
        assert_eq!(all["added_window"], first["added_window"]);
        assert_eq!(first["added_window"]["start_ms"], ms("2026-10-26T04:00Z"));
        assert_eq!(first["added_window"]["end_ms"], ms("2026-11-02T05:00Z"));
        mcp["offset"] = first["next_offset"].clone();
        let last = search(mcp)?;
        assert!(last["next_offset"].is_null());
        let ids = [&first, &last]
            .iter()
            .flat_map(|p| p["items"].as_array().unwrap())
            .map(|r| r["id"].clone())
            .collect();
        assert_eq!(all["ids"], Value::Array(ids));
        for invalid in [
            json!({"added_days":0}),
            json!({"added_days":367}),
            json!({"added_days":1, "time_zone":"Invalid/Zone"}),
            json!({"added_days":1, "time_zone":"Etc/Unknown"}),
            json!({"time_zone":"UTC"}),
            json!({"as_of_ms":1}),
        ] {
            assert!(search(invalid).is_err());
        }
        assert_eq!(token, app.sync_token());
        assert_eq!(all["instance"], token.0);
        // Existing editors keep the kind fixed. Model a type change on the
        // same stored ID and verify both projections follow the live row.
        app.conn()?
            .execute("UPDATE items SET kind='image' WHERE id=5", [])?;
        assert_eq!(shelf(&filter, &generation, false)?["ids"], json!([3, 2]));
        assert_eq!(search(other)?["items"][0]["id"], 5);
        Ok(())
    }
}
