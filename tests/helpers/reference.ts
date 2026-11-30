/**
 * The prototype's measured numbers, kept as the reference the rules answer to.
 *
 * The prototype measured every rule over a corpus of real code and wrote down
 * what it found. Those numbers are the specification's own acceptance
 * criteria, so the tests read them rather than writing them out again: a
 * change to the reference is a change to the specification, and it should be
 * a visible one.
 *
 * The file lives in the prototypes' output, because that is where the
 * measurement was made. It is committed, so the reference is there even when
 * the corpus itself is not.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export type ReferenceStats = {
  /** How many files the pool holds. */
  files: number
  /** How many of them the rule fired in. */
  tripped: number
  /** The share of the pool it fired in, as a percentage. */
  pctFilesTripped: number
  /** How many findings the rule made over the pool. */
  totalFindings: number
}

export type ReferenceRoot = {
  files: number
  tripped: number
  pct: number
}

export type ReferenceRule = {
  /** The threshold the rule was settled on. */
  threshold: number
  /** The severity the rule was given. */
  severity: string
  /** The numbers over the whole pool: every root of the corpus. */
  primary: ReferenceStats
  /** The numbers over the TypeScript root of the pool. */
  ts: ReferenceRoot
}

export type Reference = {
  rules: Record<string, ReferenceRule>
}

const REFERENCE_PATH = resolve('prototypes/out/d6-thresholds.json')

/** The measured numbers, or null when they are not there. */
export function loadReference(): Reference | null {
  if (!existsSync(REFERENCE_PATH)) return null
  const raw = JSON.parse(readFileSync(REFERENCE_PATH, 'utf8')) as {
    rules: Record<
      string,
      {
        recommendedThreshold: number
        recommendedSeverity: string
        recommendedStats: {
          primary: ReferenceStats & { byRoot: { ts: ReferenceRoot } }
          production: ReferenceStats
        }
      }
    >
  }
  const rules: Record<string, ReferenceRule> = {}
  for (const [id, rule] of Object.entries(raw.rules)) {
    rules[id] = {
      threshold: rule.recommendedThreshold,
      severity: rule.recommendedSeverity,
      primary: rule.recommendedStats.primary,
      ts: rule.recommendedStats.primary.byRoot.ts,
    }
  }
  return { rules }
}

/** Where the reference came from, for the message a failure carries. */
export const REFERENCE_SOURCE = join('prototypes', 'out', 'd6-thresholds.json')
