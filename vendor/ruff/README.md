# The vendored Ruff formatter

Python is formatted by **Ruff**, because Prettier does not read Python. This
directory holds the two files that make Ruff's formatter work in a browser:

| file               | bytes     | what it is                                 |
| ------------------ | --------- | ------------------------------------------ |
| `ruff_fmt_bg.wasm` | 1,215,985 | Ruff's formatter, compiled to WebAssembly  |
| `ruff_fmt_bg.js`   | 15,752    | the glue that binds the wasm to JavaScript |

## What it is

A **formatter-only** build of Ruff's formatter: it exports `format` and
`format_range` and nothing else, so it carries no linter. Ruff's formatter is
Black-compatible, which is what a Python reader expects.

There are two builds of Ruff for the browser. Astral's official one
(`@astral-sh/ruff-wasm-web`) is the full Ruff — linter and formatter — at
10,125,268 bytes (3,754,570 gzip). This one is 7.5× smaller, because the
product does not offer a linter: a linter would be a fourth output channel
with its own thresholds, its own severities and its own false-positive
budget. The evidence report measures both.

## Where it came from

|         |                                                          |
| ------- | -------------------------------------------------------- |
| package | `@wasm-fmt/ruff_fmt`                                     |
| version | `0.15.20`                                                |
| licence | MIT (see `LICENSE`)                                      |
| source  | the npm package, a community rebuild of Ruff's formatter |

The wasm's SHA-256 is
`675eaff953765b2b3a82b8c37f2de256ab718cd2e92e17674b5f2d570ad3f98e`, and
`tests/ruff.test.ts` checks it on every build. The build is pinned by version
**and** by hash: a different artefact is a different formatter, and the output
would not be the output the evidence report measured.

The build is a community rebuild, pinned two minor versions behind Astral's
official one (0.15.20 against 0.17.6). It is vendored rather than taken from
npm at build time so that the site can be built even if the package is
withdrawn; the official build remains the fallback.

## Why it is here and not in `node_modules`

The grammars the product ships come from npm packages, and the Prettier bundle
does too. Ruff's build is vendored for two reasons: it is a third-party
rebuild that could be withdrawn, and the product wants the artefact it
measured rather than whatever the registry serves on the day. The YAML
grammar's wasm is vendored for the same kind of reason — npm carries no wasm
for it at all.
