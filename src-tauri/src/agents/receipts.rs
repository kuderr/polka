//! Bounded retry records for creations. Only hashes and numeric identifiers
//! live here. These records are local to the current library incarnation.
use crate::store::hash;
use anyhow::{ensure, Result};
use rusqlite::{params, OptionalExtension, Transaction};
use serde_json::{json, Value};

pub(super) struct Receipt {
    key: String,
    digest: String,
}

impl Receipt {
    pub(super) fn for_request(tool: &str, args: &Value) -> Result<Option<Self>> {
        let Some(id) = args["request_id"].as_str() else {
            return Ok(None);
        };
        ensure!(
            (1..=128).contains(&id.len())
                && id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b':')),
            "Проверьте request_id"
        );
        let key = hash(&serde_json::to_vec(&(&args["generation"], id))?);
        // A preview of an already committed request must observe the same
        // retry/collision result as applying it again.
        let body = args
            .as_object()
            .into_iter()
            .flatten()
            .filter(|(k, _)| !matches!(k.as_str(), "dry_run" | "validate"))
            .collect::<std::collections::BTreeMap<_, _>>();
        let digest = hash(&serde_json::to_vec(&(tool, body))?);
        Ok(Some(Self { key, digest }))
    }

    pub(super) fn replay(&self, tx: &Transaction<'_>) -> Result<Option<Value>> {
        let prior: Option<(String, String)> = tx
            .query_row(
                "SELECT digest,result FROM agent_receipts WHERE request_key=?",
                [&self.key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let Some((digest, result)) = prior else {
            return Ok(None);
        };
        ensure!(
            digest == self.digest,
            "Этот request_id уже использован для другой команды"
        );
        let mut result: Value = serde_json::from_str(&result)?;
        result["replayed"] = json!(true);
        result["changed"] = json!(false);
        result["warnings"] = json!([]);
        Ok(Some(result))
    }

    pub(super) fn record(self, tx: &Transaction<'_>, out: &Value) -> Result<()> {
        let mut ids = json!({});
        for field in [
            "id",
            "ids",
            "ordered",
            "duplicates",
            "count",
            "version",
            "plan",
        ] {
            if let Some(value) = out
                .get(field)
                .filter(|v| v.is_i64() || v.as_array().is_some_and(|a| a.iter().all(Value::is_i64)))
            {
                ids[field] = value.clone();
            }
        }
        tx.execute(
            "INSERT INTO agent_receipts(request_key,digest,result) VALUES (?,?,?)",
            params![self.key, self.digest, serde_json::to_string(&ids)?],
        )?;
        tx.execute("DELETE FROM agent_receipts WHERE rowid <= (SELECT rowid FROM agent_receipts ORDER BY rowid DESC LIMIT 1 OFFSET 4096)",[])?;
        Ok(())
    }
}
