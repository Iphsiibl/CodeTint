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
 * The v1 product ships four. The other three arrive with their own tickets,
 * and this union grows with them.
 */
export type LanguageId = 'typescript'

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
 * The output of one analysis.
 *
 * The glossary's `AnalysisResult` is the complete output of one analysis:
 * formatted text, segments, outline, findings and diagnostics. This is that
 * result, delivered as the tickets land. The tint and the outline (#3) ship
 * here; the findings (#4), the formatted text (#5) and the diagnostics (#11)
 * add their members to this same type.
 */
export type AnalysisResult = {
  /** The language the Source was analysed as. */
  language: LanguageId
  /** The tinted Source. Segments tile it exactly: no gaps, no overlap. */
  segments: Segment[]
  /** The skeleton of the Source: what it defines, and what that contains. */
  outline: OutlineNode[]
  /** What the analysis measured: coverage, leaf counts, role counts. */
  stats: AnalysisStats
  /** True when the syntax tree contains an error node. */
  rootHasError: boolean
}
