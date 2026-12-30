# Polka

A local library for links, notes and files. Save a source while you work, arrange references on a board and turn a collection into a study plan. The app interface is in Russian.

[Website](https://kuderr.github.io/polka/en.html) · [Download](https://github.com/kuderr/polka/releases/latest) · [Release source](https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip) · [Main ZIP](https://github.com/kuderr/polka/archive/refs/heads/main.zip) · [Русский](README.md)

![A board linking lighting references and sticky notes](site/media/board.png)

## Start with the sample

1. On a fresh install, choose **Попробовать на примере Unreal Engine** to load six sample materials.
2. Paste a batch of links. Drag cards into folders, sort by date or rearrange them by hand.
3. Select cards and click **На доску**. Press `N` for a sticky note, `C` for a connector and `Shift+1` to fit the board. The cards reference the original library entries.
4. Drag a card onto **На сегодня** to build a study queue that resumes at the first incomplete step.

`Ctrl+Shift+Space` opens quick capture while the app is running. `Ctrl+K` searches the library. Use ⌘ instead of Ctrl on macOS. The optional unpacked Chrome/Edge extension saves a page with `Alt+Shift+L` or adds a screenshot with `Alt+Shift+U`.

## Install

| Platform | Download |
| --- | --- |
| Windows x64 · WebView2 | [Portable EXE](https://github.com/kuderr/polka/releases/latest/download/Polka.exe) · [Installer](https://github.com/kuderr/polka/releases/latest/download/Polka-Setup.exe) |
| macOS · Apple Silicon and Intel | [Universal DMG](https://github.com/kuderr/polka/releases/latest/download/Polka-macOS-universal.dmg) |
| Linux · Debian 12 x64 | [DEB package](https://github.com/kuderr/polka/releases/latest/download/Polka-linux-amd64.deb) |
| Chrome and Edge | [Extension ZIP](https://github.com/kuderr/polka/releases/latest/download/Polka-Extension.zip) |
| Web | [Standalone server for all three platforms](https://github.com/kuderr/polka/releases/latest/download/Polka-Server.zip) |

Windows binaries are unsigned. The macOS application has no Apple notarization. Your OS may block a launch. Compare the downloaded file with the [SHA-256 checksums](https://github.com/kuderr/polka/releases/latest/download/SHA256SUMS.txt). On Debian, run `sudo apt install ./Polka-linux-amd64.deb` from the download directory.

The desktop app serves the same library to your browser through **Настройки → Библиотека → Открыть сайт**. To share one library across devices, run the standalone [server](docs/SERVER.md) behind trusted HTTPS. GitHub Pages only hosts the public product website.

## Connect an agent

Under **Настройки → Агенты · MCP**, choose a client and copy the generated command or JSON configuration. Both the desktop app and server implement stdio MCP. Use `--mcp --read-only` to limit an individual client. The global access setting can disable all access. Ten tools cover search, reading and adding materials, folders, study plans and boards. There are four prompts for compatible clients — `today`, `sources`, `study` and `board`.

> Find three saved references on lighting in Unreal Engine. Suggest one practical exercise per source. Show me the plan before saving it.

SQLite data and media live on your machine. Link previews make optional requests to public sites. A client may send retrieved text to its model provider. ZIP backups include your materials and are not encrypted.

## Development

Install Node.js 24.13+, Rust and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/). A server-only build does not require desktop libraries.

```sh
git clone https://github.com/kuderr/polka.git
cd polka
npm ci
npm start
# Or build the embedded web server and run the test suites
npm run server
npm test
npm run test:browser
```

For the browser suite install Chrome or run `npm exec -- playwright-core install chromium --no-shell` and set `CHROME_CHANNEL=chromium`. See the [build guide](docs/GUIDE.md), [MCP reference](docs/MCP.md), [site and release process](docs/PUBLISHING.md) and [third-party notices](docs/THIRD_PARTY.txt).

## License

Polka is available under the [MIT license](LICENSE). Retain the copyright and permission notices when distributing copies or substantial portions of the software. Third-party components retain their own licenses.
