export default {
  title: 'What you can do with Polka',
  lead: 'Follow a project on lighting in Unreal Engine as a collection of lessons, screenshots and notes becomes a study plan.',
  subjects: {
    capture: [
      'Adding to your library',
      'One of the four links is a duplicate. The three new cards use covers from Polka’s sample project.',
      [
        'Click Add and paste the links on separate lines or with spaces between them.',
        'Choose Add → Folder. In the folder tree, check the files and subfolders to copy. Polka skips files with identical contents.',
        'If a card has no cover, Polka shows the first page of a PDF or a frame from a video when available.',
      ],
    ],
    shelf: [
      'Cards and notes on the shelf',
      'Move three cards to References and add a note comparing two lighting setups.',
      [
        'Hold Ctrl, select the cards and drag them onto a folder in the sidebar.',
        'In the folder, click Add, write down your tasks and open the saved card on the shelf.',
        'Ctrl+K searches the whole library, and you can change the shortcut in Settings.',
      ],
    ],
    gallery: [
      'Gallery without cropping',
      'All five images get larger while the panorama and portrait shots stay fully in view.',
      [
        'Switch to Gallery, open the sort menu and choose Large cards.',
        'Filter by Images to see just the photos and illustrations.',
        'In Folder view, choose Include items in subfolders to compare shots from different folders.',
      ],
    ],
    detail: [
      'Tasks and links on one card',
      'Check off “Compare the shadows,” open the fog lesson and return to see two of three tasks complete.',
      [
        'Click the plus beside Tasks or Links to add a task or paste several links at once.',
        'Checking a task updates the line in your Markdown note, so there’s only one list to maintain.',
        'In the editor, click Tidy up and choose which lines to turn into tasks and which links to list separately.',
      ],
    ],
    board: [
      'Connect ideas on a board',
      'Move a sticky note and connect it to another one while keeping both original connections.',
      [
        'Select cards on the shelf and click Add to board.',
        'Press N for a sticky note and drag from a dot on its edge to another block.',
        'Polka saves edits automatically, and you can choose Save as PNG to share a picture of the board.',
        'Drag from an empty spot to select blocks with a box. To pan, hold Space and drag or drag with the middle mouse button.',
      ],
    ],
    focus: [
      'Focus on one idea',
      'Focus leaves just one sticky note and its two connected cards in view.',
      [
        'Select the note, click Focus and choose Hide others in the Directly connected items view.',
        'Choose All connected items to follow every branch beyond the first connection.',
        'Press Esc to return to the previous view with the layout intact.',
      ],
    ],
    study: [
      'Today’s study plan',
      'Click Completed on the Lumen lesson and the fog lesson opens with two steps left in the plan.',
      [
        'Drag cards into Today and arrange the steps in the order you want.',
        'When you return to the list, Polka opens the first unfinished step.',
        'On a board, turn on Show progress and select a study list to check off its steps on the cards.',
      ],
    ],
    storage: [
      'Files and backups',
      'Open Settings to find the path to your attachments and the Save ZIP button.',
      [
        'Polka stores files on this computer by default, and you can open the folder from Library in Settings.',
        'For a one-time transfer, choose Save ZIP under Backup and restore the archive into an empty library.',
        'To sync, choose a folder on your cloud drive and wait for the files to transfer before connecting a second computer.',
      ],
    ],
    agents: [
      'Connect an agent',
      'In Settings, open Agents · MCP, select Claude Code and copy the setup prompt.',
      [
        'The client starts Polka locally with --mcp and communicates with it over stdio.',
        'Polka fills in the path to the app, so you don’t need an HTTP URL or a database path.',
        'Send the prompt to an agent you trust, as it may share text from your library with its model provider.',
      ],
    ],
  },
  screens: {
    settings: 'Shortcut settings',
    picker: 'Pick a board or item',
  },
  examples: {
    quick: [
      'A note from any app',
      'Quick capture over an article about forest lighting',
      [
        'While Polka is running, press Ctrl+Shift+Space in any app to open Quick capture.',
        'Type an idea and press Ctrl+Enter. Polka saves the note to your Inbox and returns you to your document.',
      ],
    ],
    browser: [
      'A page and a screenshot from your browser',
      'A lesson on light in fog open in a browser with the Polka extension',
      [
        'With the Polka extension in Chrome or Edge, press Alt+Shift+H to save the page.',
        'Found a frame you like on the same page? Alt+Shift+K adds a screenshot to the existing card.',
        'With the Chrome or Edge extension, press Alt+Shift+L on YouTube to save a link to the current second.',
      ],
    ],
    reference: [
      'Keep your board in sight',
      'A board with three pictures and a note floating over the Polka website',
      [
        'Press Alt+Shift+R to show or hide a window above other apps. Choose a board or card and adjust the opacity.',
        'Choose Unlock board to move cards or drag in photos from your computer. Polka saves the changes to the board.',
        'If the shortcut is taken, open the window from the Polka menu and change the shortcut in Settings. Press Ctrl+K to search in the window.',
      ],
    ],
    selection: [
      'From search to board',
      'Two tabs and three selected cards ready to add to a board',
      [
        'Search one folder, include its subfolders or search the whole library. Save a collection by folder, tags, type and date. New matches appear automatically.',
        'In the main window, open a folder and a board in adjacent tabs. Switch back to the folder to pick up the same search and selection.',
        'On the shelf, press Space to select cards and choose Add to board. Polka skips cards already on the board.',
      ],
    ],
    preview: [
      'Browse nearby cards',
      'Photo card with thumbnails',
      [
        'Click a card or press Enter to open it. Browse with the arrow keys or the thumbnails below. Click the photo to zoom in. Press Z for full screen. Press Esc to leave full screen and again to close the card.',
        'In either view, press I to show or hide the details panel. The note stays below the photo. Polka remembers the panel setting on this device.',
        'The card menu keeps Today within reach and groups copying, exporting and sharing a file together.',
      ],
    ],
    passage: [
      'Jump to a passage',
      'Matches for Lumen in a note about depth in a scene',
      [
        'Open a note from search results. In the match bar, press Enter for the next match or Shift+Enter for the previous one. Esc returns to results.',
        'On macOS 13 or later, you can turn on local text recognition to search PNG and JPEG screenshots in English and Russian.',
      ],
    ],
    reader: [
      'Pick up where you left off',
      'A scrolling PDF with page thumbnails on the left and the current page highlighted',
      [
        'In a PDF or PPTX, pick a thumbnail on the left or enter the page or slide number at the bottom.',
        'Polka remembers your reading position and zoom level. Audio and video resume where you left off when you press play.',
        'Choose Read to search rows in CSV and TSV files, expand JSON branches or read formatted Markdown.',
        'DOCX, XLSX and PPTX previews simplify the layout. Polka shows saved formula results without recalculating them.',
      ],
    ],
  },
}
