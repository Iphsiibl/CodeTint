import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { analyze } from '../src/core/analyze'
import type { FindingFacts, FindingKind, FindingSeverity } from '../src/core/types'
import { FINDING_RULES } from '../src/core/types'
import { CLEAN_MODULE, FINDING_FIXTURES } from './fixtures/typescript-findings'
import { getGrammar } from './helpers/grammar'

/**
 * What each rule is expected to say about its fixture.
 *
 * The expectations live in a file beside the fixtures, so that the numbers in
 * them - the severities the specification sets, and what each rule measured -
 * are read rather than written out again in the test.
 */
type Expected = {
  severity: FindingSeverity
  kind: FindingKind
  facts: FindingFacts
  span: string
}

const EXPECTED: Record<string, Expected> = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'typescript-findings.expected.json'), 'utf8'),
) as Record<string, Expected>

/** What the expectation file says about a rule. */
function expectedFor(rule: string): Expected {
  const expected = EXPECTED[rule]
  if (expected === undefined) throw new Error(`the expectation file has no ${rule}`)
  return expected
}

describe('the finding rules', () => {
  for (const fixture of FINDING_FIXTURES) {
    it(`fires ${fixture.rule} on the fixture built for it`, () => {
      const result = analyze(fixture.source, 'typescript', getGrammar())
      const rules = result.findings.map((finding) => finding.rule)
      expect(rules, fixture.rule).toContain(fixture.rule)
    })

    it(`fires only ${fixture.rule} on that fixture`, () => {
      const result = analyze(fixture.source, 'typescript', getGrammar())
      expect(
        result.findings.map((finding) => finding.rule),
        fixture.rule,
      ).toEqual([fixture.rule])
    })

    it(`gives ${fixture.rule} the severity the specification sets`, () => {
      const result = analyze(fixture.source, 'typescript', getGrammar())
      const finding = result.findings.find((one) => one.rule === fixture.rule)
      expect(finding, fixture.rule).toBeDefined()
      expect(finding?.severity, fixture.rule).toBe(expectedFor(fixture.rule).severity)
    })

    it(`keeps ${fixture.rule} in the group it belongs to`, () => {
      const result = analyze(fixture.source, 'typescript', getGrammar())
      const finding = result.findings.find((one) => one.rule === fixture.rule)
      expect(finding?.kind, fixture.rule).toBe(expectedFor(fixture.rule).kind)
    })

    it(`points ${fixture.rule} at the source it found`, () => {
      const result = analyze(fixture.source, 'typescript', getGrammar())
      const finding = result.findings.find((one) => one.rule === fixture.rule)
      expect(finding, fixture.rule).toBeDefined()
      const span = fixture.source.slice(finding!.start, finding!.end)
      expect(span, fixture.rule).toContain(expectedFor(fixture.rule).span)
    })

    it(`counts what ${fixture.rule} measured`, () => {
      const result = analyze(fixture.source, 'typescript', getGrammar())
      const finding = result.findings.find((one) => one.rule === fixture.rule)
      expect(finding?.facts, fixture.rule).toEqual(expectedFor(fixture.rule).facts)
    })
  }

  it('fires nothing on a module with nothing wrong with it', () => {
    const result = analyze(CLEAN_MODULE, 'typescript', getGrammar())
    expect(result.findings).toEqual([])
  })

  it('fires console-statement on a console written with brackets', () => {
    const source = `export function usesConsole(): void {
  console['log']('hello')
}
`
    const result = analyze(source, 'typescript', getGrammar())
    expect(result.findings.map((finding) => finding.rule)).toEqual(['console-statement'])
  })

  it('keeps the markers apart from the smells', () => {
    const markers = analyze(
      FINDING_FIXTURES.find((fixture) => fixture.rule === 'todo-comment')!.source,
      'typescript',
      getGrammar(),
    ).findings.filter((finding) => finding.kind === 'marker')
    const smells = analyze(
      FINDING_FIXTURES.find((fixture) => fixture.rule === 'var-declaration')!.source,
      'typescript',
      getGrammar(),
    ).findings.filter((finding) => finding.kind === 'smell')
    expect(markers.map((finding) => finding.rule)).toEqual(['todo-comment'])
    expect(smells.map((finding) => finding.rule)).toEqual(['var-declaration'])
  })

  it('names the line each finding sits on', () => {
    for (const fixture of FINDING_FIXTURES) {
      const result = analyze(fixture.source, 'typescript', getGrammar())
      for (const finding of result.findings) {
        const lines = fixture.source.slice(0, finding.start).split('\n').length
        expect(finding.line, `${fixture.rule} at ${finding.start}`).toBe(lines)
      }
    }
  })

  it('lists the findings in the order they sit in the source', () => {
    const source = FINDING_FIXTURES.map((fixture) => fixture.source).join('\n')
    const result = analyze(source, 'typescript', getGrammar())
    const starts = result.findings.map((finding) => finding.start)
    expect(starts).toEqual([...starts].sort((left, right) => left - right))
  })
})

describe('the findings', () => {
  it('covers every rule the specification names', () => {
    expect(FINDING_FIXTURES.map((fixture) => fixture.rule)).toEqual(FINDING_RULES)
  })
})
