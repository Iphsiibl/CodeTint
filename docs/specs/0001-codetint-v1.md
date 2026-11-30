## Problem Statement

Developers constantly meet code they cannot read: a snippet an LLM produced, a JSON document from an API, a file someone dropped into a chat window. A normal editor gives them syntax highlighting, and syntax highlighting is decoration, not comprehension. What they actually need to know is which parts are definitions, which are calls, what the overall shape of the file is, and where the risky bits are. Finding that out today means reading line by line, or setting up a linter project, or asking a colleague.

The pain is worst for code you did not write and cannot run. The reader is not trying to edit it — they are trying to *understand* it, quickly, in a browser tab, without installing anything.

**The input is source code.** v1 analyses code in a programming language — TypeScript, TSX/JSX, JavaScript or JSON. It does not analyse program output: a log file, a stack trace or a plain-text error message has no grammar in this matrix, and pretending otherwise would mean building a second product with its own parsers, its own rules and its own thresholds. [E-D8]

## Solution

CodeTint is a single-page, client-only web tool. The user pastes code; CodeTint identifies the language, tints it by **semantic role** rather than by syntax class alone, and lays out the file's **structure outline** alongside it. On top of that it flags **code smells** — deep nesting, oversized functions, loose equality, `var`, empty catches, TODO comments — each pointing at the exact span that triggered it. Formatting is available as an explicit, on-demand action.

v1 reads TypeScript, TSX/JSX, JavaScript and JSON. Four languages, chosen so that the hard part — the semantic role taxonomy — can be finished and validated before the easy part — the same mechanism applied to more grammars — begins.

Everything runs in the browser. The source code never leaves the user's machine, so proprietary code can be formatted and shared without a backend.

The result is a tool for *reading* unfamiliar code, not for editing it. The three output channels — tint, outline and findings — are deliberately redundant: each carries information the others do not, so the tool stays useful for colour-blind users, for monochrome printing, and for screen readers.

Deployed at `https://iphsiibl.github.io/CodeTint/` via GitHub Pages.

## User Stories

1. As a developer, I want to paste code into a web page, so that I don't have to create a file or install anything.
2. As a developer, I want to drag a `.ts` file onto the page, so that I can analyse a file straight from my project.
3. As a developer, I want to paste a JSON document returned by an API, so that I can understand its shape before I use it.
4. As a developer, I want to paste several snippets separated by blank lines, so that I can process a batch at once.
5. As a developer, I want to clear the input area, so that I can start on the next snippet.
6. As a developer, I want to see the character and line count of my input, so that I know how big the snippet is.
7. As a developer, I want the input area to auto-indent on newline, so that what I paste is already tidy.
8. As a developer, I want to be certain the page never sends my code to a server, so that I can safely paste internal code.
9. As a developer, I want the language detected automatically after I paste, so that I don't pick it every time.
10. As a developer, I want to override the detected language by hand, so that I can continue when detection guesses wrong.
11. As a developer, I want to see how confident the detection is, so that I know whether to trust it.
12. As a developer, I want to see which language is currently in effect, so that I never misread a tint.
13. As a developer, I want my manual language choice to survive pasting new code, so that I don't re-select it constantly.
14. As a developer, I want my language choice remembered across visits, so that the tool opens the way I left it.
15. As a developer, I want a one-click format, so that indentation and blank lines are uniform.
16. As a developer, I want to compare the formatted result against the original side by side, so that I can see what changed.
17. As a developer, I want the original left untouched, so that I can always refer back to it.
18. As a developer, I want to know whether the source was already correctly formatted, so that I can decide whether formatting is worth applying.
19. As a developer, I want the reason for a formatting failure shown to me, so that I can fix it myself.
20. As a developer, I want to pick a formatting style (semicolons, indent width, quote style), so that the output matches my project's conventions.
21. As a developer, I want to copy the formatted result in one click, so that I can paste it straight back into my editor.
22. As a developer, I want function definitions and function calls to be different colours, so that I can see definition and use apart at a glance.
23. As a developer, I want type names in their own colour, so that interfaces separate from implementations.
24. As a developer, I want comments visually recessed, so that the main logic stands out.
25. As a developer, I want strings, numbers, booleans and null to be told apart, so that I find hard-coded values faster.
26. As a developer, I want imports and exports in their own colour, so that module boundaries are obvious.
27. As a developer, I want to see a segment's semantic role on hover, so that I never have to guess what a colour means.
28. As a developer, I want clicking a segment to highlight every occurrence of it, so that I can trace a variable or function through the file.
29. As a developer, I want a high-contrast, colour-blind-safe palette, so that I can still distinguish roles.
30. As a developer, I want colour to never be the only channel, so that the tool still works in monochrome.
31. As a developer, I want remap roles to colours myself, so that the palette matches my own theme.
32. As a developer, I want an outline of the file (imports → functions → classes → exports), so that I understand its shape immediately.
33. As a developer, I want to expand nested outline levels, so that I can see a class's members.
34. As a developer, I want clicking an outline entry to jump to that code, so that I can get there in one step.
35. As a developer, I want each outline entry to show its line count, so that I can spot the oversized parts.
36. As a developer, I want to filter the outline with a search box, so that I can navigate a large file.
37. As a developer, I want very long files to collapse the outline to its top level, so that the interface is not swamped.
38. As a developer, I want to copy the outline on its own, so that I can paste it into documentation.
39. As a developer, I want deeply nested code flagged, so that I find the hard-to-read control flow.
40. As a developer, I want over-long lines flagged, so that I know what to split up.
41. As a developer, I want over-long functions flagged, so that I know what to break up.
42. As a developer, I want `==` instead of `===` flagged, so that I catch latent bugs.
43. As a developer, I want `var` flagged, so that I can move to `const`/`let`.
44. As a developer, I want TODO/FIXME/HACK comments flagged, so that I know where the leftovers are.
45. As a developer, I want empty catch blocks flagged, so that I see swallowed errors.
46. As a developer, I want clicking a finding to jump to the offending code, so that I can fix it immediately.
47. As a developer, I want to filter findings by severity, so that I tackle the most serious first.
48. As a developer, I want to copy the tinted output as HTML, so that the colours survive into my notes or issue tracker.
49. As a developer, I want to download the formatted file, so that I can replace the original directly.
50. As a developer, I want to generate a share link, so that a colleague opens exactly what I saw.
51. As a developer, I want the share link to carry no server round-trip, so that even sensitive code can be shared.
52. As a developer, I want to be told when a snippet is too large for a share link, so that it never fails silently.
53. As a developer, I want my palette choice encoded into the share link, so that a colleague sees the same colours.
54. As a learner, I want to turn an example snippet into a link, so that I can send the example to a classmate.
55. As a technical writer, I want to paste tinted code into an article, so that my readers can follow it.
56. As a developer, I want to switch between dark and light themes, so that it matches my editor environment.
57. As a keyboard user, I want shortcuts for format, copy and theme toggle, so that I can work without the mouse.
58. As a developer, I want the tool to work in a narrow window, so that I can use it in a split editor pane.
59. As a screen-reader user, I want to reach a plain-text version of the code, so that I don't depend on visuals.
60. As a developer, I want to see when a grammar is still loading, so that I don't think the page has frozen.
61. As a developer, I want to see how long processing took, so that I know what makes a large file slow.
62. As a developer, I want to be told when a very large paste triggers degraded behaviour, so that the result is never silently wrong.
63. As a developer, I want the tool to work offline after the first load, so that I can use it on a plane.
64. As a developer, I want the interface available in Chinese and English, so that everyone on the team can use it.

## Implementation Decisions

### Platform and shape

- **Client-only static site.** No backend, no accounts, no database, no analytics, no telemetry. The built site is a folder of static files served by GitHub Pages. This is what makes "your code never leaves the device" a guarantee rather than a promise, and it is why the whole language matrix can be shipped without a server bill.
- **Stack: Vite + React + TypeScript.** React is used only for the interface shell; all logic lives outside components. The styling is plain CSS, with the palette values exposed as CSS custom properties so that theming is a single attribute change rather than a re-render. The original spec named Tailwind CSS here. The implementation shipped plain CSS instead: the palette-as-custom-properties mechanism the requirement was about is implemented and tested either way, and the framework itself buys the product nothing. The choice is recorded rather than quietly dropped.
- **Deployment: GitHub Actions builds and publishes to GitHub Pages** on every push to the default branch, using the official Pages deployment actions with the build artefact directory set to Vite's output. The repository's Pages source must be set to *GitHub Actions*. Site base path is the repository name, so the live URL is `https://iphsiibl.github.io/CodeTint/`.
- **Analysis runs in a Web Worker.** This is not an optimisation preference, it is a measured requirement: the tint pipeline alone costs 52.2 ms for a 1,000-line file and 508.3 ms for a 10,000-line file on the main thread, on top of 490.8 ms of formatting, and a cold first paste costs 753.9 ms at 1,000 lines. Without a Worker the page visibly freezes. [E-D7]
- **Offline capability.** The wasm grammars and the Prettier plugin bundle are large enough that they are cached explicitly: the page puts them into the Cache API directly (`caches.open(...).addAll([...])`), which needs no service worker at all. A service worker is added only so that the *app shell* (HTML/JS) still loads when the user navigates to the URL while offline, and so that the fetch strategy is cache-first. [E-D7]
- **Asset layout is a hard constraint, MIME is not.** GitHub Pages serves `.wasm` as `application/wasm` (verified on three live Pages sites), and web-tree-sitter's own `instantiateStreaming` falls back to `ArrayBuffer` when the MIME type is wrong — so MIME alone would not break the site. What does constrain us is that the core `web-tree-sitter.wasm` must be emitted **next to the JS module** (it is resolved as `new URL("web-tree-sitter.wasm", import.meta.url)`), and every grammar wasm must be a reachable static file. Grammars are therefore fetched by the loader and handed to the binding as a `Uint8Array`, which skips the network and the MIME check entirely and still works. [E-D7]

### The core seam

- **One pure, browser-independent function is the seam.** Everything the tool knows how to do lives behind a single entry point:

  ```
  analyze(source: string, language: LanguageId, grammar: LoadedGrammar) => AnalysisResult
  ```

  The grammar is an **input**, not something the seam looks up: the loaded grammar — the parser, the compiled query and the predicate audit — is handed in, so the function reads no ambient state and performs no I/O. The original spec put an `AnalyzeOptions` bag here; it carries the analysis switches and the size budget, and it is empty until the size budget lands with the degradation work (issue #11), so the options bag is not in the signature yet and the grammar takes its place. `AnalysisResult` carries the analysed text, the segment list, the outline, the findings and the diagnostics.

- **The function is pure and total.** Same inputs give the same outputs; it performs no I/O, touches no DOM and reads no ambient state. That makes the whole feature testable without a browser and keeps the React layer a thin adapter that calls `analyze` and renders the result.
- **Formatting is a separate, explicit step, not a precondition of analysis.** The original spec made "format precedes parse" unconditional. Measurement says that is the wrong trade: formatting a 10,000-line file costs 490.8 ms and parses the source a **second** time (once with Prettier's TypeScript parser, once with tree-sitter), and it changes nothing structural — the function count is identical in 701 of 701 real files, the outline is identical in every file, and only one parse-error file is fixed. Format-first is 2.02× the cost of never formatting at 10,000 lines. The seam therefore analyses exactly the text it is given, and the interface re-runs `analyze` against the formatted text when the user asks for formatting, so the offsets always refer to the text on screen. [E-D4]
- **Offsets are UTF-16 code units, and there is no conversion.** web-tree-sitter 0.27.2 already reports `node.startIndex` / `node.endIndex` as UTF-16 code-unit offsets — the same space as JavaScript strings, the DOM and the TypeScript compiler API. `source.slice(node.startIndex, node.endIndex) === node.text` held for **every** leaf measured: 0 mismatches over 4,988 synthetic CJK/emoji/combining leaves, 4,988 ASCII leaves, 353,418 leaves of `checker.ts` and 165 astral-identifier leaves; and the TypeScript compiler API agreed on 8 samples × 500 identifiers with 100 % exact match. The whole-file census shows what the alternative would cost: under a byte-offset assumption 30,435 of `checker.ts`'s 122,241 identifiers (**24.9 %**) would render on the wrong characters, 40 of 40 in the astral-identifier file, and 995 of 997 in a synthetic CJK file — silently, and only on non-ASCII input. The seam's currency is therefore UTF-16 throughout, with a guard test that `source.slice(seg.start, seg.end)` reproduces the source on a non-ASCII fixture. [E-D3]
- **AnalysisResult shape.** `text` (the analysed text), `segments` (tiling of that text, each with a `SemanticRole`, a nesting depth and a set of flags), `outline` (a tree of `OutlineNode`s), `findings` (a flat list, each with rule, severity and source span), `diagnostics` (non-fatal problems), and `stats` (what the analysis measured: the byte coverage, the leaf counts and the role counts). The members arrive with the tickets that produce them — the tint ships first, the outline with issue #3, the findings with #4, the formatted text with #5 and the diagnostics with #11 — so the shape grows rather than being replaced.

### Semantic roles

- **A closed set of 17 semantic roles**, not a per-language ad-hoc palette: definition, call, type-reference, import, export, keyword, operator, punctuation, property, variable, parameter, string, number, boolean, null, comment, unknown.
- **Roles are assigned by context-matching queries over the syntax tree, not by node-type lookup tables.** The mechanism the original spec proposed — "per-grammar lookup tables that map a grammar's node types onto roles" — is refuted: the node type `identifier` is reached under **18 different parent types** and receives **two different capture names** depending on which parent it sits under, and `type_identifier` under 20. A node's role depends on its parent and its field, so a type→role table cannot exist. [E-D1]
- **The query stack is a community query set plus our own authored rules.** The grammars' bundled queries are not usable on their own: TypeScript's own `highlights.scm` is 515 bytes and yields 6.90 % leaf coverage and **0 % role coverage** (6.91 % / 2.59 % with the bundled locals and tags). The nvim-treesitter set reaches **98.76 %** leaf coverage and the Helix set 98.68 %. The community sets are therefore a **dependency**, vendored into the repository and versioned with it. [E-D1]
- **Captures map to roles through a tiered table.** When several captures land on the same node, the highest tier wins: 92 import/export · 90 definition · 89–86 local definitions · 85 call · 84 class reference · 83 type · 82 type.builtin · 80 parameter · 74 function/method · 70 member/property · 62 constant · 60 constant.builtin · 55 variable · 54 local reference · 52–50 comment/lexical · 40 none. Markup captures are folded onto the same 17 roles, which keeps the palette at 16 colours while lifting aggregate coloured coverage from 99.75 % to 99.94 % (HTML from 23.53 % to 97.06 %). An extended 25-role vocabulary was measured and rejected for v1: it reaches exactly the same coverage and buys precision the product does not need. [E-D1, E-D2]
- **Two channels, two query stacks, never merged.** The *tint* channel paints leaf roles; the *outline* channel captures definition sites. They are separate because the grammar's `tags.scm` captures the **parent** of a name — `(function_signature name: (identifier) @name) @definition.function` — so merging it into the tint stack would paint an entire function body as one role. [E-D1]
- **A query rewrite step runs at load time.** The community sets are not directly loadable: `#lua-match?` compiles with no error and behaves as a **silent no-op** (always true), and nvim's three-argument `#set!` form **fails at query construction** (`Wrong number of arguments to \`#set!\` predicate. Expected 1 or 2. Got 3.`). The loader strips `#set!` groups and rewrites `#lua-match?` into an equivalent `#match?` regex, and emits a predicate audit with every load. [E-D1]
- **The role set is validated against an external oracle, and the target is stated: ≥ 98 % token-level agreement with the TypeScript compiler API**, measured on real files (93 files, 86,283 matched tokens, `ts.createSourceFile` as the reference). The prototype reaches **99.04 %** agreement with 33 hard disagreements (0.04 %) and F1 ≥ 0.97 on every role, from a 95.64 % baseline. The shipped implementation is measured by the same oracle over a 40-file slice of the same corpus and reaches **98.95 % strict agreement** (alternates not counted) with 32 hard disagreements (0.08 %) and **no boundary mismatches**. Every authored rule exists because it fixed a measured disagreement, and each one is annotated with the count it removes. [E-D5]
- **Two contested semantics are decided, because they are product choices the measurement cannot settle.** A **type parameter is a `definition`** (it introduces a named entity), and a **capitalised JSX tag is a `class reference`** (it names a component, not a value). [E-D5]
- **Two role definitions are stated plainly, because they explain the role set's shape.** A `definition` is the **name of a named entity** — function, class, interface, type alias, enum, method, property, module, type parameter; a plain variable binding is a `variable`, not a `definition`. [E-D5]
- **Segments tile the output exactly.** Adjacent segments with the same role are merged; no gaps and no overlaps, so the renderer never has to reason about partial coverage. Verified over all eight grammars the prototypes covered: `allSegmentsTileAndRoundTrip = true`. [E-D2]
- **Coverage is published in bytes, not leaves.** Leaf coverage overstates what the user sees, because leaves exclude whitespace and, in markup, prose. The measured byte coverage of the four v1 languages is TypeScript 80.24 %, TSX/JSX 69.87 %, JavaScript 76.44 %, JSON 81.67 %; the deferred four measure CSS 69.83 %, HTML 79.79 %, YAML 71.69 % and Markdown 31.58 %. Every residual unknown in every language is accounted for — either an upstream `@none` marker or a markup vocabulary gap the folded vocabulary closes — so no language has an unexplained gap. [E-D2]
- **The coverage figures name their sample, because they differ by sample.** The numbers above are the prototypes' own samples: TypeScript's 80.24 % is the coverage of a dense twenty-line snippet, and the shipped implementation reproduces it exactly (425 units, 80.24 %, 152 segments). On **real** source the same model covers less, because real code is mostly whitespace and indentation that no leaf covers: **75.4 %** across a 40-file sample of the TypeScript compiler's own source and **72.3 %** of `checker.ts`. The gap between the two figures is whitespace, not missing roles — every token is coloured and the segments still tile the text exactly. Both figures are pinned by tests, so neither can drift unnoticed. [E-D2]

### Structure outline

- **The outline is derived from the syntax tree**, not from heuristics on text. It contains imports, exports, functions, classes, types, interfaces, enums and top-level constants, nested to reflect actual containment.
- **Outline rules are authored per language**, because the grammar `tags.scm` conventions differ from the tint channel's and cover only part of the tree. After authoring rules for every language the prototypes covered, **no language is outline-less**: TypeScript 1,342 captures (grammar `tags.scm` 546 + authored 796), TSX 12, JavaScript 8, JSON 8, CSS 9, HTML 11, Markdown 6, YAML 8. The four v1 languages are TypeScript, TSX, JavaScript and JSON. [E-D2]
- **Each outline node carries a source span and a line count**, so the interface can show size and can scroll to the entry.
- **Line numbers come from a line index built once per file, not from a per-site slice.** Deriving a line number with `source.slice(0, start).split("\n").length` at every site is O(file size × outline sites) and made the prototype's end-to-end `analyze()` superlinear — 65.4 ms at 1,000 lines but 10,373 ms at 53,767 lines, 192.9 ms per 1,000 lines at the top end against 65.4 at the bottom. This is a requirement of the implementation, not an optimisation. [E-D4]

### Findings (code smells)

- **Findings are produced by rules evaluated over the syntax tree**, not by regular expressions over the source. The measurement is decisive: on the same corpus, regex over-matches `var` 1,237 times against the tree's 459, console statements 530 against 213, and TODO markers 1,025 against 535. The tree is the correct detector and it is what makes the thresholds below work. [E-D6]
- **v1 covers nine rules, with thresholds calibrated against 1,882 real non-`.d.ts` files (32.4 MB, 845,084 lines).** The measured file-level trip rate of each threshold is part of the specification:

  | rule | threshold | fires on | severity |
  |---|---|---|---|
  | `deep-nesting` | ≥ 4 levels | 10.41 % of files | warning |
  | `long-line` | > 120 characters | 33.74 % of files | info |
  | `long-function` | > 150 lines | 29.17 % of files | info |
  | `long-parameter-list` | > 6 parameters | 4.14 % of files | warning |
  | `loose-equality` (`==` / `!=`) | any | 3.51 % of files | warning |
  | `console-statement` | any | 4.99 % of files | warning |
  | `todo-comment` (TODO / FIXME / HACK) | any | 8.13 % of files | info |
  | `empty-catch` | any | 1.70 % of files | concern |
  | `var-declaration` | any | 0.80 % of files | concern |

  Three thresholds changed from the original spec because the originals were noise: `long-line` 100 → 120 (it fired on 49.15 % of files at 100), `long-function` 40 → 150 (at 40 it fired on 55.26 % of files — more than half of all real files), `long-parameter-list` 5 → 6 (6.85 % → 4.14 %). [E-D6]
- **`deep-nesting` keeps its threshold but changes its detection method.** Tree-sitter parses `else if` as `if_statement -> else_clause -> if_statement`, so a naive depth counter charges an `else if` one extra level; 24.56 % of the constructs flagged at depth 4 are `else if` continuations, not genuine nesting. Counting an `else if` at its parent branch's level moves the rule from 12.54 % to 10.41 % of files and 3,127 to 2,066 findings, and the observed maximum depth from 15 to 9. [E-D6]
- **The severity tiering rule is explicit**: `concern` = fires on under 2 % of files and is near-always a real problem; `warning` = fires on under 15 % and is actionable; `info` = advisory, style-only, or fires on a large share of files. [E-D6]
- **The noise budget is a specification, not an aspiration.** At these thresholds the median real file carries **one** finding and **46.23 %** of files carry none; at the original thresholds the median was three and only 28.16 % of files carried none, with 10,951 findings in the worst file. The distribution is heavily right-skewed (mean 12.84 against a median of 1), so the panel caps the list it renders. The TODO/FIXME/HACK rule is a marker detector rather than a smell detector and is reported separately, so it does not dilute the smell rules' false-positive rate. [E-D6]
- **Each rule declares a severity** — `info`, `warning` or `concern` — and each finding carries an explanatory message, so the finding list reads as advice rather than as red squiggles.
- **Findings are advisory, never blocking.** The tool explains; it does not rewrite the user's code.

### Language support

- **v1 ships four grammars: TypeScript, TSX (which also parses JSX — there is no separate JSX wasm), JavaScript and JSON.** The scope was deliberately narrowed from the eight grammars the prototypes validated. The reason is a measurement, not a preference: the four-language set is 69.5 % of the eight-language payload, and the role taxonomy — the part that is genuinely hard — is already validated at 99.04 % agreement against the TypeScript compiler API on TypeScript and TSX code. The remaining grammars are the same mechanism applied to different grammars, and they can follow in v2 without changing a decision in this spec. [E-D8]
- **CSS, HTML, Markdown and YAML are deferred to v2**, not dropped. The prototypes already prove all four work: CSS 128,668 bytes raw, HTML 18,385, YAML 189,197, Markdown 388,363, with byte coverage of 69.83 %, 79.79 %, 71.69 % and 31.58 % respectively. The v2 work is to add their grammars, their authored outline rules and their Prettier plugins, none of which changes the seam. [E-D2, E-D8]
- **Markdown's cost is why it waits.** It needs two wasm files, because the Rust rewrite splits markdown into a block grammar and an inline grammar and the block grammar exposes `inline` as an opaque node — so bold, italic, code spans and link structure are invisible to it. The community markdown query set is block-only; the inline half comes from Helix. The two-pass raises markdown's byte coverage from 17.20 % to 32.53 %, at the cost of a second 378,884-byte (63,933 gzip) download, and 31.58 % is still the worst coverage of the eight. No single-grammar markdown wasm exists. [E-D2]
- **The YAML and Markdown grammars will have to be vendored, not installed.** `tree-sitter-markdown@0.7.1` and `tree-sitter-yaml@0.5.0` are Rust rewrites that ship neither wasm nor queries, so the wasm files come from the upstream GitHub release assets (`tree-sitter-grammars/tree-sitter-markdown` v0.5.4 and `tree-sitter-grammars/tree-sitter-yaml` v0.7.2) and are committed to the repository. All three load cleanly under web-tree-sitter 0.27.2. The `tree-sitter-wasms` npm package is unusable — its wasm carries the old emscripten `linking` section instead of `dylink.0`, which the binding rejects. The four v1 grammars need no such step: they all ship a wasm in their npm package. [E-D2]
- **Grammars are loaded lazily, per language, on demand** and cached for the session. The initial page load carries no grammar payload; the first paste of a given language pulls only that language's grammar. Loading all eight over HTTP with the correct MIME type costs 39.5 ms sequentially or 33 ms in parallel; the four v1 grammars are cheaper still. [E-D2, E-D7]
- **Language detection** scores the candidate grammars against the source and returns the best match with a confidence value. It always runs before analysis and is always overridable.
- **Unsupported or unparseable input degrades rather than fails.** If no grammar matches — including program output, which is out of scope by decision — the tool falls back to a coarse lexer-based tint and skips formatting, reporting the reason as a diagnostic.
- **The payload is published, so the "loaded on demand" claim is checkable.** Measured from the files that would actually ship: the four v1 grammar files are 3,276,853 bytes raw / 334,573 gzip / 232,043 brotli; the twelve query files they need are 22,773 / 6,508 / 5,479; the tree-sitter binding is 155,405 / 31,870 / 26,799 for the JS and 210,688 / 83,493 / 68,118 for its wasm; the Prettier subset for these languages is 1,526,806 / 386,690 / 312,119. **The whole tool is 5,192,525 bytes raw / 843,134 gzip / 644,558 brotli.** The full eight-language set would be 6,703,663 / 1,213,346 / 935,491, plus Markdown's inline pass at 378,884 / 63,933 / 42,204. [E-D7, E-D8]

### Formatting

- **Prettier runs in the browser using its standalone build with four explicit plugins for v1** — `standalone`, `estree`, `babel` and `typescript` — covering TypeScript, TSX, JavaScript and JSON. The original spec's "built-in parsers only — no third-party plugins" is refuted: the browser build fails without them with `Couldn't resolve parser "typescript". Plugins must be explicitly added to the standalone bundle.`, and **the `estree` printer is required by every language**, not only by JSON — without it TypeScript and JavaScript fail with `Couldn't find plugin for AST format "estree". Plugins must be explicitly added to the standalone bundle.` The minimal sets are: `standalone + estree + typescript` for TypeScript and TSX, `standalone + estree + babel` for JavaScript and JSON, and the union of both for the whole v1 set. [E-D4, E-D8]
- **v2 adds `postcss`, `html`, `markdown` and `yaml`** to the same plugin list, which takes it to 2,303,906 bytes raw / 627,428 gzip / 509,687 brotli. [E-D8]
- **Formatting style is user-configurable** (semicolons, single vs double quotes, tab width, print width, trailing commas, tab indentation, bracket spacing, arrow parenthesis) with sensible defaults, and the configuration is applied to the result. The option set moves the cost of a 10,000-line format by at most 21 % (`printWidth 120` is 0.793× the default), so no option needs to be excluded for performance. [E-D4]
- **Formatting is an explicit user action, and its cost is known.** A 10,000-line TypeScript file formats in about 491 ms warm; the median real file (124 lines) in 9.1 ms, and the 100 files nearest the median in a median of 8.5 ms. Prettier is **not** superlinear — its cost per line *falls* by a factor of 0.41 across a 50× size increase. [E-D4]
- **A "already formatted" check** compares the formatted output to the input and reports whether formatting was a no-op, so the user is not asked to reformat code that is already clean.
- **A formatting failure is a diagnostic, not an exception**, and the analysis still runs on the original text.

### Sharing and privacy

- **Share links encode the source in the URL fragment**, compressed with the platform's own compression API and base64url-encoded. The fragment is never sent to a server, so a share link is both private and free of infrastructure.
- **The palette choice is encoded alongside the source** when the user asks for it, so a shared link reproduces the exact view.
- **Oversized snippets are refused a share link with an explicit message** rather than producing a link that silently fails to open.
- **A plain-text fallback** is always reachable, for screen readers and for monochrome printing.

### Interface

- **Three redundant channels, one per information type**: tint carries semantics, the outline carries structure, the findings list carries problems. The findings list and the outline are text, so nothing is communicated by colour alone.
- **Palettes** ship as dark, light and high-contrast sets, over the 17-role folded vocabulary (16 palette entries). The high-contrast set is designed to remain distinguishable under the common forms of colour vision deficiency.
- **Every palette colour reaches the WCAG 2 AA contrast ratio of 4.5:1 against the surface it is drawn on**, and the surface follows the palette: a light palette is drawn on a light surface, a dark palette on a dark one. The constraint is measured, not assumed — the first dark palette failed at 2.7:1 on the comment colour, which an automated accessibility check on the rendered page found. [E-D2]
- **Hover reveals a segment's semantic role** by name, so the palette can be learned and remapped.
- **Clicking a segment highlights all its occurrences**, giving a light-weight way to trace a name through the file.
- **The interface is bilingual (Chinese and English)** with a single runtime toggle, defaulting to the browser's language.
- **Every asynchronous step reports its state.** Grammar loading and analysis both surface a spinner and a timing figure, so a slow run is legible rather than mysterious.
- **Large inputs degrade explicitly.** Beyond a size threshold, formatting is skipped and findings are limited, and the interface says so.

## Testing Decisions

- **A good test asserts external behaviour only.** Tests state what a reader of the code would observe — the formatted text, the roles of the segments, the shape of the outline, which findings fire and where — and never reach into the parser, the internals of the role tables, or the component tree. A test that would break if the implementation were rewritten while the output stayed identical is a bad test.
- **The single seam is the pure `analyze` function.** It has no DOM dependency, so the entire feature — tinting, outline and findings — is tested directly, in a plain Node test environment, with no browser in the loop.
- **Tests are table-driven over fixtures.** Each supported language has a fixture file of realistic, slightly messy code. Each fixture carries an expected-output file describing the roles per annotated span, the expected outline and the expected findings. The fixtures are written once and reused by the end-to-end test.
- **The seam tests cover, at minimum:** that the segments tile the output exactly, with no gap, no overlap and no inverted span, for every language v1 ships; that `source.slice(seg.start, seg.end)` reproduces the source for a non-ASCII fixture (the UTF-16 guard); that specific known spans receive specific roles (a function declaration is a definition, its call sites are calls, a type annotation is a type); that the outline lists the expected top-level and nested entries with their line counts; that each rule fires on a fixture built for it and does not fire on a clean fixture; that a formatting failure produces a diagnostic rather than an exception; that a language with no matching grammar degrades to the fallback path.
- **The role set has a standing accuracy test, not just fixtures.** The role mapping is measured against the TypeScript compiler API as an external oracle over real files, and the acceptance threshold is **≥ 98 % token-level agreement** with **0 boundary mismatches**. The agreement is counted **strictly** — a token whose role differs from the oracle's, even where the oracle offers an alternative reading, counts against the total — and a segment boundary may never fall inside an oracle token. Each authored rule is annotated with the disagreement count it removes, so the annotation and the measurement cannot drift apart. The test skips, rather than fails, when the corpus is absent. [E-D5]
- **The coverage figure has a standing test on real files as well as on the fixture.** The end-to-end test asserts the published sample figure (80.24 %) and a corpus test asserts the real-file figure (75.4 % over 40 files, with a floor of 73 %), so neither number can move without a test noticing.
- **The finding rules have a standing accuracy test against the corpus.** The file-level trip rates in the table above are the acceptance criteria: a rule that fires on materially more or materially fewer files than it is specified to has regressed. The rules are measured over a real corpus, not over synthetic fixtures. [E-D6]
- **One browser-level end-to-end test covers the whole path.** It pastes a snippet, waits for the result, and asserts that the tinted spans carry the expected classes, that clicking an outline entry scrolls to the right place, and that the copy button puts the text on the clipboard. This is the only test that runs a browser; it exists because the wiring between the seam and the screen is the one thing unit tests cannot cover.
- **No prior art exists in the repository** — it is empty of code — so the fixtures deliberately mirror Prettier's own snapshot-fixture style, and the end-to-end test follows the standard paste → assert → done shape.
- **Accessibility is asserted, not assumed.** The end-to-end suite checks that the plain-text fallback is reachable and that the rendered interface carries no colour-only information, using an automated accessibility check on the result panel.

## Out of Scope

- Any backend, server-side processing, account system, database or history.
- **Analysing program output** — log files, stack traces, plain-text error messages. v1 analyses source code only. [E-D8]
- Storing, syncing or serving user code from anywhere. The tool is client-only by design.
- AI or model-based analysis. Every result is deterministic and derived from the syntax tree.
- Editing the code in place. CodeTint is a reader: it formats a copy, it does not maintain a live editing session.
- A plugin or theme marketplace, and a visual theme editor beyond choosing a palette and remapping roles.
- Language support beyond the four v1 grammars (TypeScript, TSX/JSX, JavaScript, JSON). CSS, HTML, Markdown and YAML are **deferred to v2, not cancelled** — the prototypes already validate them. Python, Go and Rust are deliberately deferred.
- Real-time collaboration, comments, sharing workspaces, or any multi-user surface.
- Native mobile applications, and mobile-specific layouts beyond a responsive single-column fallback.
- Embedding the tool inside GitHub, an IDE, a CMS or any third-party product as a component.
- Performance work on inputs larger than the documented size budget, beyond the explicit degradation described above.
- A CLI or an npm-published package for the analysis core. The seam is an implementation detail of the site, not a public API.

## Further Notes

- **Every technical claim in this spec is backed by a measurement.** The evidence report — [`docs/specs/0001-codetint-v1-evidence.md`](https://github.com/Iphsiibl/CodeTint/blob/main/docs/specs/0001-codetint-v1-evidence.md) — records, for each decision, how the prototype ran, the raw numbers, the conclusion and what it changes here. The prototypes are runnable in `prototypes/` and the report names the exact script and output file for each number. `[E-Dn]` markers above point at the corresponding section of that report.
- **The seven product decisions this spec rests on were made by the product owner** after the evidence report was complete, and are recorded there under "Product decisions": source code only (not program output), the folded 17-role vocabulary, Markdown deferred to v2, four shipped languages, the payload acceptable at 843 KB gzip, no paid domain / analytics / login, and dark + light + high-contrast palettes with a Chinese/English toggle. Everything else in this spec is a measurement.
- **The whole language matrix ships as static assets.** The four v1 grammars, their twelve query files, the tree-sitter binding and the Prettier subset are 5,192,525 bytes raw / **843,134 gzip** / 644,558 brotli in total, fetched only when the language is actually used, so GitHub Pages hosting is not a constraint. This answers the question of whether the full web-stack language set can be deployed to GitHub: yes, because the deployed artefact is a static site and the per-language payload is fetched on demand. The complete eight-language set would be 6,703,663 / 1,213,346 / 935,491. [E-D7, E-D8]
- **The scope of the semantic role set is the heart of the product.** A tool that only does Prettier plus a stock highlighter is a worse version of an editor's "format document" button. The value sits in the role taxonomy, the outline and the findings, and each of those three is a separate seam of the implementation.
- **Colour is a channel, not a language.** Because the roles have names, the palette is a presentation choice the user can override, and the same role can be rendered differently without changing what the tool knows.
- **Every feature decision here keeps the source on the device.** Any future feature that would require sending code to a server is a change of the product's promise, not just an addition, and should be treated as such.
- **The next step after this spec is implementation.** The `analyze` seam is small enough to build and test before any interface work begins, which is the recommended order.
- **A rough word on effort:** the seam, the vendored community query sets and the authored per-language rules are the bulk of the work; the interface is conventional React. Splitting the implementation into a first slice (tint for one language, driven entirely from tests) before the full matrix would de-risk the role taxonomy early.
