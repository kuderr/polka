---
name: polka-capture
description: Work on quick paste, URL parsing, quick-capture shortcuts, temporary clipboard capture and the Chromium extension in Polka.
---

# Capture in Polka

Keep explicit pastes, temporary clipboard capture and tabs sent by the extension separate. Save prose that includes a URL as a note. Add a list consisting entirely of URLs as a batch. Strip tracking parameters only when comparing URLs. Check for duplicates on the server so that simultaneous saves from two clients cannot create duplicate cards.

Keep temporary clipboard drafts in memory until confirmation or discard. Never persist them through card editor recovery. Do not fetch network previews for drafts. Read the clipboard only while capture is active. Check that starting a session skips existing clipboard content. Test restarting capture, time and item limits, immediate cancellation and network failure. Use a synthetic input source and leave the system clipboard untouched.

Check whether an agent can save the same supported material through [MCP](../../../docs/MCP.md#read-and-add). Compare the destination, ordering, tags and duplicate outcome for confirmed links and notes. Keep the act of observing a device, unconfirmed drafts and local file access outside that permission. Record unsupported content types explicitly.

Give the extension a separate add-only key. Take screenshots only on explicit request. Ask for permission to select multiple tabs only when needed. Wait for the server to confirm a save before showing success. If the request fails, preserve the error message and keep the success checkmark hidden. Check timestamps and screenshots with synthetic pages. Run the relevant `test:core`, `test:flows` and `test:extension` scenarios against an isolated library.
