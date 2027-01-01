//! Manual removal is separate from age-based rotation. Confirmation binds a
//! checked selection to the open library, disk and complete manifest set.
//! Local settings journal an explicit deletion so a restart can distinguish
//! an interrupted staging pass from an already committed removal.
use super::{
    digest, identifier, now, uuid,
    vault::{verified, Listing, Location, Vault, MAX_VERSIONS},
    Kind, Manager, Profile,
};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::time::{Duration, Instant};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    ids: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Confirmation {
    token: String,
    ids: Vec<String>,
    confirm: bool,
    #[serde(default)]
    confirm_protected: bool,
    #[serde(default)]
    confirm_last: bool,
}

fn validated(ids: Vec<String>) -> Result<BTreeSet<String>> {
    let count = ids.len();
    ensure!(
        (1..=MAX_VERSIONS).contains(&count) && ids.iter().all(|id| digest(id)),
        "invalid"
    );
    let ids = ids.into_iter().collect::<BTreeSet<_>>();
    ensure!(ids.len() == count, "invalid");
    Ok(ids)
}

pub(super) fn stage_file(name: &str) -> bool {
    name.strip_prefix(".removing-")
        .and_then(|s| s.strip_suffix(".tmp"))
        .and_then(|s| s.split_once('-'))
        .is_some_and(|(batch, id)| identifier(batch) && digest(id))
}

impl Location {
    // A copy of the drive can have the same marker. Opening that copy
    // must not finish or forget an operation on the original drive.
    pub(super) fn removal_key(&self) -> String {
        crate::store::hash(format!("{}\0{}", self.token, self.base.display()).as_bytes())
    }
}

#[derive(PartialEq, Eq)]
struct Selection {
    directories: [(u64, u64); 3],
    versions: BTreeSet<String>,
    bytes: u64,
    protected: usize,
}

fn versions(list: &Listing) -> BTreeSet<String> {
    list.copies.iter().map(|v| v.id.clone()).collect()
}

pub(super) struct Plan {
    token: String,
    expires: Instant,
    location: Location,
    ids: BTreeSet<String>,
    selection: Selection,
}

impl Plan {
    fn last(&self) -> bool {
        self.ids == self.selection.versions
    }

    pub fn response(&self) -> Value {
        json!({"token":self.token, "ids":self.ids, "bytes":self.selection.bytes,
            "protected":self.selection.protected, "last":self.last()})
    }
}

impl Vault {
    fn selection(&self, list: &Listing, ids: &BTreeSet<String>, verify: bool) -> Result<Selection> {
        ensure!(!list.damaged, "damaged");
        ensure!(list.staged.is_empty(), "busy");
        let all = versions(list);
        ensure!(ids.is_subset(&all), "stale");
        // Use the same allocation unit as the settings panel. A file shared
        // by any retained date contributes zero. Repeated references inside
        // the selection contribute at most one file.
        let unit = fs2::allocation_granularity(&self.root.path)?.max(1);
        let allocated = |bytes: u64| bytes.div_ceil(unit) * unit;
        let mut bytes = 0;
        let mut protected = 0;
        let mut retain = BTreeSet::new();
        let mut candidates = BTreeMap::new();
        for version in &list.copies {
            let m = &version.manifest;
            if ids.contains(&version.id) {
                protected += usize::from(m.kind == Kind::BeforeRestore);
                bytes += allocated(version.bytes);
                candidates.extend(m.content.objects());
            } else {
                retain.extend(m.content.objects().map(|(key, _)| key));
            }
        }
        for (key, size) in candidates {
            if retain.contains(key) {
                continue;
            }
            let file = self.objects.file(key).context("damaged")?;
            ensure!(file.metadata()?.len() == size, "damaged");
            if verify {
                verified(file, key, size)?;
            }
            bytes += allocated(size);
        }
        self.check()?;
        Ok(Selection {
            directories: [
                self.root.identity()?,
                self.versions.identity()?,
                self.objects.identity()?,
            ],
            versions: all,
            bytes,
            protected,
        })
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Journal {
    batch: String,
    ids: Vec<String>,
    committed: bool,
}

impl Journal {
    fn stage_name(&self, id: &str) -> String {
        format!(".removing-{}-{id}.tmp", self.batch)
    }

    fn stage(&self, vault: &Vault) -> Result<()> {
        for id in &self.ids {
            vault.version(id)?;
            vault
                .versions
                .rename_new(&format!("{id}.json"), &self.stage_name(id))?;
        }
        Ok(())
    }

    fn finish(&self, vault: &Vault) -> Result<()> {
        ensure!(identifier(&self.batch), "damaged");
        validated(self.ids.clone()).context("damaged")?;
        vault.check()?;
        let mut staged = Vec::new();
        let mut objects = BTreeMap::new();
        for id in &self.ids {
            let name = self.stage_name(id);
            if !vault.versions.path.join(&name).try_exists()? {
                continue;
            }
            let version = vault.read(&name, id)?;
            if self.committed {
                objects.extend(
                    version
                        .manifest
                        .content
                        .objects()
                        .map(|(key, n)| (key.to_owned(), n)),
                );
                staged.push((id, name));
            } else {
                // A failed pass cannot hide dates or overwrite another file.
                vault.versions.rename_new(&name, &format!("{id}.json"))?;
            }
        }
        if !self.committed {
            return Ok(());
        }

        // Recompute reachability even during recovery. Never sweep orphan
        // files, ZIPs, or data belonging to another library.
        let current = vault.list()?;
        ensure!(!current.damaged, "damaged");
        ensure!(
            current.staged.len() == staged.len()
                && staged.iter().all(|(_, name)| current.staged.contains(name)),
            "stale"
        );
        for version in current.copies {
            for (id, _) in version.manifest.content.objects() {
                objects.remove(id);
            }
        }
        for (key, size) in objects {
            if !vault.objects.path.join(&key).try_exists()? {
                continue;
            }
            verified(vault.objects.file(&key)?, &key, size)?;
            vault.objects.remove(&key)?;
        }
        // Keep the manifests until every exclusively owned object is gone.
        // Another interruption then merely repeats idempotent work.
        for (id, name) in staged {
            vault.read(&name, id)?;
            vault.versions.remove(&name)?;
        }
        vault.check()
    }
}

impl Manager {
    pub(super) fn plan_removal(&self, profile: &Profile, options: Value) -> Result<Plan> {
        let request: Request = serde_json::from_value(options).context("invalid")?;
        let ids = validated(request.ids)?;
        let location = profile.destination.as_ref().context("unavailable")?;
        location.own(&self.lib)?;
        let vault = location.open(false)?;
        let _lease = vault.lock()?;
        let selection = vault.selection(&vault.list()?, &ids, false)?;
        if let Some(latest) = &profile.latest {
            ensure!(selection.versions.contains(latest), "damaged");
        }
        Ok(Plan {
            location: location.clone(),
            token: uuid(),
            expires: Instant::now() + Duration::from_secs(300),
            ids,
            selection,
        })
    }

    fn after_removal(
        &self,
        profile: &Profile,
        plan: &Plan,
        vault: &Vault,
        list: &Listing,
    ) -> Result<Profile> {
        let mut next = profile.clone();
        let retained = list.copies.iter().find(|v| !plan.ids.contains(&v.id));
        if let Some(version) = retained {
            // Never silently remove the last good date if the newest
            // remaining manifest points to a damaged object. Keep the
            // existing schedule when its latest date has not changed.
            vault.load(&version.manifest)?;
            if next.latest.as_deref() != Some(&version.id) || next.verified.is_none() {
                next.latest = Some(version.id.clone());
                next.changed = Some(version.manifest.created);
                next.verified = Some(now());
                next.empty_since = None;
                next.error = None;
            }
        } else {
            next.latest = None;
            next.changed = None;
            next.verified = None;
            next.history.clear();
            next.error = None;
            // Do not immediately recreate a deliberately removed last date.
            next.empty_since = Some(now());
        }
        Ok(next)
    }

    pub(super) fn delete(&self, profile: &mut Profile, plan: Plan, options: Value) -> Result<()> {
        let choice: Confirmation = serde_json::from_value(options).context("invalid")?;
        ensure!(
            choice.token == plan.token
                && Instant::now() < plan.expires
                && validated(choice.ids)? == plan.ids
                && profile.destination.as_ref() == Some(&plan.location),
            "stale"
        );
        ensure!(
            choice.confirm
                && (plan.selection.protected == 0 || choice.confirm_protected)
                && (!plan.last() || choice.confirm_last),
            "invalid"
        );
        plan.location.own(&self.lib)?;
        let vault = plan.location.open(false)?;
        let lease = vault.lock()?;
        let list = vault.list()?;
        ensure!(
            vault.selection(&list, &plan.ids, true)? == plan.selection,
            "stale"
        );
        let mut next = self.after_removal(profile, &plan, &vault, &list)?;
        let mut journal = Journal {
            batch: uuid(),
            ids: plan.ids.iter().cloned().collect(),
            committed: false,
        };
        profile
            .removals
            .insert(plan.location.removal_key(), journal.clone());
        self.save(profile)?;
        let commit = (|| {
            journal.stage(&vault)?;
            let retained = vault.list()?;
            ensure!(
                !retained.damaged
                    && retained.staged.len() == plan.ids.len()
                    && plan
                        .ids
                        .iter()
                        .all(|id| retained.staged.contains(&journal.stage_name(id)))
                    && versions(&retained) == &plan.selection.versions - &plan.ids,
                "stale"
            );
            journal.committed = true;
            next.removals
                .insert(plan.location.removal_key(), journal.clone());
            self.save(&next)?;
            *profile = next;
            self.clear_journal(profile, &vault)
        })();
        if commit.is_err() {
            // A failed flush can have persisted either profile. Read back the
            // authoritative phase before deciding whether to roll back.
            drop(lease);
            if let Ok(mut actual) = Profile::load(&self.lib, false) {
                let _ = self.finish_removal(&mut actual);
            }
        }
        commit
    }

    fn clear_journal(&self, profile: &mut Profile, vault: &Vault) -> Result<()> {
        profile.active_removal().context("damaged")?.finish(vault)?;
        let mut clean = profile.clone();
        clean.removals.remove(
            &profile
                .destination
                .as_ref()
                .context("damaged")?
                .removal_key(),
        );
        self.save(&clean)?;
        *profile = clean;
        Ok(())
    }

    pub(super) fn finish_removal(&self, profile: &mut Profile) -> Result<()> {
        if profile.active_removal().is_none() {
            return Ok(());
        }
        ensure!(self.server.is_none(), "unavailable");
        let location = profile.destination.as_ref().context("damaged")?;
        location.own(&self.lib)?;
        let vault = location.open(false)?;
        let _lease = vault.lock()?;
        self.clear_journal(profile, &vault)
    }
}
