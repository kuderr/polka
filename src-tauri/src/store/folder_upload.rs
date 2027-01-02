//! One explicit selection, committed a file at a time. Names describe Polka
//! folders only. The server never resolves them against its own filesystem.
use super::{check_generation, clean, hash, opt, Shared, MB};
use crate::{backup, metadata};
use anyhow::{ensure, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::sync::LazyLock;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Policy {
    max_depth: usize,
    directories: Vec<String>,
    roots: Vec<String>,
    links: Vec<String>,
    private_names: Vec<String>,
    credential_fields: Vec<String>,
    private_suffixes: Vec<String>,
}

// The picker checks the same names *before* opening a file or reading its bytes.
static POLICY: LazyLock<Policy> =
    LazyLock::new(|| serde_json::from_str(include_str!("folder_policy.json")).unwrap());

const PATH_ERROR: &str = "Недопустимый путь к файлу";
const CHANGED: &str = "Данные изменились в другом окне. Обновите библиотеку и повторите.";
const SECRET: &str = "Файл может содержать ключи доступа";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Part {
    id: i64,
    name: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct FolderUpload {
    generation: String,
    // Existing Polka parent chain, followed by the imported root and subdirectories.
    parents: Vec<Part>,
    folders: Vec<Part>,
    name: String,
    digest: String,
}

fn validate(name: &str, file: bool, root: bool) -> Result<()> {
    ensure!(
        !name.is_empty()
            && clean(name, if file { 220 } else { 90 }) == name
            && !name.starts_with(['.', '~'])
            && !name.ends_with('.')
            && !name.contains(['/', '\\', ':'])
            && !name.chars().any(|c| c.is_control()
                || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')),
        PATH_ERROR
    );
    let lower = name.to_ascii_lowercase();
    ensure!(
        !POLICY.links.iter().any(|suffix| lower.ends_with(suffix))
            && (!root || !POLICY.roots.contains(&lower))
            && (file || !POLICY.directories.contains(&lower)),
        PATH_ERROR
    );
    ensure!(
        !super::valid_hash(&lower)
            && !POLICY
                .private_suffixes
                .iter()
                .any(|suffix| lower.ends_with(suffix))
            && !POLICY.private_names.iter().any(|item| {
                lower
                    .strip_prefix(item)
                    .is_some_and(|tail| tail.is_empty() || tail.starts_with(['.', '-', '_']))
            }),
        SECRET
    );
    Ok(())
}

fn credential_line(line: &str) -> bool {
    if line.contains("-----BEGIN ") && line.contains("PRIVATE KEY-----") {
        return true;
    }
    // Inspect bounded field names, including quoted JSON. Keep the work
    // linear even on a large single-line export containing many separators.
    line.match_indices(['=', ':']).any(|(i, _)| {
        let field = line[..i]
            .trim_end()
            .trim_end_matches(['\'', '"'])
            .rsplit(|c: char| !c.is_alphanumeric() && !matches!(c, '-' | '_'))
            .next()
            .unwrap_or_default();
        if field.is_empty() || field.len() > 40 {
            return false;
        }
        let key = field.to_lowercase().replace(['-', '_'], "");
        POLICY.credential_fields.contains(&key) && !line[i + 1..].trim_start().is_empty()
    })
}

impl FolderUpload {
    fn check(&self, app: &Shared, data: &[u8]) -> Result<()> {
        ensure!(!self.generation.is_empty(), CHANGED);
        ensure!(
            !data.is_empty() && data.len() <= 128 * MB,
            "Нужен непустой файл до 128 МБ"
        );
        ensure!(
            !self.folders.is_empty()
                && self.folders.len() <= POLICY.max_depth
                && self.parents.iter().all(|p| p.id > 0),
            PATH_ERROR
        );
        for (i, part) in self.folders.iter().enumerate() {
            ensure!(part.id >= 0, PATH_ERROR);
            validate(&part.name, false, i == 0)?;
        }
        validate(&self.name, true, false)?;
        {
            let db = app.conn()?;
            check_generation(&db, &self.generation)?;
        }
        ensure!(hash(data) == self.digest, "Файл изменился после выбора");
        // Apply the same rule to every key-shaped secret, independently of
        // which keys are active on the server. Never test a supplied candidate
        // against a credential or reveal which credentials are in use.
        ensure!(
            !data
                .split(|b| !b.is_ascii_hexdigit())
                .any(|run| run.len() == 64),
            SECRET
        );
        if let Ok(text) = std::str::from_utf8(data) {
            ensure!(!text.lines().any(credential_line), SECRET);
        }
        Ok(())
    }

    fn destination(&self, db: &Connection) -> Result<Vec<i64>> {
        let mut parent = 0;
        let mut folders = Vec::with_capacity(self.folders.len());
        let mut existing =
            db.prepare_cached("SELECT id FROM folders WHERE coalesce(parent,0)=?1 AND name=?2")?;
        for (i, p) in self.parents.iter().chain(&self.folders).enumerate() {
            let found: Option<i64> = existing
                .query_row(params![parent, p.name], |r| r.get(0))
                .optional()?;
            // A concurrent rename, move or same-name creation requires a new
            // preview. Never adopt a destination the user did not confirm.
            ensure!(found == opt(p.id), CHANGED);
            parent = if let Some(id) = found {
                id
            } else {
                db.execute(
                    "INSERT INTO folders(parent,name) VALUES(?1,?2)",
                    params![opt(parent), p.name],
                )?;
                db.last_insert_rowid()
            };
            if i >= self.parents.len() {
                folders.push(parent);
            }
        }
        Ok(folders)
    }

    pub(crate) fn commit(&self, app: &Shared, data: &[u8]) -> Result<Value> {
        self.check(app, data)?;
        // Decode and stage before taking the writer lock. Installation uses
        // the same rollback guard as package import, including existing blobs.
        let staged = tempfile::tempdir_in(&app.root)?;
        let mut blobs = BTreeSet::new();
        let mut stage = |id: &str, bytes: &[u8]| -> Result<()> {
            if blobs.insert(id.to_owned()) {
                std::fs::write(staged.path().join(id), bytes)?;
            }
            Ok(())
        };
        stage(&self.digest, data)?;
        let cover = if let Ok(thumb) = metadata::thumbnail(data) {
            let key = hash(&thumb);
            stage(&key, &thumb)?;
            key
        } else {
            String::new()
        };

        let mut db = app.conn()?;
        let tx = db.transaction()?;
        check_generation(&tx, &self.generation)?;
        if let Some(id) = super::duplicate_attachment(&tx, &self.digest)? {
            return Ok(json!({"ids":[],"duplicates":[id],"folders":[]}));
        }
        let folders = self.destination(&tx)?;
        let id = super::insert_attachment(
            &tx,
            *folders.last().expect("checked non-empty import path"),
            &self.name,
            &self.digest,
            &cover,
            data.len(),
        )?;
        backup::install_media(app, staged.path(), &blobs, || Ok(tx.commit()?))?;
        app.changed(&db);
        Ok(json!({"ids":[id],"duplicates":[],"folders":folders}))
    }
}

#[cfg(test)]
mod tests;
