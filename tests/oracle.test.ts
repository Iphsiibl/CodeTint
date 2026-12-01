import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { getGrammar } from './helpers/grammar'
import {
  CORPUS_ROOT,
  FILE_LIMIT,
  JS_CORPUS_ROOT,
  TSX_CORPUS_ROOT,
  findJavaScriptFiles,
  findTsxFiles,
  findTypeScriptFiles,
} from './helpers/corpus'
import { analyze } from '../src/core/analyze'
import type { Segment } from '../src/core/types'
import { oracleTokens, type OracleLanguage } from './helpers/oracle'

const tsFiles = findTypeScriptFiles(CORPUS_ROOT, FILE_LIMIT)
const tsxFiles = findTsxFiles(TSX_CORPUS_ROOT, FILE_LIMIT)
const jsFiles = findJavaScriptFiles(JS_CORPUS_ROOT, FILE_LIMIT)

describe.skipIf(tsFiles.length === 0)(
  'the role mapping against the TypeScript compiler API',
  () => {
    it('agrees with the compiler API on at least 98 % of the tokens', () => {
      // The spec measures 99.04 % over 93 files, counting only the tokens the
      // two sides agree on outright.
      expectMeasurement('typescript', measure(tsFiles, 'typescript'))
    }, 180_000)
  },
)

describe.skipIf(tsxFiles.length === 0)('the role mapping against the compiler API on TSX', () => {
  it('agrees with the compiler API on at least 98 % of the tokens', () => {
    // JSX tag names are the hard part: the compiler labels a component
    // reference a type and an intrinsic element a variable, and the JSX rules
    // have to say the same thing.
    expectMeasurement('tsx', measure(tsxFiles, 'tsx'))
  }, 180_000)
})

describe.skipIf(jsFiles.length === 0)(
  'the role mapping against the compiler API on JavaScript',
  () => {
    it('agrees with the compiler API on at least 98 % of the tokens', () => {
      // The JavaScript stack is its own: the community queries it uses are the
      // ECMA ones plus the JavaScript ones, and the authored rules are the
      // JavaScript ones. They have to say the same thing as the compiler API
      // reads the same JavaScript.
      expectMeasurement('javascript', measure(jsFiles, 'javascript'))
    }, 180_000)
  },
)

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

type Measurement = {
  files: number
  matched: number
  altAgree: number
  hardDisagreements: number
  strictPct: number
  hardPct: number
  offsetMismatches: number
  unmatched: number
  boundaryMismatches: number
}

/**
 * The acceptance threshold the spec sets for every language: at least 98 % of
 * the tokens agree outright, no token is unmatched, no boundary is cut, and
 * fewer than 1 % of the tokens disagree with neither the primary nor the
 * alternate label.
 */
function expectMeasurement(label: OracleLanguage, measured: Measurement): void {
  console.log(
    `oracle (${label}): ${measured.files} files, ${measured.matched} tokens, ` +
      `strict ${measured.strictPct.toFixed(2)} %, alternate ${measured.altAgree}, ` +
      `hard ${measured.hardDisagreements} (${measured.hardPct.toFixed(2)} %)`,
  )
  expect(measured.offsetMismatches).toBe(0)
  expect(measured.unmatched).toBe(0)
  expect(measured.boundaryMismatches).toBe(0)
  expect(measured.strictPct).toBeGreaterThanOrEqual(98)
  expect(measured.hardPct).toBeLessThanOrEqual(1)
}

/** Measure one language's role mapping against the compiler API. */
function measure(files: readonly string[], language: OracleLanguage): Measurement {
  let matched = 0
  let agree = 0
  let altAgree = 0
  let hardDisagreements = 0
  let offsetMismatches = 0
  let unmatched = 0
  let boundaryMismatches = 0

  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    const result = analyze(source, language, getGrammar(language))
    const segments = result.segments

    for (const token of oracleTokens(source, language)) {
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
      // A boundary mismatch means the analyser puts a segment edge INSIDE a
      // token: the two sides disagree about where the token starts or ends.
      // This is the offset model being wrong, not the taxonomy, so it is
      // checked separately.
      if (boundariesInside(segments, token.start, token.end).length > 0) {
        boundaryMismatches += 1
      }
      matched += 1
      if (segment.role === token.label.role) agree += 1
      else if (token.label.alt && segment.role === token.label.alt) altAgree += 1
      else hardDisagreements += 1
    }
  }

  return {
    files: files.length,
    matched,
    altAgree,
    hardDisagreements,
    strictPct: matched === 0 ? 0 : (agree / matched) * 100,
    hardPct: matched === 0 ? 0 : (hardDisagreements / matched) * 100,
    offsetMismatches,
    unmatched,
    boundaryMismatches,
  }
}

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
