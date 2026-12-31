# Continue native verification

The development work belongs to draft PR #1, branch `work/polka-next`. It has not been merged or released. Identify the candidate by its source revision, dirty-file inventory and running executable, not the installed app's version string. Development and published builds can both display 1.4.0.

Read [the development preview](PREVIEW.md) for the feature contract and [the build guide](GUIDE.md#development) for prerequisites. Schema and transfer format 4 require compatible development library owners on every device. Use matching candidate builds for desktop/server and their web/MCP interfaces, and verify the extension protocol against that candidate. Polka 1.4.0 cannot reopen the migrated database or receive these transfers; an equal version label does not establish compatibility. Export a backup with the existing app before trying a migrated library and keep it outside the sync folder. Rollback uses that pre-upgrade ZIP in a separate empty profile, not a downgrade in place. Prefer a generated library or an isolated restored copy for verification.

The commands below are a checklist, not evidence that they ran. [STATUS.md](STATUS.md#development-after-140) owns actual results and unresolved failures. Keep the current revision, dirty-file inventory and built executable identity together. Do not publish personal library paths, keys, local handoffs, plans or screenshots. LOD is out of scope for this work and requires a separate PR.

## Prepare Windows

Fetch the branch without discarding local changes. Check `git status --short --untracked-files=all` before switching, and record `git rev-parse HEAD` after updating. Do not run a reset or clean to make the checkout match.

In a new PowerShell session at the repository root:

```powershell
. ./scripts/env.ps1
npm.cmd ci
npm.cmd run build
npm.cmd run test:core
npm.cmd run test:rust
cargo test --locked --release --manifest-path src-tauri/Cargo.toml --bin polka
npm.cmd run server
npm.cmd run test:server
npm.cmd run test:docs
```

The local Rust environment script uses the toolchain already installed under `.tools` when available; otherwise install the prerequisites described in the build guide. Build the frontend before invoking Cargo: Rust embeds `dist/` at compile time. `npm.cmd run server` builds the frontend again, then builds the standalone binary without the desktop feature. Record `CARGO_TARGET_DIR` if set: fixtures choose its release binaries, or default to `src-tauri/target/release`. The desktop unit command leaves its network-download test ignored unless explicitly requested. `test:server` includes a Linux-only device test that should be reported as skipped on Windows, not as a pass.

For browser checks, install or reuse the matching Playwright browsers, then select an engine. Each fixture creates its own data directory and chooses a free loopback port. Tests must not attach to the installed app or use its library or the host clipboard.

```powershell
npm.cmd exec -- playwright-core install chromium firefox webkit --no-shell
$env:CHROME_CHANNEL = 'chromium'
$env:POLKA_TEST_BROWSER = 'chromium'
npm.cmd run test:client
node tests/board-focus.mjs
node tests/board-motion.mjs
node tests/board-links.mjs
node tests/board-backlinks.mjs
node tests/board-directions.mjs
node tests/card-copy.mjs
node tests/tag-color.mjs
node tests/motion-shelf.mjs
node tests/motion-surfaces.mjs
node tests/exit-safety.mjs
```

Repeat the client suite and targeted scenarios after setting `$env:POLKA_TEST_BROWSER = 'firefox'`, then `'webkit'`. All listed targeted scenarios are registered in `test:client`; the board scenarios are grouped in `test:boards`. Explicit commands make targeted reruns reproducible. The copy and motion fixtures keep clipboard writes in page memory; the tag-color fixture focuses but does not open the OS color picker. Do not pass `--preview` or publish local screenshots for these verification runs.

Independent scenarios can run with bounded concurrency; keep performance measurements separate from these runs. Record pass, fail and skip counts and retain the failing assertion rather than loosening timeouts, coordinate tolerances or focus checks. Test all eight interface languages, both themes and narrow/wide layouts where a scenario does not already loop over them.

## Verify the native Windows app

Build the desktop app using the [packaging guide](PUBLISHING.md#check-native-packaging-locally). Use a disposable Windows machine or account for native clipboard, installer and replacement tests. A different `POLKA_DATA` directory alone does not isolate the desktop single-instance mechanism. Before testing a different build, save changes and explicitly quit a resident tray instance; only stop processes started for the test.

After installing the prerequisites, package on Windows x64, then run WebView2 from a non-elevated terminal in the disposable account:

```powershell
python scripts/package.py windows
npm.cmd run test:desktop
$env:POLKA_TEST_WINDOWS_SAVE = '1'
npm.cmd run test:desktop
Remove-Item Env:POLKA_TEST_WINDOWS_SAVE
npm.cmd run test:desktop -- --folder-picker
```

These scenarios use generated profiles but open native windows and dialogs. They do not establish that an interactive upgrade succeeds, nor do they cover physical touch/pen or assistive technology.

| Scenario | What to check |
| --- | --- |
| Build identity | Running executable path, exact source revision, architecture and embedded assets. Check the path shown in Settings; a matching 1.4.0 string is insufficient. |
| WebView2 | Fresh launch, window input, local cover decoding, keyboard focus, dialogs, dark/light themes and display scaling. Confirm a missing-runtime setup path on a disposable machine. |
| Tray | Closing the window, reopening from the tray, explicit Quit, quick capture and cross-window refresh. No hidden old instance should receive commands intended for the candidate. |
| Shortcuts | Register, change, disable and restore global bindings; handle an OS conflict. Check two keyboard layouts, IME, text editors and open menus. |
| Native dialogs | Save complete Markdown and PNG, cancel without writing, choose a folder, reject a disconnected/unwritable destination and return keyboard focus. Browser download checks do not cover native dialogs. |
| Installer/update | Busy-process guard, cancellation, tampered-download rejection, explicit installation consent, per-user upgrade and startup after upgrade. Keep the user's installed app untouched. |
| Files and synchronization | NTFS sharing/locks, Unicode and long paths, offline folders, reconnection, attachments, archive/folder round trips and older archives. Use isolated copies and compare data and attachment hashes. |
| Board interactions | In dim mode, plain click/tap and Tab → Space release can follow an unrelated block inside the active direction without auto-fit. Its children stay inert; hide/direction exclusions and outside connectors remain unreachable. Check modified activation, multi-selection, drag/pan cancellation, rapid interrupted zoom, anchor sketch/covers, read-only incoming links, guarded navigation and Back. Use a separate check for the bounded overview. |
| Clipboard and color | Copy the complete Markdown through the export dialog with optional tags, reject a recognized key and verify denied-access fallback; keep compact copy separate. Check direct/menu tag-color entry, keyboard focus, color-only save, No color, cancellation and stale edits. Browser tests mock clipboard writes and do not open the native color picker. |

The existing `tests/desktop-windows.ps1`, `tests/installed-windows.ps1`, `tests/installer-guard.ps1` and `tests/installer-dialog.ps1` describe the isolated test environments. Read their prerequisites before running them. The desktop and installed-app wrappers require a disposable GitHub-hosted Windows runner and may create a temporary user or install Polka. Do not fake their environment guard to run them on an everyday workstation. An installer guard probe is not proof that an actual upgrade succeeds.

## Prepare native Linux and macOS

Use the same source revision and dirty inputs as the Windows candidate. Install the [host prerequisites](GUIDE.md#development), then run the shared checks at the repository root:

```sh
npm ci
npm run server
npm run test:core
npm run test:rust
cargo test --locked --release --manifest-path src-tauri/Cargo.toml --bin polka
npm run test:server
npm run test:docs
npm exec -- playwright-core install chromium firefox webkit --no-shell
CHROME_CHANNEL=chromium POLKA_TEST_BROWSER=chromium npm run test:client
```

Repeat with `POLKA_TEST_BROWSER=firefox` and `POLKA_TEST_BROWSER=webkit`, and run the targeted `node tests/...` commands listed above under each engine. On Linux, `test:server` also runs Device CLI; on macOS it skips that scenario. Linux desktop checks need WebKitGTK 4.1, GTK 3 and tray dependencies. Package on the Linux x64 host with `python3 scripts/package.py linux`, then record an actual launch in its graphical session. A headless server test cannot establish tray behavior, desktop shortcuts, native dialogs or Wayland/X11 behavior. Follow the [Linux service checks](PUBLISHING.md#verify-the-linux-service-guide) separately on a disposable host.

For macOS packaging, install both Rust targets and the pinned DMG tools before building:

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
python3 -m venv build/dmg
. build/dmg/bin/activate
python3 -m pip install --only-binary=:all: --require-hashes -r scripts/dmg-requirements.txt
export APPLE_SIGNING_IDENTITY=-
python3 scripts/package.py macos
```

This requests a universal app with ad hoc signing, not publisher signing or notarization. Launch the candidate separately on ARM64 and Intel macOS with a fresh `POLKA_DATA` profile and verified executable path. Browser WebKit is not native-window automation. Check OS dialogs, clipboard, shortcuts, tray/menu behavior, Retina scaling and focus in the actual app; use only generated content and a disposable account for clipboard checks. Download quarantine/Gatekeeper and accessibility require separate recorded checks.

## Checks that still need another environment

macOS browser tests do not establish Windows WebView2 or Linux WebKitGTK behavior. A Linux Device CLI check does not establish a real `systemd --user` service; verify that service separately on a disposable Linux host. Native Intel macOS, downloaded-app Gatekeeper behavior, publisher signing/notarization, screen-reader use, physical touch/pen and real OS dialogs need their own recorded checks. Package structure inspection and successful compilation are not successful launches.

The final frozen matrix ran 204 jobs: 199 passed, none failed and five platform-specific jobs were skipped, with unchanged source/test inputs and server binary. The preceding matrix's two WebKit export/copy failures, `The provided value is non-finite`, did not recur; their cause remains unknown. The earlier Firefox focus-return timeout after restoring a Trash folder also remains unexplained despite passing targeted and complete runs. Its strict assertion records focus/DOM diagnostics on failure. The Chromium dropdown-to-folder-dialog origin defect was reproduced, fixed and passed in all three engines. Earlier overview-focus and narrow-sidebar coordinate failures also lacked an established cause. Preserve failed runs and diagnostics; successful repeats do not establish a fix. Exact results belong in [STATUS.md](STATUS.md#development-after-140).

## Board UI scope

Incoming-link indicators beside available target blocks open filtered source lists; the board-wide list remains available. Check exact counts beyond the first source page, keyboard/touch activation, close-focus return, guarded source navigation and Back. Verify that dimmed Focus content stays inert and direction exclusions stay unreachable. These read-only controls must not insert blocks, move existing content or create reciprocal links. Zoom-dependent LOD remains a separate PR.

## Performance follow-up

The existing matched timing table measures generated, cover-free libraries without tags, long notes or boards. It does not establish animation smoothness or performance on Windows. Measure tag-heavy, long-note, cover-heavy and large-board fixtures separately. For frame pacing, enable normal motion, record frame gaps and long tasks, and identify the actual source revision and executable. Alternate reference/candidate order, keep the host quiet and preserve raw samples. Do not replace the website's published measurements with incomparable development results.

Record each native result with the OS version, architecture, source revision, executable path, profile isolation, scenario and observed outcome. Update the verification report and PR with remaining failures and skips. A branch push does not authorize a merge, tag, release, installation over the user's app or website deployment.
