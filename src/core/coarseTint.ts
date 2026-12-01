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
import { mergeTiles, percentage } from './roles'
import type { AnalysisStats, CoarseVocabulary, Segment, SemanticRole } from './types'

/** The coarse tint over the whole Source. Segments tile it exactly. */
export function coarseTint(source: string, vocabulary: CoarseVocabulary): Segment[] {
  const segments: Segment[] = []
  for (const token of scanTokens(source)) {
    const role = roleFor(token.kind, source.slice(token.start, token.end), vocabulary)
    mergeTiles(segments, token.start, token.end, role, token.kind === 'whitespace' ? ['gap'] : [])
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

function roleFor(kind: string, text: string, vocabulary: CoarseVocabulary): SemanticRole {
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
      if (vocabulary.booleans.has(text)) return 'boolean'
      if (vocabulary.nulls.has(text)) return 'null'
      return vocabulary.keywords.has(text) ? 'keyword' : 'unknown'
    default:
      return 'unknown'
  }
}
