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

Click a supported file’s preview or custom cover to open it in the reference window. You can also focus the cover and press `Enter`. Audio and video start paused. In a PDF or slide deck, the arrow keys change pages or slides. Markdown links appear as selectable text.

Press `Esc` or choose **Back to card** to return to the same material. Hiding the window closes the file. Reading here leaves the main window’s reading history and the saved board unchanged.

With the window focused, `Esc` backs out one level at a time. It cancels the search, returns from a card to its board, then hides the window. Closing the window also hides it. Changing folders in the main window leaves it alone.

Boards start locked. Pan by scrolling, dragging the background, using the middle mouse button or holding `Space` while dragging. Use `Ctrl` and the wheel or pinch to zoom at the pointer. Choose **Fit board** to see everything again. The board shortcuts for zoom and fit work here too. These controls affect only this window.

The overview shows the saved positions, drawings, labels and connections. It shows up to 24 distinct covers, giving newly placed images and saved covers priority. For the remaining slots, Polka loads file previews in groups of four with a shared 32 MiB budget for uncached files per draw. Other cards have text previews and can still be opened. Looking at the board never saves a scene or changes a progress mark. The window requests no external link previews.

## Arrange a board in the reference window

Choose **Unlock board** to drag a card to a new position. Press `Esc` during a drag to cancel. Release it to save one move to the open board. Changes appear in the main window as the library updates. Lock the board again for viewing. Hiding the panel or choosing a different reference locks it automatically.

- Use **Add from shelf** to search the library and choose an existing card.
- Use **Add image** or drop image files onto the board. Paste an image with `⌘V` or `Ctrl+V` while the panel has focus. Polka accepts PNG, JPEG, WebP, GIF and BMP files. A link or HTML fragment alone does not supply an image.
- Use **Undo** or the board undo and redo shortcuts. A batch counts as one placement. Undo removes just that placement and keeps imported files in the library.

Polka uploads new images to the board’s folder first, using Inbox for boards without a folder. A duplicate uses the existing shelf card. If placement fails after an upload, use **Add from shelf** to place the saved image. Each save checks the library generation and board version. If another window changes the board, inspect the current layout before trying again. Stale undo entries are discarded. Resolve any pending board draft in the main window first.

## Set a system shortcut

While Polka is running, press `⌥⇧R` on a Mac or `Alt+Shift+R` on Windows or Linux to show or hide the window. Polka tries this default at startup if you have never chosen a shortcut. It respects a custom key or an explicit choice to turn the shortcut off.

If assignment fails, the shortcut stays **Unassigned**. Click the warning to open **Settings → Shortcuts → From any app**. The **Reference window** row shows why assignment failed. Use the circular arrow to retry, or select the row and press another combination. Press `Backspace` while recording to disable the shortcut. If a replacement is rejected, the working key stays active. The main menu and tray still work without a shortcut.

Polka checks for conflicts with its own commands, including Quick capture. On macOS, each time Polka registers the reference shortcut it checks enabled system shortcuts and briefly requests an exclusive Carbon registration. This applies to the default, a saved shortcut, a manual replacement and a retry. The probe is released immediately before normal registration. Windows and Linux use the system registration result. Only confirmed shortcuts appear as active.

On Mac this catches an existing **exclusive** reservation. macOS can accept two apps sharing the same shortcut. Private key handlers and later registrations can also escape detection. If another app reacts to the same keys, change the shortcut or turn it off in Polka. You can still open the reference from the menu.

## Full-screen work on macOS

A pinned reference can stay above a full-screen editor on another Space. The picker takes keyboard focus to let you search. Press Escape to return to the editor. Showing the saved reference again leaves the editor active. Polka keeps the same web view and content size when the panel reopens.

## Data and agent access

The panel uses the active desktop library credentials. Its viewing client requests only the catalog, change notices, saved board, matching text, card body, media and local Office previews. An unlocked board action uses a separate client scoped to the current board for image upload, placement and scene updates. The panel only receives pasted files from an explicit paste event. It has no clipboard reader. Hiding discards loaded content. Polka remembers the selected IDs and library generation in memory and checks them again on reveal. Losing access, switching libraries or removing the target clears that reference. A temporary connection failure allows retry.

An authorized [MCP client](MCP.md#tool-reference) with **read** access can find the same references using `library_overview` and `search_materials`. Use `read_material` for one card and `read_board` with `full: true` for saved positions and order. Follow the returned continuation for larger scenes. [Render a bounded board image](MCP.md#check-a-board-visually) with `render_board` for a visual check. These tools inspect saved content. The panel, global shortcuts, focus, window placement, screen contents and arbitrary filesystem paths stay outside MCP.

With **read_write**, use [`patch_board`](MCP.md#patch-a-board) with `move_node` or `add_node` at the version from `read_board`. Preview the change first. For an authorized undo, move the block back or remove only the newly added blocks at the resulting version. An image must already be in the library. Selecting files and pasting from another app remain user actions on the device.
