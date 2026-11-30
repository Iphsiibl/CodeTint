/**
 * How often each rule fires over real files.
 *
 * The specification sets each rule's trip rate over a corpus of four roots
 * (1,882 files of TypeScript, TSX, Vue and Svelte). The product analyses
 * TypeScript only, so this test measures the TypeScript root of that corpus
 * — every non-declaration `.ts` file under it, 600 of them — and answers to the
 * reference's counts for that same root. The numbers are the prototype's own
 * (D6 of the evidence report), read from the file the prototype wrote.
 *
 * The rates the specification publishes are over all four roots, and they are
 * not the rates of the TypeScript root: a long line is in 71.17 % of the
 * TypeScript files and in 33.74 % of the four-root corpus. The published
 * rates are pinned at the end of this file, against the artefact they came
 * from, so that the table the specification publishes and the artefact
 * cannot drift apart. Measuring them over the corpus needs the grammars of
 * the other three roots (issue #6–#8).
 *
 * A file counts once for a rule, however many times the rule fires in it: the
 * acceptance criterion is the share of files a rule fires in, not the number of
 * findings.
 *
 * One rule cannot be pinned this way. `loose-equality` fires in none of the
 * TypeScript files, so its count is zero: a false positive fails the test, but
 * a rule that stopped firing would not. The fixture in `tests/findings.test.ts`
 * is what holds that rule up.
 */
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { analyze } from '../src/core/analyze'
import type { FindingRule } from '../src/core/types'
import { CORPUS_ROOT, findAllTypeScriptFiles } from './helpers/corpus'
import { getGrammar } from './helpers/grammar'
import { loadReference, REFERENCE_SOURCE, type ReferenceRule } from './helpers/reference'

/**
 * How far a measurement may drift from the reference.
 *
 * The reference and this implementation measure the same thing over the same
 * files, so they should agree. A spread is allowed because the corpus is
 * downloaded rather than committed: a different build of it moves a count by a
 * file or two. A rule that has drifted further than that has changed what it
 * finds, which is the regression this test is here to catch.
 */
const TOLERANCE = 0.1

function withinTolerance(expected: number, actual: number): boolean {
  if (expected === 0) return actual === 0
  const spread = Math.round(expected * TOLERANCE)
  return actual >= expected - spread && actual <= expected + spread
}

const files = findAllTypeScriptFiles(CORPUS_ROOT)
const reference = loadReference()

/** What the reference measured for a rule. */
function referenceRule(rule: string): ReferenceRule {
  const found = reference?.rules[rule]
  if (found === undefined) throw new Error(`the reference has no ${rule}`)
  return found
}

describe.skipIf(files.length === 0 || reference === null)('the findings over the corpus', () => {
  const tripped: Record<string, number> = {}

  beforeAll(() => {
    const counts = new Map<string, number>()
    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      const result = analyze(source, 'typescript', getGrammar())
      // A file counts once for a rule, however many times the rule fires in
      // it: the acceptance criterion is the share of files a rule fires in.
      const fired = new Set(result.findings.map((finding) => finding.rule))
      for (const rule of fired) {
        counts.set(rule, (counts.get(rule) ?? 0) + 1)
      }
    }
    for (const [rule, count] of counts) tripped[rule] = count
  }, 300_000)

  it('reads the same files the reference read', () => {
    const expected = referenceRule('deep-nesting').ts.files
    expect(files.length).toBe(expected)
  })

  for (const rule of Object.keys(reference?.rules ?? {}) as FindingRule[]) {
    it(`fires ${rule} in about as many files as the reference did`, () => {
      const expected = referenceRule(rule).ts.tripped
      const actual = tripped[rule] ?? 0
      expect(
        withinTolerance(expected, actual),
        `${rule}: ${actual} files, expected about ${expected} (${REFERENCE_SOURCE})`,
      ).toBe(true)
    })
  }
})

/**
 * The trip rates the specification publishes.
 *
 * These are the rates over all four roots of the corpus. They are not the
 * rates of the TypeScript root, which is what the measurement above answers
 * to; they are pinned here so that the table the specification publishes and
 * the artefact the prototype wrote cannot drift apart unnoticed.
 */
const PUBLISHED_RATES: Record<FindingRule, number> = {
  'deep-nesting': 10.41,
  'long-line': 33.74,
  'long-function': 29.17,
  'long-parameter-list': 4.14,
  'loose-equality': 3.51,
  'console-statement': 4.99,
  'todo-comment': 8.13,
  'empty-catch': 1.7,
  'var-declaration': 0.8,
}

describe.skipIf(reference === null)('the published trip rates', () => {
  for (const [rule, rate] of Object.entries(PUBLISHED_RATES) as [FindingRule, number][]) {
    it(`measures ${rule} at the rate the specification publishes`, () => {
      expect(referenceRule(rule).primary.pctFilesTripped, rule).toBeCloseTo(rate, 2)
    })
  }
})
