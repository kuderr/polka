//! Measure this namespace once. Forecast a future retention window from the
//! unique bytes actually added on previous runs. Neither changing settings
//! nor inspecting a candidate destination removes anything.
use super::{
    catalog::Manifest,
    disk,
    vault::{Listing, Location},
    Frequency, Kind, Settings, DAY, RETENTION,
};
use anyhow::{ensure, Result};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Sample {
    pub at: i64,
    pub added: u64,
    pub frequency: Frequency,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Space {
    current: u64,
    shared: u64,
    protected: u64,
    pub free: Option<u64>,
    low: u64,
    high: u64,
    pub peak: u64,
    shortfall: u64,
    suggested_days: Option<u16>,
    approximate: bool,
    #[serde(skip)]
    pub damaged: bool,
}

impl Space {
    pub fn full(&self) -> bool {
        self.free.is_some_and(|free| self.peak > free)
    }
}

struct Inventory {
    pool: BTreeMap<String, u64>,
    standalone: u64,
    block: u64,
    free: Option<u64>,
}

impl Inventory {
    fn read(location: &Location) -> Result<Self> {
        // Polka Backups may be a mount point on a different volume from
        // its parent. Charge the marker and objects on the actual volume.
        let path = location.path();
        let folder = location.base.join(super::FOLDER);
        let volume_path = if path.try_exists()? {
            &path
        } else if folder.try_exists()? {
            &folder
        } else {
            &location.base
        };
        let dir = disk::Dir::open(volume_path)?;
        let volume = fs2::statvfs(&dir.path).ok();
        let mut inventory = Self {
            pool: BTreeMap::new(),
            standalone: 0,
            block: volume
                .as_ref()
                .map_or(4096, fs2::FsStats::allocation_granularity)
                .max(1),
            free: volume.as_ref().map(fs2::FsStats::available_space),
        };
        if volume_path == &path {
            for entry in fs::read_dir(path.join("objects"))? {
                let entry = entry?;
                let name = entry.file_name();
                let Some(key) = name.to_str().filter(|s| super::digest(s)) else {
                    continue;
                };
                let meta = entry.metadata()?;
                disk::allowed(&meta)?;
                ensure!(meta.is_file(), "invalid_folder");
                inventory.pool.insert(key.into(), meta.len());
            }
            // Only account for standalone archives kept inside this library's
            // own directory. Do not inspect unrelated files on the drive.
            for entry in fs::read_dir(path)? {
                let entry = entry?;
                if entry
                    .path()
                    .extension()
                    .is_some_and(|s| s.eq_ignore_ascii_case("zip"))
                    && entry.file_type()?.is_file()
                {
                    inventory.standalone = inventory
                        .standalone
                        .saturating_add(inventory.size(entry.metadata()?.len()));
                }
            }
        }
        dir.check()?;
        Ok(inventory)
    }

    fn size(&self, n: u64) -> u64 {
        n.div_ceil(self.block).saturating_mul(self.block)
    }

    fn project(
        &self,
        list: &Listing,
        next: &Manifest,
        settings: Settings,
        history: &[Sample],
    ) -> Result<Space> {
        let mut protected = self.standalone;
        let mut fixed = BTreeSet::new();
        let mut referenced = BTreeSet::new();
        let mut damaged = list.damaged;
        let mut current = self.standalone + self.block; // collection marker
        for v in &list.copies {
            current += self.size(v.bytes);
            let protect = v.manifest.kind == Kind::BeforeRestore;
            if protect {
                protected += self.size(v.bytes);
            }
            for (id, bytes) in v.manifest.content.objects() {
                damaged |= self.pool.get(id) != Some(&bytes);
                referenced.insert(id);
                if protect {
                    fixed.insert(id);
                }
            }
        }
        let mut shared = 0;
        let mut unreferenced = 0;
        for (id, &bytes) in &self.pool {
            let n = self.size(bytes);
            current += n;
            if fixed.contains(id.as_str()) {
                protected += n;
            } else if referenced.contains(id.as_str()) {
                shared += n;
            } else {
                // Incomplete runs and foreign objects are never promised as
                // reclaimed space.
                unreferenced += n;
            }
        }
        let same = next.kind != Kind::BeforeRestore
            && list
                .copies
                .first()
                .is_some_and(|v| v.manifest.content.digest == next.content.digest);
        let header = self.size(serde_json::to_vec(next)?.len() as u64);
        let mut peak = if same { 0 } else { header };
        let mut base = protected + unreferenced + self.block;
        if !same || list.copies[0].manifest.kind != Kind::BeforeRestore {
            base += header;
        }
        let mut objects = BTreeSet::new();
        for (id, bytes) in next.content.objects() {
            if !objects.insert(id) {
                continue;
            }
            let n = self.size(bytes);
            if !self.pool.contains_key(id) {
                peak += n;
            }
            if !fixed.contains(id) && (referenced.contains(id) || !self.pool.contains_key(id)) {
                base += n;
            }
        }
        let include = |sample: &&Sample| sample.at >= next.created.saturating_sub(28 * DAY);
        let history: Vec<_> = history.iter().filter(include).collect();
        let matching: Vec<_> = history
            .iter()
            .filter(|s| s.frequency == settings.frequency)
            .collect();
        let approximate = matching.len() < 3;
        let mut growth: Vec<_> = if approximate {
            history.iter().map(|s| s.added).collect()
        } else {
            matching.iter().map(|s| s.added).collect()
        };
        if approximate {
            // With little history, show the measured first copy and an
            // illustrative change to one compressed group, never 100% of
            // the attachment pool for every date.
            let groups = &next.content.chunks;
            growth.push(0);
            growth.push(header + self.size(groups[groups.len() / 2].bytes));
        }
        growth.sort_unstable();
        let project = |days| {
            if let Some(interval) = settings.frequency.interval() {
                let dates = ((i64::from(days) * DAY - 1) / interval) as u64;
                let bound = |amount: u64| base.saturating_add(dates.saturating_mul(amount));
                return (
                    bound(growth[growth.len() / 10]),
                    bound(growth[growth.len() - 1 - growth.len() / 10]),
                );
            }
            // Manual mode anticipates just the next successful operation.
            let cutoff = next.created.saturating_sub(i64::from(days) * DAY);
            let mut size = base;
            let mut retained = objects.clone();
            for (i, v) in list.copies.iter().enumerate() {
                if (same && i == 0)
                    || v.manifest.kind == Kind::BeforeRestore
                    || (!damaged && v.manifest.created <= cutoff)
                {
                    continue;
                }
                size += self.size(v.bytes);
                for (id, bytes) in v.manifest.content.objects() {
                    if !fixed.contains(id) && retained.insert(id) {
                        size += self.size(bytes);
                    }
                }
            }
            (size, size)
        };
        let (low, high) = project(settings.days);
        let deficit = |high: u64| {
            self.free.map_or(0, |free| {
                peak.max(high.saturating_sub(current)).saturating_sub(free)
            })
        };
        let shortfall = deficit(high);
        let suggested_days = RETENTION
            .into_iter()
            .rev()
            .find(|&d| shortfall > 0 && d < settings.days && deficit(project(d).1) == 0);
        Ok(Space {
            current,
            shared,
            protected,
            free: self.free,
            low,
            high,
            peak,
            shortfall,
            suggested_days,
            approximate: approximate && settings.frequency != Frequency::Manual,
            damaged,
        })
    }
}

pub(super) fn estimate(
    location: &Location,
    list: &Listing,
    next: &Manifest,
    settings: Settings,
    history: &[Sample],
) -> Result<Space> {
    let inventory = Inventory::read(location)?;
    let mut result = inventory.project(list, next, settings, history)?;
    if !location.path().try_exists()? {
        result.current = 0;
        result.peak += inventory.block;
        result.shortfall = result
            .free
            .map_or(0, |free| result.high.max(result.peak).saturating_sub(free));
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        snapshots::{catalog::Prepared, uuid, vault::Version},
        store::{hash, Library, MB},
    };
    use tempfile::tempdir;

    #[test]
    fn compares_increment_and_peak_before_cleanup_not_total_store_size() -> Result<()> {
        let home = tempdir()?;
        let lib = Library::open(home.path().into())?;
        let prepared = Prepared::capture(&lib)?;
        let block = 4096;
        let file = 2 * MB as u64;
        let mut inventory = Inventory {
            block,
            standalone: block * 3,
            free: Some(file),
            pool: BTreeMap::new(),
        };
        let mut listing = Listing::default();
        let mut history = Vec::new();
        let manifest = |day: u8| {
            let mut content = prepared.content.clone();
            content.digest = hash(&[day]);
            content.files.insert(hash(&[day, 1]), file);
            Manifest {
                version: 1,
                token: uuid(),
                created: i64::from(day) * DAY,
                kind: Kind::Scheduled,
                content,
            }
        };
        for day in (1..=7).rev() {
            let saved = manifest(day);
            history.push(Sample {
                at: saved.created,
                added: file + block,
                frequency: Frequency::Daily,
            });
            for (id, bytes) in saved.content.objects() {
                inventory.pool.insert(id.into(), bytes);
            }
            listing.copies.push(Version {
                id: hash(&[day]),
                bytes: 640,
                manifest: saved,
            });
        }
        let next = manifest(8);
        let mut settings = Settings {
            frequency: Frequency::Daily,
            days: 7,
        };
        let seven = inventory.project(&listing, &next, settings, &history)?;
        assert_eq!(seven.current, seven.low);
        assert_eq!(seven.low, seven.high);
        assert_eq!(seven.peak, file + block);
        assert_eq!(seven.shortfall, block);
        assert!(seven.full());
        assert_eq!(seven.suggested_days, None);
        inventory.free = Some(file + block);
        settings.days = 30;
        let thirty = inventory.project(&listing, &next, settings, &history)?;
        assert!(!thirty.full());
        assert!(thirty.shortfall > 0);
        assert_eq!(thirty.suggested_days, Some(7));
        assert_eq!(thirty.current, seven.current);
        settings.frequency = Frequency::SixHours;
        assert!(
            inventory
                .project(&listing, &next, settings, &history)?
                .approximate
        );
        settings.frequency = Frequency::Manual;
        settings.days = 1;
        let manual = inventory.project(&listing, &next, settings, &history)?;
        assert_eq!(manual.high, manual.low);
        assert!(manual.high < manual.current);
        assert_eq!(manual.peak, file + block);
        assert_eq!(manual.protected, inventory.standalone);
        assert_eq!(manual.shortfall, 0);
        Ok(())
    }
}
