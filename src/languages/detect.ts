/**
 * Language detection.
 *
 * The mechanism is the core's generic scorer; the evidence is this layer's
 * data. Detection always runs before analysis for an automatic request, and it
 * is always overridable: an explicit choice wins, and the interface never
 * re-detects after the reader has made one.
 */
import type { LanguageDetection } from './language'
import { detectWithProfiles } from '../core/languageScore'
import { DETECTION_PROFILES } from './profiles'

export type { LanguageCandidate, LanguageDetection } from './language'

/** Score the known profiles and return the best match. Pure. */
export function detectLanguage(source: string): LanguageDetection {
  return detectWithProfiles(source, DETECTION_PROFILES)
}
