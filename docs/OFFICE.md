# Read an Office attachment

Open a card and click its preview or choose **Read**. You can check a slide, read an assignment or look up a value without opening another application. **Back to card** returns to the note. **Save file** always exports the original attachment, including when a preview fails.

| File | In the reader | What may differ |
| --- | --- | --- |
| PowerPoint (.pptx) | Scroll vertically, choose a thumbnail on the left or enter a slide number. **Slide text** shows the text separately. A narrow portrait window also shows the text beneath a wide slide. | The reader places basic shapes, text boxes and embedded pictures using slide or layout coordinates. Fonts, wrapping, crops and styles can differ. Complex graphics, master decorations, media, animations and notes may be missing. |
| Word (.docx) | Scroll through headings, paragraphs, embedded pictures and simple tables in reading order. | Text reflows to the window. Page breaks, headers, footers, footnotes and tracked changes are not reproduced. |
| Excel (.xlsx) | Choose a visible sheet. Search within the sheet and page through the results. Column letters and original row numbers stay visible. | Cells show stored values. Formulas use their last cached result, which may be blank or out of date. Numbers and dates can appear as raw values. Charts, merged areas, formatting, hidden sheets and hidden cell contents are omitted. |

The **Slide thumbnails** button in the upper left toggles the same left panel used by the PDF reader. At window widths of 720 CSS pixels and above, the panel opens with the presentation. On a smaller screen, it opens over the slide on demand and closes when you choose a slide. You can scroll the thumbnails independently. The selected thumbnail follows the main reading view.

The slide counter and zoom controls sit at the bottom, just as in the PDF reader. On a wide screen they fit between **Back to card** and **Save file**. On a narrow phone they sit directly above those actions. Click the counter, enter a number and press **Enter** to jump. **Escape** cancels a pending number. Left, Right, Page Up and Page Down step through slides. Home and End go to the first and last. With focus on the thumbnails, Up and Down also work. The zoom controls range from 75% to 175%.

The full-screen control and the default **Z** shortcut keep the current file open. **Escape** clears an active sheet search first. Polka remembers the slide, scroll offset and zoom in the same local history as PDF and playback positions. Clearing recent history also clears saved slides. Sheet selection, filters and Word scrolling last only while that file is open.

## Card previews

Visible cards request a small sample with `poster=true` on the same authorized Office route as the reader. Polka verifies the original archive on disk, then reads the first slide, up to eight Word blocks, or up to eight nonempty rows from the first visible sheet with values. A hidden first slide keeps the file icon. Only the reader needs the rest of the deck. A separate queue keeps preview requests from occupying reader slots.

Images in this sample have a maximum dimension of 640 pixels and the response is limited to 6 MiB. Larger, encrypted or damaged content can keep a file icon. A saved custom cover takes precedence.

## Access and limits

The client requests a preview from its connected Polka server using the card ID, attachment hash and library generation. For the default desktop library the server runs locally. No document is sent to a conversion service. The reader never runs Office, opens other files from the computer, follows external relationships or evaluates formulas or macros. It reads a bounded set of parts in memory and re-encodes supported raster images. The preview creates no extra library files, cards or search entries.

An agent can use [read_material](MCP.md#ask-about-one-card) to identify the saved file and read the authored card notes. The reader grants no access to the document text, images or reading position through MCP. Capture keys also cannot request previews.

- Standard, unencrypted ZIP packages up to 64 MiB with at most 4,096 entries and 128 MiB of declared uncompressed data. The reader accepts stored and deflated parts. Split archives, ZIP comments and ZIP64 are outside this preview format.
- Up to 6 MiB of UTF-8 XML per part and 24 MiB across all parsed parts. Parts have node, nesting and attribute limits. No custom entities or document type declarations are accepted.
- At most 240 slides, 6,000 shapes and 12,000 text paragraphs across a deck. A flowing Word document can contain up to 5,000 blocks and 10,000 table cells.
- Up to 64 visible worksheets. Populated rows must fall within the first 10,000 rows of each sheet and the first 512 columns. The workbook budget covers 20,000 rows and 100,000 cell slots including gaps, plus 2 MiB of displayed cell text.
- The reader considers up to 160 embedded rasters. Individual images are limited to 16 MiB and 20 megapixels. The combined budget is 80 megapixels and 12 MiB after re-encoding. An unsupported or oversized picture can be omitted from an otherwise readable file.

Use **Save file** for the complete layout, a password-protected document, an older binary format or any file beyond these limits. Treat files from unknown sources with care in the original application.

## Verification

Run the [Rust tests](../src-tauri/src/office/tests.rs) with `cargo test --locked --release --no-default-features --lib --manifest-path src-tauri/Cargo.toml office::`. Build the web client and server with `npm run server`, then run [the browser scenario](../tests/office.mjs) with `node tests/office.mjs`. It creates a temporary library and generated fixtures. Set `POLKA_TEST_BROWSER` to `chromium`, `webkit` or `firefox` to select the engine.
