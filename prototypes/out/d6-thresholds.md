# D6 — Finding thresholds and false-positive rate

Measured with `prototypes/d6-thresholds.mjs` over **2037 real source files** (1882 of them non-`.d.ts`, 1626 after excluding test fixtures), **768964 lines** in the headline pool and 845084 lines across every file including `.d.ts`.
Every number in this document is produced by that script and stored in `prototypes/out/d6-thresholds.json`.

**The headline: three of the nine spec thresholds do not survive the measurement, and four of the nine are specified with a detection method that over-reports.**

- `long function > 40 lines` fires on **55.26%** of real files — the task's own ">50% = pure noise" criterion rejects it outright. Recommended: **> 150 lines** (29.17% of files).
- `long line > 100 characters` fires on **49.15%** of real files. Recommended: **> 120 characters** (33.74% of files).
- `long parameter list > 5` fires on **6.85%** of real files; tightened to **> 6** (4.14%).
- `var` fires on only **0.80%** of real files — the single sub-1% rule. It is kept, because it is defect-shaped, not style-shaped (see §10).
- `deep nesting >= 4` survives at **10.41%** of real files — but only after fixing how `else if` is counted; the spec's naive depth counter reports 12.54%.
- Three rules that the spec defines as plain text searches over-report because they match inside strings and comments: `loose-equality` by 40.7%, `console-statement` by 71.3%, `todo-comment` by 3.9%. All three should read the tree-sitter AST instead (§6). `deep-nesting` is the fourth method problem: its threshold is right but counting `else if` as a nesting level is not (§7).

## 1. Recommended thresholds (the answer)

| rule | spec threshold | spec % files | recommended threshold | rec % files | rec % files (prod.) | median occ. per tripping file | findings / file | severity | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `deep-nesting` | >= 4 | 12.54 | >= 4 | 10.41 | 11.75 | 3 | 1.098 | warning | confirmed (detection method changed) |
| `long-line` | > 100 | 49.15 | > 120 | 33.74 | 28.04 | 5 | 10.368 | info | tightened |
| `long-function` | > 40 | 55.26 | > 150 | 29.17 | 27.43 | 1 | 0.471 | info | refuted |
| `loose-equality` | any | 4.94 | any | 3.51 | 4.06 | 1 | 0.078 | warning | confirmed (detection method changed) |
| `var-declaration` | any | 0.80 | any | 0.80 | 0.92 | 3 | 0.244 | concern | confirmed |
| `todo-comment` | any | 8.45 | any | 8.13 | 8.79 | 2 | 0.284 | info | confirmed (detection method changed) |
| `empty-catch` | any | 1.70 | any | 1.70 | 1.85 | 1 | 0.026 | concern | confirmed |
| `long-parameter-list` | > 5 | 6.85 | > 6 | 4.14 | 4.31 | 2 | 0.155 | warning | tightened |
| `console-statement` | any | 8.55 | any | 4.99 | 5.72 | 1 | 0.113 | warning | confirmed (detection method changed) |

Reading of the table:

- **Refuted / tightened** means the measurement moved the number. `long-function`, `long-line` and `long-parameter-list` are the three size rules whose spec values were guesses; all three moved.
- **Confirmed (detection method changed)** means the threshold was fine but the spec's *plain regex* detection inflates the file-level rate. Switching those rules to the tree-sitter AST cut `loose-equality` from 4.94% to 3.51% of files and `console-statement` from 8.55% to 4.99%.
- **Pure noise (>50% of files)**: none at the recommended thresholds. At the **spec** thresholds, `long-function` (55.26%) qualifies.
- **Nearly dead (<1% of files)**: `var-declaration` (0.80%) — but see §10; it is defect-shaped and is kept at `concern` severity.

## 2. Noise budget

| configuration | total findings | median / file | mean / file | p75 | p90 | p95 | p99 | max in one file | files with 0 findings | files with >50 findings |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| spec thresholds | 48372 | 3 | 25.70 | 12 | 38 | 82 | 359 | 10951 | 28.16% | 142 |
| recommended thresholds | 24159 | 1 | 12.84 | 4 | 18 | 40 | 201 | 6274 | 46.23% | 71 |
| recommended, spec detection method | 25648 | 1 | 13.63 | 4 | 19 | 43 | 209 | 6624 | 44.37% | 78 |
| recommended + strict sizes (line>140, function>100) | 15828 | 1 | 8.41 | 3 | 11 | 24 | 132 | 4027 | 45.16% | 45 |

**Answer to "is the median reasonable for a UI panel?"** Yes: with the recommended thresholds the median real file carries **1 finding** (p75 = 4, p90 = 18), and **46.23%** of real files carry none at all. The spec thresholds put the median at 3 and the p90 at 38 — a tenth of all real files would open with 38+ badges.

The distribution is heavily right-skewed: the mean is 12.84 while the median is 1. The mean is dominated by a handful of files (max 6274 findings in one file), so a panel must cap the list it renders rather than assume a typical file.

Contribution of each rule to the recommended budget:

| rule | threshold | findings | share of all findings |
| --- | --- | --- | --- |
| `long-line` | > 120 | 19512 | 80.76% |
| `deep-nesting` | >= 4 | 2066 | 8.55% |
| `long-function` | > 150 | 886 | 3.67% |
| `todo-comment` | any | 535 | 2.21% |
| `var-declaration` | any | 459 | 1.90% |
| `long-parameter-list` | > 6 | 292 | 1.21% |
| `console-statement` | any | 213 | 0.88% |
| `loose-equality` | any | 147 | 0.61% |
| `empty-catch` | any | 49 | 0.20% |

## 3. Corpus

| root | what it is | files | non-.d.ts | production | lines |
| --- | --- | --- | --- | --- | --- |
| ts | TypeScript 5.9.2 compiler src | 701 | 600 | 344 | 442982 |
| tsx | TanStack Query packages | 733 | 731 | 731 | 209624 |
| vue | Vue core | 491 | 481 | 481 | 169650 |
| svelte | Svelte packages | 112 | 70 | 70 | 22828 |

Totals: 2037 files, 155 of them `.d.ts` (type declarations, excluded from the headline pool because they contain no runtime code), 236 `.tsx`, 845084 lines. 256 files are the TypeScript compiler's own test fixtures (`src/testRunner/unittests/`); they are excluded from the **production** sensitivity pool but kept in the headline pool. 11 files contain a tree-sitter parse error (listed in the JSON); they still contribute their metrics.

## 4. Measured distributions (primary pool: all non-.d.ts files)

| quantity | n | min | p50 | p75 | p90 | p95 | p99 | p99.9 | max | mean |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| line length (UTF-16 units) | 768964 | 0 | 28 | 52 | 78 | 100 | 151 | 231 | 10366 | 36.20 |
| line length (code points) | 768964 | 0 | 28 | 52 | 78 | 100 | 151 | 231 | 10366 | 36.20 |
| line length, trimmed | 768964 | 0 | 21 | 44 | 71 | 91 | 141 | 223 | 10366 | 29.46 |
| function span (lines) | 63510 | 1 | 5 | 15 | 35 | 56 | 205 | 1496 | 52057 | 20.54 |
| function body (lines) | 43992 | 1 | 10 | 21 | 44 | 71 | 283 | 1851 | 52057 | 28.41 |
| formal parameters | 63510 | 0 | 0 | 1 | 2 | 3 | 6 | 9 | 26 | 0.75 |
| nesting level (control constructs) | 31349 | 1 | 1 | 2 | 3 | 4 | 6 | 11 | 15 | 1.86 |
| nesting level, `else if` not counted | 31349 | 1 | 1 | 2 | 3 | 4 | 5 | 7 | 9 | 1.70 |
| nesting level, absolute (no function reset) | 31349 | 1 | 1 | 2 | 4 | 4 | 7 | 11 | 15 | 1.89 |

Percentiles are nearest-rank on the ascending sorted sample (`index = ceil(p/100 * n) - 1`). Line length is counted in **UTF-16 code units**; the code-point variant is identical at every percentile, so no conclusion depends on that choice (the corpus contains no astral characters in source lines).

### Per-file maxima — why a per-line percentile is not a per-file rate

| per-file maximum of | min | p50 | p75 | p90 | p95 | p99 | max |
| --- | --- | --- | --- | --- | --- | --- | --- |
| longest line (chars) | 23 | 100 | 144 | 211 | 257 | 377 | 10366 |
| longest function (lines) | 0 | 54 | 189 | 550 | 980 | 2635 | 52057 |
| deepest nesting | 0 | 0 | 2 | 4 | 5 | 8 | 15 |
| deepest nesting, `else if` excluded | 0 | 0 | 2 | 4 | 5 | 6 | 9 |
| most parameters | 0 | 2 | 3 | 5 | 6 | 9 | 26 |

This table is the crux of D6. The **median file's longest line is 100 characters** — the spec's `line > 100` threshold is therefore tripped by half of all real files before any tuning is done, no matter how reasonable "5% of lines are long" sounds. The same holds for functions: the median file contains a function of 54 lines, so `function > 40 lines` is tripped by more than half of all files.

## 5. Threshold sweeps

Each row shows: % of files tripped (primary pool / production pool), median and mean occurrences per tripping file, share of the underlying population flagged, and findings per file.

### `deep-nesting` — block nesting depth >= 4

Sweep below uses the **recommended detection method** (tree-sitter, `else if` continuations do not add a level). The spec-method sweep is in the JSON under `rules["deep-nesting"].sweep`.

| threshold | % files tripped | % files (prod.) | median occ./tripping file | mean occ./tripping file | share of population flagged | total findings | findings per file |
| --- | --- | --- | --- | --- | --- | --- | --- |
| >= 3 | 15.94 | 17.77 | 5 | 18.37 | 17.58% of control-flow constructs (excluding `else if` continuations) | 5510 | 2.928 |
| >= 4 | 10.41 | 11.75 | 3 | 10.54 | 6.59% of control-flow constructs (excluding `else if` continuations) | 2066 | 1.098 |
| >= 5 | 5.37 | 6.15 | 2 | 6.28 | 2.02% of control-flow constructs (excluding `else if` continuations) | 634 | 0.337 |
| >= 6 | 1.91 | 2.21 | 1 | 5.22 | 0.60% of control-flow constructs (excluding `else if` continuations) | 188 | 0.100 |

### `long-line` — line longer than 100 characters

| threshold | % files tripped | % files (prod.) | median occ./tripping file | mean occ./tripping file | share of population flagged | total findings | findings per file |
| --- | --- | --- | --- | --- | --- | --- | --- |
| > 80 | 73.11 | 70.05 | 8 | 50.77 | 9.09% of lines | 69866 | 37.123 |
| > 100 | 49.15 | 43.36 | 6 | 40.69 | 4.89% of lines | 37634 | 19.997 |
| > 120 | 33.74 | 28.04 | 5 | 30.73 | 2.54% of lines | 19512 | 10.368 |
| > 140 | 26.30 | 22.14 | 4 | 21.49 | 1.38% of lines | 10637 | 5.652 |
| > 160 | 19.39 | 16.67 | 3 | 15.39 | 0.73% of lines | 5618 | 2.985 |

### `long-function` — function longer than 40 lines

| threshold | % files tripped | % files (prod.) | median occ./tripping file | mean occ./tripping file | share of population flagged | total findings | findings per file |
| --- | --- | --- | --- | --- | --- | --- | --- |
| > 20 | 68.23 | 64.64 | 3 | 9.18 | 18.57% of function-likes | 11791 | 6.265 |
| > 40 | 55.26 | 51.35 | 2 | 4.91 | 8.04% of function-likes | 5103 | 2.711 |
| > 60 | 47.61 | 43.85 | 2 | 3.20 | 4.52% of function-likes | 2870 | 1.525 |
| > 80 | 41.18 | 38.13 | 1 | 2.42 | 2.95% of function-likes | 1874 | 0.996 |
| > 100 | 37.14 | 34.69 | 1 | 2.05 | 2.25% of function-likes | 1430 | 0.760 |
| > 150 | 29.17 | 27.43 | 1 | 1.61 | 1.40% of function-likes | 886 | 0.471 |
| > 200 | 23.22 | 22.02 | 1 | 1.48 | 1.02% of function-likes | 648 | 0.344 |

### `loose-equality` — == or != instead of === / !==

Sweep below uses the **recommended detection method** (tree-sitter: binary_expression whose operator is == or !=). The spec-method sweep is in the JSON under `rules["loose-equality"].sweep`.

| threshold | % files tripped | % files (prod.) | median occ./tripping file | mean occ./tripping file | share of population flagged | total findings | findings per file |
| --- | --- | --- | --- | --- | --- | --- | --- |
| any | 3.51 | 4.06 | 1 | 2.23 | - | 147 | 0.078 |

### `var-declaration` — var declaration instead of let/const

| threshold | % files tripped | % files (prod.) | median occ./tripping file | mean occ./tripping file | share of population flagged | total findings | findings per file |
| --- | --- | --- | --- | --- | --- | --- | --- |
| any | 0.80 | 0.92 | 3 | 30.60 | - | 459 | 0.244 |

### `todo-comment` — TODO / FIXME / HACK comment

Sweep below uses the **recommended detection method** (tree-sitter: comment nodes whose text matches /\b(TODO|FIXME|HACK)\b/). The spec-method sweep is in the JSON under `rules["todo-comment"].sweep`.

| threshold | % files tripped | % files (prod.) | median occ./tripping file | mean occ./tripping file | share of population flagged | total findings | findings per file |
| --- | --- | --- | --- | --- | --- | --- | --- |
| any | 8.13 | 8.79 | 2 | 3.50 | - | 535 | 0.284 |

### `empty-catch` — empty catch block

| threshold | % files tripped | % files (prod.) | median occ./tripping file | mean occ./tripping file | share of population flagged | total findings | findings per file |
| --- | --- | --- | --- | --- | --- | --- | --- |
| any | 1.70 | 1.85 | 1 | 1.53 | - | 49 | 0.026 |

### `long-parameter-list` — more than 5 parameters

| threshold | % files tripped | % files (prod.) | median occ./tripping file | mean occ./tripping file | share of population flagged | total findings | findings per file |
| --- | --- | --- | --- | --- | --- | --- | --- |
| > 3 | 18.65 | 18.82 | 2 | 6.51 | 3.60% of function-likes | 2286 | 1.215 |
| > 4 | 11.42 | 11.69 | 2 | 5.49 | 1.86% of function-likes | 1180 | 0.627 |
| > 5 | 6.85 | 7.38 | 2 | 5.25 | 1.07% of function-likes | 677 | 0.360 |
| > 6 | 4.14 | 4.31 | 2 | 3.74 | 0.46% of function-likes | 292 | 0.155 |
| > 7 | 2.50 | 2.77 | 2 | 3.23 | 0.24% of function-likes | 152 | 0.081 |

### `console-statement` — console statement

Sweep below uses the **recommended detection method** (tree-sitter: member_expression whose object is the identifier `console`). The spec-method sweep is in the JSON under `rules["console-statement"].sweep`.

| threshold | % files tripped | % files (prod.) | median occ./tripping file | mean occ./tripping file | share of population flagged | total findings | findings per file |
| --- | --- | --- | --- | --- | --- | --- | --- |
| any | 4.99 | 5.72 | 1 | 2.27 | - | 213 | 0.113 |

## 6. Detection-method sensitivity (regex vs tree-sitter)

| rule | spec method | spec % files | spec occurrences | recommended method | rec % files | rec occurrences | effect |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `deep-nesting` | tree-sitter: nesting level of control-flow constructs (if/for/for-in/for-of/while/do/switch/try); a function boundary resets the counter | 12.54 | 3127 | tree-sitter, `else if` continuations do not add a level | 10.41 | 2066 | 2.13 pp fewer files, 1061 fewer occurrences |
| `loose-equality` | regex /(?<![=!<>])==(?!=)\|(?<![=!<>])!=(?!=)/g over the raw source | 4.94 | 247 | tree-sitter: binary_expression whose operator is == or != | 3.51 | 147 | 1.43 pp fewer files, 100 fewer occurrences |
| `todo-comment` | regex /\b(TODO\|FIXME\|HACK)\b/g over the raw source | 8.45 | 546 | tree-sitter: comment nodes whose text matches /\b(TODO\|FIXME\|HACK)\b/ | 8.13 | 535 | 0.32 pp fewer files, 11 fewer occurrences |
| `console-statement` | regex /\bconsole\s*\./g over the raw source | 8.55 | 530 | tree-sitter: member_expression whose object is the identifier `console` | 4.99 | 213 | 3.56 pp fewer files, 317 fewer occurrences |

The spec words `loose-equality`, `todo-comment` and `console-statement` as plain-text searches. Over a real corpus that over-reports badly: the `console` regex matches `console.` inside strings and comments, and the `==` regex matches `==` inside strings and comments. (`deep-nesting` is a tree-sitter rule in both columns; its two columns differ only in how `else if` is counted.) CodeTint already parses the file with tree-sitter to tint it, so the AST is available for free — the rules should use it. The measurement above is the size of that win.

Other cross-checks (primary pool):

| check | value |
| --- | --- |
| `var`: tree-sitter vs regex | 459 occurrences in 15 files (tree-sitter) vs 1237 occurrences in 110 files (regex) — the regex finds 2.69x more occurrences and 7.33x more files, because it also matches `var` inside strings, comments and identifiers |
| `TODO/FIXME/HACK`: whole file vs comment nodes only | 546 occurrences in 159 files (whole file) vs 535 in 153 (comments only); case-insensitive matching would add 479 more |
| `empty catch`: comment-only body vs literally empty body | 49 comment-only bodies counted as empty vs 30 literally empty, in 32 files |

## 7. `else if` sensitivity for the nesting rule

tree-sitter-typescript parses `else if` as `if_statement -> else_clause -> if_statement`, so a naive depth counter charges an `else if` one extra nesting level. The corpus contains **1917 `else if` constructs in 272 files (14.45% of files)**.

| threshold | control constructs at/above threshold | of which `else if` | share |
| --- | --- | --- | --- |
| depth >= 3 | 6700 | 1309 | 19.54% |
| depth >= 4 | 3127 | 768 | 24.56% |
| depth >= 5 | 1432 | 426 | 29.75% |
| depth >= 6 | 638 | 218 | 34.17% |

At the spec's depth-4 threshold, **24.56%** of the constructs flagged are `else if` continuations rather than genuine nesting. Counting an `else if` at its parent branch's level drops the rule from 12.54% to 10.41% of files and from 3127 to 2066 findings, and lowers the observed maximum depth from 15 to 9.

## 8. Per-library breakdown at the recommended thresholds

| rule | threshold | ts % files | tsx % files | vue % files | svelte % files | all % files |
| --- | --- | --- | --- | --- | --- | --- |
| `deep-nesting` | >= 4 | 18.50 | 1.78 | 14.35 | 4.29 | 10.41 |
| `long-line` | > 120 | 71.17 | 22.57 | 7.69 | 8.57 | 33.74 |
| `long-function` | > 150 | 30.67 | 27.36 | 32.64 | 11.43 | 29.17 |
| `loose-equality` | any | 0.00 | 2.33 | 10.19 | 0.00 | 3.51 |
| `var-declaration` | any | 1.33 | 0.00 | 1.04 | 2.86 | 0.80 |
| `todo-comment` | any | 18.50 | 1.78 | 4.37 | 11.43 | 8.13 |
| `empty-catch` | any | 1.83 | 0.96 | 2.49 | 2.86 | 1.70 |
| `long-parameter-list` | > 6 | 11.67 | 0.00 | 1.66 | 0.00 | 4.14 |
| `console-statement` | any | 2.00 | 6.29 | 5.20 | 15.71 | 4.99 |

The per-library spread matters: `long-line` (at the recommended > 120) is 71.17% of TypeScript compiler files but 7.69% of Vue files (the Vue package uses a 100-column Prettier print width), and `console-statement` is 15.71% of Svelte files but 5.20% of Vue files. A threshold that is "too noisy" for one library can be reasonable for another, which is why the recommended values are set from the pooled distribution rather than from any single project.

## 9. Severity mapping

| severity | rule | rule fires on | why this tier |
| --- | --- | --- | --- |
| concern | `empty-catch` | 1.70% of files | rare and near-always a genuine defect (a swallowed exception). A hit is worth interrupting the user for. |
| concern | `var-declaration` | 0.80% of files | rare (0.80%, the only sub-1% rule) but defect-shaped: `var` is never intentional in new TypeScript, and when it fires it fires hard (mean 30.6 occurrences per tripping file). |
| warning | `deep-nesting` | 10.41% of files | fires on a tenth of files, is actionable, and its threshold is defensible at p95 of the level distribution. |
| warning | `console-statement` | 4.99% of files | actionable in library code (leftover debugging) but legitimate in scripts and CLI tools, so it warns rather than shouts. |
| warning | `loose-equality` | 3.51% of files | rare and almost always a genuine bug source, but only a warning because `==` is sometimes intentional (e.g. `x == null`). |
| warning | `long-parameter-list` | 4.14% of files | a design smell rather than a defect; the tightened threshold keeps it to 0.46% of functions. |
| info | `long-line` | 33.74% of files | pure style. Fires on a third of files, so it must not compete for attention with the defect-shaped rules. |
| info | `long-function` | 29.17% of files | pure style, and at 29.17% of files it is the second-noisiest rule; advisory only. |
| info | `todo-comment` | 8.13% of files | deliberate author markers, not smells. Reported separately from the smell rules. |

Tiering rule used: **concern** = fires on <2% of files and is near-always a real problem; **warning** = fires on <15% of files and is actionable; **info** = advisory, style-only, or fires on a large share of files.

## 10. Per-rule reasoning

### `deep-nesting` — block nesting depth >= 4

|  | spec | recommended |
| --- | --- | --- |
| threshold | >= 4 | >= 4 |
| % files tripped | 12.54 | 10.41 |
| % files tripped (production) | 14.15 | 11.75 |
| median occurrences per tripping file | 4 | 3 |
| total findings | 3127 | 2066 |
| findings per file (mean) | 1.662 | 1.098 |
| severity | - | warning |
| verdict | - | confirmed (detection method changed) |

KEPT at 4. The nesting level of 31349 control constructs has p50=1, p90=3, p95=4, p99=6, max=15. "depth >= 4" therefore flags 6.59% of constructs and trips 10.41% of files (11.75% of production files). 4 is exactly the p95 of the level distribution and is also ESLint's `max-depth` default, so the spec's number survives the measurement. One implementation correction is needed: 24.56% of the constructs the spec's counting would flag at depth 4 are `else if` continuations rather than real nesting (1917 such constructs in 272 files = 14.45% of files). Counting an `else if` at its parent branch's level (the recommended detection method) removes 40 files and 1061 findings, i.e. 12.54% -> 10.41% of files.

### `long-line` — line longer than 100 characters

|  | spec | recommended |
| --- | --- | --- |
| threshold | > 100 | > 120 |
| % files tripped | 49.15 | 33.74 |
| % files tripped (production) | 43.36 | 28.04 |
| median occurrences per tripping file | 6 | 5 |
| total findings | 37634 | 19512 |
| findings per file (mean) | 19.997 | 10.368 |
| severity | - | info |
| verdict | - | tightened |

TIGHTENED 100 -> 120. 100 is exactly the p95 of line length (100 chars), so as a LINE rule it flags 4.89% of lines - a defensible rate. But files in this corpus average 408.6 lines, so a 5%-of-lines rule still trips 49.15% of FILES - right on the ">50% of files = pure noise" line. The measured per-file maximum line length has p50=100 and p75=144: half of all real files already contain a line of at least 100 characters. 120 sits between p95 (100) and p99 (151) of line length: it flags 2.54% of lines and trips 33.74% of files (28.04% production), with a median of 5 long lines per tripping file. 140 is the available stricter step (26.30% of files, 1.38% of lines).

### `long-function` — function longer than 40 lines

|  | spec | recommended |
| --- | --- | --- |
| threshold | > 40 | > 150 |
| % files tripped | 55.26 | 29.17 |
| % files tripped (production) | 51.35 | 27.43 |
| median occurrences per tripping file | 2 | 1 |
| total findings | 5103 | 886 |
| findings per file (mean) | 2.711 | 0.471 |
| severity | - | info |
| verdict | - | refuted |

REFUTED 40 -> 150. Function-like spans have p50=5, p90=35, p95=56, p99=205, p99.9=1496, max=52057 lines. "> 40 lines" flags 8.04% of functions - a reasonable per-function rate - but it trips 55.26% of FILES, i.e. more than half the corpus, and it alone supplies 10.55% of the entire spec-threshold noise budget. By the task's own ">50% of files = pure noise" criterion the spec's 40 lines is noise. 150 flags 1.40% of functions (p99 = 205 lines, so this is just under p99) and trips 29.17% of files (27.43% production) with a median of 1 occurrence per tripping file - the rule stops spraying badges and starts pointing at one function.

### `loose-equality` — == or != instead of === / !==

|  | spec | recommended |
| --- | --- | --- |
| threshold | any | any |
| % files tripped | 4.94 | 3.51 |
| % files tripped (production) | 5.47 | 4.06 |
| median occurrences per tripping file | 2 | 1 |
| total findings | 247 | 147 |
| findings per file (mean) | 0.131 | 0.078 |
| severity | - | warning |
| verdict | - | confirmed (detection method changed) |

Threshold unchanged (any occurrence), but the DETECTION METHOD changes: the spec's regex over the raw source is replaced by the tree-sitter operator check. The regex over-counts because it also matches `==` inside strings and comments: 93 files / 247 occurrences by regex versus 66 files / 147 occurrences by tree-sitter; 27 files match the regex and contain no loose comparison at all, and 0 files contain a loose comparison the regex misses. At 3.51% of files (4.06% production) the rule is rare enough to be actionable: median 1 occurrence per tripping file.

### `var-declaration` — var declaration instead of let/const

|  | spec | recommended |
| --- | --- | --- |
| threshold | any | any |
| % files tripped | 0.80 | 0.80 |
| % files tripped (production) | 0.92 | 0.92 |
| median occurrences per tripping file | 3 | 3 |
| total findings | 459 | 459 |
| findings per file (mean) | 0.244 | 0.244 |
| severity | - | concern |
| verdict | - | confirmed |

Threshold unchanged. 0.80% of files (0.92% production) - nearly dead by the "<1% of files" criterion, and this is the only rule in that band. It is kept because it is defect-shaped: when it fires it fires hard (median 3, mean 30.60 occurrences per tripping file; median 25 in the TypeScript compiler), and `var` is never intentional in new TypeScript. A rule that fires on almost nothing but is almost always right is the highest-signal kind of rule, so it is scored `concern`, not disabled.

### `todo-comment` — TODO / FIXME / HACK comment

|  | spec | recommended |
| --- | --- | --- |
| threshold | any | any |
| % files tripped | 8.45 | 8.13 |
| % files tripped (production) | 9.16 | 8.79 |
| median occurrences per tripping file | 2 | 2 |
| total findings | 546 | 535 |
| findings per file (mean) | 0.290 | 0.284 |
| severity | - | info |
| verdict | - | confirmed (detection method changed) |

Threshold unchanged. 8.13% of files (8.79% production). TODO/FIXME/HACK are deliberate author markers, not code smells, so this rule is reported separately from the smell rules and scored `info` - the tool should surface them, not scold the author. Detection is narrowed from "the token appears anywhere in the file" to "the token appears inside a comment node" (159 files -> 153 files), which removes the 11 hits that live in string literals or code.

### `empty-catch` — empty catch block

|  | spec | recommended |
| --- | --- | --- |
| threshold | any | any |
| % files tripped | 1.70 | 1.70 |
| % files tripped (production) | 1.85 | 1.85 |
| median occurrences per tripping file | 1 | 1 |
| total findings | 49 | 49 |
| findings per file (mean) | 0.026 | 0.026 |
| severity | - | concern |
| verdict | - | confirmed |

Threshold unchanged. 1.70% of files (1.85% production), median 1 occurrence per tripping file. A swallowed exception is a real defect and the rule is rare enough that every hit is worth reading, hence `concern`. Implementation detail the measurement settles: 19 of the 49 hits have a body that contains only comments and 30 have a literally empty body - an implementation that treats "comment-only" as empty over-reports by 38.78%.

### `long-parameter-list` — more than 5 parameters

|  | spec | recommended |
| --- | --- | --- |
| threshold | > 5 | > 6 |
| % files tripped | 6.85 | 4.14 |
| % files tripped (production) | 7.38 | 4.31 |
| median occurrences per tripping file | 2 | 2 |
| total findings | 677 | 292 |
| findings per file (mean) | 0.360 | 0.155 |
| severity | - | warning |
| verdict | - | tightened |

TIGHTENED 5 -> 6. Formal-parameter counts have p50=0, p75=1, p90=2, p95=3, p99=6, p99.9=9, max=26. "> 5 parameters" already flags only 1.07% of functions - the spec's least noisy threshold - but it still trips 6.85% of files because long signatures cluster in the same big files. "> 6" (7+ parameters, p99 = 6) flags 0.46% of functions and trips 4.14% of files (4.31% production).

### `console-statement` — console statement

|  | spec | recommended |
| --- | --- | --- |
| threshold | any | any |
| % files tripped | 8.55 | 4.99 |
| % files tripped (production) | 7.69 | 5.72 |
| median occurrences per tripping file | 2 | 1 |
| total findings | 530 | 213 |
| findings per file (mean) | 0.282 | 0.113 |
| severity | - | warning |
| verdict | - | confirmed (detection method changed) |

Threshold unchanged, DETECTION METHOD changed: the spec's regex over the raw source is replaced by the tree-sitter `console` member expression. The regex counts any `console.` text, including inside strings and comments: 161 files / 530 occurrences by regex versus 94 files / 213 occurrences by tree-sitter, i.e. the regex inflates the file-level rate by 71.34%. At 4.99% of files (5.72% production) the rule stays useful: a `console.*` call in library code is almost always leftover debugging.

## 11. Caveats and outliers

- The corpus is TypeScript only (`ts` + `tsx`). The other five languages CodeTint supports are not represented, so the absolute rates should be re-measured if the rules ship for them.
- 11 files have a tree-sitter parse error; their metrics are partial but they are retained.
- The distribution is dominated by a few outliers: `corpus/ts/TypeScript-5.9.2/src/compiler/checker.ts` contains a genuine 52057-line function, and `corpus/ts/TypeScript-5.9.2/src/compiler/scanner.ts` a 10366-character line. Percentiles are unaffected (they are nearest-rank over 768964 lines), but means and maxima are.
- `.d.ts` files are excluded from the headline pool: they contain no runtime code and would inflate function counts with ambient declarations.
- The TypeScript compiler's own test fixtures (256 files) are kept in the headline pool but removed from the **production** sensitivity pool; every recommendation holds in both pools.
- The TODO/FIXME/HACK rule is a marker detector, not a smell detector, and is reported separately so that the "false-positive rate" of the smell rules is not diluted by an intentional-marker rule.

## 12. Reproduction

```
cd prototypes
node d6-thresholds.mjs
```

Writes `prototypes/out/d6-thresholds.json` (all raw numbers, including every per-file record) and `prototypes/out/d6-thresholds.md` (this document). Both are regenerated from the same run, so the prose and the data cannot disagree.

The measurement is deterministic: every field of the JSON is byte-identical between runs except `generatedAt`. `dataSha256` is the SHA-256 of the result object with `generatedAt` removed, so two runs can be checked with a single string comparison. This run: `3091f362deb73f8c36a2038f7ded4229640086ffa98a35b7e63fbfe8b108c9cb`.
