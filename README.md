# CodeTint

An online code formatter and semantic highlighter. Paste code, get it formatted
and colour-coded by what each part _is_ — a definition, a call, a type reference,
an import — rather than by what it looks like.

It runs entirely in the browser. No backend, no account, your code never leaves
the machine.

## Status

The v1 design is settled and every technical claim in it is backed by a
measurement. The application is being built against it, one issue at a time.

- **[Spec: CodeTint v1](docs/specs/0001-codetint-v1.md)** — the design. Published
  as [issue #1](https://github.com/Iphsiibl/CodeTint/issues/1).
- **[Evidence report](docs/specs/0001-codetint-v1-evidence.md)** — how each decision
  was measured, what the numbers were, and what changed as a result.
- **[Prototypes](prototypes/)** — the runnable measurements behind the evidence
  report.

### Built so far

The [issue list](https://github.com/Iphsiibl/CodeTint/issues) is the build
plan; each issue is one vertical slice of the product.

- [#2](https://github.com/Iphsiibl/CodeTint/issues/2) — a pasted TypeScript
  snippet is analysed and tinted by role, in the browser, in a worker. The role
  mapping agrees with the TypeScript compiler API on **98.95 % of the tokens
  strictly** over 40 real files, with no boundary mismatches; the prototypes
  measured 99.04 % over 93. The three palettes ship with the Chinese/English
  toggle, and every palette colour is measured against the WCAG 2 AA contrast
  ratio before it ships.

- [#3](https://github.com/Iphsiibl/CodeTint/issues/3) — beside the tinted code, a
  tree of what the file defines and where: imports, exports, functions, classes,
  types, interfaces, enums and top-level constants, nested by real containment.
  The outline is read from the syntax tree through a second, authored query
  stack — the tint paints leaf roles, the outline captures definition sites —
  and every entry carries its line number and how many lines it spans. The line
  numbers come from a line index built once per file: a 60,000-line file
  analyses in about three seconds, where the prototype's per-site slicing cost
  65.4 ms at 1,000 lines and 10,373 ms at 53,767.

- [#4](https://github.com/Iphsiibl/CodeTint/issues/4) — below the tinted code, the
  smells the syntax tree holds: nine rules, each with a severity and an
  explanation, read through a third authored query stack so the core never
  learns a TypeScript node name. The thresholds are the ones the evidence
  report settled on — nesting four levels deep, a line over 120 characters, a
  function over 150 lines, more than six parameters — and the rules fire on as
  many files as the reference measured: 111 of the 600 files of the corpus for
  deep nesting, 427 for a long line, 184 for a long function. TODO, FIXME and
  HACK markers are reported apart from the smells, so they do not dilute the
  rate. The panel caps what it renders at 100 entries of each kind, filters by
  severity, and a click on a finding jumps to the line it names.

- [#5](https://github.com/Iphsiibl/CodeTint/issues/5) — the pasted code can be
  formatted with Prettier, on demand. The formatter is ready for the four
  languages of v1 — TypeScript, TSX, JavaScript and JSON — and the interface
  offered the three that had a grammar when it shipped; JSON followed in #8.
  It is Prettier's own standalone build with the plugins it needs — estree,
  typescript and babel — carried as the four files of the v1 bundle, 1.53 MB,
  and fetched the first time a format is asked for, so the page still ships no
  formatter payload. A part that fails to load is named in a diagnostic rather
  than swallowed. The formatted text goes back into the source and the analysis
  runs again against it, so every offset points at the text on screen. Code that
  is already formatted is reported as needing no change, a file that does not
  parse produces a diagnostic instead of an exception, and the style —
  semicolons, quotes, indent width, line width, trailing commas, tabs, bracket
  spacing and arrow parentheses — is the reader's to choose.

- [#6](https://github.com/Iphsiibl/CodeTint/issues/6) — TSX and JSX are
  analysed with the TSX grammar: there is no separate JSX grammar. A
  capitalised tag reads as a class reference, because it names a component; a
  lower-case tag reads as a variable, because it names an intrinsic element.
  The outline, the findings and the formatter work on a TSX file exactly as
  they do on a TypeScript one, and TSX is formatted by the TypeScript parser
  with JSX enabled. The role mapping agrees with the TypeScript compiler API
  on **99.57 %** of the tokens over 40 real TSX files, with no hard
  disagreement.

- [#7](https://github.com/Iphsiibl/CodeTint/issues/7) — JavaScript is a language
  of its own, with the JavaScript grammar, the JavaScript community query set
  and CodeTint's own authored rules for it: the TypeScript rules name node
  types the JavaScript grammar does not have, so they cannot be shared. A `.js`
  file that holds JSX is coloured as markup by the same rules TSX uses, because
  the JavaScript grammar parses JSX and the compiler API reads a `.js` file with
  JSX enabled. The outline, the findings and the formatter work on a JavaScript
  file exactly as they do on a TypeScript one. The role mapping agrees with the
  TypeScript compiler API on **99.28 %** of the tokens over 54 real JavaScript
  files — 31 791 tokens. Two of those tokens are a name the analyser leaves
  uncoloured rather than mis-coloured: the `meta` of `import.meta`, which the
  grammar makes a keyword and the compiler an identifier, exactly as in
  TypeScript. What disagrees is one construct: the community set reads
  `session.request = function () {}` as a definition where the compiler reads a
  property, and the TypeScript stack reads it the same way.
  The captures that misfire are restricted away, each for a measured reason —
  the capitalised-identifier type heuristic, the builtin-type capture, the
  member an assignment writes to, and the two JSX tag captures.

- [#8](https://github.com/Iphsiibl/CodeTint/issues/8) — JSON is analysed with the
  JSON grammar, a 5,596-byte grammar that loads in 0.76 ms and parses a document
  in 0.29 ms. Object keys form the outline: every member is an entry named by
  its key, and a member whose value is an object or an array holds the entries
  inside it, so the outline nests the way the document does. A key and its
  value are never the same role — a key reads as a property, a value as a
  string, a number, a boolean or null. The community JSON set stops at a string
  that sits directly in a pair or in an array, so a string in a nested array had
  no role; CodeTint's authored rules capture every string, and the key capture
  outranks the string one. The community set's conceal rule would paint a
  string's quotes as punctuation; it is suppressed, so a quote carries the role
  of the string it delimits. JSON formats through Prettier's babel plugin with
  the estree printer — the bundle #5 already ships, no new part. The fixture
  suite pins 27 roles and the whole outline over a document with nested objects
  and an array of objects; every leaf has a role, and no token is left
  unclassified.

- [#10](https://github.com/Iphsiibl/CodeTint/issues/10) — three palettes, dark,
  light and high contrast, and a Chinese/English interface. The high-contrast
  palette is not the old one retuned by eye: every pair of its 16 role colours
  was measured under simulated protanopia, deuteranopia and tritanopia, and the
  closest pair is now at CIEDE2000 distance **10.02** under the worst
  deficiency (it was 1.60), while every colour still measures AAA on black.
  The interface opens in the browser's language, switches at runtime and
  remembers the choice. Nothing depends on colour alone: hovering a segment
  names its role, clicking it highlights every occurrence of the same token,
  and a plain-text view of the source is one button away for screen readers and
  monochrome printing.

- [#12](https://github.com/Iphsiibl/CodeTint/issues/12) — the page keeps working
  when the network is gone. The grammars, the binding's wasm, their query files
  and the four Prettier parts are put into the Cache API directly, in one cache
  named after a hash of their bytes, so a language used once is never downloaded
  again. A service worker precaches the app shell and serves asset requests
  cache-first; every URL it caches is resolved against its own registration
  scope, so the app still works from a sub-path. Reloading offline opens the
  page and a previously used language still analyses and colours correctly.
  The worker is registered in production builds only, so the dev server keeps
  serving every file fresh.

- [#11](https://github.com/Iphsiibl/CodeTint/issues/11) — input that cannot be
  analysed degrades instead of failing. Language detection scores the four
  grammars over the source, with strings and comments masked, and returns a
  winner, a confidence and the alternatives; below 0.1 the answer is "no
  language matched". A source with no grammar — a log, a stack trace, a file
  that is not code — is still tiled by a language-agnostic lexer that paints
  comments, strings, numbers, words, operators and punctuation, and still
  reports stats and coverage, while the outline and findings stay honestly
  empty. Source past 10,000 lines or 1 MB stops formatting on purpose: the
  analysis still runs, its findings list is capped at 500, and a diagnostic
  says which budget was crossed. A parse error keeps the partial tree and says
  so. The language select defaults to "Detect automatically" and
  can always be overridden; an explicit choice wins and is never silently
  re-detected. Diagnostics render as text in both locales, and the Format
  action is disabled with the reason on screen.

- [#9](https://github.com/Iphsiibl/CodeTint/issues/9) — the code leaves the page
  in two ways. Copy puts the analysed source on the clipboard and says whether
  it landed; where the clipboard API is missing or refused (it exists only in a
  secure context), a hidden selection copies instead, and a total failure is
  reported with the browser's own reason. Share link writes the source, the
  selected palette and the language into the URL fragment as base64url,
  deflated with the platform's own `CompressionStream` and marked `u` when
  compression is unavailable. Nothing is sent to a server: a browser does not
  put a fragment on the wire. Opening the link restores all three, then takes
  the payload out of the address bar. A snippet whose fragment would exceed
  32,768 characters is refused with the size it reached and the limit, and a
  payload that cannot be read is a notice, not a blank page. Measured: an
  80-character sample becomes a 183-character link, and a 4.4 KB file becomes
  559 characters.

- [#13](https://github.com/Iphsiibl/CodeTint/issues/13) — the site is built for
  the address it is served from. Every push to `main` that passes the checks
  deploys the build to GitHub Pages at
  [https://iphsiibl.github.io/CodeTint/](https://iphsiibl.github.io/CodeTint/)
  with the official Pages actions, and a pull request runs the same checks
  without publishing. The base is the repository name, so every grammar wasm,
  query file, Prettier part, the binding's own wasm, the JS and CSS bundles and
  the service worker's precache list resolve from `/CodeTint/`. The browser
  suite drives the built site at that sub-path locally, and a unit test inspects
  the built `dist/` and the workflow's YAML. The live-site check needs the first
  push to `main`; see [Deployment](#deployment).

That is the whole v1 plan: every issue is built. The issues stay open until
`spec/0001-codetint-v1` is merged to `main`; the deployment's live check follows
that merge (see [Deployment](#deployment)).

## Running it

```sh
npm install
npm run dev        # the app on http://localhost:5173/CodeTint/
npm test           # the unit tests
npm run e2e        # the browser tests (needs `npm run e2e:install` once)
npm run e2e:fresh  # the browser tests, after freeing the port from a stale server
npm run typecheck  # the types
npm run format     # prettier
```

The dev and preview servers both mount the app at `/CodeTint/`, the path Pages
serves, so a link that works locally is the link that works live.

The same checks run automatically: a pre-commit hook formats the staged files,
typechecks and tests, and GitHub Actions runs them on every push.

## Deployment

The site is published at https://iphsiibl.github.io/CodeTint/ by
`.github/workflows/ci.yml`. A push to `main` runs the checks and, when they
pass, uploads Vite's `dist/` with `actions/upload-pages-artifact` and publishes
it with `actions/deploy-pages`; `workflow_dispatch` re-runs the deployment, and
a pull request runs the checks only. The build uses `base: '/CodeTint/'`
(`config/site.ts`), and the service worker's scope is that same path.

One-time setup in the repository: **Settings → Pages → Build and deployment →
Source** must be **GitHub Actions**.

The live check — opening the URL, one paste-to-analysis cycle and every asset
resolving — can only be made after the integration branch is pushed to `main`
and the workflow runs. This ticket does not push or deploy; what it proves
locally is the built artefact and the same cycle over the same sub-path. See
[the plan](docs/plans/0013-deploy.md).

## What v1 does

- Formats TypeScript, TSX/JSX, JavaScript and JSON.
- Tints every segment with one of 17 semantic roles, so a definition reads
  differently from a call site and a type reference reads differently again.
- Draws a structure outline of the file — what is defined where.
- Reports nine kinds of smell, with thresholds calibrated against 1,882 real
  files rather than guessed.
- Dark, light and high-contrast palettes, the last measured safe under
  simulated colour-vision deficiency; a Chinese and English interface that
  opens in the browser's language. Hovering a segment names its role, clicking
  it highlights every occurrence of that name, and the source is always
  available as plain text.

## Repository layout

| Path                  | What it is                                                          |
| --------------------- | ------------------------------------------------------------------- |
| `src/core/`           | The analysis: no DOM, no colours, no interface                      |
| `src/ui/`             | The page                                                            |
| `src/worker/`         | The analysis and the formatting, off the main thread                |
| `src/palette/`        | The role-to-colour mapping, as data                                 |
| `src/i18n/`           | Every string the interface shows                                    |
| `config/`             | The asset map and the deployed base path, shared by build and tests |
| `tests/`              | The unit tests                                                      |
| `e2e/`                | The browser tests                                                   |
| `docs/specs/`         | The spec and its evidence report                                    |
| `docs/plans/`         | The plan each ticket was implemented against                        |
| `docs/agents/`        | How this repo's agent skills are configured                         |
| `prototypes/`         | The measurements the spec is based on                               |
| `GLOSSARY.md`         | The domain vocabulary                                               |
| `AGENTS.md`           | Where the agent skills find their configuration                     |
| `CODING_STANDARDS.md` | The rules a review enforces                                         |

## Licence

Not yet chosen.
