/**
 * Degrading explicitly.
 *
 * The tool has two honest ways to fall short of a full analysis, and both of
 * them say so: an input with no matching grammar gets a coarse lexical tint,
 * and an input past the size budget keeps its tint but loses formatting and
 * most of its findings. Neither is an exception, and neither leaves the
 * Source untiled.
 */
import { describe, expect, it } from 'vitest'
import { analyze } from '../src/core/analyze'
import type { Segment, SemanticRole } from '../src/core/types'
import { getGrammar } from './helpers/grammar'

/** A log with a stack trace: a reader's input, not a grammar's. */
const LOG = `const status = "down" // retrying
Error: read ECONNREFUSED 127.0.0.1:5432
let n = 0xff
if (ready) { n => 2 }
const done = null
`

describe('coarse tint', () => {
  it('tiles a log and carries the plain lexical roles', () => {
    const result = analyze(LOG, 'unknown')
    assertTiles(result.segments, LOG)
    expect(result.language).toBe('unknown')
    expect(result.segments.length).toBeGreaterThan(0)

    expect(roleOfText(result.segments, LOG, 'const')).toBe('keyword')
    expect(roleOfText(result.segments, LOG, '"down"')).toBe('string')
    expect(roleOfText(result.segments, LOG, '// retrying')).toBe('comment')
    expect(roleOfText(result.segments, LOG, '127')).toBe('number')
    expect(roleOfText(result.segments, LOG, '0xff')).toBe('number')
    expect(roleOfText(result.segments, LOG, '=>')).toBe('operator')
    expect(roleOfText(result.segments, LOG, '(')).toBe('punctuation')
    expect(roleOfText(result.segments, LOG, 'null')).toBe('null')
  })

  it('reports why it fell back and keeps the outline and findings honest', () => {
    const result = analyze(LOG, 'unknown')
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain('language.unknown')
    expect(result.outline).toEqual([])
    expect(result.findings).toEqual([])
    expect(result.rootHasError).toBe(false)
  })

  it('measures coverage and leaves rather than reporting nothing', () => {
    const result = analyze(LOG, 'unknown')
    expect(result.stats.leaves).toBeGreaterThan(0)
    expect(result.stats.coloured).toBeGreaterThan(0)
    expect(result.stats.coverage.colouredBytePct).toBeGreaterThan(0)
    expect(result.stats.unknownGap).toBe(0)
  })

  it('covers every code unit of arbitrary text without throwing', () => {
    const samples = [
      '',
      'hello world',
      'const x = `😀 ${y}`',
      '\u0000\u0001\u0002binary-ish\uFFFD',
      '/* unterminated',
      "'unterminated\nnext",
      'a😀b\n',
      '\ud800 lone surrogate',
      'numbers 1 2.5 0b101 1e9 and strings "a\\"b"',
    ]

    for (const source of samples) {
      const result = analyze(source, 'unknown')
      assertTiles(result.segments, source)
      expect(result.text).toBe(source)
    }
  })

  it('degrades a known language when its grammar is not available', () => {
    const result = analyze(LOG, 'typescript', null)
    expect(result.language).toBe('unknown')
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain('language.unknown')
    assertTiles(result.segments, LOG)
  })
})

describe('size budget', () => {
  const LARGE = Array.from({ length: 80 }, (_, index) => `console.log(${index})`).join('\n')
  const TIGHT = { maxBytes: 10_000, maxLines: 10, maxFindings: 5 }

  it('reports oversized input, limits findings and still tints the source', () => {
    const result = analyze(LARGE, 'typescript', getGrammar(), { budget: TIGHT })

    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain('input.tooLarge')
    expect(result.findings).toHaveLength(5)
    expect(result.stats.leaves).toBeGreaterThan(0)
    expect(result.stats.coverage.colouredBytePct).toBeGreaterThan(0)
    assertTiles(result.segments, LARGE)
  })

  it('leaves a source under the budget alone', () => {
    const source = 'console.log(1)\nconsole.log(2)\n'
    const result = analyze(source, 'typescript', getGrammar(), {
      budget: { maxBytes: 10_000, maxLines: 10, maxFindings: 500 },
    })

    expect(result.diagnostics).toEqual([])
    expect(result.findings).toHaveLength(2)
  })
})

describe('parse failure', () => {
  it('reports a parse failure as a diagnostic rather than throwing', () => {
    const result = analyze('const broken = {', 'typescript', getGrammar())
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain('parse.failed')
    expect(result.rootHasError).toBe(true)
  })
})

/** Every code unit is covered exactly once, and no span is empty or inverted. */
function assertTiles(segments: readonly Segment[], source: string): void {
  let cursor = 0
  for (const segment of segments) {
    expect(segment.start).toBe(cursor)
    expect(segment.end).toBeGreaterThan(segment.start)
    cursor = segment.end
  }
  expect(cursor).toBe(source.length)
}

/** The role of the nth occurrence of `text`. */
function roleOfText(
  segments: readonly Segment[],
  source: string,
  text: string,
  occurrence = 0,
): SemanticRole | undefined {
  let index = -1
  for (let seen = 0; seen <= occurrence; seen += 1) {
    index = source.indexOf(text, index + 1)
    if (index === -1) throw new Error(`the source has no occurrence ${occurrence} of ${text}`)
  }
  const end = index + text.length
  return segments.find((segment) => segment.start <= index && end <= segment.end)?.role
}
