# CodeTint prototypes

These are the measurements behind [`docs/specs/0001-codetint-v1-evidence.md`](../docs/specs/0001-codetint-v1-evidence.md).
Each script answers one numbered question (D1–D8) and writes a machine-readable
artefact to `out/`. The evidence report cites those artefacts by name; nothing in
the report is asserted without a file that produced it.

Nothing here ships. The site is built from the spec, not from this directory.

## Setup

```sh
cd prototypes
npm install --ignore-scripts   # --ignore-scripts: no native build step is needed
```

`--ignore-scripts` matters: the tree-sitter packages ship prebuilt wasm, and
skipping install scripts avoids compiling anything native.

## What has to be fetched

Three things are downloaded rather than committed. All three are reproducible.

| Thing | How it is obtained | Size |
| --- | --- | --- |
| Community query files | `node fetch-queries.mjs` — pulls from nvim-treesitter and Helix; `queries/manifest.json` records every source URL and byte count | ~30 KB |
| Vendored grammar wasm | `node d2b-language-matrix.mjs` — pulls the release assets for `tree-sitter-grammars/tree-sitter-markdown@v0.5.4` and `tree-sitter-grammars/tree-sitter-yaml@v0.7.2` | ~1 MB |
| Real-world corpora | see below | ~60 MB |

The corpora are real repositories, used to calibrate thresholds and to validate
the role model against the TypeScript compiler API:

| Corpus | Repository | Extracted to |
| --- | --- | --- |
| `typescript.tar.gz` | `microsoft/TypeScript` (v5.9.2) | `corpus/ts/TypeScript-5.9.2/` |
| `query.tar.gz` | `TanStack/query` (main) | `corpus/tsx/query-main/` |
| `vue.tar.gz` | `vuejs/core` (main) | `corpus/vue/` |
| `svelte.tar.gz` | `sveltejs/svelte` (main) | `corpus/svelte/` |
| `express.tar.gz` | `expressjs/express` (main) | `corpus/js/express/` |
| `axios.tar.gz` | `axios/axios` (main) | `corpus/js/axios/` |

The JavaScript corpora are real Node projects, so the JavaScript rules are
measured against CommonJS modules with mixins and prototypes in them, not
against toy files.

The archives are the repositories' own GitHub tarballs
(`https://github.com/<owner>/<repo>/archive/refs/heads/main.tar.gz`, and the
release tag for the pinned TypeScript version); they are not committed, because
they are large and freely re-downloadable.

Extract each archive so that `corpus/ts/TypeScript-5.9.2/src/compiler/checker.ts`
exists — several scripts assume that exact path.

## Running the questions

Run them from inside `prototypes/`; paths in the scripts are relative to it.

```sh
node d2b-language-matrix.mjs   # also fetches the vendored wasm — run this first
node d8-v1-scope.mjs           # payload of the shipped scope + minimal Prettier plugins
```

| Script | Question | Artefact |
| --- | --- | --- |
| `d1-role-mechanism.mjs` | can a node type decide a role on its own? | `out/d1-role-mechanism.json` |
| `d1b-query-sets.mjs` | which query set actually covers the code? | `out/d1b-query-sets.json` |
| `d1c-predicate-support.mjs` | which tree-sitter predicates does the browser binding honour? | `out/d1c-predicate-support.json` |
| `d1e-directive-compat.mjs` | do community query directives survive the browser binding? | — |
| `d1g-architecture.mjs` | one query stack, or two channels? | `out/d1g-architecture.json` |
| `d2b-language-matrix.mjs` | which grammars exist and what do they weigh? | `out/d2b-language-matrix.json` |
| `d2i-markdown-twopass.json` | does markdown need a second grammar? | `out/d2i-markdown-twopass.json` |
| `d2j-byte-coverage.mjs` | how much of the user's text do we actually colour? | `out/d2j-byte-coverage.json` |
| `d2l-outline-coverage.mjs` | does every language produce an outline? | `out/d2l-outline-coverage.json` |
| `d2m-seam.mjs` | does the `analyze` seam hold its invariants? | `out/d2m-seam.json` |
| `d3-offsets.mjs` | are tree-sitter offsets bytes or UTF-16 units? | `out/d3-offsets.md` |
| `d4-d7-costs.mjs` | what does formatting cost, and does it work in a browser? | `out/d4-d7-costs.md` |
| `d5-oracle.mjs` | does the role model agree with the TypeScript compiler API? | `out/d5-oracle.json` |
| `d5p7-js-oracle.mjs` | does the JavaScript stack agree with the compiler API on real `.js` files? | `out/d5p7-js-oracle.json` |
| `d6-thresholds.mjs` | what should the smell thresholds be? | `out/d6-thresholds.md` |
| `d8-v1-scope.mjs` | what does the shipped scope actually cost? | `out/d8-v1-scope.json` |

The `d*-probe*.mjs` and `d5p*.mjs` and `dbg-*.mjs` scripts are one-off diagnostics
that narrowed down a cause. They are kept because the evidence report's reasoning
depends on them, but they are not part of the reproduction path. The JavaScript
ones that are kept each back a decision that is written down in the query files:
`dbg-js-stack.mjs` shows which TypeScript rules fail to compile against the
JavaScript grammar (hence separate authored files), `dbg-js-jsx.mjs` shows the
JSX queries compile against it (hence they are in the JavaScript stack), and
`dbg-ts-comparison.mjs` shows where the two stacks agree on the same construct.

## Layout

- `lib/` — the reusable pieces: `roles.mjs` (the capture → role table and the
  segment painter), `pipeline.mjs` (grammar registry and the `analyze` seam),
  `markdown.mjs` (the two-pass markdown path), `rewrite.mjs` (the query rewrite
  the browser binding needs), `harness.mjs` (measurement helpers).
- `queries/nvim/`, `queries/helix/` — vendored community query files.
- `queries/authored/` — the role and outline rules this project owns.
- `vendor/` — grammar wasm not published to npm (downloaded, see above).

## Provenance and licensing

The community query files under `queries/nvim/` come from
[nvim-treesitter](https://github.com/nvim-treesitter/nvim-treesitter) (MIT) and
those under `queries/helix/` from
[Helix](https://github.com/helix-editor/helix) (MPL-2.0), whose own manifest
credits nvim-treesitter for the markdown inline queries. Both are used as
upstream query sources and are not modified — except by the load-time rewrite in
`lib/rewrite.mjs`, which never touches the files on disk.

The vendored wasm files are release artefacts of `tree-sitter-grammars/*` (MIT)
and `tree-sitter-yaml` (MIT), pinned to the versions listed above.

### The Python query sets ship with the product

The Python language's community query set is Helix's, and it is the one set
under `queries/helix/` that the site itself serves: `queries/helix/python__highlights.scm`
and `queries/helix/python__locals.scm` are the two files the Python tint stack
loads, and they are fetched on demand like every other runtime asset.

They are vendored here, byte for byte, from

| file | upstream | bytes | SHA-256 |
|---|---|---|---|
| `queries/helix/python__highlights.scm` | `helix-editor/helix` → `runtime/queries/python/highlights.scm` | 7,178 | `409de5d66392c8a45dc6ea6e796680a9a7574c40cdbb4028b3ff131bb1855438` |
| `queries/helix/python__locals.scm` | `helix-editor/helix` → `runtime/queries/python/locals.scm` | 1,186 | `0dd4ff27a89515026c29413ab7c3facd1b187d719358c2148e181c13f00af38d` |

and are licensed by Helix under the Mozilla Public License 2.0, the same
licence as the rest of `queries/helix/`. `node fetch-queries.mjs` fetches them
again, so the vendored copy can be checked against upstream at any time.

They are Helix's rather than nvim-treesitter's because nvim's Python
`highlights.scm` does not compile against `tree-sitter-python` 0.25.0 — it
names a node the grammar does not have (`Bad node name 'except'`) — and because
its nine `#lua-match?` predicates use six Lua patterns, none of which the
product's rewrite table knows, two of them being Lua character classes with no
JavaScript equivalent. The evidence report measures both claims.

### The CSS query set ships with the product

The CSS language's community query set is nvim-treesitter's, and it is the one
set under `queries/nvim/` the site serves for a language of its own:
`queries/nvim/css__highlights.scm` is the file the CSS tint stack loads, and
it is fetched on demand like every other runtime asset.

It is vendored here, byte for byte, from

| file | upstream | bytes | SHA-256 |
|---|---|---|---|
| `queries/nvim/css__highlights.scm` | `nvim-treesitter/nvim-treesitter` → `queries/css/highlights.scm` | 1,177 | `6641fed120530bfbce5682ab88b2a8d14d99bfcd971ac9f78cd91738b4b0578a` |

and is licensed by nvim-treesitter under the MIT licence, the same licence as
the rest of `queries/nvim/`. `node fetch-queries.mjs` fetches it again, so the
vendored copy can be checked against upstream at any time.

It compiles clean against `tree-sitter-css` 0.25.0 and needs no new entry in
the product's rewrite table: its one `#lua-match?` predicate uses the pattern
`^[-][-]`, which the table already knows — it is the rule for the CSS custom
properties. The evidence report measures that.


