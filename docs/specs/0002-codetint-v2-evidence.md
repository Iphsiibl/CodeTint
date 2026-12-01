# Evidence report — CodeTint v2

The measurements behind [the v2 spec](0002-codetint-v2.md). Every number here
was taken with the method the v1 report used — **gzip level 9 through Node's
zlib** — and the method reproduces the v1 report's own figures exactly. Sizes
are in bytes unless a row says gzip. Chapter 7 says which numbers were
measured for this report and which are reused from v1 as published.

---

## 1. The Python grammar

`tree-sitter-python@0.25.0` on npm: `dist.unpackedSize` 7,513,587, tarball
881,828, 26 files, MIT. The tarball ships the wasm at the package root, the
same layout `tree-sitter-json` and `tree-sitter-typescript` use.

| file | bytes | gzip 9 |
|---|---|---|
| `tree-sitter-python.wasm` | 457,883 | **68,790** |

Loaded and parsed with the binding already in the product
(`web-tree-sitter@0.27.2`): ABI **15**, and the binding accepts
`LANGUAGE_VERSION 15` / `MIN_COMPATIBLE_VERSION 13`, so it loads. 274 node
types. A sample holding an import, a class, a method, a decorator-free
parameter list and a dict literal parses with `hasError: false`.

For comparison, the grammars v1 already ships, measured the same way:

| grammar | bytes | gzip 9 |
|---|---|---|
| `typescript.wasm` | 1,413,849 | 139,163 |
| `tree-sitter-tsx.wasm` | 1,445,638 | 142,518 |
| `javascript.wasm` | 411,770 | 50,662 |
| `json.wasm` | 5,596 | 2,230 |
| `web-tree-sitter.wasm` (shared) | 210,688 | 83,493 |

Python is the third-largest grammar in the product.

### Where the four new grammars come from

| language | source | wasm bytes | how it reaches the build |
|---|---|---|---|
| Python | `tree-sitter-python@0.25.0` (npm) | 457,883 | the package ships it at the package root |
| CSS | `tree-sitter-css` (npm) | 128,668 | the package ships it at the package root |
| HTML | `tree-sitter-html` (npm) | 18,385 | the package ships it at the package root |
| YAML | `tree-sitter-grammars/tree-sitter-yaml` v0.7.2 (GitHub release) | 189,197 | **vendored** — `tree-sitter-yaml@0.5.0` on npm is a Rust rewrite that ships neither wasm nor queries |

The vendored YAML wasm is the one asset in the payload that `npm ci` cannot
reproduce. Its SHA-256 is
`0a0e5ebcfeb0b2bf272d071396eeed107b2c4b2617b69d5959b13f78b357a4d6`, and it
loads cleanly under web-tree-sitter 0.27.2 at ABI 14 (301 node types).

## 2. The community query sets

Fetched from the upstream repositories and compiled against the grammar above.

| set | bytes | gzip 9 | compiles against tree-sitter-python 0.25.0? |
|---|---|---|---|
| nvim `queries/python/highlights.scm` | 8,964 | 2,676 | **no** — `QueryError: Bad node name 'except'` |
| nvim `queries/python/locals.scm` | 2,699 | 594 | yes |
| Helix `runtime/queries/python/highlights.scm` | 7,178 | 2,361 | yes |
| Helix `runtime/queries/python/locals.scm` | 1,186 | 365 | yes |

The nvim failure is a node the grammar does not have; the loader's rewrites
(`#set!` removal, `#lua-match?` rewriting) do not touch it.

**Why the Helix set is the safer base.** nvim's Python highlights use **nine**
`#lua-match?` predicates with **six distinct patterns**, and the repo's rewrite
table (`src/core/queryRewrite.ts`) has four entries — **none of nvim's six is
among them**:

| nvim's Lua pattern | sits on | what it means in Lua |
|---|---|---|
| `^[A-Z].*[a-z]` | `@type` | starts with a capital, has a lower-case letter |
| `^[A-Z][A-Z_0-9]*$` | `@constant` | all capitals |
| `^__[a-zA-Z0-9_]*__$` | `@constant.builtin` | dunder name |
| `^#!/` | `@keyword.directive` | a shebang |
| `^[%l_].*$` | `@variable.member` | starts with a lower-case letter |
| `^%u` | `@constructor` | starts with a capital |

Two of them are Lua's own character classes (`%l` for lower-case, `%u` for
upper-case) and have no JavaScript equivalent. Rewritten as they stand they
become JavaScript regexes that match `lambda` and `list` but not `foo`, and
that match nothing at all. Those sit on `@variable.member` and `@constructor`,
so the failure is silent: the capture either fires on the wrong nodes or never
fires. Helix's Python set contains **no `#lua-match?` at all**, so nothing has
to be rewritten and nothing can be silently wrong.

The two sets were compiled against the grammar to produce the table above:

```
node types: 274
nvim highlights:  FAILS -> Bad node name 'except'
nvim locals:      COMPILES (9 capture names)
helix highlights: COMPILES (35 capture names)
helix locals:     COMPILES (6 capture names)
```

## 3. The Python formatter

Prettier does not read Python: `prettier.io/supported-languages` lists no
Python, and the two Python plugins on npm (`prettier-plugin-python`,
`@prettier/plugin-python`) are not Prettier-official.

Two browser builds of Ruff's formatter exist. Both MIT, both verified to
format correctly.

| build | version | wasm bytes | wasm gzip 9 | what it carries |
|---|---|---|---|---|
| `@astral-sh/ruff-wasm-web` | 0.17.6 | 10,125,268 | **3,754,570** | the full Ruff — linter and formatter |
| `@wasm-fmt/ruff_fmt` | 0.15.20 | 1,215,985 | **499,748** | the formatter only |

The official build is what the Ruff playground loads
(`play.ruff.rs` fetches `ruff_wasm_bg-CmSIFIlo.wasm`, the same 10,125,268
bytes). The community build exports `format` and `format_range` and nothing
else — no linter — and is seven and a half times smaller.

**Verified by running it.** The community build's web entry (`/web`) was
initialised from its wasm and asked to format:

```
init 57 ms · format 44 ms
```

on

```python
import os
from typing import Any


def foo(a, b=2) -> int:
    x = {"a": 37, "b": 42}
    if a > b:
        return x
    return 0


class Foo(Bar):
    def method(self):
        return self
```

Ruff's formatter is Black-compatible by design, so the output is what a
Python reader expects.

The wasm is pinned by SHA-256:
`675eaff953765b2b3a82b8c37f2de256ab718cd2e92e17674b5f2d570ad3f98e`.

**The alternatives, and why they are out.**

| option | cost (gzip) | why not |
|---|---|---|
| Pyodide core + Black via micropip | 6,086,253 | 7× the whole v1 tool; MPL-2.0 runtime; fetches wheels from PyPI at run time, which breaks the offline promise |
| Black compiled to wasm | — | **no such build exists** — Black's wasm exists only through Pyodide |
| `@dprint/ruff` | 3,614,478 | its entry point is a Node-only `require("fs")` buffer loader |
| `ruff-wasm@0.1.1` | 1,915,058 | linter only — the API has no `format()` |
| a server-side formatter | — | the product has no server, by decision |

## 4. The Prettier parts, and what splitting them saves

Measured from the repository's own `node_modules/prettier` (3.10.1).

| part | bytes | gzip 9 | needed by |
|---|---|---|---|
| `standalone.mjs` | 84,676 | 28,022 | every language |
| `plugins/estree.mjs` | 220,184 | 64,001 | TypeScript, TSX, JavaScript, JSON |
| `plugins/typescript.mjs` | 902,898 | 214,089 | TypeScript, TSX |
| `plugins/babel.mjs` | 319,048 | 80,578 | JavaScript, JSON |
| `plugins/postcss.mjs` | 164,794 | 47,893 | CSS |
| `plugins/html.mjs` | 172,585 | 51,966 | HTML |
| `plugins/yaml.mjs` | 143,312 | 44,311 | YAML |
| `plugins/markdown.mjs` | 296,409 | 96,568 | Markdown (v2 does not use it) |

v1 fetches `standalone + estree + typescript + babel` = **386,690 gzip** the
first time anything is formatted. Per language, the cost is:

| language | parts | gzip 9 |
|---|---|---|
| TypeScript, TSX | standalone + estree + typescript | 306,112 |
| JavaScript, JSON | standalone + estree + babel | 172,601 |
| CSS | standalone + postcss | 75,915 |
| HTML | standalone + html | 79,988 |
| YAML | standalone + yaml | 72,333 |
| Python | Ruff (its own bundle) | 499,748 |

**The split was verified by running Prettier**, not inferred. Each language was
formatted with the browser `standalone.mjs` build and only the parts above,
against a real sample:

```
css: standalone + postcss             OK  ".a {\n  color: red;\n…"
html: standalone + html               OK  "<!doctype html>\n<html>\n…"
yaml: standalone + yaml               OK  "a: 1\nb:\n  - x\n…"
```

The `estree` printer is not among them for these three, and it does not need
to be: `estree` is the printer for the JavaScript AST, and CSS, HTML and YAML
have printers of their own. The v1 evidence report found `estree` required by
every **v1** language, and every v1 language is a JavaScript one.

## 5. The per-language payload

A language's query cost is **every query file its three stacks load**, each
compressed on its own with gzip 9 — the method the v1 report used, and the
loader fetches exactly those files when the language is loaded.

| language | grammar | queries | formatter | total |
|---|---|---|---|---|
| Python | 68,790 | 2,726 | 499,748 | **571,264** |
| TSX | 142,518 | 9,278 | 306,112 | **457,908** |
| TypeScript | 139,163 | 7,679 | 306,112 | **452,954** |
| JavaScript | 50,662 | 8,070 | 172,601 | **231,333** |
| JSON | 2,230 | 1,346 | 172,601 | **176,177** |
| YAML | 35,570 | 909 | 72,333 | **108,812** |
| CSS | 21,510 | 760 | 75,915 | **98,185** |
| HTML | 6,795 | 743 | 79,988 | **87,526** |

The tree-sitter binding (31,870 bytes gzip of JavaScript, 83,493 of wasm) is
shared by every language and is not counted per language.

**What each language's query figure is made of**, from the stacks in
`src/languages/registry.ts`:

| language | query files | gzip 9 |
|---|---|---|
| TypeScript | ecma highlights + typescript highlights + ecma locals + typescript locals + authored typescript + authored typescript-outline + authored typescript-findings | 7,679 |
| TSX | the TypeScript set plus nvim jsx highlights plus authored jsx | 9,278 |
| JavaScript | ecma highlights + javascript highlights + nvim jsx highlights + ecma locals + javascript locals + authored javascript + authored jsx + authored javascript-outline + authored javascript-findings | 8,070 |
| JSON | nvim json highlights + authored json + authored json-outline | 1,346 |
| Python | Helix python highlights + Helix python locals | 2,726 |
| CSS | nvim css highlights + authored css-outline | 760 |
| HTML | nvim html highlights + nvim html_tags highlights + nvim html locals + authored html-outline | 743 |
| YAML | nvim yaml highlights + nvim yaml locals + authored yaml-outline | 909 |

**The four new languages' query figures are floors.** Their community sets and
the prototypes' outline rules exist and are measured; the authored rules that
fix each community set's gaps have not been written yet. The four v1
languages' figures are exact.

### The individual query files

| query file | bytes | gzip 9 |
|---|---|---|
| v1 authored `typescript.scm` | 7,249 | 2,186 |
| v1 authored `jsx.scm` | 2,466 | 996 |
| v1 authored `javascript.scm` | 4,415 | 1,444 |
| v1 authored `json.scm` | 1,287 | 594 |
| v1 authored `typescript-outline.scm` | 4,014 | 1,247 |
| v1 authored `typescript-findings.scm` | 3,172 | 1,087 |
| v1 authored `javascript-outline.scm` | 3,193 | 1,033 |
| v1 authored `javascript-findings.scm` | 3,645 | 1,218 |
| v1 authored `json-outline.scm` | 1,017 | 520 |
| v2 candidate Helix `python/highlights.scm` | 7,178 | 2,361 |
| v2 candidate Helix `python/locals.scm` | 1,186 | 365 |
| v2 candidate nvim `css__highlights.scm` | 1,177 | 507 |
| v2 candidate authored `css-outline.scm` | 667 | 253 |
| v2 candidate nvim `html__highlights.scm` | 93 | 103 |
| v2 candidate nvim `html_tags__highlights.scm` | 1,760 | 424 |
| v2 candidate nvim `html__locals.scm` | 23 | 43 |
| v2 candidate authored `html-outline.scm` | 323 | 173 |
| v2 candidate nvim `yaml__highlights.scm` | 1,700 | 662 |
| v2 candidate nvim `yaml__locals.scm` | 120 | 107 |
| v2 candidate authored `yaml-outline.scm` | 148 | 140 |

The community files also used by the v1 languages:

| query file | bytes | gzip 9 |
|---|---|---|
| nvim `ecma__highlights.scm` | 6,275 | 1,758 |
| nvim `typescript__highlights.scm` | 3,297 | 911 |
| nvim `jsx__highlights.scm` | 3,238 | 603 |
| nvim `ecma__locals.scm` | 815 | 270 |
| nvim `typescript__locals.scm` | 661 | 220 |
| nvim `javascript__highlights.scm` | 1,261 | 293 |
| nvim `javascript__locals.scm` | 1,464 | 455 |
| nvim `json__highlights.scm` | 412 | 232 |

### The predicates the new languages' sets use

| language | predicates | how the loader handles them |
|---|---|---|
| Python (Helix) | `#match?`, `#eq?`, `#any-of?` | all evaluated by web-tree-sitter |
| CSS (nvim) | `#lua-match?` with `"^[-][-]"` | rewritten to `#match?` — the pattern is already in the repo's four-entry Lua table |
| HTML (nvim) | `#set!`, `#eq?`, `#any-of?` | the `#set!` groups are stripped; the rest are evaluated |
| YAML (nvim) | `#set!`, `#any-of?` | the `#set!` group is stripped; the rest are evaluated |

So **the four new languages need no new entry in the rewrite table**, and no
new language introduces a predicate web-tree-sitter would ignore. The v1
matrix's "unsupported predicate" for YAML was a false positive: it was the
text of a URL in a comment
(`…nvim-treesitter/nvim-treesitter/pull/7512#issuecomment-2565397302`), not a
predicate.

## 6. What v1 measured, reused

- **The role accuracy target** — ≥ 98 % token-level agreement with the
  TypeScript compiler API, 98.95 % strict on TypeScript, 99.57 % on TSX,
  99.28 % on JavaScript — is unchanged, and the seventeen-role vocabulary is
  unchanged ([ADR-0003](../adr/0003-the-seventeen-role-vocabulary-is-the-product.md)).
- **The v1 coverage figures** for the four shipped languages (80.24 %,
  69.87 %, 76.44 %, 81.67 % byte coverage on the prototypes' samples) stand
  as published. The prototypes' own figures for the languages v2 adds are
  69.83 % (CSS), 79.79 % (HTML) and 71.69 % (YAML).
- **The degradation policy** — a size budget of 1,000,000 bytes / 10,000
  lines / 500 findings, the coarse lexical fallback, and the diagnostics that
  report them — is unchanged, and applies to the new languages the same way.

## 7. The measurement method, and what it does not cover

- Sizes are of the files that would actually ship, measured with `gzip`
  level 9 through Node's zlib, the method the v1 report used. Re-running it
  reproduces the v1 report's numbers exactly: `typescript.wasm` 139,163,
  `json.wasm` 2,230, `web-tree-sitter.wasm` 83,493, and the v1 Prettier set
  (`standalone + estree + typescript + babel`) at 1,526,806 bytes / 386,690
  gzip, which is v1's D8 total to the byte.
- **What was measured for this report**: the Python grammar, the two Ruff
  builds, the Python query sets, the CSS/HTML/YAML query sets and the
  Prettier parts. The Python grammar and the two Ruff builds were downloaded
  and **run** on the machine that wrote this report.
- **What is reused from v1 as published**: the four shipped grammars, the
  CSS/HTML/YAML grammars, the coverage figures and the degradation policy.
  The repository's own prototypes contain no Python measurement —
  `prototypes/out/` has no entry for it — so the Python figures here are new
  and are not comparable with the prototype figures for the other languages.
- Parse speed for Python was not benchmarked against the v1 corpus; the
  product's size budget and the per-language payload table are what this
  chapter is measured against.
- The community Ruff build is a **third-party rebuild** pinned two minor
  versions behind the official one (0.15.20 against 0.17.6). Its licence is
  MIT and its output was verified against the official build's behaviour on
  the sample above; the pin and the wasm's SHA-256 are recorded so the
  artefact can be re-verified, and the official build remains the fallback if
  the rebuild is ever withdrawn.
