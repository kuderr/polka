# Find a passage and resume work

Seven offline studies for [the Polka proposal](../../docs/NEXT.md). The demo uses Russian labels. The proposal and review instructions are in English. These interactions are independent of the installed app and its library.

[Draft #6](https://github.com/kuderr/polka/pull/6) tracks all ten features. The [implementation plan](../../docs/NEXT.md#what-remains-for-each-feature) links each scene to the corresponding GitHub issue. Choose one issue to start a small implementation PR from current `main`. Keep this study as a reference.

**Try it.** Download [Polka-lab.html](Polka-lab.html) with GitHub’s **Download raw file** button. Keep the `.html` extension and open the file in a browser. All assets, the video, the plan and the required notices are inside. No server, account, installation or internet connection is needed to run it.

On a wide screen, use the tabs above the example. On a narrow screen, open the scene selector at the upper left. The circular arrow below the example resets that scene. **План** opens the roadmap and offers an English Markdown download. The downloaded plan includes links to the ten implementation issues. Relative source links resolve to the original 1.5.2 baseline.

![Search for fog with four results across the library and three matches in the first note](images/search.jpg)

## Walkthrough

| Scene | Try this | What to look for |
| --- | --- | --- |
| Поиск · `#search` | Search for `туман`. Step through the first note, switch from Вся библиотека to Свет и атмосфера and choose На доску → Этюд леса twice. | The scope changes the result count from four to three. The first note has three matches. Placement keeps the reader in search with Show and Undo. A second placement reveals the existing block. |
| Чтение · `#reader` | Advance to page four, zoom to 125%, close the file and resume. Seek in Видео, close it and reopen it. | Page, zoom and playback time are independent. Video waits for a deliberate play action. |
| Меню · `#menu` | Use 1, 2 and 3 to compare Группы, Частые and В 1.5.2. Find На сегодня and Сохранить как Markdown. | Compare nine, six and fifteen top-level actions. Is a full export easy to distinguish from a compact copy? |
| Просмотр · `#look` | Press Q, Space, → and Q. Check the selection with Escape. Reopen, choose Закрепить поверх and drag the title bar. | Space selects an image. The reference can move, resize and change opacity over a sample workspace. |
| Текст на снимках · `#ocr` | Choose Multiply, move to the second result and magnify it. Toggle the example off. | The two labels lead to different nodes. Their positions are hand-authored. |
| Подборки · `#smart` | Save Свет за 7 дней. Add an example with Свет and one with Курс, then delete the collection. | Only the first new item matches. Both remain under Все материалы. |
| Вкладки · `#tabs` | Select a card in a filtered folder. Open a board with **+** and change its zoom. | Each tab keeps its own state. Pin the board and return to the filtered folder. |

| Reading position | Grouped actions |
| --- | --- |
| ![Resume a document at 125 percent and a paused video at eight seconds](images/reader.jpg) | ![The grouped card menu with a three-way switch](images/menu.jpg) |
| **Floating reference** | **Screenshot labels** |
| ![Adjust the image opacity over a sample workspace](images/look.jpg) | ![Two matches for Multiply in a node graph](images/ocr.jpg) |

![A saved filter for the last seven days with four matching materials](images/smart.jpg)

## Comparing a folder with a board

Leave the window overview to the operating system. The tab strip switches between open places. The **+** picker closes when you choose a destination or cancel. There is no separate overview to manage.

1. Open **Вкладки**. With one destination the tab strip stays hidden. Search for `туман` in Свет и атмосфера and select the forest card.
2. Press **+** near the upper right. Type `освещения` and press Enter. Try ↑ and ↓, or filter by Папки or Доски. Escape cancels the choice. Open destinations are marked and reused.
3. Pan the board by dragging the background or using the arrows while it has focus. Zoom to 125%. Open Референсы in another tab. Return to the board and check the same view. Only the active destination renders its contents.
4. Pin the board from its heading. Return to the first folder. The query and selected card remain. The floating view stays available.
5. Close a tab with × or Delete. The last used place returns. Close another tab to hide the strip. Use the history button beside **+** twice to restore both tabs in reverse order. Check the original positions, query, selection, scroll and camera. The picker also names the most recently closed tab.

The tree still supports ordinary navigation in place. Hover or focus a row to reveal its own **+**. On a small screen open the folder panel first. Touch shows the button directly. Ctrl/Command+Enter opens the row in a new tab. A modified click (Ctrl or Command) or middle click opens it in the background. Use arrows, Home or End in the strip.

![Chooser with open destinations and an action to restore the last closed folder](images/newtab.jpg)

![Two folders and one board open, with the lighting board active](images/tabs.jpg)

### Try the macOS shortcuts

The optional [AppKit window](macos/Study.swift) loads the same local HTML in a nonpersistent WKWebView and starts at **Вкладки**. Run from the repository root with Xcode and Swift 6. The script builds and ad hoc signs a local review app under `build/find-and-resume/`. It leaves the installed Polka app alone.

```sh
sh prototypes/find-and-resume/macos/build.sh --check
sh prototypes/find-and-resume/macos/build.sh --open
```

- **⌘T** opens the picker. Search immediately. Escape or **⌘W** cancels without losing the previous query.
- **⌘W** closes the current tab. With only one place left, it closes the window. **⇧⌘T** reopens the window or the most recently closed tab. **⌘Q** ends the session.
- The [menu commands](macos/commands.js) activate the same controls as the pointer. The HTML leaves the browser’s own tab keys intact. Use the browser for the Markdown downloads. The desktop study has no download handler.

The [macOS check](macos/Check.swift) sends local key equivalents to this app's menu and checks the resulting views. It exercises the three shortcuts, composition guard, dismissal, restored input focus, folder query and selection, board zoom, window state and opening from another scene. It runs offscreen and checks the last-window decision without closing a visible window. The check ran on macOS 26.7.3 arm64 with Swift 6.4.4. Physical keyboards, other desktop systems and Tauri integration still need separate testing.

## Choosing a reference without leaving the task

Use **Shift+Q** or the pin by the theme control in any scene. The first invocation opens a picker. Later invocations show or hide the last target. An explicit pin on a card or board opens that target directly. Shift+Q uses the physical Q key and yields to text entry, composition and modal dialogs.

- Click the window title or press Ctrl/Command+K with focus in the window. Search the whole sample library. Switch between Все, Доски and Материалы. Try `глубина`, a tag such as `#Свет` or the new board from the search example. Arrow keys and Enter also work.
- Choose Разбор освещения. Select either card and step through just the board members. Escape returns from a card to the board. Escape in the picker cancels the choice. Hiding the reference keeps the last source for this session.
- Drag the title or use Shift+arrows to move the window. Resize from the corner by dragging or using the arrows. Adjust opacity, zoom and pan. Source changes keep the window geometry. The sample board is a read-only arrangement of covers.

| Library picker | Reference above an active folder |
| --- | --- |
| ![Search boards and materials inside the window](images/picker.jpg) | ![Folder query and selection retained while a board remains visible](images/compare.jpg) |

The panel inside the demo represents one shared desktop window. A pin, a tray action and one configurable shortcut should all address the same window over Polka and other apps. Switching tabs should leave it in place. The browser demo registers no system shortcuts. A second in-app overlay is out of scope. The existing shortcut guard accepts Shift+Q for an in-app command and rejects it as a global binding.

## What changed during the review

The [card menu comparison](../../docs/NEXT.md#card-menu) compares 1.5.2 with [1.6.0 at 68a041f](https://github.com/kuderr/polka/tree/68a041fde4674a3aecc8ff0471e6cae6230243b4) including Share. It covers the same link, note, selection and search in both builds, at two sizes in Chromium, Firefox and WebKit. All 24 pairs had matching command names and order after excluding the newly added sharing action. The prototype keeps its three original menu variants so the comparison with 1.5.2 is still reproducible.

The UI and MCP probe ran against the 1.6.0 server in all three engines. It confirmed the differences in direct folder scope, folder names, Unicode normalization and the query lost after visiting a board. The two-way board edit still passed. A separate two-note test at 1,280 × 835 confirmed that the label stayed library-wide after adding a tag. An unmarked match appeared 6,458–6,461 px down a 90-section note. The two-page PDF reopened on page 1 at 100% after closing on page 2 at 125%.

### Search and actions

| Before | After |
| --- | --- |
| Down skipped the first result and opening text could lose keyboard focus. | Down starts at the first result. Enter opens the passage. Enter and Shift+Enter step through it. Escape returns to the result. |
| An empty folder could force a new search. Matching a source address or a folder gave no useful context. | Expand to the library with the query intact. Highlight matching fields and keep folder names and tag filters out of the passage count. |
| Enter on a partial board name could choose the first board. Placement opened a second dialog. | Focus the choice first. After placement keep the passage in view with Show and Undo. Long names wrap. |
| Left and Right could change the menu variant while navigating a submenu. | Open and leave a group with the arrows. Return focus to the initiating action. |

### Continuity, input and layout

| Before | After |
| --- | --- |
| Switching studies discarded temporary work. | Keep queries, occurrences, selection and new examples across scenes. Pause hidden video. Explain when reading progress or filters survive only in memory. |
| The reference only showed the current preview. Escape could get stuck on the opacity slider. | Invoke from any scene, choose a board or material, resize and browse without changing the underlying selection. Escape works from the slider. |
| Repeated folder and board visits required rebuilding the previous view. | Keep one lightweight view per open place. Restore a closed view without repeating the search. |
| Opening a tab required finding the row first. Filtering moved the search box by up to 157 pixels at 360 × 740. | Keep **+** in reach, filter the library in place and preserve the search field position as results change. |
| Narrow search controls included a 20-pixel high scope selector and 26-pixel wide arrows. | The selector is 44 pixels high. Primary reading arrows and clear controls are 40 × 44 pixels at 360 pixels wide. |
| The plan combined two search tasks. | The plan names each of the ten ideas separately and includes a comparison of the UI and MCP. |

## Scope and data

- The split view is a way to compare search results. The proposed first change can use the existing card.
- The demo uses five [example covers](../../public/examples), sample notes and a short silent recording made inside the demo. Page layouts are HTML. There is no PDF engine, OCR model, system overlay or synchronization with a real board.
- The menu offers text selection and a sample Markdown download. Opening a source displays its address. No system clipboard, personal files or Polka credentials are used. The file blocks network connections.
- When browser storage is available, the demo keeps the theme, reading position, playback time and filter definitions under `polka.mock.v1.`. Added examples and board placements are shared across the relevant studies for this page session. Reload to clear them, the reference and the tabs. Menu variants are isolated examples. Use sample names only.

## Verification

Run the following from the repository root with Node 24.13 or newer. The commands below use a POSIX shell. Use the Playwright browser cache for the locked version, or install the engines once with `node node_modules/playwright-core/cli.js install chromium firefox webkit`. Chromium needs H.264 playback for the video scenario.

```sh
npm ci
node node_modules/typescript/bin/tsc --project prototypes/find-and-resume
node --no-experimental-webstorage prototypes/find-and-resume/checks/shortcuts.mjs
for engine in chromium firefox webkit
do
  node prototypes/find-and-resume/checks/run.mjs "$engine"
  node prototypes/find-and-resume/checks/run.mjs "$engine" --motion
  node prototypes/find-and-resume/checks/layout.mjs "$engine"
done
```

Local results on macOS with Node 25.6.1 and separate Playwright contexts follow. Each configuration ran twice, with reduced motion and with the default motion preference. The tests blocked web requests, mocked clipboard access and checked for page and console errors. The narrow configuration simulated touch. Desktop Chromium and Firefox used pointer clicks. Desktop WebKit used keyboard activation for buttons and the checkbox after an intermittent coordinate error in Playwright’s click interceptor. All three exercised pointer dragging and keyboard resizing.

| Engine | 1,280 × 835, light | 360 × 760, dark |
| --- | --- | --- |
| Chromium 161.0.8219.4 | 193 × 2 passed | 193 × 2 passed |
| Firefox 162.0.1 | 193 × 2 passed | 193 × 2 passed |
| WebKit 27.2 | 193 × 2 passed | 193 × 2 passed |

The responsive check covered 15 states at 22 widths from 320 to 1,680 pixels in each browser. All 990 combinations passed. The interaction runs passed all 2,316 assertions across the twelve configurations. The runs covered scope, highlights, keyboard focus, board placement and undo, reading and playback, menu variants, selection, resizing, the reference picker, board browsing, reuse of one reference across tabs and target changes, choosing and reopening tabs, stable search field position, labelled nodes, saved filters, denied storage, theme switching and the exported plan. These checks cover the demo. System overlays, physical phones, production search and platform-specific media handling need separate validation. The separate [shortcut check](checks/shortcuts.mjs) records the release’s binding restrictions without registering keys.

## Compare the released UI with MCP

This check uses the server and client built from the current checkout. It ran on the 1.5.2 baseline and again on 1.6.0. It runs in a new disposable data directory on a free loopback port with generated notes. It does not open the offline demo, a personal profile or an existing library. Run from the repository root with the project's Rust toolchain, Node dependencies and a Playwright Chromium installation.

```sh
npm run server
npm run test:mcp
CHROME_CHANNEL=chromium node prototypes/find-and-resume/checks/mcp.mjs
```

These commands use POSIX shell syntax. The test records current behavior, including known differences. Recheck those observations when the implementation changes. The [comparison by task](../../docs/NEXT.md#can-an-agent-do-the-same-work) distinguishes a complete workflow, a gap and device-only behavior.

- The access suite checked discovery and permissions with the library open and closed. The available sets were 0, 11, 17, 28 and 36 tools from Off through Full. The browser variants of the MCP and board rendering tests also passed.
- The additional check verified IDs and default order for supported searches, a paged read beyond the excerpt, explicit write denial at two levels, a dry run, a rejected stale retry and one live board reference. A browser edit was read back through MCP. It also reproduced the loss of a folder query after visiting a board.
- A direct folder view needs filtering the recursive MCP result by parent. A folder path term and a decomposed Unicode spelling had different results in the two clients. No MCP schema or production behavior changes in this draft.

## Rebuild

The build uses the repository lockfile, Chromium, FFmpeg with libx264 and ffprobe. It first renders a disposable copy of the reference scene and records that scene in a clean browser context. Later builds reuse the clip under `build/find-and-resume/`. Pass `--record` to refresh it. Browser and encoder versions may affect the recording.

```sh
node prototypes/find-and-resume/build.mjs
node prototypes/find-and-resume/checks/illustrate.mjs
```

The first command replaces the portable HTML. The second redraws the ten illustrations in this directory. The regular Polka build runs neither command. Set `POLKA_DEMO_OUT` to an alternative absolute HTML path for both the builder and the checks. Browser diagnostics go to the ignored `tests/results/find-and-resume/` directory or to `POLKA_QA_OUT`.
