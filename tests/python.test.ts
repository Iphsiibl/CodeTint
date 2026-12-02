/**
 * Python.
 *
 * Python has its own grammar, its own community query set and its own
 * authored rules: the other languages' rules name node types the Python
 * grammar does not have, so they cannot be shared. These tests state what
 * Python does as a reader sees it - the roles, the outline, the findings -
 * and that the analysis of a Python file is as honest as the analysis of any
 * other language.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { analyze } from '../src/core/analyze'
import type { FindingFacts, FindingKind, FindingSeverity, SemanticRole } from '../src/core/types'
import { GRAMMARS } from '../src/languages/registry'
import { CLEAN_MODULE, FINDING_FIXTURES } from './fixtures/python-findings'
import { PYTHON_MODULE, PYTHON_NON_ASCII_MODULE } from './fixtures/python-module'
import { getGrammar } from './helpers/grammar'
import { findOutline, flattenOutline, roleAt } from './helpers/source'

/** The roles the fixture pins, in the order a reader works through the file. */
type ExpectedRole = {
  text: string
  occurrence: number
  role: SemanticRole
  why: string
}

const EXPECTED_ROLES: ExpectedRole[] = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'python-module.expected.json'), 'utf8'),
)

describe('analysing Python', () => {
  it('reads a Python module with the Python grammar', () => {
    const result = analyze(PYTHON_MODULE, 'python', getGrammar('python'))

    expect(result.language).toBe('python')
    expect(result.rootHasError).toBe(false)
  })

  it('tints with the Helix Python set and the rules this project owns', () => {
    // The community set is Helix's, and the authored rules are CodeTint's
    // own layer on top of it. Both are named here, so that an edit to one
    // cannot leave the other behind.
    expect(GRAMMARS.python.tintQueries).toEqual([
      'codetint/queries/helix/python__highlights.scm',
      'codetint/queries/helix/python__locals.scm',
      'codetint/queries/authored/python.scm',
    ])
  })

  it('uses only predicates the binding honours', () => {
    // A predicate the binding ignores is a rule that does not do what it
    // says, and it is ignored silently. The audit is what says so out loud.
    const audit = getGrammar('python').predicateAudit

    expect(audit.unsupported).toEqual([])
    expect(audit.used.length).toBeGreaterThan(0)
  })

  it('tiles the source exactly: no gap, no overlap, no inverted span', () => {
    const result = analyze(PYTHON_MODULE, 'python', getGrammar('python'))
    expect(result.segments.length).toBeGreaterThan(0)

    let cursor = 0
    for (const segment of result.segments) {
      expect(segment.start).toBe(cursor)
      expect(segment.end).toBeGreaterThan(segment.start)
      cursor = segment.end
    }
    expect(cursor).toBe(PYTHON_MODULE.length)
  })

  it('reproduces the source from every segment', () => {
    const result = analyze(PYTHON_MODULE, 'python', getGrammar('python'))
    const rendered = result.segments
      .map((segment) => PYTHON_MODULE.slice(segment.start, segment.end))
      .join('')
    expect(rendered).toBe(PYTHON_MODULE)
  })

  it('gives a role to every leaf of the module', () => {
    // A gap is a span no query resolved. The whitespace between two leaves is
    // always a gap - tree-sitter gives it no node - but a leaf that carries no
    // role is a defect.
    const result = analyze(PYTHON_MODULE, 'python', getGrammar('python'))
    expect(result.stats.unknownGap).toBe(0)
  })

  for (const expected of EXPECTED_ROLES) {
    it(`paints ${expected.text} (${expected.occurrence}) as ${expected.role}: ${expected.why}`, () => {
      const result = analyze(PYTHON_MODULE, 'python', getGrammar('python'))
      const role = roleAt(result.segments, PYTHON_MODULE, expected.text, expected.occurrence)

      expect(role, `no segment covers ${expected.text}`).toBe(expected.role)
    })
  }
})

describe('a Python module with a non-ASCII name', () => {
  it('reproduces the source from every segment', () => {
    // Python allows names outside the ASCII range, and the offsets the
    // analysis reports are UTF-16 code units. A name outside ASCII has to
    // survive both.
    const result = analyze(PYTHON_NON_ASCII_MODULE, 'python', getGrammar('python'))

    expect(result.rootHasError).toBe(false)
    const rendered = result.segments
      .map((segment) => PYTHON_NON_ASCII_MODULE.slice(segment.start, segment.end))
      .join('')
    expect(rendered).toBe(PYTHON_NON_ASCII_MODULE)
  })

  it('paints a non-ASCII name by what it is', () => {
    const result = analyze(PYTHON_NON_ASCII_MODULE, 'python', getGrammar('python'))

    expect(roleAt(result.segments, PYTHON_NON_ASCII_MODULE, 'grüße', 0)).toBe('definition')
    expect(roleAt(result.segments, PYTHON_NON_ASCII_MODULE, 'who', 0)).toBe('parameter')
  })
})

describe('the outline of a Python file', () => {
  it('lists what the file defines', () => {
    const result = analyze(PYTHON_MODULE, 'python', getGrammar('python'))

    // An import is named by the module it comes from.
    expect(findOutline(result.outline, 'os')?.kind).toBe('import')
    expect(findOutline(result.outline, 'pathlib')?.kind).toBe('import')
    // A module-level name in CONSTANT_CASE is a constant.
    expect(findOutline(result.outline, 'DEFAULT_LIMIT')?.kind).toBe('constant')
    // A function, a class and a method.
    expect(findOutline(result.outline, 'read_source')?.kind).toBe('function')
    expect(findOutline(result.outline, 'Cache')?.kind).toBe('class')
    expect(findOutline(result.outline, 'get')?.kind).toBe('method')
    // An `@property` is a property, and not a method.
    expect(findOutline(result.outline, 'size')?.kind).toBe('property')
  })

  it('nests the members of a class inside it', () => {
    const result = analyze(PYTHON_MODULE, 'python', getGrammar('python'))

    const cache = findOutline(result.outline, 'Cache')
    expect(cache?.children.map((child) => child.name)).toContain('get')
    expect(cache?.children.map((child) => child.name)).toContain('size')
  })

  it('leaves the local bindings out', () => {
    const result = analyze(PYTHON_MODULE, 'python', getGrammar('python'))
    const names = flattenOutline(result.outline).map((node) => node.name)

    expect(names).not.toContain('text')
    expect(names).not.toContain('key')
  })

  it('points every entry at the source it names', () => {
    const result = analyze(PYTHON_MODULE, 'python', getGrammar('python'))

    for (const node of flattenOutline(result.outline)) {
      expect(PYTHON_MODULE.slice(node.start, node.end), node.name).toContain(node.name)
      expect(node.end).toBeGreaterThan(node.start)
    }
  })
})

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
  readFileSync(join(__dirname, 'fixtures', 'python-findings.expected.json'), 'utf8'),
) as Record<string, Expected>

describe('the finding rules of Python', () => {
  for (const fixture of FINDING_FIXTURES) {
    it(`fires ${fixture.rule} on the fixture built for it`, () => {
      const result = analyze(fixture.source, 'python', getGrammar('python'))
      const rules = result.findings.map((finding) => finding.rule)
      expect(rules, fixture.rule).toContain(fixture.rule)
    })

    it(`fires only ${fixture.rule} on that fixture`, () => {
      const result = analyze(fixture.source, 'python', getGrammar('python'))
      expect(
        result.findings.map((finding) => finding.rule),
        fixture.rule,
      ).toEqual([fixture.rule])
    })

    it(`gives ${fixture.rule} the severity the specification sets`, () => {
      const result = analyze(fixture.source, 'python', getGrammar('python'))
      const finding = result.findings.find((one) => one.rule === fixture.rule)
      expect(finding, fixture.rule).toBeDefined()
      expect(finding?.severity, fixture.rule).toBe(EXPECTED[fixture.rule]?.severity)
    })

    it(`keeps ${fixture.rule} in the group it belongs to`, () => {
      const result = analyze(fixture.source, 'python', getGrammar('python'))
      const finding = result.findings.find((one) => one.rule === fixture.rule)
      expect(finding?.kind, fixture.rule).toBe(EXPECTED[fixture.rule]?.kind)
    })

    it(`points ${fixture.rule} at the source it found`, () => {
      const result = analyze(fixture.source, 'python', getGrammar('python'))
      const finding = result.findings.find((one) => one.rule === fixture.rule)
      expect(finding, fixture.rule).toBeDefined()
      const span = fixture.source.slice(finding!.start, finding!.end)
      expect(span, fixture.rule).toContain(EXPECTED[fixture.rule]?.span)
    })

    it(`counts what ${fixture.rule} measured`, () => {
      const result = analyze(fixture.source, 'python', getGrammar('python'))
      const finding = result.findings.find((one) => one.rule === fixture.rule)
      expect(finding?.facts, fixture.rule).toEqual(EXPECTED[fixture.rule]?.facts)
    })
  }

  it('fires nothing on a module with nothing wrong with it', () => {
    const result = analyze(CLEAN_MODULE, 'python', getGrammar('python'))
    expect(result.findings).toEqual([])
  })

  it('fires nothing on the module fixture', () => {
    const result = analyze(PYTHON_MODULE, 'python', getGrammar('python'))
    expect(result.findings).toEqual([])
  })

  it('never fires the four rules Python does not have', () => {
    // `var` and `catch` do not exist in Python, `console` is spelled
    // `print`, and a Python `==` is what a JavaScript `===` is. A rule about
    // a construct that is not there must stay silent, and it must stay
    // silent on a file that has all of them written as Python spells them.
    const source = `def compares(left, right):
    if left == right:
        try:
            print(left)
        except ValueError:
            pass
    return left
`
    const result = analyze(source, 'python', getGrammar('python'))

    expect(result.findings.map((finding) => finding.rule)).toEqual([])
  })
})
