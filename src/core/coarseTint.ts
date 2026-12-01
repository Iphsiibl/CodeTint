/**
 * The coarse tint.
 *
 * When no grammar matches the Source - a log, a stack trace, a plain-text
 * error message - the tool still owes the reader a tint that covers the text
 * and says what it can see. This is that tint: a small deterministic lexer
 * over strings, numbers, comments, keywords, operators and punctuation. It is
 * language-agnostic on purpose, so it belongs in the core rather than in any
 * one language's query set.
 *
 * The outline and the findings are not guessed at. The fallback result leaves
 * them empty and carries a diagnostic, so the interface can say what was and
 * was not done.
 */
import { measureCoverage } from './coverage'
import { scanTokens } from './lexer'
import type { AnalysisStats, Segment, SemanticRole } from './types'

/**
 * The words a language-agnostic reader can recognise.
 *
 * The set is deliberately the common core of the four languages plus the words
 * that make TypeScript visible: a word outside it is left `unknown`, which is
 * honest about not having a grammar to interpret it.
 */
const KEYWORDS = new Set([
  'abstract',
  'as',
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'declare',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'finally',
  'for',
  'from',
  'function',
  'get',
  'if',
  'implements',
  'import',
  'in',
  'infer',
  'instanceof',
  'interface',
  'keyof',
  'let',
  'namespace',
  'new',
  'of',
  'private',
  'protected',
  'public',
  'readonly',
  'return',
  'satisfies',
  'set',
  'static',
  'super',
  'switch',
  'this',
  'throw',
  'try',
  'type',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield',
])

const BOOLEANS = new Set(['true', 'false'])
const NULLS = new Set(['null'])

/** The coarse tint over the whole Source. Segments tile it exactly. */
export function coarseTint(source: string): Segment[] {
  const segments: Segment[] = []
  for (const token of scanTokens(source)) {
    const role = roleFor(token.kind, source.slice(token.start, token.end))
    append(segments, token.start, token.end, role, token.kind === 'whitespace')
  }
  return segments
}

/**
 * The statistics of the coarse tint.
 *
 * The tokens are the leaves. A gap is whitespace, not a defect, so it is not a
 * leaf and it is not counted as an unclassified one; an identifier the lexer
 * will not interpret is an explicit `unknown`.
 */
export function coarseStats(source: string, segments: readonly Segment[]): AnalysisStats {
  let leaves = 0
  let coloured = 0
  let unknown = 0
  const roleCounts: Record<string, number> = {}

  for (const segment of segments) {
    if (segment.flags.includes('gap')) continue
    leaves += 1
    roleCounts[segment.role] = (roleCounts[segment.role] ?? 0) + 1
    if (segment.role === 'unknown') unknown += 1
    else coloured += 1
  }

  return {
    leaves,
    coloured,
    colouredPct: percentage(coloured, leaves),
    unknownPct: percentage(unknown, leaves),
    unknownExplicit: unknown,
    unknownGap: 0,
    roleCounts,
    coverage: measureCoverage(source, segments),
  }
}

function roleFor(kind: string, text: string): SemanticRole {
  switch (kind) {
    case 'comment':
      return 'comment'
    case 'string':
      return 'string'
    case 'number':
      return 'number'
    case 'operator':
      return 'operator'
    case 'punctuation':
      return 'punctuation'
    case 'word':
      if (BOOLEANS.has(text)) return 'boolean'
      if (NULLS.has(text)) return 'null'
      return KEYWORDS.has(text) ? 'keyword' : 'unknown'
    default:
      return 'unknown'
  }
}

function percentage(part: number, total: number): number {
  return total === 0 ? 0 : +((part / total) * 100).toFixed(2)
}

/** Add a segment, merging it into the previous one when it continues it. */
function append(
  segments: Segment[],
  start: number,
  end: number,
  role: SemanticRole,
  gap: boolean,
): void {
  const previous = segments[segments.length - 1]
  if (
    previous !== undefined &&
    previous.end === start &&
    previous.role === role &&
    previous.flags.includes('gap') === gap
  ) {
    previous.end = end
    return
  }
  segments.push({ start, end, role, flags: gap ? ['gap'] : [] })
}
