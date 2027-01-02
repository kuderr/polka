# Polka verification

## Polka 1.7.0

### Release checks

The candidate was built on Apple silicon with disposable data. The combined web build and standalone server passed 260 core checks and 312 Rust library tests. The optional Git round trip also passed. The desktop binary passed 18 tests. The manual update test that downloads an existing release was excluded. Apple Vision found all 14 expected regions in light, dark, high-density and rotated samples and none in the negative sample. The browser extension ran in an isolated Chromium profile. MCP tests covered all 36 tools at five access levels with the library open and closed. The server tests exercised concurrent saves, file transfers, backup restore, rejected archives and overwrite protection.

The sections below distinguish checks on the combined build from checks at the time each feature was integrated. For the release workflow and platform coverage, see the [publishing guide](PUBLISHING.md) and the [1.7.0 release notes](releases/v1.7.0.md).

An arm64 test app launched on macOS with separate library storage, a separate local port and a distinct bundle identity. Its embedded web files matched the production build. Distribution packages and their signatures are checked separately.

The second import exercise used an isolated copy of the training library. Nine files in three folders included two identical images. Chromium, WebKit and Firefox imported eight unique files, preserved every byte and showed the same eight IDs through read-only MCP. The WAV recording opened paused from its waveform. A second import skipped all nine files.

The Word tests compare the shelf preview with the reader for normal text and table cells. Explicitly disabled hiding preserves the text. Hidden runs and rows are omitted.

### Previews after an upgrade

On Apple silicon, the published 1.6.0 server created an isolated library with a board and nine attachments. The 1.7.0 server opened a copy of that library and separately restored its ZIP archive. In both paths, Chromium, Firefox and WebKit displayed the first page, frame, text, table or waveform on the shelf, in the filmstrip and on the card. Clicking each preview opened the corresponding reader for PDF, PowerPoint, Word, Excel, CSV, JSON, Markdown, MP4 and WAV. The file bytes and board matched the originals, with no second upload.

A separate 1.7.0 backup test restored 28 cards, two boards and 32 media files before restarting the server. All three browsers reopened the previews after restart. The server version check also exited with an empty test directory.

### Files in the reference window

Chromium, WebKit and Firefox on macOS opened PDF, PowerPoint, Word, Excel, Markdown, video and audio from a reference using a simulated desktop bridge. The checks covered playback on pause, focus on return, keyboard navigation, hiding the panel and removal of the open material. At 320 × 236 pixels, spreadsheets scroll within the window. Reading left the saved board and the main window’s history unchanged.

### Website

Local Chromium, Firefox and WebKit runs of `npm run test:site` passed for all eight languages at 19 widths. The home page groups two system-wide shortcuts and four Chrome and Edge extension commands. The Features page shows 19 action and key pairs. The desktop group covers opening, selecting, closing and reopening tabs and switching views. Tests checked the numbered shortcuts for Mac and PC, the guide to creating smart collections, shortcuts for details and full-screen cards, copy and metadata, image zoom, focus return, keyboard navigation, the older extension bookmark and the static fallback. Additional checks covered shortcut visibility at 568 × 320 and 667 × 320. Chromium also opened all 27 entry and localized pages at 320 pixels wide without JavaScript and ran `node tests/site.mjs --preview`.

Each language has 16 silent demonstrations. Seven use the updated workflows for global capture, the extension, a reference over a browser, selections across tabs, the card, passage search and PDF reading. The 56 new videos are available as both H.264 and VP9. The cards use generated materials. The foreground capture and reference windows use the real UI over a staged editor or browser frame. The extension recording sends the two commands in an isolated Chromium profile and verifies that the screenshot updates the same saved page.

The browser checks verify the local website and its image links. They do not verify native keyboard behavior or the contents of a downloadable package. The screenshots use generated materials, with a simulated native bridge for desktop controls. Keep the download links, measurements and original recordings tied to their actual versions. Publish with a build that supports the [documented workflows](PUBLISHING.md#website-and-illustrations).

### Audio thumbnails

The [audio card scenario](../tests/audio-posters.mjs) passed on isolated libraries in Chromium, WebKit and Firefox on macOS arm64. Two synthetic stereo WAV files had opposite channels and silence in different halves. The shelf, filmstrip and card showed the expected peaks. Opening a waveform or a chosen cover brought up a paused player. A 24-second file over 4 MiB was only requested on open. A 91-second recording kept its play button without waveform decoding. No external requests or library changes occurred. Other codecs depend on the browser or desktop webview.

The production frontend and standalone server built and 258 core checks passed. Chromium passed [playback history](../tests/resume-files.mjs), including pause, restart and restoring the saved position. The document, PDF, video and large attachment scenarios also passed in Chromium.

In a separate WebKit run on Ubuntu 24.04 arm64, automatic buffering sometimes caused the player to reject a local WAV file. With metadata preloading, a 91-second clip and a 4.4 MiB clip opened paused and sought to five different positions. Both passed 16 consecutive attempts against the test server on macOS.

### Board selection and panning

The [input](../tests/board-input.mjs), [Focus](../tests/board-focus.mjs), [menu](../tests/board-context.mjs) and [camera](../tests/board-motion.mjs) checks ran on isolated data in Chromium, WebKit and Firefox with the production web build and Rust server. Dragging from empty space selected two blocks with a stationary camera. Space-drag and middle-button drag moved the camera even over a block. Escape and window blur cancelled a selection box. The checks also covered the Hand command, touch taps and the saved board version. A separate Chromium touch simulation confirmed one-finger panning. These checks cover browser input, not a physical touchscreen.

Selection and the camera stay local. An agent can choose block IDs from [`read_board`](MCP.md#read-only) without changing the saved scene.

### Document thumbnails

On a stationary floating board, loading used to stop after four automatic previews. The [document test](../tests/document-posters.mjs) now checks that all eleven appear on the canvas without any pan or zoom. Chromium, Firefox and WebKit on macOS also showed all nine covers on a mixed board with a video and a recording. In a separate 31-file check each browser requested and displayed 24 previews.

The [card checks](../tests/document-posters.mjs) on macOS arm64 compared pixels on the shelf, board, filmstrip and open card for 11 attachments in Chromium, Firefox and WebKit. Clicking a thumbnail or pressing Enter opened the correct file. The checks covered a user-selected cover, two different files with the same name and size, a UTF-8 character split across the 64 KiB boundary, a narrow window, a damaged file, no external requests and an unchanged library revision. The Office module passed 11 Rust tests including hidden content, independent reader capacity, bounded image sizes and skipping later slides.

A detached system WKWebView on macOS loaded the production client with a simulated Tauri bridge and a test folder picker. It showed matching previews of a presentation, PDF, JSON file and CSV table on the shelf, in the filmstrip and inside a card. Clicking the slide opened the presentation. Moving to slide three, returning to the card and opening a six-row CSV all worked. The offscreen test used reduced motion and a timer to schedule PDF drawing.

### PDF and video thumbnails

The production frontend and standalone server built on macOS arm64. [The browser scenario](../tests/file-posters.mjs) passed in Chromium, Firefox and WebKit using disposable libraries. It checked the color of the first PDF page, a nonblank MP4 frame, an existing PDF, a live upload, a custom cover, malformed files and no playback. Switching between the shelf, gallery, list, board and card strip reused the same thumbnail. The panel test used a simulated desktop bridge. Opening a full-screen card and the reader preserved the catalog revision and the read-only MCP response.

[Large attachment checks](../tests/large-posters.mjs) passed in the same three browsers. Page one used 1,049,356 of 50,332,428 bytes and the video preview used 10,485,760 of 67,618,081 bytes, each in two authenticated requests. Switching folders canceled an active request. Simulating a server that ignores ranges left the icon in place and the reader could still open the original. A separate local recording with 52,109,098 bytes also yielded a frame in each engine from 10 MiB of data.

[Queue tests](../tests/file-posters.test.mjs) covered the two-job limit, exclusive processing of large files, deduplication, cancellation, pausing during reading, failure throttling and cache eviction. The JavaScript suite passed 240 tests. The standalone Rust library passed 296 tests and its optional Git test passed separately. The [server checks](../tests/server.mjs) verified authorization and byte ranges. Codec availability in a native webview depends on the platform.

A separate WebKit run on Ubuntu 24.04 arm64 used the Mac test server. A detached video reported a completed seek but produced transparent pixels. Keeping the paused decoder in the viewport fixed the missing frame. The tests cover delayed pixels, an unknown duration, and two large MP4 files with the index at the end. One file has a large padding box and the other has a second media box. Both used the same two ranges. The desktop app was not involved in this check.

The same Linux WebKit client could draw a poster for a 33.6-second MP4 but failed to open the player on eight of 14 attempts with automatic buffering. The player now requests metadata first. In the revised build the reference window opened the clip paused and sought to the requested point on all 32 attempts. Eight of these attempts also checked playback and pause. The regression test opens the poster with Enter and seeks while paused.

On Linux, WebKit once sampled a blank frame after a seek. The [video test](../tests/file-posters.mjs) now also withholds the first 50 ms of decoded pixels for a seekable clip and an unindexed clip. In Chromium, WebKit and Firefox on macOS both yielded a nonblank frame without playback.

### Structured text attachments

The production frontend and Rust server built locally. The [reader checks](../tests/structured-files.mjs) passed on isolated data in Chromium, Firefox and WebKit. They covered table search and paging, source switching, JSON navigation, Markdown, full-screen input, invalid and oversized files, absence of automatic external requests and unchanged cards. The [parser tests](../tests/structured-files.test.mjs) cover quoted records, Unicode, limits, duplicate keys and exact numeric tokens. A local layout pass covered 320 and 1,280 CSS pixels in all eight languages and all three engines. Each engine also opened and filtered a 50,000-row file at 320 pixels. A 65,536-character field now scrolls inside its cell. A long filename in the narrow reader originally pushed actions below the viewport. The title now takes at most two lines, leaving the view and actions accessible. See [Reading data files](STRUCTURED_FILES.md) for supported formats and limits.

### Office attachments

The [Office reader](OFFICE.md) built with the production web client and standalone Rust server on macOS arm64. The server library suite passed 302 tests. One optional Git integration was skipped. The seven [reader unit tests](../src-tauri/src/office/tests.rs) covered archive and XML limits, invalid relationships, image handling, slide order and layout, sparse worksheets, repeated shared strings, hidden sheets, stale cards and changed attachment bytes.

The [browser scenario](../tests/office.mjs) used fresh libraries in Chromium, WebKit and Firefox. It covered 24 slides, keyboard and thumbnail navigation, scrolling, returning after a reload, text and images in Word, sheet switching, search, cached values, a damaged file and the original download. Capture and agent credentials were denied. Resizing previously let an early scroll event select another slide. The regression keeps slide 17 at 125% through hiding the left panel, full screen, a 320 CSS pixel viewport, returning to the wide layout and reopening the file.

The [shared reader](../src/PageReader.tsx) now handles left thumbnails, page numbers, zoom and keyboard navigation for presentations and PDFs. All three engines passed independent thumbnail scrolling, an invalid slide number, direct jumps and the narrow overlay without a change in slide width. The tests check that navigation and zoom stay centered below the document, share a row with file actions on wide screens and fit above them at phone widths. A separate local check of the slide controls in all eight languages covered ten widths from 320 to 1,280 CSS pixels per engine. It caught an overlap with the French save label at 720 pixels and passed after the medium layout switched to icons. The [500-page PDF regression](../tests/pdf-scrolling.mjs) also passed in the same three engines.

Separate checks opened all three formats in eight languages at 320 and 1,280 CSS pixels in each engine. A four-slide lesson, an illustrated assignment and two worksheets also opened from a sample course. Truncated copies and copies with inconsistent ZIP headers failed preview and remained downloadable byte for byte. The runs used browser engines on macOS. Native application builds, other operating systems and pixel matching against Office were outside these checks.

### Full-screen card

The [card reader](PREVIEW.md#work-on-one-card-in-full-screen) built with the production frontend and Rust server. The [browser checks](../tests/card-screen.mjs) passed on isolated data in Chromium, Firefox and WebKit. They covered full viewport bounds, navigation between cards, the independent details panel, photographs, a PDF, a text file, caret and selection in the editor, italic and undo, saving, the 320-pixel layout, remapping and refusal of the platform request. A separate check in each engine confirmed real document full screen, system exit, an existing full-screen document, an IME, physical keys on a Russian layout and previous bindings of `I` and `Z`. The [adapter tests](../tests/card-fullscreen.test.mjs) simulate delayed desktop transitions and missing resize events. The integrated JavaScript suite passed 235 tests.

Chromium with a reserved scrollbar gutter reproduced a 5.5 CSS pixel offset on macOS. The card and reader now anchor to the viewport origin. The regression keeps classic scrollbars in Chromium and checks all four bounds when entering, moving between materials and using the in-window fallback. The same geometry checks passed in Firefox and WebKit. A separate narrow-window regression caught the same offset before entering full screen. Matching the horizontal center to the viewport width fixed it. With an isolated library, 48 combined UI checks across three engines, eight languages and two widths (320 and 1280 CSS pixels) verified localized labels, the two view controls, the details preference and unchanged note text. The wider layout also checked hover hints.

The isolated macOS arm64 desktop build passed 299 library and 18 desktop tests, with two library and one desktop test ignored. An isolated macOS build also received Z and Escape in a focused native window. AppKit reported both full-screen transitions. The same card stayed open and the window dimensions and focus returned.

A second check on Apple silicon covered a rapid series of Z toggles, Escape, an already full-screen window, the system exit control, closing the card and the floating reference panel. In six scenarios the app completed seven native exits. The WebView regained keyboard input after each exit without a click. This was an isolated AppKit and Tauri test build with a disposable library. It did not use the installed app. [The adapter tests](../tests/card-fullscreen.test.mjs) also cover a resize arriving before the system finishes moving a window to a new Space.

### One-time folder import

The [folder import](FOLDER_IMPORT.md) checks used disposable libraries and the production web client embedded in the standalone server on macOS arm64. Chromium, Firefox and WebKit passed the [picker and upload scenario](../tests/folder-import.mjs). It covers choosing a directory, reviewing the map and files, excluding a branch while keeping a checked copy in another folder, cancellation, stopping and resuming, a concurrent rename, a lost response after commit, repeat import and a simulated flat picker. The server also rejected a capture credential, unexpected fields, oversized metadata, a stale generation and changed file contents.

Chromium copied a 128 MiB file and skipped a file one byte larger. A separate 13-file sample exposed one duplicate. The review fit at five viewport sizes from 320 to 1,280 px in all eight interface languages. These checks used Playwright file choosers.

A separate macOS arm64 check loaded the production client at `tauri://localhost` in a detached system WKWebView with a simulated desktop bridge. The picker delegate returned one synthetic directory URL. Web Crypto verified SHA-256, all six relative paths survived, and three accepted files reached their original subfolders. Cancelling the directory picker and choosing regular files restored multiple-file selection. This check bypassed the visible system dialog.

### Combined workflow

The [combined review](WORKING_SET.md) covers the ten library changes, [shortcut settings](https://github.com/kuderr/polka/pull/30) and [full-screen cards](https://github.com/kuderr/polka/pull/32). It includes a disposable demo, the cross-feature tests, integration decisions and remaining checks. The [website](https://github.com/kuderr/polka/pull/31) uses the combined UI for its examples.

### Search scope

The three engines also covered a selection spanning a project and a subfolder. Tagging into a narrower scope excluded hidden cards from bulk actions. Clearing the filter restored the original selection only if the visible selection was untouched.

The shared web client and server used disposable libraries on macOS arm64. Chromium, Firefox and WebKit passed the [search scope scenario](../tests/search-scope.mjs), including a live move to a subfolder, a delayed note, keyboard navigation after scrolling through 240 results, and a 360 px touch viewport. Chromium also ran the scope picker in all eight languages at 320, 360, 720 and 1,280 px. The composition test uses keyboard events, so a physical input method remains a separate check.

On 10,000 generated cards, the shelf and read-only MCP returned the same ordered IDs with pages of seven. A text query matched 40 cards. Adding a tag in a project found 20 in its branch and 10 directly in the project. An ancestor name plus decomposed `Café` matched 20 cards. The comparison used the default newest-first order.

### Resume for local files

The web client and standalone server ran on macOS arm64 with disposable profiles. Chromium, Firefox and WebKit restored page 2 of a two-page PDF at 125% from its card and from Resume. Checks covered restarting both the browser and server, keyboard focus, touch, attachment changes, missing responses, overlapping opens, unavailable history storage and clearing from another window. The PDF controls fit at 360 and 1,280 px in all eight languages.

The continuous reader tests used a 500-page PDF with mixed portrait and landscape pages. All three engines covered independent thumbnail scrolling, direct jumps, keyboard navigation, page changes during scrolling and switching between desktop and narrow layouts. Scrolling and zooming in the same frame preserved the reading position on page 213 after reopening. WebKit also kept the chosen zoom in 12 consecutive immediate-close trials. A single-page file hid the thumbnail controls. A damaged document kept the original download available and created no position.

In a separate Chromium run at 1,280 × 820, a test sampled the reader during 60 jumps through a 1,000-page document. The largest sample contained 11 mounted canvases across both columns. This measures the rendered window only. The reader still loads the original file into memory. An automated axe-core check found no violations in six reader states. Native screen reader and physical touch testing remain open.

Local WAV and WebM recordings reopened paused after a seek, pause or close during playback. Completed recordings returned to the beginning. An MP4 reopened paused after a restart. A damaged MP4 produced no saved position. The ZIP catalog, the original WAV and the library revision stayed unchanged during reading. At `read` access, MCP returned identical material metadata and study lists before and after reading, including Today. The server denied a progress change preview at that access level. Native desktop playback and other codecs remain unverified.

### Card menus

The [single-card menu](PREVIEW.md#save-a-complete-note-or-pass-its-identity-to-an-agent) is two rows shorter than the first grouped version. **Today** stays on row 3 for a link, 2 for a note and 1 for a pair. It takes two clicks including **…**. The trade-off is one more click for **Where it’s used** under **More actions** and **Share…** under **Copy and export**. Each takes three explicit clicks on a single card, the same as copying a source link or saving Markdown. A pair still offers all ten commands directly.

Playwright added a note, a link and another note in that order to a disposable library on macOS arm64. It opened **…** on the link, the first note, the link in a selected pair and the link found by title. The table compares `1e64aa8` → first grouping (`edd3274`) → current menu in Chromium with Russian labels and reduced motion. Height is the rendered menu height, rounded to the nearest CSS pixel. Times are medians of three runs from clicking **…** to clicking the command, excluding the resulting dialog or operation.

| Viewport | Target | Fully visible / total | Height | Today (ms) | Where used (ms) | Share (ms) |
| --- | --- | --- | --- | --- | --- | --- |
| 360 × 740 | Link | 14/16 → 11/11 → 9/9 | 495 → 413 → 345 | 89 → 88 → 86 | 73 → 72 → 137 | 71 → 71 → 136 |
| 360 × 740 | Note | 11/14 → 10/10 → 8/8 | 397 → 379 → 311 | 72 → 73 → 91 | 72 → 71 → 137 | 70 → 71 → 139 |
| 360 × 740 | Pair | 10/10 → 10/10 → 10/10 | 370 → 370 → 370 | 71 → 72 → 74 | — | 72 → 71 → 73 |
| 360 × 740 | Search | 14/14 → 10/10 → 8/8 | 506 → 379 → 311 | 73 → 70 → 71 | 71 → 71 → 104 | 73 → 71 → 103 |
| 1280 × 835 | Link | 16/16 → 11/11 → 9/9 | 574 → 413 → 345 | 72 → 71 → 72 | 73 → 72 → 105 | 74 → 72 → 105 |
| 1280 × 835 | Note | 14/14 → 10/10 → 8/8 | 506 → 379 → 311 | 72 → 72 → 72 | 73 → 72 → 106 | 90 → 71 → 106 |
| 1280 × 835 | Pair | 10/10 → 10/10 → 10/10 | 370 → 370 → 370 | 73 → 90 → 72 | — | 87 → 71 → 73 |
| 1280 × 835 | Search | 14/14 → 10/10 → 8/8 | 506 → 379 → 311 | 72 → 72 → 71 | 74 → 72 → 106 | 72 → 71 → 105 |

WebKit and Firefox each repeated the cases once and agreed on the visible counts. Each version had zero wrong activations across 210 choices, including compact Markdown on a pair, copying the source link, saving Markdown and adding to another list. The script targeted exact labels. These numbers measure browser automation. Human discovery time and error rates remain unmeasured.

On a short screen a context menu can shift under the pointer. Releasing the opening press used to activate the command at that position. The menu now ignores this release within three CSS pixels of the opening point. A separate click or dragging to another entry still works. In a follow-up run, all 36 secondary clicks across three engines left the menu open, including eight with an entry directly under the pointer. The regression test also dispatches the opening and release events in that order on hosts that normally show the menu after release.

After returning from an image to a long note, Chromium occasionally delivered an earlier scroll after the next menu opened. The menu now compares the scroll positions of the target and its ancestors. A late event at the opening offset leaves the menu open. A new scroll dismisses it. Both cases passed in all three engines. A separate Chromium loop returned from the image and opened the menu at 360 × 640 successfully 140 times.

The [card menu test](../tests/card-menu.mjs) reached the last command in all eight languages at 320 × 248 in each engine. Tests covered touch emulation, right-click, keyboard access, focused-card keys, remapped and disabled alternatives, Trash, disappearing cards and selection changes. Closing **Share…** or **Where it’s used** from an [open card](../tests/detail-context.mjs) preserved the note’s scroll position and returned focus to the menu button. Following a [board reference](../tests/sharing.mjs) closed both dialogs and selected the exact occurrence. The UI and MCP agreed on card IDs, Today order, moves and tags at the corresponding access levels. Export tests used a simulated clipboard and desktop calls. No physical phone, Windows app or native file picker was exercised for this change.

### [Browsing cards](PREVIEW.md#compare-images-on-the-shelf)

The production frontend and Rust web server built locally. The card tests ran in Chromium, Firefox and WebKit on isolated libraries. They covered opening from the keyboard, mouse and emulated touch, mixed notes and images in sorted results, details visibility, selection, editing and IME, clicking through to an original, retry, delayed decoding, deletion and return to a virtualized gallery. A replacement library reused the same numeric IDs and supplied a different full note and image. The test verified that the previous query, selection and media did not carry over.

The [board tests](PREVIEW.md#compare-pictures-on-a-board) checked multiple folders, selection, repeated references, direction and Focus filters, changes from another client and copying the current block ID for an agent. The original block, camera and selection survived browsing. The checks used a simulated clipboard. A physical phone and native screen reader were outside this run.

### Screenshot search

The local macOS arm64 desktop and server builds, 196 core tests, four native image tests, 12 desktop tests and Clippy passed. Apple Vision located all 56 generated English and Russian [word regions](SCREENSHOT_TEXT.md#measurements) and returned no words for the empty graph. Native tests also covered oversized originals, WebP, a concurrent edit and replacement during a read.

A hidden Tauri test window ran the built interface and the native recognition command in WKWebView. A one-off search located a Russian label in an EXIF-rotated JPEG. Shelf recognition stayed off until enabled and waited for simulated foreground visibility. Three PNGs and the JPEG exercised repeated matches, zoom, cross-folder search and clearing the index. The catalog and exported ZIP were unchanged after restart.

Chromium, Firefox and WebKit used an isolated server and a test bridge to check the shared Find shortcut from a board, cancellation, the 100-card limit, resize, trash and restore, switching libraries and clearing the index. A layout check across eight languages and 16 widths from 320 to 1,280 px covered matches, no matches and a failed read. The field and controls fit in all three engines.

The desktop executable in MCP mode returned the same search results and counts with recognition on or off, and denied access after revocation. These checks used scripted keys and did not launch the packaged desktop UI or test other operating systems.

### Smart collections

Chromium, Firefox and WebKit checked the first collection action in the sidebar and main menu. Cancel returned focus without saving a draft. The tests also covered the context menu, filtering the tree, removing the last collection and connecting to a server without filter support. The sidebar label, add button and menu item fit all eight languages in a 208-pixel sidebar and a 320-pixel mobile viewport.

The production web client and release-mode server ran against disposable libraries on macOS arm64. Chromium, Firefox and WebKit covered creating, renaming, editing, reopening and deleting device-local rules, live membership, midnight rollover, delayed responses, concurrent windows with and without Web Locks, storage denial and library replacement. Deleting a collection preserved cards, board references, study order and completion. Chromium also checked a live time zone change and list dates. The editor fit all eight languages at 320–1,048 CSS pixels.

The shelf and MCP returned the same IDs in newest-first order across pages. Rust checked exact date boundaries, both daylight saving transitions and a stored type change. MCP checks covered read-only access, invalid and stale requests, repeated calls and open and closed libraries. These checks used the web client and simulated touch input. Native desktop windows and physical phones remain untested for this feature.

With the server response held back, Chromium, Firefox and WebKit kept the focused card and scroll position on a virtual shelf after an unrelated save and two overlapping saves. Removing a required tag hid the affected card and closed the old selection menu. Reapplying the tag showed the card only after the server confirmed it. The checks also covered renaming the current collection, deleting another collection in a second tab and using Select all during a refresh. The shelf and MCP used the same start and end times for date rules.

### Search passages

Passage navigation was rechecked with a disposable server in Chromium, Firefox and WebKit after changing when Polka records the return point in a stack of dialogs.

A second Escape on the first frame back could clear a selection, only for the departing dialog to restore it. A regression dispatches the second key as soon as the result receives focus. It failed in all three engines before the fix and passed afterward. The selection stays cleared, the query is still open and the same result keeps its scroll position.

The production web build and standalone server passed on macOS arm64 with disposable libraries. Chromium, Firefox and WebKit covered a passage after 90 Markdown sections, keyboard and touch navigation at 1,280 and 360 px, reduced and ordinary motion, retry, and returning to a selection and scroll position among 210 results. Delayed responses could not move a newer card, revision or restored library. Copy and export preserved the original Markdown, including a 1 MiB export. These checks used browser clients and simulated desktop dialogs. They did not exercise an installed desktop build.

In a local Chromium comparison on the same 10,000 cards, both builds returned a 1,905,572-byte initial catalog with 100 partial notes. Each search returned 2,466 bytes of body matches and fetched no complete notes. Median time from input to visible results was 109 ms across seven runs per build. At 1,280 × 835, the word moved from 6,440 px below the viewport origin without a highlight to 419 px with a highlight. In all three engines, selecting and deselecting a result fetched no complete notes. Opening one by keyboard, mouse or touch fetched its body once.

With read-only MCP access, a version-checked `read_material` range reproduced the highlighted word after an emoji beyond the first body page. Tests covered the running and closed library, stale versions, mismatched library IDs and the same passage in the browser.

### Add search results to a board

The production frontend and server builds passed with disposable test libraries. Chromium, Firefox and WebKit exercised **Add to board** on a result, a selection and an open note. Tests covered keyboard and touch, duplicate board names in different folders, partial overlap, creating a board, exact **Show** targets, cancellation, scroll and focus. A second window changed the destination during placement. Other checks covered a local draft, Trash during a request, failed catalog refresh and retrying an interrupted undo. The layout check in Chromium exercised all eight interface languages from 320 to 1,280 px.

The library tests checked transactional placement, board history and stale versions. MCP tests covered permissions, previews, repeated requests and targeted undo with the library open and closed. A live browser and an authorized MCP client verified each other’s edits. This run used the web client. Native desktop builds and releases were outside its scope.

### Editable reference board

The production frontend and embedded Rust server were built locally on macOS arm64. All 236 core tests passed. Chromium, Firefox and WebKit passed the [viewing checks](../tests/reference.mjs) and [board editing checks](../tests/reference-board.mjs) against disposable libraries with the desktop bridge simulated. They covered locked viewing, pointer zoom and pan, dragging, cancellation, undo and redo, existing items, file selection, synthetic drop and paste, duplicate handling, empty boards, an active main window, a conflicting MCP edit, a library switch during upload and narrow controls in eight languages.

The same browsers passed board gesture, image, placement and synchronization tests. One parallel WebKit placement run failed the card text scroll assertion. The isolated rerun passed. This prototype did not exercise native drag and drop, the operating system clipboard or an installed desktop build. The native checks below predate editable reference boards.

The branch with PDF and video covers passed 244 core checks. In Chromium, WebKit and Firefox the [moving card check](../tests/file-posters.mjs) samples the rendered first page at the pointer while dragging and again after canceling. The card returns to its original position without changing the saved scene. All three engines also passed the placement, selection and editable panel checks together.

### Reference window

The [desktop reference window](REFERENCE.md) passed the production frontend, server and desktop builds on macOS arm64. An isolated Tauri probe used a real WKWebView with activation disabled and no visible pixels. The same native window survived an early hide and reveal, a resize and move, switching from an item to a board, browsing a member, native close and reopening. The probe checked the floating window level, frame and native alpha value while ordered out. Shutting down the panel left a separate capture placeholder open.

[Client checks](../tests/reference.mjs) in Chromium, Firefox and WebKit used a desktop bridge and temporary Rust servers. They covered folder paths, narrow layouts in eight languages, saved board geometry, a 24-cover limit, interrupted reads, changes from MCP, deletions, loss of access and switching libraries with overlapping IDs. A delayed image response verified that the fitted preview retained keyboard focus through zoom, cancellation and retry. A damaged original still allowed a return to the cached cover. The desktop executable also passed isolated stdio MCP reference and board image checks.

[Shortcut checks](../tests/shortcuts.mjs) in all three engines covered first use of `Alt+Shift+R`, conflicts with Polka commands, system reservations, an existing registration, a failed check, rejected registration, retry, remapping, explicit opt-out, reset and failed preference writes. Quick capture remained usable when the reference shortcut failed. The macOS arm64 desktop unit suite passed 18 tests with one installer test skipped. The [macOS checks](../src-tauri/src/reference/shortcut.rs) used synthetic shortcut dictionaries and simulated registration and release results.

A separate hidden macOS WKWebView loaded the bundled frontend and invoked the Tauri command on the main thread. The probe simulated a system reservation, another app's reservation and then a successful retry. It rejected a busy replacement without releasing the previous binding, then switched to a free key. The native shortcut plugin and Carbon calls were replaced with test doubles. The probe never activated its window or registered a real key. Separately, a read-only Carbon call verified the symbolic shortcut fields. All 70 supported physical key positions matched the macOS mapping in the locked plugin dependency. Browser tests also covered a saved custom key that became reserved before restart.

An additional macOS test used two processes and a disposable Ctrl+Option+Shift+F19 chord. The hidden Tauri window ran the actual [reference shortcut command](../src-tauri/src/reference/shortcut.rs). While the helper held an exclusive reservation the command reported the chord occupied. It reported the chord available after release and also while the helper held a shared registration. The real global shortcut plugin registered and immediately released the free test chord. No keypress was sent and the default binding was untouched. The frontend also rejected F21–F24 for global Mac commands before registration. A saved F24 remained intact and was accepted by the simulated Windows client.

In a separate macOS arm64 test build, two disposable applications exercised the [floating panel](../src-tauri/src/reference/panel.m) over a text editor. In a full-screen Space the picker accepted text. Escape returned control to the editor with its selection intact. A pinned board stayed above the editor at all three sampled screen points without taking focus. Hiding and showing it preserved the selection. The checks also covered the title-bar close button, minimum content size, position, resizing, reopening, an off-screen frame and the native tray action. The fixture invoked menu actions programmatically. It dispatched the default shortcut to the application handler and used a separate disposable registration for a synthetic key event. The standalone Rust run passed 290 library tests and 18 desktop tests, with one ignored in each suite.

Mixed-scale monitor recovery used simulated work areas. The [Windows WebView2 scenario](../tests/desktop.mjs), Linux window behavior, a physical shortcut and tray click, and real changes between displays still need target-system checks.

### Folder and board tabs

In a WebKit repeat, Enter reached the picker with an empty query and selected **All items**. The [tab test](../tests/place-tabs.mjs) now waits for autofocus, types into the focused field and verifies the query and selected option before pressing Enter. A separate trace showed the shelf moving 1,000 pixels before leaving its tab. The offset check now uses Enter to avoid the automatic scrolling step of a locator click. The test still exercises pointer navigation elsewhere and records full stacks for page errors. The exact cause of the dropped input remains unknown.

The revised scenario passed in Chromium, Firefox and WebKit. A WebKit stress run kept the same card selected at the same offset across 100 returns after inserting two or six cards each time. An earlier diagnostic run also caught non-finite coordinates in Playwright’s `expectHitTarget` listener. The final stress run had no page errors.

The [view shortcut check](../tests/shortcuts.mjs) presses Alt or Option with 1 through 4 in order. It reads the pressed button’s position from the rendered toolbar and checks the content for Shelf, Gallery, List and Board. The [binding tests](../tests/shortcut-registry.test.mjs) also cover custom number assignments.

Chromium, Firefox and WebKit passed the [numbered tab checks](../tests/shortcuts.mjs) with an isolated desktop bridge. They covered switching from a search, remembering its query, respecting custom bindings and leaving text input, composition, dialogs and shortcut recording alone. The [web tests](../tests/place-tabs.mjs) verified that the browser keeps its tab shortcuts. Chromium also checked 11 open tabs and the navigation hints at 320 pixels in all eight languages. These checks simulated desktop key events. Running the new [Windows WebView2 scenario](../tests/desktop.mjs) and testing OS key delivery on physical desktops remain separate checks.

The [tab workflow](TABS.md) was checked on macOS arm64 with disposable profiles. Chromium, Firefox and WebKit passed the picker, keyboard, touch, search, selection, scroll, camera, Focus, board links, undo, delayed requests, save failure, stale targets and access changes. An MCP client at `read` alternated between a folder search and a board without changing the library revision or window focus. The client also checked a removed board and revoked access.

The production frontend and server builds passed, along with 200 core tests. Chromium, Firefox and WebKit also verified notification actions after another tab opened, restoring an existing search or board after deletion, and recovering the active board from Trash. With a simulated desktop bridge, the same engines checked Ctrl+T in board search, Ctrl+W during an inline edit, the saved text, IME handling and shortcut recording.

Chromium also passed the shortcut, context menu, shelf, board, scroll, sidebar layout and Resume scenarios. The desktop build, 12 desktop tests and desktop Clippy passed before the navigation and shortcut fixes. One installer test was excluded.

A separate AppKit test sent synthetic key equivalents to the actual menu and verified one new, close and reopen command each. A hidden Tauri WKWebView exercised menu events, synthetic keyboard events and the final native close request with a simulated tray handler. The browser tests simulated Windows and Linux modifier mappings. Physical shortcuts in a foreground app, a live tray and native Windows and Linux behavior remain unverified.

During a library replacement immediately after closing a board tab, WebKit could report an undelivered resize. A local stress run on a small shelf saw two such errors in 70 switches before the fix and none in 120 after it. The shelf still measures synchronously. Its resize subscription starts on the next frame and is canceled if navigation continues. All three engines passed the tab, gallery, scroll and keyboard checks.

A separate case occurred when access was denied during the first measurement of a reopened board. The tab strip disappeared and an access warning changed the available height. WebKit reported two undelivered resizes in 90 attempts. Committing the warning and access change together before the canvas measures eliminated the error in 192 desktop repetitions and 80 more that switched from a phone viewport to desktop. The test verifies both the smaller canvas during denial and the recovered height with an empty tab history after access returns.

#### Switching two large boards

A local Chromium run alternated between two boards with 1,000 sticky notes each. After four warm-up switches, each path ran 20 times at 1,280 × 820 with reduced motion. Timing started at activation and ended on the second animation frame with a measurable destination node. The figures cover one machine and a local server. Heap measurements after garbage collection exclude native and GPU memory.

| Path | Median | 95th percentile | Warm JS heap | Final JS heap |
| --- | ---: | ---: | ---: | ---: |
| Project tree | 141.4 ms | 154.9 ms | 31.65 MiB | 35.34 MiB |
| Tab strip | 151.8 ms | 174.8 ms | 31.79 MiB | 35.65 MiB |
### Shortcut settings

The production frontend and standalone server passed with isolated libraries on macOS arm64. Chromium, Firefox and WebKit covered disclosure by keyboard and touch, opening two groups, changing and disabling shortcuts, conflicts, reset, persistence, keyboard layouts, IME input and a simulated native bridge. In the desktop simulation each of the 48 bindings remained available. Layout checks covered all eight interface languages at nine widths from 320 to 1,280 px in each engine.

All 194 core tests and the documentation check passed. Chromium also covered the shelf, language changes and focus during dialog transitions. System registration and physical touch devices were outside the scope of these settings checks. These preferences stay in the local client. They do not change library data or require a new MCP operation.

## Polka 1.6.0

The macOS arm64 checks used disposable libraries and test profiles. The production frontend, server and desktop builds passed. The test run covered 194 JavaScript tests, 290 Rust library tests, 12 desktop tests, and a separate Git round trip for unpacked exports. Both Clippy targets passed. The desktop suite leaves the public installer download check to release verification.

The npm and RustSec audits reported no known vulnerabilities in the locked dependencies. RustSec flagged four unmaintained crates (`ttf-parser`, `zbus_names`, `zvariant` and `zvariant_derive`).

The full client suite passed in Chromium, Firefox and WebKit. It used the real web server and a test bridge for desktop calls. Local website checks covered 19 widths per language in each engine, with eight languages and 144 localized videos.

### Desktop backups, sharing and board history

- **[Backups](BACKUPS.md).** The desktop worker set up a daily schedule with one day of retention in an isolated profile. A restart preserved a custom weekly schedule, seven days of retention, history and an explicit opt-out. The interface used the real Rust store with a test bridge for folder selection and desktop calls. It recovered a single note, replaced and rolled back the whole library, opened a different library's data read-only and recovered a board without changing the configured folder. A single-date deletion freed the predicted 4 KiB and kept a shared JPEG byte-for-byte intact. Removing the remaining protected dates required both confirmations. The original items and board survived restart.
- **Settings stability.** A delayed status request at desktop and phone widths kept the ZIP controls out of the loading state. They appeared alongside the local controls on success and remained accessible after an error. In Chromium, Firefox and WebKit, changing Daily to Weekly, recalculating, saving and cancelling kept the control positions and scroll offset unchanged. Tests covered 1, 7, 30 and 90 days, a 1,160 × 770 window, 360 px width, and a scrolled 565 px tall window. A separate run with normal motion delayed estimates and saves by 630 ms and compared eight rectangles in nine states.
- **Narrow windows.** With native scrollbars enabled, the settings sheet started its exit at the open edge and moved 8.2 px to the right halfway through the 150 ms animation. In Chromium, the collapsed storage estimate kept its height across five schedule and warning states at 21 content widths in eight languages.
- **[Sharing](EXCHANGE.md) and [board history](BOARD_HISTORY.md).** Import and undo, named points, variants, earlier text, restoring a block and whole-board recovery passed. Moving an imported board to another project, deleting the source folder and reopening the board preserved IDs, card links, wires and completion. A folder cycle was rejected. Two Git revisions of an unpacked export differed only in the changed card's JSON and both imported successfully.
- **Data safety.** A damaged attachment stopped the database update and left the original SQLite file unchanged. Protected ZIP recovery and a library round trip preserved item order, board references and study progress.

Ten synthetic versions of a library with 1,000 notes and attachments occupied 14.38 MiB on disk, compared with 135.10 MiB of full ZIP files. All ten states restored with the expected media, content, order, study marks and board. In a separate highly repetitive 100,000-note fixture, ten versions occupied 3.53 MiB versus 644.76 MiB of full ZIP files. A typical single-note edit added 48 KiB. One full restore including a rollback point took 5,202 ms. Reverting to the 100,001-card state passed. These sizes depend on the data and the filesystem.

### Browser extension and quick capture

- A real Chromium MV3 worker saved highlighted tabs, handled duplicates and protected links, tagged a batch, saved a quote and took a screenshot. Tests dispatched the actions and simulated the optional tabs grant. They checked the four command rows against the actual browser assignments, the results menu, reconnect and refusal to send to a changed destination. A test HTTPS endpoint covered granting and revoking site access.
- Separate macOS checks during development paired a desktop build with Chromium and tested keyboard capture, temporary tab access and immediate feedback. An instrumented quick capture window returned focus after saving and respected a subsequent window switch. The touch shortcut picker kept the same option under the pointer while scrolling.
- Linux device commands and Windows installation require tests on their target platforms.

## Polka 1.5.2

The [trial](https://github.com/kuderr/polka/actions/runs/53195076011) and [tagged release](https://github.com/kuderr/polka/actions/runs/53199287437) passed on `1b0337b`. The [public downloads](https://github.com/kuderr/polka/releases/tag/v1.5.2) matched all nine asset digests and the eight checksums. The source ZIP matched all 866 tracked files. The extension remained at 1.4.0.

- **Windows x64.** The installed and portable apps passed the Windows WebView2 checks, including quick capture and tray behavior.
- **macOS.** The Intel runner launched the app from the DMG. On Apple silicon the universal DMG passed image and ad hoc signature checks. Its executable passed the isolated stdio MCP test. A nonpersistent WKWebView on Apple silicon accepted simulated AppKit pan and magnification events, kept the pointer anchor and left page magnification at 1. Physical fingers on a trackpad and Gatekeeper after a browser download were not tested. The release is not notarized.
- **Linux x64.** The Debian package installed and launched under X11 with WebKitGTK. The Unix setup checks verified the packaged Linux and macOS binaries.
- **Web and storage.** The public server passed the board input and packaged web scenarios in Chromium, Firefox and WebKit. Switching between 1.5.1 and 1.5.2 with the same database and exchanging ZIPs both ways preserved 1,007 cards, order, study progress, tags, Trash, board references and media. The live [Pages deployment](https://github.com/kuderr/polka/actions/runs/53207114456) matched all 38 top-level files and passed navigation and download checks in eight languages.

The first tagged run hit a Firefox timeout in a motion assertion based on rounded CSS transforms. The rerun passed on the same commit. [PR #5](https://github.com/kuderr/polka/pull/5) subsequently checked the underlying zoom and initialized the camera fixture on the incoming page.

After the merge, [CI](https://github.com/kuderr/polka/actions/runs/53208750546) took 9 minutes 29 seconds and the [native trial](https://github.com/kuderr/polka/actions/runs/53208750549) took 25 minutes 30 seconds. A local rehearsal of the release checks matched all eight download checksums and all 867 source files to `71145a6` and rejected the previous release commit. The rehearsal produced no new release.

The macOS arm64 release candidate based on `5f85766` passed the production frontend, server and desktop builds, 189 JavaScript tests, 226 Rust library tests, 10 desktop tests, rustfmt and server Clippy with warnings denied. The opt-in installer download test was skipped. The desktop executable passed the isolated stdio MCP test. The server, transfer, browser extension, concurrent clients, capture, folder, keyboard and language checks also passed. npm and RustSec reported no known vulnerabilities in the locked dependencies. RustSec flagged four unmaintained transitive crates (`ttf-parser`, `zbus_names`, `zvariant` and `zvariant_derive`).

The full local client suite passed in Chromium, Firefox and WebKit. The [board input scenario](../tests/board-input.mjs) passed in Chromium, Firefox and WebKit. It covers two-axis scrolling, wheel and pinch events, drawing, note editing, camera persistence, snapping, reconnecting either endpoint, Focus, area erasure, cancellation, undo and a 360 px dark layout. With animations enabled, a separate local check verified off-center zoom in both views, all four snap points, cancellation on window blur, undo, redo and reload.

The local website passed in all three engines at 19 widths across eight languages. The [published measurements](#website-measurements) still describe the 1.5.1 build used for that test.

## Polka 1.5.1

The [trial](https://github.com/kuderr/polka/actions/runs/53170287612) and [release](https://github.com/kuderr/polka/actions/runs/53177871103) both passed on `0fff7e7`. The [public downloads](https://github.com/kuderr/polka/releases/tag/v1.5.1) matched the release notes, all nine GitHub asset digests and the eight entries in `SHA256SUMS.txt`. Anonymous downloads also passed verification. The source ZIP matched all 861 tracked files byte for byte. The extension ZIP matched the unchanged extension and its license.

- **Windows x64.** The installed and portable programs launched on Windows Server 2025. The WebView2 checks covered quick capture, closing to the tray, restoring the window, folder selection, board navigation and an unsaved draft while setup attempted to start. The Windows builds are unsigned.
- **macOS.** The Intel runner launched the app from the DMG and tested its embedded server in WebKit. On Apple silicon, the downloaded DMG passed image verification, a strict signature check and inspection of both CPU architectures. The app ran in MCP mode with a disposable library. The graphical launch on Apple silicon and Gatekeeper behavior after download remain untested. The Mac app is ad hoc signed and has no Apple notarization.
- **Linux x64.** The Debian package installed on Ubuntu 24.04. The X11 test opened WebKitGTK, saved a note and verified the library through the API. The Linux device CLI tests covered two devices, access revocation and restart.
- **Web.** The full client suite passed in Chromium, Firefox and WebKit on macOS and Linux. The published universal server also passed isolated transfer, login, interrupted save, board and cover resolution checks on Apple silicon.

All four combinations of the released 1.5.0 and 1.5.1 clients and servers opened a cover, found a term beyond the excerpt and displayed the full saved note in Chromium. Moving between two emulated screens at 1× and 2× without resizing the window upgraded the grid image from 350 to 700 pixels. A late small image could not replace the full one. A narrow list thumbnail still fit the smaller rendition at 2×.

The GitHub runner's separate 100,000-card load test took 699 ms to the first card in the trial and 792 ms on the tag, compared with 711 ms for 1.5.0. Five single-note deltas totaled 1,937 bytes in all three runs. This profile disables covers and reduces motion. The different times for the same source illustrate why the [performance comparison](PERFORMANCE.md) uses repeated measurements on a single computer.

### Website measurements

On 1 January 2027 the published universal 1.5.1 server ran on an Apple M4 Pro with 24 GiB of memory and macOS 26.7.3 arm64. Chromium 161.0.8219.4 used a 1,250 × 840 viewport at 1×. The [measurement file](../site/measurements.json) records the release commit, ZIP and binary digests, 15 shelf runs, 15 separate archive runs and five scroll runs.

The tables give medians in milliseconds over five trials per size. Each short card had a local JPEG. Previews and animations were on. The server and browser were already running. The three opening times start at navigation. The visible cover measurement includes decoding all nine images in view plus two frames. The first query uses a fresh page. The repeat and paste columns use five samples per trial.

| Cards | First card | Visible covers | Fade complete | First search | Repeat | Paste |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10,000 | 109.8 | 148.6 | 351.3 | 50.0 | 33.1 | 50.0 |
| 50,000 | 140.8 | 185.7 | 382.4 | 99.6 | 49.3 | 50.5 |
| 100,000 | 202.5 | 243.1 | 446.6 | 133.3 | 65.7 | 50.0 |

On the 100,000-card shelf, the browser received 1.54 MB of covers from navigation through four seconds of scrolling at 3,000 CSS pixels per second and a 220 ms wait. The median physical footprints at that point were 35 MiB for the server, 220 MiB for the largest renderer and 396 MiB for Chromium’s GPU process. See the [transfer and memory comparison](PERFORMANCE.md#transfer-and-memory) for longer runs and high-density displays.

The separate ZIP test started without attachments and added five pasted notes, 2,010 concurrent writes and 200 extension cards. Each restore used a fresh profile and verified the cards, order and folders.

| Cards in ZIP | Download | Restore |
| ---: | ---: | ---: |
| 12,215 | 40.7 | 139.2 |
| 52,215 | 166.1 | 603.2 |
| 102,215 | 330.8 | 1,180.3 |

The local website passed Chromium, Firefox and WebKit in all eight languages at 19 widths. An intermittent WebKit error, “The provided value is non-finite”, recurred on the Spanish feature page. The captured stack points to Playwright’s click check in `expectHitTarget`. The triggering event remains unknown. The same pages passed on a full rerun.

### Candidate checks

On 1 January 2027 the macOS ARM64 worktree based on `b158432` passed the production frontend, server and desktop builds, 189 JavaScript tests, 226 Rust library tests, 10 desktop tests, rustfmt and server Clippy with warnings denied. The manual network download test remained ignored. npm and RustSec audits found no known vulnerabilities after the zbus update. RustSec flagged four unmaintained transitive crates, `ttf-parser`, `zbus_names`, `zvariant` and `zvariant_derive`.

All four combinations of 1.5.0 and candidate web client and server code opened a cover and found a match at the end of a long note in Chromium. The complete note matched the saved text. Chromium, Firefox and WebKit checked compact tiles, resizing, high-density screens, gallery and detail. The server checks compared the decompressed bytes with the original catalog and covered local access, forwarded ports, gzip, Zstandard, uncompressed clients, unauthorized requests, deletion and incremental changes.

The [candidate report](https://github.com/kuderr/polka/blob/v1.5.1/docs/PERFORMANCE.md) records the measurements taken before packaging. The test libraries contained generated content only.

[CI on the merge commit](https://github.com/kuderr/polka/actions/runs/53168036551/attempts/1) timed out waiting for focus to return to Add in Chromium. With reduced motion, opening Add from a closing Settings panel and closing both before the first deferred focus callback let Settings reclaim focus. Holding the callbacks in order reproduced the failure. A replaced panel now ignores that callback. The regression scenario passed in Chromium, WebKit and Firefox, along with 32 Chromium cycles at 4× CPU slowdown and 128 ms timer delay.

## Polka 1.5.0

The [release workflow](https://github.com/kuderr/polka/actions/runs/53137293915) published [Polka 1.5.0](https://github.com/kuderr/polka/releases/tag/v1.5.0) from `728f511`. The downloaded packages matched the published checksums.

### Landing page measurements

On 1 January 2027, five rounds of [the load test](https://github.com/kuderr/polka/blob/v1.5.0/tests/benchmark.mjs) used the published macOS server on an Apple M4 Pro with 24 GiB of RAM, macOS 26.7.3 arm64 and Chromium 161.0.8219.4 at 1,250 × 840. Each round tested 10,000, 50,000 and 100,000 synthetic cards in order, with previews off and reduced motion on. The [15 samples](https://github.com/kuderr/polka/blob/b15843216c1e41f718df0d42f8deca8d7f7fc3ba/site/measurements.json) include the server binary checksum. The earlier Windows results used different hardware and cannot establish a speed change between releases.

All times below are medians in milliseconds. The browser and server were already running. Opening starts at navigation. Each UI measurement ends two frames after the first card, search result or pasted note appears. Within each run, the test takes the median of six searches and the median of five pastes.

| Initial cards | First card | Search | Paste | Cards in ZIP | ZIP download | ZIP restore |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10,000 | 103.0 | 33.3 | 49.9 | 12,215 | 41.2 | 133.5 |
| 50,000 | 152.1 | 50.1 | 49.7 | 52,215 | 158.8 | 560.0 |
| 100,000 | 183.7 | 49.7 | 49.6 | 102,215 | 327.7 | 1,114.6 |

Before each ZIP download, the test added five notes, 2,010 cards from concurrent writers and 200 from the extension. It restored the archive without attachments into an empty library and verified every card, its position and the folders.

### Pre-release checks

On 1 January 2027, a separate macOS ARM64 checkout of PR #1 with the phone menu test and 1.5.0 version changes passed the frontend build, standalone server build, 189 JavaScript tests, 222 Rust library tests and 10 desktop unit tests. The manual network download test remained ignored. The local server, live clients, capture, extension, folder UI and MCP suites passed. Device CLI requires Linux.

[CI on 738c14c](https://github.com/kuderr/polka/actions/runs/53039059622) passed board links but timed out opening the Markdown command in Chromium after resizing to 360 pixels. Nine local repeats and 35 isolated resize cycles did not reproduce that failure. The phone copy test now uses the visible actions button. Desktop coverage retains right-click, and both export suites record error stacks. Copy, export, board links, incoming links and folder/list Trash passed in Chromium, Firefox and WebKit on the candidate. The earlier CI failure's exact cause remains unconfirmed.

The [first trial on main](https://github.com/kuderr/polka/actions/runs/53120016252) exposed a quick-capture timeout after choosing a tag. A regression test reproduced the picker taking focus back from the URL field during delayed dismissal. Preserving the newer focus passed the capture scenario in Chromium, Firefox and WebKit on macOS, along with all 189 core tests. The desktop bridge in this scenario is simulated.

Windows ran both NSIS probes after separating the PowerShell switch name from the uninstaller path. The WebView2 test also requires an explicit pass for preserving an unsaved draft while setup runs. The trial missed that scenario, so the isolated Windows launcher now passes those settings through a Node environment file.

Firefox also lost focus after restoring the last study list in Trash. An early animation frame reproduced the loss. Focus restoration now runs in the surviving shelf after React commits the updated rows. The early-frame case and 288 Trash layout cases passed in Firefox. Folder, study list and board recovery and removal passed in Chromium, Firefox and WebKit.

The local Chromium site test passed for all eight languages. These checks do not establish native installation or publication. See [GitHub Actions](https://github.com/kuderr/polka/actions/workflows/release.yml) for the corresponding package builds.

## Development after 1.4.0

Local verification on 31 December 2026 used macOS ARM64 (Apple M4 Pro), commit `6bc8804` plus the block-local incoming-link changes. Development builds still carry version 1.4.0. That version string does not identify the published build. No release, merge, installation over the user's app or website deployment was performed.

The [development preview](PREVIEW.md) describes tags, recovery, full Markdown export, board search, directions, board links and expanded MCP access. Libraries use schema 4 and transfer format 4. Back up before migrating and use compatible clients on every device; the published 1.4.0 client cannot receive these libraries. See [transfer compatibility](FOLDERS.md#before-you-transfer-a-library).

### Build and data checks

The frontend and TypeScript build passed, followed by an optimized standalone server with embedded assets. All 222 Rust library tests and 189 JavaScript core tests passed. Desktop unit tests passed 10 cases; the manual network test that downloads a published package remained ignored. Desktop and server Clippy passed with `-D warnings`; Prettier, Rust formatting and `git diff --check` passed. Vite retained warnings about the main chunk size and a module directive.

The server integration scenario passed scoped-key, concurrent-save, file round-trip, restart, corrupt-archive and restore checks. The Linux-only Device CLI scenario was skipped on macOS. An authorized local archive was restored into an isolated profile, compared field by field, exported and restored again. Every attachment's length and SHA-256 matched. Real covers decoded in Chromium, Firefox and WebKit with external requests blocked. The original archive remained unchanged; no screenshots of personal content were saved.

### Browser and integration checks

The final frozen QA17 matrix ran all 68 distinct argument vectors in Chromium, Firefox and WebKit: 204 jobs, with 199 passed, zero failed and five expected skips. No jobs were cancelled or left unrun. Source/test inputs and the optimized server binary remained unchanged throughout the run. The skips were three Linux-only Device CLI invocations on macOS and two extension invocations outside Chromium.

The preceding incoming-link matrix had 197 passes, two failures and five skips. WebKit's complete Markdown export and copy scenarios each recorded a page error, `The provided value is non-finite`, and failed their empty-error assertions; the original logs did not retain a stack. Both scenarios passed one targeted WebKit repeat with an added stack-error listener, the final targeted batch and the final complete matrix. Their cause remains unknown; successful repeats do not establish a fix.

An earlier complete matrix also had 197 passes, two failures and five skips. Its Chromium dropdown-to-folder-dialog focus failure was reproduced and fixed by retaining the menu trigger before its focused item unmounts and passing that origin into the folder dialog. A subsequent targeted batch passed 21 of 21 jobs: motion surfaces, cancelled-dialog safety, sidebar context, detail context, folder view, folder/list Trash and board links in all three engines. It also checked direct pointer/touch selection on a 180-block spatial preview at desktop and phone widths, with negative coordinates, saved covers and contained dialog layout. Those scenarios passed in the latest complete matrix. The earlier Firefox Trash focus failure did not recur, but its cause remains unknown. Its strict assertion now records focus attempts, DOM state and recent focus events on failure; no speculative application fix was added.

An earlier complete matrix also had 197 passes and two failures. Those failures were diagnosed and fixed: WebKit incorrectly accepted `body` as a dialog focus-return target, and the delayed tag-filter close could blur a newly opened search and dismiss its suggestion. WebKit passed the complete card-layout scenario after rebuilding; a controlled delayed-focus Chromium scenario preserved the input and suggestions through the callback. Both scenarios passed in the latest full matrix. The Firefox Trash failure still needs an established cause.

The rebuilt candidate passed 15 of 15 targeted jobs for incoming links, board links, folder/list Trash, complete Markdown export and copy in all three engines. Review had identified focused-badge removal during a same-board refresh and missing count retry. The focus regression was reproduced against the previous build; keeping the same-board snapshot mounted and retrying failed counts through source-list actions fixed both checks.

Incoming-link checks cover an exact count of 125 sources, three filtered pages, board-wide links, removed anchors, keyboard, pointer, ink and touch controls, Focus/direction inertness, navigation and Back, stale revision/board cancellation, refresh focus, count retry and unchanged scenes, versions and camera. A separate generated-data Chromium pass captured desktop/light and 360-pixel/dark indicators and source dialogs; visual inspection found no dialog overflow or overlap with direction badges. No personal content or host clipboard was used.

A preceding targeted batch passed all 24 jobs: motion surfaces, cancelled-dialog safety, long notes, board directions, board links, incoming links, full Markdown copy and detail context in all three engines. Interactive dialog, popover and menu layers close immediately; entrance effects, shelf movement and board camera motion remain. Closed-dialog activation, consecutive Escape handling, loading-to-detail focus return and asynchronous board-arrival focus have regression checks. Browser automation uses generated profiles and an in-memory clipboard.

The matrix includes tags and Trash across eight languages, both themes and narrow/wide layouts, plus complete long-note search/export, capture, recovery, sharing, shortcuts and boards. Earlier overview-focus, narrow-sidebar and close-search failures did not recur in the latest complete run; their original causes were not established. Successful repeats alone do not explain earlier failures.

MCP scenarios passed with the library owner running and stopped: complete reads, all five permission levels, live access changes, dry runs, retry receipts, generation/version checks, atomic entity and board edits, history, recovery and PNG rendering. Full access exposes 36 tools; the published 1.4.0 release has ten. A real Chromium Manifest V3 extension worker passed page and batch capture with optional tags, quotes, screenshots, reconnect and stale-destination checks. The optional tabs permission grant was simulated.

### Native app and local website

An earlier isolated release-mode ARM64 app with a separate bundle identifier was built, ad hoc signed, verified with strict code signing and actually launched on a temporary profile. Its embedded web client passed a WebKit smoke test for tags, a board and ZIP export. That app predates the final motion and focus changes; a new native candidate remains to be verified. This is not native window-input, tray or system-dialog automation. The app is not notarized.

Documentation checks passed for 33 files, 731 references, eight languages and 144 videos. The local website passed Chromium, Firefox and WebKit checks in all eight languages at 19 widths each. An additional 120 browser/language/width combinations checked the development disclosure, version labels, keyboard, layout and no-JavaScript fallback. A separate synthetic walkthrough recorded nine screenshots and a silent video of Focus navigation, local cover previews, incoming links, reciprocal arrows, tag color and complete Markdown copy. Its source and binary hashes stayed unchanged; it used built-in covers, blocked external requests and an in-memory clipboard. These local artifacts are not published test data. Release download links, existing tours and published timing data were preserved. These pages have not been deployed.

### Matched local timing

A locally built 1.4.0 reference at `8990d6f5` and the earlier QA16 optimized candidate opened identical generated libraries in ten alternating AB/BA pairs per size. The machine was an Apple M4 Pro with 24 GiB RAM, macOS ARM64, Node 25.6.1 and Chromium 161.0.8219.4. No other automated browser suite ran during this comparison. Each version's private copy was migrated before timing; previews were off. Opening runs from navigation to the first visible card and two animation frames, with the server and browser already running. These cases contain no tags, long-note fixtures, covers or boards.

| Materials | Reference median / p95, ms | Candidate median / p95, ms | Candidate faster in paired runs |
| ---: | ---: | ---: | ---: |
| 10,000 | 99.02 / 136.85 | 97.13 / 100.31 | 8/10 |
| 50,000 | 144.32 / 147.45 | 143.58 / 183.98 | 7/10 |
| 100,000 | 235.30 / 246.04 | 167.45 / 169.11 | 10/10 |

With ten samples, nearest-rank p95 is the maximum. The 50,000-card candidate had a slower maximum despite a similar median. At 100,000 cards, repeated search medians were 49.95 and 49.94 ms, and paste medians were 49.92 and 49.84 ms. Each client mounted 63 cards; the initial decoded response fell from 53,055,890 to 37,256,176 bytes. An earlier 20-pair run overlapped other UI checks and is not the source of this table. These are local comparisons, not a cross-platform speed guarantee. Published website measurements remain unchanged.

### Remaining checks

- Establish the causes of the earlier WebKit non-finite page errors in complete Markdown export/copy and Firefox Trash focus-return timeout. Neither recurred in the final complete matrix; retain failed logs and diagnostics rather than treating successful repeats as a fix.
- Run the current candidate on disposable native Windows and Linux desktops. Windows upgrade/NSIS, WebView2, tray, NTFS locks and Linux Device CLI are not covered by this macOS session. Historical results below apply to the identified older builds only.
- Check real native save/folder dialogs, system shortcuts and clipboard flows, Intel macOS, downloaded-app Gatekeeper behavior and assistive technology separately. Browser tests mock the clipboard and several native commands.
- Measure tag-heavy, long-note, cover-heavy and large-board performance on the final candidate separately. Keep the local timing table separate from the published website measurements.

## Website after 1.4.0

The [Pages deployment](https://github.com/kuderr/polka/actions/runs/52848757387) for `e99ddf8` includes nine 60 fps tours per language, three on the home page. Each tour has H.264 and VP9 versions. The storage diagram includes hosting on Linux. The desktop downloads still point to the tagged release.

## Version 1.4

### Published builds

The [trial run](https://github.com/kuderr/polka/actions/runs/52830169702), [CI](https://github.com/kuderr/polka/actions/runs/52830169659) and [tagged release](https://github.com/kuderr/polka/actions/runs/52834192246) passed for [v1.4.0](https://github.com/kuderr/polka/releases/tag/v1.4.0). Linux CI ran 75 Rust tests. The Windows runner launched the app in WebView2, checked quick capture and tray restore and exercised the installer. The macOS runner checked the DMG and signature and launched the app and its WebKit client. A Debian 12 environment installed the DEB and ran the WebKitGTK app under X11. The Windows binaries are unsigned. The Mac app has an ad hoc signature and lacks notarization.

The nine public downloads matched the release metadata and SHA-256 manifest. The source archive matched all 621 tracked files in the tagged commit. The extension and server archives contained 19 and seven files respectively.

### Local release checks on Windows x64

The release candidate passed 74 Rust tests and 93 JavaScript unit tests. A clean install of the staged source reproduced the web assets. TypeScript, Prettier, Rust formatting and Clippy passed. The Windows build produced the portable app and the NSIS installer. The packaged executable passed MCP tests, and an isolated preview launched with its own WebView2 profile. The full desktop test, including tray, quick capture and the folder picker, runs on a disposable Windows runner.

- **Interface.** All 33 client scenarios passed in each of Chromium, Firefox and WebKit, including targeted reruns after fixes. The card tests checked the stationary header and footer, aligned actions, keyboard and wheel in light and dark themes at 320, 390, 760, 1,140 and 1,440 pixels. The navigation tests compared the header and title across four views at 390, 1,024, 1,440 and 2,560 pixels. They covered tree resizing, saved state, scroll locking and returning to a virtualized row.
- **Keyboard and accessibility.** Tab skipped dimmed blocks and focus returned after closing cards and menus. In 64 Chromium scans with axe-core 4.14.1 across two widths and both themes, 50 returned no violations. The other 14 flagged open menus and panels for landmarks, document headings or focusable elements under `aria-hidden`. Manual assistive technology testing remains open.
- **Data.** The server, two clients, browser extension, MCP and concurrent writes ran against temporary profiles. Restore tests covered older archives, a ZIP from 1.3, a 1.4 round trip, ordering, attachments and 100,000 generated cards. A 1.3 reader skips the optional board completion marks. Upgrade receiving clients before restoring or syncing.
- **SQLite.** In five paired rounds with 100,000 synthetic links, a sparse recursive folder query through MCP took a median 9.05 ms with the covering index and 46.69 ms with the old index. The index used 1.06 MiB more space. On shuffled URL inserts, raising the writer cache target from 2 to 4 MiB reduced SQLite page writes from 66,581 to 19,698 and used about 2.1 MiB more cache. Ordered inserts changed little. Restore timings varied under load, so these results do not establish a wall-clock speedup.
- **Installers.** The shell installer ran in a Debian 12 guest. Windows PowerShell 5.1 and PowerShell 7 ran the PowerShell installer. Tests used the published 1.3 server archive and temporary directories, checked repeat installation and preserved existing Codex entries. Offline fixtures exercise checksum failures. In a Debian 12 virtual machine with systemd, the Linux service started, served a test library, survived a restart of the user manager and was removed without losing the test note. Conflicts with a busy port, an open library and an unrelated unit were rejected. These tests used a local archive with the actual Linux server. In a separate isolated Debian guest, a real OpenSSH session and local port forwarding opened a test note. After enabling lingering, the service stayed up following the last logout. Disabling lingering restored shutdown on logout. A separate boot reproduced the user unit and linger setting and started the service before any SSH login. These checks used loopback networking and a local archive.
- **Website at the 1.4.0 tag.** The eight localized editions each included nine GIFs recorded with the built-in demo, including three on the landing page. Settings scenes use a simulated desktop bridge. Chromium, Firefox and WebKit passed the website checks in all eight languages at 19 widths per language. The tests cover the three landing page tours, nine feature tours, nine copyable server commands and static fallbacks without JavaScript. Tests covered pause, replay, zoom, reduced motion, keyboard focus on the folder and opening and closing the eight disclosure panels.
- **Dependencies.** npm and RustSec audits found no known vulnerabilities in the locked dependencies. RustSec still lists three unmaintained transitive Linux dependencies (`zbus_names`, `zvariant` and `zvariant_derive`).

### Local timing

Each of five rounds opened 10,000, 50,000 and 100,000 generated cards in sequence on Windows 11 x64 (Core i7-13700K, 32 GiB, Chromium 161.0.8219.4). The browser and server were already running. Previews were off and reduced motion was on. These are medians in milliseconds. Opening includes the initial transfer and two animation frames. Search and paste measure the delay through rendering. Restore uses a ZIP without attachments.

| Cards | First card | Search | Paste | ZIP restore |
| ---: | ---: | ---: | ---: | ---: |
| 10,000 | 302.3 | 24.4 | 54.6 | 214.1 |
| 50,000 | 368.7 | 30.2 | 54.5 | 782.4 |
| 100,000 | 523.2 | 42.4 | 66.3 | 1,714.9 |

The [1.4.0 chart data](https://github.com/kuderr/polka/blob/v1.4.0/site/measurements.json) records all 15 opening, search and paste measurements from [the load test](https://github.com/kuderr/polka/blob/v1.4.0/tests/benchmark.mjs). Timings vary with other activity on the machine.

In the 1.4.0 web build, the initial library request runs alongside UI loading. In five alternating pairs at 10,000 cards the median fell from 350 ms to 309 ms. The new build was faster in four pairs. With the library already open, 24 switches between two folders of 5,000 cards took a median 30.4 ms from click through two frames (p95 34.1 ms). No server requests were made during these switches.

For a matched comparison, the same Windows machine alternated the public 1.3.0 server and the local 1.4.0 release build five times at each library size. At 10,000 cards, median opening time went from 328.7 to 289.3 ms. At 100,000 it went from 609.1 to 507.6 ms. The 1.4 build opened faster in each of the ten pairs. Search and paste at 100,000 were within one millisecond of 1.3. ZIP restore at 100,000 took 1,443.9 and 1,467.6 ms respectively.

GitHub runner times varied more. The [1.3.0 reference](https://github.com/kuderr/polka/actions/runs/52805298978) opened 100,000 cards in 678.4 ms. The 1.4.0 tagged build measured 644.7 ms. The trial measured 776.1 ms and the separate CI run on the same commit measured 1,044.4 ms. Those runs were on different machines. The 1.4.0 website reported the local five-round medians above.

## Version 1.3

### GitHub builds

[Polka 1.3.0](https://github.com/kuderr/polka/releases/tag/v1.3.0) passed the [release workflow](https://github.com/kuderr/polka/actions/runs/52805298978) on Windows, Debian and macOS. After publication, we downloaded all nine assets and checked the SHA-256 manifest, the embedded extension against its ZIP, and all 397 source files against [the tag](https://github.com/kuderr/polka/tree/v1.3.0). A clean build from the published source ZIP produced an identical web client. Its JavaScript, documentation and website tests passed. The Linux CI runner passed 61 Rust tests, including a Unix-only test that rejects a symbolic link in place of a shared file.

- **Windows x64.** Tests covered the portable application in WebView2, installation and launch, the standalone server and MCP. WebView2 verified the light and dark native frame preferences and quick capture. The native folder picker test created the first snapshot, checked attachments and disconnected the folder. The 100,000-card scroll test also passed with installed copies of Chrome and Edge using disposable profiles. The binaries are unsigned.
- **macOS on Intel.** The runner mounted the DMG, checked the ad hoc signature and launched the app with a disposable profile. It also checked MCP and the WebKit client. Both the app and server contain Intel and Apple Silicon code. We did not test a launch on Apple Silicon, Gatekeeper after a browser download or an iCloud account. The application is not notarized.
- **Linux x64.** The release workflow installed the DEB and saved a note in WebKitGTK. A Debian 12 guest under QEMU also ran the desktop and extension scenarios listed below. A separate WebKitGTK test checked System, Light and Dark in the settings window and the inherited theme in Quick capture.
- **[GitHub Pages](https://github.com/kuderr/polka/actions/runs/52809970120).** The 104 deployed files matched the repository. Browser tests covered the automatic entry page, all eight languages and the download links. In a local Chromium run at 390 and 1,440 pixels wide, the Russian page initially transferred about 730 kB. Playing the folder animation fetched 31 additional frames, or seven with data saving enabled. Reduced motion required no extra frames. A clean CI runner checked the public site in Chromium. On the local Windows computer, antivirus software injected a script into the public page. The 22-second video loads only on request.

### Local checks

On Windows x64 with Node.js 24 and Rust 1.101.0, 36 JavaScript unit tests and 60 Rust tests passed. Formatting and Clippy checks covered the full build and the standalone server. The Windows build produced a portable EXE and an NSIS installer.

A local `npm audit` and `cargo audit` reported no known vulnerabilities in the locked dependencies. RustSec flagged three unmaintained transitive crates (`zbus_names`, `zvariant` and `zvariant_derive`) in the Linux desktop plugins’ zbus 5 dependency tree. Polka does not override those plugins’ version requirements.

#### Interface and accessibility

- A separate test loads a clean Vite development server in Chromium, Firefox and WebKit. It checks automatic English selection and switching between all eight languages. Production builds load seven translated dictionaries as separate chunks.
- Tests in all eight languages covered automatic language selection on first launch, manual selection, sign-in, the shelf, the editor, settings and quick capture. Switching languages preserved the open draft, user-defined titles and library contents.
- The theme tests checked the first paint before React loaded, changes to the OS color scheme, a saved preference after reload, updates across two windows and translated labels at 320 pixels. The board test measured text and connector contrast, compared the on-screen colors with an exported PNG in both themes and confirmed that switching themes did not change saved boards.
- Chromium, Firefox and WebKit tests covered assigning and resetting shortcuts, key conflicts, alternate keyboard layouts, IME input, tab switching, board commands and saving from the editor. A separate test simulated the operating system rejecting a new shortcut.
- The four scenarios in `npm run test:context` exercise right-click and `Shift+F10` on the shelf, in the navigation tree, on the board and in the card dialog. They cover multi-selection, restoring items from Trash, pasting, focus after closing a menu, editing sticky notes, working with connectors, keyboard controls and link handling. The search field’s spacing and vertical alignment were measured at nine widths from 320 to 1,250 pixels.
- In all three engines, a regression test types a search and moves to the result before the next browser paint. The first card retains focus. Reopening search selects the query, and clearing the sidebar filter returns focus to the filter button on desktop and mobile.
- In the same three browser engines, tests checked the order of items copied as Markdown, study list progress and navigation to a source card, its list step and its position on a board. With a folder of 2,003 cards, tests covered scrolling to both ends at four window sizes, switching between grid and list, undoing an off-screen move, selecting a range, reordering by keyboard and reopening the folder. Scroll position restoration after a Firefox reload was improved.
- A [100,000-card scroll test](../tests/scroll-large.mjs) checked the visible card at the start, middle and end of a single column of large cards, using hit testing at 480 and 620 pixels wide. It also checked keyboard focus after Home and End and the visible item when switching between grid and list. The shelf renders a small window of cards and keeps the full catalog available to search. Above the safe layout height, only the space between the first and last windows is scaled.
- In a 1,280 × 800 Chromium viewport, 100,000 cards required 68 mounted cards in grid view and 59 in list view. In a separate run with covers on every card, all three browsers initially requested 16 thumbnails for 12 visible cards. After jumps and scrolling, checks matched the displayed image bytes against the expected cover hashes. No second full catalog was requested. In Chromium, extreme wheel jumps sometimes showed an empty frame. The same issue reproduced on a static copy of the page without JavaScript.
- Rapid zoom changes on a board exposed a timing issue in Chrome on Windows. A hidden card could become visible before the browser delivered a batch of `IntersectionObserver` entries. After the fix, every board image loaded on 30 consecutive opens. The board test reproduces the same notification order.
- Automated axe-core scans found no violations across 49 app states and 32 website variants. The checks did not include a full screen reader review.

#### Website

- Tests covered 19 viewport sizes per language across Chromium, Firefox and WebKit, for 456 combinations. Product screenshots use the demo library. Browser tests covered system language selection, manual preference, explicit language links and unavailable storage. Screenshots of MCP settings opened in each language and returned keyboard focus to the link.
- The 22-second silent tour uses a recording of the built-in demo. Playback starts on request. Closing the dialog stops playback and returns keyboard focus to the play link. The folder itself replays its animation on activation. The six additional keyboard shortcuts and screenshot links are available without JavaScript. Tests covered keyboard scrolling and closing a screenshot on a landscape phone. A simulated decoder failure switched from MP4 to WebM, then to a pair of download links when both failed.
- Checks covered the built-in guides to installation, sync, ZIP backups and agent setup. The library size comparison and storage diagram work with the keyboard and with JavaScript disabled. An automated test checks that the landing page has no direct links to Markdown files and compares its displayed values with a separate file of raw measurements.

#### MCP clients

- The desktop app uses its own executable path for MCP. Only an explicit data directory override includes `POLKA_DATA` in the generated connection. Choosing a sync folder does not add this variable.
- For nine clients, tests covered selecting a client, copying commands, configurations and prompts, and selecting text manually when clipboard access was denied. The output contained no connection keys. New commands allow reading and adding items by default. Tests verified that libraries with earlier restrictions still require explicit opt-in and that switching clients preserves permissions.
- Registration commands ran in PowerShell with clean profiles for Codex, Claude Code, Gemini CLI, Copilot CLI, VS Code and OpenCode. Checks covered saved paths with spaces and Cyrillic characters, `POLKA_DATA`, `--mcp` and `--read-only`. Commands for npm wrapper scripts quote the `'--'` separator. Argument tests passed in Windows PowerShell 5.1 and PowerShell 7.
- Codex discovered ten tools in an isolated library. OpenCode confirmed the connection, as did Gemini CLI in a trusted test directory. In an untrusted directory, Claude Code saved the settings without starting the server. Checks of the JSON configurations for editors did not involve launching those editors. No requests went to models.

#### Folder sync

- Tests used separate SQLite profiles and copied files between two directories. They covered delayed delivery, missing attachments, file replacement with the same size and modification time, older versions, divergent edits, recovery of both versions from ZIP backups and rejection of stale writes after a restart. An unsaved board draft could be saved as a separate copy.
- A regression test interrupted the first snapshot between reading the folder and writing the catalog. Only the original computer could finish setup after disconnecting and restarting. The second computer waited and received the complete version.
- Two local Syncthing clients on Windows synchronized a synthetic library over loopback. With both clients offline, changes on each side produced a conflict. After resolution and restart, all 55 cards, the board, the list and the attachment contents matched. No files were manually copied between these folders.
- A regression test saves a new item after the backup reader has pinned a SQLite snapshot. The writer is available and the first archive keeps the previous revision. The next archive includes the new item. The ZIP test compares the streamed catalog with the full snapshot, including original covers, a trashed item, shelf order and a board. It also checks the contents of every attachment.
- A byte counter tracked reads during repeated text edits. The sender caches data for one session. The receiver verifies it with SHA-256.
- A synthetic Windows library contained an image, a timestamp, a study list and a board. On Debian under QEMU, the tester opened the directory through the native dialog, added a note and transferred the files back to Windows. Both the original data and the new note survived. With the window minimized to the system tray, a new note added through MCP reached the same folder.
- In a separate test with three profiles, two devices chose different versions. The third rejected a stale choice. All nine archives were restored with their attachments. After the profiles agreed on a version and restarted, they completed 27 consecutive transfers.
- Each package build runs folder sync tests with a fixed sample from Windows. The tests used no live cloud accounts.

#### Backups, covers and upgrades

- On Windows, Chromium, Firefox and WebKit each restored an archive with seven public pages, one custom cover and two local or test addresses. Polka queued no image requests until the tester clicked **Find covers**. All three engines then loaded seven images and preserved the text and custom cover. Third-party sites may change their markup or restrict downloads.
- We restored an existing 1.2 backup with the updated ZIP reader. A separate test read a 1.3 export with Python’s standard library, compressed the entries with Deflate and ZIP64 headers, restored that archive and compared the cards, order and board.
- ZIP attachment limits now match the capacity of the archive. Checks covered boundary cases with reduced limits, repeated references to the same attachment, byte corruption without a change in file size and the size calculation for 128 attachments of 128 MiB each. The 16 GiB case was a calculation only.
- Tests covered YouTube timestamps in query parameters and in `#t=` fragments. Opening an older database and importing a ZIP both preserved previously saved comments as separate entries.
- A separate test opened a version 1.2 sample library in 1.3 directly and from an archive. Checks covered data, order, study lists and references back to cards. Two older comments on different timestamp formats for the same second survived. After a board edit in 1.2, reopening the library in 1.3 refreshed the reference index.

#### Extension, live updates and desktop

- In Chromium and Edge test profiles, replacing version 1.2 of the unpacked extension in the same folder and reloading it preserved the connection and enabled the video shortcut.
- Separate Chromium and Microsoft Edge profiles on Windows were used to test the Manifest V3 extension and browser shortcut reassignment. Tests saved two different timestamps in a local WebM video, detected a duplicate and rejected links and titles that appeared to contain keys. YouTube and Vimeo tests used local simulations of their players. The optional permission grant for listing tabs was simulated. The sensitive data filter uses heuristics.
- Each of the three browser engines ran the three-window CI scenario and a separate nine-tab check. One window subscribed to changes for the whole group. When it closed, another window took over. The tests confirmed that a draft survived a server restart and that updates appeared in all tabs.
- Changes flowed in both directions between the 1.3 interface and a local server from the 1.2 release. When the `watch` command is unavailable, the window polls for updates.
- Tests on Debian 12 under QEMU with X11 covered WebKitGTK, the system-wide quick capture shortcut, temporary clipboard capture, cards and the board. A separate Chromium instance exercised three system-wide extension shortcuts, including saving a timestamp from a local video.

### Load tests

`npm run test:load` starts a dedicated loopback server, populates an empty library with synthetic cards, disables preview downloads and opens Chromium. Opening time runs from page navigation to the first visible card. Search and paste timings include the wait for the result to appear and two more browser frames. Hardware and concurrent workloads affect the results.

The table reports local medians in milliseconds. The test machine ran Windows 11 x64 and Chromium 161.0.8219.4 on an Intel Core i7-13700K with 32 GiB of RAM. The tests used a release build, a 1,250 × 840 viewport and reduced motion. Each of five consecutive rounds measured libraries of 10,000, 50,000 and 100,000 cards in that order. Opening is measured from browser navigation to a visible first card and two animation frames. It includes the full transfer, parsing and initial render. The server and browser are already running. A frame-based check avoids the increasing polling intervals of the previous test. Each run recorded the median of six searches and the median of five pastes. Version 1.3 built its interactive charts in [English](https://kuderr.github.io/polka/en.html#speed) and [Russian](https://kuderr.github.io/polka/ru.html#speed) from the [opening, search and paste times for all 15 runs](https://github.com/kuderr/polka/blob/v1.3.0/site/measurements.json).

| Cards | Runs | Open to first card | Repeated in-memory search | Search to visible result | Paste to visible note | Batch write, p95 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10,000 | 5 | 333.2 | 1.3 | 22.9 | 52.1 | 18.4 |
| 50,000 | 5 | 458.8 | 8.8 | 30.9 | 53.9 | 20.3 |
| 100,000 | 5 | 652.2 | 19.0 | 46.1 | 62.8 | 18.1 |

On the same computer, five runs of the revised test against the earlier 1.3 build took a median of 1,079.6 ms to show the first card out of 100,000. The optimized build took 652.2 ms. Both builds returned the complete library. The server now serializes SQLite rows directly to the response buffer, avoiding per-card maps and a second copy of the snapshot.

In a separate test, each build opened the same 100,000-card profile five times. From process launch to the first full API response, the median fell from 1,286 ms to 281 ms. Peak process private memory during a full response fell from 553 MiB to 70 MiB. These two measurements exclude browser rendering. All 17 fields and the order of the 100,000 cards matched across builds.

The test sent 200 cards per run through the extension module in five batches of 40. The median time for a batch to appear in the open window was 88.4 ms, 90.6 ms and 99.1 ms respectively. For all three library sizes, the browser initially kept 63 cards in the DOM.

We also exported a separate library with 100,000 synthetic text cards and no attachments five times per build. Each time, a client started saving 80 notes 25 ms after requesting the export. We checked every title, note and revision inside each ZIP and counted all 100,400 cards at the end. On Windows, streaming the catalog into the ZIP reduced peak server commit size from 279 MiB to 12 MiB. The median time to receive the ZIP fell from 674 ms to 494 ms. A separate SQLite reader in WAL mode reduced the median latency of the first overlapping save from 169 ms to 2.4 ms. Media-heavy exports also depend on the speed of the drive.

In each run, eight clients wrote 2,010 items over ten rounds. Each round included a shared URL. Polka recognized all seven duplicate submissions without losing any writes. A ninth client received every change, with each new card arriving exactly once. Tests also confirmed that an invalid batch rolled back, a change of server process triggered a full refresh and a small edit needed only an incremental update. For a library of 10,000 cards, five new notes required a 1,849-byte update. The full snapshot was 5.27 MB.

A separate test opened a library of 10,000 cards in two windows and left an unfinished note in the first. Eight batches of 40 links alternated between the extension module and MCP over stdio. Each batch went out once the previous batch appeared in the second window. The median time to the last visible card in a batch fell from 3,919 ms with polling to 155 ms with notifications in Chromium. With notifications, Firefox took 357 ms and WebKit took 224 ms. The timing includes Playwright waiting for the card button and two browser frames. Each engine received two initial snapshots, one per window, followed by incremental updates only. All three runs preserved all 320 links and the original draft text.

#### Large catalogs on Windows

- **ZIP restore.** A 101 MB test archive held 100,000 synthetic notes and 347 distinct thumbnails. Unbuffered reads of a stored ZIP entry led to over 52 million process reads. A 64 KiB reader and a single prepared SQLite insert brought the count down to 16,840. Three restores of the same archive took 44–56 seconds before the change and 1.6–1.9 seconds afterwards. We checked all card IDs, fields and thumbnail hashes. A Rust test counts reads without relying on a particular drive speed.
- **Folder sync.** Two local profiles exchanged 100,000 text cards through one directory. Initial publication took 22.6 seconds in the earlier build and 0.66 seconds with buffered writes. The first import took 6.7 and 2.1 seconds respectively. Each device then added a note. All 100,002 cards matched on both sides. These are individual runs and exclude cloud upload and download time. The shared file contains a full snapshot even after a small edit.
- **Database writes.** The importer inserts cards in primary key order. The temporary change tracker uses memory while the database stays on disk with WAL and full synchronization. In the folder test the receiver issued about 53 MB of writes during the initial import, down from 2.84 GB. These process counters include temporary I/O and do not measure physical disk wear. On a separate 10,000-card sync run, 95% of concurrent local inserts finished in 2.6 ms. Individual commits could still take hundreds of milliseconds.
- **MCP search.** Ten calls per configuration on the same 100,000-card sample compared the query with and without a creation-time index. The median for a first page without a filter fell from about 104 ms to 5 ms. A query matching only near the end still scanned most of the text and took about 313 ms. The index added 1.4 MiB on that sample. Tests checked the order of cards with equal timestamps.

CI runs the 10,000-card case and a separate `npm run test:large` with 100,000 cards. Both runs export a ZIP after all writes, restore it into an empty profile and compare every card in order. The job summary and `load-test` artifact record timings, data volumes, the number of cards in the DOM and thresholds for major regressions. To repeat a larger run locally, use `npm run test:load` with `POLKA_BENCH_ITEMS=50000` or `POLKA_BENCH_ITEMS=100000` in the environment.

#### GitHub Actions results

The same version ran on three Ubuntu runners. Each run tested two library sizes with synthetic cards and eight concurrent writers. All times are in milliseconds. The last column in the first table shows the median for one batch of 40 cards to appear after submission through the extension module. Each run sent five such batches. Runner resources vary between jobs.

| Workflow | Cards | First card | Search to visible result | Paste to visible note | Batch write, p95 | 40 extension cards |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [CI](https://github.com/kuderr/polka/actions/runs/52799863732) | 10,000 | 246.2 | 49.8 | 66.4 | 9.9 | 84.0 |
| [Release rehearsal](https://github.com/kuderr/polka/actions/runs/52799914072) | 10,000 | 251.0 | 50.0 | 66.7 | 10.7 | 85.9 |
| [Release](https://github.com/kuderr/polka/actions/runs/52805298978) | 10,000 | 251.0 | 50.3 | 66.3 | 10.7 | 87.5 |
| [CI](https://github.com/kuderr/polka/actions/runs/52799863732) | 100,000 | 667.9 | 100.1 | 83.3 | 22.9 | 102.6 |
| [Release rehearsal](https://github.com/kuderr/polka/actions/runs/52799914072) | 100,000 | 670.7 | 99.9 | 83.4 | 22.8 | 99.7 |
| [Release](https://github.com/kuderr/polka/actions/runs/52805298978) | 100,000 | 678.4 | 100.2 | 83.2 | 21.9 | 104.4 |

The archive check runs after all edits. It measures the download of a ZIP and the upload and restore into a fresh profile in milliseconds. It then verifies all cards and their order separately.

| Workflow | Cards in archive | Backup | Restore |
| --- | ---: | ---: | ---: |
| CI | 12,215 | 111.4 | 242.6 |
| Release rehearsal | 12,215 | 111.8 | 243.3 |
| Release | 12,215 | 110.5 | 242.6 |
| CI | 102,215 | 615.9 | 2977.8 |
| Release rehearsal | 102,215 | 544.8 | 2104.5 |
| Release | 102,215 | 595.8 | 2083.3 |

## Version 1.2

[Release 1.2.0](https://github.com/kuderr/polka/releases/tag/v1.2.0) passed the [build and verification workflow on three platforms](https://github.com/kuderr/polka/actions/runs/52728019381). All nine files downloaded from the public links matched the GitHub Actions artifacts. All 261 files in the source ZIP matched [tag v1.2.0](https://github.com/kuderr/polka/tree/v1.2.0). All 53 files in the [first website deployment](https://github.com/kuderr/polka/actions/runs/52729478511) matched the `site/` directory.

- Checks included 14 Node.js tests and 17 Rust tests. With the default port occupied, the app started on an alternate local address using a port the browser could reach. Other checks covered PowerShell and POSIX command syntax, spaces, Cyrillic characters, quoting, a custom data directory and read-only client access.
- Registration tests used separate profiles for Codex, Claude Code, Gemini CLI, VS Code, Copilot CLI and OpenCode. For editors configured through JSON, checks covered the structure of the data. No full model sessions ran.
- On Windows, Playwright tests in Chromium, Firefox and WebKit covered folders, quick paste, search, moving groups in grid and list views, undoing moves, adding external text, dragging study steps and placing cards on a board. Each group retained references to the original items. The library item count stayed the same.
- The same three engines covered nine connection options, both permission levels for a new client, the test prompt, keyboard navigation, persistence of the selection and both dark and light themes. Choosing a client left library-wide permissions unchanged.
- Three consecutive runs passed in each engine for reloading immediately after a drag, interrupting a save before submission and reopening the library. A newer version saved by another tab took precedence.
- In a separate library of 15,000 notes, the test verified every position after forcing a reload before the request went out. All three engines also covered a lost response after a successful write, a corrupted draft and draft isolation between libraries.
- An axe accessibility scan in Chromium covered 25 interface states across light and dark themes and a narrow viewport. After fixes to button labels and focus order, the automated checks found no violations. Screen reader testing remains a separate task.
- A test of the 1.2 extension pasted content immediately after startup while settings loaded slowly. The form waited for the key to load, rejected a full library key and saved the item with a dedicated extension key.
- Both MCP protocol versions were tested with ten tools and four prompt templates. Checks covered error handling, fetching a template without writing to the database and revoking access in an active session.

### Packages and website · December 30, 2026

- **Windows 11 x64.** The portable app and the executable extracted from the installer ran in separate WebView2 profiles. Tests covered quick capture, switching between shelf and board, switching libraries, closing to the tray and restoring the window. A copy of a nonempty library was used to check import, reopening and protection against overwrites. The installer wizard and system shortcuts were outside the scope of this run.
- **Windows installer and server.** The [Windows trial build](https://github.com/kuderr/polka/actions/runs/52725759383/job/163183034312) ran the NSIS installer in silent mode. The installed and portable apps created separate profiles. Chromium tested one-time link sign-in, saving notes, interrupted writes, manual sorting and the board in both. The extracted executable differed from the portable one by three bytes in the NSIS marker. Tests on the server from the same package covered access keys, concurrent writes, ZIP backups, agent connections and shared board edits from a browser and MCP.
- **Linux.** The package from the [Debian build](https://github.com/kuderr/polka/actions/runs/52724155574/job/163177088979) was extracted with `dpkg-deb` on an isolated Debian 12 x86_64 system running X11. Checks covered 169 system library dependencies and a WebKitGTK launch as an unprivileged user. Tests exercised mouse dragging, keyboard input, the global shortcut, temporary clipboard capture and MCP search. An API request confirmed the text of a sticky note created on the board. Separate checks covered the standalone server and saving a tab and screenshot from Chromium. APT installed the package on a [clean Ubuntu 24.04 system](https://github.com/kuderr/polka/actions/runs/52725759383/job/163189334254). Under X11, the test used `Ctrl+N` in the WebKitGTK window to enter a note and confirmed it reached the library. Wayland was untested.
- **macOS.** The [trial build](https://github.com/kuderr/polka/actions/runs/52725759383/job/163183033696) mounted the finished DMG. Checks covered the arm64 and x86_64 architectures, signature integrity, MCP inside Polka.app and launch with a new profile. The app served the embedded interface, library data and extension archive. WebKit connected through a one-time link and tested notes, moving cards, restoring their order and saving a board. Testing did not cover the interface on a physical Mac or opening a downloaded copy through Gatekeeper. The app lacked Apple notarization.
- **Website.** Playwright checked the [landing page](https://kuderr.github.io/polka/) in two languages across Chromium, Firefox and WebKit at 16 widths from 320 to 1,920 pixels. Tests covered the mobile menu, keyboard controls for the gallery, full-screen viewing, four sample prompts, download selection for each operating system, animation and disabling motion. The primary downloads worked without JavaScript. A separate automated axe scan at four viewport sizes found no violations.
- **Source archive.** A clean ZIP extraction was used to restore dependencies with `npm ci` and build the interface. All 29 files in `dist` matched the working build of the same version on this machine byte for byte.

### Performance with 10,000 cards

The table shows medians from five runs of `npm run test:benchmark` in Chrome on Windows 11. The local server came from a GitHub Actions build. UI timings include Chromium automation and the wait for two frames. The tests used synthetic entries with preview downloads disabled. Results vary by computer and browser.

| Operation | Time |
| --- | ---: |
| Add 10 URLs in one request | 4.0 ms |
| Add 500 URLs in one batch | 24.7 ms |
| Fetch the state of 10,000 cards | 134.7 ms |
| Search for two words without rendering | 11.5 ms |
| From entering a query to seeing the result | 38.0 ms |
| From pasting a note to seeing it | 61.3 ms |
| From opening the page to seeing the first card | 491 ms |

The browser initially rendered 60 cards in the DOM. The board editor and PDF viewer loaded on demand.

## Version 1.1.0

The December 30, 2026 build used Windows 11 Pro x64, Node.js 24.13.1, npm 11.8.0, Rust 1.101.0 and Tauri 2.13.1. The host had Chrome 159 and WebView2 159 installed. Linux tests ran in a separate Debian 12 x86_64 guest with X11, WebKitGTK 4.1 and Chromium. App tests used separate data directories with synthetic examples and an isolated copy of the library.

### Packages

| Package | What was verified | Limits of the checks |
| --- | --- | --- |
| `Polka.exe` | The portable app ran on Windows 11. Tests covered the WebView2 window, reopening the app, two windows, the system tray, switching servers, API export and restoring a backup. | Requires WebView2. No publisher certificate. |
| `Polka-Setup.exe` | The NSIS archive was checked and the embedded EXE was extracted and launched. It matched the portable EXE except for three bytes in Tauri’s installer type marker. | The installation wizard, system shortcuts and Windows uninstallation were untested. |
| `Polka-linux-amd64.deb` | Checks covered package structure, permissions, icons and ELF format. On Debian, the package was extracted with `dpkg-deb` and 169 linked libraries were checked. An unprivileged user launched the app and tested keyboard input. | Installation through APT on another system and Wayland were untested. Requires glibc 2.36 or later and the system dependencies listed in the package. |
| `Polka-macOS-universal.dmg` | The build produced an HFS+ image containing Polka.app. Checks covered both Mach-O architectures, system library references, Info.plist, resources, every signed page hash and the extracted file’s checksum. | Cross-compiled on Windows and signed locally with an ad hoc signature. No Developer ID or Apple notarization. **Launch on a Mac was untested.** Gatekeeper may block the app. |
| `Polka-Server.zip` | The archive contained standalone servers for Windows, Linux and universal macOS. Tests launched the Windows and Linux servers and checked their web interfaces. macOS checks covered the binary formats, both architectures and the signature. The ZIP preserved executable permissions. | The server listens on loopback by default. No remote infrastructure or public domain was deployed. |
| `Polka-Extension.zip` | Checks covered a live Chromium Manifest V3 service worker and the contents of eight files. Keyboard shortcuts saved the active tab and a screenshot in isolated Chromium. | Chrome and Edge require manual setup. The automated test simulated the temporary permission dialog for bulk tab selection. No separate Edge run took place. |

The macOS cross-build used the aarch64 and x86_64 Rust targets, LLD and text-based stubs for system libraries. The build host had no Xcode installation. A native build with Xcode is the supported path for a Mac release. The Linux build used the GNU x86_64 target and Debian system libraries. The [guide](GUIDE.md) describes native builds.

### Acceptance tests

- The full `npm test` suite passed. The 11 Node.js tests covered input, Cyrillic text, folders, extension pairing, clipboard capture, sorting, reordering, board blocks and recovery of board edits. The 16 Rust tests covered URLs and network addresses, writes and transaction rollback, archive integrity, migrations, exclusive access to a library, study plans, restores, extension packaging, preservation of user files, board versions, card order and transfers between schema versions.
- Code formatting checks and `cargo clippy --release --locked --all-targets --manifest-path src-tauri/Cargo.toml -- -D warnings` passed.
- The full `npm run test:browser` suite ran. In a separate extracted copy, `npm ci` and `npm run build` reproduced all 29 web client files byte for byte. All 11 Node.js tests passed again. Cargo read the metadata offline using the locked dependencies.
- The server handled 20 simultaneous writes. Checks covered an invalid key, denial of read access with the extension key, a one-time link valid for 60 seconds, rejection of link reuse, CORS restrictions, recovery after a restart, a corrupt archive and protection against overwriting existing entries.
- Browser tests covered a project and subproject, pasting 10 URLs and 2 duplicates, a multiline note, dragging a link onto a folder, a custom title and cover, search, sorting, moving a selection, Trash, restoring items and ZIP export.
- A three-step study list could be reordered. After a restart, the list resumed at the first unfinished step. Files and completion marks in other lists survived. A second client displayed the changes. Entered text stayed in the form after a connection loss.
- UI tests covered widths from 360 to 1,440 pixels, light and dark themes, the compact list, cards with long captions and the study queue. File checks covered PNG and JPEG viewing, a full-size cover, downloading an original and comparing it byte for byte, zooming a two-page PDF and displaying text without executing embedded markup.
- On Windows, version 1.0 saved a ZIP through the native dialog and restored it on a separate server. In 1.1, automation opened the native Windows dialog but could not confirm the save. A ZIP obtained through the desktop API restored a board with six cards, five covers and three study steps in an empty profile. WebView2 tests also covered restoring from the new panel.
- Windows tests covered disabling and re-registering the shortcut, the quick capture window and preventing a server switch during input. After switching between the local library and a second server library, quick capture saved to the intended database.
- Tests on an isolated Debian system without external network access covered `Ctrl+N`, `Ctrl+Enter` and the global `Ctrl+Shift+Space` shortcut. Clipboard changes before capture started and after it stopped were ignored. Two new links and a duplicate produced exactly two drafts. The database stayed unchanged until confirmation, then both links were saved. The host clipboard was untouched.
- The 1.1 cross-platform transfer test saved a ZIP with two notes and a board through **Backup** and the native GTK dialog on Debian. A clean Windows server read both notes and the sticky note text before and after a restart. It rejected a repeat import.
- Chromium checks covered pairing, rejection of a full library key, filtering tabs, selecting all results, adding items, deduplication, adding a quote and image to an existing card and disconnecting. On a separate Linux system, the page and screenshot shortcuts created one link and added a screenshot of the visible tab area to the same card.
- The standalone Windows server’s embedded site matched all 29 files of the built web client. Metadata requests to public pages returned four titles and three covers. A custom caption survived. Polka rejected a preview request to a loopback address.
- In a clean Windows profile, WebView2 restored cards, folders, lists and steps. A repeat import was blocked. A card and a study plan reopened after a reload. Checks during the upgrade from schema 2 to 3 covered SQLite integrity, foreign keys and file checksums.

### Shelf, board and settings

- Chrome tests covered collapsing and reopening the tree, navigating the hierarchy, finding folders and lists, moving a group into a folder or list, undo, manual ordering in both views, display density, date sorting, range selection and keyboard reordering. Three repeat runs with rapid pastes and a network error confirmed that the move command applied to the latest save.
- Tests placed selected items on two different boards and checked free positioning, arrow attachment to cards, labels, color, editing, shapes, pen strokes, undo, redo, PNG export and reopening. When creating or renaming a board, keyboard focus stayed in the name field after the menu closed.
- Two clients edited a board simultaneously. The second version was saved as a separate copy. After a connection loss, the draft returned on reload. Shelf edits appeared on the board. Tests covered moving an item to Trash, restoring it and removing references and connectors on permanent deletion.
- Checks covered the right-hand settings panel, every desktop section, opening a subsection and going back at a width of 365 pixels, the system motion preference and Polka’s **Reduce motion** setting. Desktop checks also covered `Ctrl+1`, `Ctrl+3`, `Ctrl+B` and `Ctrl+,` as well as the executable path in the Codex command.
- On Debian with X11, `Ctrl+3` opened the board and `N` placed a sticky note. The local API returned the text entered into the note. Running the same executable with `--mcp` listed the tools and found the test card.

### MCP

- Both the Windows executable and the standalone server initialized MCP, listed tools and handled calls to ten operations. Checks covered protocol versions `2025-11-25` and `2026-07-28`, use with the app open and closed, reopening, old and new links, error handling, denied writes under restricted permissions and exclusion of Trash. Attempts to substitute app, extension and internal session keys for each other failed.
- `node tests/mcp.mjs --browser` started with an empty library. An open browser displayed the project, list, cards and labeled board created by the agent. `read_board` returned text edited in the browser. After an access change in settings, the running client immediately lost access to disallowed operations.
- Registration in the local Codex configuration was verified. In a separate test profile, Codex recognized the Polka 1.1.0 server and ten tools. The registered command ran read-only searches of the live library for items and the **Today** list. The check did not start a new conversation with a model.

### Performance

`npm run test:benchmark` used 10,000 synthetic cards on the local machine with network requests for previews disabled. UI timings include Chromium automation and the wait for two frames. The table shows medians from five Chrome runs with reduced motion. Repeated operations within a run also use medians. These figures describe the build machine.

| Operation | Time |
| --- | ---: |
| Add 10 URLs in one request | 4.1 ms |
| Add 500 URLs in one batch | 24.7 ms |
| Fetch the state of 10,000 cards | 129.5 ms |
| Search for two words without rendering | 11.7 ms |
| From entering a query to seeing the result | 46.1 ms |
| From pasting a note to seeing it | 64.4 ms |
| From opening the page to seeing the first card | 519.3 ms |

The browser initially rendered 60 cards. Subsequent updates sent only changed rows. The quick capture window requested only navigation data. The board editor and PDF module loaded on demand.

## Large-library experiments

See the [performance experiments](PERFORMANCE.md) for catalog loading, long-note search, large boards and the SQLite comparison. The report separates the shipped behavior from the measured prototypes and explains why the release keeps the current settings.

## Known limitations

- The browser extension and system clipboard capture work independently. Clipboard capture is off at startup. Polling can miss items copied in quick succession. The sensitive data filter can miss passwords.
- Some sites do not provide previews. You can add a cover manually or capture the visible part of a tab. Polka does not sign in to protected sites automatically.
- The file size limit is 128 MiB per file. Audio and video playback depends on the available codecs. Tests covered a subset of codec combinations and document formats.
- One process owns each library data directory. To work on the same live library, all computers must reach the same server. Version 1.3 also supports [folder sync](FOLDERS.md) between local libraries. Polka does not merge divergent offline collections or upload library data to the cloud automatically.
- Each board supports up to 3,000 blocks, 5,000 connectors and 200,000 drawing points, with an 8 MiB scene limit. Agent operations have [separate limits](MCP.md).
- Backups contain personal material and exclude access keys. The ZIP is unencrypted. Keep it private and store it separately from programs and source code.
