# Find words in saved images

This development feature for [#17](https://github.com/kuderr/polka/issues/17) uses Apple Vision in the local Mac app on macOS 13 or later. It reads English and Russian. Saving an image still takes one action and never waits for recognition.

## Find a label

Open a saved image at full size, then press `⌘F` or choose **Find text**. Type a word like `Multiply`. The viewer highlights the matching words, including repeated labels on the same line. Press `Enter` for the next one or `Shift+Enter` for the previous one. **Zoom in** brings the selected word into view. **Fit** returns to the whole picture. Press `Escape` to dismiss the search and release this one-off result. A reply that arrives after closing the search is ignored.

Press `⌘F` again to select the current query. If you opened an image from a board, the shortcut searches the image until you return to the board. **Settings → Shortcuts → Find on board or in image** changes or clears the shortcut for both views. The viewer leaves the system shortcut alone when image search is unavailable.

To find a picture across the shelf, enable **Settings → Library → Search text in screenshots**. You can keep searching while Polka checks one picture at a time. The settings show progress and skipped images. The usual folder, kind and tag filters still apply. A search can combine a word from a note with a label in its picture. Only results that depend on the picture carry the **In image** label. Open one to see the matching words.

The session covers the 100 newest cards by ID that have a saved image original or an uploaded cover. Polka picks those cards before checking formats. A WebP file takes a slot even though recognition skips it. Replacing an old card's cover keeps that card's place in the order. Use **Find text** in the viewer for an older picture.

## Scope and privacy

- Both entry points start off. The viewer can check one image without enabling shelf search. Turning the switch off, switching libraries or quitting drops the in-memory shelf index. New background work pauses while the window is hidden. A request already running can finish. Polka ignores its reply after you clear the index.
- The native command accepts a library generation, card ID and content hash. It checks the current saved original before reading and checks for changes again after recognition. If the card changed during the read, Polka discards the result and tries once more only when the same original still qualifies. Replacing or trashing the picture removes old results. Restoring it makes it eligible for another shelf pass. A closed viewer search stays closed.
- Only single-frame PNG and JPEG files qualify. The limits are 16 MiB, 16 million pixels and 8,192 pixels per edge. A result can contain up to 1,024 words with up to 512 UTF-16 units each and a 160 KiB native JSON buffer. Oversized or unreadable results are skipped. Vision may miss a label or use the surrounding line's box when it cannot locate a single word.
- Polka never submits pictures to an OCR service. Recognition reads saved bytes locally and skips web previews, thumbnails, Trash and unsaved clipboard drafts. The browser, remote connections, quick capture and other platforms have no recognition control.
- Recognized words and rectangles stay out of notes, tags, logs, backups and exports. The original picture remains part of normal library transfers. [MCP](MCP.md) has no access to the results, including indirect hits, counts and excerpts. Any future agent access or persistent index needs a separate permission and retention decision.

## Measurements

In two runs on an Apple M4 Pro with macOS 26.7.3, Vision recognized all 56 expected word regions each time, with zero extras. Each generated graph contained 12–18 px labels and four occurrences of `Multiply`. A hit required the correct case-insensitive word and a center within 18 horizontal and 12 vertical pixels on a 1,000 × 660 reference canvas. Times include reading the saved file and recognizing its contents.

| Generated original | Correct regions | First run | Repeat run | Serialized words |
| --- | ---: | ---: | ---: | ---: |
| Light PNG, first call | 14/14 | 347.9 ms | 386.9 ms | 1,210 B |
| Dark PNG | 14/14 | 80.2 ms | 93.6 ms | 1,226 B |
| Dark PNG, 2× | 14/14 | 86.9 ms | 115.4 ms | 1,291 B |
| JPEG, EXIF rotation | 14/14 | 80.7 ms | 108.4 ms | 1,216 B |
| Empty graph | 0/0 | 16.5 ms | 24.9 ms | 2 B |

The release-profile Rust test process peaked at 108.0 and 112.9 MiB resident across the two runs. Peak memory footprints were 150.9 and 153.8 MiB. The test summed file sizes in the temporary library immediately before and after each recognition call. Library growth was zero bytes for every call. These small synthetic examples leave accuracy and memory costs on dense images and large libraries open.

In a separate six-card Chromium run, authored search found three cards and missed the target graph. Enabling recognition added three image hits, including that graph. A test bridge ran the same Vision implementation in a separate process for each picture. The six checks took 2.56 s including process launches. Across ten scripted searches after indexing, the median time from entering `Multiply` to highlighting the second occurrence was 81 ms, or 148 ms including zoom. These timings measure automated UI actions and rendering on one machine.

Run `node tests/screenshot-vision.mjs` on a supported Mac for the generated native benchmark. After [building the web server](../README.md), run `node tests/screenshot-text.mjs` for the deterministic viewer, shelf, ZIP and MCP checks. The browser test uses a desktop bridge with fixed word boxes so it can also run on other platforms.
