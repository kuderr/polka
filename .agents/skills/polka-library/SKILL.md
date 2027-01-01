---
name: polka-library
description: Work on Polka’s shared Rust library, Axum API contract, SQLite storage, board persistence, folder sync, MCP implementation, permissions, preview fetcher and backups.
---

# Polka library data

Check both launch modes described in [SPEC.md](../../../SPEC.md), the desktop app and the standalone server. Only one process may own a data directory at a time. Use a transaction for operations on related rows. Release database locks before making external requests. Include a migration and a test using a copy of an older database with every schema change.

Check the library generation and the affected board version when changing boards. Exercise stale edits from two clients. Distinguish removing a block, moving a card or board to Trash, restoring and purging. Verify stable board IDs, version increments, progress and link integrity. Check ZIP and folder sync with active and removed boards, including an older reader. See [transfer guidance](../../../docs/FOLDERS.md) and [server access](../../../docs/SERVER.md).

For MCP engineering, trace `src-tauri/src/agents/` through both a closed library and a running server. Check effective access on the server for every write, including a permission change during a session. Keep browser sign-in, device keys, extension capture and MCP permissions separate. Compare the exposed schema and tests with the [MCP guide](../../../docs/MCP.md). Use `test:mcp` and `test:mcp -- --browser` with a fresh test binary.

Preserve custom titles and covers when refreshing metadata. Check every IP address returned by DNS and validate each redirect before following it. Block requests to local services. The add-only key must grant no read access. By default, keep the server off external network interfaces.

Use temporary directories and test fixtures. When changing the archive format or handling, check that a valid backup restores into an empty database. Test an incorrect hash and an incompatible version. Verify that a failed restore leaves the library unchanged. Exclude keys and active session settings from the archive.
