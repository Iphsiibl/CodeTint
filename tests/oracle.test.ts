import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { getGrammar } from './helpers/grammar'
import { CORPUS_ROOT, FILE_LIMIT, findTypeScriptFiles } from './helpers/corpus'
import { analyze } from '../src/core/analyze'
import type { Segment } from '../src/core/types'
import { oracleTokens } from './helpers/oracle'

const files = findTypeScriptFiles(CORPUS_ROOT, FILE_LIMIT)

describe.skipIf(files.length === 0)('the role mapping against the TypeScript compiler API', () => {
  it('agrees with the compiler API on at least 98 % of the tokens', () => {
    let matched = 0
    let agree = 0
    let altAgree = 0
    let hardDisagreements = 0
    let offsetMismatches = 0
    let unmatched = 0
    let boundaryMismatches = 0

    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      const result = analyze(source, 'typescript', getGrammar())
      const segments = result.segments

      for (const token of oracleTokens(source)) {
        // The offsets must be the same coordinate system on both sides.
        if (source.slice(token.start, token.end) !== token.text) {
          offsetMismatches += 1
          continue
        }
        const segment = findSegment(segments, token.start, token.end)
        if (!segment) {
          unmatched += 1
          continue
        }
        // A boundary mismatch means the analyser puts a segment edge
        // INSIDE a token: the two sides disagree about where the token
        // starts or ends. This is the offset model being wrong, not the
        // taxonomy, so it is checked separately.
        if (boundariesInside(segments, token.start, token.end).length > 0) {
          boundaryMismatches += 1
        }
        matched += 1
        if (segment.role === token.label.role) agree += 1
        else if (token.label.alt && segment.role === token.label.alt) altAgree += 1
        else hardDisagreements += 1
      }
    }

    const strictPct = matched === 0 ? 0 : (agree / matched) * 100
    const hardPct = matched === 0 ? 0 : (hardDisagreements / matched) * 100

    console.log(
      `oracle: ${files.length} files, ${matched} tokens, strict ${strictPct.toFixed(2)} %, ` +
        `alternate ${altAgree}, hard ${hardDisagreements} (${hardPct.toFixed(2)} %)`,
    )

    expect(offsetMismatches).toBe(0)
    expect(unmatched).toBe(0)
    expect(boundaryMismatches).toBe(0)

    // The spec measures 99.04 % over 93 files, counting only the tokens the
    // two sides agree on outright.
    expect(strictPct).toBeGreaterThanOrEqual(98)
    expect(hardPct).toBeLessThanOrEqual(1)
  }, 180_000)
})

describe('the role mapping on a hand-written fixture', () => {
  it('gives the expected role to each token', () => {
    const source = `import { readFile } from 'node:fs/promises'
export function load(path: string): Promise<string> {
  return readFile(path, 'utf8')
}
`
    const result = analyze(source, 'typescript', getGrammar())
    const roles = new Map<string, string>()
    for (const segment of result.segments) {
      const text = source.slice(segment.start, segment.end)
      if (!roles.has(text)) roles.set(text, segment.role)
    }
    expect(roles.get('readFile')).toBe('import')
    expect(roles.get('load')).toBe('definition')
    expect(roles.get('path')).toBe('parameter')
    expect(roles.get('Promise')).toBe('type-reference')
  })
})

function findSegment(
  segments: readonly Segment[],
  start: number,
  end: number,
): Segment | undefined {
  for (const segment of segments) {
    if (segment.start <= start && end <= segment.end) return segment
  }
  return undefined
}

/**
 * The segment edges that fall strictly inside a span.
 *
 * An empty list means the analyser agrees with the span's own edges: it
 * neither cuts the span in half nor starts or stops in the middle of it.
 */
function boundariesInside(segments: readonly Segment[], start: number, end: number): number[] {
  const inside: number[] = []
  for (const segment of segments) {
    if (segment.end <= start || segment.start >= end) continue
    if (segment.start > start && segment.start < end) inside.push(segment.start)
    if (segment.end > start && segment.end < end) inside.push(segment.end)
  }
  return inside
}
