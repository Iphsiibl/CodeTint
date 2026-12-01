/**
 * Language detection.
 *
 * Language detection reads the Source, scores the candidate grammars against
 * what it can see, and returns the best match with a confidence value and the
 * alternatives it considered. It always runs before analysis and it is always
 * overridable: an explicit choice wins, and the interface never re-detects
 * after the reader has made one.
 *
 * The scoring is deliberately simple and deterministic. It masks strings and
 * comments - their contents say nothing about the language - and then looks
 * for evidence: declarations and control words for JavaScript, type syntax for
 * TypeScript, JSX for TSX, and a successful parse for JSON. A Source with no
 * evidence, such as a log or a stack trace, has no language.
 */
import { scanTokens } from './lexer'
import type { LanguageId } from './grammarRegistry'

export type LanguageCandidate = {
  language: LanguageId
  /** From 0 to 1. */
  confidence: number
}

export type LanguageDetection = {
  /** The best match, or null when no candidate has enough evidence. */
  language: LanguageId | null
  /** The best candidate's confidence, or 0 when there is none. */
  confidence: number
  /** Every candidate, best first. */
  alternatives: LanguageCandidate[]
}

/** Below this, the evidence is too thin to name a language. */
const MIN_CONFIDENCE = 0.1

/**
 * The candidate order, which is also the order ties are broken in.
 *
 * TSX comes first on purpose: a Source that shows JSX is TSX by definition,
 * and the two candidates can tie at full confidence once TypeScript's type
 * evidence is decisive.
 */
const CANDIDATES: LanguageId[] = ['tsx', 'typescript', 'javascript', 'json']

/**
 * Score the candidates and return the best match.
 *
 * This function is pure: the same Source always produces the same detection.
 */
export function detectLanguage(source: string): LanguageDetection {
  const visible = maskStringsAndComments(source)

  const javascript = scoreJavaScript(visible)
  const typescript = scoreTypeScript(visible)
  const scores: Record<LanguageId, number> = {
    typescript: normalize(typescript, 20),
    tsx: normalize(scoreTsx(source, javascript, typescript), 26),
    javascript: normalize(javascript, 16),
    json: normalize(scoreJson(source), 20),
  }
  const alternatives = CANDIDATES.map((language) => ({ language, confidence: scores[language] }))
  alternatives.sort((left, right) => right.confidence - left.confidence)

  const best = alternatives[0]!
  if (best.confidence < MIN_CONFIDENCE) {
    return { language: null, confidence: 0, alternatives }
  }
  return { language: best.language, confidence: best.confidence, alternatives }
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

function count(pattern: RegExp, text: string): number {
  const matches = text.match(pattern)
  return matches === null ? 0 : matches.length
}

function scoreJavaScript(text: string): number {
  let score = 0
  score += Math.min(6, count(/\b(?:const|let|var|function|class|import|export|new)\b/g, text))
  score += Math.min(
    4,
    count(/\b(?:if|else|for|while|switch|case|try|catch|finally|throw|return)\b/g, text),
  )
  if (text.includes('=>')) score += 2
  if (/\brequire\s*\(/.test(text)) score += 2
  if (/\bmodule\.exports\b/.test(text)) score += 2
  if (/\bconsole\./.test(text)) score += 1
  if (/#[A-Za-z_$][\w$]*/.test(text)) score += 1
  if (text.includes('{') && (text.includes(';') || text.includes('='))) score += 1
  return score
}

function scoreTypeScript(text: string): number {
  let score = 0
  if (/\b(?:interface|type|enum|namespace|declare|implements)\b/.test(text)) score += 6
  if (/\b(?:readonly|abstract|keyof|infer|satisfies)\b/.test(text)) score += 2
  if (/\bimport\s+type\b/.test(text)) score += 3
  if (/\b(?:public|private|protected)\s+[A-Za-z_$]/.test(text)) score += 2
  if (/\bas\s+(?:const|[A-Z][A-Za-z0-9_$]*)/.test(text)) score += 2

  // A `: string`-style annotation is syntax the JavaScript grammar does not
  // accept at all, so the first one is decisive evidence on its own: a short
  // snippet can carry nothing else that separates the two languages. A named
  // annotation is weaker evidence, because a ternary or an object literal can
  // look like one.
  const primitive = count(
    /:\s*(?:string|number|boolean|any|unknown|never|void|object|symbol|bigint)\b/g,
    text,
  )
  const named = count(/:\s*[A-Z][A-Za-z0-9_$]*(?:<[^<>]*>)?(?:\[\])?/g, text)
  if (primitive > 0) score += Math.min(16, 12 + (primitive - 1) * 2)
  score += Math.min(4, named)

  if (/<\s*[A-Z][A-Za-z0-9_$]*(?:\s*,[^<>]*)?>/.test(text)) score += 1
  if (/\?:\s*[A-Za-z_$]/.test(text)) score += 1
  return score
}

/**
 * TSX is TypeScript with JSX in it. It is only a candidate when the Source
 * shows JSX, because a generic or a comparison is not a element.
 */
function scoreTsx(source: string, javascript: number, typescript: number): number {
  if (!hasJsx(source)) return 0
  return javascript + typescript + 6
}

function hasJsx(source: string): boolean {
  if (source.includes('</') || source.includes('/>')) return true
  return /<[A-Za-z][\w.:-]*\s+[^<>]*=/.test(source)
}

function scoreJson(source: string): number {
  try {
    JSON.parse(source)
    return 20
  } catch {
    const trimmed = source.trim()
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return 0
    // A source that starts like JSON but does not parse is only weak
    // evidence: one point for the shape, up to six for quoted keys.
    const keys = count(/"[^"\r\n]+"\s*:/g, trimmed)
    return Math.min(20, 2 + Math.min(6, keys))
  }
}

function normalize(score: number, maximum: number): number {
  return Math.round(Math.min(1, score / maximum) * 1000) / 1000
}
