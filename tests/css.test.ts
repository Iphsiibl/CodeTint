/**
 * CSS.
 *
 * CSS has its own grammar, its own community query set and its own authored
 * rules: the other languages' rules name node types the CSS grammar does
 * not have, so they cannot be shared. These tests state what CSS does as a
 * reader sees it - the roles, the outline, the findings - and that the
 * analysis of a stylesheet is as honest as the analysis of any other
 * language.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { analyze } from '../src/core/analyze'
import type { FindingFacts, FindingKind, FindingSeverity, SemanticRole } from '../src/core/types'
import { GRAMMARS } from '../src/languages/registry'
import { CLEAN_STYLESHEET, FINDING_FIXTURES } from './fixtures/css-findings'
import { CSS_MODULE } from './fixtures/css-module'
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
  readFileSync(join(__dirname, 'fixtures', 'css-module.expected.json'), 'utf8'),
)

describe('analysing CSS', () => {
  it('reads a stylesheet with the CSS grammar', () => {
    const result = analyze(CSS_MODULE, 'css', getGrammar('css'))

    expect(result.language).toBe('css')
    expect(result.rootHasError).toBe(false)
  })

  it('tints with the nvim CSS set and the rules this project owns', () => {
    // The community set is nvim-treesitter's, and the authored rules are
    // CodeTint's own layer on top of it. Both are named here, so that an
    // edit to one cannot leave the other behind.
    expect(GRAMMARS.css.tintQueries).toEqual([
      'codetint/queries/nvim/css__highlights.scm',
      'codetint/queries/authored/css.scm',
    ])
  })

  it('uses only predicates the binding honours', () => {
    // A predicate the binding ignores is a rule that does not do what it
    // says, and it is ignored silently. The audit is what says so out loud.
    const audit = getGrammar('css').predicateAudit

    expect(audit.unsupported).toEqual([])
    expect(audit.used.length).toBeGreaterThan(0)
  })

  it('tiles the source exactly: no gap, no overlap, no inverted span', () => {
    const result = analyze(CSS_MODULE, 'css', getGrammar('css'))
    expect(result.segments.length).toBeGreaterThan(0)

    let cursor = 0
    for (const segment of result.segments) {
      expect(segment.start).toBe(cursor)
      expect(segment.end).toBeGreaterThan(segment.start)
      cursor = segment.end
    }
    expect(cursor).toBe(CSS_MODULE.length)
  })

  it('reproduces the source from every segment', () => {
    const result = analyze(CSS_MODULE, 'css', getGrammar('css'))
    const rendered = result.segments
      .map((segment) => CSS_MODULE.slice(segment.start, segment.end))
      .join('')
    expect(rendered).toBe(CSS_MODULE)
  })

  it('gives a role to every leaf of the stylesheet', () => {
    // A gap is a span no query resolved. The whitespace between two leaves is
    // always a gap - tree-sitter gives it no node - but a leaf that carries no
    // role is a defect.
    const result = analyze(CSS_MODULE, 'css', getGrammar('css'))
    expect(result.stats.unknownGap).toBe(0)
  })

  for (const expected of EXPECTED_ROLES) {
    it(`paints ${expected.text} (${expected.occurrence}) as ${expected.role}: ${expected.why}`, () => {
      const result = analyze(CSS_MODULE, 'css', getGrammar('css'))
      const role = roleAt(result.segments, CSS_MODULE, expected.text, expected.occurrence)

      expect(role, `no segment covers ${expected.text}`).toBe(expected.role)
    })
  }
})

describe('the outline of a stylesheet', () => {
  it('lists the rules, the at-rules, the keyframes and the declarations', () => {
    const result = analyze(CSS_MODULE, 'css', getGrammar('css'))

    // A rule set is a rule, and it is named by its selector.
    expect(findOutline(result.outline, '.card')?.kind).toBe('rule')
    expect(findOutline(result.outline, '#main')?.kind).toBe('rule')
    // An at-rule is a rule too, and it is named by the keyword that
    // introduces it.
    expect(findOutline(result.outline, '@media')?.kind).toBe('rule')
    // A keyframes block is a rule, named by the animation.
    expect(findOutline(result.outline, 'fade')?.kind).toBe('rule')
    // A declaration is a property, named by the property it sets.
    expect(findOutline(result.outline, 'text-decoration')?.kind).toBe('property')
    // An import is an import, named by the file it brings in.
    expect(findOutline(result.outline, 'base.css')?.kind).toBe('import')
  })

  it('nests what a rule holds inside it', () => {
    const result = analyze(CSS_MODULE, 'css', getGrammar('css'))

    // The rule set inside the media query sits inside the media query.
    const media = findOutline(result.outline, '@media')
    expect(media?.children.map((child) => child.name)).toContain('.card')
    // And the declarations sit inside the rule set that holds them.
    const card = findOutline(result.outline, '.card')
    expect(card?.children.map((child) => child.name)).toContain('color')
    expect(card?.children.map((child) => child.name)).toContain('padding')
  })

  it('points every entry at the source it names', () => {
    const result = analyze(CSS_MODULE, 'css', getGrammar('css'))

    for (const node of flattenOutline(result.outline)) {
      expect(CSS_MODULE.slice(node.start, node.end), node.name).toContain(node.name)
      expect(node.end).toBeGreaterThan(node.start)
    }
  })
})

describe('the constructs a stylesheet is written with', () => {
  it('gives a role to every leaf of a stylesheet that uses the newer at-rules', () => {
    // The community query set predates `@layer` and `@scope`, and it does not
    // capture the word a media query is built from. The authored rules carry
    // them, and a leaf they do not reach is a gap in the tint.
    const source = `@media screen and (max-width: 100px) {
  .a { color: red; }
}
@layer base {
  .b { color: red; }
}
@scope (.card) {
  .c { color: red; }
}
`
    const result = analyze(source, 'css', getGrammar('css'))

    expect(result.rootHasError).toBe(false)
    expect(result.stats.unknownGap).toBe(0)
  })

  it('names an at-rule the grammar does not know by its keyword', () => {
    const source = `@layer base {
  .b { color: red; }
}
`
    const result = analyze(source, 'css', getGrammar('css'))

    expect(findOutline(result.outline, '@layer')?.kind).toBe('rule')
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
  readFileSync(join(__dirname, 'fixtures', 'css-findings.expected.json'), 'utf8'),
) as Record<string, Expected>

describe('the finding rules of CSS', () => {
  for (const fixture of FINDING_FIXTURES) {
    it(`fires ${fixture.rule} on the fixture built for it`, () => {
      const result = analyze(fixture.source, 'css', getGrammar('css'))
      const rules = result.findings.map((finding) => finding.rule)
      expect(rules, fixture.rule).toContain(fixture.rule)
    })

    it(`fires only ${fixture.rule} on that fixture`, () => {
      const result = analyze(fixture.source, 'css', getGrammar('css'))
      expect(
        result.findings.map((finding) => finding.rule),
        fixture.rule,
      ).toEqual([fixture.rule])
    })

    it(`gives ${fixture.rule} the severity the specification sets`, () => {
      const result = analyze(fixture.source, 'css', getGrammar('css'))
      const finding = result.findings.find((one) => one.rule === fixture.rule)
      expect(finding, fixture.rule).toBeDefined()
      expect(finding?.severity, fixture.rule).toBe(EXPECTED[fixture.rule]?.severity)
    })

    it(`keeps ${fixture.rule} in the group it belongs to`, () => {
      const result = analyze(fixture.source, 'css', getGrammar('css'))
      const finding = result.findings.find((one) => one.rule === fixture.rule)
      expect(finding?.kind, fixture.rule).toBe(EXPECTED[fixture.rule]?.kind)
    })

    it(`points ${fixture.rule} at the source it found`, () => {
      const result = analyze(fixture.source, 'css', getGrammar('css'))
      const finding = result.findings.find((one) => one.rule === fixture.rule)
      expect(finding, fixture.rule).toBeDefined()
      const span = fixture.source.slice(finding!.start, finding!.end)
      expect(span, fixture.rule).toContain(EXPECTED[fixture.rule]?.span)
    })

    it(`counts what ${fixture.rule} measured`, () => {
      const result = analyze(fixture.source, 'css', getGrammar('css'))
      const finding = result.findings.find((one) => one.rule === fixture.rule)
      expect(finding?.facts, fixture.rule).toEqual(EXPECTED[fixture.rule]?.facts)
    })
  }

  it('fires nothing on a stylesheet with nothing wrong with it', () => {
    const result = analyze(CLEAN_STYLESHEET, 'css', getGrammar('css'))
    expect(result.findings).toEqual([])
  })

  it('fires nothing on the stylesheet fixture', () => {
    const result = analyze(CSS_MODULE, 'css', getGrammar('css'))
    expect(result.findings).toEqual([])
  })

  it('never fires the seven rules CSS does not have', () => {
    // A stylesheet has no control flow, no functions, no parameters, no
    // `==`, no `console`, no `catch` and no `var`. A rule about a construct
    // that is not there must stay silent.
    const source = `.a {
  color: red;
}
`
    const result = analyze(source, 'css', getGrammar('css'))

    expect(result.findings.map((finding) => finding.rule)).toEqual([])
  })
})
