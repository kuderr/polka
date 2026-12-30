# Sync your library through a folder

Use Polka on Windows, macOS and Linux, switching between computers even when you work offline. Each computer keeps its own local library. When you reconnect, your sync app transfers the files between devices. You can use iCloud Drive, OneDrive, Dropbox or any writable folder you can copy between computers.

For a one-time move, use a [ZIP backup](GUIDE.md#move-or-share-your-library). To edit the same library on several devices at once, use a [shared server](SERVER.md#share-one-library-across-devices).

## Before you transfer a library

Save a separate ZIP before switching versions. Use Polka 1.4 or later on every computer to keep board progress. Version 1.3 skips these marks when restoring a 1.4 archive.

**Development builds with boards in Trash.** Version 1.4.0 can skip removed boards when reading a newer ZIP. Use a build that supports Board Trash on every device before syncing or restoring. Keep the original ZIP until you have checked active boards, removed boards and progress.

## Set up the first computer

1. Start on the computer that already has your items. Open **Settings → Backup → Save ZIP**. Keep the archive outside the folder you plan to sync.
2. Create a folder such as `Study` on your cloud drive. Set it to stay available offline so you can open the files without an internet connection.
3. In the desktop app, go to **Settings → Library → Library folder → Choose folder**. Select `Study`. Polka creates a `Polka` subfolder inside it.
4. Click **Check now**. Wait for your sync app to finish uploading and for the files in `Study/Polka` to appear on the second computer. The time shown in Polka refers to the version on this computer. Check your sync app to confirm delivery to the other device.

## Connect the second computer

1. Download the entire folder and keep it available offline. If you already have items on this computer, save a separate ZIP backup first.
2. Open the same settings in the desktop app. Select **the same `Study` folder**, one level above `Polka`. The full path can differ between computers.
3. If the local library is empty, Polka loads the items automatically. Find a familiar card and open an attachment. If both libraries contain data and the versions differ, Polka asks which version to use.

Polka checks for changes automatically while the desktop app is running with the local library open. Before switching computers, save your edits, close **Quick capture** and click **Check now**. Wait for your sync app to finish transferring the files. When you quit, Polka tries to write the latest changes to the folder. If it runs out of time, it tries again the next time it starts.

## Resolve conflicting edits

If you edit both copies before the transfer finishes, Polka may ask you to choose a version. Pause editing on both computers.

1. In **Settings → Library → Library folder**, compare the item counts (including Trash) and seven-character version codes. The local timestamp shows when Polka detected the conflict. Folder timestamps show when each version was published. These times can’t tell you which edits came last.
2. Select **On this computer** or **In folder**, then click **Use selected version**. **Your choice applies to the whole library on all devices.** Polka cannot automatically merge individual edits. If the versions change before you confirm, refresh the list and choose again.
3. Wait for the selected version to reach your other devices before resuming work.

If another tab has an unsaved board draft when the library changes, choose **Save a copy** in that tab before reloading. Polka saves your edits on a separate board. If a card no longer has an exact match, Polka offers to replace it with a note that keeps the original title and connections.

### Recover a different version

Before applying your choice, Polka saves **every version offered**, including the one you selected, as a ZIP on this computer. Look under **Version backups** below the buttons for the path to `sync-conflicts`. Each archive name includes the version code from the list. Files starting with `polka-local-` hold the local version. Files starting with `polka-folder-` hold versions from the folder.

To inspect another version, [run a second library](SERVER.md#run-a-second-library). In that **empty library with no sync folder connected**, go to **Settings → Backup → Restore** and select the ZIP you need.

## If Polka is waiting for files

Check that the drive is connected, your sync app has finished downloading and the folder is available offline. Finish editing, close **Quick capture** and save or discard any clipboard drafts. Then click **Check now**.

If the initial setup was interrupted, reopen Polka on the computer that created the folder first. While the folder has no version files, other computers wait for them to arrive. Your local items stay in place.

If syncing still fails or the files are damaged, make a separate ZIP backup on each computer. Disconnect the folder on both computers and leave the old files in place. Start again with a **new, empty folder** on the computer that has the version you want to keep.

## What stays on disk

- The `Polka` subfolder contains a collection ID, each device’s catalog in `heads`, and attachments and covers in `objects`. The catalog includes cards, Trash, folders, study lists, custom order and boards. Polka leaves these files and ZIP backups unencrypted. Keep them private.
- The live SQLite database, access keys, agent permissions and interface settings stay on each device. Keep the live database outside your cloud drive and leave Polka’s internal files untouched.
- Each attachment can be up to 128 MiB. Folder sync and ZIP backups each allow up to 16 GiB of unique attachments per library snapshot. The catalog must be smaller than 128 MiB. A complete ZIP can be up to 17 GiB including the catalog and ZIP records. Polka verifies the attachment contents during export and restore.
- Allow space for the local library, the synced copy and your ZIP backups. Identical attachments share one copy in `objects`. Older files may remain there for other devices. Deletions sync too, so keep making independent ZIP backups.

## Disconnect the folder or switch to a server

Under **Settings → Library → Library folder**, choose **Disconnect folder → Disconnect and keep files**. Sync stops on this computer. Both the local library and the files on your cloud drive stay in place.

To use a [shared server](SERVER.md#share-one-library-across-devices), open **Settings → Library → Connect to another library**. Folder sync pauses while the remote library is open. Polka keeps the local data on this computer and won’t upload it to the server automatically. To switch back, choose **On this computer** in the same panel.
