# Add a folder once

Open **Add → Folder** in the main library. Pick one course or reference folder on the device. Review its files, clear the checkboxes for anything you want to leave out, then choose a destination. **Map** follows the checked folders and files. Select a file on the map or in the list to inspect it. **Skipped** lists files that cannot be added and explains why.

Choose **Add to Polka** to copy the selection. **Show** opens the imported root. The source stays untouched. This creates ordinary cards and folders. The map is a temporary view of the hierarchy. A board and its links are separate choices.

## What gets copied

- The source folder name becomes a project at the top level or a child of the selected destination. A folder of the same name at that location is reused. Opening **Add** in a matching root offers to reuse it, so a second pass can add files left out the first time.
- Polka compares file contents with active attachment cards throughout the library. It skips files already present and keeps the first checked path in sorted order when several files have the same contents. Clear the first path or its parent to use the next checked copy. The map, upload size and skipped file list update together. Existing cards stay where they are. Different files with the same name can coexist.
- Only a successful new attachment creates its missing ancestors. Empty, excluded and duplicate-only branches create nothing. Each file commits independently. **Stop** finishes the current file before stopping. After an interruption **Review again** opens the remaining choices against a refreshed library. If the connection was lost, verify the result after reconnecting.
- The picker supplies relative paths. Some browsers and WebViews only supply individual files. In that case Polka asks for a folder name and explicitly offers a flat copy. Directory drag and drop is unnecessary. The host can omit empty folders, hidden entries or links before the picker returns.
- The review can display PDF pages, bounded raster images and a plain-text excerpt of up to 64 KiB from common text files. A file without a preview can still be added. Opening a saved card uses the regular readers.

## Scope and limits

The picker accepts up to 2,000 files per pass, up to 128 MiB per nonempty file and 32 source directory levels including the root. Folder names allow 90 Unicode characters and file names allow 220. Polka skips invalid path components, hidden names, common system and generated directories, shortcut files and recognizable credential files. The [name policy](../src-tauri/src/store/folder_policy.json) is shared by the picker and server. The picker also checks likely credentials in plain text and skips subtrees marked as Polka data or sync directories. These checks are conservative and can miss secrets, especially in archives and binary files. Select only material suitable for the destination library.

The review reads one file at a time on the selecting device. It needs a secure browser context for SHA-256. Before confirmation no file, digest or directory name is sent to the server. With a remote library, confirmation uploads the selected files to that library. There is no background watch on the source. To keep copies of a whole Polka library on several computers, see [folder sync](FOLDERS.md).

## API and agent access

The desktop and browser clients share `POST /api/folder-file`. Each multipart request carries a `metadata` JSON field followed by a `file` part. Metadata contains the current `generation`, existing `parents` from the project down to the chosen destination, imported `folders` from the selected root through the file's parent, the base `name` and the lowercase SHA-256 `digest` of the reviewed bytes. Both path arrays use `{id, name}` pairs. An imported folder ID of zero means the user reviewed that location as absent. The server verifies the generation, exact path and IDs before committing a new attachment. It returns `ids` and the resolved `folders` IDs, or `duplicates` for an existing card. Existing folder IDs from successful writes are reused throughout the pass.

The endpoint accepts the same owner or signed-in device authorization as regular file uploads. It never takes host filesystem paths. Extension and MCP credentials do not authorize a file upload. The user picks source files and confirms the copy on the device. An authorized [MCP client](MCP.md) can then use `library_overview`, `search_materials` with the folder ID and `include_subfolders`, and `read_material` to identify the resulting cards and file metadata. With add access, use `create_board` to arrange those IDs when requested. A folder name alone does not grant filesystem access.

## Checks

Run `npm run test:core` for filtering and path approval. With the current web build embedded in the standalone server, run `node tests/folder-import.mjs` for the picker and upload flow. The script uses a disposable library and generated course files. Set `POLKA_FOLDER_PROOF=1` to save review images under `build/proof/`. The Rust library tests in `store::folder_upload::tests` cover retries, stale ancestors, changed bytes, private names and rollback when attachment storage is damaged.
