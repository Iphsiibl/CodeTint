/**
 * The languages the tool knows.
 *
 * This module is the one place that names a language. The core stays generic:
 * it takes an id, a vocabulary and a score table, and never spells a language
 * name or a keyword of one itself (CODING_STANDARDS, rule 5).
 */

/** A language with a grammar and a query set. */
export type LanguageId = 'typescript' | 'tsx' | 'javascript' | 'json' | 'python' | 'css'

/** What an analysis actually read the source as; `unknown` means the coarse tint. */
export type AnalysisLanguage = LanguageId | 'unknown'

/** What the reader asked for: one language, or detection. */
export type RequestedLanguage = LanguageId | 'auto'

/** One language detection considered, and how strongly it matched. */
export type LanguageCandidate = {
  language: LanguageId
  /** From 0 to 1. */
  confidence: number
}

/** The outcome of reading a source for evidence of a language. */
export type LanguageDetection = {
  /** The best match, or null when no candidate has enough evidence. */
  language: LanguageId | null
  /** The best candidate's confidence, or 0 when there is none. */
  confidence: number
  /** Every candidate, best first. */
  alternatives: LanguageCandidate[]
}
