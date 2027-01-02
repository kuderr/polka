# Working with cards and boards

See the [user guide](GUIDE.md) for setup, [board history](BOARD_HISTORY.md) for recovery and [sharing](EXCHANGE.md) for editable copies.

## Board gestures

Move two fingers together on the trackpad to pan a board or the expanded overview. Pinch to zoom. With the eraser selected, drag a box from empty space and release to remove the highlighted objects. Undo once to bring them all back. When you draw a connection or move either endpoint, aim anywhere on the target block to see which point will catch the line.

## Browsing long notes and covers

The shelf loads shorter excerpts from long notes. Search still checks the entire note, including text outside the excerpt. Opening, editing, copying and saving as Markdown use the complete text.

Grid and list views can load smaller covers for compact cards. Polka takes display density into account and requests the full cover when a tile grows. Originals and backups stay unchanged. A remote server can also compress the initial catalog. See [measurements with covers and normal motion](PERFORMANCE.md).

### Document thumbnails

The shelf, gallery, list, board and card strip show a sample of each supported file. In a card, click the large preview to open the file. The same action works with a custom cover. To enlarge the cover itself, use its context menu. A thumbnail never replaces a chosen cover or changes a reading position.

- [PowerPoint, Word and Excel](OFFICE.md) show the first slide, the beginning of a document or a few rows of the first visible sheet with data.
- [CSV, TSV, JSON and Markdown](STRUCTURED_FILES.md) show a small table, some fields or the opening paragraphs. Plain text, subtitles and code show the first lines. A large text file needs only its first 64 KiB for the thumbnail.
- Unavailable files, unsupported formats and unreadable samples retain a file icon. Open the card to see available actions.

### Audio thumbnails

Short recordings can show a waveform. Click the waveform, a custom cover or the play icon in the card to open the player. Playback stays paused until you start it.

Polka skips automatic audio downloads over 4 MiB. For smaller files it checks the duration and only decodes recordings up to 90 seconds. Waveforms use the actual peaks across all channels. Silent or unsupported recordings keep the file icon. This local preview uses no microphone or external service and does not change the attachment, playback position or data returned by [MCP](MCP.md#ask-about-one-card).

### PDF and video thumbnails

The shelf, gallery, list and board show the first page of a PDF or a still frame from a video. Existing attachments work without another import. A cover you chose takes precedence. Open a card and click the preview to open the reader. Click a file preview in the [reference window](REFERENCE.md) to read it there. Press `Esc` to return to the same material. Making a thumbnail never starts playback or changes your reading position.

Polka reads visible attachments from the connected library and keeps thumbnails in memory. For files over 32 MiB it requests [parts of the original](SERVER.md) one file at a time. A PDF preview can read up to 32 MiB. A large video preview uses the first 8 MiB and last 2 MiB. Opening a file explicitly still loads the original.

A large file can retain its icon when the server does not support partial reads or the decoder needs more data. Protected PDFs, missing files and formats the browser or desktop webview cannot decode may also show an icon. The usual open and save controls remain available.

These images stay on the viewing device. They do not change the saved card, its cover, its board, backups or the data an authorized agent can retrieve with [`read_material`](MCP.md#ask-about-one-card).

## Try a build without changing your main library

For a trial, [build from source](GUIDE.md#development) and set `POLKA_DATA` to a new, empty directory. Check the executable path and source revision before testing.

## Organize with optional tags

Open a card and use **Tags**, or select cards on the shelf and choose **Tags** from the menu. Add or remove assignments in bulk without changing the cards’ folders. In the editor, tags save with the note. Tags are optional during capture: saving without them still takes one action. The extension accepts tag names when reviewing a page or a batch of tabs; its add-only key cannot browse the tag dictionary. Capture tags apply only to new cards. A duplicate keeps its saved note and tags.

Use the shelf’s tag filter to match **Any**, **All** or **Untagged**. You can also type `#lighting fog` in search, or `#"light and shadow" fog` for a tag with spaces. Several query tags must all match. Tag queries default to the current folder or Inbox. Choose [Search scope](GUIDE.md#folders-and-gallery) to widen the search without retyping. Trash stays separate. Filtering a study list leaves hidden steps, order and progress intact.

Manage names and colors in **Settings → Library → Tags**. Click a tag's color swatch or choose **Tag color** from its row menu. Both open the editor with the labeled color field focused; use **Save** to commit a color-only change or **No color** to clear it. Cancel leaves the tag unchanged. If another client changes the tag, reopen the editor before saving.

Deleting a tag hides its assignments without deleting materials. Restore it from the same manager. Merging moves the source tag’s assignments and board directions into the chosen destination. Review the counts and color conflicts before confirming: a merge permanently retires the source tag and cannot be undone.

## Find and follow a block on a board

Press `Ctrl+F` (`⌘F` on Mac) or choose **Search this board**. Search covers placed cards’ saved text, titles, descriptions, URLs and filenames, plus notes, shapes, connector captions and linked-board titles. It also accepts tag queries. It excludes unavailable cards and does not perform OCR or extract PDF text.

Press `Enter` or `Shift+Enter` to preview the next or previous match. Press `Ctrl+Enter` (`⌘Enter` on Mac) to choose it. `Esc` cancels search and restores its starting selection, camera, direction and Focus. A match outside the current direction offers its matching directions and the whole map. Choosing a result in Focus moves the focus root. Search leaves the saved scene and undo history unchanged; `Ctrl+K` remains library search.

Select a block or connector and press `F` for Focus. Choose the selection alone, immediate neighbors or all connected blocks; a connector includes both endpoints. The count shows blocks in the branch against blocks in the active direction, or the whole board when no direction is selected. `Shift+1` fits the branch and `Shift+F` switches dim/hide. Exiting with `F` or `Esc` restores the entry camera and selection. `Esc` dismisses an open menu or active tool before leaving Focus.

In dim mode, click or tap a block to make it the root, including an unrelated dimmed block within the active direction. You can also Tab to its wrapper and release Space. Following a block recalculates the branch without moving the camera. A dimmed block's contents stay inactive: its progress button, links, menus, editing, drag and connector handles do not work. Enter and F2 do not activate that wrapper. Hidden blocks and blocks outside the direction cannot be reached this way; outside-branch connectors are inactive in either mode.

Dragging, panning, modified activation and multi-selection do not change the root. Moving the camera yourself cancels a pending Space activation, while a programmatic fit does not. The physical `[` and `]` keys navigate incoming and outgoing connections within the active direction and reveal an off-screen destination if needed. At a fork, choose from a labeled menu. Undirected connections work both ways.

Explicit fit, restore and zoom commands use brief camera transitions; following a Focus root does not auto-fit. Repeated zoom commands build on the pending target, and a newer command supersedes older camera work. Polka respects the OS motion preference and **Reduce motion**. Opacity fades are limited to boards of at most 400 blocks; larger boards use viewport culling. These limits are not a frame-rate guarantee. Zoom-dependent level of detail (LOD) is out of scope and belongs in a separate PR.

## Show a direction without copying cards

Open **Directions** on the board and choose **Pin a tag**. A direction is a library tag pinned to this board, with its own display order and optional color. Pinning a tag does not place any new cards. Unpinning keeps the tag memberships and local assignments intact. A shared lesson stays one block with one board mark even when it belongs to several directions.

Cards follow their library tags unless you explicitly assign directions to their board blocks. Assignments to notes and connectors stay on this board. **Shared entry point** keeps a block in every direction. An unassigned note connected to just one block can follow that block’s direction. Focus narrows the chosen direction; leave Focus before returning to **Whole map**.

**Create directions from colors** previews the groups suggested by colored connectors. Review overlaps and existing assignments. The default changes pins and assignments on this board. Applying tags to the underlying library cards requires a separate confirmation. Board undo reverses board edits, not library-wide tagging.

Switching a direction changes the view, not the stored graph. **Save as PNG** exports the full board with its direction legend. To inspect just a direction through MCP, pass its pinned tag ID to [`render_board`](MCP.md#check-a-board-visually). Selected images also offer **White**, **Black** and **Transparent** backgrounds for both the board and PNG export, without changing the source file.

## Link boards and return to your place

Choose **Link to board** from the toolbar or menu. Find the destination by name and folder path. **Entire board** creates a link without downloading its scene. For a particular block, choose **To a block**. Polka reads only that board's scene and shows a spatial sketch above a searchable list of names and stable block IDs. The sketch highlights the current row and uses up to 12 saved card covers, with the highlighted card first. It does not fetch previews from saved websites. Click or tap a block in the sketch to choose it directly. Hover a block or hover/focus a list row to highlight it; use arrow keys to move between the search field and rows, Enter in search to choose the highlighted match, or activate a row directly. The link is a sticky note; add your own caption if needed. Double-click it, press Enter or use its arrow to follow it.

Polka saves pending edits before leaving. A save conflict keeps you on the source board. **Back** restores the previous board, camera, selection, direction and Focus for this session. If an anchor disappears, Polka offers the exact target board. A board in Trash can be restored and opened. A permanently removed destination never redirects to a different board.

Choose **Incoming links** in the board menu to see saved links pointing here, including links to particular blocks. A target block with incoming links also shows a count beside it; activate that indicator to see only its sources. Counts include every matching link, not just the current page, and load together for the board. Each row identifies source board/block → destination board/block; choose it to open the source link. The list has 60 entries per page and reads live boards only. Whole-board links appear in the board-wide list. A dimmed block's indicator stays inactive until the block becomes part of the Focus branch; direction exclusions remain unreachable.

Opening a list does not create a reverse link, move blocks, edit a scene or advance a board version. Counts and lists reflect saved scenes, not another client's unsaved draft, and refresh when the library changes. A same-board refresh keeps the last count and its focused button mounted, with a busy indication while loading; changing the board or library clears that snapshot. Opening a source list or using its retry control also retries a failed count request. The server bounds each source page but still scans live scenes to find and count links.

**Expand all** opens a read-only overview by following outgoing links from the source's current Focus/direction view. Each destination is visited once, including when links form a cycle. On a destination that pins the same direction, that direction filters the view; otherwise Polka uses its whole scene. Expansion stops at 24 boards, four link hops, 3,600 blocks, 6,000 connectors or 16 MiB of serialized scene data. The scene budgets are checked after each scene read; they are not a hard network-transfer cap. Covers have a separate limit of 24 distinct saved materials. Check the notice for partial or unavailable results. Open a heading or block to return to an original board; link blocks follow their destination. The overview does not merge scenes, duplicate cards, automatically include every incoming board or write reciprocal links.

## Save a complete note or pass its identity to an agent

Use **…**, right-click a card or press `Shift+F10` with the card focused. **Today**, **Move** and **Tags** are on the first level. **More actions** starts with **Where it’s used** and also lets you add the card to another list, change its shelf position where supported or manage the cover in an open card.

On a focused shelf card, press `Enter` to open it and `Space` to select it. If you change the additional `I` or `X` shortcut in Settings, the menu shows your choice. Clearing an alternative leaves `Enter` and `Space` available.

On the shelf and in an open card, choose **Copy and export** for the actions below. Use `→` or `Enter` to open a group, `←` or `Escape` to return, and `Escape` again to close the menu. In a narrow window, tap the group name to enter or go back. A board block offers the Markdown, source and ID commands directly. With multiple shelf cards selected, **Share…** and **Copy as Markdown** stay on the first level.

| Action | What it contains |
| --- | --- |
| **Save as Markdown…** | Opens a dialog for a complete UTF-8 document: title, eligible public source URL and the saved note, including tasks, links and code. **Copy** puts the same document on the clipboard; **Save** on desktop or **Download** in a browser writes a `.md` file. Tags are optional. Attachments and covers stay in Polka. |
| **Copy as Markdown** | The existing compact title-and-source reference. A selection or study list keeps its order and progress. It does not include the note body. |
| **Copy source link** | The external URL, when the card has one. |
| **Copy ID for agent** | The library ID and material ID, plus the exact board and block IDs when copied on a saved board. It contains no note body or access credentials. |
| **Share…** | Opens the [selection preview](EXCHANGE.md) to review files, links and text before exporting. |

Save or discard an editor draft before saving or copying the complete document. Polka loads the full saved body and rejects a card that changed while the dialog was open. Review the warning: private text and links inside the authored note stay unchanged. Polka omits an ineligible source URL and blocks both save and copy when the document contains the active connection key it recognizes. These checks are not a guarantee that the text is safe to share. If the clipboard write fails, a separate dialog selects the text for manual copying; no successful copy is reported. On desktop, canceling the save dialog saves nothing. In a browser, Polka reports a download request rather than claiming the file reached disk.

A copied ID grants no access. Give it only to a trusted, connected agent. [`read_material`](MCP.md#ask-about-one-card) checks the library identity and can return the chosen occurrence’s immediate connections. Ask separately before saving changes. MCP has separate read, add, edit and full-access limits; plain `--mcp` remains capped at reading and adding. See the [tool and permission reference](MCP.md#access-and-privacy).

## Compare images on the shelf

Open any item in Shelf, Gallery or List with a click, Enter or **Open card**. The image, text and note stay together. Click the image to inspect the original and press Escape to return. The pencil edits the note. Use **Save file** to download the attachment.

Click the panel icon beside Close or press `I` in the open card. Folder, tags, tasks, links and file details move out of the way. The choice carries over to the next card on this device. On a narrow screen, showing details brings the section below the note into view. Closing the panel takes you back to the text.

Left and Right, the thumbnail strip and a horizontal swipe move through the current results in order. Notes, links, images and files use the same path. The default previous and next bindings are `K` and `J`. Home, End and vertical arrows remain available for reading. While a field or an editor is active, typing and cursor movement stay there.

Press Space or `X` on a shelf item or use **Select** in the open strip. Earlier picks remain selected. When a button has focus, Space and Enter activate it. Escape returns to the last item you viewed, keeping the query and the selection. Only the image viewer requests original image bytes.

### Work on one card in full screen

Press `Z` in an open card, image or file reader. You can also use the expand icon next to the window controls. With a keyboard and mouse, moving to the bottom edge or tabbing to the strip shows the neighboring cards. Touch devices keep the controls within reach. Use `I` in the card to show or hide details. The note stays with the picture. The choice of details carries over to the next card. Full screen ends when you leave this card session.

While writing, use the icons to change the view without losing your draft or selection. Letters go into the field. Command or Ctrl with Z keeps undoing edits and with I formats the selection in italics. Press Escape to return to the previous size before leaving the card. The system may handle this first. A menu, a file search or a page number field may also handle Escape locally.

An existing full-screen window stays full screen. If the browser or desktop refuses the request, the card fills the available window. In **Settings → Shortcuts**, you can change or disable the full-screen key. A previous assignment of `Z` keeps priority. Display choices are local. Agents can use `read_material` and, with write access, `update_material` for the same note.

### Compare pictures on a board

Open a card with Enter, a double-click or **Open card** in the menu. Move through the visible branch, including cards from other folders. Select two or more cards and open one of them to compare just those items. Repeated references appear once, in board order. Unavailable cards drop out of the strip.

Escape returns to the original block, preserving the camera and selection. The ID copied for an agent always identifies the displayed material and its own block. The board keeps its Space gestures for panning and following a dimmed block in Focus.

## Recover removed objects and keep keyboard control

Delete a board from its menu after confirmation; recover it under **Trash → Boards**. Removed folders and custom study lists appear under **Trash → Folders and lists**. Folder removal moves its direct contents up one level. List removal preserves its steps and progress for recovery. **Today** cannot be deleted. Restoration may choose an available name or location. Permanent removal is a separate confirmed action. Board edit history is local to this library and stays out of ZIPs and folder transfers.

Shelf, List and Gallery keep the current selection when you switch views. Entering or leaving Board clears it. `J` and `K` move between shelf cards or study steps. `Shift+E` edits an open card. On the shelf, `M` opens the move picker and `Shift+T` adds to Today. `G` toggles the current study step or eligible selected board cards when progress is enabled. Check or change assignments in **Settings → Shortcuts**. Tags, Directions and board Back have no default binding.

In **Settings → General**, the desktop app shows its running version and executable path. On Windows, closing the window can leave Polka in the tray. Save changes and choose **Quit Polka** before opening a different build. Manual update checks and opt-in daily checks are separate from downloads. Downloading leaves the package unopened. On Windows, **Install and quit** asks again before launching the verified installer; on macOS and Linux, installation remains manual. See the [verification report](STATUS.md#development-after-140) before relying on an upgrade path on a particular operating system.
