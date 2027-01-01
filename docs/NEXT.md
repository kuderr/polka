# Proposal · Find a passage and resume work

This is a design proposal against Polka 1.5.2. It carries no release commitment. The [product specification](../SPEC.md) and [verification report](STATUS.md) describe the existing product.

**Recommendation.** Make search scope visible and open the matching passage in the existing card. Then try sending a result to a board and resuming a local file. Keep the one-action save, shelf and Today workflow. Review a week of ordinary use after those three changes. Stop there if people can now return to their work without repeating steps.

## What prompted this proposal

These are observations from an isolated web library at [v1.5.2](https://github.com/kuderr/polka/tree/1b0337bbc6768e550478d7fe40f1bf7950aa3f7a) with generated material. They describe specific interactions. No user behavior was tracked.

| Task | Observation | Implication |
| --- | --- | --- |
| Paste 12 URLs with two repeats | Polka added 10 cards and reported both duplicates. | Keep capture independent of organization. |
| Finish a Today step with G and reload | The next step stayed active. | Extend the existing way to resume. |
| Find a word near the end of a 90-section note | Search found the card. Opening it showed the beginning, with the match roughly 6,400 pixels below and no highlight. | Take the reader to the relevant passage. |
| Add a tag to a search from a project | Two notes in different locations matched the text and tag. The result count went from two to one while the field still described a library-wide search. | Describe the scope Polka actually uses. |
| Put a matching card on a board | The action disappeared with a nonempty query. | Let the user pick a destination in place. |
| Close a PDF at page 2 and 125% zoom, then reopen | The viewer returned to page 1 and 100%. | Save a reading position on the device. |
| Open a link card menu at 360 × 740 | 12 of 15 commands were fully visible before scrolling. | Compare shorter menus using the same tasks. |

## First implementation

A person remembers a phrase from a long lighting tutorial. A shelf search returns the right card. Opening it should show the matching paragraph, including when the words are beyond the shelf excerpt. Closing the card should put the person back at the same result.

Keep the existing card and shelf. Show the effective search scope, open at the first match and support previous and next matches. Use the existing keyboard path to open a result and its source. A persistent split view is a design experiment and can wait.

1. Preserve the current default for ordinary text search. When tags limit a query to the selected folder or Inbox, show that location. Offer an explicit switch between the current location and the library. Keep Trash separate. Use the same scope for results, counts and suggestions.
2. Show context from the text already available to the client. If the matching text is beyond the excerpt, identify the match as being in the note. Load the complete body only for the open card. Keep results in their current order.
3. Highlight the original text without changing authored Markdown or executing HTML. For matches in a title, file name or URL, show the matching field. Count matches in the open card separately from the result count. Exclude tag filters from the passage count.
4. Esc returns to the same result, including after virtual scrolling. A second Esc closes search. Retain the query, scroll offset and keyboard focus when returning from card actions. Do not steal focus while typing.

Use [shelf filtering](../src/useShelf.ts) and [search matching](../src/shelfSearch.ts) to derive one effective scope. The [body query](../src/useBodyQuery.ts) identifies which query terms matched each item. Its hit list contains term indices, so locate passages after [loading the full note](../src/useFullItem.ts) in [the card](../src/Detail.tsx). Highlight text nodes in [rendered Markdown](../src/CardMarkdown.tsx). Preserve a mapping between normalized matches and displayed text. Check the library generation, item revision and active query before positioning the card. Do not request one full body per search result.

### Acceptance checks for the first implementation

- [ ] Search beyond the excerpt. Exercise repeated words, composed and decomposed Unicode, Cyrillic, code blocks, checklists, links and title-only matches. Editing, copying and exporting return the original content.
- [ ] Use a parent folder and a sibling project with the same tag. Check explicit scope changes, direct and recursive folder modes, Inbox, Trash, tag-only queries and empty results.
- [ ] Change the query, card, server or revision before a delayed response arrives. Cancel, retry a failed load and close the card during loading. Stale results never move the new view.
- [ ] Exercise keyboard navigation, IME input, two layouts, remapped keys, eight languages, both themes, reduced motion and widths of 360 and 1,280 pixels. Verify pointer and keyboard focus return.
- [ ] Compare the initial catalog and search timings on the same generated large library. Keep the existing response size bounds. Run core tests and the long-note, keyboard, tag and folder browser scenarios on an isolated server.

## Next, in independent changes

### Send search results to a board

Separate board view eligibility from the placement action. In [useShelf](../src/useShelf.ts), `canBoard` currently excludes a nonempty query. Keep the shelf in search mode. Offer [named destinations](../src/BoardDirectory.tsx) with folder paths, search, the last destination and an explicit choice to create a board. If the card is there, offer to show it. When placing several results, add only missing references in result order. Return to the same query and selection.

Check the action in [card views](../src/views.tsx) and the [board canvas](../src/board/Canvas.tsx). Preserve source folders, unsaved edits, generation and board version checks. Exercise undo, cancellation, a deleted destination and a concurrent edit from a second window. The study demonstrates one card at a time.

### Resume local documents and recordings

Extend [Resume](../src/resume.tsx) with the page and zoom in the [PDF viewer](../src/Pdf.tsx) and elapsed time for local media in the [reader](../src/Reader.tsx). Keep a bounded, clearable device history keyed by library, card and attachment identity. Store no file contents, keys or source URLs. Write on page change, pause and close. Avoid per-frame writes. Never autoplay. Open external players at the source as usual.

Reopen after restart, change libraries, replace or delete an attachment and deny access to local storage. An invalid position or completed recording starts at the beginning. Keep the page in view after window size changes. Extend the [reader](../tests/reader.mjs) and [resume](../tests/resume.mjs) scenarios.

## Review before adding more controls

### Card menu

Compare the same link card after accounting for sharing and history actions. The release snapshot predates that work. Measure wrong choices and time to add to Today, copy a source, save a full Markdown document and locate board uses. Start with the grouped variant as a hypothesis.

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

The study adds no requirement to tag, classify or describe new materials. A new permanent control needs a recurring task that warrants the space.
