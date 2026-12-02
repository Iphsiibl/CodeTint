# CodeTint

[中文](README.md) | English

Paste a snippet and see it coloured by **what each part is** — a definition, a call, a type reference, an import — not by what it looks like. Beside it you get the file's structure and the smells worth noticing, and you can format the code on demand.

**Use it online: <https://iphsiibl.github.io/CodeTint/>**

[![CI](https://github.com/Iphsiibl/CodeTint/actions/workflows/ci.yml/badge.svg)](https://github.com/Iphsiibl/CodeTint/actions/workflows/ci.yml)

![CodeTint in its dark theme: TypeScript tinted by semantic role, with the structure outline, findings and stats](docs/assets/codetint-dark.png)

Everything runs in the browser: no backend, no account, your code never leaves the machine.

## What it does

- Reads TypeScript, TSX/JSX, JavaScript, JSON, Python and CSS; the language is detected by default and can always be chosen by hand.
- Tints every segment with one of 17 semantic roles, so a definition reads differently from a call site, a type reference and an import.
- Draws the file's structure from the syntax tree — imports, exports, functions, classes, types, interfaces, enums and top-level constants, and the rules of a stylesheet — nested by real containment, with line numbers and spans.
- Reports nine kinds of smell (deep nesting, long lines, long functions, long parameter lists, loose equality, console statements, TODO markers, empty catches, `var` declarations) with thresholds calibrated against 1,882 real files, each with a severity and an explanation.
- Ships dark, light and high-contrast palettes; the high-contrast one is checked under simulated colour-vision deficiency. The interface is English and Chinese, opening in the browser's language.
- Offers more than colour: hovering a segment names its role, clicking it highlights every occurrence, and a plain-text view is always one button away.
- Copies the code and builds share links that never touch a server; a language used once keeps working offline.
- Degrades explicitly — and says why — when the input is too large or no language matches, rather than failing silently.

## Accuracy

The role mapping is compared token by token against the TypeScript compiler API, over real project files:

| Language   | Files | Token agreement |
| ---------- | ----: | --------------: |
| TypeScript |    40 |          98.95% |
| TSX        |    40 |          99.57% |
| JavaScript |    54 |          99.28% |

How each number was measured, the failures that remain and the trade-offs behind them are in the [evidence report](docs/specs/0001-codetint-v1-evidence.md); the [spec](docs/specs/0001-codetint-v1.md) holds the full scope.

## How it works

- **Browser only, in a worker**: tree-sitter grammars compiled to wasm parse inside a Web Worker, so analysis never blocks typing.
- **Three separate query stacks**: tinting, outline and findings each read their own queries, and the analysis core knows nothing about any one language; language-specific node names live only in `src/core/queries/authored/*.scm` and `src/languages/`.
- **Formatting is separate from analysis**: the formatter's bundle is fetched on demand, and only when you click Format. Prettier formats TypeScript, TSX/JSX, JavaScript and JSON; Ruff, whose formatter is Black-compatible, formats Python.
- **Cacheable assets**: grammars, query files and formatter bundles go into the Cache API and a service worker precaches the app shell, so a used language still works offline.
- Palettes are data (`src/palette/`) and interface strings live in `src/i18n/`; the domain vocabulary is in [GLOSSARY.md](GLOSSARY.md) and the review rules in [CODING_STANDARDS.md](CODING_STANDARDS.md).

## Running it locally

```sh
npm ci
npm run dev        # http://localhost:5173/CodeTint/
npm test           # unit tests
npm run e2e:fresh  # browser tests (run npm run e2e:install once first)
npm run typecheck
npm run format
```

The dev server mounts the app at `/CodeTint/`, the same sub-path Pages serves, so a link that works locally is the link that works live. Before a commit, husky formats the staged files, typechecks and runs the unit tests; CI runs the whole suite again, browser tests included.

## Deployment

A push to `main` that passes the checks publishes `dist/` to <https://iphsiibl.github.io/CodeTint/> with the official Pages actions; a pull request runs the checks without publishing. The base path is set by `/CodeTint/` in `config/site.ts`.

To deploy from your own fork, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**.

## Documents

| Document                                                   | What it holds                                   |
| ---------------------------------------------------------- | ----------------------------------------------- |
| [Spec](docs/specs/0001-codetint-v1.md)                     | v1 scope, technical decisions and acceptance    |
| [Evidence report](docs/specs/0001-codetint-v1-evidence.md) | How each decision was measured, and the numbers |
| [v2 spec](docs/specs/0002-codetint-v2.md)                  | The next chapter: Python, CSS, HTML and YAML    |
| [v2 evidence](docs/specs/0002-codetint-v2-evidence.md)     | The new measurements v2 rests on                |
| [Plans](docs/plans/)                                       | The plan each ticket was implemented against    |
| [Prototypes](prototypes/)                                  | The runnable measurements behind the evidence   |
| [GLOSSARY.md](GLOSSARY.md)                                 | The domain vocabulary                           |
| [CODING_STANDARDS.md](CODING_STANDARDS.md)                 | The five rules a review enforces                |
| [AGENTS.md](AGENTS.md)                                     | How this repo's agent skills are configured     |

## Licence

[MIT](LICENSE) © 2026 Iphsiibl
