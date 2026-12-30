# Polka

A free local library for links, notes and files. Save references, connect them on a board and build a study plan. No account required.

[Website](https://kuderr.github.io/polka/en.html) · [Download](https://github.com/kuderr/polka/releases/latest) · [Release source](https://github.com/kuderr/polka/releases/latest/download/Polka-Source.zip) · [Main ZIP](https://github.com/kuderr/polka/archive/refs/heads/main.zip) · [Русский](README.md)

![A Polka board linking Unreal Engine lighting references, notes and exercises](site/media/en/board.png)

Polka and its website are available in eight languages. Choose yours under **Settings → General → Language**.

[Русский](https://kuderr.github.io/polka/) · [English](https://kuderr.github.io/polka/en.html) · [Español](https://kuderr.github.io/polka/es.html) · [Português (Brasil)](https://kuderr.github.io/polka/pt-br.html) · [Deutsch](https://kuderr.github.io/polka/de.html) · [Français](https://kuderr.github.io/polka/fr.html) · [日本語](https://kuderr.github.io/polka/ja.html) · [简体中文](https://kuderr.github.io/polka/zh-cn.html)

## Start with the sample

1. In an empty library, choose **Try the Unreal Engine example**. You’ll get six cards and a three-step plan for **Today**.
2. Paste a batch of links. Polka detects duplicates and fetches available titles and previews in the background.
3. Select cards and click **Add to board**. Press `N` for a sticky note, `C` to connect two blocks and `Shift+1` to fit the board.
4. Drag a card onto **Today**. The next time you open the list, you’ll pick up at the first unfinished step.

## Install

On one computer, the desktop app is all you need. It includes the library, web interface and MCP server.

| Platform | Download |
| --- | --- |
| Windows x64 · WebView2 | [Portable EXE](https://github.com/kuderr/polka/releases/latest/download/Polka.exe) · [Installer](https://github.com/kuderr/polka/releases/latest/download/Polka-Setup.exe) |
| macOS · Apple Silicon and Intel | [Universal DMG](https://github.com/kuderr/polka/releases/latest/download/Polka-macOS-universal.dmg) |
| Linux · Debian 12 x64 | [DEB package](https://github.com/kuderr/polka/releases/latest/download/Polka-linux-amd64.deb) |
| Chrome and Edge | [Extension ZIP](https://github.com/kuderr/polka/releases/latest/download/Polka-Extension.zip) |
| Self-hosting | [Optional server for all three platforms](https://github.com/kuderr/polka/releases/latest/download/Polka-Server.zip) |

Windows binaries are unsigned and the macOS app is not notarized. Your OS may block the launch. Verify your download against the [SHA-256 checksums](https://github.com/kuderr/polka/releases/latest/download/SHA256SUMS.txt). On Debian, run `sudo apt install ./Polka-linux-amd64.deb` from the download directory.

Open your desktop library in a browser via **Settings → Library → Open in browser**. New items from the extension or MCP appear in the open window automatically. GitHub Pages only hosts the public product website.

## Working with sources

| Shelf | Study list |
| --- | --- |
| ![A project with folders and six reference cards](site/media/en/cards.png) | ![A lighting lesson and three steps for today](site/media/en/study.png) |
| Drag cards into folders, rearrange them or sort by date. | Reorder steps and check them off as you go. |

- Open **Where it’s used** in a card’s menu to jump to its folder, a study step or its position on a board.
- **Copy as Markdown** in the folder or list menu copies titles and links. Study lists include progress checkboxes. Notes and files contribute only their titles. Press `Shift+M` to copy selected cards.
- **Quick capture** opens from any app with `Ctrl+Shift+Space` while Polka is running. Start a five-minute clipboard session to collect several links, then review them before saving.
- **Search** with `Ctrl+K`. Use `Ctrl+B` for the project tree and `Ctrl+1/2/3` for the desktop shelf, list and board. Use `⌘` instead of `Ctrl` on macOS. Reassign keys in **Settings → Shortcuts**.

### Chrome and Edge

Connect the unpacked extension using **Settings → Extension**. Press `Alt+Shift+L` to save a page or `Alt+Shift+U` to include a screenshot. You can also save a quote or a group of tabs.

**`Alt+Shift+V`** saves a link to the current playback time on YouTube, supported Vimeo players and video files opened directly in the browser. On macOS, use `Option` instead of `Alt`. Change extension shortcuts in the browser.

## Connect an agent

Open **Settings → Agents · MCP** and choose your agent from the list. You’ll see two blocks, each with a copy icon.

- For manual setup, copy the **command** and run it in a terminal. If the block shows a configuration, add it to your client’s settings.
- To let your agent set up the connection, copy the **Agent prompt** and send it in chat.

Once connected, try asking for a study plan.

> Find three saved references on lighting in Unreal Engine. Suggest one practical exercise per source. Show me the plan before saving it.

By default, agents can read and add items. MCP cannot delete them. Compatible clients offer `today`, `sources`, `study` and `board` prompts. See the [examples for Codex, Claude Code, Cursor and other clients](docs/MCP.md).

## Your data

Polka stores your library locally. Link previews make optional requests to public sites. An agent may send retrieved text to its model provider.

- **To sync without a server**, open **Settings → Library → Choose folder** on both computers. Choose a local folder in iCloud Drive, OneDrive, Dropbox or a similar service. Let it finish uploading from the first computer before selecting that same folder on the second one. Polka saves your files and library catalog there. Your cloud app transfers the files. Each computer keeps its own local SQLite database. If changes conflict, Polka keeps both versions and asks you to choose the primary one.
- **For a one-time transfer**, use **Settings → Backup → Save ZIP**. Import the archive into an empty library, for example on a new Mac. Keep the ZIP safe because it includes your materials without encryption.
- **To share a single database across devices**, you can [run your own server](docs/SERVER.md) behind trusted HTTPS. In the desktop app, open **Settings → Library → Connect to another library**.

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

For the browser suite, install Chrome or run `npm exec -- playwright-core install chromium --no-shell` and set `CHROME_CHANNEL=chromium`. See the [build guide](docs/GUIDE.md), [MCP reference](docs/MCP.md), [site and release process](docs/PUBLISHING.md) and [third-party notices](docs/THIRD_PARTY.txt).

## License

Polka is available under the [MIT license](LICENSE). Retain the copyright and permission notices when distributing copies or substantial portions of the software. Third-party components retain their own licenses.
