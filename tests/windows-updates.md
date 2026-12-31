# Windows update acceptance

Use synthetic material and a disposable Windows x64 VM with WebView2, NTFS and a standard user. Keep the network disconnected during the package checks. Use a snapshot from before installing Polka. Leave personal machines, libraries and clipboard history out of the test.

## Automated checks

From the repository root with dependencies, frontend and standalone release server already built, run the following checks.

```powershell
cargo test --locked --manifest-path src-tauri/Cargo.toml --bin polka
node tests/updates.mjs
pwsh -NoProfile -File ./tests/installer-guard.ps1 -Interactive
```

- The desktop Rust tests use synthetic bytes and a simulated launch. On Windows they also check file sharing and the Internet zone stream. They leave the live release download test disabled.
- The browser test uses a temporary library and a simulated native bridge. It covers the pending edit, cancellation, stale versions, failed verification, manual fallback and consent.
- The NSIS test uses the project's hooks, two synthetic PE versions in separate folders and a random singleton name. Supply `-Compiler` if Tauri has not cached makensis. It checks status 1618 for a busy target and status 1602 for cancellation. Retry proceeds only after the fixture saves its draft and exits. The probe stops at the first page with status 77. A completed silent probe returns 0. No production installer runs.
- On macOS or Linux, `pwsh -NoProfile -File ./tests/installer-guard.ps1 -CompileOnly` builds the probes with makensis and removes them. `-CheckOnly` prepares the scripts and compiles the dialog helper without makensis.

## Manual package checks

Use locally staged packages with independently checked SHA-256 digests. Include an older portable copy, the newer portable build and its matching installer. Use fresh temporary profiles for each version to avoid opening a migrated database with the older binary. Set these variables in the same terminal that launches each executable.

```powershell
$testRoot = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString('N'))
$env:POLKA_DATA = Join-Path $testRoot 'library'
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $testRoot 'webview'
$env:POLKA_BIND = '127.0.0.1:0'
```

1. Launch the older portable app, type an unsaved note and close the window to the tray. Launch the newer portable copy. Check the warning, choose Cancel and confirm the original process and draft are intact. Launch the newer copy again and choose Retry while the old copy is still open. The warning should return. Cancel it and keep the older app running for the next check.
2. Open the new installer manually. Cancel the conflict prompt and check the same draft. Open the installer again, save the note in the old copy, choose **Quit Polka**, then choose **Retry** in setup. Cancel the wizard before installation and confirm the portable file hash is unchanged.
3. Start setup manually once more and complete the wizard in the disposable VM. Launch the installed copy. Check its full path and version in **Settings → General** against the running process and the staged release. Open an unsaved draft there, try the portable build of the same version and confirm the active draft survives. Quit normally after saving.
4. Record the observed paths, versions, process behavior and test outcomes, then discard the VM. Report manual installation separately from in-app launch. A real **Install and quit** check uses a verified newer release and explicit confirmation in a separate online test.
