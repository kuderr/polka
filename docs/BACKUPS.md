# Verified local backups

On a normal desktop launch, Polka sets up **daily backups with one day of retention** beside the working `Library` folder, under `Polka Backups/<library ID>`. It preserves an existing destination, schedule or explicit disconnection. A custom `POLKA_DATA` profile needs an explicit choice in **Settings → Backup**. Starting MCP does not configure backups.

The built-in location protects against accidental edits. Choose a separate physical disk for protection against loss of the working disk. Avoid shared or publicly readable folders. Snapshots and ZIPs contain unencrypted personal material. Selecting a folder shows an estimate and any existing copies. Save the settings to change the destination. Switching locations leaves the previous directory intact.

## Schedule and retention

Choose manual, every six hours, daily or weekly and keep 1, 7, 30 or 90 days. Turning automatic backups off keeps the configured folder and its history available for manual use. The native worker checks at startup and about once a minute while Polka runs, including in the tray. After a missed interval it runs once. An unchanged catalog gets a new successful verification time without another dated copy. An unavailable disk or a failed write leaves the previous successful time intact. Reconnect the original disk or choose another folder.

**Create now** uses the same storage and retention rules. A shorter retention setting takes effect after a successful backup check. Polka keeps the latest verified copy, protected rollback points and all their shared data. Use **Save ZIP** for an independent, portable copy. Automatic cleanup leaves manual ZIPs and protected pre-upgrade ZIPs alone.

## Recover a copy

Open a date to compare it with the current library. Search its saved contents and restore a card or board as a copy. For a full replacement, finish editing, disconnect [folder sync](FOLDERS.md) and configure a writable backup location for the current library. Polka verifies the incoming data in a separate database, writes a protected snapshot of the current state and checks for concurrent edits before committing. Open the protected date to reverse a replacement. Review the changes before reconnecting sync.

After losing a profile, choose the original backup folder, its `Polka Backups` subfolder or a specific `Polka Backups/<library ID>` directory. When there are several histories, select the library and date to open. You can recover a copy before saving a destination. Other libraries stay read-only. Saving configures a separate directory for the current library. Copy a whole library directory when moving it. Each date needs the shared objects.

## Remove selected dates

Select one or more dates in the current destination. Review the space that removal will free. The total counts a shared file once, and only if no remaining date needs it. Protected rollback points and the last remaining date require explicit confirmation. Removing every date clears the verification time. The next scheduled check runs one interval later, or you can create a copy immediately. Removal leaves independent ZIPs and other libraries untouched.

Polka rechecks the selection and destination at confirmation. If the history changed, review a fresh selection. Before keeping a shorter history, Polka verifies its newest remaining date. An interrupted operation resumes when the original destination is available. Polka restores dates staged before a failed commit or finishes cleaning up a committed removal. If you switched disks, select and save the original destination again to resume.

## Space and integrity

Each library has a private directory under `Polka Backups`. A dated JSON manifest lists the complete catalog and all required file hashes. Original attachments and covers share a SHA-256 object pool with Zstandard-compressed catalog parts. Card groups span 256 IDs. The archive projection preserves card order, tags, Trash, study progress and boards. It excludes access keys, active sessions, agent settings and local edit history.

Polka measures unique objects, manifests, the library marker and standalone ZIPs inside this directory using the volume's allocation unit. The forecast uses recent unique growth, including checks with no changes. With little comparable history it models a change to one compressed group. Manual mode estimates one run. New large files can exceed the estimate. Peak space is the extra space for a new copy **before** cleanup. The worker checks free space again when writing.

Every successful run reopens the manifest, verifies the catalog and relationships, and hashes every referenced file. Staging and publication happen on the destination volume. Broken manifests block cleanup. A shared file can affect several dates. Keep an independent ZIP and use another location if a damaged object blocks future writes.

The catalog must stay below 128 MiB. A file can be up to 128 MiB and unique files can total 16 GiB per date. The reader bounds the index to 4,096 manifests, 64 MiB per manifest and 128 MiB of manifest data per library directory. The folder picker checks up to 64 library directories and 16,384 dates at once. Select a specific library directory for a larger collection. The working directory, sync folder and export tree must stay outside the backup store.

## Standalone server

The server owner can opt in by setting `POLKA_BACKUP_DIR` to an existing absolute directory before starting the process. The server uses the daily schedule and one-day retention. Unset the variable to disable the worker. A browser, extension or MCP session cannot select a server path or replace a populated library. The [server guide](SERVER.md) describes the separate ZIP workflow.
