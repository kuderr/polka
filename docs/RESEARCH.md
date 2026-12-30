# Design decisions behind Polka

Polka grew out of studying Unreal Engine. A single lesson might involve a tutorial, a specific moment in a video, a screenshot of your own graph and a short exercise. By the time you choose a category, format and tags, it’s easy to forget what caught your eye. That’s why pasting into Polka saves the item. You can organize it later.

## What we learned from other tools

| Observation | How Polka applies it |
| --- | --- |
| [Raindrop.io](https://raindrop.io/) uses collections, visual browsing, filters and duplicate detection to help people sort bookmarks. | Projects have subfolders, and you can browse cards in a grid or a list. If you paste a link you have already saved, Polka offers to open its card. |
| [Karakeep](https://karakeep.com/) keeps links, images and text together in a personal collection and supports self-hosting. | A single input accepts different kinds of material. SQLite stores the library locally, metadata loads in the background and you can run a server on your own infrastructure. |
| [Zotero](https://www.zotero.org/support/collections_and_tags) lets one source belong to several collections. | A folder gives an item a home. Study lists each keep their own order and completion marks for the same item. |
| [Obsidian Web Clipper](https://obsidian.md/clipper) can save a passage together with the original page address. | A selected quote goes on the page’s card. Later quotes append to the existing note. |

## From a collection to a study plan

1. **Shelf** shows projects and recent items at a glance. A familiar image or the first line of a note helps you recognize what you saved. Click the card to see its details or the arrow to open the source directly.
2. **List** shows the title, source and folder in compact rows so you can sort a large collection. Select several cards to bring up a shared action bar.
3. **Today** shows the current item and what to do next on the left, with the study queue on the right. On a phone the queue follows the task. You can return to any step.

The move menu and the choice of destination after pasting draw on [21ar/open-ui](https://github.com/21ar/open-ui), particularly [choosing a collection](https://github.com/21ar/open-ui/blob/main/guides/references/1827049989/DESIGN.md) and [actions after saving](https://github.com/21ar/open-ui/blob/main/guides/references/1129711171/DESIGN.md). We built Polka’s controls in React and shadcn/ui and used our own artwork.

## Why quick capture works this way

- A single paste works well for finished text, a group of links or files. A five-minute clipboard session helps when you’re browsing many pages. Keeping these actions separate means a normal paste leaves clipboard monitoring off.
- Previews come from public page metadata. Sites that require sign-in or build their content dynamically often have no usable preview image. You can capture the visible part of a tab or supply a cover yourself.
- The extension uses Chrome’s [temporary `activeTab` permission](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) when you act on a tab. Selecting a batch requires separate permission to list tabs. The extension releases that permission after reading the list and clears the selection if you switch libraries.
- [Tauri 2](https://v2.tauri.app/start/) connects a native window and a WebView to Rust. The same Rust code serves Polka’s desktop and web clients. You can keep a local library or connect several devices to one server. One process manages each database, which has its own settings and keys.

## A board alongside the shelf

The board needs a small set of tools and cards that stay up to date as the library changes. [Unidraw](https://unidraw.io/docs/faq/) has useful collaboration features. When we reviewed its public documentation, we couldn’t find a way to embed a standalone React editor in a local app. [Excalidraw](https://github.com/excalidraw/excalidraw) offers an embeddable MIT-licensed board that works well for drawing. Most of the work on a Polka board involves arranging cards with covers and links back to their sources.

We chose [React Flow](https://github.com/xyflow/xyflow) for its [custom React nodes](https://reactflow.dev/learn/customization/custom-nodes) and [perfect-freehand](https://github.com/steveruizok/perfect-freehand) for drawing strokes. Both use the MIT license. This lets us reuse Polka cards, keep the board local and load the list of boards before fetching individual drawings. The [third-party notices](THIRD_PARTY.txt) cover the dependencies we ship.

## Local agent access

Polka uses the [official Rust SDK](https://github.com/modelcontextprotocol/rust-sdk) and [local stdio transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports) for MCP. Clients get a set of tools for specific library tasks. See the [MCP guide](MCP.md) for examples and the limits on what an agent can do.

## How we evaluate changes

The [product specification](../SPEC.md) defines acceptance criteria. The [verification report](STATUS.md) records the results. For future releases, we track how long it takes a pasted card to appear, how long a search takes and how many actions it takes to save a find. We also test restoring a backup and check that clipboard capture leaves the library unchanged until you confirm.
