# Coding standards

Five rules this repo's review enforces. Each one came out of a review that
found a real defect, and each one names the check that holds it in place.

The spec's own words are in `docs/specs/0001-codetint-v1.md`; this file is the
short form a reviewer or an author can hold in mind.

## 1. The seam is the test's only door

Assert behaviour through the pure `analyze()` function. A test that imports
`src/core/lineIndex.ts` breaks when the line index is rewritten, even though
the product's behaviour is identical — so it is testing the implementation, not
the thing.

- **Holds:** `tests/analyze.test.ts`, `tests/outline.test.ts` call `analyze()`;
  they never import a module inside `src/core/`.
- **Why:** the spec's Testing Decisions, "the single seam is the pure analyze
  function".

## 2. A performance assertion is calibrated against the cost it forbids

A time limit proves something only when the forbidden implementation would
actually fail it. The outline's first limit was 15 s, and the quadratic
per-site slicing it exists to prevent took 5.6 s on that input — the test
passed with the bug in place.

- **Holds:** `tests/outline.test.ts` measures the forbidden form's cost first
  (17.3 s for per-site slicing over 60,000 lines) and sets its limit below it
  (12 s).
- **How to calibrate:** implement the forbidden version, time it on the same
  input, set the limit under that number.

## 3. Forbid a shape, not a spelling

A check that greps for `split('\n')` also fails an equally fast rewrite — one
split followed by prefix sums — so it punishes a correct implementation. Check
the shape of the work instead.

- **Holds:** `tests/architecture.test.ts` checks that no core file other than
  the line index splits the source into lines, and that the index itself never
  scans the source per lookup (`slice(0,` or `lastIndexOf(`).
- **How to phrase it:** "the index walks the source once" beats "do not call
  `split`".

## 4. A tree-derived structure nests by the tree

An outline entry sits inside another when the syntax tree says it does. Span
containment is a different relation, and it puts a sibling's entries inside a
neighbour that merely happens to be longer.

- **Holds:** `src/core/outline.ts` walks each site's ancestors to the nearest
  ancestor that is itself an entry.
- **Also:** an entry's span is the node it names, so the span and the tree
  agree.

## 5. The core is language-agnostic; the grammar is not

`src/core/` knows about trees, spans and roles. It does not know that
TypeScript says `export_statement`, and it does not know what an interface
member is. That knowledge lives in the query file, which is per language on
purpose: the outline rules are authored per language, and the second query
stack is loaded beside the first, never merged into it.

- **Holds:** `tests/architecture.test.ts` keeps the palette and the message
  catalogue out of the core; the same reasoning keeps node names out of it.
- **How to decide:** if the knowledge is about TypeScript, it goes in
  `src/core/queries/authored/typescript*.scm`.

## Where the checks live

| Rule                        | Held by                      |
| --------------------------- | ---------------------------- |
| 1. The seam                 | the shape of `tests/`        |
| 2. Calibrated limits        | `tests/outline.test.ts`      |
| 3. Shapes, not spellings    | `tests/architecture.test.ts` |
| 4. Nesting by the tree      | `src/core/outline.ts`        |
| 5. A language-agnostic core | `tests/architecture.test.ts` |
