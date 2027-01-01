---
name: polka-release
description: Build, test and package Polka locally for Windows, macOS, Linux and the web. Use this skill for releases and readiness reviews.
---

# Releasing Polka

Start with the [README](../../../README.md), [verification report](../../../docs/STATUS.md) and [publishing guide](../../../docs/PUBLISHING.md). Use `POLKA_DATA` to create a clean temporary profile. Build the frontend before compiling Rust because both binaries embed the files in `dist/`. Record versions, platform, architecture, commit and uncommitted inputs. Compare the full file list with the intended source package. Separate an installed release, a test build, the Git tag and the Pages deployment. Verify that the standalone server builds without the `desktop` feature and that the desktop app contains the current interface.

Run the data tests and the scenario with two browser clients. Test importing folders, a batch of URLs, files and study plans. Restore a backup. On desktop, check launch, closing to the system tray and quick capture. Compare the checksums of the packaged files. Exclude the working profile, keys and tool caches.

For changed library workflows, report the matching MCP calls and minimum access, any intentional device-only behavior and any missing capability. Verify the [same task in both clients](../polka-library/SKILL.md#check-the-same-task-in-the-ui-and-mcp) on isolated data. Distinguish tool discovery, a successful call and a result visible in the other client.

On Windows, give the test build an isolated WebView2 profile. Verify the running executable path and check for a resident tray instance before attributing behavior to an installer. Use a disposable machine for replacement tests. Check cancellation, tampered downloads, explicit installation and launch failure without changing the owner’s installation.

Report actual launches separately from package structure checks. If the target operating system is unavailable, provide reproducible native build instructions and identify the tests you could not run. Report the publisher signature and notarization status. Never use someone else’s keys.

Publish a release only at the owner’s request. Check the version and release notes first. Run a trial of the `Release` workflow in GitHub Actions and inspect the files and test results. When publishing, push the tag for the verified commit and wait for both `Release` and `Pages` to finish. Verify downloads, SHA-256 checksums and every language version of the website. Compare the `load-test` artifact with the previous measurement on comparable hardware. Use only the built-in demo library for illustrations. For site changes, check the deployed commit, localized tours, video formats and reduced motion using the [publishing guide](../../../docs/PUBLISHING.md). Site changes on `main` can reach Pages independently of a desktop release.
