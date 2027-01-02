# Proposal · Find a passage and resume work

A student saves a lighting lesson, a screenshot of a material graph and a handful of links. A week later they remember one phrase, need the relevant paragraph on a study board and want to continue the lesson where they left off. This is the [workflow Polka promises](../SPEC.md). Saving should still take one action, even if the student never adds a tag or description.

**All ten features are in the plan.** The suggested order is about how to test the work. Start with scope and passage navigation in the existing card. They solve one search problem without a permanent split view. Follow with board placement and reading position as independent changes. The remaining features each have a working example, a next step and a check below.

**Implementation tracker.** [Draft #6](https://github.com/kuderr/polka/pull/6) keeps the context, seven offline studies and the progress checklist. Each feature below links to its own issue. Implementation PRs start from current `main` in separate worktrees. [PR #9](https://github.com/kuderr/polka/pull/9) carries the shared guidance in AGENTS.md and the five project skills. The draft itself stays open for reference.

**Baselines.** The original study used [Polka 1.5.2](https://github.com/kuderr/polka/tree/1b0337bbc6768e550478d7fe40f1bf7950aa3f7a). On [1.6.0 at 68a041f](https://github.com/kuderr/polka/tree/68a041fde4674a3aecc8ff0471e6cae6230243b4), Chromium, Firefox and WebKit reproduced the misleading scope label, the unmarked match outside the open card, missing placement during search, the PDF reset and the lost folder query. Sharing and board history are now in main. Check [current results](https://github.com/kuderr/polka/blob/main/docs/STATUS.md) and reproduce the relevant task on current main before implementing it.

**One system overview.** Leave the overview of open windows to the operating system. Polka needs no separate overview screen, thumbnail grid or shortcut for it. The tab strip switches places, and **+** chooses a folder or board. A pinned reference uses one shared desktop window, whether Polka or another app is in front.

## Why these ten ideas

Two existing paths worked well in an isolated library with generated data. Pasting twelve URLs with two repeats added ten cards and reported both duplicates. Completing a Today step with G advanced the queue and survived reload. Keep capture and Today intact. Reuse the shelf, card, board picker and Resume wherever possible. No mandatory classification, background service or extra home screen is needed.

### Observed in 1.5.2

The numbers describe specific examples. They do not measure how often people encounter a problem. The last column describes a proposed outcome to test.

| Idea | What happened and why it matters | What would count as an improvement |
| --- | --- | --- |
| 1. Visible scope | From a project, adding a shared tag narrowed two matching notes to one. The field still described a library-wide search. The other note can look missing. | Show the active location and let the reader recover both results without clearing the query. |
| 2. Open at the match | A word near the end of a 90-section note found the card. Opening it showed the beginning, roughly 6,400 pixels above the unmarked word. The reader had to search twice. | Open on the passage, navigate repeated matches, then return to the same result and focus. |
| 3. Place a result on a board | A nonempty query hid the placement action. To use the card on a board, the reader had to leave the search or find the card again from the board. | Choose a destination once, add only missing references and return to the same results. |
| 4. Resume a file | A PDF closed at page 2 and 125% zoom reopened at page 1 and 100%. A recent-card shortcut gets the reader to the file but loses the reading position. | Restore page and zoom on the same device. Try paused local media separately. The observed reset was in a PDF. |
| 5. Shorter menu | On a sample link at 360 × 740, only 12 of 15 commands were fully visible. Commands below the fold may be missed. | Compare task time and mistakes for common and rare commands. Keep every command reachable, including full export. |

### Workflows to validate

The demos explore these workflows. The checks below help choose the most useful version of each interaction.

| Idea | When it might help | How to check the interaction |
| --- | --- | --- |
| 6. Quick preview | Similar lighting studies differ in a small detail. Repeatedly opening full cards to compare them may lose the place on the shelf. | Compare five near-identical pictures in Gallery. Move through them in temporary preview and return to the same selection. |
| 7. Floating reference | While adjusting a scene in another app, switching back and forth can interrupt the comparison. | Pin an image, switch apps and choose a board in the same window. Check that the editor keeps focus when the reference is revealed. |
| 8. Text in screenshots | A student remembers “Multiply”, visible only inside a saved graph. Searching the title or notes cannot find a label nobody typed. | Search screenshots with no matching metadata. Measure correct results, time to the right region and local processing cost. |
| 9. Saved filters | Rebuilding the same tag, type and date query each week takes repeated steps. A manual list also goes stale as new cards arrive. | Save a recurring filter, add a matching item and change a tag. Check membership without moving or copying any originals. |
| 10. Place tabs | Returning to a folder from a board cleared a search in 1.5.2. A person comparing several destinations may have to repeat it many times. | Compare the tree, Resume and two or three deliberately opened places. Check the query, selection and camera after switching, closing and reopening. |

## What remains for each feature

Open the issue in the first column for a small first change, remaining work, acceptance checks and code locations. The numbers 1–10 follow the order of the examples in **План**. Keep the existing capture path, use the same keyboard and pointer actions where possible, and check the corresponding agent workflow below.

| Feature, issue and demo | What you can try today in the study | What to finish in the product |
| --- | --- | --- |
| 1. Search scope [#10](https://github.com/kuderr/polka/issues/10) · `#search` | Switch between the current project and library without retyping the query. | Derive the field label, result count and suggestions from one scope. Preserve direct and recursive folder modes when adding tags. Match the same scope in MCP. |
| 2. Passage navigation [#11](https://github.com/kuderr/polka/issues/11) · `#search` | Step through three matches and return to the result. | Use the full text of the opened card. Highlight rendered Markdown, handle edits during loading and restore focus on Escape. Distinguish matches in a title, URL or body. |
| 3. Search to board [#12](https://github.com/kuderr/polka/issues/12) · `#search` | Choose or create a board, show an existing card and undo a placement. | Reuse the board picker for single and multiple results. Add only missing references in result order. Recheck the board version before writing and preserve the search on cancel or conflict. |
| 4. Reading and playback [#13](https://github.com/kuderr/polka/issues/13) · `#reader` | Reopen a simulated PDF at its page and zoom, or a paused recording at its timestamp. | Extend Resume with real PDF and local media positions. Handle a replaced file, disabled storage and clearing history. Keep playback paused and study completion independent. |
| 5. Card actions [#14](https://github.com/kuderr/polka/issues/14) · `#menu` | Compare the grouped, frequent and original menus. | Include sharing in the comparison. Keep everyday actions easy to reach and distinguish copying a link, copying an ID, exporting a document and sharing a selection. Check the shelf, card and multi-selection. |
| 6. Quick preview [#15](https://github.com/kuderr/polka/issues/15) · `#look` | Press Q, compare photos with arrows and keep a selection with Space. | Extend the existing Gallery and card viewer. Follow the actual shelf order, load only nearby images, and return to the exact scroll position and selection. |
| 7. Floating reference [#16](https://github.com/kuderr/polka/issues/16) · `#look` and every scene | Pick any sample board or material, pin it, resize it and change opacity. | Use one desktop window and a configurable shortcut across apps. Render the saved board layout, preserve focus and handle display changes or revoked access. |
| 8. Screenshot search [#17](https://github.com/kuderr/polka/issues/17) · `#ocr` | Find two prepared labels and jump to their positions. | Replace prepared labels with opt-in local recognition. Index text and coordinates, handle replacement or deletion, and offer a way to clear the index. Test small Russian and English labels. |
| 9. Saved filters [#18](https://github.com/kuderr/polka/issues/18) · `#smart` | Save a rule and watch matching examples enter a collection. | Store the rule using stable IDs. Re-evaluate type, tags and relative dates on changes or at a date boundary. Keep originals when removing the rule. Define the same query for MCP. |
| 10. Folder and board tabs [#19](https://github.com/kuderr/polka/issues/19) · `#tabs` | Choose a destination with **+** or ⌘T in the macOS study. Close with ⌘W and restore with ⇧⌘T. | Connect real folders and boards by ID. Preserve queries, filters, selection, scroll and camera. Protect pending edits and isolate undo. Test memory with large boards and leave the window overview to the system. |

**Which work can be shared?** Use the same search rules for scope, passages, screenshot hits and saved filters. Keep one board directory for placement, reference selection and opening tabs, with a different action after the user picks a target. Quick preview follows the shelf. A pinned reference stays put while the shelf changes. Resume keeps the last reading position across sessions. A tab keeps the state of a place during the current session.

### How to pick up the work

1. Pick the linked issue and check for work already in progress. Try its example and read the UI and MCP comparison. For parallel work, [#10](https://github.com/kuderr/polka/issues/10) can own search scope while [#13](https://github.com/kuderr/polka/issues/13) adds PDF position. [#16](https://github.com/kuderr/polka/issues/16) can start with one native reference window. Coordinate scope with [#11](https://github.com/kuderr/polka/issues/11) before integrating passage navigation. These are suggestions for sequencing.
2. Open `prototypes/find-and-resume/Polka-lab.html` from the draft locally. The Russian demo maps `#search` to ideas 1–3, `#reader` to 4, `#menu` to 5, `#look` to 6–7, `#ocr` to 8, `#smart` to 9 and `#tabs` to 10. The adjacent README has the walkthrough and test results. The wider split view is illustrative. The PDF pages, editor window and screenshot labels are simulated.
3. Reproduce the baseline independently in a fresh `POLKA_DATA` directory on a free port. For search, put two notes with the same rare word and tag in sibling projects. Put the word only near the end of a long body in one note. Search from that project with and without the tag, open with Enter and return with Escape. Check the visible scope, paragraph, query, result identity, scroll offset and focus. The demo uses a different, smaller set of examples.
4. Link each small implementation PR to the issue. Keep the issue open between PRs and close it when all acceptance checks pass. Agree on shared file ownership, especially for card actions, search state and window commands. Run an integration pass after overlapping changes. Report the product and native checks separately from the study.

## Can an agent do the same work?

Start with the intended result. A person should be able to take the next step without rebuilding a query, finding the same card again or losing a selection. An authorized agent needs the same scope, IDs and outcome. Window placement, keyboard focus and the user's private drafts stay on the device. Match the task to [MCP tools and permissions](MCP.md#tool-reference) and verify the outcome in both clients.

| Idea | What 1.5.2 supports | What to keep local or address with the feature |
| --- | --- | --- |
| 1. Search scope | With `read`, call `library_overview`, resolve tags with `list_tags` and use `search_materials`. Omit `folder` for the library, use `0` for Inbox or a folder ID for its subtree. Use `tag_mode: "all"` for multiple required tags. | Direct children need an explicit option. Preserve the existing recursive default. Agree on folder path matches and Unicode normalization. Never silently widen a request. |
| 2. Passage | `read_material` can page through the complete body with `library_id`, `id`, `expected_version` and `next_offset`. | A page offset does not identify a match. If callers need the same passage, return bounded field and range information tied to the revision. Specify units and preserve the original text. |
| 3. Board placement | `read_board` exposes `blocks[].item`. Check all pages. `read_add` allows `create_board`. Updating an existing board needs `read_write` and `patch_board` with `add_node`. | Preview the change, check generation and board version, and read back. On conflict, refresh and skip references already present. Do not retry a stale scene or duplicate the source. |
| 4. Resume | `read_study_list` and `set_study_progress` cover explicit study progress. | Page, zoom and playback time are device preferences. Resuming a file must never mark a step done. |
| 5. Card menu | Read content with `read_material`. Append a step with `append_to_list` at `read_add`. Use `move_materials` and `set_material_tags` at `read_write`. | Compare the underlying operations individually. Keep the system clipboard, file dialogs and credentials outside the agent interface. |
| 6–7. Preview and floating window | With `read`, locate materials, inspect a board and request a bounded PNG with `render_board`. | Window visibility, pinning, opacity and shortcuts belong to the person. No arbitrary file reads, focus changes or hidden screen capture. |
| 8. Screenshot text | Existing authored notes and titles are searchable. | The study uses prepared labels. Keep OCR and derived text outside agent access pending a separate permission decision. |
| 9. Saved filters | `search_materials` can express kind and tag filters. | No saved filter management or relative date parameter exists here. Define date boundaries and a shared query before offering reusable library rules. |
| 10. Place tabs | `library_overview` returns the folders and boards. Pass their IDs to scoped search or `read_board` for each task. | Tab order, camera, scroll and selection stay local. An agent should be able to work on two destinations without switching the person's active view. |

**Reproduced differences.** The same gaps were verified in 1.5.2 and 1.6.0. The isolated check in `prototypes/find-and-resume/checks/mcp.mjs` compared three generated notes with a shared tag. Web and MCP returned the same IDs in default order for a word across the library (three) and a tagged subtree (two). Inbox returned one through MCP. The direct folder view showed one. Reconstructing that result required reading both MCP pages and filtering by the exact parent. Only do that when the broader read is authorized. A folder name alone matched two cards in the web client and zero in MCP. A decomposed query for “Café” matched one title in the browser and zero in MCP. Its composed form matched in MCP. Compare [shelf matching](../src/model.ts), [tag parsing](../src/tags.ts) and [agent search](../src-tauri/src/agents/library.rs) before implementing search changes.

**Two-way check.** The word was beyond the excerpt in one note. A versioned paged read recovered it. A reader and an add-only client could not patch the board. A dry run left its version unchanged. The authorized patch added one reference visible in the browser. Reusing the stale version failed. The source retained its version, folder and tags. A sticky edited in the browser then appeared in `read_board`. These checks use the real 1.5.2 server. The HTML demo never connects to it.

## First implementation

A person remembers a phrase from a long lighting tutorial. A shelf search returns the right card. Opening it should show the matching paragraph, including when the words are beyond the shelf excerpt. Closing the card should put the person back at the same result.

Keep the existing card and shelf. Show the effective search scope, open at the first match and support previous and next matches. Keep the [existing search actions](../src/main.tsx). Down focuses a result, Enter opens the card and Ctrl+Enter or Command+Enter opens its source when available. Preserve queued actions while search is pending. A persistent split view is a design experiment and can wait.

1. Preserve the current default for ordinary text search. When tags limit a query to the selected folder or Inbox, show that location. Offer an explicit switch between the current location and the library. Keep Trash separate. Use the same scope for results, counts and suggestions.
2. Show context from the text already available to the client. If the matching text is beyond the excerpt, identify the match as being in the note. Load the complete body only for the open card. Keep results in their current order.
3. Highlight the original text without changing authored Markdown or executing HTML. For matches in a title, file name or URL, show the matching field. Count matches in the open card separately from the result count. Exclude tag filters from the passage count.
4. Esc returns to the same result, including after virtual scrolling. A second Esc closes search. Retain the query, scroll offset and keyboard focus when returning from card actions. Do not steal focus while typing.

In 1.5.2 the field label in `src/main.tsx` distinguishes only Trash from the rest of the library, while a tag can change the source set. Use [shelf filtering](../src/useShelf.ts) and [search matching](../src/shelfSearch.ts) to derive one effective scope. The [body query](../src/useBodyQuery.ts) identifies which query terms matched each item. Its hit list contains term indices, so locate passages after [loading the full note](../src/useFullItem.ts) in [the card](../src/Detail.tsx). Highlight text nodes in [rendered Markdown](../src/CardMarkdown.tsx). Preserve a mapping between normalized matches and displayed text. Check the library generation, item revision and active query before positioning the card. Do not request one full body per search result.

### Acceptance checks for the first implementation

- [ ] Search beyond the excerpt. Exercise repeated words, composed and decomposed Unicode, Cyrillic, code blocks, checklists, links and title-only matches. Editing, copying and exporting return the original content.
- [ ] Use a parent folder and a sibling project with the same tag. Check explicit scope changes, direct and recursive folder modes, Inbox, Trash, tag-only queries and empty results.
- [ ] Change the query, card, server or revision before a delayed response arrives. Cancel, retry a failed load and close the card during loading. Stale results never move the new view.
- [ ] Exercise keyboard navigation, IME input, two layouts, remapped keys, eight languages, both themes, reduced motion and widths of 360 and 1,280 pixels. Verify pointer and keyboard focus return.
- [ ] Repeat the supported queries through MCP at read access with the same fixture. Compare IDs, ordering and the field containing the match. Address direct folder mode, folder path and normalization differences. Keep original IDs and response limits. Update the tool schema, reference and integration checks in the same change.
- [ ] Compare the initial catalog and search timings on the same generated large library. Keep the existing response size bounds. Run `npm run test:core` and the [long-note](../tests/long-notes.mjs), [keyboard](../tests/keyboard-actions.mjs), [tag](../tests/tag-ui.mjs) and [folder](../tests/folder-view.mjs) scenarios from `test:client` on an isolated server. Extend the long-note test to assert the visible passage and focus return.

## Next, in independent changes

### Send search results to a board

Separate board view eligibility from the placement action. In [useShelf](../src/useShelf.ts), `canBoard` currently excludes a nonempty query. Keep the shelf in search mode. Offer [named destinations](../src/BoardDirectory.tsx) with folder paths, search, the last destination and an explicit choice to create a board. If the card is there, offer to show it. When placing several results, add only missing references in result order. Return to the same query and selection.

Check the action in [card views](../src/views.tsx) and the [board canvas](../src/board/Canvas.tsx). Preserve source folders, unsaved edits, generation and board version checks. Exercise undo, cancellation, a deleted destination and a concurrent edit from a second window. The existing `toBoard` command picks the remembered or first board and changes views. Separate choosing the destination from navigating to it. The study demonstrates one card at a time. Enter on a partial name moves focus to a candidate. Only an explicit choice places a reference. Keep the passage in view with optional Show and Undo.

### Resume local documents and recordings

Extend [Resume](../src/resume.tsx) with the page and zoom in the [PDF viewer](../src/Pdf.tsx) and elapsed time for local media in the [reader](../src/Reader.tsx). Keep a bounded, clearable device history keyed by library, card and attachment identity. Store no file contents, keys or source URLs. Write on page change, pause and close. Avoid per-frame writes. Never autoplay. Open external players at the source as usual.

Reopen after restart, change libraries, replace or delete an attachment and deny access to local storage. An invalid position or completed recording starts at the beginning. Keep the page in view after window size changes. Extend the [reader](../tests/reader.mjs) and [resume](../tests/resume.mjs) scenarios.

## Card actions, preview and navigation

### Card menu

Use the current menu with Share as the starting point for a link, a text note and a selection. Check [shelf menus](../src/views.tsx) and [open cards](../src/Detail.tsx) separately. Board history belongs to board workflows. The 15-command count applies only to the 1.5.2 link example. Measure wrong choices and time to add to Today, copy a source, save a full Markdown document and locate board uses. Start with the grouped variant as a hypothesis.

| Variant | First level | Trade-off |
| --- | ---: | --- |
| Grouped | 9 | Keeps board, move, tags and Today visible. Copy and export take an extra step. |
| Frequent | 6 | Direct access to the source link. Tags and other actions need the full list. |
| 1.5.2 sample | 15 | One list, with scrolling on the tested narrow screen. |

**Follow-up with sharing.** Adding Share made the action menu one row longer. The 1.6.0 build reproduced the earlier development comparison in all 24 cases. The table shows fully visible commands out of all commands at 360 × 740 in a matched comparison. At 1,280 × 835 all entries fit. The earlier 12-of-15 example used a different menu position. Position and selection affect the available space and commands.

| Shelf context | 1.5.2 | 1.6.0 with sharing |
| --- | ---: | ---: |
| Link | 14 of 15 | 14 of 16 |
| Text note | 11 of 13 | 11 of 14 |
| Link and note selected | 9 of 9 | 10 of 10 |
| Link found by a text search | 13 of 13 | 14 of 14 |

To repeat, use a fresh library with previews disabled. Add a note, a link and another note in that order. Open the actions button on the link, then on the first note. Select both and repeat. Clear the selection, search for the link by title and check again. In all three browser engines, **На доску** was absent during search in both builds. Fix that availability separately from grouping commands.

Keep compact Markdown, full Markdown, the source address and agent ID distinct. Preserve export safeguards. Test the context menu, Shift+F10, arrows, Escape, touch and focus return before changing shared actions.

### Image preview and a floating reference

**Preview.** Start with images and covers in shelf order. Try physical Q only when free and offer a pointer action. Respect remaps and existing [shortcut conflicts](../src/shortcuts.ts). Keep Space for selection and board controls. Arrows move through the results. Q or Escape returns to the same selection and scroll offset. Discard late image loads and avoid fetching every original.

**Floating reference.** One person is adjusting a scene in an editor and wants to compare it with a study board, then inspect one material. Route the pin, tray and shortcut to the same read-only desktop window. Changing tabs or switching applications must keep the same target, position and opacity. Pinning something else replaces the content in that window. An explicit pin starts with the selected item or board. With no selection, show the last accessible target, or the library picker on first use. Clicking the title or using the search command inside the window opens the same picker. Search all accessible materials and boards independently of the underlying folder. Show source location and distinguish identically named boards by path. Keep the current window size, position and opacity when changing the target.

Show the selected board in that window. Pick a member and step through that board's references in order. Escape cancels the picker, returns from a member to the board, then hides the window. Closing must restore focus without changing a selection or interrupting the editor. The demo shows covers in a sample layout. A desktop implementation would need a bounded read-only view of the actual board, its saved positions and available assets. Never write scene data from this window.

**Shortcut and window behavior.** The study uses physical Shift+Q to show or hide the window in the active tab. Q still controls quick preview. Both yield to typing, composition and dialogs. Use one optional, remappable system shortcut for that window, including while Polka is active. Shift+Q is a demo binding only. Avoid handling one key press twice. Use the existing [shortcut validation](../src/shortcuts.ts) and [desktop registration](../src-tauri/src/main.rs). A global single-letter chord with only Shift fails the existing guard. Keep quick capture independent. Handle conflicts, a failed registration, remapping and disabling without losing the previous working binding. Keep a pointer route through the card, board and tray.

Test one Tauri window with multiple displays, fullscreen, scaling and the tray on each desktop system. Hiding or revealing the last reference should leave the foreground app active. Opening the picker may take focus deliberately. Recover off-screen windows. Clear stale content when the library changes, an item disappears or access ends. Avoid recent-file entries and extra network requests. The panel inside the portable demo stands in for this one desktop window. Keep ordinary gallery and card navigation on the web. Skip a second in-app overlay.

### Optional tabs for folders and boards

**Why try it?** In the isolated 1.5.2 browser check, a folder search for `#Свет Полутень` became empty after a trip to a board and back. [Navigation](../src/useLibrary.ts) clears search, selection and scroll. [Resume](../src/resume.tsx) keeps three recent references to cards, boards or study steps. It does not keep a working folder query. A recurring comparison across two or three destinations could justify a faster path.

**Open only what the person asks for.** Keep the picker transient. It answers “Which folder or board?” and closes on selection or Escape. A normal click in the [tree](../src/Sidebar.tsx) still navigates in place. Keep a single **+** in reach. The tab strip appears only after a second destination opens. Offer a direct new-tab action on each row, including touch and keyboard use. A modified or middle click can open a destination in the background.

| Intent | macOS study | Pointer or browser | Expected result |
| --- | --- | --- | --- |
| Pick a destination | ⌘T | **+** | Search folders and boards together or filter by type. Keep focus in search while using ↑ and ↓. Enter opens the choice or switches to the existing tab. Escape returns focus without creating a blank tab. |
| Close one view | ⌘W | ×, middle click or Delete on a tab | Dismiss a modal first. Closing the active tab returns to the last used place. Closing a background tab preserves the current view. With one place left the strip disappears. |
| Undo a close | ⇧⌘T | History button next to **+** or the named entry in the picker | Restore the last closed tab in its previous position. Repeat for earlier tabs. A manual visit supersedes an older record for that destination. Never create duplicates. |

**Window ownership.** The optional AppKit study uses window menu commands. Closing the last place closes the study window. Reopening it while the process lives preserves the session. In Polka respect the [existing tray behavior](../src-tauri/src/main.rs) and check unsaved edits first. Test the corresponding Ctrl shortcuts separately on Windows and Linux. Preserve browser commands on the web. The [1.5.2 binding guard](../src/shortcuts.ts) reserves all three on the web. Desktop allows a custom binding for Mod+T and protects Mod+W and Mod+Shift+T. Check existing assignments and dispatch each command once at the window level. Keep the general protection in place. Test typing, composition, non-Latin layouts and key repeats.

**State and cost.** The demo retains up to ten closed views in memory, keyed by sample names. It restores the folder query, scroll offset and selection or the board camera and selection. Its sample boards are read-only. In the product use stable IDs and a library generation. Disambiguate identical names by parent path. Keep filters and a visible anchor. Revalidate access and targets on restore, drop deleted items and clear history when the library changes. Mount only the active canvas, finish or safely retain edits before switching, discard late reads and isolate undo, Focus and board-link history. Give agents the same destinations by ID without moving the person's focus or exposing local history.

Compare repeated folder → board A → board B → folder trips using the tree, Resume and optional tabs. Count repeated searches, accidental switches and lost positions. Measure memory and the time until a large board is usable again. Use tabs for alternating work and a floating reference for comparison while the main task stays active.

## Screenshot search and saved filters

**Screenshot text.** Test an opt-in local index on a few real tasks with small English and Russian labels, in light and dark screenshots. Measure retrieval quality, time, disk use and memory. Verify that turning it off can clear the index. Exclude unconfirmed clipboard drafts. Keep derived text outside transfers, backups and agent access. Record how many relevant screenshots ordinary search missed and how much additional processing each one required.

**Saved filters.** Establish that people repeat the same queries. An initial experiment can save type, tag and relative date filters. Use stable IDs and recalculate relative dates without a restart. Hide the sidebar section until someone saves a filter. Deletion leaves every material in place. Check tag renames and merges, library switches, time boundaries and missing folders.

Keep saving a material possible in one action throughout this work.
