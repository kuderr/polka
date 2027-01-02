# Building and releasing Polka

For a normal build from source, see [Development](GUIDE.md#development). This guide covers release packages and the [public website](https://kuderr.github.io/polka/). Work from a clean checkout at the repository root. Use disposable profiles and the built-in demo library for testing and screenshots. Keep personal libraries, profiles and keys out of the checkout and all artifacts.

## GitHub Actions

| Workflow | When it runs | What it does |
| --- | --- | --- |
| [CI](../.github/workflows/ci.yml) | Pull requests, most pushes to `main` and manual runs | Builds the shared client and server, checks Node and Rust, runs the server, extension, MCP, browser and load tests |
| [Release](../.github/workflows/release.yml) | Packaging, startup or installer changes on `main`, manual branch runs and version tags | Branches build and test Windows, Debian and macOS packages in parallel with CI. A tag publishes the verified trial files |
| [Pages](../.github/workflows/pages.yml) | Relevant site changes on pull requests and `main`, published releases and manual runs | Checks eight languages, keyboard controls, links and responsive layouts in three browsers. Deploys `site/` from `main` once matching downloads are available |

CI uploads one Linux test server with its embedded frontend. Chromium, Firefox and WebKit each run the library and workspace suites in parallel on separate runners. A seventh job checks the extension and measures load in Chromium on its own runner. Use `npm run test:client:library` or `npm run test:client:workspace` to repeat one suite locally. The usual `npm run test:client` runs both in order.

The CI and Pages browser jobs use the [Playwright container](https://playwright.dev/docs/docker) with a pinned digest. When updating `playwright-core`, update the image version, digest and version check in [ci.yml](../.github/workflows/ci.yml) and [pages.yml](../.github/workflows/pages.yml) together. The browser binaries and their system dependencies come with the image.

CI skips documentation and website-only pushes to `main` except changes to the shell and PowerShell installers. It runs the shell installer tests on Ubuntu and the PowerShell tests in Windows PowerShell 5.1 and PowerShell 7. Release also checks the shell installer on macOS. After assembly, the Linux runner uses that installer with the actual server archive and compares the Linux and macOS binaries with the ZIP entries. The [load test](../tests/benchmark.mjs) runs eight concurrent writers and one reader. It checks duplicate handling, incremental updates and rollback of an invalid batch. For five batches of 40 links, it times each batch from submission through the extension module to display in an open window. The thresholds catch large slowdowns on shared runners. Compare several runs on the same machine for closer measurements.

`npm run test:load` and `npm run test:large` write GitHub Actions job summaries. The `load-test` artifact retains JSON and Markdown reports for 14 days. The files are named `benchmark-load` for 10,000 cards and `benchmark-large` for 100,000.

**Only a version tag push publishes a GitHub release.** The tag job checks the [workflow runs](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-workflow) for the exact commit on `main`. The latest CI and Release runs for that commit must both have succeeded in this repository. Only branch pushes and manual runs qualify. The job downloads the trial's `downloads` artifact by run ID, validates its digest and checks the version, file list, SHA-256 manifest and source ZIP commit. There is no rebuild on a tag.

The [download check](../scripts/check-downloads.mjs) compares the latest public release with the version in `package.json` and checks the linked assets. If that version is still pending, the previous site stays online. Publishing a tag triggers Pages again.

After deployment, a separate read-only job compares the published HTML files, stylesheets, scripts, videos and both installers with the checked-out commit. Four workers compare the deployed MP4 and WebM files byte for byte. A mismatched or unavailable file fails the job after six attempts. Chromium then checks the live site in eight languages, including the menu, gallery, animation, platform downloads, basic functionality without JavaScript and requests to other origins. If the check fails, inspect the job log and the live site. You can rerun the check in Actions.

## Dependency checks

When updating the Rust or npm lockfiles, run `npm audit` and `cargo audit -f src-tauri/Cargo.lock` (with [cargo-audit](https://crates.io/crates/cargo-audit) installed). To refresh the bundled notices, run `npm ci`, `cargo fetch --locked --manifest-path src-tauri/Cargo.toml` and `python scripts/notices.py`. Check that the summary reports zero uncached crates.

## What the package tests cover

Each packaging host runs the folder sync tests against a shared set of fixtures, including a snapshot created on Windows. The workflow tests MCP in each desktop build. On macOS, the packaging script tests the universal server first, then the DMG test runs MCP from the mounted app.

- **Windows.** On a clean runner, `node tests/commands-windows.mjs` passes sample connection commands to a test script in Windows PowerShell and PowerShell 7. It checks the paths and flags received by npm wrappers in both access modes. A separate `.cmd` wrapper verifies that the VS Code command passes a single JSON argument, even when a path contains spaces. For the WebView2 test, `tests/desktop-windows.ps1` creates a temporary standard user on a disposable GitHub runner and removes the account afterward. This allows [WebView2 profile isolation](https://github.com/MicrosoftEdge/WebView2Feedback/issues/5645) to take effect. `node tests/desktop.mjs --folder-picker` exercises shortcut changes, language switching, quick capture, the system tray, the native folder picker and connecting to a different library.
- **Windows update checks.** Run `cargo test --locked --release --manifest-path src-tauri/Cargo.toml --bin polka` after the frontend build. The optional ignored `updates::tests::published_package` test downloads and verifies a public package in a temporary directory. It never runs the file. The [installer guard test](../tests/installer-guard.ps1) uses a temporary NSIS program with its own mutex to check a busy app, including the `/FROMPOLKA` launch path from Settings. The test stops before installation. Verify the actual interactive upgrade on a disposable Windows machine. A different `POLKA_DATA` directory alone does not isolate the desktop single-instance check.
- **Windows installer.** A separate test runs the per-user NSIS installer, then launches the installed and portable apps in turn. For each one, Chromium opens the embedded web client, saves notes, drags a card and creates a board. The installer uses [Tauri’s default WebView2 download mechanism](https://v2.tauri.app/distribute/windows-installer/). The test checks the runtime using [Microsoft’s detection instructions](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution).
- **macOS.** An Intel runner builds the universal app and server. The test mounts the DMG, checks the Finder icon positions, HiDPI artwork and Applications shortcut, verifies the code signature, checks both architectures with `lipo`, launches the app and connects WebKit to the embedded server through a one-time link. The builds use ad hoc signatures. Native startup on Apple silicon and Gatekeeper checks on a downloaded app require separate verification.
- **Linux.** The workflow builds the DEB on Debian 12 and installs it on a separate Ubuntu 24.04 runner. The X11 test opens the WebKitGTK app, types a note and verifies the saved content through the API.

See the [verification report](STATUS.md) for what has actually run for each version, including any gaps in platform coverage.

## Prepare a version

1. Match the version in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` and `src-tauri/tauri.conf.json`. The extension has its own version. Update the [changelog](../CHANGELOG.md) and add `docs/releases/vX.Y.Z.md` for the release notes. Check that the Pages source in the repository settings is **GitHub Actions**.
2. Use Node.js 24.13 or later and Python 3.11 or later. Run `npm ci`, `npm run site` and `python scripts/package.py check`. Use `npm.cmd` in Windows PowerShell and `python3` on systems where that is the Python 3 command. The package check validates versions, MIT license metadata and the extension file list. Review the [third-party notices](THIRD_PARTY.txt) when the version or dependencies change. Run `cargo fetch --manifest-path src-tauri/Cargo.toml --locked` and then `python scripts/notices.py` to regenerate them. Check the reported count of uncached crates.
3. Run the [app tests](GUIDE.md#tests) and `npm run test:site`. The default Chromium channel uses installed Chrome. To use Playwright’s browsers, run `npm exec -- playwright-core install chromium firefox webkit --no-shell` and set `CHROME_CHANNEL=chromium`. Choose the website engine with `POLKA_SITE_BROWSER` and the app engine with `POLKA_TEST_BROWSER`. CI and Pages exercise `chromium`, `firefox` and `webkit`.
4. Review the files you plan to commit, especially screenshots and generated pages. Confirm that the checkout includes every source file and contains no personal data. Check CI, Pages and the trial Release on `main`. If a path filter skipped CI or Release, start the missing workflow manually on `main` at the intended commit. Compare the CI `load-test` results with prior runs on comparable hardware. Inspect the Release `downloads` artifact and verify its checksums. The trial expires after seven days. If it expires, rerun the trial for that commit and inspect the new files before tagging.
5. For an authorized release, check out the verified commit, replace `X.Y.Z` with the version number and push an annotated tag.

   ```sh
   git tag -a vX.Y.Z -m "Polka X.Y.Z"
   git push origin refs/tags/vX.Y.Z
   ```

6. Check the [published release](https://github.com/kuderr/polka/releases/latest) against the release notes. Expect four desktop files across three platforms, the extension ZIP, server ZIP, source ZIP, third-party notices and checksum manifest. Once the workflows finish, run `node scripts/check-downloads.mjs --verify` and `node tests/site.mjs --deployed`. The verification command downloads the release files, compares their sizes and SHA-256 digests and fails if the release version is missing.

### Check the downloads

Put the eight downloads and `SHA256SUMS.txt` in `build/release/` in a checkout of the same commit. Run `python3 scripts/package.py verify` to check the file list, hashes and source commit. To check hashes alone, run `sha256sum -c SHA256SUMS.txt` on Linux or `shasum -a 256 -c SHA256SUMS.txt` on macOS in the download directory. In PowerShell, `Get-FileHash .\Polka.exe -Algorithm SHA256` prints the portable app’s hash for comparison with the manifest.

The `main` branch archive changes with each update. Use `Polka-Source.zip` from the same release to reproduce a specific build. The [packaging script](../scripts/package.py) creates that archive from Git `HEAD`, so it includes only committed files.

### Check native packaging locally

Install the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) on the target OS and run the matching command. On macOS, add both Rust targets listed under [Development](GUIDE.md#development). Install the build-only [dmgbuild](https://github.com/dmgbuild/dmgbuild) tools in a Python 3.11+ virtual environment before running the packaging command. Set the signing identity to a dash for local, ad hoc signing.

```sh
python3 -m venv build/dmg
. build/dmg/bin/activate
python3 -m pip install --only-binary=:all: --require-hashes -r scripts/dmg-requirements.txt
export APPLE_SIGNING_IDENTITY=-
```

The macOS build asks Tauri for a universal app. The packaging script renders [the installation arrow](../assets/installer.svg) at 1× and 2× and writes Finder metadata without opening the desktop. To preview both background resolutions on any platform, run `node scripts/dmg-background.mjs build/installer` after `npm ci`.

| Host | Command |
| --- | --- |
| Windows x64 | `python scripts/package.py windows` |
| macOS | `python3 scripts/package.py macos` |
| Linux x64 | `python3 scripts/package.py linux` |

The script places native packages and server binaries in `build/packages/`. The desktop and standalone server builds use different Cargo features. `npm run server` builds the shared client first and passes `--no-default-features --features server` to Cargo.

From Polka 1.7.0, `polka-server --version` prints the package version and exits before opening a library or listening on a port. Earlier binaries can start the server when given that flag. Check the archive and its checksum first. Use a disposable `POLKA_DATA` directory and a free loopback port in `POLKA_BIND` when testing older builds.

To reproduce the assembly step, gather the staged files from all three platforms under `build/packages/` in a clean checkout of the same commit, then run `python scripts/package.py assemble`. The nine release files go to `build/release/`.

## Website and illustrations

Run `npm run test:docs` to check links to local files and website sections across the repository. It verifies the language menus, localized screenshots, article links and download targets in all eight README files, plus both video formats for each of the 128 localized demos. The [download check](../scripts/check-downloads.mjs) compares those targets with the published assets when the release is available.

The static site works independently of the library server and requires no keys. The [home page](https://kuderr.github.io/polka/) checks for a saved language first, then the browser’s preferred language, and falls back to English. An explicit `?lang=ja` query takes priority for that visit. Without JavaScript, the home page shows English. For a stable language link, use a localized path such as [English](https://kuderr.github.io/polka/en.html) or [Russian](https://kuderr.github.io/polka/ru.html). Link directly to `#sync`, `#storage`, `#speed`, `#connect` or `#install` for a specific section.

Edit the copy in [site-languages.mjs](../scripts/site-languages.mjs) and [site-guide.mjs](../scripts/site-guide.mjs). Edit the localized [Features](https://kuderr.github.io/polka/features-en.html) and [Run on a server](https://kuderr.github.io/polka/server-en.html) pages in [scripts/features/](../scripts/features) and [scripts/tutorial/](../scripts/tutorial). Each filename uses the lowercase language code. Keep the same section identifiers and list lengths across translations. The templates live in [site.mjs](../scripts/site.mjs), [site-panels.mjs](../scripts/site-panels.mjs), [site-articles.mjs](../scripts/site-articles.mjs) and [site-server.mjs](../scripts/site-server.mjs). Shared styles and behavior live in [style.css](../site/style.css) and [site.js](../site/site.js). [tours.js](../site/tours.js) controls video playback.

The home page at `#shortcuts` shows quick capture and the reference window under **From any window**. **From the browser** lists the four Chrome and Edge extension commands. **All shortcuts** opens the same language on the Features page at `#shortcuts`. List each action beside its key combination and keep every row visible. Both pages use [the manifest](../extension/manifest.json) for the extension keys. Use `#browser-keys` to link to that group in the guide. Keep the existing links to `#keys-tabs`, `#keys-images` and `#keys-reference`. Group tab selection and view switching under `#desktop-keys`. In the desktop app, Ctrl+1 through Ctrl+8 select a tab by position and Ctrl+9 selects the last tab. The view shortcuts follow the toolbar order. Alt+1 opens Shelf, Alt+2 opens Gallery, Alt+3 opens List and Alt+4 opens Board. On a Mac the modifiers are ⌘ and ⌥. The web client leaves numbered tab shortcuts to the browser. The reference window example at `#reference` includes the settings screenshot and conflict instructions. Check Windows/Linux and Mac labels as well as static links and the Mac modifier legend when JavaScript is disabled.

Keep each illustrated example beside its topic. The shelf includes `#selection`, the gallery includes `#card`, card details include `#passage`, the board section includes `#reference` and the study plan includes `#reader`. Keep release planning out of public copy and metadata. Publish these pages with a release that includes the workflows shown. The Pages version check verifies the release tag and downloads. It cannot verify that the application implements each documented action.

Use the bundled sample library and a generated PDF for the seven localized screenshots per language in `site/media/preview/<language>/`. The reference picker, shortcut settings and floating window use the desktop bridge with synthetic registration. Capture `preview.webp` from the regular image card with thumbnails and a note below the image. Verify that `I` only toggles the details panel. Use the actual interface language for every screen and keep personal content out of the images. Review the rendered pages with and without JavaScript.

Rebuild the entry pages and all eight translations of each page with `npm run site`. The generator adds a content hash to local script and stylesheet URLs, so a refreshed page loads the matching player and layout. Rebuild the pages after editing CSS or JavaScript as well. Local tests use the same `/polka/` prefix as GitHub Pages.

Keep the download version and release links tied to the public release. The download section links to [releases](https://github.com/kuderr/polka/releases) and the [changelog](../CHANGELOG.md). Keep upgrade instructions in the release notes and the [feature guide](PREVIEW.md). Keep the recording version in `site-articles.mjs` and the measurements tied to the builds used to produce them. Use generated demo data for every public image or video.

```sh
npm run site
npm run test:site
node tests/site.mjs --preview
node tests/site.mjs --social
```

### Verify the Linux service guide

Keep the [server guide](SERVER.md) and the commands in [site-server.mjs](../scripts/site-server.mjs) in sync with [install.sh](../site/install.sh). Run `sh tests/install-unix.sh` to check the installer with a simulated user service manager. To check a built release archive too, pass the directory containing `Polka-Server.zip` and `SHA256SUMS.txt` as the first argument.

For a real service check, use a disposable Linux x64 account with `systemd --user`, a fresh library and a free loopback port 37841. Run `sh site/install.sh --service` as that user. Check startup, stopping and restarting the service. Test SSH forwarding from port 37842 on a separate client. Record whether the service stays up after logout with lingering enabled. Finally, run `sh site/install.sh --remove-service` and confirm that the program and library remain on disk. Keep keys out of test output and screenshots.

### Update the measurements

The storage diagram and charts work without JavaScript. The links below the charts lead to the [measurement report](STATUS.md#website-measurements), test code and raw results. For published measurements, check out the release tag in a separate worktree and run `npm ci`. Download `Polka-Server.zip` and `SHA256SUMS.txt` from the [matching release](https://github.com/kuderr/polka/releases). Verify the archive, then put the executable for your platform in the [test fixture](../tests/fixture.mjs) directory, `src-tauri/target/release/` by default. Record the version, full commit SHA, archive URL, path inside the archive, SHA-256 digests of the ZIP and executable, both test commands, date and test environment in [site/measurements.json](../site/measurements.json).

Use two independent profiles. Run each with `POLKA_BENCH_ITEMS` set to `10000`, `50000` and `100000` in turn. Repeat the series five times on the same machine with the same settings. Retain each result under a different name before the next run overwrites it.

- **Shelf.** Run `npm run test:covers` with Chromium at 1×. The [fixture](../tests/benchmark-covers.mjs) generates a distinct local JPEG per short card, up to 3.71 GB at the largest size. It enables previews and normal motion. Save `tests/results/benchmark-covers.json`. Copy the opening, visible cover, end of fade, first query, repeat query and paste times, visible cover count, image requests and image bytes. Keep the optional long-note profile separate.
- **ZIP.** Run `npm run test:load` with the same executable. Save `tests/results/benchmark-load.json`. Take only `backupMs`, `restoreMs` and the actual archive count from these runs. This profile has no attachments, disables previews and reduces motion. The archive count is `items + 5 + concurrentAdds + clipAdds`.
- **Scroll.** In five fresh 100,000-card cover runs at 1,250 × 840, let the covers finish fading. Scroll 3,000 CSS pixels per second for 4 seconds using animation frame timestamps. Wait 220 ms for pending transfers. Sum the encoded response bodies for `/api/media/` from navigation to this point. Use a resource timing buffer of at least 2,000 entries. Record the server, largest renderer and GPU process physical footprint before and after scrolling. On macOS, use `proc_pid_rusage` with `RUSAGE_INFO_V4` and Chromium's `SystemInfo.getProcessInfo`. Record `Runtime.getHeapUsage` separately. The JS heap already belongs to the renderer.

Use the median of five results for each operation and size. Times are in milliseconds. Each chart starts at zero and ends at the largest median for that operation. Byte counts use decimal MB for transfers and binary MiB for process memory. Rebuild the website and check it in all three browser engines after updating the measurements.

### Refresh screenshots and artwork

`--preview` writes review screenshots to `tests/results/`. `--social` updates the social sharing images in `site/media/`. For new app screenshots, use Chrome or set `CHROME_CHANNEL=chromium` for the Chromium build from Playwright. Run `npm run server` and then `npm run showcase`. The script creates an isolated demo library for each language and updates the 1440 × 900 screenshots. Use screenshots of the dark interface in the README and on the website. To preview one language without changing `site/`, set `POLKA_SHOWCASE_LOCALE` to a locale such as `en` and run `node tests/showcase.mjs`. The MCP view uses an example portable executable path. Commit only demo screenshots. Run `npm run site` and `npm run test:site` again after changing the galleries.

Each [Features](https://kuderr.github.io/polka/features-en.html) page shows 16 localized videos, one per topic and one per illustrated example. The [recorder](../tests/tours/record.mjs) captures the demo library in Chromium at 1280 × 800 and 60 frames per second. FFmpeg encodes each recording as both MP4 (H.264) and WebM (VP9). Set `FFMPEG` if it is outside your search path. After building the server, preview a recording in `tests/results/tours/` or update all eight languages for a single topic.

```sh
node tests/showcase.mjs --tour board
node tests/showcase.mjs --tour board --all --site
```

These commands cover the nine main topics. The first command defaults to Russian. Clear `POLKA_SHOWCASE_LOCALE` before using `--all`. Replace `board` with `capture`, `shelf`, `gallery`, `detail`, `focus`, `study`, `storage` or `agents` for another topic. The second command writes `site/tours/<topic>-<language>.mp4` and `site/tours/<topic>-<language>.webm`. Use lowercase language codes, including `pt-br` and `zh-cn`. Check the codec, resolution and frame rate of both files. Review the actions and captions in each language. Confirm that the frames contain only demo data and no keys. Run `npm run site`, `npm run test:docs` and `npm run test:site` after updating the recordings.

For the seven examples, use the same local-only capture pipeline with the integrated app and the fixture that produced the corresponding poster. Verify the following transitions in every language before replacing the files.

- `quick` opens Quick capture over a sample document, saves a note and returns to the line being edited.
- `browser` saves a sample lesson with the extension and then updates the same card with a screenshot of the visible content.
- `selection` opens a board in another tab, selects three search results and reveals the placed items.
- `preview` follows thumbnails, expands a card with `Z` and toggles details with `I` while keeping the note below the picture.
- `passage` moves between highlighted body text and a task, then returns to the same search.
- `reference` opens a board above the local Polka site. Scroll and switch views underneath it, open pictures and adjust the opacity.
- `reader` scrolls a sample PDF, picks a page, zooms and resumes reading.

The desktop examples use a local stage with simulated window borders, key overlays and focus transitions. The reference picker and Quick capture run against an isolated server. The extension example dispatches commands to a clean Chromium profile and supplies a screenshot of the page viewport. Check card identity and the final cover before encoding. Verify system shortcuts and window layering separately in the desktop app.

The 3D folder uses custom geometry and artwork from Polka’s demo. The rendered assets are already in the repository. To edit the scene, use [scripts/site_art.py](../scripts/site_art.py) in a separate Blender 5.3 background process.

```sh
blender -b --factory-startup --python-exit-code 1 --python scripts/site_art.py -- preview
blender -b --factory-startup --python-exit-code 1 --python scripts/site_art.py -- cover
blender -b --factory-startup --python-exit-code 1 --python scripts/site_art.py -- motion
```

`preview` writes two PNGs to `build/art/`. `cover` updates the two WebP stills in `site/media/` and `motion` writes the frames to `site/motion/`.

[Inter](../site/fonts/Inter.txt) and [Lora](../site/fonts/Lora.txt) come from Fontsource 6.0.1. The GitHub mark comes from [Octicons](../site/media/Octicons.txt) 19.44.0. The site serves fonts, images and scripts from its own origin.
