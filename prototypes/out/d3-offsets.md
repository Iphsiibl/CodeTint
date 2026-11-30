# D3 - The Offset Model

*Measured by `prototypes/d3-offsets.mjs` (web-tree-sitter 0.27.2, tree-sitter-typescript 0.23.2, typescript 5.9.3, node v26.13.0). Raw numbers: `out/d3-offsets.json`.*

## Headline

**web-tree-sitter 0.27.2 does NOT report UTF-8 byte offsets. It reports UTF-16 code-unit offsets - i.e. JavaScript string indices - directly.** The byte/UTF-16 conversion the D3 brief assumed was needed does not exist in this binding.

### Evidence

| # | check | result |
|---|-------|--------|
| R1 | `src.slice(node.startIndex, node.endIndex) === node.text` over 4,988 leaves of synthetic CJK/emoji/combining, 500 lines | **0 mismatches** (src 20,204 UTF-16 units / 29,200 UTF-8 bytes) |
| R2 | `src.slice(node.startIndex, node.endIndex) === node.text` over 4,988 leaves of synthetic ASCII, 500 lines | **0 mismatches** (src 22,202 UTF-16 units / 22,202 UTF-8 bytes) |
| R3 | `src.slice(node.startIndex, node.endIndex) === node.text` over 353,418 leaves of corpus checker.ts (3.1 MB, 1 non-ASCII char) | **0 mismatches** (src 3,120,980 UTF-16 units / 3,120,982 UTF-8 bytes) |
| R4 | `src.slice(node.startIndex, node.endIndex) === node.text` over 165 leaves of corpus extendedUnicodePlaneIdentifiers.ts | **0 mismatches** (src 673 UTF-16 units / 819 UTF-8 bytes) |

A single non-ASCII character is enough to make UTF-8 byte offsets diverge from UTF-16 indices; the corpus file `checker.ts` differs by only 2 bytes over 3.1 MB, the synthetic CJK file by 26,000 bytes.

### Per-construct divergence

| construct | UTF-8 bytes | UTF-16 units | delta | tree-sitter span matches UTF-16? | tree-sitter span matches UTF-8 bytes? |
|---|---|---|---|---|---|
| ASCII | 5 | 5 | 0 | **yes** | yes |
| CJK han - 中文 | 6 | 2 | 4 | **yes** | **no** |
| Japanese kana/kanji - 日本語 | 9 | 3 | 6 | **yes** | **no** |
| Korean hangul - 한국어 | 9 | 3 | 6 | **yes** | **no** |
| Emoji U+1F600 (astral, surrogate pair) | 4 | 2 | 2 | **yes** | **no** |
| Astral letter U+1D54F (surrogate pair, non-emoji) | 4 | 2 | 2 | **yes** | **no** |
| Combining sequence - e + U+0301 | 3 | 2 | 1 | **yes** | **no** |
| Mixed a/中文/emoji/combining | 16 | 11 | 5 | **yes** | **no** |
| Lone surrogate U+D800 (EDGE CASE) | 3 | 1 | 2 | **yes** | **no** |

### What a byte-offset implementation would render

| construct | slice(src, utf16Start, utf16End) | slice(src, utf8ByteStart, utf8ByteEnd) |
|---|---|---|
| ASCII | correct | correct |
| CJK han - 中文 | correct | **WRONG** |
| Japanese kana/kanji - 日本語 | correct | **WRONG** |
| Korean hangul - 한국어 | correct | **WRONG** |
| Emoji U+1F600 (astral, surrogate pair) | correct | **WRONG** |
| Astral letter U+1D54F (surrogate pair, non-emoji) | correct | **WRONG** |
| Combining sequence - e + U+0301 | correct | **WRONG** |
| Mixed a/中文/emoji/combining | correct | **WRONG** |
| Lone surrogate U+D800 (EDGE CASE) | correct | **WRONG** |

### Astral characters are ONE character, not two

A surrogate pair is not split by the parser: the identifier node spans the whole pair and its `startIndex` is a UTF-16 index, not a UTF-8 byte offset.

| case | identifier | code points | span (UTF-16 units) | span (UTF-8 bytes) | start is UTF-16? | start is UTF-8 byte? | slice == text? |
|---|---|---|---|---|---|---|---|
| astral identifier U+1D54F | `𝕏` | U+1D54F | 2 | 4 | **yes** | yes | **yes** |
| emoji identifier U+1F600 | `😀` | U+1F600 | 2 | 4 | **yes** | yes | **yes** |
| astral identifier + sibling | `𝕏` | U+1D54F | 2 | 4 | **yes** | yes | **yes** |
| CJK identifier | `变量` | U+53D8 U+91CF | 2 | 6 | **yes** | yes | **yes** |

### Column semantics

`node.startPosition.column` is also a UTF-16 code-unit column, not a byte column:

| case | reported column | UTF-16 column | UTF-8 byte column |
|---|---|---|---|
| CJK before node, same line | 19 | 19 | 21 |
| emoji (astral) before node, same line | 20 | 20 | 22 |
| combining before node, same line | 19 | 19 | 20 |
| ASCII only, same line | 19 | 19 | 19 |

### Adjacent API surfaces

Every offset-taking API in this binding uses the same UTF-16 code-unit space:

- `descendantForIndex(i)` - both queries land inside the same node because the utf-8 byte index 31 is ALSO utf-16 index 31 (= char "t" of "const"); the reported span [27,32) proves the index space is utf-16 code units
- `includedRanges` - the utf-16 range [27,36) yields exactly "const b ="; the utf-8 range [31,40) yields text starting at utf-16 index 31 ("t b = 3;") - i.e. the range is interpreted as utf-16 code units
- `Tree.edit()` - a UTF-16-indexed edit re-parses correctly (root end 42, expected 42, ok=true)
- `parser.parse(callback)` - the read callback receives a utf-16 code-unit index; `src.slice(index)` is the correct way to supply the text

## Conversion cost (contingency: what a byte-offset binding WOULD cost)

Even though the product does not need a conversion, these numbers size the trap that a byte-offset implementation would fall into.

| file | UTF-16 len | UTF-8 bytes | leaves | segments | boundaries to convert | bulk table build | streaming merge (no table) | naive per-node | naive vs streaming |
|---|---|---|---|---|---|---|---|---|---|
| corpus checker.ts (3.1 MB) | 3,120,980 | 3,120,982 | 353,418 | 328,407 | 656,814 | 31.2965 ms (12.48 MB RAM) | 22.6292 ms | 414,489.38 ms (linearThroughOrigin prediction) | 18316.6x |
| corpus program.ts (268 KB) | 268,287 | 268,287 | 30,470 | 27,499 | 54,998 | 1.5788 ms (1.07 MB RAM) | 2.2211 ms | 4,463.43 ms (measured) | 2009.6x |
| synthetic 10,000-line ASCII | 462,214 | 462,214 | 99,991 | 79,993 | 159,986 | 2.7815 ms (1.85 MB RAM) | 3.5217 ms | 18,561.27 ms (measured) | 5270.5x |
| synthetic 36,000-line heavy CJK/emoji (~1 MB UTF-16 / ~1.3 MB UTF-8) | 1,539,559 | 2,187,559 | 360,000 | 288,000 | 576,000 | 9.4594 ms (6.16 MB RAM) | 13.2342 ms | 800,625.99 ms (linearThroughOrigin prediction) | 60496.7x |

### The naive trap, and how its cost was measured

The naive conversion decodes the byte prefix [0, offset) on every call, so the TOTAL WORK is exactly sum(offsets) bytes - that quantity is computed exactly from the file, never modelled. The cost is then measured directly: for each file a LADDER of prefixes is measured with a FULL naive run over every segment boundary of that prefix, and the ladder is fitted to that measured data (two models: time = k * work through the origin, and a power law fitted in log-log space). Where the full run of the whole file was affordable it was ALSO measured end to end, both models are validated against that measurement, and the better-validated model is used to extrapolate the files where no full run was affordable.

sumOfByteOffsets is exact: conversion i decodes [0, offset_i), so the run decodes sum(offsets) bytes in total. leafSumOfByteOffsets is the same quantity for the per-leaf variant. These are the O(n^2) quantities: 268 KB -> 7.4 GB, 462 KB -> 36.7 GB, 3.1 MB -> 1.01 TB.

| file | boundaries | exact prefix bytes decoded | full naive run executed | measured total | linear ladder prediction | linear error | power-law prediction | power-law error | best estimate |
|---|---|---|---|---|---|---|---|---|---|
| checker | 656,814 | 1,013,730,583,442 | no (work over the 60 GB budget) | n/a | 414,489.38 ms | n/a | 878,230.47 ms | n/a | 414,489.38 ms (linearThroughOrigin prediction) |
| program | 54,998 | 7,428,819,032 | yes | 4,463.43 ms | 3,289.88 ms | -26.29% | 3,362.5 ms | -24.67% | 4,463.43 ms (measured) |
| synth10k | 159,986 | 36,717,115,105 | yes | 18,561.27 ms | 21,079.82 ms | 13.57% | 33,133.23 ms | 78.51% | 18,561.27 ms (measured) |
| synthCJK1M | 576,000 | 626,934,560,340 | no (work over the 60 GB budget) | n/a | 800,625.99 ms | n/a | 496,449.35 ms | n/a | 800,625.99 ms (linearThroughOrigin prediction) |

The ladder itself - FULL naive runs over prefixes of the same file, each prefix parsed by tree-sitter so the boundary set is the real one:

| file | ladder point (lines) | exact prefix bytes decoded | measured naive time | measured throughput |
|---|---|---|---|---|
| checker | 1,000 | 53,577,358 | 12.4 ms | 4.322 MB/ms |
| checker | 2,000 | 541,877,719 | 92.22 ms | 5.876 MB/ms |
| checker | 4,000 | 3,813,196,721 | 2,449.64 ms | 1.557 MB/ms |
| checker | 8,000 | 20,942,483,956 | 8,404.09 ms | 2.492 MB/ms |
| program | 1,000 | 182,551,992 | 35.65 ms | 5.12 MB/ms |
| program | 2,000 | 881,101,189 | 161.9 ms | 5.442 MB/ms |
| program | 4,000 | 4,130,531,850 | 1,879.92 ms | 2.197 MB/ms |
| synth10k | 1,000 | 356,314,118 | 78.37 ms | 4.546 MB/ms |
| synth10k | 2,000 | 1,436,452,014 | 240.43 ms | 5.974 MB/ms |
| synth10k | 4,000 | 5,785,021,105 | 3,474.11 ms | 1.665 MB/ms |
| synthCJK1M | 1,000 | 468,269,409 | 729.22 ms | 0.642 MB/ms |
| synthCJK1M | 2,000 | 1,884,194,760 | 3,636.91 ms | 0.518 MB/ms |
| synthCJK1M | 3,000 | 4,253,357,340 | 4,872.11 ms | 0.873 MB/ms |

| file | ladder points | fitted k (ms per prefix byte) | R² | exponent (time vs file bytes) | exponent (time vs work) |
|---|---|---|---|---|---|
| checker | 4 | 4.089e-7 | 0.9821 | 2.433 | 1.15 |
| program | 3 | 4.429e-7 | 0.9733 | 2.45 | 1.27 |
| synth10k | 3 | 5.741e-7 | 0.9481 | 2.707 | 1.36 |
| synthCJK1M | 3 | 1.277e-6 | 0.7961 | 1.784 | 0.892 |

The ladder method is validated on the files where the full naive run of the whole file was affordable: `program.ts` **4,463.43 ms measured** vs 3,289.88 ms linear prediction (-26.29% error) and 3,362.5 ms power-law prediction (-24.67% error), and `synthetic 10,000-line ASCII` **18,561.27 ms measured** vs 21,079.82 ms linear prediction (13.57% error) and 33,133.23 ms power-law prediction (78.51% error). The `checker.ts` and heavy-CJK totals are extrapolations (a full naive run of checker.ts would decode 1,013,730,583,442 bytes), not measurements.

Two extrapolation models are fitted to the measured ladder: (a) time = k * work through the origin, (b) time = exp(intercept) * work ^ exponent fitted in log-log space with a free intercept. Both are validated against the MEASURED end-to-end full naive runs on the files where that run was affordable; the model with the lower mean absolute error is used for the files where no full run was affordable.

| extrapolation model | mean abs. error vs the MEASURED full runs |
|---|---|
| linearThroughOrigin | 19.93% |
| powerLaw | 51.59% |

Selected model for the files with no affordable full run: **linearThroughOrigin** (validated on program, synth10k).

The naive measurement is itself noisy, so the naive column is an order-of-magnitude figure, not a precise one: the same full run was executed twice on the same file in the same process and the two measurements differ.

| file | full naive run #1 | full naive run #2 | spread |
|---|---|---|---|
| synth10k | 18,561.27 ms | 10,711.55 ms | -42.29% |

For the files with no affordable full run the two extrapolation models disagree, so quote the range, not a single number: `checker` 414,489-878,230 ms; `synthCJK1M` 496,449-800,626 ms.

A least-squares model (`msPerCall = a + b*byteOffset`) was tried first and REJECTED: Fitted on real data it produces NEGATIVE intercepts (checker.ts a = -0.22 ms, synth10k a = -0.0105 ms), i.e. negative predicted costs, and errors up to 7,000% against measured values. The per-call cost is not linear in prefix length: measured decode throughput swings between 1.4 and 6.1 GB/s across prefix sizes because every call allocates a fresh prefix string and GC interferes. The throughput is therefore measured, not fitted.

A throughput-scaled estimate (`total = sum(offsets) / throughput`, throughput from an instrumented stride sample of the boundary list) was tried second and REJECTED too: the sample and the full run disagree by 19% (program.ts) and 181% (synthetic 10,000-line ASCII): the sample runs cold, the full run hot, and the decode throughput moves by more than 3x inside one process. Replaced by the measured ladder of full runs.

Per-leaf vs per-segment granularity barely moves the number, because the O(n) prefix decode dominates:

| file | segment boundaries | naive total | leaf boundaries | exact work ratio leaf/segment |
|---|---|---|---|---|
| checker | 656,814 | 414,489.38 ms | 706,836 | 1.0751x |
| program | 54,998 | 4,463.43 ms | 60,940 | 1.1103x |
| synth10k | 159,986 | 18,561.27 ms | 199,982 | 1.25x |
| synthCJK1M | 576,000 | 800,625.99 ms | 720,000 | 1.25x |

The bulk table and the streaming merge are both O(n) in the file and both beat the naive approach by orders of magnitude. The streaming merge is the better of the two on checker.ts: 22.6292 ms with O(1) extra RAM, versus 31.2965 ms plus 12.48 MB of RAM for the table (plus 71.0695 ms of lookups).

## What the product needs

Both rendering strategies need UTF-16 offsets:

- **A** - slice the source into segments, one `<span>` per segment: `source.slice(start, end)`.
- **B** - one `<pre>`, wrap ranges: `Range.setStart(textNode, offset)` / `Text.splitText(offset)`.

Both are UTF-16 indexed, and UTF-16 is exactly what tree-sitter gives us, so **the conversion count is zero**.

| file | leaves | segments | segment/leaf | reduction |
|---|---|---|---|---|
| corpus checker.ts (3.1 MB) | 353,418 | 328,407 | 0.9292 | 7.08% |
| corpus program.ts (268 KB) | 30,470 | 27,499 | 0.9025 | 9.75% |
| synthetic 10,000-line ASCII | 99,991 | 79,993 | 0.8 | 20% |
| synthetic 36,000-line heavy CJK/emoji (~1 MB UTF-16 / ~1.3 MB UTF-8) | 360,000 | 288,000 | 0.8 | 20% |

Historical comparison: `out/d1g-architecture.json` reported 353,418 leaves -> 328,407 segments on checker.ts (7.08% reduction). This run reproduces that.

The leaf-vs-segment gap is small, so converting per-leaf vs per-segment barely matters - but it does not matter AT ALL, because no conversion is needed. The granularity that matters is: **one index table per document, and only if a byte-based source of offsets ever appears.**

## Oracle cross-check (TypeScript compiler API)

The oracle is `TypeScript compiler API ts.createSourceFile (UTF-16 code-unit positions)`. For each identifier: take the UTF-16 span from TypeScript, find the tree-sitter leaf at the same start offset, compare the end offset and the text.

| file | sample | identifiers checked | matched exactly | match rate | text mismatches |
|---|---|---|---|---|---|
| corpus checker.ts (3.1 MB; 1 non-ASCII char at 73% in) | first 500 | 500 | 500 | **100%** | 0 |
| corpus checker.ts (3.1 MB; 1 non-ASCII char at 73% in) | last 500 | 500 | 500 | **100%** | 0 |
| corpus extendedUnicodePlaneIdentifiers.ts (astral identifiers) | first 500 | 40 | 40 | **100%** | 0 |
| corpus extendedUnicodePlaneIdentifiers.ts (astral identifiers) | last 500 | 40 | 40 | **100%** | 0 |
| synthetic CJK/emoji file (500 lines) | first 500 | 500 | 500 | **100%** | 0 |
| synthetic CJK/emoji file (500 lines) | last 500 | 500 | 500 | **100%** | 0 |
| synthetic ASCII file (500 lines) | first 500 | 500 | 500 | **100%** | 0 |
| synthetic ASCII file (500 lines) | last 500 | 500 | 500 | **100%** | 0 |

The `last 500` samples matter: they sit past the divergence point in `checker.ts`, so they prove that tree-sitter and TypeScript stay in agreement across a non-ASCII character.

Every leaf of the tree is indexed by its start offset, and a TypeScript identifier counts as a match when ANY leaf starting at the same offset has the same end offset AND the same text. The tree-sitter node type is NOT assumed to be "identifier": TypeScript's isIdentifier() is also true for the `undefined` keyword, which tree-sitter-typescript gives its own node type, so a strict type comparison produces 5 false mismatches on checker.ts. The matched node types are recorded per check.

### Whole-file census of the byte-offset hypothesis

The "first 500 identifiers" sample is **not** a valid measurement of the damage on `checker.ts`: all 500 identifiers in the sample sit before the single non-ASCII character, so they would render correctly even under the wrong hypothesis. The census below walks **every** identifier in the file.

| file | identifiers in file | span identical to UTF-16 | span shifted | rendered WRONG | wrong % | first wrong identifier |
|---|---|---|---|---|---|---|
| corpus checker.ts (3.1 MB; 1 non-ASCII char at 73% in) | 122,241 | 91,805 | 30,436 | 30,435 | **24.9%** | "parent" @ UTF-16 index 2295111 |
| corpus extendedUnicodePlaneIdentifiers.ts (astral identifiers) | 40 | 0 | 40 | 40 | **100%** | "𝑚" @ UTF-16 index 26 |
| synthetic CJK/emoji file (500 lines) | 997 | 0 | 997 | 995 | **99.8%** | "変数0" @ UTF-16 index 39 |
| synthetic ASCII file (500 lines) | 997 | 997 | 0 | 0 | **0%** | n/a |

## Recommendation

**Use UTF-16 code-unit offsets as the product's internal currency.** tree-sitter already speaks it, the DOM speaks it, and the TypeScript oracle agrees with it 100% with zero conversion.

- **Internal currency:** UTF-16 code-unit offsets, exactly as `node.startIndex` / `node.endIndex` report them.
- **Conversion site:** nowhere in the hot path. Per-file overhead of the offset model is **0 ms**; the only cost is the one-time parse.
- **If a byte-based binding ever appears** (e.g. native `tree-sitter`, which does report UTF-8 bytes): convert segment boundaries only, in ONE streaming pass over the source - not per node with `TextEncoder`/`TextDecoder`, which is O(n) per call.
- **Cost of that contingency:** bulk table build = 31.2965 ms and 12.48 MB of RAM for the 3.1 MB checker.ts; streaming merge (one pass, no table, O(1) RAM) = 22.6292 ms for 656,814 boundary conversions. The naive approach would be ~18316.6x that.
- **Guard:** a unit test that asserts `source.slice(seg.start, seg.end)` reproduces the source for a non-ASCII fixture. It fails loudly if a binding change re-introduces byte offsets.

### Failure mode if byte offsets were used as string indices

in corpus checker.ts the single non-ASCII character is U+09F9 (Bengali letter KHANDA TA, 3 UTF-8 bytes, 1 UTF-16 unit) at UTF-16 index 2290232, so every span after it is shifted by +2 UTF-16 units; the whole-file oracle census measured 30435 of 122241 identifiers (24.9%) rendered with the WRONG text, the first of them at UTF-16 index 2295111 ("parent").

The renderer would not crash - it would silently paint the wrong characters, and any text extracted from a span would be corrupted. On ASCII-only input it would be perfectly correct, which is exactly why the bug survives to production.

### Worst case with the recommended model

| file | UTF-16 len | offset-model overhead | (contingency) table build | (contingency) streaming merge | (contingency) naive |
|---|---|---|---|---|---|
| 1MB file (synthetic heavy CJK) | 1,539,559 | **0 ms** | 9.4594 ms / 6.16 MB | 13.2342 ms | 800,625.99 ms (ladder prediction) |
| 3MB file (corpus checker.ts) | 3,120,980 | **0 ms** | 31.2965 ms / 12.48 MB | 22.6292 ms | 414,489.38 ms (ladder prediction) |
| 10,000-line file (synthetic ASCII) | 462,214 | **0 ms** | 2.7815 ms / 1.85 MB | 3.5217 ms | 18,561.27 ms (measured) |

## Consequence for the shared prototype library

lib/markdown.mjs computes stats.colouredBytePct by counting UTF-16 code units covered (the segment offsets) and dividing by Buffer.byteLength(source, "utf8"). The two numbers are in different coordinate systems. (`prototypes/lib/markdown.mjs:190-198`)

| source | UTF-16 len | UTF-8 bytes | lib `colouredBytePct` | replicated arithmetic | correct UTF-8 byte coverage | correct UTF-16 unit coverage | error |
|---|---|---|---|---|---|---|---|
| synthetic CJK/emoji markdown | 182 | 248 | **14.11%** | 14.11% (matches lib: true) | 15.73% | 19.23% | **-1.62 percentage points** (10.3% relative under-report) |

The library therefore already assumes a byte-offset coordinate system that this binding does not produce. The fix is to size the coverage array by `source.length` (UTF-16) or to convert the segment offsets to UTF-8 bytes first.
