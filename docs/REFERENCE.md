# Reference window

Use the desktop app to keep a saved board, image or note visible while you work in another app. Polka reuses one window for the whole library. The web app keeps its ordinary card and image viewers.

## Choose a reference

- Choose **Pin above other windows** from a card or saved board menu. A new pin replaces the previous reference in place. If you have just created a board, save it first. The window reads the saved scene, so local edits appear after they reach the library.
- Choose **Reference window** in the main menu or the tray to show or hide it. The first call opens a search field. After you pick something, showing it again leaves the current editor active.
- Click the title inside the window or use the library search shortcut, initially `Ctrl+K` or `⌘K`. Search spans folders, even if the main window is filtered. Use **Boards** or **Items** to narrow the results. Check the path below each title when several names match. Choose a row or use the arrow keys and `Enter`.
- Move the window by its native title bar, resize it at the edges and change opacity between 35% and 100% with the slider. Switching references keeps these settings for this session. The operating system controls workspace overviews, full-screen surfaces and whether the window manager honors the placement request.

## Inspect a board

Click a card on the board or use **Browse** to open the first available card. The arrows at the bottom and the left and right arrow keys follow the saved order, skipping missing and trashed materials. Use the card button to read the accompanying text. A long note loads in full when opened.

Click an image to inspect it at 100% and again to fit it. The fitted image stays visible while the original loads. Click again or press `Space` on the focused image to cancel the zoom.

With the window focused, `Esc` backs out one level at a time. It cancels the search, returns from a card to its board, then hides the window. Closing the window also hides it. Changing folders in the main window leaves it alone.

The overview fits the saved positions, drawings, labels and connections into the window. It loads up to 24 distinct stored covers and uses text for the remaining cards. You can still open those cards. Looking at the board never saves a scene or changes a progress mark. The window requests no external link previews.

## Set a system shortcut

While Polka is running, press `⌥⇧R` on a Mac or `Alt+Shift+R` on Windows or Linux to show or hide the window. Polka tries this default at startup if you have never chosen a shortcut. It respects a custom key or an explicit choice to turn the shortcut off.

If assignment fails, the shortcut stays **Unassigned**. Click the warning to open **Settings → Shortcuts → From any app**. The **Reference window** row shows why assignment failed. Use the circular arrow to retry, or select the row and press another combination. Press `Backspace` while recording to disable the shortcut. If a replacement is rejected, the working key stays active. The main menu and tray still work without a shortcut.

Polka checks for conflicts with its own commands, including Quick capture. On macOS, each time Polka registers the reference shortcut it checks enabled system shortcuts and briefly requests an exclusive Carbon registration. This applies to the default, a saved shortcut, a manual replacement and a retry. The probe is released immediately before normal registration. Windows and Linux use the system registration result. Only confirmed shortcuts appear as active.

On Mac this catches an existing **exclusive** reservation. macOS can accept two apps sharing the same shortcut. Private key handlers and later registrations can also escape detection. If another app reacts to the same keys, change the shortcut or turn it off in Polka. You can still open the reference from the menu.

## Full-screen work on macOS

A pinned reference can stay above a full-screen editor on another Space. The picker takes keyboard focus to let you search. Press Escape to return to the editor. Showing the saved reference again leaves the editor active. Polka keeps the same web view and content size when the panel reopens.

## Data and agent access

The panel is a read-only view over the active desktop library connection. It uses the same library credentials as Polka. Its client requests the catalog, change notices, saved board, matching text, card body and media only. Hiding discards loaded content. Polka remembers the selected IDs and library generation in memory and checks them again on reveal. Losing access, switching libraries or removing the target clears that reference. A temporary connection failure allows retry.

An authorized [MCP client](MCP.md#tool-reference) with **read** access can find the same references using `library_overview` and `search_materials`. Use `read_material` for one card and `read_board` with `full: true` for saved positions and order. Follow the returned continuation for larger scenes. [Render a bounded board image](MCP.md#check-a-board-visually) with `render_board` for a visual check. These tools inspect saved content. The panel, global shortcuts, focus, window placement, screen contents and arbitrary filesystem paths stay outside MCP.
