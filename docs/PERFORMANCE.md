# Performance experiments on large libraries

## Polka 1.5.1 with covers and motion

On 1 January 2027, five alternating pairs compared the published [1.5.0](https://github.com/kuderr/polka/releases/tag/v1.5.0) and [1.5.1](https://github.com/kuderr/polka/releases/tag/v1.5.1) servers and their embedded clients. The machine was an Apple M4 Pro with 24 GiB of memory running macOS 26.7.3 arm64. Chromium 161.0.8219.4 used a 1,250 × 840 viewport at 1× scale. Each run used a fresh server, library copy and browser profile. All figures below are medians unless stated otherwise. The scope excludes native startup, the desktop WebView and discovery of remote previews. The [pre-release measurements](https://github.com/kuderr/polka/blob/v1.5.1/docs/PERFORMANCE.md) are preserved with the tag.

Both shelves had 100,000 cards. The first had short text on every card. The mixed shelf had two tags per card and 10,000 long notes. Both used the same 3.71 GB of local JPEGs with previews and normal motion enabled. The five bundled photos supplied the pixels. Different JPEG comments gave the files distinct hashes. Each opening decoded nine visible covers and requested another six nearby.

| Operation | Short 1.5.0 | Short 1.5.1 | Mixed 1.5.0 | Mixed 1.5.1 |
| --- | ---: | ---: | ---: | ---: |
| Initial catalog, MB | 43.76 | 43.76 | 85.87 | 66.87 |
| First card, ms | 197.8 | 202.4 | 391.1 | 326.4 |
| Visible covers decoded plus two frames, ms | 226.4 | 234.1 | 432.6 | 351.6 |
| First search, ms | 133.5 | 133.1 | 899.9 | 417.1 |
| Repeat search, ms | 65.8 | 66.2 | 466.1 | 232.1 |
| Paste a note, ms | 51.1 | 50.4 | 50.6 | 64.4 |
| Peak renderer footprint during opening, MiB | 175.6 | 174.4 | 341.5 | 281.6 |
| JS heap after collection, MiB | 65.0 | 65.0 | 110.2 | 90.7 |

The profiling runs above collected garbage once after opening to measure retained JS before the first search. Each search used a rare term, waited for the long-note results and checked the exact card. The first request builds the search cache. Repeats use the median of the next five queries per trial. The [website timings](STATUS.md#website-measurements) use separate runs with normal browser garbage collection. On short cards the opening and search times stayed within one display frame of each other. On the mixed shelf, the first search took less than half as long. Pasting a note took about one frame longer in this set.

Five more alternating pairs left garbage collection to Chromium throughout the timed actions. On the mixed shelf, the first card appeared in 376.3 → 316.7 ms and the visible covers in 403.4 → 347.8 ms. The first search took 899.8 → 433.2 ms and repeat searches took 466.2 → 232.9 ms. Pasting took 50.7 → 50.5 ms. The slower paste from the profiling runs did not repeat.

The shorter excerpt only applies to notes over 2,048 Unicode scalar values. These notes already required a separate full read. With the new protocol, clients receive 1,024 scalar values and the full UTF-8 byte count. Both sides use complete strings if they cannot agree on the excerpt version. All 100,000 rows matched after reconstructing the full bodies, including 10,000 deferred notes.

The search cache retains its 16 MiB budget and 8 KiB maximum mask. The speedup comes from folding common Russian and ASCII text in one pass and avoiding repeated normalization of combining sequences. Greek sigma, accents, decomposed characters and other unsupported combinations take the Unicode path for the entire string. Comparisons included missing and common terms, punctuation, multiple terms, mixed case and another search after a write. The ordered IDs and term indexes matched. In a separate three-pair test with Greek, Chinese, combining accents and emoji in every long note, the first server query took 1,703 → 1,293 ms.

### Transfer and memory

Five runs per release and display density scrolled the short shelf for four seconds at 3,000 CSS pixels per second. The server produced the smaller images on demand from the same files. At 1× the visible grid tiles were 301 × 157 CSS pixels. At 2× both builds fetched the full 700-pixel covers.

| After the 1× scroll | 1.5.0 | 1.5.1 |
| --- | ---: | ---: |
| Image payload from navigation through scrolling, MB | 5.80 | 1.54 |
| Browser GPU process, MiB | 613.9 | 396.5 |
| Largest renderer process, MiB | 241.3 | 220.3 |
| Server process, MiB | 33.3 | 35.3 |
| Frame interval p95, ms | 16.8 | 16.7 |

Process figures use macOS physical footprint from `proc_pid_rusage`. They include browser overhead and should be compared within each row. JS heap memory belongs to the renderer. The GPU figure describes Chromium's graphics process. Measurements were taken 220 ms after scrolling stopped. Both releases fetched 156 images at 1×. The smaller files reduced the payload by 73%.

The server spends CPU and memory on resizing. It retains up to 256 encoded images within 8 MiB. A tile that outgrows its rendition requests the full cover. Gallery, board, detail and export paths use the usual files. At 2× the grid payload stayed at 5.80 MB and the GPU process measured 614 MiB in 1.5.0 and 621 MiB in 1.5.1.

The four-second snapshot does not predict sustained GPU use. In a separate stress check, each release scrolled 24,000 CSS pixels down and back six times at 1×. Image traffic went from 110.66 to 29.42 MB. Both runs created 2,979 object URLs and retained 63 at the end, one for each mounted card. The graphics processes reached 807 and 825 MiB, respectively. This was one run per release.

Three more pairs opened the mixed shelf and left it idle with normal garbage collection. The renderer peaked at 340 MiB in 1.5.0 and 283 MiB in 1.5.1. At 15 seconds the newer version still held more memory, 282 versus 223 MiB. At 32 seconds the readings were 157 versus 190 MiB. The collector's timing matters when comparing individual snapshots.

### Remote catalog transfer

Chromium emulated 100 Mbit/s download and 10 ms latency through a loopback forwarder. The forwarder passed the server's bytes through unchanged. Each row gives the median of three trials with the published 1.5.1 server. The time runs from navigation to the first card.

| Encoding | Short catalog, MB | First card, ms | Mixed catalog, MB | First card, ms |
| --- | ---: | ---: | ---: | ---: |
| Uncompressed | 43.76 | 3,740 | 66.87 | 5,630 |
| gzip | 8.55 | 921 | 21.24 | 1,961 |
| Zstandard | 4.29 | 572 | 11.95 | 1,217 |

These are simulated network conditions. The short synthetic rows share a lot of text. The more varied mixed shelf compresses less. Direct loopback access skips compression. Incremental edits still send only the changed rows.

### Repeat the UI checks

Run `npm run server` or point `CARGO_TARGET_DIR` at a directory containing the matching `release/polka-server`. Set `POLKA_BENCH_ITEMS` to 10000, 50000 or 100000. Run `npm run test:covers` for short cards or `npm run test:covers -- --long-notes` for two tags per card and 10% long notes. The [fixture](../tests/benchmark-covers.mjs) needs about 4 GB of free storage at the largest size. It uses only an isolated test profile and the bundled examples. The [benchmark](../tests/benchmark.mjs) records visible covers and the end of their fade separately. It writes JSON under `tests/results/`. The scroll, process footprint and network comparisons above were separate profiling runs.

## Earlier 1.5.0 experiments

[PR #2](https://github.com/kuderr/polka/pull/2) · 1 January 2027 · macOS ARM64, Apple M4 Pro, 24 GiB RAM, Node 25.6.1

**Keep the current SQLite engine and cache settings for this release.** Smaller search masks helped on long documents when the cache ran out of space. The 2 KiB cap deserves a follow-up. Sharing a single database reader between search and initial loading made the two operations wait for each other. The board measurements point to rendering costs when the whole scene is visible.

PR #2 changed documentation only. [PR #1](https://github.com/kuderr/polka/pull/1) already included compact catalog rows, 2,048-character previews, loading complete notes on demand, a bounded search cache, visibility-aware updates, batched MCP reads and board viewport culling. Its keyboard focus fix was independent of these experiments.

## Where the time went

The baseline used the application tree at `45ce642` and generated notes with two tags each, 50 tags in total and 10% long bodies. The catalog measurements include the short previews and tag assignments. The reference sent all catalog rows even when the browser mounted just 63 cards.

| Cards | Compact response, bytes | Catalog API, ms | Shelf opening, ms | Full-body search, ms |
| ---: | ---: | ---: | ---: | ---: |
| 10,000 | 5,064,623 | 25.99 | 115.20 | 115.88 |
| 100,000 | 50,995,326 | 258.51 | 394.68 | 1,816.26 |
| 500,000 | 256,731,426 | 1,414.61 | 1,839.73 | 10,582.60 |

The first two rows are medians. The last row is a single scale check without covers or PDFs. At 500,000 cards Chromium sampled 814,710,784 bytes of renderer RSS and 358,728,188 bytes of JavaScript heap after garbage collection. Neither is a peak across processes. The response size measures uncompressed RPC data. This run did not test the ZIP catalog limit or native WebView memory.

A separate 100,000-card profile measured 407.5 ms to a visible card plus two animation frames, including 321.0 ms to receive and parse the catalog. In an instrumented server run, producing rows and memberships took 294.6 ms and metadata took 5.5 ms. The writer lock stays held during serialization. Reducing the number of mounted cards alone leaves the cost of sending every row.

## Searching long notes

A lookup normalizes text, then checks exact substrings. The cache keeps some normalized bodies and uses bit masks of overlapping UTF-8 byte triples for more rows. A missing bit can rule out a match. A possible match still needs exact verification. Rows past the roughly 16 MiB budget are read and normalized again. Edits invalidate the cache and idle entries expire after 30 seconds.

In one instrumented 100,000-card run the cache held 260 complete normalized texts and 1,998 masks. Another 7,742 long notes needed a scan. A repeated rare query read 249,284,658 bytes and spent 1,480.6 of 1,650.4 ms normalizing them. No masked rows needed verification for that query.

### Smaller masks

Each alternative changed only the upper limit on bytes per mask. These are elapsed milliseconds from the request through JSON parsing on loopback. Each arrow compares the reference with its candidate in the same experiment. The repeated-text fixture contained 100,000 notes, including 10,000 long notes with a small vocabulary. Five pairs alternated execution order. Cold means the first query in a fresh process with a warm filesystem cache.

| Repeated text | 512 B cap | 2 KiB cap |
| --- | ---: | ---: |
| First rare query | 2,093 → 2,253 | 2,098 → 2,143 |
| Warm rare query | 1,583 → 1.78 | 1,595 → 1,228 |
| Warm absent query | 1,567 → 1.51 | 1,582 → 1,194 |
| Warm common Cyrillic word | 1,952 → 1,947 | 1,968 → 1,952 |
| Rare query after an edit | 2,085 → 2,235 | 2,112 → 2,141 |

With the 512 B cap, warm rare queries on a separate diverse set of 10,000 long notes took 366.52 → 420.41 ms, slower in every one of three pairs. Absent queries took 331.70 → 3.79 ms. Smaller masks cover more notes but can also send more false matches to the verifier. **Reject a blanket 512 B limit.**

### Correction to the original 2 KiB comparison

The original diverse-text comparison measured almost identical times. It could not test the effect of this cap. The reference computes `next_power_of_two(floor(normalized_bytes / 8))` clamped to 256–8,192 bytes. All 10,000 normalized notes were 8,302–15,205 bytes long. Every row that used a mask already requested 2,048 bytes. The two caps first differ at 16,392 normalized bytes.

For a new comparison, join each generated body to the body five positions ahead with a newline, wrapping at the end. This preserves the 80/20 split between shuffled multilingual passages with URLs and high-entropy stress cases. The resulting 10,000 notes contained 232,044,718 normalized bytes. Each was 16,978–29,951 bytes long and would request a 4 KiB mask in the reference implementation.

Each of the six possible orders of three binaries ran once. Each start used a byte-checked database copy and six queries. The first rare query primed the cache. All 108 replies matched an independent full scan for card IDs and original term indices, with the expected generation and revision.

| Extended diverse text, median ms | Reference | 2 KiB cap | 512 B cap |
| --- | ---: | ---: | ---: |
| First rare query | 1,306.32 | 1,333.44 | 1,408.41 |
| Warm rare query, 2 hits | 1,040.23 | 869.25 | 1,143.90 |
| Warm absent query | 984.84 | 742.64 | 55.36 |
| Warm common Cyrillic word | 1,129.05 | 1,047.36 | 999.44 |
| Warm `C++` | 1,124.86 | 1,060.76 | 906.84 |
| Mixed terms including Unicode, duplicates and NUL | 1,348.37 | 1,351.81 | 1,345.57 |

The 2 KiB cap improved all six warm rare trials and all six warm absent trials. Median improvements were 16.4% and 24.6%. The first query cost 2.1% more at the median. Mixed results varied by less than 1%. These findings apply to these queries on one synthetic corpus.

### When more masks do not help

A second run kept only the final 2,000 joined notes (46,589,638 normalized bytes). Both configurations could cover the corpus. Six pairs used three starts per order. All 108 replies matched the full scan.

| Smaller set, warm median ms | Reference | 2 KiB cap |
| --- | ---: | ---: |
| Rare | 60.97 | 61.04 |
| Absent | 1.39 | 1.56 |
| Three ASCII letters, `qzq` | 27.08 | 32.69 |
| Three Cyrillic letters, `пен` | 78.08 | 77.51 |
| `C++` | 134.88 | 148.69 |
| Two letters, `UI` | 206.88 | 205.63 |

The 2 KiB cap lost all six pairs on `qzq` and `C++`. Saving mask space has little value when there is no uncached tail. Keep the existing maximum of 8 KiB. A useful next test would shrink masks only under memory pressure and record how many rows need exact verification, including during incremental typing and after edits.

### Caching one exact answer

A separate prototype reserves up to 256 KiB from the existing budget for one serialized response. It checks the library generation, revision, normalized terms and their original indices. Board subsets bypass the entry. Oversized responses do not enter the cache. An edit invalidates it and the same 30-second idle timeout applies.

The prototype was ported to the 1.5.0 candidate at `85df04e` in isolation. All 224 Rust library tests passed. Four pairs of optimized servers alternated order on the 100,000-card repeated-text fixture. All 56 replies matched the expected IDs, term indices, generation and revision.

| Request in sequence, median ms | Reference | One cached answer |
| --- | ---: | ---: |
| First rare query | 2,120.52 | 2,107.96 |
| Repeat immediately | 1,623.04 | 0.72 |
| Absent term | 1,607.44 | 1,613.60 |
| Return to the rare query | 1,610.50 | 1,591.16 |
| Common word `освещение` | 1,974.53 | 1,975.60 |
| Repeat the common word | 1,955.36 | 3.65 |
| Rare query after editing a title | 2,100.59 | 2,106.82 |

The gain requires the same answer to be requested again. The shelf already reuses its current search result and waits 60 ms before starting a new request. Typing normally changes the terms. A changed tag filter could reuse the same words, but the frequency of such requests is unknown. Measure hits, bytes displaced from the document cache and end-to-end search time during scripted shelf use before adding this cache. A general cache for cards, folders and inactive boards was not tested.

### SQLite full-text search

The FTS5 check used 40 generated long notes and 14 cases including partial words, Cyrillic, URL fragments, punctuation, short terms, accents, Greek sigma, duplicate indices and NUL. The default `unicode61` tokenizer missed Russian substrings. Trigram candidates followed by exact verification and a fallback scan for short or NUL-containing terms matched the oracle on rerun. The trigram index added 393,216 bytes to a fixture with 211,024 source bytes, plus 245,760 bytes for normalized storage. Test larger libraries, edits, import, rebuild time, disk space and rollback before introducing an index.

## Loading while editing or searching

Moving catalog reads to the existing shared SQLite WAL reader let an edit finish sooner. A full-body search could then occupy the same reader and delay the entire catalog. Four alternating pairs on 100,000 cards reproduced the trade-off.

| Operation, median ms | Reference | Shared reader |
| --- | ---: | ---: |
| Catalog alone | 366.44 | 385.23 |
| Edit started during catalog load | 363.48 | 0.95 |
| Catalog started during warm search | 366.01 | 1,970.89 |

The client waited 10 ms after dispatching the first request before starting the second operation. This approximates overlap without proving server scheduling. The overlapping catalog matched the full pre-edit snapshot. The next revision contained the edit. The search and concurrent catalog also returned the expected data. The 5.4× slowdown on the latter request rules out using this shared reader. A dedicated reader would need its own memory, concurrency and write-latency checks.

A separate paged endpoint prototype used an older base. It lacks a stable revision across pages, a response byte limit and equivalent manual ordering. Before switching the shelf, define how it will handle changes between pages, selection across unloaded rows, sorting, filters and accurate counts. Small SQL pages alone do not measure those costs.

## Boards, idle windows and media

Five runs per camera opened the same 3,000-block board in Chromium at 1,250 × 840. Each pan trial used six hand drags with verified translations. Pan values are the medians of the five per-run 95th percentiles.

| Camera | Mounted blocks / lines | Board RPC, ms | Selection to stable view, ms | Pan frame gap, ms |
| --- | ---: | ---: | ---: | ---: |
| Fit all, zoom 0.04629 | 3,000 / 2,999 | 13.7 | 1,137.1 | 116.6 |
| Center, zoom 1 | 16 / 25 | 13.5 | 130.4 | 16.7 |

Culling already skips offscreen blocks. Fitting the entire board leaves everything visible. A separate trace recorded 334.4 ms of layout and 215.8 ms of paint in the fitted view. Timing categories may overlap. The low-detail prototype replaces text with icons at low zoom, including on an unselected block that receives keyboard focus. Preserve readable text on focus and test keyboard navigation before comparing the two renderers at identical cameras.

Sixteen idle-watch and catalog-memory tests passed in the original investigation. The proposed visibility change duplicates behavior already on the current branch. Tray memory, CPU, wake-up latency and the cost of unloading a WebView remain unmeasured.

Polka keeps original media and fits covers within 780 × 620. Eight synthetic media and PDF checks passed in Chromium on macOS, but the source revision of the tested binary was unconfirmed. There is no paired memory measurement for a thumbnail pyramid or a shared disk budget. Compare peak memory across the app and renderer processes with the same files before choosing thumbnail sizes.

## Storage engine

The embedded Turso 0.8.4 probe failed on `WITHOUT ROWID` in `item_tags`. Enabling experimental support allowed table creation but failed on the existing secondary index `boards_by_card ON board_cards(item)`. Enabling experimental index methods did not resolve this. The corresponding SQLite schema checks passed.

The original 100,000-row comparison used a simplified schema on **both** engines. A warm seven-field projection took 44.89 ms with SQLite via rusqlite 0.44.0 and 66.98 ms with Turso. A filtered folder page of 100 rows took 18.38 versus 13.69 ms. A reversible edit took 0.574 versus 0.736 ms. These are medians from the recorded engine probe. The recheck reviewed the raw results without rerunning the engine benchmark. The folder query gain does not resolve the schema incompatibility. Ordinary reopen and matching settings cannot establish crash recovery or power-loss durability.

## Release comparison on one machine

Four local pairs compared the optimized standalone servers and embedded clients from [1.4.0](https://github.com/kuderr/polka/tree/v1.4.0) and [the 1.5.0 candidate](https://github.com/kuderr/polka/tree/417fc5f403786f75f97aec71f24ea964473cb2ce). Each ran in a fresh directory with Chromium. The order was AB, BA, AB, BA. Both used the same `tests/benchmark.mjs --large` workload with 100,000 short cards. The only change to the 1.4.0 driver was to use the platform search shortcut on macOS. These figures are medians of four runs per version.

| Operation, ms | 1.4.0 | 1.5.0 candidate |
| --- | ---: | ---: |
| Full state request | 185.15 | 184.90 |
| Open to first card | 244.65 | 183.35 |
| Search to visible result | 66.90 | 50.40 |
| Paste to visible note | 50.00 | 49.95 |
| Batch write, median of per-run p95 values | 4.40 | 6.50 |
| Concurrent writes and delta checks | 48.45 | 70.80 |
| Download ZIP | 318.70 | 320.65 |
| Restore ZIP | 1,033.25 | 1,102.45 |

Opening and visible search improved by about a quarter. Concurrent writing took longer in all four pairs. Each of ten rounds used eight writers adding 25 notes and one shared URL each, plus a reader polling incremental changes. All 2,010 distinct additions reached the reader exactly once. After a further 200 extension additions, all 102,215 cards matched after ZIP restore. The p95 difference is 2.1 ms per batch locally. These runs do not isolate the cost of any one feature.

The hosted Ubuntu results were much more variable. For the same application tree, write p95 was 26.5 ms in [the first main CI attempt](https://github.com/kuderr/polka/actions/runs/53123903894/attempts/1), 426.8 ms in [the documentation run](https://github.com/kuderr/polka/actions/runs/53123916901) and 717.8 ms in [the packaging trial](https://github.com/kuderr/polka/actions/runs/53123903448). All three load stages completed their checks. The first run later timed out in a separate WebKit motion test. Before changing the writer, capture the individual round times, writer lock waits, reader requests and SQLite checkpoint activity on a reproducible slow run.

## Scope and next checks

The timings describe synthetic local fixtures on one machine. Tests used independent candidates and fresh data copies. No user library was sampled. The standard `npm run test:load` and `npm run test:large` checks use short cards. Compare them separately from the mixed long-note profiles. The experimental binaries and custom fixtures are separate from the release.

Prioritize a fitted-board renderer that keeps focused text visible, an adaptive mask trial across several library sizes and a dedicated reader for the catalog. For each change, compare alternating builds on identical data, verify exact results after writes and measure first use, repeated use, memory and the slowest interactions. Repeat on native WebViews before drawing platform-wide conclusions.
