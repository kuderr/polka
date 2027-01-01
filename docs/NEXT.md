# Proposal · Find a passage and resume work

A student saves a lighting lesson, a screenshot of a material graph and a handful of links. A week later they remember one phrase, need the relevant paragraph on a study board and want to continue the lesson where they left off. This is the [workflow Polka promises](../SPEC.md). Saving should still take one action, even if the student never adds a tag or description.

**Decision to make.** Start with visible search scope and passage navigation in the existing card. These two changes address the same search and need no new index or permanent pane. Consider board placement next because it changes a saved scene. Review local reading positions separately because they add device state. After those three changes, try ordinary work for a week. Stop if people can now return to their material without repeating steps.

**Status.** [Draft review #6](https://github.com/kuderr/polka/pull/6) contains a proposal and six interactive studies. No product feature or release is approved by this document. The baseline is the web client at [Polka 1.5.2, commit 1b0337b](https://github.com/kuderr/polka/tree/1b0337bbc6768e550478d7fe40f1bf7950aa3f7a). Check [current verification results](STATUS.md) and reproduce the relevant task on current main before implementing anything. Skip problems that have already been resolved.

## Why these nine ideas

Two existing paths worked well in an isolated library with generated data. Pasting twelve URLs with two repeats added ten cards and reported both duplicates. Completing a Today step with G advanced the queue and survived reload. Keep capture and Today intact. Reuse the shelf, card, board picker and Resume wherever possible. No mandatory classification, background service or extra home screen is needed.

### Observed in 1.5.2

The numbers describe specific examples. They do not measure how often people encounter a problem. The last column describes a proposed outcome to test.

| Idea | What happened and why it matters | What would count as an improvement |
| --- | --- | --- |
| 1. Visible scope | From a project, adding a shared tag narrowed two matching notes to one. The field still described a library-wide search. The other note can look missing. | Show the active location and let the reader recover both results without clearing the query. |
| 2. Open at the match | A word near the end of a 90-section note found the card. Opening it showed the beginning, roughly 6,400 pixels above the unmarked word. The reader had to search twice. | Open on the passage, navigate repeated matches, then return to the same result and focus. |
| 3. Place a result on a board | A nonempty query hid the placement action. To use the card on a board, the reader had to leave the search or find the card again from the board. | Choose a destination once, add only missing references and return to the same results. |
| 4. Resume a file | A PDF closed at page 2 and 125% zoom reopened at page 1 and 100%. A recent-card shortcut gets the reader to the file but loses the reading position. | Restore page and zoom on the same device. Try paused local media separately. The observed reset was in a PDF. |
| 5. Shorter menu | On a sample link at 360 × 740, only 12 of 15 commands were fully visible. Commands below the fold may be missed. | Compare task time and mistakes for common and rare commands. Keep the existing menu if grouping makes export or discovery harder. |

### Hypotheses to validate

These ideas came from the study workflow. Each needs evidence of a recurring problem before any product work.

| Idea | When it might help | Small test and reason to stop |
| --- | --- | --- |
| 6. Quick preview | Similar lighting studies differ in a small detail. Repeatedly opening full cards to compare them may lose the place on the shelf. | Compare five near-identical pictures using Gallery and a temporary preview. Stop if Gallery is as effective or the selection is lost. |
| 7. Floating reference | While adjusting a scene in another app, switching back and forth can interrupt the comparison. | Compare one pinned image with ordinary side-by-side windows. Stop if it steals focus, obscures work or saves no switching. |
| 8. Text in screenshots | A student remembers “Multiply”, visible only inside a saved graph. Searching the title or notes cannot find a label nobody typed. | Use screenshots with no matching metadata. Compare retrieval against visual browsing. Stop if quality or local processing cost makes this impractical. |
| 9. Saved filters | Rebuilding the same tag, type and date query each week takes repeated steps. A manual list also goes stale as new cards arrive. | Confirm someone actually repeats a filter. Save its conditions and add a matching item. Skip the feature if queries are mostly one-offs. |

### How to pick up the work

1. Read the observations above and choose one task. The first proposed implementation covers ideas 1 and 2 only. The other seven can be accepted or dropped independently.
2. Open `prototypes/find-and-resume/Polka-lab.html` from the draft locally. The Russian demo maps `#search` to ideas 1–3, `#reader` to 4, `#menu` to 5, `#look` to 6–7, `#ocr` to 8 and `#smart` to 9. The adjacent README has the walkthrough and test results. The wider split view is illustrative. The PDF pages, editor window and screenshot labels are simulated.
3. Reproduce the baseline independently in a fresh `POLKA_DATA` directory on a free port. For search, put two notes with the same rare word and tag in sibling projects. Put the word only near the end of a long body in one note. Search from that project with and without the tag, open with Enter and return with Escape. Check the visible scope, paragraph, query, result identity, scroll offset and focus. The demo uses a different, smaller set of examples.
4. Work from the current product branch after checking overlapping changes in card actions, sharing and board history. Keep draft code outside the product. Record which baseline still reproduces, what changed and which checks passed. Browser checks of the prototype say nothing about native behavior or the production search engine.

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
- [ ] Compare the initial catalog and search timings on the same generated large library. Keep the existing response size bounds. Run `npm run test:core` and the [long-note](../tests/long-notes.mjs), [keyboard](../tests/keyboard-actions.mjs), [tag](../tests/tag-ui.mjs) and [folder](../tests/folder-view.mjs) scenarios from `test:client` on an isolated server. Extend the long-note test to assert the visible passage and focus return.

## Next, in independent changes

### Send search results to a board

Separate board view eligibility from the placement action. In [useShelf](../src/useShelf.ts), `canBoard` currently excludes a nonempty query. Keep the shelf in search mode. Offer [named destinations](../src/BoardDirectory.tsx) with folder paths, search, the last destination and an explicit choice to create a board. If the card is there, offer to show it. When placing several results, add only missing references in result order. Return to the same query and selection.

Check the action in [card views](../src/views.tsx) and the [board canvas](../src/board/Canvas.tsx). Preserve source folders, unsaved edits, generation and board version checks. Exercise undo, cancellation, a deleted destination and a concurrent edit from a second window. The study demonstrates one card at a time.

### Resume local documents and recordings

Extend [Resume](../src/resume.tsx) with the page and zoom in the [PDF viewer](../src/Pdf.tsx) and elapsed time for local media in the [reader](../src/Reader.tsx). Keep a bounded, clearable device history keyed by library, card and attachment identity. Store no file contents, keys or source URLs. Write on page change, pause and close. Avoid per-frame writes. Never autoplay. Open external players at the source as usual.

Reopen after restart, change libraries, replace or delete an attachment and deny access to local storage. An invalid position or completed recording starts at the beginning. Keep the page in view after window size changes. Extend the [reader](../tests/reader.mjs) and [resume](../tests/resume.mjs) scenarios.

## Review before adding more controls

### Card menu

Recount actions on a link, a text note and a selection after sharing and history work lands. Check [shelf menus](../src/views.tsx) and [open cards](../src/Detail.tsx) separately. Board history belongs to board workflows. The 15-command count applies only to the 1.5.2 link example. Measure wrong choices and time to add to Today, copy a source, save a full Markdown document and locate board uses. Start with the grouped variant as a hypothesis.

| Variant | First level | Trade-off |
| --- | ---: | --- |
| Grouped | 9 | Keeps board, move, tags and Today visible. Copy and export take an extra step. |
| Frequent | 6 | Direct access to the source link. Tags and other actions need the full list. |
| 1.5.2 sample | 15 | One list, with scrolling on the tested narrow screen. |

Keep compact Markdown, full Markdown, the source address and agent ID distinct. Preserve export safeguards. Test the context menu, Shift+F10, arrows, Escape, touch and focus return before changing shared actions.

### Image preview and a floating reference

**Preview.** Start with images and covers in shelf order. Try physical Q only when free and offer a pointer action. Respect remaps and existing [shortcut conflicts](../src/shortcuts.ts). Keep Space for selection and board controls. Arrows move through the results. Q or Escape returns to the same selection and scroll offset. Discard late image loads and avoid fetching every original.

**Floating reference.** Test one pinned image in a separate Tauri window. Support moving, resizing, zoom, opacity and unpinning. Keep it on a visible display and clear it on loss of access or closing the library. Avoid recent-file entries and extra network access. Check focus, fullscreen, multiple displays, scaling and the tray on each desktop system. Keep web preview within the app.

## Experiments with an explicit stopping point

**Screenshot text.** Test an opt-in local index on a few real tasks with small English and Russian labels, in light and dark screenshots. Measure retrieval quality, time, disk use and memory. Verify that turning it off can clear the index. Exclude unconfirmed clipboard drafts. Keep derived text outside transfers, backups and agent access. Stop if the extra results do not improve retrieval enough to justify background work.

**Saved filters.** Establish that people repeat the same queries. An initial experiment can save type, tag and relative date filters. Use stable IDs and recalculate relative dates without a restart. Hide the sidebar section until someone saves a filter. Deletion leaves every material in place. Check tag renames and merges, library switches, time boundaries and missing folders.

A new permanent control needs a recurring task that warrants the space.
