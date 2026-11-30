# CodeTint v1 — Phase 1 Evidence Report

This report backs the rewrite of `docs/specs/0001-codetint-v1.md` (GitHub issue #1). Every number below was produced by a runnable prototype in `prototypes/`, not estimated. Each section states **how the prototype ran**, **the raw numbers**, **the conclusion**, and **what it changes in the spec**.

## How to reproduce

```
cd prototypes
npm install --ignore-scripts
node d1-role-mechanism.mjs      # D1 role mechanism
node d1b-query-sets.mjs         # D1b which query set is usable
node d1c-predicate-support.mjs  # D1c which predicates web-tree-sitter honours
node d1e-directive-compat.mjs   # D1e which query directives compile
node d1d-role-mapping.mjs       # D1d capture -> role mapping and coverage
node d1f-role-painting.mjs      # D1f painting a tree into segments
node d1g-architecture.mjs       # D1g tint vs outline channel split
node d2b-language-matrix.mjs    # D2 language matrix: size, ABI, load, parse
node d2a-wasms-probe.mjs        # D2a which wasm sources actually exist
node d2e-role-vocabulary.mjs    # D2e role vocabulary variants (code/folded/extended)
node d2i-markdown-twopass.mjs   # D2i markdown two-grammar pass
node d2j-byte-coverage.mjs      # D2j byte coverage per language
node d2l-outline-coverage.mjs   # D2l outline coverage per language
node d2m-seam.mjs               # D2m the analyze() seam over all 8 languages
node d3-offsets.mjs             # D3 offset model
node d4-d7-costs.mjs            # D4 + D7 cost, payload and browser feasibility
node d5-oracle.mjs              # D5 role agreement against the TS compiler API
node d6-thresholds.mjs          # D6 finding thresholds and false-positive rates
node d8-v1-scope.mjs            # D8 the v1 scope: payload and the minimal Prettier plugin set
```

The shipped implementation measures the same figures it depends on; those commands run from the repository root:

```
npm install
npm test                         # D9 coverage and role agreement over real files
npm run e2e                      # D9 the browser path, including the accessibility check
```

Outputs land in `prototypes/out/`. The run that produced the numbers in this report is dated 2026-11-30.

### Environment

| | |
|---|---|
| OS / runtime | Windows, Node v26.13.0 (win32 x64) |
| Parser binding | `web-tree-sitter@0.27.2` (`LANGUAGE_VERSION` 15, `MIN_COMPATIBLE_VERSION` 13) |
| Formatter | `prettier@3.10.1` |
| Oracle | `typescript@5.9.3` (`ts.createSourceFile`) |
| Grammars | `tree-sitter-typescript@0.23.2`, `-javascript@0.25.0`, `-json@0.24.8`, `-css@0.25.0`, `-html@0.23.2`; markdown and YAML vendored (see D2) |

### Corpus

| corpus | contents |
|---|---|
| `corpus/ts/TypeScript-5.9.2/` | the TypeScript compiler source: 701 files in `src/`, 102 in `lib/` (the `tests/` tree is fixtures and is excluded from the headline pool) |
| `corpus/tsx/query-main/` | TanStack Query: 594 real `.ts`/`.tsx` files under `packages/*/src` |
| `corpus/vue/` | Vue core: 491 `.ts`/`.tsx` files |
| `corpus/svelte/` | Svelte: 112 `.ts`/`.tsx` files |

Corpus totals used by D6: 4 roots, 2,037 files, 1,882 non-`.d.ts` files, 32,415,750 bytes, 845,084 lines, 11 files with parse errors (metrics partial, retained).

---

## D1 — How a semantic role is actually determined

**Question.** The v1 spec says roles come from "per-grammar lookup tables that map a grammar's node types onto roles". Is that mechanism real?

**How the prototype ran.** `d1-role-mechanism.mjs` loaded the `tree-sitter-typescript` wasm, ran the grammar's own `queries/highlights.scm`, `queries/locals.scm` and `queries/tags.scm` against `checker.ts` (3,120,980 bytes, 53,767 lines, 353,418 leaves), and grouped the resulting captures by node type, parent type and capture name. `d1b-query-sets.mjs` then compared three candidate query sets over the same file. `d1c`/`d1e` probed which tree-sitter query predicates and directives actually work in this binding. `d1d`/`d1f` built the capture→role mapping and painted a tree into segments. `d1g` split the query stack into a tint channel and an outline channel.

**Raw numbers.**

The bundled `highlights.scm` for TypeScript is **515 bytes** and produces **25,547 captures** on `checker.ts` — a **6.90 % leaf coverage** and a **0 % role coverage** (`out/d1b-query-sets.json`). Adding the bundled `locals.scm` and `tags.scm` (1,194 bytes total) gives 38,759 captures, still **6.91 % leaf / 2.59 % role**. The community sets are two orders of magnitude better:

| query set | bytes | captures | leaf coverage | role coverage |
|---|---|---|---|---|
| bundled `highlights.scm` | 515 | 25,547 | 6.90 % | 0 % |
| bundled + locals + tags | 1,194 | 38,759 | 6.91 % | 2.59 % |
| nvim (ecma + typescript) | 9,573 | 578,468 | **98.76 %** | 0 % |
| nvim + locals | 11,051 | 694,296 | 98.76 % | 24.62 % |
| helix (ecma + typescript) | 10,262 | 397,170 | 98.68 % | 0 % |
| helix + locals | 11,476 | 598,021 | 98.68 % | 26.92 % |

Node type alone does not determine the role. In the bundled TypeScript query set, node type `identifier` (15,219 occurrences) is reached under **18 different parent types** — `arguments`, `as_expression`, `binary_expression`, `call_expression`, `enum_assignment`, `enum_declaration`, `function_declaration`, `import_specifier`, `internal_module`, `member_expression`, `nested_type_identifier`, `new_expression` and more — and receives **two different capture names** (`type`, `variable.parameter`) depending on which parent it sits under. `type_identifier` appears under 20 parent types (`out/d1-role-mechanism.json`, `ambiguitySummary`: 1 of 24 node types examined receives multiple roles).

Predicate support in this binding (`out/d1c-predicate-support.json`, `d1e-directive-compat.mjs`):

| predicate | result |
|---|---|
| `#eq?`, `#any-of?`, `#not-match?`, `#match?` | honoured |
| `#lua-match?` (nvim-only) | **compiles with no error and behaves as a no-op — always true**. Unknown predicates are silently ignored, never rejected |
| `#set!` with capture + key + value (nvim's 3-argument form) | **fails at query construction**: `Wrong number of arguments to \`#set!\` predicate. Expected 1 or 2. Got 3.` |
| `#not-any-of? "a" "b"` (capture not first) | **fails**: `First argument of \`#not-any-of?\` predicate must be a capture.` |
| unknown operators (`#is-not?`, `#offset!`, `#set!` key/value forms) | compile and are ignored |

**Conclusion.** The spec's mechanism is wrong on two counts. First, a node-type→role table cannot exist, because the role of an identifier depends on its parent and its field, not on its own type. Second, the grammars' own queries are nowhere near sufficient (6.9 % coverage); the role set has to be built on top of **community query sets** (nvim or helix), with our own rules layered on top to fix what the community sets get wrong.

The tint channel and the outline channel must also be separate. The grammar's `tags.scm` captures the **parent** of a name — `(function_signature name: (identifier) @name) @definition.function` — so merging it into the tint stack would paint an entire function body as one role. `out/d1g-architecture.json` records the split: TypeScript's tint stack is nvim `ecma__highlights.scm` (6,263 B) + nvim `typescript__highlights.scm` (3,297 B) + nvim `ecma__locals.scm` (815 B) + nvim `typescript__locals.scm` (661 B) + our `authored/typescript.scm` (2,150 B) = 13,190 bytes, and its outline stack is our `authored/typescript-outline.scm` (2,052 B) alone.

Finally, the community queries are not directly usable: they contain `#lua-match?`, which this binding silently treats as "always true", and the 3-argument `#set!` form, which refuses to compile. Both have to be rewritten at load time (`prototypes/lib/rewrite.mjs`): `#set!` groups are deleted and `#lua-match?` is converted to an equivalent `#match?` regex.

**Recommendation — the spec must say.**

1. Roles are assigned by **context-matching queries** (capture patterns over the syntax tree), not by node-type lookup tables. Adding a grammar means adding query rules, not adding a table.
2. The role stack is built from a **community query set** (nvim or helix) plus our own authored rules; the grammars' bundled queries are not usable on their own (0 % role coverage).
3. **Two channels, two query stacks**: the tint channel paints leaf roles; the outline channel captures definition sites. They are never merged.
4. Captures map to roles through a **tiered table** (`prototypes/lib/roles.mjs`): when several captures land on the same node, the highest tier wins. 92 import/export · 90 definition · 89–86 local-definition · 85 call · 84 class-reference · 83 type · 82 type.builtin · 80 parameter · 74 function/method · 70 member/property · 62 constant · 60 constant.builtin · 55 variable · 54 local-reference · 52–50 comment/lexical · 40 none.
5. A **query rewrite step runs at load time** to strip `#set!` groups and translate `#lua-match?` into `#match?`; a predicate audit is emitted with every load.

---

## D2 — The language matrix, its payload, and its coverage

**Question.** The spec promises nine languages. Which grammars exist, what do they weigh, and how much of the user's text do they actually explain?

**How the prototype ran.** `d2a-wasms-probe.mjs` checked every candidate wasm source; `d2b-language-matrix.mjs` loaded each grammar, compiled the query stack, parsed a real sample and counted captures; `d2e` compared three role vocabularies; `d2i` measured the markdown two-grammar pass; `d2j` measured byte coverage; `d2l` measured outline coverage; `d2m` exercised the whole `analyze()` seam over all languages.

**Raw numbers — the matrix** (`out/d2b-language-matrix.json`):

| language | wasm bytes | gzip | brotli | ABI | load ms | parse ms | captures | query bytes | node types | unsupported predicates |
|---|---|---|---|---|---|---|---|---|---|---|
| TypeScript | 1,413,849 | 139,163 | 93,152 | 14 | 5.45 | 640.38 | 546,248 | 13,190 | 383 | — |
| TSX | 1,445,638 | 142,518 | 99,258 | 14 | 2.77 | 3.63 | 347 | 16,387 | 400 | — |
| JavaScript | 411,770 | 50,662 | 37,757 | 15 | 1.97 | 1.84 | 83 | 8,990 | 265 | `#bar` |
| JSON | 5,596 | 2,230 | 1,876 | 14 | 0.76 | 0.29 | 45 | 412 | 25 | — |
| CSS | 128,668 | 21,510 | 15,453 | 15 | 1.41 | 2.90 | 57 | 1,161 | 151 | — |
| HTML | 18,385 | 6,795 | 5,617 | 14 | 0.91 | 0.96 | 3 | 765 | 41 | — |
| Markdown | 388,363 | 61,984 | 42,568 | 15 | 2.73 | 6.57 | 21 | 3,332 | 207 | `#offset!`, `#set-lang-from-info-string!` |
| YAML | 189,197 | 35,570 | 26,677 | 14 | 1.22 | 1.35 | 31 | 1,821 | 301 | `#issuecomment-2565397302` |

Three source findings that decide how the grammars ship:

- **Markdown and YAML ship no wasm in any npm package.** `tree-sitter-markdown@0.7.1` and `tree-sitter-yaml@0.5.0` are Rust rewrites that contain neither wasm nor queries. Both had to be **vendored from GitHub release assets**: `tree-sitter-grammars/tree-sitter-markdown` v0.5.4 (`tree-sitter-markdown.wasm` 388,363 B + `tree-sitter-markdown_inline.wasm` 378,884 B) and `tree-sitter-grammars/tree-sitter-yaml` v0.7.2 (`tree-sitter-yaml.wasm` 189,197 B). All three load cleanly under web-tree-sitter 0.27.2, so the earlier assumption that these two need an emscripten build of our own is **refuted**.
- **`tree-sitter-wasms@0.1.13` is unusable.** Its wasm files carry the old emscripten section `linking` instead of `dylink.0`, and web-tree-sitter rejects them (`web-tree-sitter.js:1952-1966`), surfacing as `need to see wasm magic number`. `@vscode/tree-sitter-wasm@0.3.1` has no markdown, yaml, json or html.
- **The nine-language promise is really eight grammars.** JSX is parsed by the TSX grammar; there is no separate JSX wasm. JavaScript, TypeScript, TSX, JSON, CSS, HTML, Markdown and YAML — eight.

**Raw numbers — markdown needs two grammars.** The Rust rewrite splits markdown into a block grammar and an inline grammar. The block grammar exposes `inline` as an **opaque node** (only anonymous tokens inside), so bold, italic, code spans and link structure are invisible to it. The community markdown query set is **block-only** — nvim has no `markdown_inline/highlights.scm`; the inline half comes from Helix (`runtime/queries/markdown.inline/highlights.scm`, 670 B). No single-grammar markdown wasm exists: every release from v0.2.3 onward has the same two-grammar split, and v0.1.3–v0.1.7, v0.2.0 and v0.4.0 have no assets at all (`out/d2h-markdown-inline.json`).

The two-pass measurement (`out/d2i-markdown-twopass.json`):

| markdown mode | wasm | inline fragments | inline captures | byte coloured |
|---|---|---|---|---|
| block only | 1 | 0 | 0 | **17.20 %** |
| two-pass, folded vocabulary | 2 | 8 | 37 | **32.53 %** |
| two-pass, extended vocabulary | 2 | 8 | 37 | 32.53 % (roles become link/heading/code-block/emphasis instead of string) |

**Raw numbers — byte coverage is the honest metric** (`out/d2j-byte-coverage.json`). Leaf coverage overstates what the user sees, because leaves exclude whitespace and, in markup, prose:

| language / vocabulary | leaf coloured | **byte coloured** | gap | unknown bytes |
|---|---|---|---|---|
| TypeScript | 100 % | **80.24 %** | 19.76 % | 0 % |
| TSX (code vocabulary) | 95.31 % | 69.00 % | 31.00 % | 12.23 % |
| TSX (folded) | 96.88 % | 69.87 % | 30.13 % | 11.35 % |
| JavaScript | 100 % | 76.44 % | 23.56 % | 0 % |
| JSON | 100 % | 81.67 % | 18.33 % | 0 % |
| CSS | 100 % | 69.83 % | 30.17 % | 0 % |
| HTML (code vocabulary) | 32.29 % | **25.09 %** | 74.91 % | 56.10 % |
| HTML (folded) | 97.92 % | **79.79 %** | 20.21 % | 1.39 % |
| Markdown (code) | 32.20 % | **8.13 %** | 91.87 % | 34.93 % |
| Markdown (folded, two-pass) | 47.46 % | **31.58 %** | 68.42 % | 15.79 % |
| YAML | 100 % | 71.69 % | 28.31 % | 0 % |

Every residual "unknown" in every language is accounted for: either an upstream `@none` marker (nvim's `(jsx_text) @none @spell` in TSX, `(text) @none` in HTML) or a markup vocabulary gap that the folded vocabulary closes. After the helper-capture and `role === 'unknown'` fixes, **no language has an unexplained gap**.

**Raw numbers — role vocabulary variants** (`out/d2e-role-vocabulary.json`), over 31,006 leaves:

| variant | aggregate coloured | palette size | rules | HTML | Markdown |
|---|---|---|---|---|---|
| code (17 roles) | 99.75 % | 16 | 53 | 23.53 % | 13.79 % |
| **folded** (markup folded onto the 17) | **99.94 %** | **16** | 81 | **97.06 %** | **41.38 %** |
| extended (17 + 8 markup roles) | 99.94 % | 20 | 96 | 97.06 % | 41.38 % |

The extended vocabulary buys **precision, not coverage** — identical coverage numbers, four more palette entries. TypeScript, TSX, JavaScript, JSON and YAML are at 100 % in all three variants; CSS is at 98 %.

**Raw numbers — outline coverage** (`out/d2l-outline-coverage.json`). After authoring outline rules for every language, **no language is outline-less**:

| language | captures | sources |
|---|---|---|
| TypeScript | 1,342 | grammar `tags.scm` 546 + authored 796 |
| TSX | 12 | authored |
| JavaScript | 8 | grammar `tags.scm` 2 + authored 6 |
| JSON | 8 | authored |
| CSS | 9 | authored |
| HTML | 11 | authored |
| Markdown | 6 | authored |
| YAML | 8 | authored |

**Raw numbers — the seam** (`out/d2m-seam.json`). `d2m-seam.mjs` runs `analyze(source, language, options)` over all eight languages and asserts three invariants: segments tile the text with no gap, no overlap and no inverted span; `source.slice(seg.start, seg.end)` round-trips; the outline is nested by containment.

| language | bytes | segments | outline nodes | outline depth | ms | uncovered bytes |
|---|---|---|---|---|---|---|
| TypeScript (`services.ts`) | 159,527 | 18,293 | 398 | 2 | 407 | 25.61 % |
| TSX (`useQuery.ts`) | 10,691 | 210 | 6 | 0 | 9 | 1.78 % |
| JavaScript | 10,515 | 408 | 3 | 0 | 18 | 3.60 % |
| JSON | 126 | 40 | 6 | 1 | 1 | 26.98 % |
| CSS | 106 | 28 | 6 | 2 | 6 | 30.19 % |
| HTML | 208 | 59 | 9 | 3 | 2 | 23.08 % |
| Markdown | 121 | 24 | 3 | 0 | 29 | 49.59 % |
| YAML | 81 | 20 | 6 | 1 | 4 | 27.16 % |

`allSegmentsTileAndRoundTrip = true` for all eight languages.

**Conclusion.**

- The original spec's v1 set is **eight grammars, not nine** (JSX is the TSX grammar). **The product owner subsequently narrowed the shipped scope to four** — TypeScript, TSX/JSX, JavaScript and JSON — after seeing D8's payload figures; see "Product decisions" below.
- **Markdown costs a second 379 KB wasm download** for the inline pass; without it, markdown colours 17 % of bytes instead of 32 %.
- The **folded vocabulary** (17 roles) is sufficient: it reaches 99.94 % of leaves and keeps the palette at 16 colours. The extended vocabulary adds precision the spec does not need and 4 more palette entries.
- The **honest coverage metric is bytes, not leaves**. The spec should quote byte coverage; quoting leaf coverage would overstate HTML by 3× and markdown by 4×.
- Prettier's JSON printer needs the `estree` plugin in the browser bundle (see D4) — the grammar side and the formatter side have different plugin requirements.

**Recommendation — the spec must say.** Eight languages, markdown two-pass, folded 17-role vocabulary, byte coverage as the published metric, and an explicit statement that markdown's inline pass is a second wasm asset.

---

## D3 — The offset model

**Question.** Tree-sitter offsets are byte offsets in the C API. JavaScript strings are UTF-16. Does the binding convert, and what does a conversion cost?

**How the prototype ran.** `d3-offsets.mjs` (79 KB) parsed synthetic fixtures containing CJK, Japanese, Korean, emoji, astral-plane letters, combining marks, mixed text and a lone surrogate; parsed `checker.ts` (353,418 leaves) and `extendedUnicodePlaneIdentifiers.ts` (165 leaves); compared every leaf's `[startIndex, endIndex)` against `source.slice(start, end)`; cross-checked against the TypeScript compiler API's `ts.createSourceFile` positions; then measured the cost of an explicit byte↔UTF-16 conversion at several scales.

**Raw numbers.**

`source.slice(node.startIndex, node.endIndex) === node.text` held for **every leaf** — 0 mismatches over 4,988 synthetic CJK/emoji/combining leaves (20,204 UTF-16 units / 29,200 UTF-8 bytes), 4,988 ASCII leaves, **353,418 leaves of `checker.ts`** (3,120,980 units / 3,120,982 bytes) and 165 astral-identifier leaves. `node.startPosition.column` is a UTF-16 column as well (CJK before a node → column 19, where UTF-8 would say 21). `descendantForIndex`, `includedRanges`, `Tree.edit()` and the `parser.parse(callback)` read callback all use the same space.

Per-construct divergence:

| construct | UTF-8 bytes | UTF-16 units |
|---|---|---|
| ASCII | 5 | 5 |
| CJK 中文 | 6 | 2 |
| 日本語 | 9 | 3 |
| emoji U+1F600 | 4 | 2 |
| astral letter U+1D54F | 4 | 2 |
| combining e + U+0301 | 3 | 2 |
| lone surrogate U+D800 | 3 | 1 |

The TypeScript compiler API agreed on **8 samples × 500 identifiers, 100 % exact match, 0 text mismatches** — including the "last 500" sample, which sits past `checker.ts`'s single non-ASCII character.

What the byte-offset hypothesis would actually cost, measured on whole files rather than estimated:

| file | identifiers | identical | shifted | **rendered wrong** |
|---|---|---|---|---|
| `checker.ts` | 122,241 | 91,805 | 30,436 | **30,435 (24.9 %)** |
| `extendedUnicodePlaneIdentifiers.ts` | 40 | 0 | 40 | **40 (100 %)** |
| synthetic CJK/emoji | 997 | 0 | 997 | **995 (99.8 %)** |
| synthetic ASCII | 997 | 997 | 0 | **0** |

The first wrong span in `checker.ts` is at UTF-16 index 2,295,111. The cause is one character: U+09F9 (Bengali KHANDA TA — 3 UTF-8 bytes, 1 UTF-16 unit) at UTF-16 index 2,290,232, after which every span shifts by +2 units. The renderer would not crash; it would **silently paint the wrong characters**, and only on non-ASCII input, which is exactly why such a bug survives to production.

If a byte-offset binding ever appears, the conversion costs (measured, not modelled):

| file | boundaries | bulk table | streaming merge | naive per node |
|---|---|---|---|---|
| `checker.ts` | 656,814 | 31.30 ms + 12.48 MB | **22.63 ms**, O(1) RAM | 414,489 ms (**18,317×** the merge) |
| `program.ts` | 54,998 | 1.58 ms / 1.07 MB | 2.22 ms | 4,463 ms (2,010×) |
| synthetic 10k | 159,986 | 2.78 ms / 1.85 MB | 3.52 ms | 18,561 ms (5,271×) |
| synthetic 1M CJK | 576,000 | 9.46 ms / 6.16 MB | 13.23 ms | 800,626 ms (60,497×) |

The naive approach decodes exactly 1,013,730,583,442 prefix bytes (1.01 TB) on `checker.ts`. The two largest rows are extrapolations from a measured ladder of full naive runs over prefixes (checker.ts at 1,000/2,000/4,000/8,000 lines: 12.4 / 92.2 / 2,449.6 / 8,404.1 ms) fitted with two models — linear-through-origin and a power law — where the full run was affordable it was also measured end to end and the better-validated model used. A least-squares fit was rejected (negative intercepts predict negative costs) and so was a throughput-scaled estimate (it disagreed with the full run by 19 %).

**Conclusion.** web-tree-sitter 0.27.2 already reports **UTF-16 code-unit offsets** — the conversion the question assumed was needed does not exist in this binding, and its cost is zero. Segment offsets can be used directly as JavaScript string indices.

**Recommendation — the spec must say.** UTF-16 offsets are the internal currency; there is no conversion site in the hot path. Two things are added: a **guard test** asserting `source.slice(seg.start, seg.end)` reproduces the source on a non-ASCII fixture, and a **contingency** — if the binding ever changes, convert segment boundaries in one streaming pass, never per node.

**One defect found in the prototype library.** `prototypes/lib/markdown.mjs:190-198` computes `stats.colouredBytePct` by counting UTF-16 code units and dividing by `Buffer.byteLength(source, "utf8")` — two coordinate systems in one expression. On a synthetic CJK/emoji markdown document the library reports 14.11 % where the correct UTF-8 byte coverage is 15.73 % and the correct UTF-16 unit coverage is 19.23 % — a 10.3 % relative under-report. The metric has to size its coverage array by `source.length`, or convert offsets to bytes first.

---

## D4 — Cost of format-then-parse

**Question.** The spec mandates "format precedes parse". What does that cost, and does it change the analysis?

**How the prototype ran.** `d4-d7-costs.mjs` (85 KB) measured three Prettier API forms, a density-controlled scaling curve, parse-versus-print split, the tree-sitter phase breakdown, cold grammar and query compile in a fresh process per language, the combined first paint warm and cold, and a raw-versus-formatted comparison over all 701 real TypeScript corpus files. It also measured a naive brace re-indent as a cheaper alternative.

**Raw numbers — the API form matters.** In Node the package main entry bundles every parser, so `prettier.format(source, { parser })` works with no plugins. The **browser build** (`prettier/standalone.js`, which the package's `browser` export condition selects) **fails** without explicit plugins:

```
Couldn't resolve parser "typescript". Plugins must be explicitly added to the standalone bundle.
```

All nine parsers are available once the plugins are added: `typescript` (estree + typescript plugins), `babel-ts`, `babel`, `json`, `json5`, `jsonc`, `json-stringify`, `css`/`scss`/`less` (postcss), `html`/`vue`, `markdown`/`mdx`, `yaml`. **JSON needs the `estree` plugin** in the browser bundle — with only the obvious plugins it fails with `Couldn't find plugin for AST format "estree"`.

**Raw numbers — scaling.** Density-controlled (the same real 1,000-line file repeated k times, so the token mix is identical at every point):

| lines | bytes | ms (median of 3) | ms / 1,000 lines |
|---|---|---|---|
| 1,000 | 43,897 | 124.32 | 124.32 |
| 5,000 | 219,489 | 445.13 | 89.03 |
| 10,000 | 438,979 | 531.59 | 53.16 |
| 25,000 | 1,097,449 | 1,285.00 | 51.40 |
| 50,000 | 2,194,899 | 2,530.69 | **50.61** |

Cost per line *falls* by a factor of 0.41 over a 50× size increase, so **Prettier is not superlinear**. Real corpus: `checker.ts` (53,767 lines) formats in 3,756 ms; the median corpus file (124 lines) in 9.07 ms; the 100 files nearest the median take a median of 8.46 ms (p90 13.31 ms, max 18.17 ms). Mean over the whole corpus: 33.11 ms per file.

**Raw numbers — parse versus print.**

| lines | parse only | full format | print | parse share |
|---|---|---|---|---|
| 1,000 | 85.13 ms | 61.53 ms | — | *noisy sample, see note* |
| 10,000 | 240.99 ms | 817.14 ms | 576.16 ms | 29.5 % |
| 50,000 | 1,308.15 ms | 2,987.34 ms | 1,679.19 ms | 43.8 % |

The 1,000-line row is a noisy sample — the parse-only run came out *slower* than the full format run, which is not physically meaningful; the 10,000- and 50,000-line rows are the reliable ones and show parsing at 29.5 % and 43.8 % of the format cost. The main Prettier entry is 3.934× slower than the standalone bundle at 1,000 lines and 1.564× at 10,000.

Format-then-parse parses the source **twice** — once with Prettier's TypeScript parser, once with tree-sitter. The first parse is pure overhead for the analysis.

**Raw numbers — combined first paint.** Warm (JIT hot):

| lines | format | parse | tint | **total** |
|---|---|---|---|---|
| 200 | 11.38 ms | 1.57 ms | 4.95 ms | **17.89 ms** |
| 1,000 | 61.73 ms | 11.22 ms | 52.21 ms | **125.17 ms** |
| 5,000 | 273.24 ms | 48.05 ms | 235.50 ms | **556.79 ms** |
| 10,000 | 490.81 ms | 80.59 ms | 508.33 ms | **1,079.73 ms** |

Cold (a fresh process — the browser analogue of a first paste after page load): 486.2 / 753.9 / 1,281.4 / **1,870.0 ms** for 200 / 1,000 / 5,000 / 10,000 lines, of which the grammar + query compile is 189–217 ms.

**Raw numbers — the tree-sitter phase breakdown.** Parse is the *smallest* part of analysis:

| file | lines | parse | captures | group | paint | outline | **total** | segments |
|---|---|---|---|---|---|---|---|---|
| controlled 1× | 1,000 | 12.86 | 27.12 | 27.65 | 24.23 | 3.64 | **95.11** | 5,849 |
| controlled 10× | 10,000 | 119.90 | 357.42 | 429.64 | 361.61 | 40.30 | **1,315.68** | 58,490 |
| controlled 50× | 50,000 | 468.09 | 1,326.26 | 1,499.58 | 1,120.64 | 148.35 | **4,455.36** | 292,450 |
| `checker.ts` | 53,767 | 582.30 | 1,459.64 | 1,512.73 | 1,120.66 | 160.52 | **4,833.65** | 328,407 |
| corpus median file | 124 | 1.42 | 2.91 | 3.19 | 1.94 | 0.43 | **10.35** | 717 |

Capture + group + paint are **≈ 88 % of the analysis cost**; parsing is ≈ 12 %.

**Raw numbers — does formatting change the analysis?** 701 real corpus files, each parsed raw and again after Prettier:

| metric | result |
|---|---|
| Prettier failures | **0** |
| tree-sitter parse errors | 4 raw → **3** formatted |
| function count | **identical in 701/701 files** (45,364 both ways) |
| max tree depth | identical in 669/701 (where it differs, the delta is ≤ ±2, caused by Prettier adding or removing parentheses, never by indentation) |
| node count | identical in 176/701 |
| `analyze()` output identical | 173/696 (segment count differs in 520, leaf count in 517, **outline size differs in 0**) |
| function **line** count | 531,227 raw → 796,529 formatted (**×1.499**) — Prettier expands one-line bodies onto several lines |

So formatting changes **nothing structural**. It changes only the *rendering granularity*: the formatted text yields more, finer-grained colour segments. The one thing format-first buys is a single parse-error file fixed (4 → 3) at the cost of 491 ms at 10,000 lines and a second parse of the whole source.

**Raw numbers — a cheaper alternative.** Over 40 corpus files: Prettier `format()` 241.4 ms total (median 5.76 ms/file); a naive brace re-indent 3.15 ms total (median 0.064 ms/file — **76.6× faster**, 0 parse errors introduced, 0 node-count changes); tree-sitter parse only 41.6 ms (median 0.974 ms/file). Prettier option sensitivity at 10,000 lines is mild: printWidth 120 is 0.793× of the default, `semi: false` is 0.795×, printWidth 200 is 0.798×, `singleQuote` is 0.808×, tabWidth 4 is 0.898×.

**One defect found in the prototype library.** End-to-end `analyze()` **is** superlinear: 65.4 ms (1k lines) → 681.2 ms (10k lines) → 10,373 ms (`checker.ts`, 53,767 lines) — 192.9 ms per 1,000 lines, five times the per-line rate at 1,000 lines. The cause is `prototypes/lib/pipeline.mjs` deriving every outline line number with `source.slice(0, start).split("\n").length`, which is O(file size × outline sites). That, not Prettier, is the worst offender in the prototype, and it must be fixed before the outline is shipped.

**Conclusion.**

- Format-first is **2.02× the cost of never formatting** at 10,000 lines (490.8 ms of formatting vs 534.5 ms of parse+tint on the raw text), plus a second full parse. The multiplier holds across sizes: 2.83× at 200 lines, 2.08× at 1,000, 2.07× at 5,000, 2.02× at 10,000.
- It buys almost nothing in analysis quality: the outline is identical in every file, function counts never move, and only one parse-error file is fixed.
- The **Worker is required** (see D7): the tint pipeline alone costs 52.2 ms for 1,000 lines and 508.3 ms for 10,000 lines on the main thread.
- The analysis cost is dominated by **capture + group + paint**, not by parsing — so the optimisation effort belongs there, not in the parser.

**Recommendation — the spec must say.** Formatting stays a user-visible, on-demand action; the analysis pipeline runs on the text that is displayed, and when the display is the formatted text the offsets are recomputed against it. The spec must name the Prettier browser plugin set explicitly (standalone + estree + babel + typescript + postcss + html + markdown + yaml), state that JSON requires the estree printer, and record the outline line-number fix (a line index built once, not a per-site slice) as a requirement, not an optimisation.

---

## D5 — Is the role model actually right?

**Question.** The role set is the heart of the product. How well does the tint channel agree with an authoritative semantic model?

**How the prototype ran.** `d5-oracle.mjs` (41 KB) parses 93 real files from the corpus (56 TypeScript, 37 TSX, 10 containing non-ASCII), extracts identifier tokens with their semantic roles from the **TypeScript compiler API** (`ts.createSourceFile` + a hand-written classifier over the AST), and matches them to tree-sitter tokens by exact span. The oracle's own semantics are documented in the script: a role plus, for contested cases, an *alternative* role; a disagreement with the alternative is "soft", a disagreement without one is "hard".

The run compares three variants of the query stack: `baseline` (community queries plus the original authored rules), `patched-queries` (community queries plus a corrected authored file) and `patched-all` (corrected authored file plus two spec-ambiguity files plus tightened capture restrictions).

**Raw numbers.**

| variant | agree | % | alt-agree | **hard** | hard % | oracle-only | ts-only | boundary mismatches |
|---|---|---|---|---|---|---|---|---|
| baseline | 82,522 | 95.64 % | 2,344 | **1,417** | 1.64 % | 7 | 890 | 0 |
| patched-queries | 84,781 | 98.26 % | 1,340 | **162** | 0.19 % | 7 | 890 | 0 |
| **patched-all** | **85,458** | **99.04 %** | 792 | **33** | **0.04 %** | 7 | 890 | 0 |

93 files, 86,283 matched tokens. Zero files with a tree-sitter error, zero with TypeScript parse diagnostics, **zero offset-unit mismatches** and zero paint mismatches — the offset model from D3 is independently confirmed by the seam's own assertion.

Per-role agreement, baseline → patched-all:

| role | baseline P / R / F1 | patched-all P / R / F1 | oracle tokens |
|---|---|---|---|
| definition | 0.9325 / 0.6332 / 0.7543 | **0.9622 / 0.9791 / 0.9706** | 3,929 |
| call | 1.0 / 1.0 / 1.0 | 1.0 / 1.0 / 1.0 | 13,108 |
| type-reference | 0.9392 / 0.9654 / 0.9521 | **0.9934 / 1.0 / 0.9967** | 7,628 |
| import | 1.0 / 1.0 / 1.0 | 1.0 / 1.0 / 1.0 | 3,087 |
| export | 1.0 / 1.0 / 1.0 | 1.0 / 1.0 / 1.0 | 20 |
| property | 0.8958 / 0.9893 / 0.9403 | 0.9576 / 0.9893 / 0.9732 | 14,177 |
| variable | 0.9914 / 0.9509 / 0.9707 | **0.9999 / 0.9848 / 0.9923** | 38,735 |
| parameter | 1.0 / 0.9993 / 0.9996 | 1.0 / 0.9996 / 0.9998 | 5,599 |
| null | 1,152 false positives | **0 false positives** | — |

**What the 1,417 baseline hard disagreements actually were** — each one root-caused against the real syntax tree, not guessed:

| count | class | root cause |
|---|---|---|
| 1,152 | `variable` → `null` | nvim's `ecma__highlights.scm:180-183` captures `[ (null) (undefined) ] @constant.builtin`. `undefined` is a **distinct node type** in the TypeScript grammar, and the oracle calls it a variable. One rule fixed 80 % of all hard disagreements. |
| 130 | `variable` → `type-reference` | nvim's `#any-of?` list of builtin globals (`Object`, `Function`, `Promise`, …) has **no position check**, so a value use of `Object` becomes a type. Fixed by restricting `type`/`type.builtin` captures to the `type_identifier` and `predefined_type` node types. |
| 60 | `definition` → `variable` | Overload signatures are `function_signature` nodes; the community set has no capture for them. |
| 23 | `variable` → `definition` | nvim's `typescript__locals.scm:1-9` tags **every** identifier inside a `required_parameter`/`optional_parameter` as `@local.definition`, including the parameter's **default value**. |
| 17 | `property` → `definition` | nvim captures the left-hand side of an assignment whose right-hand side is a function as `@function.method`. |
| 11 | `variable` → `property` | The **namespace segment** of a qualified type (`ts.server.PluginCreateInfo`) is a variable; only the final segment is the type. |
| 8 | `property` → `type-reference` | The member after `new` is a constructor reference, not a property. |
| 6 | `variable` → `definition` | nvim's `variable_declarator name: (identifier) @function` rule misfires on an assignment's left-hand side. |
| 5 | `property` → `type-reference` | A property access in a type position is a type reference. |
| 3 | `type-reference` → `variable` | A heritage clause's value is a type reference. |
| 2 | `parameter` → `variable` | The parameter of an `index_signature`. |
| 1 | `definition` → `variable` | An ambient `internal_module` declaration. |

**The 14 authored rules that fix them** (`prototypes/queries/authored/d5-authored-typescript.scm`, each annotated with the disagreement count it removes):

| # | rule | fixes |
|---|---|---|
| F1 | `(property_signature name: (property_identifier) @definition.property)` | 835 |
| F2 | `(enum_assignment name: (property_identifier) @definition.property)` | 167 |
| F2b | `(enum_body (property_identifier) @definition.property)` — an enum member **without** a value is not an `enum_assignment`; the grammar puts the name straight into the `enum_body`, so F2 never fired for it | 71 |
| F3 | `(function_signature name: (identifier) @definition.function)` | 60 |
| F4 | `(abstract_class_declaration name: (type_identifier) @definition.class)` | 2 |
| F5 | `(internal_module name: (identifier) @definition.module)` | 1 |
| F6 | `(import_require_clause (identifier) @import)` | — |
| F7 | `(extends_clause value: (identifier) @reference.class)` (+ member-expression variant) | 3 |
| F8 | `(new_expression constructor: (member_expression property: (property_identifier) @reference.class))` | 8 |
| F9 | `(required_parameter value: (identifier) @local.definition.var)` (+ optional) | 23 |
| F10 | `(assignment_expression left: (identifier) @local.definition.var)` | 6 |
| F11 | `(index_signature name: (identifier) @variable.parameter)` | 2 |
| F12 | optional-parameter object/array/rest patterns → `@local.definition.parameter` | 2 |
| F13 | `(undefined) @constant` | **1,152** |

Two further rules live in the **spec-ambiguity** files, because they resolve a genuine disagreement about what a role *means* rather than a bug:

| # | rule | resolves |
|---|---|---|
| S1 | `(type_parameter name: (type_identifier) @definition.type)` | 345 — is a type parameter a *definition* (it introduces a name) or a *type reference* (it uses one)? The product says definition. |
| S2 | JSX capitalised element names → `@reference.class`, using `(#match? @reference.class "^[A-Z]")` | 254 — a capitalised JSX tag is a component reference; a lowercase one is an intrinsic element. Note `#match?` **is** honoured by this binding, unlike `#lua-match?`. |

**The 33 remaining hard disagreements** (0.04 %) are: 17 `property`→`definition` on an assignment's left-hand side, 11 `variable`→`property` on a qualified namespace segment, 3 `variable`→`property`, 2 `parameter`→`variable`. The 792 remaining **soft** disagreements are cases where the oracle itself offers an alternative role: 576 shorthand properties, 134 object-literal keys, 51 type parameters, 31 private properties.

**Conclusion.** The role model is **measurable and good**: 99.04 % token-level agreement with the TypeScript compiler API, F1 ≥ 0.97 on every role, and no boundary mismatches. The baseline was 95.64 %, and 14 authored rules plus 2 spec-ambiguity rules close 97 % of the gap.

**Recommendation — the spec must say.**

1. The role set is validated by an **external oracle**, and the target is stated: ≥ 98 % token agreement with the TypeScript compiler API, measured on real files.
2. The spec must decide the **two contested semantics** explicitly, because they are product choices, not implementation details: a type parameter is a *definition*; a capitalised JSX tag is a *class reference*.
3. The spec must record that the **community query sets are a dependency** and are individually wrong in specific, enumerable ways — our authored rules exist because of measured disagreements, and each one is annotated with the count it fixes.
4. The two `definition` semantics must be stated plainly, because they explain the baseline's low recall: a `definition` is the **name of a named entity** (function, class, interface, type alias, enum, method, property, module, type parameter); a plain variable binding is a `variable`, not a `definition`.

---

## D6 — Finding thresholds and false-positive rates

**Question.** The spec proposes nine rules with thresholds that were guesses. What are the real trip rates, and what should the thresholds be?

**How the prototype ran.** `d6-thresholds.mjs` (77 KB) parsed 1,882 non-`.d.ts` files (32.4 MB, 845,084 lines), measured the distribution of line length, function length, parameter count and control-flow nesting depth, swept every threshold, and computed the file-level trip rate, the finding budget and the per-rule contribution at both the spec's thresholds and the recommended ones. Detection was by **syntax tree**, with regex detection measured as a sensitivity check. Two independent scripts (`d6-check-nesting.mjs`, `d6-check-function-length.mjs`) re-measured the two rules whose first measurement was suspect.

**Raw numbers — distributions.**

| metric | p50 | p90 | p95 | p99 | max |
|---|---|---|---|---|---|
| line length (UTF-16 units) | 28 | 78 | 100 | 151 | 10,366 |
| line length, trimmed | 21 | 71 | 91 | 141 | — |
| function length (lines) | 5 | 35 | 56 | 205 | 52,057 |
| function body length (lines) | 10 | 44 | 71 | 283 | — |
| parameter count | 0 | 2 | 3 | 6 | 26 |
| control-nesting level | 1 | 3 | 4 | 6 | 15 |

The maxima are real, not artefacts: `checker.ts:1476` `export function createTypeChecker(host: TypeCheckerHost): TypeChecker {` really spans ~52,057 lines; `nodeFactory.ts:492` `createNodeFactory` spans 6,697; `emitter.ts:1194` `createPrinter` spans 5,119. `d6-check-function-length.mjs` confirmed this independently over 54,011 functions.

**Raw numbers — the recommended thresholds and their trip rates** (1,882 files):

| rule | spec threshold | spec % of files | **recommended** | **rec % of files** | rec % (production pool) | severity | verdict |
|---|---|---|---|---|---|---|---|
| `deep-nesting` | ≥ 4 | 12.54 | **≥ 4** | **10.41** | 11.75 | warning | confirmed, detection method changed |
| `long-line` | > 100 | 49.15 | **> 120** | **33.74** | 28.04 | info | tightened |
| `long-function` | > 40 | 55.26 | **> 150** | **29.17** | 27.43 | info | refuted |
| `loose-equality` | any | 4.94 | any | **3.51** | 4.06 | warning | confirmed, detection method changed |
| `var-declaration` | any | 0.80 | any | **0.80** | 0.92 | concern | confirmed |
| `todo-comment` | any | 8.45 | any | **8.13** | 8.79 | info | confirmed, detection method changed |
| `empty-catch` | any | 1.70 | any | **1.70** | 1.85 | concern | confirmed |
| `long-parameter-list` | > 5 | 6.85 | **> 6** | **4.14** | 4.31 | warning | tightened |
| `console-statement` | any | 8.55 | any | **4.99** | 5.72 | warning | confirmed, detection method changed |

Three rules moved materially. `long-function` at > 40 lines was **pure noise — it fires on more than half of all real files**; at > 150 lines it fires on 29.17 %. `long-line` at > 100 characters fired on 49.15 % of files; at > 120, on 33.74 %. `long-parameter-list` at > 5 fired on 6.85 %; at > 6, on 4.14 %.

**The `deep-nesting` correction.** The threshold survives, but the **detection method** does not. The corpus contains 1,917 `else if` constructs in 272 files (14.45 % of files), and tree-sitter parses `else if` as `if_statement -> else_clause -> if_statement`, so a naive depth counter charges an `else if` one extra level. **24.56 % of the constructs flagged at depth 4 are `else if` continuations**, not genuine nesting. Counting an `else if` at its parent branch's level moves the rule from 12.54 % → **10.41 %** of files and 3,127 → **2,066** findings, and the observed maximum depth from 15 → 9.

(This correction is also a correction of a first measurement: the original prototype's depth counter never incremented through a `statement_block`, so nested `if`s both landed at level 1 and the rule could never fire. It was caught because the rule's own distribution came out as min = max = 1, and re-measured independently by `d6-check-nesting.mjs` under ESLint's `max-depth` semantics — depth carried down the tree, function-like scopes reset to 0, `catch_clause` inherits its `try`'s level — over 1,742 files: depth ≥ 2 in 29.33 % of files, ≥ 3 in 18.60 %, **≥ 4 in 13.26 %**, ≥ 5 in 8.67 %, ≥ 6 in 4.59 %.)

**Raw numbers — the noise budget.**

| configuration | total findings | median / file | mean / file | p75 | p90 | p95 | p99 | max in one file | files with 0 findings | files with > 50 findings |
|---|---|---|---|---|---|---|---|---|---|---|
| spec thresholds | 48,372 | **3** | 25.70 | 12 | 38 | 82 | 359 | 10,951 | 28.16 % | 142 |
| **recommended thresholds** | **24,159** | **1** | **12.84** | **4** | **18** | **40** | **201** | 6,274 | **46.23 %** | 71 |
| recommended, spec detection method | 25,648 | 1 | 13.63 | 4 | 19 | 43 | 209 | 6,624 | 44.37 % | 78 |

At the spec's thresholds a tenth of all real files would open with **38 or more badges**; at the recommended thresholds the median real file carries **one** finding and **46.23 %** of files carry none. The distribution is heavily right-skewed (mean 12.84 vs median 1), so the panel must cap the list it renders.

Contribution to the recommended budget:

| rule | threshold | findings | share |
|---|---|---|---|
| `long-line` | > 120 | 19,512 | 80.76 % |
| `deep-nesting` | ≥ 4 | 2,066 | 8.55 % |
| `long-function` | > 150 | 886 | 3.67 % |
| `todo-comment` | any | 535 | 2.21 % |
| `var-declaration` | any | 459 | 1.90 % |
| `long-parameter-list` | > 6 | 292 | 1.21 % |
| `console-statement` | any | 213 | 0.88 % |
| `loose-equality` | any | 147 | 0.61 % |
| `empty-catch` | any | 49 | 0.20 % |

**Raw numbers — detection method matters.** Regex versus tree-sitter on the same corpus: loose equality 247 (regex) vs 147 (tree; 27 files matched by regex only, 0 by tree only); `var` 1,237 (regex) vs 459 (tree — the tree is the correct one, regex over-matches); TODO 546 (regex) vs 535 (comment-only) vs 1,025 (case-insensitive); console 530 (regex) vs 213 (tree); empty catch 49 (strict) vs 30.

**Raw numbers — per-library spread at the recommended thresholds.**

| rule | ts | tsx | vue | svelte | all |
|---|---|---|---|---|---|
| `deep-nesting` ≥ 4 | 18.50 % | 1.78 % | 14.35 % | 4.29 % | 10.41 % |
| `long-line` > 120 | 71.17 % | 22.57 % | 7.69 % | 8.57 % | 33.74 % |
| `long-function` > 150 | 30.67 % | 27.36 % | 32.64 % | 11.43 % | 29.17 % |
| `loose-equality` | 0.00 % | 2.33 % | 10.19 % | 0.00 % | 3.51 % |
| `var-declaration` | 1.33 % | 0.00 % | 1.04 % | 2.86 % | 0.80 % |
| `todo-comment` | 18.50 % | 1.78 % | 4.37 % | 11.43 % | 8.13 % |
| `empty-catch` | 1.83 % | 0.96 % | 2.49 % | 2.86 % | 1.70 % |
| `long-parameter-list` > 6 | 11.67 % | 0.00 % | 1.66 % | 0.00 % | 4.14 % |
| `console-statement` | 2.00 % | 6.29 % | 5.20 % | 15.71 % | 4.99 % |

A threshold that is "too noisy" for one library can be reasonable for another — Vue uses a 100-column Prettier width, so `long-line` fires on 71 % of TypeScript compiler files but 7.7 % of Vue files. The recommended values come from the pooled distribution, not from any single project.

**Severity mapping** (the tiering rule: `concern` = fires on < 2 % of files and is near-always a real problem; `warning` = fires on < 15 % of files and is actionable; `info` = advisory, style-only, or fires on a large share of files): `empty-catch` and `var-declaration` are **concern**; `deep-nesting`, `console-statement`, `loose-equality` and `long-parameter-list` are **warning**; `long-line`, `long-function` and `todo-comment` are **info**. The TODO/FIXME/HACK rule is a marker detector, not a smell detector, and is reported separately so it does not dilute the smell rules' false-positive rate.

**Conclusion.**

- **Three thresholds change**: `long-line` 100 → 120, `long-function` 40 → 150, `long-parameter-list` 5 → 6.
- **One detection method changes**: `deep-nesting` must not count an `else if` as a nesting level; the threshold stays at 4.
- **The noise budget halves**: median findings per file 3 → 1, files with no findings 28.16 % → 46.23 %.
- The spec's thresholds as written would have shipped a panel where **a tenth of real files open with 38+ findings**.

**Recommendation — the spec must say** the recommended thresholds, the corrected `else if` handling, the severity mapping, the fact that the rules are AST-based (not regex), and the measured trip rates as the acceptance criteria for the rule set.

---

## D7 — Browser feasibility

**Question.** The tool is a static site on GitHub Pages. Do the wasm grammars load there, what does the payload weigh, and does the main thread survive it?

**How the prototype ran.** `d4-d7-costs.mjs` fetched live `.wasm` files from GitHub Pages sites and recorded status, content type and magic bytes; served the grammars from a local HTTP server with `application/wasm` and measured cold-cache fetch + load; exercised both `Language.load(url)` and `Language.load(uint8Array)` paths including a deliberately wrong MIME type; measured the Prettier browser bundle per plugin; ran the tint pipeline inside a `worker_threads` worker; and computed the total offline payload.

**Raw numbers — GitHub Pages serves wasm correctly.**

| URL | status | content type | wasm magic |
|---|---|---|---|
| `https://wasm-bindgen.github.io/wasm-bindgen/benchmarks/raw.wasm` | 200 | `application/wasm` | `00 61 73 6d` |
| `https://wasm-bindgen.github.io/…/443863fa8b4e15375bc0.module.wasm` | 200 | `application/wasm` | `00 61 73 6d` |
| `https://webassembly.github.io/wabt/demo/libwabt.wasm` | 200 | `application/wasm` | `00 61 73 6d` |
| `https://iphsiibl.github.io/CodeTint/` | **404** | `text/html` | — |

Three live Pages sites serve `.wasm` as `application/wasm`. The CodeTint site itself does not exist yet (Pages is not enabled on the repository).

**Raw numbers — the MIME behaviour.** `WebAssembly.compileStreaming` with a deliberately wrong MIME type (`application/octet-stream`) throws `TypeError [ERR_WEBASSEMBLY_RESPONSE]: WebAssembly response has unsupported MIME type`, and web-tree-sitter **catches it and falls back to `ArrayBuffer`** — 1,413,849 bytes recovered with correct magic bytes. `Language.load(Uint8Array)` never fetches and never checks a MIME type at all.

**The core wasm is the sensitive one.** `web-tree-sitter.js:1729-1736` resolves `new URL("web-tree-sitter.wasm", import.meta.url)`, and `instantiateAsync` (lines 1769-1784) uses `WebAssembly.instantiateStreaming` with a `instantiateArrayBuffer` fallback. The core wasm has the same self-healing fallback — but it must ship **next to the JS module**.

**Raw numbers — cold-cache load over HTTP with the correct MIME type:**

| language | bytes | fetch ms | load ms | total ms |
|---|---|---|---|---|
| TypeScript | 1,413,849 | 26.74 | 14.74 | **41.47** |
| TSX | 1,445,638 | 10.70 | 2.35 | 13.05 |
| JavaScript | 411,770 | 4.69 | 1.38 | 6.06 |
| JSON | 5,596 | 3.68 | 0.84 | 4.51 |
| CSS | 128,668 | 4.53 | 1.39 | 5.92 |
| HTML | 18,385 | 2.71 | 0.86 | 3.56 |
| Markdown | 388,363 | 4.04 | 2.03 | 6.07 |
| YAML | 189,197 | 3.12 | 1.07 | 4.19 |

All eight grammars: **39.5 ms sequential, 33 ms in parallel**. A repeated TypeScript load (warm HTTP cache) costs 8.8–38.9 ms.

**Raw numbers — the payload.**

| bundle | raw | gzip | brotli |
|---|---|---|---|
| 8 grammar wasm files | 4,001,466 | 460,432 | 322,358 |
| Prettier standalone + all 8 plugins | 2,301,360 | 626,867 | 509,372 |
| Prettier standalone + TypeScript only | 1,209,649 | 306,786 | 246,029 |
| web-tree-sitter core wasm | 210,688 | 83,493 | 68,118 |
| **Total, 9 languages** | **6,513,514** | **1,170,792** | **899,848** |
| **Total, TypeScript only** | **2,834,186** | **529,442** | **407,299** |

One correction to the table above: the eight grammar files are the *block* grammars. Markdown's inline pass is a **ninth wasm asset** and is not in that row — `tree-sitter-markdown_inline.wasm` adds 378,884 raw / 63,933 gzip / 42,204 brotli, so the true worst case for the full nine-language set is **4,380,350 raw / 524,365 gzip / 364,562 brotli** of grammar, and **6,892,398 raw / 1,234,725 gzip / 942,052 brotli** for the whole tool.

A second correction, from **D8**: the "Total, TypeScript only" row is wrong. It omits the `estree` printer, without which TypeScript formatting fails outright with `Couldn't find plugin for AST format "estree". Plugins must be explicitly added to the standalone bundle.` The row also omits the query files and the binding's JavaScript. **D8's tables replace this table for the shipped scope** — 843,134 gzip for the four v1 languages, 1,213,346 for all eight.

Per-plugin browser bundle sizes (raw / gzip / brotli): `standalone.mjs` 84,676 / 28,022 / 24,460 · `estree` 220,845 / 64,264 / 53,989 · `babel` 319,739 / 80,850 / 67,029 · `typescript` 903,594 / 214,318 / 167,420 · `postcss` 165,152 / 48,000 / 41,788 · `html` 173,230 / 52,166 / 45,079 · `markdown` 296,768 / 96,688 / 71,697 · `yaml` 136,822 / 42,377 / 37,750. (These are the `.js` builds; D8 measures the `.mjs` builds that a bundler would actually emit, which are marginally smaller.)

**Raw numbers — the Worker.** Inside a worker, web-tree-sitter imports in 6.19 ms, initialises in 6.40 ms, loads a grammar in 5.37 ms and parses in 11.68 ms with query time 12.08 ms, yielding 1,470 captures. The CommonJS build in the same harness: import 8.86 / init 7.18 / load 5.67 / parse 11.87 / query 11.52 ms, also 1,470 captures. Prettier's `format()` inside a worker costs 180.5 ms (import 140.5 ms).

**Conclusion.**

- GitHub Pages serves `.wasm` as `application/wasm`; **MIME is not the constraint**. The constraint is **asset layout**: the core `web-tree-sitter.wasm` must be emitted next to the JS module, and every grammar wasm must be a reachable static file. Loading from a `Uint8Array` is the robust default because it bypasses the MIME check entirely and still works.
- The whole tool is **1.17 MB gzipped / 900 KB brotli** offline for all nine languages — 529 KB gzip for TypeScript only. That is not a constraint for Pages. **Superseded by D8**: the "529 KB for TypeScript only" figure is wrong, because it omitted the `estree` printer that TypeScript formatting requires. D8 measures the real figures for the shipped scope — **843 KB gzip for the four v1 languages**, 1,213 KB for all eight.
- **A Worker is required.** The tint pipeline alone costs 52.2 ms for a 1,000-line file and 508.3 ms for a 10,000-line file on the main thread, on top of 490.8 ms of formatting, and a cold first paste costs 753.9 ms at 1,000 lines. Without a Worker the page visibly freezes.
- Prettier's browser bundle is the largest single asset group; supporting TypeScript only cuts the total payload by more than half.

**Recommendation — the spec must say.** Analysis runs in a Web Worker; the grammar wasm files are emitted as static assets with the core wasm adjacent to the module; grammars are loaded from a `Uint8Array` fetched by the loader (no MIME dependency); and the payload figures are stated so the "few megabytes, loaded on demand" claim is checkable.

---

## D8 — The v1 scope, measured against the product owner's decisions

**How the prototype ran.** `d8-v1-scope.mjs` measures every file that would actually ship, from the repository's own `node_modules`: each grammar wasm, each query file, the tree-sitter binding and its wasm, and each Prettier browser plugin. It then loads the **browser** standalone build (`prettier/standalone.mjs` with the `.mjs` plugin builds) and formats one real sample per language mode, against eight candidate plugin subsets, to find the **minimal** plugin set that works. Sizes are compressed with zlib at gzip level 9 and brotli quality 11. Query files shared between languages (nvim's `ecma__highlights.scm` is used by four of them) are counted **once**.

**Raw numbers — grammars** (raw / gzip / brotli):

| grammar | raw | gzip | brotli |
|---|---|---|---|
| typescript | 1,413,849 | 139,163 | 93,152 |
| tsx | 1,445,638 | 142,518 | 99,258 |
| javascript | 411,770 | 50,662 | 37,757 |
| json | 5,596 | 2,230 | 1,876 |
| **v1 subtotal (4)** | **3,276,853** | **334,573** | **232,043** |
| css | 128,668 | 21,510 | 15,453 |
| html | 18,385 | 6,795 | 5,617 |
| markdown | 388,363 | 61,984 | 42,568 |
| yaml | 189,197 | 35,570 | 26,677 |
| all eight | 4,001,466 | 460,432 | 322,358 |

**Raw numbers — query files.** The four v1 languages need **12 unique query files**, 22,773 raw / 6,508 gzip / 5,479 brotli: `nvim/ecma__highlights.scm` 6,275/1,758 · `nvim/typescript__highlights.scm` 3,297/911 · `nvim/jsx__highlights.scm` 3,238/603 · `nvim/ecma__locals.scm` 815/270 · `nvim/typescript__locals.scm` 661/220 · `nvim/javascript__highlights.scm` 1,261/293 · `nvim/javascript__locals.scm` 1,464/455 · `nvim/json__highlights.scm` 412/232 · `authored/typescript.scm` 2,150/727 · `authored/typescript-outline.scm` 2,052/585 · `authored/javascript-outline.scm` 954/289 · `authored/json-outline.scm` 194/165. All eight languages need 22 unique files, 32,198 raw / 10,123 gzip / 8,529 brotli.

**Raw numbers — the binding and Prettier.** `web-tree-sitter.js` 155,405 / 31,870 / 26,799 and `web-tree-sitter.wasm` 210,688 / 83,493 / 68,118. Prettier browser plugins (`.mjs` builds): `standalone.mjs` 84,676 / 28,022 / 24,460 · `estree.mjs` 220,184 / 64,001 / 53,710 · `babel.mjs` 319,048 / 80,578 / 66,840 · `typescript.mjs` 902,898 / 214,089 / 167,109 · `postcss.mjs` 164,794 / 47,893 / 41,716 · `html.mjs` 172,585 / 51,966 / 44,856 · `markdown.mjs` 296,409 / 96,568 / 71,545 · `yaml.mjs` 143,312 / 44,311 / 39,451.

**Raw numbers — the minimal Prettier plugin set** (one real sample per language mode):

| plugin subset | typescript | tsx | javascript | json |
|---|---|---|---|---|
| standalone | ✗ `Couldn't resolve parser "typescript"` | ✗ | ✗ | ✗ |
| standalone + estree | ✗ `Couldn't resolve parser "typescript"` | ✗ | ✗ | ✗ |
| standalone + babel | ✗ | ✗ | ✗ `Couldn't find plugin for AST format "estree"` | ✗ `Couldn't find plugin for AST format "estree"` |
| standalone + typescript | ✗ `Couldn't find plugin for AST format "estree"` | ✗ | ✗ `Couldn't resolve parser "babel"` | ✗ `Couldn't resolve parser "json"` |
| standalone + estree + babel | ✗ | ✗ | **OK** | **OK** |
| standalone + estree + typescript | **OK** | **OK** | ✗ | ✗ |
| **standalone + estree + babel + typescript** | **OK** | **OK** | **OK** | **OK** |

Two facts fall out of this that D4 did not isolate. First, **the `estree` printer is required by every language**, not only by JSON — TypeScript and JavaScript both fail with `Couldn't find plugin for AST format "estree". Plugins must be explicitly added to the standalone bundle.` when it is absent. Second, **there is no `tsx` parser**: Prettier formats TSX with the `typescript` parser and `jsx: true`, and there is no separate parser name for it.

**Raw numbers — the totals.**

| scope | grammars | queries | binding (js + wasm) | Prettier | **total** |
|---|---|---|---|---|---|
| **v1: TS + TSX + JS + JSON** | 3,276,853 / 334,573 / 232,043 | 22,773 / 6,508 / 5,479 (12 files) | 366,093 / 115,363 / 94,917 | 1,526,806 / 386,690 / 312,119 | **5,192,525 / 843,134 / 644,558** |
| all eight languages | 4,001,466 / 460,432 / 322,358 | 32,198 / 10,123 / 8,529 (22 files) | 366,093 / 115,363 / 94,917 | 2,303,906 / 627,428 / 509,687 | 6,703,663 / 1,213,346 / 935,491 |
| all eight + Markdown's inline pass | 4,380,350 / 524,365 / 364,562 | — | — | — | 7,082,547 / 1,277,279 / 977,695 |

(Each cell is raw / gzip / brotli.) The v1 scope is **69.5 %** of the eight-language gzip payload.

**Conclusion.**

- The four v1 languages cost **843 KB gzip** for the whole tool, against 1,213 KB for all eight — the narrowing saves 370 KB gzip and 1.5 MB raw.
- The **v1 Prettier subset is four plugins** (`standalone + estree + babel + typescript`), 386,690 gzip. The full eight-language set needs eight plugins, 627,428 gzip.
- The earlier "529 KB gzip for TypeScript only" figure quoted in D7 was wrong: it omitted the `estree` printer, without which TypeScript formatting does not work at all. The measured TypeScript-only figure in D7's table is not a usable v1 plan; D8's numbers are.
- The query assets are negligible (6,508 gzip for v1) next to the grammars (334,573) and Prettier (386,690). Vendoring the community query sets costs nothing worth optimising.

**Recommendation — the spec must say.** The v1 scope is TypeScript, TSX/JSX, JavaScript and JSON; the payload is 5,192,525 bytes raw / 843,134 gzip / 644,558 brotli; the Prettier plugin set is four plugins; CSS, HTML, Markdown and YAML are deferred to v2 with their prototypes already validated; and program output is out of scope.

---

## D9 — What the shipped implementation measures

The numbers above come from the prototypes. The first slice of the product (issue #2 — analyse and tint a TypeScript snippet in the browser) is now built, and it re-measures the two figures that matter to it, with the same methods.

### How it ran

- **Coverage and roles**: `npm test` — `tests/corpusCoverage.test.ts` and `tests/oracle.test.ts` run the shipped `analyze()` over the same corpus slice the prototypes used (`prototypes/corpus/ts/TypeScript-5.9.2/src`, 40 files between 4 kB and 60 kB).
- **Coverage on the published sample**: a throwaway measurement over the D2 sample snippet from `prototypes/d2j-byte-coverage.mjs`, deleted after it was taken.
- **Contrast**: `tests/palette.test.ts` computes WCAG 2 contrast ratios for every role colour against its own palette surface; the automated accessibility check on the rendered page (axe, in the end-to-end suite) is the independent confirmation.
- **Cost**: `e2e/probe.spec.ts` (a throwaway, deleted) recorded the frame timeline on the rendered page.

### Raw numbers

| measurement | result |
|---|---|
| Coverage on the D2 sample snippet | **80.24 %** — 425 units, 152 segments, 109 leaves. The implementation reproduces the published figure exactly. |
| Coverage over 40 real corpus files | **75.41 %** of the bytes coloured |
| Coverage over `checker.ts` (3,120,980 units) | **72.28 %** — 495,733 segments, 3,809 ms |
| Role agreement over 40 real files | **98.95 % strict** (40,190 tokens), 389 alternate readings, **32 hard** (0.08 %), **0 boundary mismatches** |
| Palette contrast | The first dark palette failed at **2.7:1** on the comment colour — found by axe on the rendered page, not by inspection. After the fix every role colour reaches **≥ 4.5:1** on its surface, and the high-contrast palette reaches **≥ 7:1** (AAA) on black. |
| Rendering 10,000 lines | 139,999 segments. One React element per segment froze the page for **~60 s**. One escaped HTML string plus CSS custom properties brought the whole paste-to-output to **~6.2 s**, with the palette switch at **~1.2 s**. |
| Palette switch during a 10,000-line analysis | **< 250 ms** — the analysis runs in a worker, so the main thread only re-colours |
| Playwright `locator.fill()` with ~400 KB | **hangs** on the actionability check — on a plain textarea as much as on the editor. The same value through the native setter plus one `input` event: **174–190 ms**. A Playwright limit, not an application one. |

### Conclusion

The implementation and the prototypes agree: the same sample gives the same 80.24 %, and the role mapping clears the agreed bar on real files with no boundary mismatches. **One published figure needed qualifying: the coverage.** 80.24 % is the coverage of the prototype's sample snippet — a dense twenty-line file. Real source is mostly whitespace and indentation, which no leaf covers, so the same model covers 75.4 % of a 40-file real sample and 72.3 % of `checker.ts`. The difference is whitespace, not missing roles: every token is coloured and the segments still tile the text exactly. Both figures are now pinned by tests, so neither can move unnoticed.

### Recommendation — the spec must say.

The spec must name the sample behind each coverage figure, and must state that the byte coverage of real files is lower than the sample figure. The end-to-end test keeps the 80.24 % sample assertion; a corpus test guards the real-file figure at a floor of 73 %.

### The findings slice (issue #4)

**How it ran.** `npm test` — `tests/corpusFindings.test.ts` runs the shipped `analyze()` over every non-declaration `.ts` file of the TypeScript root of the corpus (600 files) and compares, per rule, the share of files the rule fired in against the counts the D6 prototype wrote down for that same root (`prototypes/out/d6-thresholds.json`, read by `tests/helpers/reference.ts`). `tests/findingSeverities.test.ts` checks each rule's severity against the prototype's severity and against the tiering the share of files implies. `tests/findings.test.ts` pins each rule on a fixture built for it, through the analysis seam only.

The specification's own trip rates are over all four roots (1,882 files), which the product cannot measure yet — it analyses TypeScript only. The shipped test therefore answers to the prototype's counts for the TypeScript root, which are the same measurement over the subset the product ships. The two rates are not the same number and must not be quoted as one: a long line is in 71.17 % of the TypeScript files and in 33.74 % of the four-root corpus, because the roots hold different code. The published rates are pinned in `tests/corpusFindings.test.ts` against the artefact they came from, so the table in the specification and the artefact cannot drift apart; measuring them over the corpus needs the other three grammars (issue #6–#8).

**Raw numbers** — files the rule fired in, over the 600 files of the TypeScript root:

| rule | prototype (D6) | shipped implementation | verdict |
|---|---|---|---|
| `deep-nesting` | 111 | **111** | identical |
| `long-line` | 427 | **427** | identical |
| `long-function` | 184 | **184** | identical |
| `long-parameter-list` | 70 | **70** | identical |
| `loose-equality` | 0 | **0** | identical |
| `console-statement` | 12 | **12** | identical |
| `todo-comment` | 111 | **111** | identical |
| `empty-catch` | 11 | **11** | identical |
| `var-declaration` | 8 | **8** | identical |

**Conclusion.** The shipped rules find exactly what the prototype found, file for file, over the whole TypeScript root — including the two that needed the detection method changed (`loose-equality` is read from the tree's operators, and `todo-comment` from the tree's comments, rather than from the text of the file; the marker word itself is matched as text, because no grammar has a node for a TODO) and the one the prototype had to correct (`deep-nesting`, where an `else if` belongs to its parent's level). The rates the specification publishes are the four-root rates, and they are pinned to the artefact rather than reproduced: the TypeScript root's own rates differ, and the other three roots stay to be measured when their grammars land (issue #6–#8).

---

## What changed in the spec

| spec claim | evidence | new position |
|---|---|---|
| Roles come from "per-grammar node-type lookup tables" | D1: node type `identifier` has 2 roles across 18 parent types; bundled queries cover 6.9 % of leaves and 0 % of roles | **Refuted.** Roles come from context-matching queries over a community query set plus authored rules; the mapping is a tiered capture→role table. |
| "Prettier's standalone build with the built-in parsers only — no third-party plugins" | D4: the browser build fails with `Couldn't resolve parser "typescript"` without explicit plugins; D8: the `estree` printer is required by every language, not only JSON | **Refuted.** The browser bundle needs explicit Prettier plugins — four for the v1 scope (`standalone + estree + babel + typescript`), eight for the full language matrix. |
| Nine languages, "each has a tree-sitter grammar available" | D2: eight grammars — JSX is the TSX grammar; markdown needs a second inline wasm; markdown and YAML ship no wasm on npm | **Corrected** to eight grammars plus a markdown inline pass — then narrowed to **four** for v1 by product decision (see D8 and "Product decisions"). |
| Markdown is one language like the others | D2: the block grammar exposes `inline` as opaque; 17.2 % → 32.5 % byte coverage with the two-pass | **Corrected** — a second 379 KB wasm is a known cost. |
| Deep nesting ≥ 4, long line > 100, long function > 40, long param list > 5 | D6: > 40 lines fires on 55.26 % of files; > 100 chars on 49.15 % | **Corrected** to 4 / 120 / 150 / 6, plus the `else if` counting fix. |
| The rules are "produced by rules evaluated over the syntax tree, not by regular expressions" | D6: regex over-matches `var` 1,237 vs 459, console 530 vs 213 | **Confirmed** — keep AST detection, and it is what makes the numbers work. |
| Grammar assets use an `ArrayBuffer` fallback if the MIME type is wrong | D7: Pages serves `application/wasm`; the fallback is real but MIME is not the binding constraint | **Corrected** — asset layout is the constraint; `Uint8Array` loading is the default. |
| "a few megabytes in total, loaded on demand" | D7: 6.51 MB raw / 1.17 MB gzip / 900 KB brotli for all nine languages | **Confirmed** with the actual figures. |
| — | D7: tint alone 508 ms at 10,000 lines on the main thread | **Added:** a Web Worker is required. |
| — | D3: offsets are already UTF-16; 24.9 % of `checker.ts` would render wrong under a byte-offset assumption | **Added:** UTF-16 is the internal currency, with a guard test. |
| — | D5: 95.64 % baseline → 99.04 % with 14 authored rules + 2 ambiguity rules | **Added:** the role set is validated against the TypeScript compiler API, with the target ≥ 98 %. |
| — | D4: `analyze()` is superlinear because of `source.slice(0, start).split("\n")` per outline site | **Added:** the outline needs a line index built once. |
| — | D3: `lib/markdown.mjs` mixes UTF-16 counts with UTF-8 byte counts | **Added:** byte coverage is the published metric and the library must be fixed. |
| — | D8: the v1 scope is 843 KB gzip against 1,213 KB for all eight, and the v1 Prettier subset is four plugins | **Added:** the payload and the plugin set are now stated for the scope that actually ships. |
| — | D8: the `estree` printer is required by TypeScript and JavaScript too, and there is no `tsx` parser | **Added:** Prettier formats TSX with the `typescript` parser and `jsx: true`. |
| — | D9: the implementation reproduces the published 80.24 % on the sample, but real files give 75.4 % and `checker.ts` 72.3 % | **Added:** every coverage figure names its sample, and both the sample figure and the real-file figure are pinned by tests. |

## Product decisions

The seven questions below were put to the product owner after the measurements above were complete. All seven are now **decided**, and the spec has been updated to match.

| # | question | decision | consequence in the spec |
|---|---|---|---|
| 1 | What is 「常见代码输出」? | **Source code only.** Program output (logs, stack traces, plain-text errors) is out of scope. | The Problem Statement now says the input is code; the log/stack-trace user story is replaced with a JSON-document story; program output is added to Out of Scope. A log file has no grammar in the matrix, and supporting it would mean a second product. [E-D8] |
| 2 | Which role set is visible? | **Folded, 17 roles / 16 palette colours.** | No change needed — the spec already specified this. The extended 25-role vocabulary stays measured and rejected; it is not in scope to implement. |
| 3 | Markdown in or out of v1? | **Out of v1, deferred to v2.** | Markdown's two-grammar split and its 31.58 % byte coverage are now recorded as v2 work with its cost stated, not as v1 scope. |
| 4 | Which languages ship? | **TypeScript, TSX/JSX, JavaScript and JSON.** | The Language support section is rewritten; CSS, HTML, Markdown and YAML are marked deferred, with their prototype validation and coverage figures retained. [E-D8] |
| 5 | Is the payload acceptable? | **Yes** — the v1 scope is 843 KB gzip for the whole tool, measured. | The payload figures are restated for v1: 5,192,525 raw / 843,134 gzip / 644,558 brotli. |
| 6 | Does v1 include the paid-domain question? | **No.** No custom domain, no analytics, no login, no backend. | No change needed — the spec already places all of these out of scope. GitHub Pages stays the deployment. |
| 7 | Palette, theme and bilingual copy? | **Dark, light and high-contrast palettes, plus a Chinese/English toggle.** | No change needed — the spec already specifies the three palettes and the bilingual interface. |

## Open questions

None outstanding. Every product decision this report raised has been made, and every measurement it produced is either quoted in the spec or recorded here as the basis for a decision.

Two follow-up questions belong to **v2**, not to v1, and are recorded so they are not lost:

1. **Should v2 add CSS, HTML, Markdown and YAML back?** The prototypes prove all four work. The open sub-question is Markdown's cost: a second 378,884-byte wasm for a 31.58 % byte coverage, against 69.83 % / 79.79 % / 71.69 % for the other three.
2. **Does v2 analyse program output?** It would be a separate product with its own parsers, rules and thresholds — not an extension of the seam.
