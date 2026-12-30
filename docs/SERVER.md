# Use Polka in a browser

## Open the web app from Polka

1. Start the Polka desktop app.
2. Open **… → Settings → Library → Open in browser**.
3. Your browser opens the same library. The sign-in link works once and expires after one minute. If it expires, open the web app again from Polka.

The desktop app serves the web interface and API. You can hide the window in the system tray. If you quit Polka completely, the local web app will be unavailable until you start Polka again. Changes appear automatically in other windows. With an older server, they may take a few seconds or appear when you switch back to the window.

## Run the standalone server

Each executable in `Polka-Server.zip` includes the web app. You can run it without Node.js, a separate database server or third-party API keys. Extract the archive and open a terminal in the extracted folder.

| Platform | Command |
| --- | --- |
| Windows x64, PowerShell | `.\windows-x64\Polka-Server.exe` |
| macOS, Apple Silicon or Intel | `./macos-universal/polka-server` |
| Linux x86_64 with glibc 2.36 or later | `./linux-amd64/polka-server` |

If extraction removed the executable bit on macOS or Linux, run `chmod +x` followed by the path to the executable. Windows builds have no publisher signature. The macOS build has an ad hoc signature and has not been notarized by Apple. Your system may ask for confirmation or block the launch.

1. To use the desktop app’s local library, quit Polka completely from Settings or the system tray. Only one process can own a data directory at a time.
2. Run the command for your platform. The terminal prints the server address and the path to `access.key`. By default, the server listens only on this computer at `http://127.0.0.1:37841/`.
3. Open that address in your browser. Paste the contents of `access.key` into **Access key** and click **Sign in**. The browser saves the key in your profile. On a shared computer, use **Settings → Sign out** before leaving. Closing the tab leaves you signed in.
4. Before moving your data, use **Settings → Backup → Save ZIP**. To stop the server, press `Ctrl+C` in the terminal.

## Data directories and keys

| Platform | Default directory |
| --- | --- |
| Windows | `%LOCALAPPDATA%\Polka\Library` |
| macOS | `~/Library/Application Support/Polka/Library` |
| Linux | `${XDG_DATA_HOME:-~/.local/share}/Polka/Library` |

- Set `POLKA_DATA` to use a different data directory. Choose a dedicated directory accessible only to the library owner. On Unix, Polka sets permissions to `0700` for a new or empty directory. Avoid pointing it at a shared working directory or your entire home directory.
- Set `POLKA_BIND` to choose the standalone server’s address and port. The desktop app always uses loopback. If its default port is busy, it picks a free one. In that case, copy the connection details from **Settings → Extension** again and reconnect the browser extension.
- `polka.sqlite` stores cards, folders, study lists, custom card order and boards. `files/` contains originals and covers. Never edit the live SQLite database by hand or sync the working directory through a cloud drive.
- `access.key` grants full access to the library. `capture.key` lets the extension add items or add a quote or screenshot to an existing card. It cannot read the library. Keep both keys private. To revoke a key, stop the process, move the corresponding file to a private location outside the library, then restart the server and update the affected connections.
- A ZIP backup includes text, URLs, files, folders, study steps, progress, custom order and boards. Access keys stay on the device. Polka leaves working data and backups unencrypted. Store them on a protected drive.

## Run a second library

Use a separate data directory and a free port to open two libraries at once. These examples start an empty library if `SecondLibrary` is new. Open a fresh terminal in the extracted server folder so the settings apply only to that session.

On Windows, use PowerShell.

```powershell
$env:POLKA_DATA = Join-Path $env:LOCALAPPDATA 'Polka\SecondLibrary'
$env:POLKA_BIND = '127.0.0.1:37842'
.\windows-x64\Polka-Server.exe
```

On Linux, use the following command.

```sh
POLKA_DATA="$HOME/.local/share/Polka/SecondLibrary" POLKA_BIND=127.0.0.1:37842 ./linux-amd64/polka-server
```

Open `http://127.0.0.1:37842/` and sign in with the second library’s `access.key`. To inspect a backup, choose **Settings → Backup → Restore** before adding anything.

## Share one library across devices

Choose a computer that can stay online to host your library. If you are starting with an existing ZIP, use **Settings → Backup → Restore** before adding the first item. Polka restores backups only into an empty library. It must have no cards, including items in Trash, no projects or folders, no boards and no study lists besides the built-in **Today** list.

Use a trusted HTTPS address without a path, query or fragment for remote clients. Keep the server listening on `127.0.0.1`. You can run an HTTPS reverse proxy on the same host, restrict access to your private network and disable logging of sensitive headers. Keep port `37841` off the public internet and avoid sending plain HTTP over an open network. An existing private tunnel to the loopback address also works.

If you already use Caddy, the following example forwards requests to Polka. Replace the example hostname with your own domain and use a valid certificate trusted by your devices. Configure network access restrictions separately.

```caddy
polka.example.org {
    reverse_proxy 127.0.0.1:37841
}
```

On the second computer, open **Settings → Library → Connect to another library** in the desktop app. Enter the trusted server’s address and full sign-in key. To return to the local library, choose **On this computer** in the same panel. Your local database stays on disk. In a browser, open the same HTTPS address and sign in. Connect the browser extension to the intended server separately.

All clients work with the same database. If you need to alternate between computers while offline, use [folder sync](https://github.com/kuderr/polka/blob/main/docs/FOLDERS.md). If your connection drops while editing, keep the draft open and save it when you reconnect. If two clients edit the same card, Polka warns you about the conflict. Copy your edits before reopening the editor.

## Boards and MCP

Back up the library before updating the server and clients. Polka 1.4 uses version 3 of both the SQLite schema and the ZIP format. It can also restore archives in formats 1 and 2. Upgrade every receiving device before transferring a library. A 1.3 reader skips the optional board completion marks added in 1.4.

If another client saves a different version of a board, choose **Save a copy** to keep your edits or **Open from library** to load the server’s version. Keep the tab open until Polka confirms the save. If space is available, Polka keeps a local draft in your browser profile.

For MCP, run `polka-server --mcp` on the host with the same data directory. The agent client starts a local process over standard input and output. No public MCP endpoint is required. The file `polka-mcp.session` contains a temporary key for sending additions to the running instance. Keep that file private. Check access under **Settings → Agents · MCP**. See the [MCP guide](MCP.md) for client setup and examples.

## Limits

Polka is a single-owner library with no separate user accounts or roles. Each attachment can be up to 128 MiB and each note up to 1 MiB. ZIP backups and folder sync allow up to 16 GiB of unique attachments per snapshot. The catalog must be smaller than 128 MiB. The entire ZIP, including the catalog and ZIP records, can be up to 17 GiB.

Large web exports need enough memory in the browser. Use the desktop app with a local library for large backups. The web app supports batch pasting and file uploads. Use the desktop app for the system-wide **Quick capture** shortcut and temporary clipboard capture from other apps.
