/**
 * The detection mechanism.
 *
 * A profile says which language it describes, the strongest score that
 * language can reach, and the evidence worth counting. This module owns the
 * counting, the masking and the normalisation; it holds no language's
 * vocabulary, no language's syntax and no language's name (CODING_STANDARDS,
 * rule 5). The data lives in `src/languages/profiles.ts`.
 *
 * The scoring is deliberately simple and deterministic. It masks strings and
 * comments - their contents say nothing about the language - and then looks
 * for evidence. A source with no evidence, such as a log or a stack trace, has
 * no language.
 */
import type { LanguageDetection, LanguageId } from '../languages/language'
import { scanTokens } from './lexer'

/** Evidence that is counted, and what each occurrence is worth. */
export type ScoreSignal =
  | {
      kind: 'count'
      /** A global-flag regular expression source. */
      pattern: string
      /** Points per match. */
      weight: number
      /** The most matches that count. Unlimited when omitted. */
      cap?: number
      /** Which text to search. Defaults to the masked source. */
      against?: 'source' | 'visible'
    }
  | {
      kind: 'progressive'
      pattern: string
      /** Points for the first match. */
      start: number
      /** Points added for each further match. */
      step: number
      /** The most this signal can contribute. */
      ceiling: number
      against?: 'source' | 'visible'
    }
  | {
      kind: 'dataFormat'
      /** Points for input the profile can read as its own data format. */
      weight: number
      /** Whether the source is valid input for that format. */
      parses: (source: string) => boolean
      /** The shape input that does not parse must have to score at all. */
      shapePattern: string
      shapeWeight: number
      /** Quoted keys are weaker evidence than a successful parse. */
      keyPattern: string
      keyWeight: number
      keyCap: number
      ceiling: number
    }

/** One candidate language and the evidence that names it. */
export type DetectionProfile = {
  language: LanguageId
  /** The raw score that normalises to 1. */
  maximum: number
  /** Languages whose evidence also supports this one, such as TSX over TypeScript. */
  bases?: readonly LanguageId[]
  /** A pattern the source must match before this profile scores at all. */
  requires?: string
  signals: readonly ScoreSignal[]
}

/** Below this, the evidence is too thin to name a language. */
export const MIN_DETECTION_CONFIDENCE = 0.1

/** Score the profiles and return the best match. Pure. */
export function detectWithProfiles(
  source: string,
  profiles: readonly DetectionProfile[],
  minimum = MIN_DETECTION_CONFIDENCE,
): LanguageDetection {
  const visible = maskStringsAndComments(source)
  const byLanguage = new Map(profiles.map((profile) => [profile.language, profile]))
  const rawScores = new Map<LanguageId, number>()
  const scoring = new Set<LanguageId>()

  const rawScore = (profile: DetectionProfile): number => {
    const cached = rawScores.get(profile.language)
    if (cached !== undefined) return cached
    // A cycle would otherwise recurse forever; no profile graph here has one.
    if (scoring.has(profile.language)) return 0
    if (profile.requires !== undefined && !matches(profile.requires, source)) {
      rawScores.set(profile.language, 0)
      return 0
    }
    scoring.add(profile.language)

    let score = 0
    for (const base of profile.bases ?? []) {
      const baseProfile = byLanguage.get(base)
      if (baseProfile) score += rawScore(baseProfile)
    }
    for (const signal of profile.signals) {
      score += signalScore(signal, source, visible)
    }
    scoring.delete(profile.language)
    rawScores.set(profile.language, score)
    return score
  }

  const alternatives = profiles
    .map((profile) => ({
      language: profile.language,
      confidence: normalize(rawScore(profile), profile.maximum),
    }))
    .sort((left, right) => right.confidence - left.confidence)

  const best = alternatives[0]
  if (best === undefined || best.confidence < minimum) {
    return { language: null, confidence: 0, alternatives }
  }
  return { language: best.language, confidence: best.confidence, alternatives }
}

function signalScore(signal: ScoreSignal, source: string, visible: string): number {
  if (signal.kind === 'dataFormat') return dataFormatScore(signal, source)

  const text = signal.against === 'source' ? source : visible
  const matches = countMatches(signal.pattern, text)
  if (signal.kind === 'count') {
    return Math.min(signal.cap ?? Number.POSITIVE_INFINITY, matches) * signal.weight
  }
  if (matches === 0) return 0
  return Math.min(signal.ceiling, signal.start + (matches - 1) * signal.step)
}

/**
 * Blank out strings and comments, keeping the offsets and the line breaks.
 *
 * A string in a log line is text, not evidence of a string-handling language;
 * a comment's words are prose, not syntax.
 */
function maskStringsAndComments(source: string): string {
  const parts: string[] = []
  let cursor = 0
  for (const token of scanTokens(source)) {
    if (token.kind !== 'string' && token.kind !== 'comment') continue
    parts.push(source.slice(cursor, token.start))
    parts.push(source.slice(token.start, token.end).replace(/[^\r\n]/g, ' '))
    cursor = token.end
  }
  parts.push(source.slice(cursor))
  return parts.join('')
}

function countMatches(pattern: string, text: string): number {
  const matches = text.match(new RegExp(pattern, 'g'))
  return matches === null ? 0 : matches.length
}

function matches(pattern: string, text: string): boolean {
  return new RegExp(pattern).test(text)
}

function dataFormatScore(
  signal: Extract<ScoreSignal, { kind: 'dataFormat' }>,
  source: string,
): number {
  if (signal.parses(source)) return signal.weight
  if (!matches(signal.shapePattern, source)) return 0
  // A source that starts like the format but does not parse is only weak
  // evidence: some points for the shape, a few more for quoted keys.
  const keys = countMatches(signal.keyPattern, source)
  return Math.min(
    signal.ceiling,
    signal.shapeWeight + Math.min(signal.keyCap, keys) * signal.keyWeight,
  )
}

function normalize(score: number, maximum: number): number {
  return Math.round(Math.min(1, score / maximum) * 1000) / 1000
}
