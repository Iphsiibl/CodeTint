import { beforeAll, describe, expect, it } from 'vitest'
import { analyze } from '../src/core/analyze'
import type { FindingKind, FindingRule, FindingSeverity } from '../src/core/types'
import { FINDING_FIXTURES } from './fixtures/typescript-findings'
import { getGrammar } from './helpers/grammar'
import { loadReference, type ReferenceRule } from './helpers/reference'

/**
 * The share of files below which a rule is a concern, and below which it is
 * a warning.
 *
 * A rule that fires on under two files in a hundred is nearly always a real
 * problem, so it is a concern: the reader should look at it. One that fires
 * on a middle share of files is worth acting on, so it is a warning. One that
 * fires on a large share of files, or that only says a style, is info: advice
 * rather than a fault.
 */
const CONCERN_RATE = 2
const WARNING_RATE = 15

function severityForRate(rate: number, kind: FindingKind): FindingSeverity {
  // A marker is a note a person left, not a fault in the code, so it is
  // advice whatever share of files carries one.
  if (kind === 'marker') return 'info'
  if (rate < CONCERN_RATE) return 'concern'
  if (rate < WARNING_RATE) return 'warning'
  return 'info'
}

const reference = loadReference()

/** What the reference measured for a rule. */
function referenceRule(rule: string): ReferenceRule {
  const found = reference?.rules[rule]
  if (found === undefined) throw new Error(`the reference has no ${rule}`)
  return found
}

/** What each rule says about itself, taken from the analysis itself. */
function observedRules(): Map<FindingRule, { severity: FindingSeverity; kind: FindingKind }> {
  const observed = new Map<FindingRule, { severity: FindingSeverity; kind: FindingKind }>()
  for (const fixture of FINDING_FIXTURES) {
    const result = analyze(fixture.source, 'typescript', getGrammar())
    const finding = result.findings.find((one) => one.rule === fixture.rule)
    if (finding === undefined) throw new Error(`the fixture for ${fixture.rule} fired nothing`)
    observed.set(fixture.rule, { severity: finding.severity, kind: finding.kind })
  }
  return observed
}

describe.skipIf(reference === null)('the severity of each rule', () => {
  const observed = new Map<FindingRule, { severity: FindingSeverity; kind: FindingKind }>()

  beforeAll(() => {
    for (const [rule, found] of observedRules()) {
      observed.set(rule, found)
    }
  })

  for (const rule of Object.keys(reference?.rules ?? {}) as FindingRule[]) {
    it(`gives ${rule} the severity the reference settled on`, () => {
      expect(observed.get(rule)?.severity, rule).toBe(referenceRule(rule).severity)
    })

    it(`gives ${rule} the severity its share of files calls for`, () => {
      const rate = referenceRule(rule).primary.pctFilesTripped
      const kind = observed.get(rule)?.kind
      expect(kind, rule).toBeDefined()
      expect(severityForRate(rate, kind!), rule).toBe(observed.get(rule)?.severity)
    })
  }
})
