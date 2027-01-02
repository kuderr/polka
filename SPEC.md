# Polka product specification

See the [verification report](docs/STATUS.md) for the checks completed on each release.

Polka is a personal library for one person. The app, extension and website support English, Russian, Spanish, Brazilian Portuguese, German, French, Japanese and Simplified Chinese. Deliver a working desktop app, web client and browser extension, with verified user workflows. First use is free and requires no registration, third-party API keys or internet connection.

## 1. Success criteria

Someone collecting Unreal Engine lessons saves a video with one browser shortcut, copies a screenshot of a graph from the editor and pastes ten URLs. Days later, they find the material by picture or keyword, build a three-step study plan, mark a step complete and pick up where they left off. They never have to describe or tag an item.

In order of priority, protect the data, minimize the number of actions, keep the interface responsive, make previews easy to recognize, support organization and then consider additional features. Save links without waiting for the network. Keep the product free of mandatory AI services, recommendation feeds, gamification and paid sync requirements.

## 2. Interface

- **Shelf** is the main view. Keep the sidebar toggle, location, search, view switcher and one primary **Add** button easy to reach. Keep the header and title aligned across views. Each grid card shows a title, source and preview. Use a white or graphite background, neutral controls and color from the items themselves. Keep less frequent actions in menus.
- **Gallery** fits uncropped images into rows and **List** shows compact rows. Switching between these views and the grid keeps the folder, filters, order and selection. Clear the selection when entering or leaving a board. Render only a window of cards around the viewport. Remember the view, theme and last location on the device.
- **Today** shows a study plan with one active item, a note about what to do and an ordered queue. Completing a step advances to the next one and leaves the source in the library.
- Take interaction cues from 21ar/open-ui’s [move to a collection](https://github.com/21ar/open-ui/blob/main/guides/references/1827049989/DESIGN.md) and [choose a folder after saving](https://github.com/21ar/open-ui/blob/main/guides/references/1129711171/DESIGN.md) examples. Use Polka’s own components and artwork. Avoid distracting animation.
- Provide alternatives to drag and drop. Preserve keyboard focus, show focus and selection states, support `Escape` to dismiss menus and dialogs, and respect reduced motion. Check narrow browser windows, dark mode, long labels in every language and an empty library.

## 3. Behavior

### Quick capture

1. Outside an editor, accept pasted text, one or more links and images. Keep a paragraph containing a URL intact. Split a group consisting entirely of URLs separated by spaces or line breaks into individual items. Report the result and the duplicate count.
2. Copy files into the library when the user drops them on the shelf or selects them in a system dialog. Leave the originals untouched. Accept PDFs, illustrations, documents, audio and video as attachments. Create thumbnails for common raster image formats.
3. **Add** opens a small dialog with one input and a selected destination. Within a project, use the current folder. Elsewhere, use **Inbox** or the last destination chosen for quick capture. Make the title optional. After a successful save, offer to change the destination or undo the save.
4. While the desktop app is running, a configurable system-wide shortcut opens **Quick capture** over other apps. Keep system search available. If a shortcut conflicts with another command, explain the problem and leave manual capture available. On macOS, return focus to the previous app after saving unless the user has switched to another app.
5. The Chromium extension saves a tab, a selected quote with its page URL or a screenshot of the visible part of a page on request. Require a user action for screenshots. Pair with the desktop app by confirming a six-digit code. Offer one-step capture of highlighted tabs and a separate action to add tags. Allow batch selection of open tabs, clear the selection when switching libraries and leave browsing history untouched. Confirm success only after the write completes.

### Temporary clipboard capture

- Keep **Clipboard capture** separate from batch paste and off by default. Start only when the user requests it. Ignore existing clipboard contents at startup. Collect only newly copied URLs unless the user also enables text and screenshots.
- Show the current state, remaining time and a **Stop** control. Limit a session to five minutes and 100 drafts. Cap individual images at 12 MiB and their combined size at 48 MiB. Skip exact duplicates within a session. Filter likely keys and passwords and explain that the filter can miss sensitive data.
- Keep drafts in memory until confirmation. During review, leave the database unchanged and make no network or preview requests for drafts. Stopping capture keeps the list available for review. Let the user exclude individual entries, choose a folder, save the selection or discard it. Clear drafts on reset or process exit.
- In the web client, support explicit paste and upload actions. Reserve system-wide shortcuts and clipboard monitoring for the desktop app.

### Library and study lists

- Treat each project as a top-level folder. Support subfolders, renaming, moving and navigating up. Reject moves that would create a cycle. Preserve a folder’s contents when deleting it. Provide separate **All items**, **Inbox** and **Trash** locations.
- When previews are enabled, fetch public HTTP(S) pages in the background. Extract the title, description and Open Graph or Twitter image. Recognize YouTube IDs. If a request fails, keep the card with its domain. Allow a custom cover, edits to the note and a preview retry. User edits take precedence over background results.
- Let users inspect a card, open its source, change its title, add a note, move it, add it to study lists, move it to Trash and restore it. Support multiple lists with independent step order and completion marks. A single item can appear in several plans without duplicating the original.
- Search titles, notes, URLs and descriptions, including Cyrillic text. Open search with `Ctrl+K` or `⌘K`. Allow bulk selection and moves. Preserve meaningful URL parameters, including video timestamps. Saving a link again must preserve existing annotations.
- Match every whitespace-separated word as a substring across these fields, the file name and the folder path, including ancestors. Normalize to NFC, lowercase and treat `ё` as `е` in text queries. Apply the same rules in `search_materials`. Tags use their own dictionary and IDs.
- Back up original files and library structure. Exclude access keys. Validate integrity before restoring into an empty library and never execute archived content. A restore alone must not contact the saved sites. Offer **Find covers** afterward to fetch missing images while preserving saved titles and custom covers.
- For a regular desktop profile, keep [automatic backups](docs/BACKUPS.md) next to the library. Default to daily checks and one day of history. Respect existing settings and explicit opt-outs. Let people change the destination, schedule and retention after checking the disk estimate. A server or a custom data directory requires explicit configuration. Preserve a separate ZIP before changing a library’s storage format.
- Show copies found in a selected folder before changing where new backups go. Keep other libraries read-only. Retain the last good automatic copy until a verified replacement exists. Support explicit deletion of one or more local copies after showing the reclaimable space. Require a clear warning before removing the last copy or a protected recovery point.
- In the local desktop app, let the owner compare a saved date with the current library and restore a card or board as a copy. Replacing the whole library requires a current preview, explicit confirmation and a verified recovery point. Block replacement during folder sync or active edits.
- Let people [share a selection](docs/EXCHANGE.md) as a portable `.polka` file, inspect it and add it as a new project to a populated library. Leave personal annotations and board progress off by default. Keep existing cards intact and make reuse of matching sources explicit. Support the same files unpacked through a desktop folder picker.
- **Tags.** Use stable library-wide IDs, optional names and colors, any/all/untagged filters and `#tag` search. Keep one-action capture available without tags. Batch assignment must preserve folder location, hidden list steps and progress. A duplicate capture must not replace the existing card’s tags. In Settings, make the color swatch a labeled button and offer **Tag color** in the row menu. Both open the tag editor with the color field focused; save explicitly and offer **No color**. Deleting a tag hides assignments for recovery; merging requires a separate preview and confirmation.
- **Folder and list recovery.** Keep removed folders and custom study lists in Trash. Restore nesting, card locations, boards, step order and marks when still applicable, reporting name or location conflicts. Protect Today. Permanent removal requires its own confirmation and does not delete the underlying materials.

### Notes, tasks and links

- Keep the note as editable Markdown text. Provide formatting controls, list continuation and a preview that never executes embedded HTML. Within the editor, `Ctrl+B`, `Ctrl+I` and `Ctrl+K` format bold, italic and link text. Use `⌘` on Mac.
- Show checklist lines as **Tasks** and standalone public links and image URLs under **Links**. Adding, toggling or removing an entry changes the corresponding text. Save these actions immediately in reading mode and keep them in the draft during editing. Warn before closing a changed draft. Reject stale edits and leave the text available to copy.
- **Tidy up** previews proposed changes line by line. Apply only checked suggestions to the draft. Keep the original sentence when extracting a link and skip fenced code.
- For local desktop libraries with folder sync off, keep up to four recovery copies of unsaved card edits on the device. Store only changed title, URL and note fields. Skip oversized edits and detected secrets. Offer **Restore** or **Delete** only for the same library and card revision within seven days. Restore into the editor and wait for **Save** before writing to the library.
- Reuse matching library cards and their covers. Opening a note may read the local preview cache without visiting linked sites. With previews enabled, fetch missing previews for newly saved links or on explicit refresh. Exclude this cache from backups and folder transfers.

### Shelf and navigation

- Request smaller covers only for grid and list tiles that fit at the display's pixel density. Upgrade the image if a tile grows. Preserve the usual image for gallery layout, boards, detail, downloads and backups.

- Give projects and settings separate controls. The left sidebar contains a tree of folders, subfolders, boards and study lists. Provide a toggle button, `Ctrl+B` or `⌘B`, a resize handle, tree search and a compact slide-out version.
- Move boards and folders by dragging them within the sidebar. Provide the same choices through menus. Keep board identity, progress, links, history and card locations intact. Reject cycles and stale moves.
- **Resume** reopens a recent card, board or study step. Keep up to three references per library on this device and let the user clear them. Skip missing or trashed items. If the saved step is complete, use the first available unfinished step.
- **Reading positions.** Reopen a local PDF at its page, vertical reading position and zoom, or a local recording paused at the saved time. A finished recording starts at the beginning. Show the position on the card and open the file directly from Resume. Keep up to 32 positions per library on the device, matched by card ID and attachment hash. **Recent items → Clear history** removes these positions along with the three recent destinations. Leave external players, study progress and the original files unchanged.
- **PDF reader.** Scroll continuously between pages. Keep the current page visible in a collapsible thumbnail strip and allow browsing the strip independently. Start with thumbnails hidden on narrow screens. Support direct jumps by page number and keyboard navigation. Limit rendering to the pages near each viewport.
- In folders with children, offer **Folders and items** for immediate subfolders and direct cards, and **Include items in subfolders** for the whole branch. Remember this choice per library and folder on the device. Reordering direct cards must preserve the positions of nested cards.
- Plain text searches the entire library by default. A tag or active tag filter defaults to the current folder's view or Inbox. Keep Trash separate. Show the effective scope in search, use it for the accessible name, tag suggestions and result count, and let users switch without losing their text, tags or focus. Keep the override until they close search or leave the location.
- Open **Settings** on the right with its button, `Ctrl+,` or `⌘,`. Pressing the assigned shortcut again closes the panel. Release focus and scrolling immediately while the panel slides out. Skip the animation when reduced motion is enabled. Show the sections immediately. On narrow screens, open a section on its own screen with a way back. Include **General**, **Shortcuts**, **Library**, **Extension**, **Agents · MCP** and **Backup**. The desktop app also offers **Connect to another library** under **Library**.
- In Shelf, Gallery and List, sort by date added, date modified, title, type or size, or use a custom order. Adjust card size independently. Support dragging one card or a group, `Shift` for range selection, `Alt` plus an arrow key for reordering, and undo. Store custom order separately for each folder, Inbox and All items. Moving cards to a folder changes their location. Adding them to a study plan creates references to the same cards.
- Open context menus with right-click or `Shift+F10` on the shelf, in the project tree, in a study list, on a board and in an open card. Keep actions specific to the selection or target. Allow pasting on empty shelf space and placing a sticky note at the selected point on the board.
- Keep Today, Move, Tags and supported board placement on the first level of a card’s menu. For one shelf card or an open card, place **Where it’s used** first in **More actions** and **Share…** alongside Markdown in **Copy and export**. Keep sharing and compact Markdown directly available for multiple cards. Let a narrow window show one menu level at a time, with a way back to the same group. Dismissing a reference or sharing dialog should preserve reading position and focus in the open card.
- Keep transitions for additions, changes and removals brief. Animate only visible items. Respect the system preference and Polka’s **Reduce motion** setting. Test several quick saves in succession and verify where focus returns after a panel closes.

### Boards

- Offer **Board** for projects, subfolders, Inbox and All items. Allow several named boards per folder. The board name opens a picker with search across board names and folder paths, device-local favorites and navigation across folders.
- Users can start with an empty board, place a selection, search the library for items or paste through the standard capture flow. Store card references and read titles and previews from the current library. Show uncaptioned images without a frame. Preserve their proportions on resize and in PNG export. Use higher-resolution local images when available for zoom and export.
- For selected images, offer **Transparent**, **White** and **Black** backgrounds. Store the choice per board block in `tone` (unset, `paper` or `ink`). Apply it only within the image bounds on screen and in PNG exports. Keep the source file, caption and other boards unchanged.
- Support free placement, box selection, zoom, panning, a grid, sticky notes, text, rectangles, diamonds, ellipses, a pencil and an eraser. Connectors can have a label, direction and solid or dashed line. Include undo, redo and PNG export.
- Pan in both axes with two-finger scrolling and zoom around the pointer with pinch or Ctrl+wheel. When connecting or moving an endpoint, preview and snap to the nearest port on the target block. Explicit port hits take priority.
- The eraser accepts a single click or a box drawn from empty space. Highlight fully enclosed editable objects and their attached wires, cancel with Escape and commit on release as one undoable board edit. Preserve library cards.
- Keep a bounded, local [history of board edits](docs/BOARD_HISTORY.md). Preview earlier versions, name a point, recover a block or the whole board, and create a separate variant with optional progress. A recovery keeps the current state available. Full backups, transfers and folder sync carry the current board without its local edit history.
- **Focus** temporarily fits the selection, its immediate neighbors or all connected blocks in either direction. A selected connector includes both endpoints. Preserve the full scene and restore the entry camera and selection on exit. In dim mode, outside-branch blocks within the active direction remain navigation targets, but cannot be dragged, connected, edited or selected normally; their contents and controls are inert. Hidden blocks, blocks excluded by a direction and outside-branch connectors are not navigation targets.
- In Focus, follow one block on an unmodified click or tap, or by focusing its wrapper with Tab and releasing Space. In dim mode this includes unrelated outside-branch blocks within the active direction. Recalculate the branch and count at the chosen depth, keep the camera stable and preserve dim/hide mode. Enter and F2 must not open or edit a dimmed wrapper. Dragging, panning, modified activation, multi-selection, progress controls and menus must not change the root. User camera movement cancels a pending Space activation; a programmatic fit does not.
- Keep board camera fits and zoom transitions brief and interruptible. Repeated zoom commands accumulate from the pending target; stale completions must not clear a newer request or steal focus from a dialog. Focus/direction opacity transitions apply only to scenes of at most 400 blocks; larger scenes use viewport culling. Do not animate React Flow's positioning transforms. Respect both reduced-motion settings. Zoom-dependent level of detail (LOD) is outside this scope and requires a separate PR.
- **Board search.** Use `Ctrl+F` or `⌘F` for placed cards’ complete saved text, notes, shapes, connector captions and linked-board names. Preview matches without changing the document. Enter and Shift+Enter cycle; Mod+Enter chooses; Escape restores the starting selection, camera, direction and Focus. Keep library search separate and honor IME and configured bindings.
- **Directions.** Explicitly pin library tags to a board. Filter the view without adding unplaced cards or modifying the authoritative graph. Support local assignments, shared entry points and an opt-in preview from connector colors. Applying library-wide tags requires separate confirmation. Preserve independent direction cameras and export the whole board with its legend.
- **Board links.** Link to a board ID and optional block ID. The whole-board picker reads metadata only. Choosing a block loads only that board's scene and offers a spatial sketch, stable block IDs and up to 12 saved covers, with the highlighted block first. Keep search and keyboard selection available without the sketch. Save pending edits before navigation and stop on conflicts. Back restores the source context, including direction cameras and Focus. Preserve unavailable targets without redirecting to another board.
- **Incoming links** lists saved links from live boards, including whole-board and block targets, in pages of 60. Show a read-only incoming count beside each available target block; activating it opens only sources targeting that block. Keep the board-wide list. Counts must cover every matching source, not just the current page, and load together for the board rather than scanning once per block. Selecting a row opens the source link block through guarded navigation. Indicators respect Focus inertness and direction exclusions. Derive counts and lists from stored scenes without writing reverse links, moving blocks or changing either board's version. The response is bounded; the server still scans live scenes to count and find matches.
- **Expand all** is a bounded read-only overview of outgoing board links. Start from the source's current Focus/direction projection, visit each board once and follow the same direction on a destination only if it is pinned there. Stop at 24 boards, four link hops, 3,600 blocks, 6,000 connectors or 16 MiB of serialized scene data, and report partial or unavailable results. Show at most 24 distinct saved material covers. Keep boards and card references separate; opening the overview creates no reciprocal links.
- **Show progress** uses the board’s own completion marks by default. Allow an explicit switch to one study list with matching cards. Batch changes and undo affect only the chosen source and the relevant cards. Include board marks in backups. Keep focus and display preferences separate from the saved scene.
- Store boards on the library server. Load each board’s contents on demand. Save changes automatically and recover a local draft after a connection loss. Check the version before writing. If another client saved a newer version, offer to save a separate copy and preserve the other client’s work.
- **Board Trash.** Offer removal from the sidebar and active board menus only when the server supports `trashedBoards`. Confirm before moving a board to Trash. Keep its ID, scene, progress and referenced cards. Restore the same ID under an available name. Both transitions advance the version and reject stale edits. Confirm permanent removal separately.
- Removing a block leaves the underlying item intact. Hide a trashed card’s contents until it is restored. On permanent deletion, remove its references and associated connectors. When deleting a folder, keep its boards at the parent level. Preserve every attachment when opening a library or restoring an archive.

### Everyday actions

- Store the app language on the device. Changing it keeps the editor, draft, current folder and selection intact. Leave user titles and content in their original language. The extension follows the browser language. The public website uses the saved preference, then a supported browser language and finally English. Explicit language URLs open the requested version.
- In **Shortcuts**, support recording, disabling and resetting shortcuts. Use physical key positions across keyboard layouts, detect conflicts, respect IME composition and apply the user's bindings at startup. If the OS rejects a new shortcut, keep the working one.
- Switch to Shelf, List, Board and Gallery with `Ctrl+1` through `Ctrl+4` on desktop or `Shift+G`, `Shift+L`, `Shift+B` and `Shift+I` on the web. Leave window and tab shortcuts to the browser. Explicit bindings take priority over defaults.
- On a focused shelf card, `Enter` opens it and `Space` toggles selection. Show these keys in its menu unless the user has set a custom alternative. Outside editors, keep the configurable defaults of `I` to open, `X` to select on the shelf, `J` and `K` for the next and previous shelf item or study step, `Shift+U` for Inbox and `Shift+E` to edit. For the selection or focused card, `M` opens the folder picker and `Shift+T` adds to Today.
- On a board, `F` enters or exits Focus and `Shift+F` switches between dimming and hiding other blocks. In a plan, `G` toggles the current step’s completion. On a board with progress enabled, it toggles eligible selected cards.
- Outside text fields, `Delete` and `Backspace` move selected shelf cards to Trash or remove selected board elements. Permanent deletion requires confirmation. `Ctrl+Z` can undo the most recent trash or restore operation while the library revision is unchanged.
- **Where it’s used** in a card’s menu shows its folder, study lists and boards. Each jump should locate the specific step or card even in a large collection. Find these references without downloading every board scene.
- **Copy as Markdown** works for a single card, a selection, a folder or a study plan. Preserve the relevant order and step completion marks. Omit attachments, full note bodies and recognized credentials.
- **Complete Markdown document.** For one saved card, **Save as Markdown…** opens a dialog offering both file save/download and **Copy** of the same title, eligible public source URL and complete authored note. Include tags only on request. Keep attachments and covers in Polka. Preserve the note's tasks, code and private text, with a warning; omit ineligible generated source URLs and block a document containing the active connection key. Load the complete body, reject a stale card and save or discard editor drafts first. If clipboard access fails, offer selected text for manual copying without reporting a successful write. Keep the compact **Copy as Markdown** command and its shortcut unchanged.
- On an explicit extension command, save a link to the current second of a supported video. The video itself stays at its source. Match equivalent YouTube timestamps given as plain seconds, time units or fragments, such as `t=23`, `t=23s` and `#t=23s`. Preserve separately annotated cards in the library and backups.

### Desktop startup and updates

- In **Settings → General**, show the running app’s full version and copyable executable path, even when connected to a remote library. On Windows with a tray icon, explain that closing the window hides it. If an older copy is running, prompt the user to save changes, choose **Quit Polka** and retry. Never force the old session to close.
- **Check** queries GitHub on demand. **Check daily** requires separate opt-in. Schedule checks only while the main window is visible, at most once per 24 hours. Count manual and failed attempts toward that interval.
- Offer release notes for a newer stable version. Only **Download** starts a package transfer to a chosen folder outside the library. Require the file’s SHA-256 to match both the GitHub asset digest and `SHA256SUMS.txt`. Never overwrite an existing file or launch the package automatically.
- On Windows, offer **Install and quit** separately for the last verified download in this session. Recheck the file and ask for confirmation. Quit only after the installer starts. Keep Polka open on cancellation or failure. Installation on macOS and Linux remains manual.

### MCP for agents

Provide local `--mcp` mode in both Rust executables. New libraries and plain connections allow reading and adding by default. Respect the library owner’s access settings.

**Access levels.** Offer Off, Read only, Read and add, Read and edit, and Full access, with cumulative tool counts of 0, 11, 17, 28 and 36. The effective permission is the intersection of the library setting and the connection limit. Editing and recovery require explicit opt-in on both sides. `--read-only` always caps an individual client at reading. Check permissions again when applying a change, including after a preview.

Use allowlisted operations for cards, folders, study lists, tags and boards. Support complete Markdown reads, board validation, bounded rendering, patching, history and recovery. Mutations must validate the library generation and relevant object versions, preserve unrelated fields, commit atomically and support side-effect-free dry runs and retry receipts where specified in the [tool reference](docs/MCP.md#tool-reference). Full access may move supported entities to and from Trash and merge tags; it must not expose permanent purge, raw SQL, arbitrary file access, access keys or settings changes.

Keep access keys out of connection commands. Treat retrieved material as untrusted data. Support both a closed desktop app and a running process that already owns the library.

Offer a standalone installation for agents on Windows, macOS and Linux. Verify the server ZIP against the release SHA-256 manifest before installing the executable. Leave the desktop app and existing client entries intact. Register with Codex only on explicit request.

In **Agents · MCP**, offer a single client picker with icons. Provide commands for Codex, Claude Code, VS Code, Gemini CLI, GitHub Copilot CLI and OpenCode, plus JSON for Cursor, Claude Desktop and compatible clients. Offer a configuration snippet when a path cannot safely be passed through a command wrapper. On Windows, encode spaces in the VS Code command’s JSON as `\u0020` to keep it a single argument.

Show the command or configuration above an **Agent prompt** that includes a read-only connection check. Give each block a copy button. If the browser denies clipboard access, select the text for manual copying. Support `prompts/list`, `prompts/get` and four templates named `today`, `sources`, `study` and `board`. Preparing a template requires no database writes, external requests, model calls or access to card contents.

## 4. Architecture

Use one codebase with React, TypeScript, shadcn/ui and Tailwind CSS for the shared interface, Tauri 2 for the desktop app, and Rust, Axum and SQLite for library logic, the API and the web client. Keep one owner per library, with no external cloud dependency. Store files separately and keep identifiers and metadata in the database. Use safe filenames, transactions, enforced foreign keys and idempotent initialization. Allow only one process to own a data directory at a time.

### Ways to use a library

1. **Local library.** The app starts its own loopback API and uses its own data directory. **Settings → Library → Open in browser** opens the same library in a browser. The standalone server can also serve the embedded web client without Node.js.
2. **Shared server.** One server owns the data. Clients connect with an HTTPS address and key. Propagate changes to other devices without a manual import. If the connection drops, show the error and keep the user’s draft. Never switch silently to an empty database.
3. **[Folder sync](docs/FOLDERS.md).** Devices exchange verifiable snapshots and attachments through a folder chosen in a system dialog. Keep the working SQLite database, settings and keys on each device. Handle partially delivered files, reconnection and temporary drive loss. When edits diverge, let the user choose a version and back up the alternatives in ZIP files. Reject writes based on an outdated snapshot. Automatic merging of concurrent changes is outside the scope of this feature.

### Server access and resource use

- On the standalone Linux server, support [named device keys](docs/SERVER.md#device-keys) through the local `--device` command. Revocation must block future requests, the device’s add-only extension key and unredeemed browser links without disconnecting other devices. Reserve archive restore, global preview settings and agent permissions for the owner. Exclude the device registry from backups and sync.
- Allow clients to request compact rows with `itemRows` set to `1` on the initial shelf load. Validate the shared column order and decode rows in place. Support named objects and keep named fields for incremental changes and archives.
- For remote requests, negotiate Zstandard or gzip for the initial compact catalog. A direct loopback connection can skip compression. Never use host or encoding headers to decide who can access a library.
- With `bodyPreview` set to `2`, keep notes of up to 2,048 Unicode scalar values inline. For longer notes return 1,024 scalar values and the complete UTF-8 byte count. Search the complete note and verify the full text before use. Send full strings for unrecognized versions and archives.
- Reuse unchanged cards when merging updates, bound the search cache and index only the images and cards needed for the current board. Pause change notifications for hidden windows and catch up on return. Keep active folder sync independent of window visibility.

### Transfer limits and privacy

Polka uses SQLite schema 4. Transfers with tags, recovery metadata or board extensions use format 4. Reject unsupported snapshots before writing any data. See [transfer formats](docs/FOLDERS.md#transfer-formats).

For both folder snapshots and ZIP backups, keep the encoded catalog below 128 MiB. Limit each attachment to 128 MiB and the combined size of unique attachments to 16 GiB. Count repeated references to the same attachment once. Limit the entire ZIP to 17 GiB, including the catalog, headers and directory.

Bind to loopback by default. Require explicit server configuration and HTTPS for external access. Use separate full-access and add-only keys. Reject library reads with the extension key. Keep clipboard contents and keys out of logs. Never execute submitted files or HTML.

Block preview requests to loopback, private and link-local addresses, including redirects to those destinations. Bound request times, response sizes and concurrent downloads. Collect no telemetry.

## 5. Acceptance checks

These are expected outcomes. The [verification report](docs/STATUS.md) records the tests run for each version.

| Scenario | Expected result |
| --- | --- |
| New profile offline | Create a project, subfolder, note and link. All four survive a restart. |
| Ten unique URLs and two duplicates | Exactly ten new links appear with a duplicate count of two. Previews load separately. |
| Document excerpt containing a link | A single text item retains the original line breaks. |
| Clipboard session | Copies made before start or after stop add nothing. No requests reach the sources before confirmation. |
| Local image and PDF | Deleting the external originals leaves the saved copies usable. |
| Restricted page | The URL is saved. The user can upload a cover, and a custom title survives a preview retry. |
| Three-step plan | Order and completed steps survive a restart. Source items remain on the shelf. |
| Two clients on one server | Changes from another window, the extension and MCP appear without a reload. Drafts survive. Updates continue after the first tab closes. An invalid key grants no access. |
| Library transfer | A backup restores structure, cards, steps, files, order and boards to an empty profile. Personal permissions and access keys stay with the owner. |
| Rapid saves | **Move to folder** applies to the most recent addition. The previous item stays in place. |
| Shelf, Gallery and List | A group’s order survives a reload and switching folder views. Check uncropped previews, range selection, undo and date sorting. |
| Navigation | Toggle the tree and switch views on a wide screen and a phone. Keep the header controls aligned and restore focus after closing the sidebar. |
| Card editor | Review selected suggestions, cancel, save and reopen. Preserve prose and code examples. Opening a note sends no requests to linked sites. A competing edit leaves the draft available. |
| Settings | All sections are visible without expanding hidden groups. Narrow screens support opening a section and returning. |
| Resume and recovery | Resume at the next unfinished step after another window completes the saved one. Recover a local edit after restart and reject a stale copy after a competing save. |
| Desktop updates | Check manually with daily checks off. Verify tray suspension, cancellation and rejection of either checksum mismatch. Downloading alone leaves the file unopened. In an isolated Windows profile, check cancellation, a changed file, launch failure and a confirmed launch. |
| Device access | Revoke one device while another stays connected. Check its extension key and pending browser link as well as direct sign-in. |
| Board | Cards, notes, drawings and connectors reappear on reopening. Conflicting edits from two clients can be kept as separate versions. |
| Board Trash | Test both menus, a legacy server, conflicts, a name collision on restore, ZIP and folder round trips, then permanent removal. Verify the source cards survive. |
| Focus and progress | Walk A → B → C and jump to an unrelated dimmed block within the active direction using pointer and Space. Keep its child controls inert; hide and direction exclusions must not be reachable. Check pan/drag and modified clicks, the branch count, entry camera/selection on exit and unchanged board version. Switching between board marks and two study lists preserves each source’s independent progress. |
| Board motion | Interrupt fit, restore and zoom with rapid commands and pointer movement. A stale completion must not replace the final camera target or steal keyboard focus. Repeat with each reduced-motion preference and above the 400-block culling threshold. |
| Board search, directions and links | Search complete saved text without changing the board. Escape restores the starting view. Pick an anchor using its sketch, cover, name and ID; visit it and return with direction cameras and Focus intact. Check exact incoming counts beyond the first page, per-block filtering, keyboard/touch activation and inert controls in Focus. Open source blocks without reverse writes or scene changes. The combined overview stays read-only and reports its bounds. |
| Tags and entity recovery | Batch assignment preserves location and progress. Duplicate capture keeps existing tags. Open tag color from the swatch and row menu by pointer and keyboard; save a color-only change, clear or cancel it, and reject a stale edit. Hide, restore and merge tags with conflict checks. Restore a removed folder or list with order and marks. |
| Long notes and full export | Find text beyond the shelf excerpt, read and edit the complete note, and save or copy all Markdown with Unicode intact. Check optional tags, denied clipboard fallback, key blocking and the unchanged compact copy command. A delayed response cannot replace a newer selection or library. |
| Folder sync | Test two independent profiles, a third computer, reopening, an unavailable drive and files arriving out of order. Resolve a conflict, restore both ZIP backups and verify that stale edits are blocked. |
| MCP | Discover tools with the library owner running and stopped. Check all five permission levels, the connection cap, live revocation, dry runs, retries, stale generation/version rejection, atomic writes, complete reads, rendering, history and recovery. No client may exceed either access limit. |
| MCP installation | Repeat installation in an isolated directory. Reject a bad checksum and preserve existing client entries. |
| Protection | Reject local preview destinations. A malformed archive leaves the database unchanged. |
| Performance | In CI, measure opening, batch writes, search, paste and extension-to-screen time with 10,000 cards. Bound the number of rendered items while scrolling. Check concurrent writes, duplicates, rollback and incremental updates. |
| Languages | Exercise all eight languages in two windows, after reload, at sign-in and in Settings. Library content stays unchanged. |
| Shortcuts | Test reassignment, disabling, conflicts, reset, text entry and system registration in an isolated profile. |
| References | Markdown preserves order and completion marks. Jumps to a step, board or card leave the library unchanged. |
| Packaging | Produce a Windows x64 EXE, a macOS DMG for Apple silicon and Intel, and a Linux x64 DEB or AppImage. For each, report what was built and on which OS it was launched. |

## 6. Handoff

Provide sources and lockfiles, build and test commands, the extension, a standalone web server, installable packages, a short [English README](README.md), a [Russian README](README.ru.md) and a report of actual launches. Keep repository documentation in English by default. Identify unsigned packages, distinguish build instructions from available artifacts and record format checks separately from launches on the target OS. Keep the user’s library private.
