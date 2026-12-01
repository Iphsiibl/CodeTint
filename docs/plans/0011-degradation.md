# Implementation plan — issue #11 "Degrade explicitly on large inputs and unknown languages"

## What the ticket asks for

- [x] Past a documented size threshold, formatting is skipped, the findings list
      is limited, and the interface says why
- [x] A source with no matching grammar — including program output such as logs
      and stack traces — falls back to a coarse lexical tint, skips formatting,
      and reports the reason as a diagnostic
- [x] The fallback still tiles the source, measures stats and coverage, and
      returns an honest (empty) outline and findings
- [x] The detected language is always overridable; an explicit choice wins and
      is never silently re-detected
- [x] `AnalysisResult` carries `diagnostics`, with codes for oversized input,
      unknown language and parse failure
- [x] Every new message exists in both locales

## Measured facts that shape the work

- The evidence run (`docs/specs/0001-codetint-v1-evidence.md`, D4) measures the
  warm pipeline at 1,000 lines as 61.73 ms format, 11.22 ms parse, 52.21 ms tint
  and 125.17 ms total; at 10,000 lines it is 490.81 ms format, 80.59 ms parse,
  508.33 ms tint and 1,079.73 ms total. The first cold paint of 10,000 lines is
  1,870.0 ms. Formatting is not superlinear, but at 10,000 lines it is roughly
  as expensive as tinting again and forces a second parse.
- The median corpus file is 124 lines and formats in 9.07 ms, so a budget must
  leave ordinary files completely untouched. A 10,000-line ceiling sits two
  orders of magnitude above the median and matches the largest size the
  evidence actually measures.
- The 10,000-line sample in that run is about 0.43 MB, so a byte ceiling is
  needed as well: a minified one-line paste can carry the same work without
  reaching the line ceiling. 1 MB is a little over twice the measured sample,
  which keeps normal long files under the budget while catching minified input.
- Findings average 12.84 per file in the corpus. A 500-finding ceiling is 39×
  that mean and leaves the median file (1 finding) alone; the existing UI list
  cap of 100 then applies as before.
- The spec says detection "scores the candidate grammars against the source and
  returns the best match with a confidence value", and that it "always runs
  before analysis and is always overridable". It does not prescribe a scoring
  function, so the detector is a small deterministic scorer rather than a
  second parser.
- Program output has no grammar in the matrix by decision. A stack trace scores
  0 on every candidate, which is exactly the signal the fallback needs.

## The work

1. `src/core/types.ts` — add `AnalysisLanguage` (`LanguageId | 'unknown'`), the
   new diagnostic codes, `diagnostics` on `AnalysisResult`, and the `language`
   field widened to the analysis language.
2. `src/core/budget.ts` — `SizeBudget`, `DEFAULT_SIZE_BUDGET`, `utf8Size`,
   and `budgetVerdict`/`evaluateBudget`, so the threshold is one documented
   object and one decision the core, the worker and the interface share.
3. `src/core/lexer.ts` — a language-agnostic single-pass lexer: comments,
   strings, numbers, words, operators, punctuation and whitespace, with every
   token tiling the source and every branch always advancing.
4. `src/core/coarseTint.ts` — map those tokens onto the existing semantic roles
   (keywords, booleans, `null`, strings, numbers, comments, operators,
   punctuation) and compute the same stats shape as the tree path. The
   vocabulary is passed in from `src/languages/profiles.ts`.
5. `src/languages/detect.ts` and `src/languages/profiles.ts` — score TypeScript,
   TSX, JavaScript and JSON over the masked source (strings and comments
   blanked), normalize to 0–1, and return the best candidate with its
   alternatives. Below 0.1 the answer is "unknown". The scorer in
   `src/core/languageScore.ts` is generic; the profiles hold the evidence.
6. `src/core/analyze.ts` — make the grammar optional, never throw for a missing
   grammar or a null tree, take the size budget, cap findings, and add the
   matching diagnostics. A tree with `hasError` is still analysed, but reports
   `parse.failed`.
7. `src/worker/protocol.ts`, `src/worker/codetint.worker.ts`,
   `src/worker/client.ts` — accept `'auto'`, run detection in the worker, carry
   the detection on the result, and refuse formatting for an unknown language or
   an over-budget source before loading Prettier.
8. `src/App.tsx` — default the select to "Detect automatically", show the
   detected language and confidence, render diagnostics as a list, disable the
   Format action with a reason for unknown/oversized input, and keep an
   explicit choice authoritative.
9. `src/i18n/messages.ts`, `src/styles.css` — words for every new state in both
   locales, and styling for the detection line and diagnostic list.
10. `tests/detectLanguage.test.ts` — detection observed through `analyze()`:
    TypeScript, JavaScript, TSX, JSON, a stack trace, confidence ordering, and
    an explicit override that suppresses detection.
11. `tests/degradation.test.ts` — coarse tiling and roles, arbitrary and
    binary-ish text without a throw, the empty outline/findings, the oversized
    budget, and a parse failure.
12. `e2e/codetint.spec.ts` — the browser path for a pasted stack trace, the
    override, and an oversized paste.

## What it measured

Detection is a pure function, so the fixture suite pins the scores directly:

| Source | Winner | Confidence | Runner-up |
| --- | --- | --- | --- |
| TypeScript fixture | `typescript` | 1.000 | `javascript` 0.688 |
| JavaScript fixture | `javascript` | 0.750 | `typescript` 0 |
| TSX fixture | `tsx` | 1.000 | `typescript` 1.000 |
| JSON fixture | `json` | 1.000 | everything else 0 |
| Log / stack trace | none | 0 | everything else 0 |

A short snippet with a type annotation is TypeScript even when it carries
nothing else: one `: string` is syntax the JavaScript grammar does not accept,
so it outweighs the JavaScript keywords the same snippet also contains. TSX is
preferred over TypeScript when the two tie, because a source that shows JSX is
TSX by definition. Both rules landed at integration, after the browser suite
showed a typed snippet being read as JavaScript and reported as a parse failure.

The fallback is pinned by `tests/degradation.test.ts`: the log fixture tiles
exactly, paints keywords, strings, comments, numbers, `null`, operators and
punctuation, reports `language.unknown`, and returns an empty outline and an
empty findings list. Nine arbitrary inputs — empty text, emoji, control bytes,
unterminated comments and strings, a lone surrogate — all tile without a throw.

The oversized test uses an 80-line source with a deliberate
`{ maxBytes: 10_000, maxLines: 10, maxFindings: 5 }` budget: it reports
`input.tooLarge`, keeps exactly five findings, still tiles and still measures
coverage. The default budget is the 10,000 lines / 1 MB / 500 findings recorded
above, so the fallback is reachable in tests without a multi-second fixture.

The full suite at the time of writing passes 23 files and 367 tests, with one
corpus-backed file and 14 corpus tests skipped (they require the fetched
corpus). The browser suite covers the three degraded paths but is run by the
integration branch, because the e2e port is shared.
