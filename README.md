# CodeTint

An online code formatter and semantic highlighter. Paste code, get it formatted
and colour-coded by what each part *is* — a definition, a call, a type reference,
an import — rather than by what it looks like.

It runs entirely in the browser. No backend, no account, your code never leaves
the machine.

## Status

The v1 design is settled and every technical claim in it is backed by a
measurement.

- **[Spec: CodeTint v1](docs/specs/0001-codetint-v1.md)** — the design. Published
  as [issue #1](https://github.com/Iphsiibl/CodeTint/issues/1).
- **[Evidence report](docs/specs/0001-codetint-v1-evidence.md)** — how each decision
  was measured, what the numbers were, and what changed as a result.
- **[Prototypes](prototypes/)** — the runnable measurements behind the evidence
  report.

## What v1 does

- Formats TypeScript, TSX/JSX, JavaScript and JSON.
- Tints every segment with one of 17 semantic roles, so a definition reads
  differently from a call site and a type reference reads differently again.
- Draws a structure outline of the file — what is defined where.
- Reports nine kinds of smell, with thresholds calibrated against 1,882 real
  files rather than guessed.
- Dark, light and high-contrast palettes; Chinese and English interface.

## Repository layout

| Path | What it is |
| --- | --- |
| `docs/specs/` | The spec and its evidence report |
| `docs/agents/` | How this repo's agent skills are configured |
| `prototypes/` | The measurements the spec is based on |
| `GLOSSARY.md` | The domain vocabulary |
| `AGENTS.md` | Where the agent skills find their configuration |

## Licence

Not yet chosen.
