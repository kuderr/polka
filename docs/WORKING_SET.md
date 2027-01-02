# Review the combined workflow

This is a local integration of the ten feature drafts tracked in [PR #6](https://github.com/kuderr/polka/pull/6) and [shortcut settings #30](https://github.com/kuderr/polka/pull/30). [Full screen #32](https://github.com/kuderr/polka/pull/32) builds on [the single card #22](https://github.com/kuderr/polka/pull/22). Its baseline is `1e64aa8`. Review the original branches separately. Their diffs overlap. This checkout also contains the resolutions and end-to-end tests. [The website draft #31](https://github.com/kuderr/polka/pull/31) remains separate and labels the new features as a preview. None of these changes has shipped.

## Try it with disposable data

Use [the development prerequisites](../README.md) and a Playwright Chromium installation. Run these commands from this worktree. On a prepared checkout with an up-to-date server, only the last command is needed. The server embeds the built client, so rebuild it after UI changes.

```sh
npm ci
npm run server
npm run demo:working-set
```

[The demo](../tests/try-working-set.mjs) opens a fresh Chromium session on a temporary loopback service. It loads generated notes, images from the project, two boards and a six-page illustrated PDF. Pass `-- --film=/path/to/a/sample.mp4` after the demo command to add a local recording. For an automated run with `--check`, use a Chromium-compatible clip over 31 seconds long. Close the window to stop the server. Normal shutdown discards the sample library. Avoid adding anything you want to keep.

1. In **Этюд о лесе**, press ⌘K or Ctrl+K and search for `блики`. Five results include another project. Choosing **Только эта папка** leaves three. Press ↓ and Enter. Press Z to expand. Toggle details with I and use the arrows to compare cards. Escape first returns to the usual size, then to the results.
2. Open **Схема света** with the tab **+**. Return to the folder. Open **Дневник наблюдений** and jump to the second occurrence. It belongs to a task. Choose **… → На доску → Схема света → Показать**. The second tab now selects a reference to the full card. Return to the first tab to find the original three results.
3. Clear search. Under the sort and filter menu, save a collection for the last seven days. Close it and restore it from tab history. Rename or delete a collection and check that its source cards still exist.
4. From **+**, choose **Сравнить кадры**. Select one of the four pictures, press Enter, browse with the arrows and toggle the details panel with I. Press Escape. Focus returns to the image you opened and the original selection persists. Try comparing a subset by selecting two pictures first.
5. In **Тетрадь и видео**, open **Свет и глубина**. Scroll continuously across a page boundary. Choose page 4 in the thumbnail rail, zoom to 125%, close the reader and return via **Продолжить**. If an intervening board has taken the first spot, choose the PDF from **Недавние** or open its card. If the optional clip is present, play to 12 seconds and check that it reopens paused.

## Why these commands

- Click or Enter opens a single card for viewing, selecting and editing. I toggles details inside it. Z expands the same card or file reader. In an editor the two icons keep the selection and native text shortcuts intact. Only the details preference persists. The thumbnail strip follows the current list or visible board branch. Escape closes one level at a time, keeping the note and search context.
- Space toggles a focused shelf card. Hold Space and drag on a board to pan. A dimmed node in Focus retains its Space action. Preserve previously assigned keys and the extra I/X/J/K shortcuts used by the shelf and study plan.
- In the desktop app, ⌘T opens the place picker, ⌘W closes and ⌘⇧T restores. Use Ctrl on Windows and Linux. In the browser use the visible controls. The system handles window overview.
- On desktop, ⌥⇧R on Mac or Alt+Shift+R elsewhere opens the picker or toggles the current reference. The × beside an assigned global command clears it. Backspace during recording does the same. A cleared shortcut stays off after restarting. The circular arrow restores the default or retries a failed assignment. Keep global status above the six shortcut groups. A failed initial registration stays unassigned. A failed replacement keeps the last working key. See [conflicts and limitations](REFERENCE.md#set-a-system-shortcut) for the system checks.

## Run the regression

```sh
npm run demo:working-set -- --check
npm run test:working-set
npm run test:core
npm run test:docs
npm run test:client
npm run test:mcp
```

For `test:working-set` and `test:client`, set `POLKA_TEST_BROWSER` to `chromium`, `firefox` or `webkit`. Set `CHROME_CHANNEL=chromium` to use Playwright Chromium. The interactive demo always uses Chromium. The [joint scenario](../tests/working-set.mjs) checks the direct query through the UI and MCP, restores the tab's selection and empty explicit scope, checks input space on narrow screens, opens a marked passage, places its card in an existing board tab and undoes only the newly added references. It also follows a marked result in the full-screen filmstrip, returns to that result after restoring the dialog and checks that showing a placed card releases full screen. It verifies collection identity after closing and reopening a tab. With the query cleared, a new collection starts from the explicit scope. The sample counts are 3 in the current folder, 4 including subfolders and 6 across the library.

## Keep these interactions together

| Drafts | Integration rule |
| --- | --- |
| [Scope #20](https://github.com/kuderr/polka/pull/20) and [collections #24](https://github.com/kuderr/polka/pull/24) | Apply folder depth, tag IDs, calendar boundaries and normalized query terms before ordering and paging. The same selection must work through [MCP](MCP.md). |
| [Passages #27](https://github.com/kuderr/polka/pull/27) and [placement #26](https://github.com/kuderr/polka/pull/26) | Version full-body reads. Keep the dialog, match and scroll position stable while the chooser opens. Carry the destination node through tab activation. Keep board editing out of search. |
| [Menus #25](https://github.com/kuderr/polka/pull/25) and [card #22](https://github.com/kuderr/polka/pull/22) | Keep one Open card command and board placement next to Today. Put the full-screen and details icons in the open card. Ignore the opening pointer release and delayed scroll events at the opening offset. Return focus to the initiating card. If another client removes it, let the closing menu restore a surviving neighbor unless focus already moved. |
| [Resume #21](https://github.com/kuderr/polka/pull/21) and [tabs #29](https://github.com/kuderr/polka/pull/29) | Validate file history separately from open places. Preserve selection, scroll, scope, query and collection identity. Revalidate a destination against a newer library snapshot if a live update overtakes navigation. |
| [Reference #28](https://github.com/kuderr/polka/pull/28) and [image text #23](https://github.com/kuderr/polka/pull/23) | Check both in desktop environments. The [reference window](REFERENCE.md) stays independent of [tabs](TABS.md). [Image text](SCREENSHOT_TEXT.md) stays opt-in in the local Mac session. The browser demo cannot register a system shortcut or call Apple Vision. |

Keep read-only work at read access. Preview an authorized board edit against the observed version and verify it with a new read. Local gestures, tab history, file positions, image words, window state and system shortcuts stay off MCP. See the [status report](STATUS.md) for standalone coverage and open platform checks.

## Integration checks on 2 January 2027

The library and workspace tests run against a freshly built server in isolated profiles. This integration includes the menu scroll regression, access-loss geometry check, Mac function key validation and the fix for rapid Escape on return to a search result. [STATUS.md](STATUS.md) also lists the separate checks for each feature.

- 235 core tests passed. The production web and server builds, docs and isolated demo check passed. The library and workspace suites passed in Chromium, Firefox and WebKit. Each engine passed three consecutive runs of the combined search, full-screen card, placement, selective undo and MCP scenario. It checks the original query after switching tabs and the board membership before and after undo. The MCP suite covered 36 tools with five permission levels and the library open and closed. The server and Chromium extension scenarios passed. The extension used scripted command events and a simulated grant for tab access.
- The separate [full-screen checks](../tests/card-screen.mjs) cover the normal and reserved-gutter layouts, full-screen API denial, the independent panel, Russian key positions, selection during editing, typing, formatting, undo, media and PDF navigation. The device remembers only the panel choice. Closing the card releases any full-screen session it acquired.
- Rapid Escape could clear a selection, only for the departing dialog to restore it. The next Space could then remove an image from the batch. A deterministic regression in [the passage test](../tests/match-navigation.mjs) failed before the fix and passed afterward in all three engines. Two combined Chromium runs of 35 cycles each, one recording events and one without event logging, had five failures before the fix and none after. The [joint test](../tests/working-set.mjs) now checks that both incoming references exist exactly once before undo and that the previous board order returns afterward.
- In a separate check with a simulated desktop bridge, the tab close command dismissed the PDF and then its card before closing the tab. After reopening the tab, the intervening board correctly remained the first recent destination. Both the recent file entry and the original card restored page 4 at 125% in Chromium, WebKit and Firefox.
- The latest local load run took 66.9 ms and 145.1 ms from first query to rendered results at 10,000 and 100,000 cards respectively. Both shelves kept 63 cards in the DOM. These are individual runs with other tests active.
- The macOS arm64 build passed 299 library tests, two separate opt-in runs for Git and Vision, 18 desktop tests and both Clippy checks. The installer download was skipped. The minimal library and server configurations passed 295 tests each. The combined Git bundle restored the same source tree from a repository containing only the base revision. The independent checkout passed the frontend build, core, docs and joint checks using local dependencies and the matching server executable.
- The combined keyboard page includes both desktop shortcuts, tabs and card details. In a simulated desktop client a link with a cover had 11 top-level commands, a note with a picture had 10 and a plain note had 9. On the web the corresponding counts were 10, 9 and 8. The menus fit at 320 × 480, 360 × 740 and 1280 × 835 in Chromium, Firefox and WebKit. Counts in the standalone menu draft exclude the other features.
- In an isolated macOS arm64 test build, the Tauri plugin registered the default ⌥⇧R. An event dispatched directly to the app’s Carbon handler opened the picker and toggled a pin. The native status menu opened and hid the window. Closing the picker with Escape or its title bar returned focus to a second test application with its editor selection intact. Toggling a pinned reference preserved that selection. A window moved offscreen returned to the visible area. The native menu recognized the three tab commands. A separate WebView test issued 20 tab switches.
- A helper holding Ctrl+Option+Shift+F19 exclusively produced an unassigned shortcut and a warning. A retry after releasing the key succeeded. A reserved macOS replacement preserved the working chord. A shared registration still appeared available. The application cannot detect every private key handler or later conflict. The production plugin registered and removed a temporary test key without sending it to the desktop.
- An isolated native WebView exercised a 500-page PDF and restored page 212 at 125%. While the display was locked, the harness supplied a test clock for animation frames. Local Vision matched all 56 test regions in generated PNGs and a rotated JPEG. The direct application event does not establish foreground keyboard delivery. The pinned panel also stayed above a full-screen editor at three sampled screen points without taking focus. Escape in the picker restored the selection. Secondary displays, native Windows and Linux reference windows and physical touch remain separate checks.
- In exploratory WebKit runs a rapid picker interaction once landed on All items during background insertions. Two runs timed out waiting for a folder tab after adding a card to Today. A further 2,195 targeted insertion cycles and 120 Today switches passed. Another 24 full WebKit tab scenarios alternated direct input and character-by-character entry. All passed, as did 36 additional runs with network and keyboard diagnostics. Keep both paths under observation. These were separate from the reproducible resize warnings fixed on library replacement and access loss.
