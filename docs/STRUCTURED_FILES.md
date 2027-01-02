# Reading data files in Polka

Click the preview in a file card or choose **Read**. The code icon shows the source text. The eye returns to the same table filter or expanded JSON branches. Press `Z` outside a text field for [full screen](PREVIEW.md#work-on-one-card-in-full-screen). **Back to card** returns focus to the reader action. **Save file** always downloads the original bytes.

## Tables

For CSV, Polka looks for commas, semicolons or tabs outside quoted fields in the first 20 records. A leading `sep=` line can specify one of these separators. TSV always uses tabs. Quoted cells may span lines. Two quotes inside a quoted field represent one literal quote. Values stay as text, including leading zeroes, dates, long identifiers and formulas.

Use the button next to search to include the first row in the data instead of treating it as column names. A single record is always data. Search filters rows by a case-insensitive substring in a cell. It keeps the original row numbers. Escape clears a populated search field when the browser passes the key to Polka. Use the page arrows for longer tables. Scroll within a long cell to read its entire value.

## JSON and Markdown

Expand a JSON object or array to inspect its fields. Use Enter or the left and right arrows on a branch. **Show more** reveals another 100 entries. JSON retains key order, repeated keys and the original spelling of numbers. JSON Lines (`.jsonl`, `.ndjson`) uses the source line numbers and skips blank lines.

Markdown (`.md`, `.markdown`) uses the same renderer as card notes. HTML stays inert. Embedded pictures do not trigger downloads. Opening a web link is a separate user action.

## Limits and privacy

The reader accepts files up to 4 MiB. Use UTF-8 or mark UTF-16 files with a byte order mark. Larger files and unreadable text can still be saved. If the decoded text is malformed or too complex for a structured view, Polka shows its source. Limits apply before rendering.

| View | Limits |
| --- | --- |
| CSV and TSV | 50,000 rows, 256 columns, 200,000 cells, 65,536 UTF-16 code units per cell. Each page shows up to 100 data rows or 2,000 data cells. |
| JSON and JSON Lines | 25,000 values, depth 48, 65,536 UTF-16 code units per literal. JSON Lines also limits input to 25,000 lines. |
| Markdown | 120,000 UTF-16 code units. The note parser can fall back to text when the time or token budget is exhausted. |

A visible card can request up to 64 KiB for a thumbnail. The reader loads the full attachment when opened. Filtering, expanding branches and switching views stay in memory. They do not update a card, import rows as materials or add data to the library index. [MCP](MCP.md) keeps its existing permissions. This reader does not expose file contents to an agent.
