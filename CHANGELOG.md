# Changelog

## 1.7.0

- **Keep your place.** Open folders and boards in tabs, switch by number and reopen a closed tab. View shortcuts now follow the toolbar in order, from Shelf to Board. Keyboard settings group related commands and explain unavailable global shortcuts.
- **Read and compare.** Click the preview in a card to open a file. Short recordings show a waveform and open paused. Browse slides and PDF pages from the left strip, resume reading or playback, and use the same full-screen card for notes and images. Hide details without hiding the note.
- **Collect references while you work.** Pin an adjustable window over other apps. Open files from their covers without leaving the window. Unlock a board there to arrange cards and add images. On the main canvas a drag with Select draws a selection box.
- **Work from a folder.** Inspect the directory tree and skipped duplicates before copying files. Preview PowerPoint, Word, Excel, CSV, TSV, JSON, JSON Lines and Markdown in Polka.
- **Find and reuse material.** Save smart collections, search selected folders, jump to a passage and put a set of results on a board. The local Mac app supports optional English and Russian text recognition for screenshots.

[Release notes and downloads](docs/releases/v1.7.0.md) · [Folders](docs/FOLDER_IMPORT.md) · [Documents](docs/OFFICE.md) · [Tabs](docs/TABS.md) · [Reference window](docs/REFERENCE.md)

## 1.6.0

- **Back up and recover.** A regular desktop installation checks the library daily and keeps one day of history by default. Choose a folder, see the space estimate, restore a card or board as a copy, or recover the library. Review the space you can free before deleting selected dates.
- **Share cards and boards.** Export a selection as an editable `.polka` file or Markdown with attachments. Preview matches and import the selection as a new project. On desktop you can also work with the unpacked files.
- **Revisit a board.** Name a version, recover a block or start a variant. Drag boards and folders between projects in the sidebar.
- **Save several tabs at once.** Pair the Chrome or Edge extension with a six-digit code. Use `Alt+Shift+H` for selected tabs, `J` with the same modifiers to add tags, `K` for a screenshot and `L` for a video timestamp. On macOS, use Option instead of Alt.
- **Keep your place.** Quick capture on macOS returns focus to the previous app after saving. The Settings shortcut toggles the panel. Local backup controls and ZIP actions appear together.

[Release notes and downloads](docs/releases/v1.6.0.md) · [Backups](docs/BACKUPS.md) · [Sharing](docs/EXCHANGE.md) · [Board history](docs/BOARD_HISTORY.md)

## 1.5.2

- Pan a board or the expanded overview with two fingers on a trackpad. Pinch to zoom around the pointer.
- Drag the eraser from empty space to remove several blocks and their connections. Check the highlighted objects before releasing. One undo restores the entire selection.
- Drop a new connection or move either end of a line onto a block. Polka highlights the nearest connection point and snaps the line to it.

[Release notes and downloads](docs/releases/v1.5.2.md) · [Board controls](docs/GUIDE.md#boards)

## 1.5.1

- Shortened shelf excerpts for notes over 2,048 characters. Search, editing and export still use the full text.
- Sped up searches in long notes and reduced the cost of Unicode normalization.
- Added smaller covers for compact shelf tiles. Polka generates them on demand in a bounded memory cache and keeps originals unchanged.
- Enabled Zstandard and gzip on the initial compact catalog for remote clients.
- Fixed keyboard focus returning to Settings after quickly opening and closing Add.
- Updated the Linux D-Bus dependency to address a potential deadlock.

[Release notes and downloads](docs/releases/v1.5.1.md) · [Performance checks](docs/PERFORMANCE.md)

## 1.5.0

**Back up before upgrading.** Save a ZIP outside your sync folder and update every device. Polka 1.4.0 cannot reopen the upgraded database or read format 4 backups.

- Added optional tags, colors, bulk editing and filters. The browser extension supports tags on new captures.
- Search boards, pin directions, link directly to blocks and inspect incoming links. Use Back to return to the previous view.
- Restore folders and study lists from Trash. Save or copy complete Markdown notes with optional tags.
- Added MCP board inspection, edit previews and recovery with separate library and connection permissions.

- Fixed the project tree disappearing when a menu opened over a board. Move a board to Trash from either menu and restore it with its layout, links and progress. Removing a board leaves the original cards in your library.
- Select a block and press `F` to focus. Click a visible neighbor or press Space on it to follow its connections. `Shift+F` switches between dimming and hiding the rest. Leaving Focus restores the original view.
- Choose a transparent, white or black background for a board image. PNG export uses the same background and leaves the original file alone.
- Kept the selection when switching between Shelf, Gallery and List. Added keyboard controls for moving between cards, editing and marking study steps. Resume recent work and recover eligible local card drafts for up to seven days.
- Added the running desktop version and executable path in Settings. Windows detects an older app still in the tray before forwarding a launch. Update checks are manual unless you enable daily checks. On Windows, starting an installer requires separate confirmation after download verification.
- Reduced background polling and changed how the client loads large catalogs. See [measurements and remaining checks](docs/STATUS.md#development-after-140).
- Added [revocable device keys](docs/SERVER.md#device-keys) for the standalone Linux server.

[Release notes and downloads](docs/releases/v1.5.0.md) · [Transfer compatibility](docs/FOLDERS.md#before-you-transfer-a-library)

## 1.4.0

- Added Markdown formatting and preview to cards. **Tasks** and **Links** update the note itself. With **Tidy up**, you choose which suggested edits to apply.
- Moved the close button into a fixed card header. On wider screens you can scroll through tasks and links without losing your place in the note.
- Related links reuse covers from your library. Opening a card looks up saved previews locally. With previews enabled, saving new links or choosing **Refresh preview** can fetch images from their sources.
- Kept the header in place when opening the sidebar and aligned the folder heading and view controls across all four views.
- Added **Gallery** for uncropped previews. Each folder remembers whether to show its immediate contents or include items from all subfolders.
- Open the board title menu to search by board or folder name and star favorites on this device. Uncaptioned images appear without a frame and keep their proportions when resized. Zoom and PNG export can use higher-resolution originals.
- Added **Focus** to isolate a selection, its neighbors or all connected blocks. Dim or hide the rest without rearranging the board.
- Mark cards done individually or in groups. Save progress on the board or update matching steps in one selected study list. Other lists keep their own marks.
- Fixed handling of `Delete` and `Backspace` on the shelf. A background refresh with no new changes now preserves `Ctrl+Z` or `⌘Z` to undo a move to Trash.
- The desktop app shows the attachments and covers directory in **Settings → Library**, with actions to open the folder or copy its path.
- The Mac disk image shows where to drag Polka to install it. New shell and PowerShell scripts install the standalone MCP server and verify the download against the release checksums.

[Release notes and downloads](docs/releases/v1.4.0.md)

## 1.3.0

- Large libraries open faster and use less memory. The Rust server writes rows straight to the JSON response and checks attachments without loading every card at startup. CI now runs the same load test with 10,000 and 100,000 cards.
- Very tall grids now reach the last card even in a single column. Switching between grid and list or resizing the shelf keeps the current row in view.
- The app, browser extension and website now support eight languages. Switching the app language updates labels in other open windows without a reload. Each language has its own screenshot gallery and README. The default README and technical documentation are in English.
- Added visible labels and previews for **System**, **Light** and **Dark** in **Settings → General**. Theme changes now carry over to other open windows of the same app on the device.
- Made shelf, board, save and system-wide capture shortcuts customizable. Polka checks for conflicts and lets you restore the defaults.
- Added a shared context menu for right-click and `Shift+F10` on the shelf, in the project tree, in study lists, on boards and in open cards. Aligned the icons and spacing in the search field.
- Added folder sync for library snapshots and attachments through an installed cloud drive client. Polka backs up conflicting versions and lets you choose which one to use. After a ZIP restore, you can look up missing covers.
- While a background sync or ZIP export reads a snapshot, you can still save cards. With SQLite in WAL mode, a separate reader pins the revision. The ZIP writer streams the cards directly into the archive.
- Folder snapshots and ZIP backups now share the same limit of 16 GiB of unique attachments per snapshot. The ZIP container can hold up to 17 GiB including the catalog and headers.
- Added a silent 22-second walkthrough, a shortcut reference, installation and MCP guides, a sync diagram, charts and raw timings for 10,000, 50,000 and 100,000 cards to the website. The home page uses your saved language, then your browser language, with English as the fallback.
- Added **Where it’s used** to jump to a card in its folder, a study step or a board node. Selections, folders and study lists can be copied as Markdown.
- Added an extension command to save the current playback time. Duplicate checks recognize different ways of writing the same YouTube timestamp, including `#t=23s`. Switching libraries clears the extension’s tab selection.
- Added separate copy buttons for the connection details and agent prompt in **Agents · MCP**. If clipboard access fails, Polka selects the text for manual copying. On Windows, the VS Code command encodes spaces in its JSON as `\u0020` to preserve paths with spaces.
- Reduced repeated work during search and scrolling. Added load and concurrent write tests to GitHub Actions.

[Release files](https://github.com/kuderr/polka/releases/tag/v1.3.0) · [Release notes and downloads](docs/releases/v1.3.0.md)

## 1.2.0

- Added nine connection options in **Settings → Agents · MCP**, including generic JSON. Commands include the executable path, a custom profile and the read-only flag when applicable. Access keys stay out of commands.
- Added four MCP prompts for finding the next step, gathering sources on a topic, planning three lessons and sketching a board.
- Added automated tests for connection commands, permission changes and keyboard navigation.
- Fixed drag and drop in WebKit. Cards retain their IDs even when the browser passes only text, so moving them to another folder or onto a board preserves the link to the original.
- In the Chrome and Edge extension, you can paste connection details as soon as the settings are ready. The button stays disabled while Polka checks the key.
- Polka recovers an interrupted move if you reload the tab immediately after dragging. Newer changes from another window take priority.
- Made keyboard focus visible on cards in both grid and list views. Board and sort controls report their current values to screen readers.
- Added builds for three platforms, client tests in Chromium, Firefox and WebKit, and publishing from version tags.

[Release files](https://github.com/kuderr/polka/releases/tag/v1.2.0) · [Release notes and downloads](docs/releases/v1.2.0.md)

## 1.1.0

- Added freeform boards with cards, sticky notes, shapes, drawing, connectors and PNG export.
- Added a project tree, multi-selection, custom order in grid and list views, sorting and animated moves.
- Added a settings panel and a local MCP server with ten tools. Version 3 of the backup format preserves boards and card order.

## 1.0.0

- Introduced a personal library for links, notes, images and files, with folders, projects and study plans.
- Added desktop and web clients sharing a SQLite database, a Chrome and Edge extension, quick capture, temporary clipboard capture and backups.
