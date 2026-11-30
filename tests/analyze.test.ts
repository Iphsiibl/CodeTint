import { describe, expect, it } from 'vitest'
import { getGrammar } from './helpers/grammar'
import { analyze } from '../src/core/analyze'
import type { Segment } from '../src/core/types'
import { NON_ASCII_MODULE, TYPESCRIPT_MODULE } from './fixtures/typescript-module'

const FIXTURE = TYPESCRIPT_MODULE

describe('analyze', () => {
  it('tiles the source exactly: no gap, no overlap, no inverted span', () => {
    const result = analyze(FIXTURE, 'typescript', getGrammar())
    expect(result.segments.length).toBeGreaterThan(0)

    let cursor = 0
    for (const segment of result.segments) {
      expect(segment.start).toBe(cursor)
      expect(segment.end).toBeGreaterThan(segment.start)
      cursor = segment.end
    }
    expect(cursor).toBe(FIXTURE.length)
  })

  it('reproduces the source from every segment', () => {
    const result = analyze(FIXTURE, 'typescript', getGrammar())
    const rendered = result.segments
      .map((segment) => FIXTURE.slice(segment.start, segment.end))
      .join('')
    expect(rendered).toBe(FIXTURE)
  })

  it('reproduces a source containing CJK text and emoji', () => {
    const result = analyze(NON_ASCII_MODULE, 'typescript', getGrammar())
    const rendered = result.segments
      .map((segment) => NON_ASCII_MODULE.slice(segment.start, segment.end))
      .join('')
    expect(rendered).toBe(NON_ASCII_MODULE)
  })

  it('gives a definition and its call sites different roles', () => {
    const source = `function greet(name: string) {
  return 'hi ' + name
}
greet('world')
`
    const result = analyze(source, 'typescript', getGrammar())
    const roles = roleOf(result.segments, source)
    expect(roles.get('greet')).toContain('definition')
    expect(roles.get('greet')).toContain('call')
    // The declaration and the call site are different colours.
    expect(roles.get('greet')).not.toBe('definition')
  })

  it('covers at least the measured 80.24 % of the bytes', () => {
    const result = analyze(FIXTURE, 'typescript', getGrammar())
    expect(result.stats.coverage.colouredBytePct).toBeGreaterThanOrEqual(80.24)
  })

  it('reports no unclassified leaf in a clean fixture', () => {
    const result = analyze(FIXTURE, 'typescript', getGrammar())
    expect(result.stats.unknownGap).toBe(0)
    expect(result.rootHasError).toBe(false)
  })
})

/** The roles of every token in the source, keyed by the token's text. */
function roleOf(segments: readonly Segment[], source: string): Map<string, Set<string>> {
  const roles = new Map<string, Set<string>>()
  for (const segment of segments) {
    const text = source.slice(segment.start, segment.end)
    if (!/^[A-Za-z_$][\w$]*$/.test(text)) continue
    const existing = roles.get(text)
    if (existing) existing.add(segment.role)
    else roles.set(text, new Set([segment.role]))
  }
  return roles
}
