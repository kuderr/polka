# Polka user guide

See [what’s new](../CHANGELOG.md) or [move your library to another computer](FOLDERS.md).

[Get started](#first-five-minutes) · [Folders and gallery](#folders-and-gallery) · [Notes, tasks and links](#notes-tasks-and-links) · [Boards](#boards) · [Keyboard shortcuts](#keyboard-shortcuts) · [Clipboard capture](#clipboard-capture) · [Chrome and Edge](#chrome-and-edge-extension) · [Copy as Markdown](#card-references-and-markdown) · [Theme](#choose-a-theme) · [Connect an agent](#connect-an-agent)

[Project overview](../README.md) · [MCP guide](MCP.md) · [Folder sync](FOLDERS.md) · [Server](SERVER.md) · [Test results](STATUS.md) · [Releases](PUBLISHING.md)

## Install and open Polka

Get the [latest release](https://github.com/kuderr/polka/releases/latest) or follow the [installation walkthrough](https://kuderr.github.io/polka/en.html#install).

| Platform | How to start |
| --- | --- |
| Windows x64 | Run `Polka.exe`, or use `Polka-Setup.exe` to install Polka in your user profile. Both use the same library and require WebView2. |
| macOS, Intel and Apple Silicon | Open `Polka-macOS-universal.dmg` and drag `Polka.app` to Applications. Use a current version of macOS with an up-to-date WebKit. |
| Debian 12 x86_64 | In the download directory, run `sudo apt install ./Polka-linux-amd64.deb`. Open Polka from the applications menu or run `polka`. |
| Web | In the desktop app, choose **… → Settings → Library → Open in browser**. To run the web app independently, extract `Polka-Server.zip` and [start the server](SERVER.md#run-the-standalone-server). |

Windows builds have no publisher signature. The macOS build has an ad hoc signature and has not been notarized by Apple. Your system may block the launch.

## First five minutes

1. **Choose a language** under **… → Settings → General → Language**. Pick one of eight languages or choose **System default**. On the sign-in screen, look for the globe icon. Your titles and notes stay in their original language.
2. **Create a project** from **… → Create project**. Use **Create subfolder** for a subproject. The top-left button opens the sidebar with your projects, boards, Inbox, study lists and Trash. On a wide screen, drag its edge to resize it.
3. **Save your first item.** Open a project and paste a link, note or screenshot with `Ctrl+V` (`⌘+V` on Mac). Separate URLs with spaces or line breaks to create one card per link. A paragraph containing a URL stays together as a note. You can also drop files onto the window or a folder. In an empty library, choose **Try the Unreal Engine example** for a ready-made collection.
4. **Build a study plan.** Choose **Today** from a card’s menu. For a separate topic, choose **… → New study list**. Open the list, click **Choose from shelf** and select cards in the order you want to study them. Drag steps or use a step’s menu to reorder them. Click **Completed** to move to the next step.
5. **Make a backup** with **… → Settings → Backup → Save ZIP**. Keep the archive separate from the app and its source code. Before [moving to another device](#move-or-share-your-library), check the Polka version on both computers.

## Folders and gallery

Open a project with subfolders and choose **Folder view**. **Include items in subfolders** shows cards from the entire branch. **Folders and items** shows the immediate subfolders and the cards saved directly here. Polka remembers this choice for each folder on this device.

Press `Ctrl+K` (`⌘K` on Mac) and type a few words. Plain text searches the entire library, including folder names. In a folder or Inbox, adding a tag like `#lighting` or using the tag filter starts a local search. Check **Search scope** beside your text. Choose **Entire library**, **This folder only** or **Include subfolders** to change where Polka looks. In Inbox you can switch between Inbox and the library. Your text and tags stay in place, and the number beside **Search** updates. Close search to return to your usual folder view. Search in Trash always stays in Trash.

Choose **Shelf** for a grid, **Gallery** for uncropped previews in their original proportions or **List** for compact rows. Switching between these views keeps the folder, sort order and selection. Use the view controls to resize cards or filter by type. In List, click a column heading to sort.

Drag one or more cards onto a folder in the sidebar to move them, or onto a study list to add steps. To arrange cards by hand, clear the search and type filter. Your first move switches the sort order to **Custom order**. Rearranging the cards in **Folders and items** keeps nested cards in their existing positions.

### Find words inside a saved image

The [development build](SCREENSHOT_TEXT.md) offers local English and Russian text recognition on macOS 13 or later. Open a saved PNG or JPEG at full size, then press `⌘F` or choose **Find text**. Type a label like `Multiply`. Use `Enter` and `Shift+Enter` to move between matches and **Zoom in** to center the current one. Press `Escape` to close the search.

To include images in shelf results, turn on **Settings → Library → Search text in screenshots**. A result marked **In image** opens at the matching label. This checks up to 100 recent cards with images or uploaded covers. Switch it off or quit Polka to clear the in-memory index.

### Smart collections

Click **+** beside **Smart collections** in the sidebar. For your first collection, you can click anywhere on that row. You can also choose **New smart collection** from the **⋯** menu beside **Add**, the sidebar context menu or **Sort and filter** on the shelf.

Give the collection a name and choose a folder, type, tags and the date added. For example, select the **Light** tag and **Last 7 days**. The count updates as you change the conditions. **Save** opens the results and adds the collection to the sidebar.

**Last 7 days** includes today and the previous six calendar days in your device’s time zone. The results update when the library changes, at local midnight and when the window becomes active again. Search within the collection or switch between Shelf, Gallery and List. Adding a card here still defaults to Inbox with no tags. It appears in the collection only if it matches.

Saving an unrelated card in another window keeps your place in the collection. During a refresh, cards that no longer match disappear immediately. New matches appear when the check finishes. **Select all** and **Copy as Markdown** for the whole collection wait for the full results.

Click the conditions under the title to edit them or rename the collection. A renamed tag or folder keeps working. If you delete a folder or remove a tag, including by merging it into another tag, the collection stays empty until you restore the original or edit the conditions. **Delete collection** removes the rule and leaves the original cards, boards and study steps intact.

Collections belong to this app or browser profile and this copy of the library. They stay out of backups and folder transfers. Clearing site data removes them. Replacing the library starts a separate set of collections. An agent with read access can [run the same date and tag query](MCP.md#search-by-date-added) without seeing your saved names or history.

## Reading a PDF

Open the card and choose **Open PDF**. Scroll through the document or select a thumbnail on the left. The strip scrolls independently, so you can look ahead without leaving the current page. **Page thumbnails** hides or reveals the strip. On narrow screens, open it with the same button and tap a page to return to reading.

Click the page counter, enter a page number and press `Enter`. Press `Escape` to cancel. Use `←` and `→` to switch pages, `Home` or `End` for the first or last page, and `Page Up` or `Page Down` to scroll through a tall page. With focus in the thumbnail strip, `↑` and `↓` select adjacent pages.

**Resume** reopens the file at your reading position and zoom. This device keeps up to 32 file positions per library, including playback times for local recordings. **Recent items → Clear history** removes those positions. Reading a file leaves your study plan unchanged.

## Notes, tasks and links

Open a card to visit its source, view a cover at full size or read a PDF or text file. Audio and video playback depends on your device’s codecs.

- **Add note** or **Edit** opens the Markdown text. Format the selection with the toolbar or use `Ctrl+B` for bold, `Ctrl+I` for italics and `Ctrl+K` for a link. Press `Enter` to continue a list and again on an empty entry to finish. Choose **Preview** to check the result.
- Click **+** beside **Tasks** or **Links**, enter a task or paste one or more public URLs, then press `Enter`. Use **Add image** for an image URL. Tasks and links are lines in the same note. For example, checking a task changes `- [ ]` to `- [x]`. Removing a link leaves any matching library card intact.
- **Tidy up** suggests changes such as turning a TODO into a task or listing a URL separately while keeping the original sentence. Uncheck changes you want to skip, then choose **Apply**. Review the draft before saving.

In the editor, choose **Save** to keep all changes or **Cancel** to discard them. Closing a card with unsaved edits prompts for confirmation. If another window saved the card first, copy your draft, reopen the card and merge your changes. Outside the editor, adding, checking or removing an entry saves immediately. To reverse a removal, choose **Undo** in the notification.

When a link matches another card, click it in **Links** to open that card. Choose **Open source** from the link’s menu to visit the website. Opening a note uses saved covers and cached previews. With **Load link previews** enabled, Polka can fetch previews when you save new links or choose **Refresh preview**. These cached previews stay out of backups.

### Find a passage

In search, press `Enter` to open the first result or `↓` to focus it. Use `Ctrl+Enter` (`⌘+Enter` on Mac) to open its source. Polka brings the first matching word in the note into view, even when it falls beyond the shelf excerpt.

The bar in the card shows the current field and counts matches within this card. Use its arrows, or press `Enter` and `Shift+Enter` with the bar focused to step forward and back. The count includes non-overlapping matches in the note, tasks, links, title, description, filename and URL. Tag filters and folder names do not add to the count. Copying, editing and exporting use the original Markdown.

Press `Esc` to return to the same place in the results with your query and selection intact. On the shelf, `Esc` clears the selection first. When nothing is selected, it closes search.

## Boards

In search, choose **Add to board** from a result’s menu, from the open card or from the selection bar. Type part of a board name or folder path. Press Enter to focus the first match, then Enter again to choose it. Escape cancels. **New board** lets you name a board and choose its folder.

Polka keeps search open and adds only missing references, in result order. Original cards stay in their folders. **Show** goes to the first addition or to the existing reference if all were already present. **Undo** removes this batch as long as the board version still matches. If you just created a board, it stays available.

Outside search, select cards and click **Add to board** to open the current folder’s board. **Board** reopens the last board in that folder or starts with a blank canvas. Click the board name to choose **New board**, search by board or folder name, or switch to another folder’s board. Click a star to add a board to **Favorites** on this device.

- Press `A` to choose cards from your shelf. Double-click a card to open it or a sticky note to edit it. Changes to cards on the shelf also appear on the board.
- Paste or drop images onto the board. Images with only a filename appear without a frame. Drag a corner to resize an image while keeping its proportions. Add a title or note to show a caption.
- Choose a tool and click where you want to place an element. Press `N` for a sticky note, `T` for text, `P` for the pencil and `E` for the eraser. Use `R` for a rectangle, `O` for an ellipse and `D` for a diamond. Press `V` to return to the selection tool.
- Drag from a connection point onto another block. The line snaps to the nearest point. Drop directly on a point for precise placement, or press `C` and select two blocks in order. Change the line style, color or label as needed.
- With **Select** (`V`), drag from empty space to select a group. Drag a block to move it. You can still hold `Shift` to start the selection box over a block. Press `Esc` while drawing the box to restore the previous selection.
- Hold Space and drag or use the middle mouse button to pan, even over blocks. To keep panning with the left button, right-click empty space and choose **Hand** (`H`). Press `V` or `Esc` to return to **Select**. On a touchscreen, drag empty space with one finger or choose **Hand** on the toolbar.
- Scroll with two fingers to pan and pinch to zoom. Some mice also send smooth scrolling events that pan the board. Use `Ctrl` and the wheel to zoom. Press `Shift+1` to fit the entire board, `=` or `−` to zoom and `0` to return to 100%.
- `Ctrl+D` duplicates selected notes, shapes, text and drawings. Each card can appear only once on a board, so duplication is unavailable if the selection includes a card.
- With the eraser, click an object or drag from empty space to enclose whole objects. Check the highlighted blocks and lines before releasing. Press `Escape` to cancel or undo the entire erase in one step.
- Press `Delete` or `Backspace` to remove selected blocks from the board. The cards stay in your library. Use `Ctrl+Z` to undo and `Ctrl+Shift+Z` or `Ctrl+Y` to redo.
- Boards save automatically. You can also press `Ctrl+S` with the default shortcuts. If two windows save conflicting changes, choose **Save a copy** to keep your version on a separate board. Use **Save as PNG** for a picture of the board. To share an editable board, [export a `.polka` file](EXCHANGE.md).

### Focus and progress

Select one or more blocks and choose **Focus**. Use **Selection** for just those blocks, **Directly connected items** to include their neighbors or **All connected items** to follow every branch in either direction. Choose **Dim others** or **Hide others**. Press `Esc` to return to the previous view. Focusing leaves the board layout intact.

Open **Board view settings** and turn on **Show progress**. Choose where to track progress, then select one or more cards and choose **Done** or **Mark as incomplete**.

- **On this board** is the default. Marks stay with this board. Press `Ctrl+Z` to undo a change.
- If a study list shares cards with the board, choose it under **Study list progress** to update its steps directly. Only cards in that list can be marked. Other lists and the board’s own marks stay unchanged. Choose **Undo** in the notification to reverse the update.

## Context menus

Right-click a card, folder, study step or board element. When you right-click a selected group, the menu applies to the whole selection. From the keyboard, focus an item with `Tab` and press `Shift+F10` or the Menu key. Press `Esc` to close the menu. Text fields keep their usual editing commands.

- **Shelf** — Right-click empty space to add an item, paste from the clipboard or select all cards. **Paste** reads the clipboard only when you choose it. If the browser blocks it, use `Ctrl+V` or `⌘+V`.
- **Card** — Choose **Today**, **Move** or **Tags** directly. Open **More actions** to add the card to another list. Use `→` to enter a group and `←` to go back. In narrow windows, tap the back arrow above the commands.
- **Sidebar** — Open a folder, create a subfolder, rename it or copy its contents as Markdown. You can copy a folder without leaving the current view.
- **Study list** — Mark a step complete, move it or remove it from the plan. The card stays in the library.
- **Board** — Right-click to place a sticky note or an item at that spot. Removing a block from the board preserves the original card.

## Card references and Markdown

On the shelf or in an open card, choose **… → More actions → Where it’s used**. Click a folder, study list or board to jump to the card in that folder, its step in the list or its position on the board. Press `Esc` to return to the same place in an open note.

Open [**Copy and export**](PREVIEW.md#save-a-complete-note-or-pass-its-identity-to-an-agent) for a single card. Choose **Save as Markdown…** to save or copy the complete note, including tasks and links, or **Share…** to prepare a [Polka file](EXCHANGE.md). Review any private text before sharing the document.

**Copy source link** copies the external URL. **Copy ID for agent** identifies the exact card for an [authorized agent](MCP.md#ask-about-one-card). On a saved board, choose it directly from the block’s menu to include that occurrence.

For a compact reference, choose **Copy as Markdown** in the group. You can also use the arrow beside a folder or study list name. To copy several cards, select them in Shelf, Gallery or List and press `Shift+M` or choose **Copy as Markdown** directly.

- The shelf copies titles and links in the current order. A study list also includes progress boxes, `[x]` and `[ ]`.
- The compact output omits attachments and note bodies. If a note has no custom title, its first line may appear as the title.
- Polka omits URLs that appear to contain keys or signatures and replaces potentially sensitive titles with an ellipsis. Review the result before sharing it.

## Keyboard shortcuts

On a Mac, use `⌘` in place of `Ctrl` and `Option` in place of `Alt`. Polka uses physical key positions across layouts. For example, `Shift+M` still works in the same position when you switch to a Russian keyboard layout.

| Action | Desktop app | Web app |
| --- | --- | --- |
| Open **Add** | `Ctrl+N` | `Shift+N` |
| Go to a [tab](TABS.md) by position | `Ctrl+1` to `Ctrl+8` | Select the tab |
| Go to the last tab | `Ctrl+9` | Select the last tab |
| Shelf | `Alt+1` | `Shift+G` |
| Gallery | `Alt+2` | `Shift+I` |
| List | `Alt+3` | `Shift+L` |
| Board | `Alt+4` | `Shift+B` |
| Show or hide the [Reference window](REFERENCE.md) | `Alt+Shift+R` if available while Polka is running | Desktop only |
| Open **Quick capture** from another app | `Ctrl+Shift+Space` while Polka is running | Desktop only |

Browsers usually reserve `Ctrl+N` and `Ctrl+number`. The following defaults work in both versions.

| Action | Shortcut |
| --- | --- |
| Open or close Settings | `Ctrl+,` |
| Show or hide the project sidebar | `Ctrl+B` outside a text field |
| Search the library | `Ctrl+K` outside a text field |
| Search the open board | `Ctrl+F` on the board. In the local Mac app, `⌘F` also searches a [supported image](#find-words-inside-a-saved-image) while it is open at full size. |
| Open the first search result or its source | `Enter` for the card or `Ctrl+Enter` for its URL while searching |
| Paste directly onto the shelf | `Ctrl+V` outside a text field |
| Save a form, edits or the checked items in a batch | `Ctrl+Enter` |
| Open a focused shelf card or toggle its selection | `Enter` to open, `Space` to select |
| Select multiple items or a range | `Ctrl+click`, `Shift+click` or `Shift+arrow keys`. You can also choose **More actions → Select** on one card. |
| Select all items in the current results | `Ctrl+A` outside a text field |
| Copy selected cards as Markdown | `Shift+M` or `Ctrl+C` when no text is selected |
| Move a card with the keyboard | `Alt+arrow keys` |
| Move selected cards to Trash | `Delete` or `Backspace` outside a text field |
| Undo the last move to or from Trash | `Ctrl+Z` before the next library change |
| Close a panel or clear the selection | `Esc` |

**Change a shortcut.** Open **… → Settings → Shortcuts**. Desktop shortcuts that work in any app are always visible. Expand a group with a click, `Enter` or `Space`. Choose an action and press the new keys. On a touchscreen, choose the keys from the list. `Esc` cancels recording and `Backspace` clears the shortcut. If the combination is taken, the previous shortcut stays active. The desktop app and browser remember their shortcuts separately.

**Using the shelf.** When a card has focus, `Enter` opens it and `Space` toggles its selection. The extra letter keys (`I` and `X` by default) can be changed or switched off independently. Moving a card to a folder and changing its order on the shelf are separate actions.

**Clear a desktop shortcut.** Click × next to the assigned keys, or click the shortcut and press `Backspace`. An unassigned action stays available from its menu. The shortcut stays off after restarting Polka.

**Restore a shortcut.** Click the circular arrow next to a changed action. To restore every default, choose **Reset all → Reset**. Change [extension shortcuts](#chrome-and-edge-extension) in your browser.

**Quick capture on macOS.** After a successful save, the small window closes and focus returns to the app you were using. If you have already switched windows, Polka leaves focus there. A failed save keeps the unsaved input available for retry.

A system-wide shortcut needs two modifiers, such as `Ctrl` and `Shift`, plus a main key. You can also use a single function key from `F13` through `F20` on Mac or through `F24` on Windows and Linux. For unavailable or shared keys, see [shortcut conflicts](REFERENCE.md#set-a-system-shortcut). If a browser, Wayland or your window manager intercepts a shortcut, use **Add**. When the system tray is available, closing the window leaves Polka running in the background. Use the tray or **Settings → Quit Polka** to exit completely.

## Clipboard capture

**Save one item.** While the desktop app is running, press `Ctrl+Shift+Space` from any app. Paste a link or screenshot, choose a folder and press `Ctrl+Enter`. To keep several URLs together in one note, check **Save as a single note**.

**Collect several items.** In the desktop app, open **… → Clipboard capture**. Polka collects only links by default. Turn on **Include text and screenshots** if needed. Click **Start capture**, minimize the window and copy items in other apps. Return to Polka and click **Stop**. Review the drafts, uncheck anything you want to skip, choose a folder and click **Save**. **Reset** clears all drafts.

- A session lasts up to five minutes and holds up to 100 drafts. Polka skips the previous clipboard contents and exact duplicates. Drafts stay in memory until you save or discard them. Quitting Polka clears unsaved drafts.
- Clipboard capture skips images over 12 MiB each and stops if the next image would bring the total above 48 MiB.
- Polka checks the clipboard periodically. If you copy items in quick succession, it may miss some. When you already have a batch of links, paste them all at once.
- Stop capture before copying passwords or personal information. The filter can miss sensitive data.

**In the web app**, open **… → Batch capture**. Paste links separated by spaces or line breaks and select the ones to save. The web app only collects items you paste into the form.

## Chrome and Edge extension

1. In the desktop app, open **… → Settings → Extension → Extension folder**. In the web app, choose **Download ZIP** and extract `Polka-Extension.zip` into a permanent folder. You can also use the project’s `extension` directory.
2. Open `chrome://extensions` or `edge://extensions`, enable **Developer mode** and click **Load unpacked**. Select the folder containing `manifest.json`. Leave the folder in place.
3. With the desktop app running on this computer, click **Connect** in the extension. Compare the six digits and approve the request in Polka only if they match. For a server, use **Settings → Extension → Copy connection** in Polka. Replace the default address in the extension with that string and click **Connect**. Use the eye to reveal or hide the key. The copy button copies the full connection string, including the key. Keep it private. The key lets the extension add items, quotes, tags and screenshots. It cannot read your library.

**HTTPS servers.** The extension names the requested site before you connect. If Chrome or Edge asks for access, approve the request to verify the connection. You can usually do this without opening browser settings. After revoking access, choose **Allow access** in the extension to request it again. Disconnecting removes the optional permission. For an HTTP-only server, use a [local SSH tunnel](SERVER.md) and paste its full connection string.

**Desktop connection.** The desktop app uses `127.0.0.1:37841`. If another service occupies that port, free it or set `POLKA_PORT` to a free browser-compatible port before launching Polka. Change the address in the connection field to match. The standalone server still uses `POLKA_BIND`.

The extension remembers the connection. When Polka is closed, you can reopen it and retry the save without pairing again. Failed saves are not queued. While the settings tab is visible it checks local availability. For connections approved by code, the extension also checks that the same key is in use before sending a capture.

**Default extension shortcuts.** On macOS use `Option` for `Alt`. To change a binding, open the extension settings and choose **Edit shortcuts**.

| Save to Inbox | Action |
| --- | --- |
| Current page or highlighted tabs | Click the Polka icon or press `Alt+Shift+H`. |
| Page or highlighted tabs with tags | Press `Alt+Shift+J`, enter comma-separated tags and press `Enter`. |
| Page with a screenshot of the visible area | Press `Alt+Shift+K`. |
| Current moment in a video | Press `Alt+Shift+L` at the desired time. |
| Quote with its source URL | Select text, right-click and choose **Save selection with source link**. |

**Video timestamps** work on YouTube, supported Vimeo players and video files opened directly over HTTP or HTTPS. Polka saves a link to the current second. The video stays on its original site. Open embedded videos in their own tabs and wait for ads to finish. Live streams are unsupported. If the extension detects a key or temporary signature in the URL or tab title, it skips the timestamp. Try the video’s public page.

For the same YouTube video, `t=94s`, `t=1m34s` and `t=94` all identify the same second. Polka also recognizes timestamps in fragments such as `#t=23s`.

**Save highlighted tabs directly.** Use `Ctrl`-click (`⌘`-click on macOS) or `Shift`-click in the browser tab strip, then use the usual page shortcut. Polka saves the highlighted pages in this window directly to Inbox. Allow temporary tab access if prompted. An amber badge such as `1/2` means that Polka added one of the two selected pages. A duplicate or a skipped page can explain the difference.

**Check a save.** If a page was already saved, skipped or could not be saved, a message appears for six seconds in the top right of the active web page where the browser allows it. It keeps keyboard focus and clicks on the page. Right-click the Polka icon and open **Last save** to read the result again, including on restricted pages. The browser also receives the result as the icon’s tooltip. These messages show counts and reasons without page titles, links or connection keys. Saving a single page directly or pasting its address into Quick capture can save the full link, including any embedded key.

**Save with tags.** Press `Alt+Shift+J` to focus the tag field. One page uses only the active tab. With several tabs highlighted, the list opens with those pages checked. Search by title or URL and adjust the selection. **Choose tabs** expands the single-page form without losing draft tags. It is also available in the extension settings. **Select all** applies to visible results. Review the total, including any checked tabs hidden by the filter, then click **Add selected** or press `Ctrl+Enter` (`⌘+Enter` on macOS). Both batch actions skip detected credentials in URLs and titles and release tab access before sending. Only new cards get tags.

**Switch libraries.** Connect the extension separately when you change libraries in Polka. In the extension settings, click **Disconnect** and pair again or paste the new library’s **Copy connection** details. A connection change clears the pending tab selection, so choose the tabs again after connecting.

The extension uses your browser’s language and works on regular HTTP and HTTPS pages. Screenshots require access to the active tab, which may be unavailable on internal browser pages. A green check mark confirms a save, an equals sign indicates a duplicate and a red exclamation mark signals an error. To change shortcuts, open `chrome://extensions/shortcuts` or `edge://extensions/shortcuts`.

## Settings and agents

Open **Settings** from the **…** menu, the icon at the bottom of the project sidebar or with `Ctrl+,` (`⌘,` on macOS). Press the same shortcut again to close Settings. Under **General**, you can change the language, theme, link previews and motion preferences.

### Choose a theme

Open **Settings → General → Theme** and select a labeled preview. Choose **System** to switch automatically when your device changes between light and dark mode. Choose **Light** or **Dark** for a fixed theme.

Polka remembers your choice on this device and updates other open windows of the same app. In the web app, the change applies to tabs using the same server address and browser profile.

### Connect an agent

The desktop app includes MCP. To install just the server, follow the [standalone installation guide](MCP.md#standalone-installation). Codex registration is optional.

1. Open **Agents · MCP** and choose your client from the list of icons.
2. Copy the first block and run the command in a terminal. If you see JSON or TOML, merge the `polka` entry into your existing settings. To have a trusted agent set up the connection, send it the **Agent prompt** from the second block instead.
3. Start a new chat and ask the agent to call `library_overview`. New libraries allow agents to read and add items. Check **Library access** and **Connection access** before granting additional permissions.
4. Try asking “Find three sources about Lumen in Polka. Suggest a plan for this evening with one exercise.” In Claude Code, you can also use `/polka:today`, `/polka:sources Lumen`, `/polka:study Blueprints` or `/polka:board Lighting`. Ask separately to save the plan when you’re ready.

The desktop app fills in its own path and includes any custom library directory automatically. Choosing a sync folder does not change the command. For a web or remote library, send **Agent prompt** to an agent on the computer that stores the library. For manual setup, see [Shared libraries](MCP.md#shared-libraries). The agent may send retrieved text to its model provider. It does not need your library keys. See the [connection walkthrough](https://kuderr.github.io/polka/en.html#connect) and [MCP guide](MCP.md) for examples and access limits.

## Data and privacy

Changes from another window, the extension or MCP appear on the shelf automatically. Tabs in the same browser can share a single notification connection. It carries only revision numbers and the running server’s instance ID. Each window uses its own key to fetch the cards. When notifications are unavailable, updates can take a few seconds.

On Windows, the default data directory is `%LOCALAPPDATA%\Polka\Library`. See the [storage overview](https://kuderr.github.io/polka/en.html#storage) and [data directories for each platform](SERVER.md#data-directories-and-keys).

When link previews are enabled, Polka can request the public page behind a saved link, the image specified by that page or a video preview from YouTube. Turn off **Load link previews** under **Settings → General** to stop automatic requests. Choosing **Refresh preview** requests the data separately. If a site restricts access, the card keeps its URL and title. Polka never takes a full-screen screenshot automatically.

### Move or share your library

**Save a separate ZIP before transferring your library.** Keep it outside the sync folder until you have checked the copy.

- **Find your files.** In the desktop app, go to **Settings → Library → On this computer**. Under **Attachments and covers**, open the folder or copy its path. Polka manages these files by content hash. To keep the original filename, save a copy from the card. The folder for syncing is configured separately.
- **Switch between computers using a folder.** In the desktop app, go to **Settings → Library → Choose folder**. Select a local folder on your cloud drive. Wait for your sync app to transfer every file, then choose the same folder on the second computer. See the [sync walkthrough](https://kuderr.github.io/polka/en.html#sync) and [folder setup and conflict recovery](FOLDERS.md).
- **Move once with a ZIP.** Choose **Settings → Backup → Save ZIP**. On the other computer, choose **Restore** in an empty library. The archive includes covers and files. Restoring it does not visit the saved websites. To look up missing covers, enable **Load link previews** and click **Find covers** in the restore notification or **Find missing covers** under **Settings → General**. If a site requires a login or has no suitable image, use **Upload cover** on the card.
- **Work on several devices at once.** Open **Settings → Library → Connect to another library** and enter the address and sign-in key of a trusted server. Polka stores the key on that device. See the [server guide](SERVER.md#share-one-library-across-devices).

Keep the sync folder and your ZIP backups private. Both carry unencrypted library data and allow up to 16 GiB of unique attachments per snapshot. A single attachment can be up to 128 MiB. The entire ZIP can be up to 17 GiB.

### Recover or send part of a library

| What you want to do | Where to start |
| --- | --- |
| Keep a local safety copy | A regular desktop profile keeps one day of [daily backups](BACKUPS.md) beside the library. In **Settings → Backup**, check the estimate and pick another drive for protection against disk failure. |
| Find older copies | Choose the folder containing the backups. Review the dates before deciding whether to save new copies there. |
| Reclaim space | Select one or more dates in the current library's backup list. Review how much space this frees, then confirm. |
| Recover one item | Open a saved date, search for the card or board and restore it as a copy. Today's edits remain available. |
| Bring back a block | Open **Board actions → [Board history](BOARD_HISTORY.md)**, choose an earlier version and select the missing block. |
| Repeat a lesson | Create a variant in board history and leave the completion marks behind. Make a card independent before editing its text separately. |
| Send someone a lesson | Select cards or open a board, choose **Share**, review the contents and save a [Polka file](EXCHANGE.md). |
| Add a selection to an existing library | Open the `.polka` file from the main menu, inspect any matching sources and add it as a new project. |
| Move an imported board | Drag the board onto a project or subfolder in the sidebar, or use **Move** in the board menu. The board keeps its links and progress. Cards stay in their original folder. Removing a top-level project sends its cards to the Inbox. |
| Reorganize projects | Drop a folder onto another folder to nest it. Drop it on **Projects** to move it back to the top level. |

## More ways to organize your library

See the [feature guide](PREVIEW.md) for examples and the [verification report](STATUS.md) for tested platforms.

| Task | Guide |
| --- | --- |
| Add optional tags, filter cards or merge tag names | [Tags](PREVIEW.md#organize-with-optional-tags) |
| Search the open board or follow its connections | [Find and navigation](PREVIEW.md#find-and-follow-a-block-on-a-board) |
| Use tags as directions on a board | [Directions](PREVIEW.md#show-a-direction-without-copying-cards) |
| Link boards or inspect a combined overview | [Board links](PREVIEW.md#link-boards-and-return-to-your-place) |
| Export a full note or copy an exact card reference | [Markdown and agent IDs](PREVIEW.md#save-a-complete-note-or-pass-its-identity-to-an-agent) |
| Restore removed boards, folders or study lists | [Recovery and keyboard controls](PREVIEW.md#recover-removed-objects-and-keep-keyboard-control) |

The [MCP reference](MCP.md) covers the tools and their access limits.

## Development

Install Node.js 24.13 or later with npm, the current stable Rust toolchain and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/). Windows needs the MSVC C++ build tools, Windows SDK and WebView2. On macOS, use Xcode with its command-line tools. On Linux, install the development packages for WebKitGTK 4.1, GTK 3 and the system tray libraries. A server build without the `desktop` feature needs no graphical libraries.

From the project root on Windows with Rust already installed, run the following in PowerShell.

```powershell
. ./scripts/env.ps1
npm.cmd ci
npm.cmd start
```

For a fresh checkout on Windows without Rust, run `./scripts/bootstrap.ps1`. It verifies the rustup installer checksum, prepares a project-local toolchain under `.tools` and installs npm dependencies. In each new PowerShell session, run `. ./scripts/env.ps1`. Use `npm.cmd` for the npm commands below in PowerShell. On macOS and Linux, run `npm ci` and use `npm` without the `.cmd` suffix.

### Build the app or server

Run builds from the project root. Quit the desktop app completely before starting another instance against the same library. For isolated tests, set `POLKA_DATA` to a fresh directory in your terminal.

```sh
# Build the web app and standalone server for the current platform
npm run server

# Windows x64
npm run desktop -- --bundles nsis

# Linux x86_64
npm run desktop -- --bundles deb

# macOS with Xcode
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run desktop -- --target universal-apple-darwin --bundles dmg
```

Rust embeds the built frontend at compile time. After changing the UI, run `npm run build` before invoking Cargo directly. During development, Vite updates the Tauri interface. Rebuild the server to check the updated web app in a regular browser.

The default output directory is `src-tauri/target/release`. Packages go in the `bundle` subdirectory. With an explicit compilation target, the target name appears between `target` and `release`. Setting `CARGO_TARGET_DIR` changes the base directory.

### Tests

Run the following checks from the project root. Browser tests use an installed Chrome by default. To use Playwright’s Chromium instead, run `npm exec -- playwright-core install chromium --no-shell` and set `CHROME_CHANNEL=chromium` before running them.

```sh
npm test
npm run server
npm run test:browser
node tests/showcase.mjs
npm run test:benchmark
npm run test:load
npm exec -- playwright-core install chromium --no-shell
npm run test:extension

# Check command arguments in Windows PowerShell and PowerShell 7
node tests/commands-windows.mjs

# After building for Windows, quit Polka and use a non-elevated terminal
npm run test:desktop
```

- **Core and browser tests.** `npm test` builds the web app and runs the JavaScript and Rust tests. `npm run test:browser` checks the standalone server and web client. `npm run test:mcp` covers access levels, versioned reads, board rendering and edits, tags, recovery and both transports. Set `POLKA_MCP_EXE` to the built desktop executable to test its MCP mode.
- **Client behavior.** `npm run test:client` includes sidebar layout and selectors (`test:ui`), note editing and card layout (`test:cards`), tags, group recovery and gallery (`test:shelf`), and board search, directions, links, images, focus and progress (`test:boards`). `test:flows` covers optional capture tags and `test:sharing` checks complete Markdown downloads and compact references. The wider suite also covers live updates, languages, shortcuts, context menus and scrolling with up to 100,000 cards.
- **MCP installers.** Run `npm run test:install:unix` with `sh`, Python 3 and `unzip` on macOS or Linux. On Windows, `npm.cmd run test:install:windows` uses both Windows PowerShell 5.1 and PowerShell 7.
- **Other browsers.** Install additional engines with `npm exec -- playwright-core install firefox webkit`. Set `POLKA_TEST_BROWSER=firefox` or `POLKA_TEST_BROWSER=webkit` before `npm run test:client`. In PowerShell, use `$env:POLKA_TEST_BROWSER="webkit"` for WebKit. The extension tests use Chromium.
- **Load.** `npm run test:load` creates a 10,000-item library, measures search and insertion, writes concurrently from eight clients and checks how quickly extension captures appear on screen. The report goes to `tests/results/benchmark-load.md`. Run `npm run test:large` to repeat the same workload with 100,000 cards and save a separate `benchmark-large.md` report.
- **Covers and imports.** `node tests/cover-import.mjs` checks archive restoration and identifies links with missing covers without downloading images. `npm run test:preview` also contacts public websites. `npm run test:collection -- path/to/backup.zip` expects a populated test library with projects, steps in the default study list and cards about Blueprints. Its screenshots may contain private data.
- **Windows dialogs.** Quit Polka before these checks. Set `$env:POLKA_TEST_WINDOWS_SAVE = '1'` before `npm run test:desktop` to test the system save dialog. Run `npm run test:desktop -- --folder-picker` to test folder selection. These tests open a visible window and fill in native dialogs only for the test process and its temporary directory. To test importing a separate archive, set `POLKA_TEST_LIBRARY` to its ZIP path. Polka restores it into a new test directory.

Tests create temporary profiles in `tests/results/run-*` and remove them on exit when possible. Set `POLKA_KEEP_TESTS=1` to keep them for debugging. Keep `tests/results` private.

Run `npm run format` to format the code. To refresh the [third-party notices](THIRD_PARTY.txt), run `cargo fetch --manifest-path src-tauri/Cargo.toml --locked` followed by `python scripts/notices.py` with Python 3.11 or later.

See [AGENTS.md](../AGENTS.md) and `.agents/skills/polka-*` for agent instructions. Four skills cover development and releases. `polka-research` covers finding materials and working with the library over MCP.
