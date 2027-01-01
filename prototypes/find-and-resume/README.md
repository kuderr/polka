# Find a passage and resume work

Six offline studies for [the Polka proposal](../../docs/NEXT.md). The demo uses Russian labels. The proposal and review instructions are in English. These interactions are independent of the installed app and its library.

**Try it.** Download [Polka-lab.html](Polka-lab.html) with GitHub’s **Download raw file** button. Keep the `.html` extension and open the file in a browser. All assets, the video, the plan and the required notices are inside. No server, account, installation or internet connection is needed to run it.

On a wide screen, use the tabs above the example. On a narrow screen, open the scene selector at the upper left. The circular arrow below the example resets that scene. **План** opens the roadmap and offers an English Markdown download. Source links in the download point to the 1.5.2 release on GitHub.

![Search for fog with four results across the library and three matches in the first note](images/search.jpg)

## A three-minute walkthrough

| Scene | Try this | What to look for |
| --- | --- | --- |
| Поиск · `#search` | Search for `туман`. Step through the first note, switch from Вся библиотека to Свет и атмосфера and choose На доску → Этюд леса twice. | The scope changes the result count from four to three. The first note has three matches. A second placement reveals the existing block. |
| Чтение · `#reader` | Advance to page four, zoom to 125%, close the file and resume. Seek in Видео, close it and reopen it. | Page, zoom and playback time are independent. Video waits for a deliberate play action. |
| Меню · `#menu` | Use 1, 2 and 3 to compare Группы, Частые and В 1.5.2. Find На сегодня and Сохранить как Markdown. | Compare nine, six and fifteen top-level actions. Is a full export easy to distinguish from a compact copy? |
| Просмотр · `#look` | Press Q, Space, → and Q. Check the selection with Escape. Reopen, choose Закрепить поверх and drag the title bar. | Space selects an image. The reference can move, resize and change opacity over a sample workspace. |
| Текст на снимках · `#ocr` | Choose Multiply, move to the second result and magnify it. Toggle the example off. | The two labels lead to different nodes. Their positions are hand-authored. |
| Подборки · `#smart` | Save Свет за 7 дней. Add an example with Свет and one with Курс, then delete the collection. | Only the first new item matches. Both remain under Все материалы. |

| Reading position | Grouped actions |
| --- | --- |
| ![Resume a document at 125 percent and a paused video at eight seconds](images/reader.jpg) | ![The grouped card menu with a three-way switch](images/menu.jpg) |
| **Floating reference** | **Screenshot labels** |
| ![Adjust the image opacity over a sample workspace](images/look.jpg) | ![Two matches for Multiply in a node graph](images/ocr.jpg) |

![A saved filter for the last seven days with four matching materials](images/smart.jpg)

## Scope and data

- The split view is a way to compare search results. The proposed first change can use the existing card.
- The demo uses five [example covers](../../public/examples), sample notes and a short silent recording made inside the demo. Page layouts are HTML. There is no PDF engine, OCR model, system overlay or synchronization with a real board.
- The menu offers text selection and a sample Markdown download. Opening a source displays its address. No system clipboard, personal files or Polka credentials are used. The file blocks network connections.
- When browser storage is available, the demo keeps the theme, reading position, playback time and filter definitions under `polka.mock.v1.`. Added examples, board placements and menu changes are temporary. Use sample names only.

## Verification

Run the following from the repository root with Node 24.13 or newer. Use the Playwright browser cache for the locked version, or install the engines once with `node node_modules/playwright-core/cli.js install chromium firefox webkit`. Chromium needs H.264 playback for the video scenario.

```sh
npm ci
node node_modules/typescript/bin/tsc --project prototypes/find-and-resume
node prototypes/find-and-resume/checks/run.mjs chromium
node prototypes/find-and-resume/checks/run.mjs firefox
node prototypes/find-and-resume/checks/run.mjs webkit
node prototypes/find-and-resume/checks/layout.mjs chromium
```

Local results on macOS with Node 25.6.1 and separate Playwright contexts follow. Each interaction run used reduced motion, blocked web requests, mocked clipboard access and checked for page and console errors. The narrow configuration simulated touch. Desktop Chromium and Firefox used pointer clicks. Desktop WebKit used keyboard activation for buttons and the checkbox after an intermittent coordinate error in Playwright’s click interceptor. All three exercised pointer dragging and keyboard resizing.

| Engine | 1,280 × 835, light | 360 × 760, dark |
| --- | --- | --- |
| Chromium 161.0.8219.4 | 73 passed | 73 passed |
| Firefox 162.0.1 | 73 passed | 73 passed |
| WebKit 27.2 | 73 passed | 73 passed |

The responsive check covered seven states at 22 widths from 320 to 1,680 pixels in Chromium. All 154 combinations passed. The runs covered scope, highlights, keyboard focus, board placement and undo, reading and playback, menu variants, selection, resizing, labelled nodes, saved filters, theme switching and the exported plan. These checks cover the demo. Native windows, physical phones, production search and platform-specific media handling need separate validation.

## Rebuild

The build uses the repository lockfile, Chromium and FFmpeg with libx264. It first renders a disposable copy of the reference scene and records that scene in a clean browser context. Later builds reuse the clip under `build/find-and-resume/`. Pass `--record` to refresh it. Browser and encoder versions may affect the recording.

```sh
node prototypes/find-and-resume/build.mjs
node prototypes/find-and-resume/checks/illustrate.mjs
```

The first command replaces the portable HTML. The second redraws the six illustrations in this directory. The regular Polka build runs neither command. Set `POLKA_DEMO_OUT` to an alternative absolute HTML path for both the builder and the checks. Browser diagnostics go to the ignored `tests/results/find-and-resume/` directory or to `POLKA_QA_OUT`.
