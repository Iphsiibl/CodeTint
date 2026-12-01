# CodeTint v2 — more languages, one formatter each

## Problem Statement

v1 shipped four languages — TypeScript, TSX/JSX, JavaScript and JSON — and the
tool is good at exactly those. But the people who paste code into a browser
tab are not only JavaScript programmers. A front-end developer pastes CSS. A
technical writer pastes HTML. A data engineer pastes YAML. A Python developer
pastes Python. Every one of those gets the coarse lexical fallback and a
diagnostic that says "no grammar matched", which is the tool telling the truth
and being useless at the same time.

The v1 prototypes already proved the mechanism works for CSS, HTML and YAML:
grammars load, community queries compile, authored outline rules produce a
skeleton, and Prettier ships the matching plugins. What was missing is the
implementation, the authored rules, and — for Python — a formatter at all,
because Prettier does not read Python.

**Markdown waits, and the reason is structural.** Its Rust rewrite exposes the
inline half of a document as an opaque node, so a second grammar and a second
parse-and-merge pass are needed; the analysis seam is built around one tree per
language. The two-pass raises markdown's byte coverage from 17.20 % to
32.53 %, at the cost of a second 378,884-byte (63,933 gzip) download, and
31.58 % is still the worst coverage of the eight languages the prototypes
covered. A language that is both the least accurate and the most expensive is
not the one to add next.

## Solution

v2 adds four languages to the same tool, with the same three output channels:

- **Python** — read, tinted, outlined, checked and **formatted**.
- **CSS**, **HTML**, **YAML** — read, tinted, outlined, checked and formatted.

The role vocabulary does not change: seventeen roles, one set, every language
folded onto it (see [ADR-0003](../adr/0003-the-seventeen-role-vocabulary-is-the-product.md)).
What changes is the seam's understanding of *formatting*: v1 assumed the
formatter is Prettier, and v2 introduces the idea of a **Formatter** — the tool
that applies a Format — so that Prettier formats the languages it supports and
Ruff formats Python.

The payload story changes too. v1 published one number for the whole tool
(843,134 bytes gzip). That number is close to meaningless to a reader, because
the assets are fetched per language on demand: a reader who only ever looks at
Python downloads Python. v2 publishes the budget **per language**, and the
formatter bundle is split so that reading CSS does not drag in the TypeScript
printer.

Deployed at `https://iphsiibl.github.io/CodeTint/`, as v1 was.

## User Stories

65. As a Python developer, I want to paste Python and see it coloured by role,
    so that I can read code written by someone else.
66. As a Python developer, I want one click to format my Python, so that my
    style matches the project's without leaving the tab.
67. As a Python developer, I want the formatter to be Black-compatible, so that
    the result is what my editor's "format on save" would produce.
68. As a Python developer, I want the outline of a module to show its classes,
    methods and functions, so that I can see the file's shape.
69. As a Python developer, I want the outline to show a module-level constant,
    so that I can find the values a module depends on.
70. As a Python developer, I want the outline to show a property and an import,
    so that the module's surface is visible.
71. As a Python developer, I want deeply nested Python flagged, so that I find
    the hard-to-read control flow.
72. As a Python developer, I want over-long Python functions and parameter
    lists flagged, so that I know what to break up.
73. As a Python developer, I want the rules that have no meaning in Python —
    `var`, empty `catch`, loose equality — to stay silent, so that the
    findings I get are real.
74. As a front-end developer, I want to paste CSS and see its selectors,
    properties and values told apart, so that I can find the rule I need.
75. As a front-end developer, I want the outline of a stylesheet to show its
    rules and their nesting, so that I can see the shape of a sheet.
76. As a front-end developer, I want to see a CSS at-rule and a keyframes
    block in the outline, so that the sheet's structure is complete.
77. As a front-end developer, I want one click to format my CSS, so that my
    stylesheet matches the repository's style.
78. As a web developer, I want to paste HTML and see its elements, so that the
    structure of a page is visible.
79. As a web developer, I want the outline of a document to show its elements
    nested, so that I can see what the page contains.
80. As a web developer, I want one click to format my HTML, so that the
    document matches the project's style.
81. As a data engineer, I want to paste YAML and see its keys and values told
    apart, so that I can read a configuration file.
82. As a data engineer, I want the outline of a YAML document to show its
    keys, so that I can see what the configuration holds.
83. As a data engineer, I want YAML formatted with Prettier, so that my
    configuration matches the repository's style.
84. As a data engineer, I want YAML's detection not to steal JSON, so that
    pasting one never mis-reads the other.
85. As a developer, I want a TODO in a stylesheet, a document or a config file
    flagged, so that I see the leftovers wherever they are.
86. As a developer, I want the over-long line flagged in every language, so
    that the rule is the same wherever I paste.
87. As a developer, I want a Python definition and a TypeScript definition to
    be the same colour, so that the seventeen roles mean one thing in every
    file.
88. As a developer, I want no new colour for the new languages, so that the
    palette I have learned still applies.
89. As a developer, I want the language list to show what each language costs
    to load, so that I know what I am paying for.
90. As a developer, I want a language whose formatter is not Prettier to still
    work, so that no language is second-class.
91. As a developer, I want a language with no formatter to say so plainly, so
    that a disabled button is never a mystery.
92. As a developer, I want to know that a language I paste is detected as what
    it is, so that I can trust the colours.
93. As a developer, I want to override the detected language by hand, so that
    I can continue when detection guesses wrong.
94. As a developer, I want the new languages to work offline after the first
    load, so that I can use them on a plane.
95. As a developer, I want a share link to carry any of the new languages, so
    that I can send a colleague exactly what I saw.
96. As a screen-reader user, I want the new languages' outlines and findings
    in the plain-text fallback, so that I do not depend on visuals.
97. As a developer, I want a very large paste of any new language to degrade
    the same way the others do, so that the result is never silently wrong.
98. As a developer, I want the new languages' findings capped at the same
    budget, so that a big file does not flood the panel.
99. As a maintainer, I want a language to be added by data and not by touching
    the analysis core, so that the next language is cheap.
100. As a maintainer, I want each language's shipped bytes measured by a test,
    so that a language cannot quietly grow past its budget.

## Implementation Decisions

### Languages

- **v2 adds four languages: Python, CSS, HTML and YAML.** TypeScript, TSX/JSX,
  JavaScript and JSON keep working exactly as they do. The eight languages
  together are the matrix the v1 prototypes measured; v2 ships the seven that
  need no new architecture, and Markdown waits for the reason given above.
- **Each language brings its own grammar, its own community query set, its own
  authored rules and its own formatter.** Nothing about a language lives in the
  analysis core, and the core's rule that no language may be named there is
  enforced by the architecture test.
- **Three of the four new grammars come from npm; one is vendored.** Python's
  is `tree-sitter-python@0.25.0`, CSS's is `tree-sitter-css` and HTML's is
  `tree-sitter-html` — each ships its wasm in the package, at the package
  root, exactly where `tree-sitter-json` and `tree-sitter-typescript` put
  theirs. YAML's is not: `tree-sitter-yaml@0.5.0` on npm is a Rust rewrite
  that ships neither wasm nor queries, so its wasm is vendored from the
  `tree-sitter-grammars/tree-sitter-yaml` v0.7.2 GitHub release (189,197 bytes)
  and committed to the repository. The vendored file is the one asset in the
  payload that `npm ci` cannot reproduce, so its SHA-256 is pinned
  (`0a0e5ebcfeb0b2bf272d071396eeed107b2c4b2617b69d5959b13f78b357a4d6`) and
  its licence and version are recorded beside it.
- **Grammars are loaded per language, on demand, and cached.** The page load
  still carries no grammar payload. The Python grammar is the third largest in
  the product (68,790 bytes gzip) and still arrives only when Python is read.
- **Language detection gains a profile per language.** A profile is data: the
  signals that identify the language, and the vocabulary its coarse tint uses.
  Python's is the `def`/`class`/`import`/`from`/`->` evidence; YAML's is the
  `key: value` shape that must not steal JSON.

### Python

- **Python is a full language in v2: read, tinted, outlined, checked and
  formatted.** Half a language is worse than none — a reader who sees colours
  but no Format button will ask where the Format button is.
- **The grammar is `tree-sitter-python@0.25.0`.** It ships its wasm in the npm
  package (457,883 bytes / 68,790 gzip), its ABI is 15, and web-tree-sitter
  0.27.2 accepts 13–15, so it loads with the binding already in the product.
  274 node types; a class, a method, a decorator and a comprehension all parse.
- **The community query set is Helix's, not nvim's.** nvim's Python
  `highlights.scm` **does not compile** against tree-sitter-python 0.25.0 — it
  names a node the grammar does not have (`Bad node name 'except'`), and the
  loader's rewrites do not touch it. Helix's Python set compiles clean and uses
  **no `#lua-match?` at all**, so the product's query rewrite table needs no
  new entry for Python. (nvim's Python
  *locals* file does compile, so the two sets may be mixed; see the evidence
  report.) nvim's set would need six new Lua patterns, because its nine
  `#lua-match?` predicates use six distinct patterns and **none** of them is in
  the repo's four-entry table — two of them are Lua's own character classes
  (`^[%l_].*$`, `^%u`), which have no JavaScript equivalent and would become
  regexes matching the wrong text. That is a silently wrong tint, which is the
  one failure mode this repository refuses.
- **Python's outline kinds are already in the vocabulary.** A function is a
  function, a method is a method, a class is a class, a module-level
  `UPPER_CASE` name is a constant, an `@property` is a property and an import
  is an import. Python needs no new outline kind, and the ten kinds v1 ships
  stay ten for Python.
- **Python is formatted by Ruff, and by the formatter-only build.** Prettier
  does not read Python. Ruff's formatter is Black-compatible, which is what
  Python readers expect. Two builds exist: Astral's official web build
  (10,125,268 bytes / 3,754,570 gzip — it carries the linter as well as the
  formatter) and a community rebuild that ships only the formatter
  (1,215,985 bytes / 499,748 gzip, seven and a half times smaller). v2 uses the
  community build, pinned by version and by the wasm's SHA-256, with the
  attribution recorded in the plan; the official build would multiply the
  tool's whole payload by more than four for a linter the product does not
  offer. Pyodide plus Black is worse still (6,086,253 gzip) and would fetch
  wheels from the network at run time, which breaks the offline promise.
- **Python has no format options in v2.** Ruff's knobs are a different set
  (indent style, indent width, line width, quote style, magic trailing comma)
  from Prettier's, and a second options panel is a second thing to keep
  translated and honest. Python formats with Ruff's defaults. The idea is not
  dropped — it is deferred until a second formatter has a second options
  panel worth shipping.

### The formatter seam

- **A Format is applied by a Formatter, and a Language names one.** v1's
  `FormatLanguageId` enumerated "the languages Prettier can format" and
  `FORMAT_LANGUAGE_FOR` was a total map from every language to one of them,
  which is unexpressible once a language has a formatter Prettier does not
  have. v2 introduces the Formatter as the thing the seam talks to:
  Prettier for the languages Prettier supports, Ruff for Python, and the map
  from language to formatter becomes optional, because a language may have no
  formatter at all.
- **The formatter bundle is split per language.** v1 fetched
  `standalone + estree + typescript + babel` (386,690 bytes gzip) the first
  time anything was formatted, whatever the language. v2 fetches only what the
  language needs: TypeScript needs `standalone + estree + typescript`
  (306,112 gzip), CSS needs `standalone + postcss` (75,915), HTML needs
  `standalone + html` (79,988), YAML needs `standalone + yaml` (72,333).
- **A language with no formatter is a first-class state, not an error.**
  Python has one; a language without one would show the Format button
  disabled with the reason on screen, the way the degradation policy already
  reports why it degraded.

### Structure outline

- **The outline vocabulary grows by two kinds: `rule` and `element`.** CSS
  rules are rules; HTML elements are elements. The kinds the prototypes used
  beyond the v1 ten fold into the twelve rather than adding to them:

  | the prototypes' kind | becomes | why |
  |---|---|---|
  | CSS `rule` | `rule` | a rule is a rule |
  | CSS `at-rule` | `rule` | `@media`, `@supports` and `@charset` are rules |
  | CSS `keyframes` | `rule` | `@keyframes` is an at-rule |
  | CSS `property`, CSS `import` | `property`, `import` | already in the vocabulary |
  | HTML `element` | `element` | an element is an element |
  | HTML `script`, HTML `style` | `element` | `<script>` and `<style>` are elements |
  | HTML `doctype` | `element` | the document's own declaration, shown at the top of the outline where every HTML editor shows it |
  | YAML `key` | `property` | a YAML key is the property of its mapping |

  Twelve kinds, each written down once, in both interface languages.
- **Outline rules stay authored per language.** The v1 evidence is that the
  grammar's own `tags.scm` conventions differ from the tint channel's and
  cover only part of the tree; the prototypes' authored CSS, HTML and YAML
  outline files already exist and are vendored into v2, with their capture
  names rewritten to the twelve.

### Findings

- **Of the nine code-smell rules v1 ships, only the text-based `long-line`
  applies to CSS, HTML and YAML.** The other eight read the tree for
  constructs that do not exist in a stylesheet, a document or a data file:
  control flow (`deep-nesting`), functions (`long-function`), parameters
  (`long-parameter-list`), `==` (`loose-equality`), `console`
  (`console-statement`), `catch` (`empty-catch`) and `var`
  (`var-declaration`). A language whose findings stack is almost empty, like
  JSON's, is the honest answer.
- **Markup and data languages get two findings: the long line and the TODO
  marker.** A TODO in a CSS comment or a YAML comment is as much a leftover as
  a TODO in TypeScript, and the marker rule is a marker detector rather than a
  smell detector, so it does not dilute the smell rules' rate.
- **Python gets the five rules that exist in Python:** `deep-nesting`,
  `long-line`, `long-function`, `long-parameter-list` and `todo-comment`.
  `var` and `catch` do not exist in Python and their captures fire on
  nothing; `console` does not exist either — Python prints with `print()`.
  `==` exists, but Python has no second equality operator, so its `==` is
  exactly what JavaScript's `===` is and the loose-equality rule does not
  fire there.

### Payload

- **The payload is published per language, not as one number for the tool.**
  The assets are fetched on demand, so the number that matters to a reader is
  the cost of the language they are reading. Measured with the same method
  v1 used (gzip level 9, Node zlib):

  | language | grammar | queries | formatter | total (gzip) |
  |---|---|---|---|---|
  | Python | 68,790 | 2,726 | 499,748 (Ruff) | **571,264** |
  | TSX | 142,518 | 9,278 | 306,112 | **457,908** |
  | TypeScript | 139,163 | 7,679 | 306,112 | **452,954** |
  | JavaScript | 50,662 | 8,070 | 172,601 | **231,333** |
  | JSON | 2,230 | 1,346 | 172,601 | **176,177** |
  | YAML | 35,570 | 909 | 72,333 | **108,812** |
  | CSS | 21,510 | 760 | 75,915 | **98,185** |
  | HTML | 6,795 | 743 | 79,988 | **87,526** |

  A language's query cost is every query file its three stacks load, measured
  the way v1 measured them (gzip level 9, each file compressed on its own).
  The tree-sitter binding (31,870 bytes gzip of JavaScript and 83,493 of wasm)
  is shared by every language and is not counted per language.

  The four new languages' query figures are **floors**: they are the community
  sets and the prototypes' outline rules, because the authored rules that fix
  each community set's gaps have not been written yet. The four v1 languages'
  figures are exact.
- **The budget is a ceiling per language, and the ceiling is 600,000 bytes
  gzip.** That is the largest measured language (Python, 571,264) plus five
  per cent, and the five per cent is where the authored rules v2 has still to
  write live: 28,736 bytes of gzip is thirteen times the largest authored
  query file the product ships today (2,186). No single language may exceed
  the ceiling without a decision of its own.

## Testing Decisions

- **A good test asserts external behaviour only.** A test states what a reader
  of the page would observe — the roles of the segments, the shape of the
  outline, which findings fire and where, the formatted text — and never
  reaches into the parser, the internals of the role tables, or the component
  tree. A test that would break if the implementation were rewritten while the
  output stayed identical is a bad test. This is v1's standing rule and it
  does not move.
- **There are three seams, and v2 adds none.** The **read** seam is the pure
  `analyze()` function: one call, no DOM, no I/O, testable in plain Node. The
  **format** seam is a second pure step, because formatting is an explicit
  action separate from the analysis. The **page** seam is the browser
  end-to-end suite, the only test that runs a browser. Every new language is
  tested through the same three doors as the four v1 languages, so no language
  gets a test that reaches deeper than another language's.
- **Prior art is v1's own suite.** The v1 seam tests, the v1 outline test, the
  v1 oracle test against the TypeScript compiler API, the v1 architecture
  test and the v1 browser end-to-end suite are the templates. The new
  languages' tests are written in their shape, not a new one.
- **The seam tests stay the way they are: one pure function, tested through
  `analyze()`, with fixtures per language.** Each new language gets the same
  fixture suite v1 built — a realistic, slightly messy source file, an expected
  file pinning the roles and the outline, and a test that the segments tile
  the text exactly and that `source.slice(seg.start, seg.end)` reproduces it.
- **The role accuracy target does not move.** The seventeen roles are measured
  against the TypeScript compiler API on TypeScript, TSX and JavaScript; a new
  language has no compiler API to measure against, so its accuracy is pinned
  by fixtures instead, and the oracle test is not extended to languages it
  cannot judge.
- **Every new language gets a detection case**, because detection is where a
  new language can quietly steal another one's files: YAML's profile must not
  take JSON, and Python's must not take either.
- **The payload table is a test, not a sentence in a document.** A test
  measures every file each language would ship and fails the build if any one
  language's total passes 600,000 bytes gzip. The four v1 languages are
  measured from files that exist today; the four new ones are measured from
  the files that will ship, so the test moves with them.
- **The browser suite gets one test per new language**, of the shape v1
  already uses: paste a snippet, see the roles, format it, see the result.

## Out of Scope

- **Markdown.** It needs two grammars and a second parse-and-merge pass in the
  analysis seam, and it measured 31.58 % byte coverage — the worst of the
  eight languages the prototypes covered. It is deferred, not cancelled.
- **Python format options.** Ruff's options are a different set from
  Prettier's, and one options panel is one thing to keep honest. Python
  formats with Ruff's defaults in v2.
- **A linter.** The chosen Ruff build is formatter-only. Ruff's linter would
  be a fourth output channel with its own thresholds, its own severities and
  its own false-positive budget; it is a different product.
- **A second page of the site, a per-language documentation site, or a
  playground.** The tool is one page with one set of channels.
- **Any server.** Everything in v2, like everything in v1, runs in the
  browser; the Source never leaves the reader's machine.

## Further Notes

- **Every technical claim in this spec is measured, and the measurements are
  in the [evidence report](0002-codetint-v2-evidence.md)** — the Python
  grammar's size and ABI, the two Ruff builds, the query sets that compile and
  the one that does not, and the per-language payload table. Where a v1 number
  is reused, it is reused as published.
- **The decisions this spec rests on are recorded as ADRs**: the seventeen
  roles are the product ([0003](../adr/0003-the-seventeen-role-vocabulary-is-the-product.md)),
  the three query stacks stay separate
  ([0002](../adr/0002-tint-outline-and-findings-read-separate-query-stacks.md)),
  a share link still carries the Source in the fragment
  ([0001](../adr/0001-share-link-carries-the-source-in-the-fragment.md)), and
  the formatter is named rather than assumed
  ([0004](../adr/0004-the-formatter-is-named-not-assumed.md)).
