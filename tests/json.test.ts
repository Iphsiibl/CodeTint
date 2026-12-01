/**
 * JSON.
 *
 * A JSON document has no names in it: every leaf is a key, a value or the
 * punctuation between them. These tests state what a reader sees - the key of
 * a member is a property, its value is coloured by the type it holds, and the
 * outline is the key structure - through the analysis seam only.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { analyze } from '../src/core/analyze'
import type { SemanticRole } from '../src/core/types'
import { getGrammar } from './helpers/grammar'
import { findOutline, flattenOutline, roleAt } from './helpers/source'

const SOURCE = readFileSync(join(__dirname, 'fixtures', 'json-module.json'), 'utf8')

/** The roles the fixture pins, in the order a reader works through the file. */
type ExpectedRole = {
  text: string
  occurrence: number
  role: SemanticRole
  why: string
}

const EXPECTED_ROLES: ExpectedRole[] = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'json-module.expected.json'), 'utf8'),
)

describe('analysing JSON', () => {
  it('tiles the source exactly: no gap, no overlap, no inverted span', () => {
    const result = analyze(SOURCE, 'json', getGrammar('json'))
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
    const result = analyze(SOURCE, 'json', getGrammar('json'))
    const rendered = result.segments
      .map((segment) => SOURCE.slice(segment.start, segment.end))
      .join('')
    expect(rendered).toBe(SOURCE)
  })

  it('parses the source without an error node', () => {
    const result = analyze(SOURCE, 'json', getGrammar('json'))
    expect(result.rootHasError).toBe(false)
  })

  it('gives every leaf a role, so nothing is left unclassified', () => {
    // Whitespace has no tree-sitter node at all, so it never becomes a leaf.
    // A leaf with no role is a token the rules do not know, and JSON has no
    // such token: both counters must be zero.
    const result = analyze(SOURCE, 'json', getGrammar('json'))
    expect(result.stats.unknownExplicit).toBe(0)
    expect(result.stats.unknownGap).toBe(0)
    expect(result.stats.colouredPct).toBe(100)
  })

  for (const expected of EXPECTED_ROLES) {
    it(`paints ${expected.text} (${expected.occurrence}) as ${expected.role}: ${expected.why}`, () => {
      const result = analyze(SOURCE, 'json', getGrammar('json'))
      const role = roleAt(result.segments, SOURCE, expected.text, expected.occurrence)

      expect(role, `no segment covers ${expected.text}`).toBe(expected.role)
    })
  }

  it('gives a key a different role from the value it holds', () => {
    // The whole point of the document view: the reader can tell the name of a
    // field from the string it holds without reading the punctuation.
    const result = analyze(SOURCE, 'json', getGrammar('json'))
    const key = roleAt(result.segments, SOURCE, 'name', 0)
    const value = roleAt(result.segments, SOURCE, 'codetint', 0)

    expect(key).toBe('property')
    expect(value).toBe('string')
    expect(key).not.toBe(value)
  })

  it('colours a string inside a nested array', () => {
    // The community set only reaches a string that is a DIRECT child of a pair
    // or an array. `[["deep"]]` is array -> array -> string, so without the
    // authored string rule the value had no role at all.
    const source = '{"matrix": [["deep"]]}'
    const result = analyze(source, 'json', getGrammar('json'))

    expect(roleAt(result.segments, source, 'deep', 0)).toBe('string')
    expect(result.stats.unknownGap).toBe(0)
  })
})

describe('the outline of a JSON document', () => {
  it('lists the top-level keys in the order they appear', () => {
    const result = analyze(SOURCE, 'json', getGrammar('json'))

    expect(result.outline.map((node) => node.name)).toEqual([
      'name',
      'version',
      'private',
      'license',
      'keywords',
      'dependencies',
      'scripts',
    ])
    expect(result.outline.map((node) => node.kind)).toEqual(result.outline.map(() => 'property'))
  })

  it('strips the quotes from a key label', () => {
    const result = analyze(SOURCE, 'json', getGrammar('json'))

    expect(findOutline(result.outline, 'name')).toBeDefined()
    expect(findOutline(result.outline, '"name"')).toBeUndefined()
  })

  it('nests the keys of a nested object inside the key that holds it', () => {
    const result = analyze(SOURCE, 'json', getGrammar('json'))
    const scripts = findOutline(result.outline, 'scripts')

    expect(scripts?.children.map((child) => child.name)).toEqual(['build', 'test'])
  })

  it('nests the keys of objects in an array inside the array key', () => {
    const result = analyze(SOURCE, 'json', getGrammar('json'))
    const dependencies = findOutline(result.outline, 'dependencies')

    expect(dependencies?.children.map((child) => child.name)).toEqual([
      'id',
      'level',
      'id',
      'level',
    ])
  })

  it('does not nest sibling keys inside each other', () => {
    // The keys of one object are siblings: a scalar member has no children,
    // and the members of the nested object and the array sit at the same
    // level rather than under a neighbouring key.
    const result = analyze(SOURCE, 'json', getGrammar('json'))

    for (const name of ['name', 'version', 'private', 'license', 'keywords']) {
      expect(findOutline(result.outline, name)?.children, name).toEqual([])
    }
  })

  it('points every entry at the source it names', () => {
    const result = analyze(SOURCE, 'json', getGrammar('json'))

    for (const node of flattenOutline(result.outline)) {
      expect(SOURCE.slice(node.start, node.end), node.name).toContain(node.name)
      expect(node.end).toBeGreaterThan(node.start)
      expect(node.line).toBeGreaterThan(0)
      expect(node.lineCount).toBeGreaterThan(0)
    }
  })
})

describe('the findings of a JSON document', () => {
  it('reports no smell in a well-formed document', () => {
    // JSON has no functions, no parameters and no console, so none of the
    // query-based rules can fire. A finding here would be a false positive.
    const result = analyze(SOURCE, 'json', getGrammar('json'))
    expect(result.findings).toEqual([])
  })

  it('still reports a line that is too long', () => {
    // The long-line rule reads the source, not the tree, so it applies to
    // every language - a one-line JSON document is a long line like any other.
    const source = `{"key": "${'x'.repeat(130)}"}\n`
    const result = analyze(source, 'json', getGrammar('json'))

    expect(result.rootHasError).toBe(false)
    expect(result.findings.map((finding) => finding.rule)).toContain('long-line')
  })
})
