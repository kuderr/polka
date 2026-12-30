---
name: polka-library
description: Work on Polka’s shared Rust library, Axum API contract, SQLite storage, preview fetcher and backups.
---

# Polka library data

Check both launch modes described in [SPEC.md](../../../SPEC.md), the desktop app and the standalone server. Only one process may own a data directory at a time. Use a transaction for operations on related rows. Release database locks before making external requests. Include a migration and a test using a copy of an older database with every schema change.

Preserve custom titles and covers when refreshing metadata. Check every IP address returned by DNS and validate each redirect before following it. Block requests to local services. The add-only key must grant no read access. By default, keep the server off external network interfaces.

Use temporary directories and test fixtures. When changing the archive format or handling, check that a valid backup restores into an empty database. Test an incorrect hash and an incompatible version. Verify that a failed restore leaves the library unchanged. Exclude keys and active session settings from the archive.
