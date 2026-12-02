/**
 * CodeTint's domain types.
 *
 * The vocabulary follows `GLOSSARY.md`: a `Segment` is a contiguous span of
 * output text carrying one `SemanticRole`, and segments tile the output
 * exactly.
 */

/**
 * The semantic roles CodeTint paints.
 *
 * This is the closed set of seventeen roles the product ships: the role of a
 * named entity, a call, a type reference, an import, an export, the lexical
 * categories, and `unknown` for a span no query resolved.
 */
export const SEMANTIC_ROLES = [
  'definition',
  'call',
  'type-reference',
  'import',
  'export',
  'keyword',
  'operator',
  'punctuation',
  'property',
  'variable',
  'parameter',
  'string',
  'number',
  'boolean',
  'null',
  'comment',
  'unknown',
] as const

export type SemanticRole = (typeof SEMANTIC_ROLES)[number]

/**
 * The languages CodeTint can analyse.
 *
 * The v1 product ships four. Python is the fifth, and this union grows with
 * every language that lands. TSX is the TypeScript grammar with JSX: there
 * is no separate JSX language, because there is no separate JSX grammar.
 * JavaScript has a grammar of its own, because its node names differ from
 * the TypeScript ones and its rules are its own. JSON has a small grammar of
 * its own as well: the JSON grammar has no identifiers at all.
 */
import type { BudgetVerdict } from './budget'
import type { LanguageDetection, LanguageId } from '../languages/language'

export type { LanguageId }

/**
 * The language a result says it was analysed as.
 *
 * `unknown` is the honest answer when no grammar matched the input or when the
 * grammar that should have read it was not available. The result is still a
 * full result: the coarse lexical tint below tiles the Source, the outline and
 * the findings are empty rather than invented, and a diagnostic says why.
 */
export type AnalysisLanguage = LanguageId | 'unknown'

/**
 * A flag on a Segment.
 *
 * `gap` marks a segment that exists only so that the segments tile the
 * Source: the whitespace between two leaves, which tree-sitter does not give
 * a node. A gap carries no role and is not painted.
 */
export type SegmentFlag = 'gap'

/** A contiguous span of the Source carrying one SemanticRole. */
export type Segment = {
  /** Start offset in UTF-16 code units. */
  start: number
  /** End offset in UTF-16 code units, exclusive. */
  end: number
  role: SemanticRole
  /** What else is true of this segment. */
  flags: SegmentFlag[]
}

/** How much of the Source the tint covers. */
export type Coverage = {
  /** The Source's size in UTF-8 bytes. */
  totalBytes: number
  /** The size of the coloured part of the Source in UTF-8 bytes. */
  colouredBytes: number
  /** `colouredBytes / totalBytes`, as a percentage with two decimals. */
  colouredBytePct: number
}

export type AnalysisStats = {
  /** The number of leaf nodes in the syntax tree. */
  leaves: number
  /** The number of leaves that resolved to a role other than `unknown`. */
  coloured: number
  colouredPct: number
  unknownPct: number
  /** Leaves under an upstream `@none` marker - deliberately not coloured. */
  unknownExplicit: number
  /** Leaves no query resolved to - the only kind that is a defect. */
  unknownGap: number
  roleCounts: Record<string, number>
  coverage: Coverage
}

/**
 * The kinds of thing an Outline can hold.
 *
 * The Outline is the skeleton of the Source: the imports and exports at the
 * top, the named entities below them, and the members inside those. These are
 * the kinds the Outline speaks in.
 *
 * `rule` is what a stylesheet speaks in: a rule set, an at-rule and a
 * keyframes block are all rules.
 */
export const OUTLINE_KINDS = [
  'import',
  'export',
  'function',
  'method',
  'class',
  'interface',
  'type',
  'enum',
  'constant',
  'property',
  'rule',
] as const

export type OutlineKind = (typeof OUTLINE_KINDS)[number]

/**
 * One entry of the Outline.
 *
 * The entry points at a span of source, says what kind of thing it is, and
 * says where it is: the line it starts on and how many lines it spans. The
 * entries it contains are the things that really are inside it.
 */
export type OutlineNode = {
  /** What kind of thing this entry names. */
  kind: OutlineKind
  /** The name of the thing, as it is written in the Source. */
  name: string
  /** Start offset in UTF-16 code units. */
  start: number
  /** End offset in UTF-16 code units, exclusive. */
  end: number
  /** The 1-based line the entry starts on. */
  line: number
  /** How many lines the entry spans. */
  lineCount: number
  /** The entries this one contains. */
  children: OutlineNode[]
}

/**
 * The rules that find problems in the Source.
 *
 * Each rule is one check that detects one class of smell. The nine rules
 * below are the ones the spec publishes, with the thresholds it measured: the
 * thresholds the first draft used were noise, and were moved.
 */
export const FINDING_RULES = [
  'deep-nesting',
  'long-line',
  'long-function',
  'long-parameter-list',
  'loose-equality',
  'console-statement',
  'todo-comment',
  'empty-catch',
  'var-declaration',
] as const

export type FindingRule = (typeof FINDING_RULES)[number]

/**
 * How serious a finding is.
 *
 * The tiering is the spec's: `concern` fires on under 2 % of files and is
 * near-always a real problem, `warning` fires on under 15 % of files and is
 * actionable, and `info` is advice, or style only, or fires on a large share
 * of files.
 */
export const FINDING_SEVERITIES = ['info', 'warning', 'concern'] as const

export type FindingSeverity = (typeof FINDING_SEVERITIES)[number]

/**
 * Whether a rule finds a smell or a marker.
 *
 * A marker is a note the author left for themselves - a TODO, a FIXME, a
 * HACK. It is reported apart from the smells, so that it cannot dilute their
 * trip rate.
 */
export const FINDING_KINDS = ['smell', 'marker'] as const

export type FindingKind = (typeof FINDING_KINDS)[number]

/** What a rule measured. */
export type FindingFacts = {
  /** The value the rule found: a depth, a line length, a count. */
  actual?: number
  /** The limit the rule compares that value against. */
  limit?: number
}

/**
 * One detected problem.
 *
 * A finding carries the rule that found it, how serious that rule is, what
 * the rule measured, and the span of the Source it points at.
 */
export type Finding = {
  /** The rule that found it. */
  rule: FindingRule
  /** How serious the rule is. */
  severity: FindingSeverity
  /** Whether the rule finds a smell or a marker. */
  kind: FindingKind
  /** What the rule measured. */
  facts: FindingFacts
  /** Start offset in UTF-16 code units. */
  start: number
  /** End offset in UTF-16 code units, exclusive. */
  end: number
  /** The 1-based line the finding sits on. */
  line: number
}

/**
 * The problems the processing itself can have.
 *
 * The glossary's `Diagnostic` is a non-fatal problem with the processing
 * itself: a file that did not parse, a formatter that is missing a part. The
 * reader is told about it, and the processing carries on.
 */
export const DIAGNOSTIC_CODES = [
  'format.failed',
  'format.noFormatter',
  'format.partMissing',
  'input.tooLarge',
  'language.unknown',
  'parse.failed',
] as const

export type DiagnosticCode = (typeof DIAGNOSTIC_CODES)[number]

export type Diagnostic = {
  /** What kind of problem this is. */
  code: DiagnosticCode
  /** What went wrong, in the tool's own words. */
  detail: string
}

/** The words a coarse lexer recognises, supplied by the language layer. */
export type CoarseVocabulary = {
  keywords: ReadonlySet<string>
  booleans: ReadonlySet<string>
  nulls: ReadonlySet<string>
}

/**
 * The output of one analysis.
 *
 * The glossary's `AnalysisResult` is the complete output of one analysis: the
 * analysed text, its segments, outline, findings, diagnostics and
 * measurements. It carries no formatted text: a Format produces a new Source,
 * which is analysed in its own right.
 */
export type AnalysisResult = {
  /** The language the Source was analysed as. */
  language: AnalysisLanguage
  /** What detection saw for an automatic request, otherwise null. */
  detection: LanguageDetection | null
  /**
   * The text that was analysed.
   *
   * The offsets in the segments, the outline and the findings are offsets
   * into this text, so it travels with them: the interface shows this text,
   * and every place it points at is a place in it.
   */
  text: string
  /** The tinted Source. Segments tile it exactly: no gaps, no overlap. */
  segments: Segment[]
  /** The skeleton of the Source: what it defines, and what that contains. */
  outline: OutlineNode[]
  /** The problems the Source shows: the smells, and the markers. */
  findings: Finding[]
  /**
   * The non-fatal problems the processing itself had.
   *
   * A parse error, an input past the size budget, or a fallback to the coarse
   * tint: each is reported here, and the result above still stands.
   */
  diagnostics: Diagnostic[]
  /** What the analysis measured: coverage, leaf counts, role counts. */
  stats: AnalysisStats
  /** The size decision the analysis made for this source. */
  budget: BudgetVerdict
  /** True when the syntax tree contains an error node. */
  rootHasError: boolean
}
