# Share a selection

On one shelf card or in an open card, choose **… → Copy and export → Share…**. For several cards or a board, choose **Share…** directly. Review the titles, complete text, links, filenames, board blocks, connector labels and total size before saving. A second check compares the approved preview with the exact contents at export time. If the selection changed, open the preview again.

| Output                | Contents                                                                                            |
| --------------------- | --------------------------------------------------------------------------------------------------- |
| `.polka`              | Editable cards, their attachments, displayed covers, board positions and links inside the selection |
| Markdown ZIP          | A readable `Polka.md` and the selected cards’ original attachments under `files/`                   |
| Unpacked Polka folder | The same versioned files as the editable package, suitable for local review in Git                  |

A portable selection can be added to a populated library. Use a [full backup](GUIDE.md#move-or-share-your-library) to move a whole library to an empty profile. [Folder sync](FOLDERS.md) has its own format and conflict rules.

## What leaves the library

A standalone text card always carries its complete Markdown body, including task checkboxes. Notes attached to links and files and board completion marks are off by default. Board text, drawings and selected connector labels are part of the shared scene. The progress option applies to each board’s own marks.

A partial board includes only the selected blocks and the allowed connectors between those blocks. Add a linked board explicitly to keep a jump into it. If the target board or anchor is missing, the sender sees a warning and the exported block retains its text without a destination. Sharing never follows a link automatically.

The package excludes Trash, previous revisions, unselected projects, study lists, tag dictionaries, folder paths, capture records, cached descriptions, hidden original covers, account settings and connection credentials. The original bytes of selected attachments travel with the package. Inspect their contents and embedded metadata before sharing. Text written into cards or blocks can also include private information. The files are unencrypted. Keep a Git repository private unless you intend to publish everything in its history.

## Opening a package

1. Open a `.polka` file or choose its unpacked directory in the local desktop app. The preview verifies the selection without changing library rows or fetching saved URLs.
2. Check the proposed project name and any URL or attachment matches. By default, the copy is independent. A matching active URL becomes an editable text card with the incoming URL and note. This preserves both people’s text under Polka’s unique URL rule. An independent file card can share the same stored bytes.
3. To reference an existing card on an incoming board, explicitly choose that match. The existing card keeps its location, title, notes and cover. If the URL and note together exceed the 1 MiB text limit, the preview requires reuse or a smaller selection. A selection with only reused cards and no boards would create an empty project and cannot be submitted.
4. Confirm to create a separate top-level folder. New cards, boards, blocks and connectors receive local IDs. The importer remaps internal jumps, anchors, marks and order in one transaction. Repeating the import after another preview creates a separate project with an available name.

**Undo** removes the latest imported project while the library revision is unchanged and the same library process remains open. Any subsequent library write or restart invalidates the receipt. Reused cards remain intact. The ordinary startup cleanup reclaims unreferenced attachment bytes.

## Unpacked files and Git

In the local desktop app, choose the folder option and pick a **parent** directory. Polka creates `Polka Export` inside it. To track the files in Git, use the parent as the repository root. You control commits, branches and remotes. Polka never invokes Git. Keep private material out of public repositories.

Each card or board has its own readable JSON file. For example, changing the text of card 2 in an otherwise identical selection changes only `Polka Export/cards/2.json`. Identical media share one file per content hash. New binary content adds a file, and Git can keep earlier bytes in its history after you remove them from the working tree.

When exporting again, pick the same parent. Polka recognizes the last export from that local profile and asks before replacing changed content. It leaves unrelated folders and manual edits untouched. After editing files or switching branches, choose a fresh parent to export again. To import a previous version, select the folder **containing** `manifest.json`. Review the preview and add it as a separate project.

## File format

Format `polka`, version `1`, uses a single ZIP with stored or deflated entries. Each JSON file uses UTF-8. Polka writes two-space indentation, a final newline, stable names and a fixed ZIP timestamp. The manifest contains the ordered IDs. A text-only edit to one card changes its own JSON file and leaves the manifest and unrelated files untouched.

```json
{
  "format": "polka",
  "version": 1,
  "name": "Field notes",
  "includeNotes": false,
  "includeProgress": false,
  "cards": [8, 15],
  "boards": [3]
}
```

| Path               | Contract                                                                                                                                                                    |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `manifest.json`    | One manifest. Card and board lists match the files exactly.                                                                                                                 |
| `cards/<id>.json`  | One card with `id`, `kind`, `title`, `url`, `body`, `filename`, `attachment`, `cover` and `size` in bytes. Media fields are empty or lowercase SHA-256 digests.             |
| `boards/<id>.json` | `id`, `name` and a `scene` with `nodes` and `edges`. A card block references a package card by `item`. A board jump refers to a package board and optionally a block on it. |
| `files/<sha256>`   | One file per distinct referenced attachment or cover. The importer verifies the actual bytes and length.                                                                    |

Use positive decimal card and board IDs without leading zeroes. A ZIP contains only regular file entries at these paths. Duplicate paths, inconsistent headers, overlapping records, aliases, path traversal, encrypted entries, unsupported versions, undeclared data and dangling references fail validation. These checks detect damage. They cannot establish who created a package. The importer never executes an attachment. Open only attachments you trust. Generated Markdown links use paths based on a hash and a conservative filename extension.

The current limits are 10,000 cards, 128 boards, 30,129 entries, 32 MiB of JSON, 128 MiB per media file and 1 GiB each for the entire ZIP and the sum of unpacked files. Existing board and text limits still apply. The ZIP uses a standard single-volume directory without an archive comment. An import may need temporary room for both the uploaded ZIP and its unpacked files.

## API and verification

Every endpoint uses an authenticated `POST`. Only the owner and full library devices can use these routes. An extension credential or an MCP session key grants no access. Binary uploads use the raw request body.

| Route                                | Request and result                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/share/preview`                 | JSON with `generation`, optional `ids`, `boards`, `name`, `format` (`polka` or `markdown`), `includeNotes` and `includeProgress`. A board requires its `id` and `version`. Omit `nodes` and `edges` for the whole board, or supply arrays of element IDs. The result includes a digest, the complete contents, omitted jumps, ZIP bytes and unpacked bytes. |
| `/api/share/export`                  | Send the same JSON plus the preview `digest` to stream the approved ZIP.                                                                                                                                                                                                                                                                                    |
| `/api/share/inspect`                 | Send the raw `.polka` file for a receiver-specific preview and digest.                                                                                                                                                                                                                                                                                      |
| `/api/share/import?digest=…&reuse=…` | Send the same file with the inspection digest and an optional comma-separated list of **package** card IDs to reuse. Returns the new `folder`, `name`, created card `ids`, `boards` and an `undo` token.                                                                                                                                                    |
| `/api/share/undo`                    | JSON with the `undo` token from the last successful import.                                                                                                                                                                                                                                                                                                 |

The export digest covers a sorted map of paths to content hashes. The receiver’s digest also binds the destination library generation, available name, matches and their versions. The importer checks that decision again inside the transaction. Directory readers and ZIP readers use the same content checks.

Build and run the [two-library scenario](../tests/transfer-pack.mjs) from the repository root with disposable profiles.

```sh
npm run server
node tests/transfer-pack.mjs
cargo test --locked --release --no-default-features --features server --manifest-path src-tauri/Cargo.toml --lib transfer_pack::tests
```
