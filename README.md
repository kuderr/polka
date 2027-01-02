<p align="center">
  <img src="assets/polka.png" width="82" height="82" alt="Polka">
</p>
<h1 align="center">Polka</h1>
<p align="center"><b>A free, local library for links, notes and files.</b><br>Collect references, link them on a board and build a study plan. No account required.</p>
<p align="center">
  <a href="https://kuderr.github.io/polka/">Website</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest">Download</a> ·
  <a href="docs/GUIDE.md">User guide</a> ·
  <a href="docs/MCP.md">Connect an agent</a> ·
  <a href="https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip">Source ZIP</a>
</p>
<p align="center">
  <b>English</b> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.es.md">Español</a> ·
  <a href="README.pt-BR.md">Português (Brasil)</a> ·
  <a href="README.de.md">Deutsch</a> ·
  <a href="README.fr.md">Français</a> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>
<p align="center">
  <a href="https://github.com/kuderr/polka/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/kuderr/polka/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/kuderr/polka/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/kuderr/polka?label=Polka&color=36735c"></a>
</p>

<img src="site/media/en/board.png" alt="An Unreal Engine lighting board with the original references, notes and exercises.">

<p align="center">
  <a href="https://kuderr.github.io/polka/features-en.html"><b>Features</b></a> · Video guides in English<br>
  <a href="https://kuderr.github.io/polka/server-en.html"><b>Run on a server</b></a> · Linux, systemd and an SSH tunnel
</p>

The app, browser extension and [website](https://kuderr.github.io/polka/) support eight languages. Choose the app language in **Settings → General → Language**. The website follows your browser until you pick a language. Choose **System default** to reset it.

## Start with the sample

1. In an empty library, choose **Try the Unreal Engine example**. You’ll get six cards and a three-step plan for **Today**.
2. Paste a batch of links. Polka detects duplicates and fetches available titles and previews in the background.
3. Select cards and click **Add to board**. Press `N` for a sticky note, `C` to connect two blocks and `Shift+1` to fit the board.
4. Return to the shelf and drag a card onto **Today** in the project sidebar. The next time you open the list, you’ll pick up at the first unfinished step.

Choose [**Add → Folder**](docs/FOLDER_IMPORT.md) to copy a course folder. Check your selection on the **Map**. Open **Files skipped** to see duplicates and other reasons for skipping files.

Right-click a folder, a card selection, a study step or a board item to see its actions. You can also focus an item and press `Shift+F10`. Right-click a blank area to paste a link on the shelf or place a sticky note on the board.

[Set up folder sync](https://kuderr.github.io/polka/en.html#sync) · [Connect an agent](https://kuderr.github.io/polka/en.html#connect) · [Compare response times with 10,000–100,000 cards](https://kuderr.github.io/polka/en.html#speed)

## Install

On one computer, the desktop app is all you need. It includes the library, web interface and MCP server.

By default, the desktop app checks for changes daily and keeps one day of [backups](docs/BACKUPS.md). Share cards or a board as [a `.polka` file](docs/EXCHANGE.md).

| Platform | Download |
| --- | --- |
| Windows x64 · WebView2 | [Portable EXE](https://github.com/kuderr/polka/releases/latest/download/Polka.exe) · [Installer](https://github.com/kuderr/polka/releases/latest/download/Polka-Setup.exe) |
| macOS · Apple Silicon and Intel | [Universal DMG](https://github.com/kuderr/polka/releases/latest/download/Polka-macOS-universal.dmg) |
| Linux · Debian 12 x64 | [DEB package](https://github.com/kuderr/polka/releases/latest/download/Polka-linux-amd64.deb) |
| Chrome and Edge | [Extension ZIP](https://github.com/kuderr/polka/releases/latest/download/Polka-Extension.zip) |
| Self-hosting | [Optional server for all three platforms](https://github.com/kuderr/polka/releases/latest/download/Polka-Server.zip) |
| Source code | [Release ZIP](https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip) · [Current main branch](https://github.com/kuderr/polka/archive/refs/heads/main.zip) |

Windows binaries are unsigned and the macOS app is not notarized. Your OS may block the launch. Verify your download against the [SHA-256 checksums](https://github.com/kuderr/polka/releases/latest/download/SHA256SUMS.txt). On Debian, run `sudo apt install ./Polka-linux-amd64.deb` from the download directory.

Open your desktop library in a browser via **Settings → Library → Open in browser**. New items from the extension or MCP appear in the open window automatically. GitHub Pages only hosts the public product website.

## Working with sources

| Shelf | Study list |
| --- | --- |
| ![A project with folders and six reference cards](site/media/en/cards.png) | ![A lighting lesson and three steps for today](site/media/en/study.png) |
| Drag cards into folders, rearrange them or sort by date. | Reorder steps and check them off as you go. |

You can choose whether each folder shows items from its subfolders. **Gallery** displays images without cropping. Preview Markdown notes with tasks and links. Select a card on a board and choose **Focus → All connected items** to see the entire chain. Track progress on the board or in a study list you choose.

- Click **+** beside [**Smart collections**](docs/GUIDE.md#smart-collections) in the sidebar. Set filters for folder, tags, type or date. New matches appear automatically.
- Click the large [document preview](docs/PREVIEW.md#document-thumbnails) in a card to open the reader. Press `Z` for full screen. In the card, `I` shows or hides the details panel.
- Open **Where it’s used** in a card’s menu to jump to its folder, a study step or its position on a board.
- **Copy as Markdown** in the folder or list menu copies titles and links. Study lists include progress checkboxes. Notes and files contribute only their titles. Press `Shift+M` to copy selected cards.
- **Quick capture** opens from any app with `Ctrl+Shift+Space` while Polka is running. Start a five-minute clipboard session to collect several links, then review them before saving.
- Choose [**Reference window**](docs/REFERENCE.md) in the desktop app menu to keep a board on top. If the shortcut is available, toggle the window with `⌥⇧R` on Mac or `Alt+Shift+R` on Windows and Linux. Choose **Unlock board** to move cards and drag in images.
- **Search** with `Ctrl+K`. Toggle the sidebar with `Ctrl+B`. In the desktop app, `Ctrl+1` through `Ctrl+8` select tabs by position and `Ctrl+9` selects the last tab. Use `Alt+1` for Shelf, `Alt+2` for Gallery, `Alt+3` for List and `Alt+4` for Board. On macOS, use `⌘` for `Ctrl` and `⌥` for `Alt`. Reassign view shortcuts in **Settings → Shortcuts**.
- Choose **Light** or **Dark** in **Settings → General → Theme**. **System** follows your device’s appearance.

### Chrome and Edge

[Connect the unpacked extension](https://kuderr.github.io/polka/en.html#clipper). Open Polka on this computer and click Connect in the extension. Approve the connection in Polka if the six digits match.

**Default shortcuts** · `Alt+Shift+H` save the page or selected tabs · `Alt+Shift+J` save them with tags · `Alt+Shift+K` save with a screenshot · `Alt+Shift+L` save a video at the current time.

On Mac, use `Option` instead of `Alt`.

## Connect an agent

In the desktop app, open **Settings → Agents · MCP** and choose your agent from the list. You’ll see two blocks, each with a copy icon.

- For manual setup, copy the **Connection command** and run it in a terminal. If the block shows a configuration, add it to your client’s settings.
- To let your agent set up the connection, copy the **Agent prompt** and send it in chat.

Once connected, try asking for a study plan.

> Find three saved references on lighting in Unreal Engine. Suggest one practical exercise per source. Show me the plan before saving it.

By default, agents can read and add items. Moving cards to Trash requires **Full access**. MCP cannot empty Trash. Compatible clients offer `today`, `sources`, `study` and `board` prompts. See the [connection screen](site/media/en/preferences.png) or [examples for Codex, Claude Code, Cursor and other clients](docs/MCP.md).

### Standalone MCP server (optional)

On the library computer, run one command to install just the server. It verifies the release ZIP against its SHA-256 checksum and leaves your client settings unchanged.

**Windows x64 · PowerShell 5.1+**

```powershell
& { $p = "$env:TEMP\polka-$([guid]::NewGuid()).ps1"; try { Invoke-WebRequest -UseBasicParsing https://kuderr.github.io/polka/install.ps1 -OutFile $p -ErrorAction Stop; & $p } finally { [IO.File]::Delete($p) } }
```

**macOS · Linux x86_64**

```sh
curl -qfsSL --proto '=https' --proto-redir '=https' https://kuderr.github.io/polka/install.sh | sh
```

Use the printed path with `--mcp`. To register with Codex, use `-Client codex` or `--client codex`. [First launch and examples](docs/MCP.md#standalone-installation).

## Your data

Polka stores your library locally. Link previews make optional requests to public sites. An agent may send retrieved text to its model provider.

- **To sync without a server**, open **Settings → Library → Choose folder** on both computers. Choose a local folder in iCloud Drive, OneDrive, Dropbox or a similar service. Let it finish uploading from the first computer before selecting that same folder on the second one. Polka saves your files and library catalog there. Your cloud app transfers the files. Each computer keeps its own local SQLite database. Work on one computer at a time. If changes conflict, Polka saves both versions and asks you to choose one. The folder is unencrypted. [Folder setup and recovery](docs/FOLDERS.md).
- **For a one-time transfer**, use **Settings → Backup → Save ZIP**. Import the archive into an empty library, for example on a new Mac. Keep the ZIP safe because it includes your materials without encryption.
- **To share a single database across devices**, you can [run Polka on a Linux server](docs/SERVER.md) and connect through an SSH tunnel or private HTTPS. In the desktop app, open **Settings → Library → Connect to another library**.

## Development

Install Node.js 24.13+, Rust and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/). A server-only build does not require desktop libraries.

```sh
git clone https://github.com/kuderr/polka.git
cd polka
npm ci
npm start
```

Build the standalone server and run the tests from the project directory.

```sh
npm run server
npm test
npm run test:browser
npm run test:load
```

For the browser suite, install Chrome or run `npm exec -- playwright-core install chromium --no-shell` and set `CHROME_CHANNEL=chromium`. The desktop app runs on Tauri 2. React and shadcn/ui render the interface. Rust handles SQLite, the local HTTP server and MCP.

[Build guide](docs/GUIDE.md#development) · [Verification and performance](docs/STATUS.md) · [Site and releases](docs/PUBLISHING.md) · [Changelog](CHANGELOG.md) · [Third-party notices](docs/THIRD_PARTY.txt)

## License

Polka is available under the [MIT license](LICENSE). Retain the copyright and permission notices when distributing copies or substantial portions of the software. Third-party components retain their own licenses.
