# Run Polka on a server

The desktop app is enough for one computer. To work with the same library from several devices, run Polka as a background service on your Linux server.

**Who can connect?** One Polka process opens the library folder. Several browsers and desktop apps can connect at once. Anyone who can reach the server and has the contents of `access.key` can read, change, export and delete all your items. Polka generates the shared key automatically. On Linux you can also issue [individually revocable device keys](#device-keys).

## Run the standalone server

Use Linux x86_64 with glibc 2.36 or later, a working `systemd --user` session, `curl`, `unzip` and `sha256sum`. Sign in to the server as the Linux user who will own the library. Run the [installer](https://kuderr.github.io/polka/install.sh) without `sudo`.

```sh
curl -fsSL https://kuderr.github.io/polka/install.sh | sh -s -- --service
```

The installer downloads the latest release, checks the SHA-256 checksum against the release manifest and installs `~/.local/bin/polka-server`. It starts the service, checks that Polka responds and enables startup at login. It prints the local address and the **path** to the key file. The default library folder is `~/.local/share/Polka/Library`.

If another process has the same library open, save pending edits and stop that process first. Keep port `37841` free on the server.

## Manage the service

Run these commands **on the Linux server** as the user who installed Polka. A status of `active (running)` means the service is running. [systemctl reference](https://www.freedesktop.org/software/systemd/man/latest/systemctl.html)

| Action | Command |
| --- | --- |
| Check status | `systemctl --user status polka-server.service` |
| Stop now | `systemctl --user stop polka-server.service` |
| Start again | `systemctl --user start polka-server.service` |
| Check whether user services can run after logout | `loginctl show-user "$(id -un)" -p Linger` |

**Optional for an unattended server.** If the result is `Linger=no` and you need Polka to stay online after your last SSH session ends or start at boot before you log in, run the following command. It affects all services for this Linux user and may require administrator approval. [How user lingering works](https://www.freedesktop.org/software/systemd/man/latest/loginctl.html)

```sh
loginctl enable-linger "$(id -un)"
```

## Share one library across devices

Polka listens on `127.0.0.1` on your Linux server. That address always points to the computer you are using. Keep the port off the public internet.

### Connect through SSH

If you already have SSH access to the server, run this command **on the computer you want to work from**. Replace `user@host` with your Linux username and server address, keeping the `@` between them.

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:37842:127.0.0.1:37841 user@host
```

Once connected, open `http://127.0.0.1:37842/` on that computer. SSH forwards local port `37842` to port `37841` on the server. Each client computer needs its own tunnel. If SSH disconnects, run the command again. The tunnel and the Polka service are separate. [OpenSSH local forwarding](https://man.openbsd.org/ssh.1#L)

### Use an existing private HTTPS address

If you already run an HTTPS reverse proxy on the server, you can use it instead of SSH. Configure the proxy to accept requests only from your private network and forward them to `127.0.0.1:37841`. Use a certificate your devices trust and keep authorization headers out of logs. Your network administrator can provide the HTTPS address. [Caddy reverse proxy settings](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

### Catalog transfer

On the first shelf load, Polka can stream the compact catalog with Zstandard or gzip when the browser advertises support. Direct connections to the same loopback port skip compression. The SSH example above uses a different local port, so it qualifies for compression. A reverse proxy that rewrites the host to the server's own loopback address and port may disable this optimization. Authentication works the same either way.

Grid and list views can request smaller covers for compact tiles. The server keeps up to 8 MiB of encoded tiles in memory per library, with at most 256 entries and four concurrent resize jobs. Original downloads, backups and folder transfers use the stored files.

[PDF and video thumbnails](PREVIEW.md#pdf-and-video-thumbnails) can request individual byte ranges from `GET /api/media/{hash}`. This uses the same authorization header and media permissions as a full download. A reverse proxy must preserve the `Range` request header and the `206` status, `Content-Range` and `Content-Length` on a partial response. Polka cancels an unexpected full response before reading its body and disables further range probes on that connection.

## Sign in with a key

On the Linux server, open `access.key` at the path printed by the installer. By default, the file is `~/.local/share/Polka/Library/access.key`. Copy its entire contents privately. Keep the key out of commands, URLs, screenshots and messages.

- **Browser.** Open `http://127.0.0.1:37842/` with the SSH tunnel active, or use your private HTTPS address. Paste the key into **Access key** and click **Sign in**. The browser remembers the key in your profile for that address. On a shared computer, choose **Settings → Sign out** and close all Polka tabs. Closing a tab alone leaves you signed in. [How browser storage works](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)
- **Desktop app.** Choose **Settings → Library → Connect to another library**. Enter the same address and sign-in key and click **Connect**. Use an address without a path, query or fragment. Your local library stays on disk. To switch back, choose **On this computer** in the same panel.
- **Browser extension.** After signing in, use **Settings → Extension → Copy connection**. The extension uses a separate key, `capture.key`, to add items or attach a quote or screenshot to a card. It cannot read your library or sign you in.

All clients work with the same data. To alternate between computers while offline, see [folder sync](FOLDERS.md). If a connection drops during editing, keep your draft open and save it when you reconnect.

## Device keys

These commands require the **standalone Linux server**. The desktop app uses its own keys.

Run the commands on the server as the Linux user who owns the library. Use the same `POLKA_DATA` as the service if you chose a custom directory. Start the new server once to initialize the library. You can leave it running while managing keys. Device administration is available only through the local executable.

### Connect a device

1. Use a distinct name for each browser or desktop installation. From the directory containing the server binary, run the following command.

   ```sh
   ./polka-server --device add "Phone" --output "$HOME/polka-phone.key"
   ```

2. The command creates a new file readable only by the owner. Use an absolute path outside the library. Existing files are never overwritten. Transfer the key privately to the device and use it in place of `access.key` when [signing in](#sign-in-with-a-key). Keep it out of command arguments, screenshots, URLs and logs. Remove the transfer copy once you have saved the key securely.
3. If you also use the extension, copy its connection from the newly signed-in device. The extension gets its own add-only key linked to this device. A browser link opened from the desktop app uses the same device access.

Each device key grants access to the whole library, including reading, editing, deleting and exporting materials. The owner key is required to restore an archive, change global preview settings or change MCP permissions. Device names identify issued keys. Anyone who copies a key can use it elsewhere.

### Revoke a device

List the registered devices. Replace `DEVICE_ID` in the second command with the ID from the first column.

```sh
./polka-server --device list
./polka-server --device revoke DEVICE_ID
```

Revocation blocks subsequent requests using the device key, its extension key and unredeemed browser links. Other devices stay connected. A request already in progress may finish. Data already displayed or exported stays on the client.

The private library folder holds `devices.json` with IDs, names, creation times and key verifiers, and `devices.lock` for concurrent changes. The registry allows up to 64 devices. Neither file is part of ZIP exports or folder sync. To replace a lost key, revoke its ID and issue another key.

**Previously shared credentials still work.** If the device had the shared keys, [replace those keys](#replace-a-key) too. Changing the shared keys leaves the device registry intact. Anyone with shell access to the Linux account that owns Polka can read the owner key or issue a new device key. Review that access separately.

## Replace a key

Signing out clears the saved key for that browser profile and address. Replacing the shared key revokes it on **every device**.

1. Save pending edits. On the server, run `systemctl --user stop polka-server.service`.
2. Move the affected key files to a private folder outside the library. Leave `polka.sqlite` and the `files/` folder in place.
   - To replace the sign-in key, move `access.key`. If someone else may have obtained it, move `capture.key` too. A signed-in client can retrieve the extension key.
   - If only the extension key leaked, move just `capture.key`.
3. Run `systemctl --user start polka-server.service`. Polka generates new keys for the missing files. Your cards and attachments stay in place.
4. Sign in again in each browser and reconnect remote apps. If a remote app cannot connect, choose **Return to local library** and set up the [connection](#sign-in-with-a-key) again. If you replaced `capture.key`, copy a fresh connection for each extension.

## If you cannot connect

| Symptom | What to check |
| --- | --- |
| No systemd user session | Sign in directly as the user who installed Polka. Check that `systemctl --user` works for that account. |
| Server fails to start | Check the service status. Another process may have the library open or be using port `37841`. |
| Server unavailable after SSH logout | Check the [user service settings](#manage-the-service). |
| Page fails to load | Check the server status and the SSH connection. Use port `37842` on the client. If the port is busy, choose a free local port in both the tunnel command and the browser address. |
| Key rejected | Check the address and copy the contents of the current `access.key` for that library. The file path and extension key cannot sign you in. |

## Data directories and keys

| What | Default Linux path |
| --- | --- |
| Server executable | `~/.local/bin/polka-server` |
| User service | `~/.config/systemd/user/polka-server.service` |
| Library | `~/.local/share/Polka/Library` |
| Full sign-in key | `~/.local/share/Polka/Library/access.key` |
| Extension key | `~/.local/share/Polka/Library/capture.key` |

The installer respects `XDG_CONFIG_HOME` and `XDG_DATA_HOME`. To choose a different library, export `POLKA_DATA` with an absolute path **before installing**. The service records that directory. Use a private, dedicated folder. Never edit the live `polka.sqlite` database by hand or sync the working directory through a cloud drive. The `files/` folder contains attachments and covers.

### Schedule local backups

To enable automatic backups, set `POLKA_BACKUP_DIR` to an existing absolute path accessible to the service account. Use a directory separate from the working library and any synchronization folder. Restart the server with that setting to enable [daily backups](BACKUPS.md#standalone-server). Removing the setting stops the worker on the next start. Existing snapshots stay on disk.

### Run a second library

To inspect a backup without changing the live library, use a separate directory and port. The following command starts a temporary [systemd user service](https://www.freedesktop.org/software/systemd/man/latest/systemd-run.html) on the same Linux server. Choose a new directory if `Polka/Inspection` already contains data.

```sh
systemd-run --user --unit=polka-inspection \
  --setenv=POLKA_DATA="$HOME/.local/share/Polka/Inspection" \
  --setenv=POLKA_BIND=127.0.0.1:37843 \
  "$HOME/.local/bin/polka-server"
```

Use a separate SSH tunnel with local port `37844` and server port `37843`. Sign in at `http://127.0.0.1:37844/` with the key in the inspection folder. Choose **Settings → Backup → Restore** before adding anything. To stop the temporary service, run `systemctl --user stop polka-inspection.service`. The inspection folder stays on disk.

## Boards and MCP

Choose **Settings → Backup → Save ZIP** before updating the server and clients. The backup includes attachments and covers and excludes access keys. Keep the unencrypted archive private.

For [ZIP and sync formats](FOLDERS.md#transfer-formats), see the folder guide. After a restore or library replacement, ask agents to read the new library ID and versions. MCP access, client settings, retry records and board history stay local.

If another client saves a different version of a board, choose **Save a copy** to keep your edits or **Open from library** to load the server’s version. Keep the tab open until Polka confirms the save. If space is available, Polka keeps a local draft in your browser profile.

### Connect an agent on the server

Configure the agent client on the library host to start the matching `polka-server --mcp` executable as the library owner. Use the same `POLKA_DATA` as the service. Start the regular server once first to create or migrate the profile. The client communicates over standard input and output. A browser connection or SSH tunnel on another computer does not change which library a local MCP process opens.

The owner sets **Settings → Agents · MCP → Library access**. Plain `--mcp` allows at most reading and adding. Use `--mcp --read-only` for inspection. Editing requires both owner approval and `--mcp --access read_write`. Trash, board version recovery and tag merging require **Full access** and `--mcp --access full`. Refresh the client’s tool list after a change. Check `library_overview.access` before writing.

Keep the service reachable on loopback for writes while it owns the library. Polka checks the session and the required permission on its private local route. Keep `polka-mcp.session` and every key file private. No public MCP endpoint, sign-in key or device key is needed in the client configuration. When the service is stopped, MCP can still read the existing database and takes the instance lock for each write. To disable access, choose **Off** in the owner settings. See the [MCP guide](MCP.md) for the tool reference, previews and recovery.

## Limits

Each attachment can be up to 128 MiB and each note up to 1 MiB. ZIP backups and folder sync allow up to 16 GiB of unique attachments per snapshot. The catalog must be smaller than 128 MiB. The entire ZIP, including the catalog and ZIP records, can be up to 17 GiB.

Large web exports need enough memory in the browser. Use the desktop app with a local library for large backups. The web app supports batch pasting and file uploads. Use the desktop app for the system-wide **Quick capture** shortcut and temporary clipboard capture from other apps.

## Remove the service

Save pending edits first. The command below stops Polka and removes automatic startup. The executable, library and keys stay on disk. If you used a custom `POLKA_DATA` or `--install-dir` during installation, use the same settings for removal.

```sh
curl -fsSL https://kuderr.github.io/polka/install.sh | sh -s -- --remove-service
```
