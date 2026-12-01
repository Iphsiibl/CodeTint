/**
 * JavaScript.
 *
 * JavaScript has its own grammar, its own community query set and its own
 * authored role rules: the TypeScript rules name node types the JavaScript
 * grammar does not have, so they cannot be shared. These tests state what
 * JavaScript does as a reader sees it - the roles, the outline, the findings -
 * and that it agrees with the TypeScript stack where the two languages have
 * the same construct.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { analyze } from '../src/core/analyze'
import type { SemanticRole } from '../src/core/types'
import { getGrammar } from './helpers/grammar'
import { oracleTokens } from './helpers/oracle'
import {
  findOutline,
  findOutlineOfKind,
  flattenOutline,
  roleAt,
  roleOfSpan,
} from './helpers/source'

const SOURCE = readFileSync(join(__dirname, 'fixtures', 'javascript-module.js'), 'utf8')
const JSX_SOURCE = readFileSync(join(__dirname, 'fixtures', 'javascript-jsx-module.js'), 'utf8')

/** The roles the fixture pins, in the order a reader works through the file. */
type ExpectedRole = {
  text: string
  occurrence: number
  role: SemanticRole
  why: string
}

const EXPECTED_ROLES: ExpectedRole[] = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'javascript-module.expected.json'), 'utf8'),
)

const JSX_EXPECTED_ROLES: ExpectedRole[] = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'javascript-jsx-module.expected.json'), 'utf8'),
)

describe('analysing JavaScript', () => {
  it('tiles the source exactly: no gap, no overlap, no inverted span', () => {
    const result = analyze(SOURCE, 'javascript', getGrammar('javascript'))
    expect(result.segments.length).toBeGreaterThan(0)

    let cursor = 0
    for (const segment of result.segments) {
      expect(segment.start).toBe(cursor)
      expect(segment.end).toBeGreaterThan(segment.start)
      cursor = segment.end
    }
    expect(cursor).toBe(SOURCE.length)
  })

  it('reproduces the source from every segment', () => {
    const result = analyze(SOURCE, 'javascript', getGrammar('javascript'))
    const rendered = result.segments
      .map((segment) => SOURCE.slice(segment.start, segment.end))
      .join('')
    expect(rendered).toBe(SOURCE)
  })

  it('parses the source without an error node', () => {
    const result = analyze(SOURCE, 'javascript', getGrammar('javascript'))
    expect(result.rootHasError).toBe(false)
  })

  for (const expected of EXPECTED_ROLES) {
    it(`paints ${expected.text} (${expected.occurrence}) as ${expected.role}: ${expected.why}`, () => {
      const result = analyze(SOURCE, 'javascript', getGrammar('javascript'))
      const role = roleAt(result.segments, SOURCE, expected.text, expected.occurrence)

      expect(role, `no segment covers ${expected.text}`).toBe(expected.role)
    })
  }

  it('gives the same role to the same construct as TypeScript does', () => {
    // The two languages have the same code in them, and a reader should see
    // the same role in both. `this.count = count` is a member an assignment
    // writes to, and both stacks call it a property.
    const source = 'function f() { this.count = 1 }'
    const javascript = analyze(source, 'javascript', getGrammar('javascript'))
    const typescript = analyze(source, 'typescript', getGrammar('typescript'))

    expect(roleAt(javascript.segments, source, 'count', 0)).toBe(
      roleAt(typescript.segments, source, 'count', 0),
    )
  })

  it('agrees with the compiler API on every name in the file', () => {
    // The same file, read twice: once by this library, once by the TypeScript
    // compiler in JavaScript mode. Where the two disagree about what a name
    // is, the reader sees a role the compiler API would not have chosen.
    expect(disagreementsWithOracle(SOURCE)).toEqual([])
  })
})

describe('the outline of a JavaScript file', () => {
  it('lists what the file defines', () => {
    const result = analyze(SOURCE, 'javascript', getGrammar('javascript'))

    // An import is named by the module it imports from, not by the binding
    // it brings in.
    expect(findOutline(result.outline, 'node:fs')?.kind).toBe('import')
    expect(findOutline(result.outline, 'node:path')?.kind).toBe('import')
    expect(findOutline(result.outline, 'DEFAULT_LIMIT')?.kind).toBe('constant')
    expect(findOutline(result.outline, 'format')?.kind).toBe('function')
    expect(findOutline(result.outline, 'load')?.kind).toBe('function')
    expect(findOutline(result.outline, 'Cache')?.kind).toBe('class')
    expect(findOutline(result.outline, 'get')?.kind).toBe('method')
  })

  it('names an export clause after the name it passes on', () => {
    const result = analyze(SOURCE, 'javascript', getGrammar('javascript'))

    expect(findOutlineOfKind(result.outline, 'export', 'DEFAULT_LIMIT')).toBeDefined()
  })

  it('nests the members of a class inside it', () => {
    const result = analyze(SOURCE, 'javascript', getGrammar('javascript'))

    const cache = findOutline(result.outline, 'Cache')
    expect(cache?.children.map((child) => child.name)).toContain('get')
  })

  it('points every entry at the source it names', () => {
    const result = analyze(SOURCE, 'javascript', getGrammar('javascript'))

    for (const node of flattenOutline(result.outline)) {
      expect(SOURCE.slice(node.start, node.end), node.name).toContain(node.name)
      expect(node.end).toBeGreaterThan(node.start)
    }
  })

  it('leaves the local bindings out', () => {
    const result = analyze(SOURCE, 'javascript', getGrammar('javascript'))
    const names = flattenOutline(result.outline).map((node) => node.name)

    expect(names).not.toContain('count')
  })
})

describe('the findings of a JavaScript file', () => {
  it('reports the smells a JavaScript file can carry', () => {
    const source = `export function run() {
  console.log('running')
  // TODO: handle the failure
  if (a == b) {
    try {
      work()
    } catch (error) {}
  }
}
`
    const result = analyze(source, 'javascript', getGrammar('javascript'))
    expect(result.findings.map((finding) => finding.rule)).toEqual([
      'console-statement',
      'todo-comment',
      'loose-equality',
      'empty-catch',
    ])
  })

  it('counts the parameters of a JavaScript function', () => {
    // The limit is six parameters, so a wide signature is a finding and a
    // narrow one is not. JavaScript and TypeScript count the same way. The
    // rest parameter has to come last, or the source is not JavaScript at all:
    // these assertions also say both grammars parse it cleanly, so a recovered
    // error cannot make the count come out right.
    const wide = `export function wide(a, b = 1, { c }, [d], g, h, ...rest) {
  return a
}
`
    const narrow = `export function narrow(a, b = 1, { c }, [d], ...rest) {
  return a
}
`
    const wideResult = analyze(wide, 'javascript', getGrammar('javascript'))
    const narrowResult = analyze(narrow, 'javascript', getGrammar('javascript'))
    const typescriptResult = analyze(wide, 'typescript', getGrammar('typescript'))

    expect(wideResult.rootHasError).toBe(false)
    expect(narrowResult.rootHasError).toBe(false)

    const finding = wideResult.findings.find((one) => one.rule === 'long-parameter-list')
    expect(finding?.facts.actual).toBe(7)
    expect(narrowResult.findings.map((one) => one.rule)).not.toContain('long-parameter-list')
    expect(
      typescriptResult.findings.find((one) => one.rule === 'long-parameter-list')?.facts.actual,
    ).toBe(7)
  })
})

describe('a JavaScript file that holds JSX', () => {
  it('parses the JSX without an error node', () => {
    const result = analyze(JSX_SOURCE, 'javascript', getGrammar('javascript'))
    expect(result.rootHasError).toBe(false)
  })

  it('gives a role to every leaf of the JSX', () => {
    // A gap is a span no query resolved. The whitespace between two leaves is
    // always a gap - tree-sitter gives it no node - but a leaf that carries no
    // role is a defect. The JSX rules answer for the whole element: its
    // delimiters, its tags, its attributes and its text.
    const result = analyze(JSX_SOURCE, 'javascript', getGrammar('javascript'))
    expect(result.stats.unknownGap).toBe(0)
  })

  for (const expected of JSX_EXPECTED_ROLES) {
    it(`paints ${expected.text} (${expected.occurrence}) as ${expected.role}: ${expected.why}`, () => {
      const result = analyze(JSX_SOURCE, 'javascript', getGrammar('javascript'))
      const role = roleAt(result.segments, JSX_SOURCE, expected.text, expected.occurrence)

      expect(role, `no segment covers ${expected.text}`).toBe(expected.role)
    })
  }

  it('gives the same role to the same construct as TSX does', () => {
    // JSX in a `.js` file is the same construct as JSX in a `.tsx` file, and a
    // reader should see the same role in both.
    const javascript = analyze(JSX_SOURCE, 'javascript', getGrammar('javascript'))
    const tsx = analyze(JSX_SOURCE, 'tsx', getGrammar('tsx'))

    for (const name of ['article', 'className', 'Badge', 'Context', 'Provider', 'span']) {
      expect(roleAt(javascript.segments, JSX_SOURCE, name, 0), name).toBe(
        roleAt(tsx.segments, JSX_SOURCE, name, 0),
      )
    }
  })

  it('agrees with the compiler API on the names in the JSX', () => {
    // The compiler reads a `.js` file with JSX enabled, so the oracle can say
    // what every name in the JSX is: a component is a class reference, an
    // intrinsic element is a variable, and an attribute name is a property.
    expect(disagreementsWithOracle(JSX_SOURCE)).toEqual([])
  })
})

/**
 * Every name the compiler API labels differently from the painted segments.
 *
 * A disagreement is not a wrong role on its own — `token.label.alt` is the
 * second reading the compiler API accepts for a name. Only a role that matches
 * neither is a disagreement.
 */
function disagreementsWithOracle(source: string): string[] {
  const result = analyze(source, 'javascript', getGrammar('javascript'))

  return oracleTokens(source, 'javascript').flatMap((token) => {
    const role = roleOfSpan(result.segments, token.start, token.end)
    if (role === token.label.role || role === token.label.alt) return []
    return [`${token.text} at ${token.start}: ${role ?? 'nothing'} is not ${token.label.role}`]
  })
}
