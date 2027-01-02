# Folder and board tabs

Keep a search open while you work on a board. Choose **+** in the header, type part of a name or folder path, then use ↑, ↓ and Enter. Escape returns focus without opening anything. The picker shows the parent path for each match and marks open places. Choosing an open place switches to its tab.

The strip appears with the second place. A regular click in the project tree still navigates within the current tab. To keep both places, choose **Open in new tab** in a folder or board menu. Middle-click a tree row or hold Ctrl or ⌘ while clicking to open it in the background.

Actions in notifications use the tabs open when you click. For example, restore a board from Trash, middle-click it in the tree and choose **Open** in the notification. Polka switches to the board and keeps Trash open in its own tab.

| Action | macOS app | Windows and Linux apps | Any client |
| --- | --- | --- | --- |
| Find a place | ⌘T | Ctrl+T | **+** |
| Select a tab by position | ⌘1 to ⌘8 | Ctrl+1 to Ctrl+8 | Select the tab |
| Select the last tab | ⌘9 | Ctrl+9 | Select the last tab |
| Close a tab | ⌘W | Ctrl+W | ×, middle-click or Delete on a focused tab |
| Reopen the last closed tab | ⇧⌘T | Ctrl+Shift+T | History beside **+** |

Use ← and → to move between tab buttons and Enter to activate one. Closing the active tab returns to the most recently used place. The desktop close command dismisses an open dialog first and follows the usual window or tray behavior at the last tab. The browser keeps its tab shortcuts. An existing assignment for ⌘T or Ctrl+T takes precedence. Change **New tab** in **Settings → Shortcuts**.

Count tabs from the left. With three tabs, ⌘3 and ⌘9 both open the third tab and ⌘4 does nothing. Hover over a tab to see its shortcut. The view shortcuts follow the buttons from left to right. On Mac, ⌥1 selects Shelf, ⌥2 Gallery, ⌥3 List and ⌥4 Board. Use Alt on Windows and Linux. If an earlier custom shortcut already uses a number, you can keep it or reassign it in **Settings → Shortcuts**.

## What comes back

The shelf restores its query, type and tag filters, view, selection and scroll position. A board restores its camera, selection, Focus and linked-board navigation. Only the current canvas runs. Switching waits for pending board edits to save. A failed save keeps the editor open for recovery. Undo and redo belong to the same board version.

You can switch tabs by number from the shelf search box. While searching a board or editing a sticky note, the number keys stay with that field. New, close and reopen still work there. Polka waits for the text to save before closing the tab. While composing text with an input method or recording a shortcut in Settings, the keys stay with that control.

If deleting a folder takes you back to an open **All items** tab, its search and selection come back too. If deleting a board returns you to another open board, Polka restores its camera and Focus. With multiple tabs open, you can restore the active board from its tab if another window sends it to Trash.

The picker’s **Recently closed** section holds up to ten places in memory. Reopen any entry there, or use History repeatedly in reverse order. A restored tab returns to its former position. Opening a place afresh removes its earlier entry. A reload, a library switch or loss of access clears the tab session. The usual [Resume](../SPEC.md#shelf-and-navigation) entries and view preferences are separate.

## Agent access

A [read-only MCP connection](MCP.md#read-only) can alternate between folders and boards. Resolve current IDs with `library_overview`. Use `search_materials` with the folder ID and query, then `read_board` with the board ID. If an ID becomes unavailable, refresh the overview before continuing. These calls leave the window untouched. Tab history, selections, camera, scroll, shortcut settings and unsaved drafts stay on the device.
