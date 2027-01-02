//! An optional, per-library search cache for shelf rows with abbreviated
//! Markdown. No index is written to SQLite, a backup or the sync folder.
use super::{check_generation, Library, MB};
use anyhow::{bail, ensure, Result};
use rusqlite::Connection;
use serde_json::{json, Value};
use std::{
    borrow::Cow,
    sync::{atomic::Ordering, Arc, Mutex, MutexGuard, Weak},
    time::{Duration, Instant},
};
use unicode_normalization::{is_nfc_quick, IsNormalized, UnicodeNormalization};

pub(super) const INLINE_LIMIT: usize = 2048;
const BUDGET: usize = 16 * MB - 4096;
const IDLE: Duration = Duration::from_secs(30);

// These characters cannot compose with one another under NFC, and their
// lowercase mappings are independent of context. Keep an already folded
// body borrowed from SQLite. Any other character requires the whole string
// to go through the Unicode path, including the prefix already inspected.
fn simple_alias(source: &str) -> Option<Cow<'_, str>> {
    let mut lower = String::new();
    let mut start = 0;
    for (at, c) in source.char_indices() {
        let folded = match c {
            'A'..='Z' => c.to_ascii_lowercase(),
            'А'..='Я' => c.to_lowercase().next()?,
            'ё' | 'Ё' => 'е',
            '\0'..='\x7f' | 'а'..='я' | '«' | '»' | '—' | '–' | '…' | '“' | '”' | '·' | '№' => {
                continue
            }
            _ => return None,
        };
        if start == 0 {
            lower.reserve(source.len());
        }
        lower.push_str(&source[start..at]);
        lower.push(folded);
        start = at + c.len_utf8();
    }
    if start == 0 {
        return Some(Cow::Borrowed(source));
    }
    lower.push_str(&source[start..]);
    Some(Cow::Owned(lower))
}

/// Match model.alias, including contextual lowercase (e.g. final sigma).
pub(crate) fn alias(source: &str) -> Cow<'_, str> {
    if source.is_ascii() {
        return if source.as_bytes().iter().any(u8::is_ascii_uppercase) {
            Cow::Owned(source.to_ascii_lowercase())
        } else {
            Cow::Borrowed(source)
        };
    }
    if let Some(lower) = simple_alias(source) {
        return lower;
    }
    // On "maybe", normalize once. An exact NFC test can otherwise walk and
    // normalize the same prefix twice for a late combining character.
    let lower = if is_nfc_quick(source.chars()) == IsNormalized::Yes {
        source.to_lowercase()
    } else {
        source.nfc().collect::<String>().to_lowercase()
    };
    Cow::Owned(if lower.contains('ё') {
        lower.replace('ё', "е")
    } else {
        lower
    })
}

#[derive(Default)]
pub(super) struct Index(Arc<Mutex<Slot>>);

#[derive(Default)]
struct Slot {
    index: Option<Arc<Snapshot>>,
    deadline: Option<Instant>,
    expiring: bool,
}

impl Index {
    // The writer only swaps a pointer. No guard is held while scanning, waiting
    // for the archive reader, checking SQLite, or releasing cached documents.
    fn lock(&self) -> MutexGuard<'_, Slot> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub(super) fn invalidate(&self) {
        let stale = self.lock().index.take();
        drop(stale);
    }

    fn get(&self, generation: &str, rev: u64) -> Option<Arc<Snapshot>> {
        let mut slot = self.lock();
        let data = slot.index.as_ref()?;
        if data.rev != rev || data.generation != generation {
            return None;
        }
        let found = Arc::clone(data);
        slot.deadline = Some(Instant::now() + IDLE);
        Some(found)
    }

    fn store(&self, app: &Library, data: Snapshot) {
        let spawn = {
            let mut slot = self.lock();
            if app.rev.load(Ordering::SeqCst) != data.rev {
                return;
            }
            slot.index = Some(Arc::new(data));
            slot.deadline = Some(Instant::now() + IDLE);
            !std::mem::replace(&mut slot.expiring, true)
        };
        if !spawn {
            return;
        }
        let weak = Arc::downgrade(&self.0);
        if let Ok(runtime) = tokio::runtime::Handle::try_current() {
            runtime.spawn(async move {
                while let Some(delay) = expires_in(&weak) {
                    tokio::time::sleep(delay).await;
                }
            });
        } else if std::thread::Builder::new()
            .name("polka-note-cache".into())
            .spawn(move || {
                while let Some(delay) = expires_in(&weak) {
                    std::thread::sleep(delay);
                }
            })
            .is_err()
        {
            // Search still works with no cache if a worker cannot be started.
            self.lock().expiring = false;
            self.invalidate();
        }
    }
}

fn expires_in(index: &Weak<Mutex<Slot>>) -> Option<Duration> {
    let index = index.upgrade()?;
    let mut slot = index.lock().unwrap_or_else(|e| e.into_inner());
    if slot.index.is_some() {
        if let Some(delay) = slot.deadline?.checked_duration_since(Instant::now()) {
            return Some(delay);
        }
    }
    slot.expiring = false;
    let stale = slot.index.take();
    drop(slot);
    drop(stale);
    None
}

struct Snapshot {
    generation: String,
    rev: u64,
    entries: Vec<(i64, Entry)>,
    // Even if the memory budget is exhausted every remaining row is searched.
    tail: Option<i64>,
}

enum Entry {
    Text(Box<str>),
    Mask(Box<[u8]>),
}

// All overlapping triples in the normalized UTF-8 bytes. A match can be
// ruled out by a missing bit, never by a present bit. Short terms therefore
// trigger exact verification too. This is a prefilter, not a tokenizer.
fn triples(text: &str, bytes: usize) -> impl Iterator<Item = (usize, u8)> + '_ {
    text.as_bytes().windows(3).map(move |x| {
        let at = (x[0] as usize * 65599 + x[1] as usize * 257 + x[2] as usize) & (8 * bytes - 1);
        (at >> 3, 1u8 << (at & 7))
    })
}

fn candidate(mask: &[u8], term: &str) -> bool {
    triples(term, mask.len()).all(|(byte, bit)| mask[byte] & bit != 0)
}

struct Search<'a> {
    terms: Vec<(usize, Cow<'a, str>)>,
    hits: Vec<Value>,
}

impl Search<'_> {
    fn check(&mut self, id: i64, text: &str) {
        let matched: Vec<_> = self
            .terms
            .iter()
            .filter_map(|(index, term)| text.contains(term.as_ref()).then_some(*index))
            .collect();
        if !matched.is_empty() {
            self.hits.push(json!({"id":id,"terms":matched}));
        }
    }

    fn scan(
        &mut self,
        db: &Connection,
        start: i64,
        mut index: Option<&mut Snapshot>,
        budget: usize,
    ) -> Result<()> {
        let mut remaining = budget;
        // Byte length cheaply excludes short ASCII. Check the threshold in
        // Unicode scalars in Rust, without stopping at an embedded NUL.
        let mut q = db.prepare_cached(
            "SELECT id,body FROM items WHERE id>=? AND length(CAST(body AS BLOB))>? ORDER BY id",
        )?;
        let mut rows = q.query((start, INLINE_LIMIT as i64))?;
        while let Some(row) = rows.next()? {
            let id = row.get::<_, i64>(0)?;
            let body = row.get_ref(1)?.as_str()?;
            if body.chars().nth(INLINE_LIMIT).is_none() {
                continue;
            }
            let text = alias(body);
            self.check(id, &text);
            if let Some(cache) = index.as_deref_mut() {
                // Charge space for Vec growth and per-allocation overhead.
                const ENTRY: usize = 2 * std::mem::size_of::<(i64, Entry)>() + 32;
                let entry = if remaining > budget / 2 && text.len() + ENTRY <= remaining {
                    remaining -= text.len() + ENTRY;
                    Entry::Text(text.into_owned().into_boxed_str())
                } else {
                    let bytes = (text.len() / 8).next_power_of_two().clamp(256, 8192);
                    if bytes + ENTRY > remaining {
                        cache.tail = Some(id);
                        index = None;
                        continue;
                    }
                    remaining -= bytes + ENTRY;
                    let mut mask = vec![0; bytes];
                    for (at, bit) in triples(&text, bytes) {
                        mask[at] |= bit;
                    }
                    Entry::Mask(mask.into_boxed_slice())
                };
                cache.entries.push((id, entry));
            }
        }
        Ok(())
    }

    /// Return true only if this cached entry needs the original Markdown.
    fn needs_body(&mut self, id: i64, entry: &Entry) -> bool {
        match entry {
            Entry::Text(text) => {
                self.check(id, text);
                false
            }
            Entry::Mask(mask) => self.terms.iter().any(|(_, term)| candidate(mask, term)),
        }
    }

    fn check_row(&mut self, row: &rusqlite::Row<'_>) -> Result<()> {
        let body = row.get_ref(1)?.as_str()?;
        if body.len() > INLINE_LIMIT && body.chars().nth(INLINE_LIMIT).is_some() {
            self.check(row.get(0)?, &alias(body));
        }
        Ok(())
    }

    fn lookup(&mut self, db: &Connection, ids: &[i64]) -> Result<()> {
        if ids.is_empty() {
            return Ok(());
        }
        if ids.len() <= 8 {
            let mut query = db.prepare_cached("SELECT id,body FROM items WHERE id=?")?;
            for id in ids {
                if let Some(row) = query.query([id])?.next()? {
                    self.check_row(row)?;
                }
            }
        } else {
            // A bound list of rowids ensures the board query touches only
            // selected materials. A scan with an optional OR could visit all.
            let mut query = db.prepare_cached(
                "SELECT id,body FROM items WHERE id IN (SELECT value FROM json_each(?))",
            )?;
            let mut rows = query.query([serde_json::to_string(ids)?])?;
            while let Some(row) = rows.next()? {
                self.check_row(row)?;
            }
        }
        Ok(())
    }

    fn selected(
        &mut self,
        db: &Connection,
        requested: &[i64],
        index: Option<&Snapshot>,
    ) -> Result<()> {
        let mut ids = requested.to_owned();
        ids.sort_unstable();
        ids.dedup();
        if let Some(data) = index {
            ids.retain(|&id| {
                if data.tail.is_some_and(|start| id >= start) {
                    return true;
                }
                data.entries
                    .binary_search_by_key(&id, |entry| entry.0)
                    .is_ok_and(|at| self.needs_body(id, &data.entries[at].1))
            });
        }
        self.lookup(db, &ids)?;
        self.hits.sort_unstable_by_key(|row| row["id"].as_i64());
        Ok(())
    }

    fn indexed(&mut self, db: &Connection, data: &Snapshot) -> Result<()> {
        let mut query = db.prepare_cached("SELECT id,body FROM items WHERE id=?")?;
        for (id, entry) in &data.entries {
            if self.needs_body(*id, entry) {
                if let Some(row) = query.query([id])?.next()? {
                    self.check_row(row)?;
                }
            }
        }
        if let Some(start) = data.tail {
            self.scan(db, start, None, 0)?;
        }
        Ok(())
    }
}

impl Library {
    pub(super) fn search_long_notes(
        &self,
        generation: &str,
        terms: &[String],
        ids: &[i64],
    ) -> Result<Value> {
        ensure!(!generation.is_empty(), "Укажите идентификатор библиотеки");
        ensure!(terms.len() <= 256, "В запросе может быть до 256 слов");
        ensure!(
            ids.len() <= 3000 && ids.iter().all(|id| *id > 0),
            "Укажите до 3000 карточек для поиска на доске"
        );
        let mut search = Search {
            terms: terms
                .iter()
                .enumerate()
                .filter(|(_, term)| !term.trim().is_empty())
                .map(|(i, term)| (i, alias(term)))
                .collect(),
            hits: Vec::new(),
        };
        // One retry handles a concurrent edit without exposing a stale cache.
        for _ in 0..2 {
            search.hits.clear();
            let rev = self.read_archive(|db, rev| {
                check_generation(db, generation)?;
                if !search.terms.is_empty() {
                    let cache = self.long_notes.get(generation, rev);
                    if !ids.is_empty() {
                        search.selected(db, ids, cache.as_deref())?;
                    } else if let Some(data) = cache {
                        search.indexed(db, &data)?;
                    } else {
                        let mut data = Snapshot {
                            generation: generation.into(),
                            rev,
                            entries: Vec::new(),
                            tail: None,
                        };
                        search.scan(db, 1, Some(&mut data), BUDGET)?;
                        self.long_notes.store(self, data);
                    }
                }
                Ok(rev)
            })?;
            if self.rev.load(Ordering::SeqCst) == rev {
                let mut out = json!({"generation":generation,"rev":rev});
                out["hits"] = Value::Array(search.hits);
                return Ok(out);
            }
        }
        bail!("Данные изменились в другом окне. Обновите библиотеку и повторите.")
    }
}

#[cfg(test)]
mod tests;
