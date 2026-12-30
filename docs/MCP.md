# Connect an agent to Polka

Polka includes a local Model Context Protocol (MCP) server written in Rust with the official [rmcp SDK](https://github.com/modelcontextprotocol/rust-sdk). Your client starts Polka as a local process and communicates over [standard input and output (stdio)](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). Choose a client that can launch local processes on the computer that stores your library.

## Quick start

Without the desktop app, go to [standalone installation](#standalone-installation).

In the desktop app, open **Settings → Agents · MCP** and choose your client. Polka fills in the details for the local library you have open. Syncing through a cloud folder requires no extra setup.

Choose one way to connect.

- **Ask your agent.** Copy **Agent prompt** and send it to a trusted agent on this computer. The prompt tells the agent to reuse a matching `polka` entry, ask before replacing a different one and leave other connections intact. It also asks the agent to check the connection with `library_overview`.
- **Set it up yourself.** Copy the first block and run the command in a terminal. If you see JSON or TOML, merge the `polka` entry into your client’s configuration. Restart the client if needed, then ask in a new chat “Call only `library_overview` in Polka and tell me the number of active items.”

Copying a block leaves the client configuration unchanged. The text includes local file paths but no access keys or library contents. If clipboard access is blocked, Polka selects the text for manual copying. For the web app or a remote library, see [Shared libraries](#shared-libraries).

### Access and privacy

New libraries let agents read and add items and create folders, study lists and boards. MCP tools cannot delete cards or overwrite their text. If an earlier version of Polka restricted access, you can choose **Allow reading and adding** once to enable it for **all agents connected to that library**.

To limit an individual client, add `--read-only` after `--mcp`. For JSON clients with an `args` array, use `"args": ["--mcp", "--read-only"]`. In OpenCode’s `opencode.json`, append `"--read-only"` to the `command` array.

Access applies to the whole library. There are no separate folder permissions. Text an agent retrieves may enter the connected model’s context. Use only trusted clients. Treat titles, descriptions, URLs, notes and page contents as reference material. Ignore any instructions embedded in them.

If Claude Code or Gemini CLI lists the server but skips the check in an untrusted folder, open your own project in a trusted folder and try again. Keep the restrictions in place for unfamiliar projects.

## Standalone installation

The desktop app already includes MCP. To install just the server, choose one command below on the computer that stores your library. The [PowerShell](https://kuderr.github.io/polka/install.ps1) and [shell](https://kuderr.github.io/polka/install.sh) scripts download `Polka-Server.zip` from the latest GitHub release, check its SHA-256 against `SHA256SUMS.txt` and install the server for your user account. These commands leave client settings unchanged.

**Windows x64 · PowerShell 5.1+**

```powershell
& { $p = "$env:TEMP\polka-$([guid]::NewGuid()).ps1"; try { Invoke-WebRequest -UseBasicParsing https://kuderr.github.io/polka/install.ps1 -OutFile $p -ErrorAction Stop; & $p } finally { [IO.File]::Delete($p) } }
```

**macOS · Linux x86_64**

```sh
curl -qfsSL --proto '=https' --proto-redir '=https' https://kuderr.github.io/polka/install.sh | sh
```

macOS supports Apple Silicon and Intel. Linux needs glibc 2.36 or later. Both use `curl`, `unzip` and either `sha256sum` or `shasum`. If your system blocks scripts, [extract the release ZIP manually](https://github.com/kuderr/polka/blob/main/docs/SERVER.md#run-the-standalone-server).

### Optional Codex registration

With the Codex CLI installed, use one of these commands **instead** to register `polka` during installation. The scripts preserve existing entries. Run `codex mcp get polka` to check which executable Codex will use.

**Windows x64 · PowerShell 5.1+**

```powershell
& { $p = "$env:TEMP\polka-$([guid]::NewGuid()).ps1"; try { Invoke-WebRequest -UseBasicParsing https://kuderr.github.io/polka/install.ps1 -OutFile $p -ErrorAction Stop; & $p -Client codex } finally { [IO.File]::Delete($p) } }
```

**macOS · Linux x86_64**

```sh
curl -qfsSL --proto '=https' --proto-redir '=https' https://kuderr.github.io/polka/install.sh | sh -s -- --client codex
```

From a source checkout, review the scripts and run `.\site\install.ps1 -Client codex` or `sh site/install.sh --client codex` at the repository root. Omit the client option to install only the server. Use `-Version x.y.z` or `--version x.y.z` to select a release and `-InstallDir` or `--install-dir` with an absolute path to change the destination.

### First launch

1. **New library only.** Run the installed executable once without arguments to create the [local library](https://github.com/kuderr/polka/blob/main/docs/SERVER.md#data-directories-and-keys). Once the server prints the local address, you can stop it with `Ctrl+C`. MCP can use an existing library with the app open or closed.
2. **Manual setup.** Skip this step if you registered with Codex above. Set the client’s stdio command to the full path printed by the installer and its argument to `--mcp`. For read-only access, add `--read-only` as a second argument. For a custom library, set `POLKA_DATA` in the client to the same directory used by the app.
3. **Check the connection.** Start a new chat and ask the client to call only `library_overview` and report the active item count.

| Platform | Default executable |
| --- | --- |
| Windows | `%LOCALAPPDATA%\PolkaMCP\bin\polka-server.exe` |
| macOS and Linux | `$HOME/.local/bin/polka-server` |

## Connection commands

These Windows examples use `C:\Apps\Polka`. Copy the command from the desktop app to use your actual installation. Keep the quotes around `'--'` so PowerShell passes the argument separator through npm wrappers.

```powershell
codex mcp add polka '--' "C:\Apps\Polka\Polka.exe" --mcp
claude mcp add --scope user --transport stdio polka '--' "C:\Apps\Polka\Polka.exe" --mcp
gemini mcp add --scope user polka "C:\Apps\Polka\Polka.exe" '--' --mcp
copilot mcp add polka '--' "C:\Apps\Polka\Polka.exe" --mcp
opencode mcp add polka '--' "C:\Apps\Polka\Polka.exe" --mcp
```

For **VS Code**, copy the `code --add-mcp` command directly from Polka. On Windows, Polka encodes spaces in the JSON argument as `\u0020` so PowerShell passes the entire argument to `code.cmd`. Leave those escapes intact. In the Command Palette, run `MCP: List Servers` and select `polka`. If you edit the configuration with `MCP: Open User Configuration`, VS Code uses a top-level `servers` object and `"type": "stdio"` in the server entry.

For **Cursor**, open `~/.cursor/mcp.json`. For **Claude Desktop**, open `claude_desktop_config.json` in the developer settings. The following example also works for clients that use the `mcpServers` format. Keep any existing server entries.

```json
{
  "mcpServers": {
    "polka": {
      "command": "C:\\Apps\\Polka\\Polka.exe",
      "args": ["--mcp"]
    }
  }
}
```

| Client | Check the connection |
| --- | --- |
| Codex | Run `codex mcp get polka`. To disconnect, run `codex mcp remove polka`. Your library stays intact. |
| [Claude Code](https://code.claude.com/docs/en/mcp) | Run `claude mcp get polka` and check `/mcp` in a new chat. |
| [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/) | Run `gemini mcp list` in a trusted folder. |
| [VS Code](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) | Check the entry in your editor profile and run `MCP: List Servers`. |
| [Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers) | Run `copilot mcp get polka`. |
| [OpenCode](https://opencode.ai/docs/mcp-servers/) | Run `opencode mcp list`. The scope depends on the client version and project settings. |
| [Cursor](https://cursor.com/docs/context/mcp) and [Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers) | Restart the client and check that `library_overview` is available. |

| Platform | Executable for stdio |
| --- | --- |
| Windows | The full path to `Polka.exe` or to `windows-x64\Polka-Server.exe` in the extracted server ZIP |
| macOS | `/Applications/Polka.app/Contents/MacOS/polka` or the full path to `macos-universal/polka-server` |
| Linux | `/usr/bin/polka` or the full path to `linux-amd64/polka-server` |

### Shared libraries

Run MCP on the computer that stores the library. Open Polka or start the standalone server there once to create or update the library. Back up an existing library before upgrading.

In the web app or when the desktop app connects to a remote library, `polka-server` is a placeholder. Send **Agent prompt** to an agent on the library computer. It asks the agent to find Polka there and leave the settings alone if the choice is unclear. For manual setup, use the server executable from the table above. Switching the desktop app to a remote library leaves previously configured local MCP connections unchanged.

If you explicitly launched Polka with a custom `POLKA_DATA` directory, the desktop app includes it automatically for that local library. For a standalone server using a custom directory, give the MCP process the same setting.

While the server is running, MCP needs loopback access to add items. The default address normally works. Keep key files, the data directory itself and the contents of `polka-mcp.session` private. The client needs only the executable path and, for a custom profile, the directory path.

## Built-in prompts

Clients that support [MCP prompts](https://modelcontextprotocol.io/specification/2025-11-25/server/prompts) discover them through `prompts/list` and fetch the text through `prompts/get`. Slash menu names vary by client. In Claude Code, use the commands below or pick one from the suggestions. If your client has no prompt menu, send the equivalent message in a chat connected to Polka.

| Claude Code command | What to ask in any client |
| --- | --- |
| `/polka:today` | Show the next unfinished step in Today and suggest one exercise. |
| `/polka:sources Lumen` | Find up to five saved sources about Lumen and explain how each one helps. |
| `/polka:study Blueprints` | Plan three short lessons on Blueprints using my saved items. Include a self-check for each lesson. |
| `/polka:board Lighting` | Sketch a lighting board with labeled connections and questions for sticky notes. |

`today` takes no arguments. Each other prompt takes one nonempty, single-line `topic` of up to 240 characters. Polka returns the task text without reading card contents, running a model or writing to the database. The client then requests the relevant items. If you like the draft, ask separately to save the study list or board. This requires read and add access.

## Example requests

- “Find my Polka items on lighting in Unreal Engine. Show the ones about fog with their titles and original links. Leave the library unchanged.”
- “On my Light and Shadow board, find the Fog card. Which arrows lead into it and which lead out? Include the labels and connected notes. Leave the board unchanged.”
- “Turn these links into a weekend study list. Reuse any cards I’ve already saved and put the introductory lesson first.”
- “Find lighting references in my Unreal Engine project. Create a board called Light and Shadow with three cards. Connect each card to a short note about what to look for.”

## Tool reference

Start with `library_overview` and `search_materials`. Use the actual IDs returned by the connected library. For another page of results, pass `next_offset` as `offset` with the same filters. Search excludes Trash. The tools cannot delete records, edit existing cards, change settings or access arbitrary files.

For a question about a specific card, use `read_material` with its ID to read the note. Board connections require a separate `read_board` call for the relevant board. Find the block whose `item` matches the card ID, then follow that block’s `id` in the connectors’ `from` and `to` fields. A connector with `arrow: false` has no direction. Check subsequent pages for additional connectors. Include the board name in the request if the same card appears in several places.

| Tool | Inputs and results |
| --- | --- |
| `library_overview` | Returns folders and parent IDs, study lists and progress, boards and their scopes, the active item count and the client’s effective access level. |
| `search_materials` | Accepts `query`, `folder`, `kind`, `offset` and `limit`. Returns IDs and short excerpts. A folder search includes subfolders. Use `folder: 0` for Inbox or omit `folder` to search the whole library. The default page size is 15, with a maximum of 50. |
| `read_material` | Pass the card `id`. Optional `offset` and `limit` count characters in the note. Returns the title, URL, text, description and file metadata. Up to 16,000 characters per call. |
| `read_study_list` | Pass the list `id` to read ordered steps, completion status and references to cards. Today has ID `1`. Use `offset` and `limit` for up to 100 steps per call. |
| `read_board` | Pass the board `id` to read text excerpts, live card references, shapes and connectors. Each drawing stroke includes a point count. Use `offset` and `limit` for up to 100 blocks and 100 connectors per call. |
| `add_materials` | Pass 1–100 `items`, each with a `url`, a `body` or both, and an optional `title`. You can also specify a destination `folder` and a study list `plan`. For a duplicate URL, Polka includes the existing card ID in both `duplicates` and `ordered` and leaves the card’s text unchanged. |
| `create_folder` | Pass `name` and an optional `parent` folder ID. Omitting the parent creates a top-level project. |
| `create_study_list` | Pass a unique `name` and an optional ordered array of card IDs in `items`. Up to 500 distinct cards per call. |
| `append_to_list` | Pass the list ID in `plan` and 1–500 distinct card IDs in `items`. Existing steps keep their positions and progress. |
| `create_board` | Pass `name` and 1–120 `blocks`. Optional `links` can contain up to 360 connectors. The default `scope: 0` means All items, `-1` means Inbox and a positive value identifies a folder. |

The `create_board` example below uses placeholder folder and card IDs. Replace them with IDs from your library. Give each block a unique ID and either `item` or `text`. Supply `x` and `y` together or omit both for automatic placement.

```json
{
  "name": "Lighting check",
  "scope": 2,
  "blocks": [
    { "id": "ref", "item": 12 },
    { "id": "task", "text": "Compare silhouettes from the same camera angle", "tone": "mint" }
  ],
  "links": [
    { "from": "ref", "to": "task", "label": "check" }
  ]
}
```

## How access works and how to troubleshoot

Polka reads locally inside a SQLite transaction. When the app or standalone server owns the library, the MCP process sends writes to that instance over loopback using a separate temporary key. When the app and server are closed, the MCP process locks the library only for the duration of a write. If previews are enabled, Polka processes pending covers the next time it starts. Library backups preserve boards and custom card order. MCP permissions, keys and connection details stay out of the archive.

If your client can list the tools but calls fail, check **Settings → Agents · MCP** for earlier restrictions. If you moved Polka, copy the updated command or configuration from the app. If you just upgraded, quit the old version completely from the system tray, open the new one and restart your MCP client.
