export default {
  title: 'What you can do with Polka',
  lead: 'Follow a project on lighting in Unreal Engine as a collection of lessons, screenshots and notes becomes a study plan.',
  subjects: {
    capture: [
      'Skip duplicate links',
      'One of the four links is a duplicate. The three new cards use covers from Polka’s sample project.',
      [
        'Click Add and paste the links on separate lines or with spaces between them.',
        'While Polka is running, press Ctrl+Shift+Space in any app to open Quick capture.',
        'With the Chrome or Edge extension, press Alt+Shift+L on YouTube to save a link to the current second.',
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
  preview: {
    title: 'In development',
    notice: 'These features are in the test build. They’re not yet included in Polka {version}.',
    settings: 'Settings → Shortcuts → From any app → Reference window',
    explore: 'Explore the new features',
    shortcuts: {
      reference: [
        'Keep a reference on top',
        'While Polka is running, press this shortcut to show or hide the window. Inside, press Ctrl+K to pick another board or item. If the shortcut is taken, open the window from the Polka menu and choose a different shortcut in Settings.',
      ],
      tabs: [
        'New tab in the desktop app',
        'Choose a folder or board. Ctrl+W closes the tab and Ctrl+Shift+T brings it back. In a browser, use Polka’s on-screen tab controls.',
      ],
      images: [
        'Preview an image',
        'Focus an image on the shelf or a board and press Q. Browse with the arrow keys. Enter opens the card and Esc takes you back. Space selects images on the shelf. Hold Space and drag to pan the board.',
      ],
    },
    screens: {
      picker: 'Pick a board or item',
      preview: 'Preview and select images',
    },
    examples: {
      reference: [
        'Keep your board in sight',
        'A reference window with three images, a lighting note and an opacity slider',
        [
          'Open Reference window from the Polka menu or system tray. Choose a board or card from anywhere in the library and adjust the opacity. It stays above your other apps.',
          'In the main window, open a folder and a board in adjacent tabs. Switch back to the folder to pick up the same search and selection.',
        ],
      ],
      selection: [
        'From search to board',
        'Two tabs and three selected cards ready to add to a board',
        [
          'Search one folder, include its subfolders or search the whole library. Save a collection by folder, tags, type and date. New matches appear automatically.',
          'Press Q to compare images. Select the ones you want on the shelf and choose Add to board. Polka skips cards already on the board.',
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
          'Scroll through a PDF or jump to a page using the thumbnails on the left. Hide the sidebar for more reading space.',
          'Polka remembers your reading position and zoom level. Audio and video wait at your saved position until you press play.',
        ],
      ],
    },
  },
}
