# Board history

Open **Board actions → Board history**. Polka saves pending edits first. If the save fails, resolve the conflict or save a separate copy before continuing. The command appears on saved boards when the connected server advertises `boardHistory`.

## Recover work

Choose a time or a named version on the right. **Now** returns to the current layout. Small changes within a five-minute interval share a row. Expand it to see the individual saves. **Name version** labels the current state or an earlier point.

The preview shows the old layout and a summary of changes since then. Click a block in the sketch or find it by name or ID. Removed blocks come first. The sketch highlights the chosen block and its connectors. Red dashed lines indicate connectors that cannot be put back with that block.

- **Restore to board** brings back one missing block in its original position. Its connectors return when their other endpoints still exist. A card placed again under a new block ID counts as the same neighbor. Polka lists skipped connectors before the action. Other blocks keep their current positions, text and marks.
- For an existing card, use **Show on board** or **Restore previous position**. The second command changes only the block's position and size. A conflicting ID cannot overwrite an unrelated block.
- **Restore board** asks for confirmation, saves the current layout in history and restores the selected graph, including drawings, captions, directions, links and board completion marks. The board keeps its ID, name and current location. Other boards and study lists keep their own state.
- The usual **Undo** and **Redo** still work in the live editor. Opening or closing a preview leaves the document, camera and Focus unchanged. Choosing **Show on board** explicitly navigates to the selected block.

An [addition from search](GUIDE.md#boards) saves all new card blocks in a single board version. **Undo** from the result removes those exact blocks and saves the change in history. Existing references, positions, connections and completion marks stay intact. A newly created board stays in its folder. If another window changed the board, inspect the current layout and history before making another edit.

## Variants and shared cards

**Create variant** starts a separate board from the current or a previous version. **Create copy → Choose a version from history** also opens this workflow. The new board has its own layout, connections and completion marks. Check **Start without completion marks** to use an existing board as a lesson template. Both boards still reference the same library cards.

Use **Make independent** on one card's context menu or under **Now**. Only this board's reference changes. The copy keeps the current text and active tags. A link becomes a note containing the URL and its text, so the existing saved URL remains unique. File and image copies can reuse the same immutable attachment bytes.

History never overwrites a card's current text. When the saved title or body differs, compare both versions side by side and use **Save earlier text as a separate card** to keep an independent note in the original card's current folder. History saves no old attachments or covers. Only existing previews are shown.

A card in Trash stays hidden. Restore it from Trash before recovering its block individually or reading its earlier text. Whole-board recovery and variants retain hidden references. Permanent card removal prunes the card, its incident lines and stored card text from local history. Permanent board removal also clears that board's history and removes links to it from other local snapshots. Independent cards, user-written labels, notes, exported files and existing external backups have their own lifetimes.

## Storage and compatibility

History belongs to the SQLite profile that serves the library. Connected clients with normal library access see that server's history. A capture-only key cannot read it. Local history is excluded from archive catalogs, ZIP backups and folder transfers. Replacing the library clears the old generation's history. A variant or a new independent note is ordinary library content and transfers normally.

- Each board keeps up to **20 earlier versions** within **32 MiB** of stored scene JSON, marks and card text. A snapshot can include up to **2 MiB** of complete live card titles and bodies, in ascending card ID order. A card outside that budget keeps its reference. The UI flags versions without saved text. No preview cache or history log is written to browser storage.
- The newest previous state is retained first, followed by named points, pre-deletion and pre-restore states, and a representative of each five-minute interval. Remaining space holds intermediate saves. Named points can eventually expire. Keep a separate backup for longer retention.
- The `board_history` table stores graph versions. Two auxiliary tables hold point metadata and bounded text. Removing a version also removes its associated metadata and text. See the [MCP history interface](MCP.md#tool-reference).
- Naming **Now** advances the board version without changing the graph. That reserves the previous version for recovery. Naming an earlier point changes only its local metadata.

## Protocol and checks

The desktop and web clients use the same authenticated RPCs. Read `boardTimeline` for metadata and `boardSnapshot` for one preview. Supply `generation`, board `id`, current `version` and the selected `to_version` (zero for Now). Pass the returned `token` as `history_token` to `boardCardText`, `saveBoardPoint` and `applyBoardPoint`. The latter accepts `block`, `position`, `restore`, `variant`, `template`, `text`, `revive` or `detach`. A single-block operation uses `node`. The server rebuilds the result from stored data and rechecks the preview in the transaction. A changed card, label, scene, board version or library generation invalidates stale requests.

Run against an isolated test server from the repository root.

```sh
npm run server
npm run test:core
npm run test:rust
node tests/board-history.mjs
node tests/mcp-boards.mjs
npm run test:boards
```

Set `POLKA_TEST_BROWSER` to `chromium`, `firefox` or `webkit`. Use a disposable profile and a free loopback port.
