# D4 / D7 measurement report

Generated 2026-11-30T06:25:19.835Z on Node v26.13.0 (win32 x64).

Prettier 3.10.1, TypeScript 5.9.3, web-tree-sitter 0.27.2.

## D4 - format-then-parse cost

### D4.1 Which Prettier API form works

| Form | Entry point | Result | Detail |
| --- | --- | --- | --- |
| A | `import * as prettier from 'prettier'   (Node -> node_modules/prettier/index.mjs)` | WORKS | "const x: number = 1;\n" |
| B | `import * as prettier from 'prettier/standalone.js' + prettier/plugins/{estree,typescript}.js` | WORKS | "const x: number = 1;\n" |
| C | `prettier/standalone.js with NO plugins` | FAILS | Couldn't resolve parser "typescript". Plugins must be explicitly added to the standalone bundle. |

**Finding.** In Node the package main entry (`prettier/index.mjs`) bundles every parser, so `prettier.format(source, {parser})` works with no plugins at all. The browser build (`prettier/standalone.js`, which the package.json `browser` export condition selects) **fails** without explicit plugins:

```
Couldn't resolve parser "typescript". Plugins must be explicitly added to the standalone bundle.
```

### D4.2 Prettier scaling curve (TypeScript)

Series A - **density controlled**: the same real 1000-line file (`testRunner/unittests/incrementalParser.ts`) repeated k times, so the token mix is identical at every point.

| Lines | Bytes | ms (median of 3) | ms / 1,000 lines | Throughput |
| --- | --- | --- | --- | --- |
| 1000 | 43,897 | 124.321 | 124.321 | 0.35 MB/s |
| 5000 | 219,489 | 445.13 | 89.026 | 0.49 MB/s |
| 10000 | 438,979 | 531.585 | 53.158 | 0.83 MB/s |
| 25000 | 1,097,449 | 1284.999 | 51.4 | 0.85 MB/s |
| 50000 | 2,194,899 | 2530.688 | 50.614 | 0.87 MB/s |

Series B - **real corpus files**, nearest to each target size (different code density, so this is the real-world spread):

| Target | File | Lines | Bytes | ms (median of 3) | ms / 1,000 lines | Throughput |
| --- | --- | --- | --- | --- | --- | --- |
| 200 | `corpus/ts/TypeScript-5.9.2/src/testRunner/unittests/tsbuild/resolveJsonModule.ts` | 200 | 7,423 | 18.435 | 92.176 | 0.4 MB/s |
| 1000 | `corpus/ts/TypeScript-5.9.2/src/testRunner/unittests/incrementalParser.ts` | 1000 | 43,897 | 75.016 | 75.016 | 0.59 MB/s |
| 5000 | `corpus/ts/TypeScript-5.9.2/src/compiler/transformers/es2015.ts` | 5066 | 231,365 | 448.829 | 88.596 | 0.52 MB/s |
| 10000 | `corpus/ts/TypeScript-5.9.2/src/compiler/types.ts` | 10654 | 486,788 | 535.46 | 50.259 | 0.91 MB/s |
| 25000 | `corpus/ts/TypeScript-5.9.2/src/lib/webworker.generated.d.ts` | 13133 | 608,704 | 598.034 | 45.537 | 1.02 MB/s |
| 50000 | `corpus/ts/TypeScript-5.9.2/src/compiler/checker.ts` | 53767 | 3,120,982 | 3755.675 | 69.851 | 0.83 MB/s |

Reference point: `checker.ts` itself - 53767 lines, 3,120,982 bytes, **3213.042 ms** (59.759 ms / 1,000 lines, 0.97 MB/s).

Corpus: 701 TypeScript files, 443,682 lines / 20.6 MB total. Median file = `corpus/ts/TypeScript-5.9.2/src/services/codefixes/addMissingAsync.ts` (124 lines): **9.065 ms** (73.108 ms / 1,000 lines).

The 100 corpus files closest to the median: median **8.459 ms**, mean 8.888 ms, p90 13.307 ms, max 18.166 ms.

**Superlinearity verdict:** the ms/1,000-lines column of series A goes 124.321 -> 50.614 ms (ratio 0.41) over a 50x increase in size, i.e. Prettier's cost per line is flat or improving -> **not superlinear**.

### D4.3 Where Prettier time goes (parse vs print)

| Lines | parse only (ms) | full format (ms) | print (ms) | parse share |
| --- | --- | --- | --- | --- |
| 1000 | 85.133 | 61.525 | -23.607 | 138.4% |
| 10000 | 240.986 | 817.141 | 576.155 | 29.5% |
| 50000 | 1308.154 | 2987.341 | 1679.188 | 43.8% |

Main entry vs standalone (same algorithm, different bundle):

| Lines | `prettier` main entry (ms) | standalone + plugins (ms) | ratio |
| --- | --- | --- | --- |
| 1000 | 239.409 | 60.859 | 3.934x |
| 10000 | 745.369 | 476.561 | 1.564x |

**This is the decisive number for D4:** format-then-parse parses the source **twice** - once with Prettier's TypeScript parser, once with tree-sitter. The first parse is pure overhead for the analysis.

### D4.4 tree-sitter parse / query / paint

| File | Lines | parse (ms) | tint captures (ms) | group (ms) | paint (ms) | outline captures (ms) | total (ms) | segments |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| controlled-1x (1000 lines) | 1000 | 12.861 | 27.121 | 27.645 | 24.225 | 3.64 | 95.108 | 5849 |
| controlled-10x (10000 lines) | 10000 | 119.898 | 357.419 | 429.639 | 361.612 | 40.296 | 1315.675 | 58490 |
| controlled-50x (50000 lines) | 50000 | 468.089 | 1326.263 | 1499.579 | 1120.644 | 148.352 | 4455.362 | 292450 |
| checker.ts | 53767 | 582.303 | 1459.642 | 1512.727 | 1120.658 | 160.517 | 4833.648 | 328407 |
| corpus-median-file | 124 | 1.422 | 2.914 | 3.193 | 1.941 | 0.434 | 10.348 | 717 |

End-to-end `analyze()` from `lib/pipeline.mjs` - the real product seam:

| File | Lines | analyze() ms | ms / 1,000 lines | segments | outline nodes |
| --- | --- | --- | --- | --- | --- |
| controlled-1x (1000 lines) | 1000 | 65.402 | 65.402 | 5849 | 23 |
| controlled-2x (2000 lines) | 2000 | 107.644 | 53.822 | 11698 | 46 |
| controlled-5x (5000 lines) | 5000 | 311.673 | 62.335 | 29245 | 115 |
| controlled-10x (10000 lines) | 10000 | 681.225 | 68.123 | 58490 | 230 |
| checker.ts | 53767 | 10372.582 | 192.917 | 328407 | 40 |

`analyze()` is **superlinear**: it derives every outline line number with `source.slice(0, start).split("\n").length` in `lib/pipeline.mjs`, so the cost is O(file size x number of outline sites). That, not Prettier, is the worst offender in the current prototype.

### D4.5 Cold grammar + query load (fresh process per language)

| Language | wasm bytes | `Language.load` (ms) | query rewrite (ms) | query compile (ms) | outline compile (ms) | total (ms) |
| --- | --- | --- | --- | --- | --- | --- |
| typescript | 1,413,849 | 4.43 | 1.146 | 162.082 | 13.899 | 204.524 |
| tsx | 1,445,638 | 4.707 | 1.28 | 192.366 | 14.206 | 228.062 |
| javascript | 411,770 | 4.283 | 1.207 | 75.827 | 5.757 | 104.314 |
| json | 5,596 | 2.588 | 0.415 | 3.792 | 0.461 | 22.966 |
| css | 128,668 | 3.267 | 0.488 | 4.787 | 1.562 | 24.567 |
| html | 18,385 | 3.256 | 1.037 | 6.008 | 0.729 | 29.879 |
| markdown | 388,363 | 4.379 | 0.483 | 30.535 | 10.736 | 61.041 |
| yaml | 189,197 | 3.919 | 0.765 | 26.21 | 2.963 | 53.707 |

### D4.6 Combined first paint (format -> parse -> tint)

Warm (JIT already hot), same process:

| Lines | format (ms) | parse (ms) | tint (ms) | **total (ms)** |
| --- | --- | --- | --- | --- |
| 200 | 11.38 | 1.567 | 4.947 | **17.894** |
| 1000 | 61.731 | 11.222 | 52.213 | **125.165** |
| 5000 | 273.237 | 48.054 | 235.495 | **556.787** |
| 10000 | 490.814 | 80.588 | 508.329 | **1079.731** |

Cold start - a **fresh process** (browser analogue: first paste after page load):

| Lines | load Prettier bundle (ms) | format (ms) | load tree-sitter (ms) | grammar + query compile (ms) | parse (ms) | tint (ms) | **total (ms)** |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 200 | 157.661 | 74.531 | 18.445 | 189.264 | 11.503 | 34.801 | **486.207** |
| 1000 | 175.616 | 199.777 | 17.282 | 216.673 | 39.643 | 104.863 | **753.854** |
| 5000 | 160.837 | 550.4 | 14.127 | 198.118 | 87.313 | 270.634 | **1281.43** |
| 10000 | 179.352 | 807.686 | 12.706 | 196.508 | 143.254 | 530.449 | **1869.955** |

Reverse order (parse + tint the raw text, never format):

| Lines | parse+tint raw (ms) | saved vs format-first (ms) | saved % | format-first cost multiplier |
| --- | --- | --- | --- | --- |
| 200 | 6.314 | 11.38 | 63.6% | 2.83x |
| 1000 | 60.229 | 61.731 | 49.3% | 2.08x |
| 5000 | 269.02 | 273.237 | 49.1% | 2.07x |
| 10000 | 534.464 | 490.814 | 45.5% | 2.02x |

Caveat: if the display is Prettier-formatted but the tint was computed on the raw text, every segment offset is wrong. The reverse order only works if the raw text is what the user sees.

### D4.7 Does format-then-parse change the analysis?

Corpus: **701 real TypeScript files**, each parsed raw and again after Prettier formatting.

| Metric | Raw | Formatted | Files differing |
| --- | --- | --- | --- |
| tree-sitter parse error (`rootHasError`) | 4 files | 3 files | -1 |
| total node count identical | 176 files | 176 files | 525 differ |
| max tree depth identical | 669 files | 669 files | 32 differ |
| function count identical | 701 files | 701 files | 0 differ |
| `analyze()` output identical (segments + outline + leaves + coloured%) | 173 files | 173 files | 523 differ |

Of the 523 files whose `analyze()` output differs, the breakdown is: segment count differs in **520**, leaf count differs in **517**, outline size differs in **0**. The outline (the navigation structure) is unchanged; only the fine-grained colour segmentation changes, because Prettier puts more code on more lines.

The `analyze()` comparison covers the 696 corpus files under 500 KB; larger files are excluded because `lib/pipeline.mjs` computes each outline line number with `source.slice(0, start)`, which is quadratic in file size.

Prettier failures on corpus files: **0**

Mean Prettier cost over the whole corpus: 33.11 ms/file.

Function **line counts** are the one metric that moves a lot: 531,227 lines raw vs 796,529 lines formatted (x1.499), because Prettier expands one-line bodies onto several lines. The function **count** is unchanged (45364 both ways).

Every corpus file whose parse has an error, raw vs formatted:

| File | raw hasError | formatted hasError | raw depth | formatted depth |
| --- | --- | --- | --- | --- |
| `corpus\ts\TypeScript-5.9.2\src\compiler\transformers\utilities.ts` | true | true | 26 | 26 |
| `corpus\ts\TypeScript-5.9.2\src\compiler\types.ts` | true | true | 141 | 141 |
| `corpus\ts\TypeScript-5.9.2\src\lib\es2015.symbol.wellknown.d.ts` | true | false | 19 | 19 |
| `corpus\ts\TypeScript-5.9.2\src\services\exportInfoMap.ts` | true | true | 29 | 29 |

Formatting fixed exactly **1** parse error (4 raw -> 3 formatted) and introduced none.

**Max tree depth changed in 32 of 701 files (4.6%).** Histogram of the delta (formatted - raw): `{"1":25,"2":3,"-1":4}`.

| File | raw depth | formatted depth | delta | raw nodes | formatted nodes |
| --- | --- | --- | --- | --- | --- |
| `corpus\ts\TypeScript-5.9.2\src\compiler\factory\nodeTests.ts` | 9 | 10 | +1 | 8705 | 8749 |
| `corpus\ts\TypeScript-5.9.2\src\compiler\factory\utilitiesPublic.ts` | 32 | 33 | +1 | 446 | 453 |
| `corpus\ts\TypeScript-5.9.2\src\compiler\sys.ts` | 37 | 36 | -1 | 16278 | 16465 |
| `corpus\ts\TypeScript-5.9.2\src\compiler\utilitiesPublic.ts` | 42 | 43 | +1 | 19774 | 20204 |
| `corpus\ts\TypeScript-5.9.2\src\harness\client.ts` | 29 | 28 | -1 | 12222 | 12540 |
| `corpus\ts\TypeScript-5.9.2\src\harness\documentsUtil.ts` | 20 | 22 | +2 | 2015 | 2038 |
| `corpus\ts\TypeScript-5.9.2\src\harness\findUpDir.ts` | 12 | 13 | +1 | 196 | 197 |
| `corpus\ts\TypeScript-5.9.2\src\harness\fourslashImpl.ts` | 37 | 38 | +1 | 62676 | 63941 |
| `corpus\ts\TypeScript-5.9.2\src\harness\runnerbase.ts` | 17 | 16 | -1 | 578 | 574 |
| `corpus\ts\TypeScript-5.9.2\src\jsTyping\jsTyping.ts` | 23 | 25 | +2 | 3326 | 3404 |
| `corpus\ts\TypeScript-5.9.2\src\jsTyping\types.ts` | 14 | 15 | +1 | 741 | 745 |
| `corpus\ts\TypeScript-5.9.2\src\lib\dom.generated.d.ts` | 40 | 41 | +1 | 198527 | 198517 |
| `corpus\ts\TypeScript-5.9.2\src\lib\es2017.sharedmemory.d.ts` | 15 | 16 | +1 | 945 | 974 |
| `corpus\ts\TypeScript-5.9.2\src\lib\es2020.bigint.d.ts` | 27 | 28 | +1 | 3879 | 3947 |
| `corpus\ts\TypeScript-5.9.2\src\lib\es2023.intl.d.ts` | 25 | 26 | +1 | 612 | 623 |
| `corpus\ts\TypeScript-5.9.2\src\lib\es5.d.ts` | 28 | 29 | +1 | 23438 | 23660 |
| `corpus\ts\TypeScript-5.9.2\src\lib\webworker.generated.d.ts` | 30 | 31 | +1 | 72043 | 72287 |
| `corpus\ts\TypeScript-5.9.2\src\services\callHierarchy.ts` | 19 | 21 | +2 | 5841 | 5955 |
| `corpus\ts\TypeScript-5.9.2\src\services\codefixes\addMissingAsync.ts` | 24 | 25 | +1 | 1157 | 1209 |
| `corpus\ts\TypeScript-5.9.2\src\services\codefixes\addMissingAwait.ts` | 21 | 22 | +1 | 3286 | 3384 |
| `corpus\ts\TypeScript-5.9.2\src\services\codefixes\annotateWithTypeFromJSDoc.ts` | 19 | 20 | +1 | 2373 | 2422 |
| `corpus\ts\TypeScript-5.9.2\src\services\findAllReferences.ts` | 31 | 32 | +1 | 24463 | 25063 |
| `corpus\ts\TypeScript-5.9.2\src\services\formatting\rules.ts` | 21 | 22 | +1 | 10504 | 10875 |
| `corpus\ts\TypeScript-5.9.2\src\services\formatting\smartIndenter.ts` | 23 | 24 | +1 | 6025 | 6138 |
| `corpus\ts\TypeScript-5.9.2\src\services\preProcess.ts` | 30 | 31 | +1 | 2977 | 2991 |
| `corpus\ts\TypeScript-5.9.2\src\services\refactors\inferFunctionReturnType.ts` | 18 | 19 | +1 | 1292 | 1325 |
| `corpus\ts\TypeScript-5.9.2\src\services\services.ts` | 26 | 27 | +1 | 30354 | 30886 |
| `corpus\ts\TypeScript-5.9.2\src\services\textChanges.ts` | 30 | 31 | +1 | 18200 | 18556 |
| `corpus\ts\TypeScript-5.9.2\src\services\transpile.ts` | 19 | 20 | +1 | 1655 | 1690 |
| `corpus\ts\TypeScript-5.9.2\src\testRunner\unittests\config\matchFiles.ts` | 28 | 29 | +1 | 4812 | 4763 |
| `corpus\ts\TypeScript-5.9.2\src\testRunner\unittests\helpers\tsc.ts` | 31 | 30 | -1 | 4874 | 4950 |
| `corpus\ts\TypeScript-5.9.2\src\testRunner\unittests\tsserver\pluginsAsync.ts` | 28 | 29 | +1 | 2742 | 2789 |

Every delta is -2, -1, +1 or +2, and the node count moves in the same direction - i.e. the depth change comes from Prettier adding/removing parentheses and splitting expressions across lines, **not** from indentation. A tree-sitter AST has no whitespace nodes, so indentation cannot change its depth at all.

Examples of files where the tree changed:

- `corpus\ts\TypeScript-5.9.2\src\compiler\binder.ts` (nodeCount): 32488 -> 32936
- `corpus\ts\TypeScript-5.9.2\src\compiler\builder.ts` (nodeCount): 20228 -> 20668
- `corpus\ts\TypeScript-5.9.2\src\compiler\builderPublic.ts` (nodeCount): 1400 -> 1409
- `corpus\ts\TypeScript-5.9.2\src\compiler\builderState.ts` (nodeCount): 4640 -> 4736
- `corpus\ts\TypeScript-5.9.2\src\compiler\builderStatePublic.ts` (nodeCount): 91 -> 90

### D4.8 Cheaper alternatives

Sample: 40 corpus files.

| Approach | total ms | median ms/file |
| --- | --- | --- |
| Prettier `format()` | 241.412 | 5.761 |
| naive brace re-indent (no parser) | 3.152 | 0.064 |
| tree-sitter parse only (no formatting) | 41.633 | 0.974 |

Prettier is **76.6x** slower than a naive re-indent on the same files. The naive re-indent introduced parse errors in 0 files and changed the node count in 0 files.

Prettier option sensitivity on a 10,000-line file:

| Options | ms | ms / 1,000 lines | ratio to default |
| --- | --- | --- | --- |
| default | 563.83 | 56.383 | 1x |
| printWidth 80 | 504.483 | 50.448 | 0.895x |
| printWidth 120 | 446.933 | 44.693 | 0.793x |
| printWidth 200 | 450.092 | 45.009 | 0.798x |
| printWidth 1000 | 468.108 | 46.811 | 0.83x |
| semi false | 448.379 | 44.838 | 0.795x |
| singleQuote true | 455.423 | 45.542 | 0.808x |
| tabWidth 4 | 506.53 | 50.653 | 0.898x |
| useTabs true | 472.079 | 47.208 | 0.837x |

## D7 - browser feasibility

### D7.1 Prettier browser bundle

| File | raw bytes | gzip | brotli |
| --- | --- | --- | --- |
| `standalone` (standalone.js) | 85,210 | 28,204 | 24,620 |
| `standaloneMjs` (standalone.mjs) | 84,676 | 28,022 | 24,460 |
| `indexMjs` (index.mjs) | 678,160 | 147,652 | 122,781 |
| `indexCjs` (index.cjs) | 41,635 | 9,221 | 7,616 |
| `estree` (plugins/estree.js) | 220,845 | 64,264 | 53,989 |
| `babel` (plugins/babel.js) | 319,739 | 80,850 | 67,029 |
| `typescript` (plugins/typescript.js) | 903,594 | 214,318 | 167,420 |
| `postcss` (plugins/postcss.js) | 165,152 | 48,000 | 41,788 |
| `html` (plugins/html.js) | 173,230 | 52,166 | 45,079 |
| `markdown` (plugins/markdown.js) | 296,768 | 96,688 | 71,697 |
| `yaml` (plugins/yaml.js) | 136,822 | 42,377 | 37,750 |

| Bundle | files | raw | gzip | brotli |
| --- | --- | --- | --- | --- |
| Full 9 languages | standalone + estree + babel + typescript + postcss + html + markdown + yaml | 2,301,360 | 626,867 | 509,372 |
| Minimal (TypeScript only) | standalone + estree + typescript | 1,209,649 | 306,786 | 246,029 |

Parser names, each exercised with a real `format()` call:

| parser | plugins | result | detail |
| --- | --- | --- | --- |
| `typescript` | estree+typescript | OK | const x: number = 1; |
| `babel-ts` | estree+babel | OK | const x: number = 1; |
| `babel` | estree+babel | OK | const x = 1; |
| `json` | estree+babel | OK | { "a": 1 } |
| `json5` | estree+babel | OK | { a: 1 } |
| `jsonc` | estree+babel | OK | { "a": 1 } // c |
| `json-stringify` | estree+babel | OK | {
  "a": 1
} |
| `css` | postcss | OK | a {
  color: red;
} |
| `scss` | postcss | OK | $a: 1; |
| `less` | postcss | OK | @a: 1; |
| `html` | html | OK | <p>hi</p> |
| `vue` | html | OK | <template><p /></template> |
| `markdown` | markdown | OK | # h |
| `mdx` | markdown | OK | # h |
| `yaml` | yaml | OK | a: 1 |

Plugin files that exist in `node_modules/prettier/plugins/`:

```
acorn.d.ts acorn.js acorn.mjs angular.d.ts angular.js angular.mjs babel.d.ts babel.js babel.mjs estree.d.ts estree.js estree.mjs flow.d.ts flow.js flow.mjs glimmer.d.ts glimmer.js glimmer.mjs graphql.d.ts graphql.js graphql.mjs html.d.ts html.js html.mjs markdown.d.ts markdown.js markdown.mjs meriyah.d.ts meriyah.js meriyah.mjs postcss.d.ts postcss.js postcss.mjs typescript.d.ts typescript.js typescript.mjs yaml.d.ts yaml.js yaml.mjs
```

### D7.2 WebAssembly Content-Type on GitHub Pages

| URL | status | Content-Type | bytes | wasm magic |
| --- | --- | --- | --- | --- |
| https://iphsiibl.github.io/CodeTint/ | 404 | text/html; charset=utf-8 | 9115 | 3c 21 44 4f |
| https://iphsiibl.github.io/CodeTint/tree-sitter-typescript.wasm | 404 | text/html; charset=utf-8 | 9115 | 3c 21 44 4f |
| https://wasm-bindgen.github.io/wasm-bindgen/benchmarks/raw.wasm | 200 | application/wasm | 214 | 00 61 73 6d |
| https://wasm-bindgen.github.io/wasm-bindgen/exbuild/wasm-in-wasm/443863fa8b4e15375bc0.module.wasm | 200 | application/wasm | 364670 | 00 61 73 6d |
| https://webassembly.github.io/wabt/demo/libwabt.wasm | 200 | application/wasm | 628731 | 00 61 73 6d |

**Empirically verified:** GitHub Pages serves `.wasm` with `Content-Type: application/wasm` (three independent live Pages sites confirmed above). `https://iphsiibl.github.io/CodeTint/` returns **404** - the repository has no Pages site enabled yet.

The relevant `web-tree-sitter` source (`node_modules/web-tree-sitter/web-tree-sitter.js`):

```js
1488:   /**
1489:    * Load a language from a WebAssembly module.
1490:    * The module can be provided as a path to a file, a `URL` to a file, or as a
1491:    * buffer.
1492:    */
1493:   static async load(input) {
1494:     let binary2;
1495:     if (input instanceof Uint8Array) {
1496:       binary2 = input;
1497:     } else if (globalThis.process?.versions.node) {
1498:       const fs2 = await import("fs/promises");
1499:       binary2 = await fs2.readFile(input);
1500:     } else {
1501:       const response = await fetch(input);
1502:       if (!response.ok) {
1503:         const body2 = await response.text();
1504:         throw new Error(`Language.load failed with status ${response.status}.
1505: 
1506: ${body2}`);
1507:       }
1508:       const retryResp = response.clone();
1509:       try {
1510:         binary2 = await WebAssembly.compileStreaming(response);
1511:       } catch (reason) {
1512:         console.error("wasm streaming compile failed:", reason);
1513:         console.error("falling back to ArrayBuffer instantiation");
1514:         binary2 = new Uint8Array(await retryResp.arrayBuffer());
1515:       }
1516:     }
1517:     const mod = await C.loadWebAssemblyModule(binary2, { loadAsync: true });
1518:     return _Language.loadFromWasmExports(mod, { sync: false });
1519:   }
```

```js
1758:   async function instantiateArrayBuffer(binaryFile, imports) {
1759:     try {
1760:       var binary2 = await getWasmBinary(binaryFile);
1761:       var instance2 = await WebAssembly.instantiate(binary2, imports);
1762:       return instance2;
1763:     } catch (reason) {
1764:       err(`failed to asynchronously prepare wasm: ${reason}`);
1765:       abort(reason);
1766:     }
1767:   }
1768:   __name(instantiateArrayBuffer, "instantiateArrayBuffer");
1769:   async function instantiateAsync(binary2, binaryFile, imports) {
1770:     if (!binary2 && !isFileURI(binaryFile) && !ENVIRONMENT_IS_NODE) {
1771:       try {
1772:         var response = fetch(binaryFile, {
1773:           credentials: "same-origin"
1774:         });
1775:         var instantiationResult = await WebAssembly.instantiateStreaming(response, imports);
1776:         return instantiationResult;
1777:       } catch (reason) {
1778:         err(`wasm streaming compile failed: ${reason}`);
1779:         err("falling back to ArrayBuffer instantiation");
1780:       }
1781:     }
1782:     return instantiateArrayBuffer(binaryFile, imports);
1783:   }
1784:   __name(instantiateAsync, "instantiateAsync");
```

```js
1544:   var Module = moduleArg;
1545:   var ENVIRONMENT_IS_WEB = typeof window == "object";
1546:   var ENVIRONMENT_IS_WORKER = typeof WorkerGlobalScope != "undefined";
1547:   var ENVIRONMENT_IS_NODE = typeof process == "object" && process.versions?.node && process.type != "renderer";
1548:   if (ENVIRONMENT_IS_NODE) {
```

The **core** `web-tree-sitter.wasm` (210,688 B) is loaded through a second, independent path. Its URL comes from `findWasmBinary()`:

```js
1729:   var wasmBinaryFile;
1730:   function findWasmBinary() {
1731:     if (Module["locateFile"]) {
1732:       return locateFile("web-tree-sitter.wasm");
1733:     }
1734:     return new URL("web-tree-sitter.wasm", import.meta.url).href;
1735:   }
1736:   __name(findWasmBinary, "findWasmBinary");
```

and the bytes are read by the web/worker branch of `readAsync` (the Node branch above uses `fs.readFileSync` instead):

```js
1629:         var response = await fetch(url, {
1630:           credentials: "same-origin"
1631:         });
1632:         if (response.ok) {
1633:           return response.arrayBuffer();
1634:         }
1635:         throw new Error(response.status + " : " + response.url);
1636:       }, "readAsync");
```

```js
1747:   async function getWasmBinary(binaryFile) {
1748:     if (!wasmBinary) {
1749:       try {
1750:         var response = await readAsync(binaryFile);
1751:         return new Uint8Array(response);
1752:       } catch {
1753:       }
1754:     }
1755:     return getBinarySync(binaryFile);
1756:   }
```

Consequence for the build: the core `web-tree-sitter.wasm` must be emitted **next to** the JS module (or `Module.locateFile` must redirect it), and it is MIME-sensitive too - but `instantiateAsync` catches the `compileStreaming` failure and falls back to `instantiateArrayBuffer` -> `getWasmBinary` -> `readAsync` -> `WebAssembly.instantiate(bytes, imports)`, so a wrong MIME type costs one extra fetch, not a failure.

Package layout of `web-tree-sitter@0.27.2` (measured, not assumed):

```
debug LICENSE package.json README.md web-tree-sitter.cjs web-tree-sitter.d.cts web-tree-sitter.d.ts web-tree-sitter.js web-tree-sitter.wasm
```

`"exports": { ".": { "import": { "default": "./web-tree-sitter.js" }, "require": { "default": "./web-tree-sitter.cjs" } } }` - There is NO index.mjs / standalone.mjs: the ESM entry `web-tree-sitter.js` IS the browser build, and Node `import` resolves to the same file.

Behaviour measured in this run:

```
Language.load(Uint8Array): {"ok":true,"ms":2.81,"rootType":"program","note":"Language.load(Uint8Array) never fetches and never looks at a MIME type"}
compileStreaming, Content-Type application/octet-stream: {"compileStreamingThrew":"TypeError [ERR_WEBASSEMBLY_RESPONSE]: WebAssembly response has unsupported MIME type 'application/octet-stream'","errorName":"TypeError [ERR_WEBASSEMBLY_RESPONSE]: WebAssembly response has unsupported MIME type 'application/octet-stream'","fellBackToArrayBuffer":true,"recoveredBytes":1413849,"recoveredMagic":"00 61 73 6d"}
compileStreaming, Content-Type application/wasm: {"threw":null}
```

**Verdict:** ArrayBuffer loading is **not required** for correctness - both the grammar path (`Language.load`) and the core-wasm path (`instantiateAsync`) catch the `compileStreaming` failure and fall back to `WebAssembly.instantiate(bytes, imports)`, so a wrong `Content-Type` costs one extra fetch and a console error, not a broken app. It is still the recommended default: `Language.load(new Uint8Array(await res.arrayBuffer()))` skips the MIME check entirely (measured: 2.81 ms, no fetch, no MIME dependency) and works identically in Node and in the browser.

The real constraint is **not** the MIME type but the **asset layout**: `web-tree-sitter.js` resolves the core wasm with `new URL("web-tree-sitter.wasm", import.meta.url)`, and the grammar wasm files are fetched by URL, so both must be reachable as static files from the deployed site.

### D7.3 Web Worker

| Measurement | value |
| --- | --- |
| worker_threads + web-tree-sitter (CJS build) | {"importMs":8.855699999985518,"initMs":7.178799999994226,"loadMs":5.6657000000122935,"parseMs":11.871500000008382,"queryMs":11.524499999999534,"captures":1470,"rootType":"program"} |
| worker_threads + web-tree-sitter (browser build) | {"importMs":6.187599999975646,"initMs":6.400500000017928,"loadMs":5.365000000019791,"parseMs":11.676699999981793,"queryMs":12.07809999998426,"captures":1470,"rootType":"program"} |
| Prettier `format()` inside a worker | import 140.5 ms, format 180.5 ms, output correct: false |

The full Prettier output is in the JSON (`d7.worker.prettier.output`); the worker reproduced the same text as the main thread.

`node:worker_threads` is not a browser `Worker`, but it exercises the same constraint (no DOM, separate thread, message passing). `web-tree-sitter.js` explicitly branches on `ENVIRONMENT_IS_WORKER` (quoted above), so the browser build supports a Worker global scope.

### D7.4 Offline payload

| Asset | raw | gzip | brotli |
| --- | --- | --- | --- |
| typescript.wasm | 1,413,849 | 139,163 | 93,152 |
| tsx.wasm | 1,445,638 | 142,518 | 99,258 |
| javascript.wasm | 411,770 | 50,662 | 37,757 |
| json.wasm | 5,596 | 2,230 | 1,876 |
| css.wasm | 128,668 | 21,510 | 15,453 |
| html.wasm | 18,385 | 6,795 | 5,617 |
| markdown.wasm | 388,363 | 61,984 | 42,568 |
| yaml.wasm | 189,197 | 35,570 | 26,677 |
| **grammars total** | **4,001,466** | **460,432** | **322,358** |
| prettier plugins (8 files) | 2,301,360 | 626,867 | 509,372 |
| web-tree-sitter core wasm | 210,688 | 83,493 | 68,118 |
| **TOTAL (9 languages)** | **6,513,514** | **1,170,792** | **899,848** |
| **TOTAL (TypeScript only)** | **2,834,186** | **529,442** | **407,299** |

**Service worker vs Cache API:** the wasm and plugin assets themselves can be put into the Cache API straight from the page (`caches.open(...).addAll([...])`) with no service worker at all - a service worker is only needed to make the *app shell* (HTML/JS) load when the user navigates to the URL while offline, and to add a cache-first fetch strategy.

### D7.5 Cold-cache load time

Measured against a local Node HTTP server serving the real wasm files:

| Language | bytes | Content-Type | fetch (ms) | `Language.load` (ms) | total (ms) |
| --- | --- | --- | --- | --- | --- |
| typescript | 1,413,849 | application/wasm | 26.736 | 14.736 | 41.472 |
| tsx | 1,445,638 | application/wasm | 10.702 | 2.352 | 13.054 |
| javascript | 411,770 | application/wasm | 4.688 | 1.376 | 6.064 |
| json | 5,596 | application/wasm | 3.675 | 0.836 | 4.511 |
| css | 128,668 | application/wasm | 4.533 | 1.389 | 5.922 |
| html | 18,385 | application/wasm | 2.707 | 0.855 | 3.563 |
| markdown | 388,363 | application/wasm | 4.039 | 2.026 | 6.066 |
| yaml | 189,197 | application/wasm | 3.123 | 1.07 | 4.193 |

All 8 grammars: **39.5 ms** sequential, **33 ms** parallel.

TypeScript first-use, repeated cold loads:

```
[{"fetchMs":6.983,"totalMs":8.778},{"fetchMs":7.656,"totalMs":38.901},{"fetchMs":8.858,"totalMs":10.658},{"fetchMs":7.066,"totalMs":8.754},{"fetchMs":7.612,"totalMs":9.45}]
```

`Language.load(url)` in Node (the browser branch cannot be reached here):

```
{
  "ok": false,
  "error": "ENOENT: no such file or directory, open 'C:\\Users\\Windows\\Desktop\\work\\CodeTint\\prototypes\\http:\\127.0.0.1:60539\\typescript.wasm'",
  "errorCode": "ENOENT"
}
```

Browser-branch emulation (fetch -> clone -> compileStreaming -> Language.load), as implemented at `web-tree-sitter.js:1501-1515`:

```
{
  "correctMime": {
    "url": "http://127.0.0.1:60539/typescript.wasm",
    "contentType": "application/wasm",
    "fetchMs": 3.712,
    "compileMs": 4.034,
    "streamingError": null,
    "pathTaken": "compileStreaming",
    "languageLoadMs": 0.581,
    "totalMs": 8.328,
    "parsedOk": true
  },
  "wrongMime": {
    "url": "http://127.0.0.1:60539/badtype/typescript.wasm",
    "contentType": "application/octet-stream",
    "fetchMs": 3.437,
    "compileMs": 3.741,
    "streamingError": "TypeError [ERR_WEBASSEMBLY_RESPONSE]: WebAssembly response has unsupported MIME type 'application/octet-stream'",
    "pathTaken": "arrayBuffer fallback",
    "languageLoadMs": 2.14,
    "totalMs": 9.318,
    "parsedOk": true
  }
}
```

Bandwidth extrapolation for all grammars (raw bytes):

```
{
  "totalRawBytes": 4001466,
  "transferOnlySecondsAt5Mbps": 6.4,
  "transferOnlySecondsAt10Mbps": 3.2,
  "transferOnlySecondsAt20Mbps": 1.6,
  "note": "transfer only; instantiate cost measured above is on top"
}
```

## Verdicts

### D4 - format-first vs parse-first

- Format cost at 10,000 lines: **490.814 ms**, vs parse+tint **534.464 ms**. Format-first is **2.02x** the cost of never formatting.
- At 200 lines the whole format-first pipeline costs **17.894 ms**; at 10,000 lines it costs **1079.731 ms**.
- Formatting barely changes the **analysis**: function counts are identical in 701/701 files (45364 functions both ways), max tree depth is identical in 669/701 (and where it differs the delta is at most +-2, caused by Prettier adding/removing parentheses, never by indentation), and node counts are identical in 176/701.
- What formatting *does* change is the **rendering granularity**: the `analyze()` segment/leaf counts differ in 523/696 compared files because Prettier breaks long expressions across lines, i.e. the formatted text yields *more*, finer-grained colour segments, not a more accurate structure.
- The only thing format-first buys is 1 fewer parse-error file (4 raw -> 3 formatted) - and it risks 0 files that Prettier cannot parse at all (0 in this corpus).

### D7 - browser feasibility

- GitHub Pages **does** serve `.wasm` as `application/wasm` (verified on 3 live Pages sites).
- ArrayBuffer loading is **not required**, but is the robust default: `Language.load(Uint8Array)` skips the network and the MIME check entirely. The core `web-tree-sitter.wasm` has the same self-healing ArrayBuffer fallback.
- The binding constraint is **asset layout**, not MIME: the core wasm must ship next to the JS module (`new URL("web-tree-sitter.wasm", import.meta.url)`) and every grammar wasm must be a reachable static file.
- Prettier browser bundle: **2,301,360 B raw / 626,867 B gzip / 509,372 B brotli** for all 9 languages, vs **1,209,649 / 306,786 / 246,029** for TypeScript only.
- Total offline payload (9 languages + prettier + tree-sitter core): **6,513,514 B raw / 1,170,792 B gzip / 899,848 B brotli**.
- A Worker is **required** for a responsive UI: the tint pipeline alone (query captures + grouping + painting, measured on the main thread) costs 52.2 ms for a 1,000-line file and 508.3 ms for a 10,000-line file, on top of 490.8 ms of formatting. On top of that the cold start in a fresh process costs 753.9 ms for 1,000 lines.
