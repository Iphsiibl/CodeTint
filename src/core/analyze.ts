/**
 * The analysis seam.
 *
 * `analyze(source, language, grammar, options)` is the one pure function the
 * whole application is built on. It takes text, a language, the grammar to
 * read it with, and the size budget, and returns the tinted segments, the
 * outline, the findings, the diagnostics and the statistics.
 *
 * It knows nothing about colours, about the interface, or about the DOM, and
 * it reads no ambient state: the grammar is an input, not something it looks
 * up. When there is no grammar to hand - the language is unknown, or the
 * grammar could not be loaded - it falls back to the coarse lexical tint
 * instead of failing.
 *
 * The offsets in the result are UTF-16 code units, because that is what the
 * tree-sitter binding reports (evidence report, section D3). Coverage is
 * reported in UTF-8 bytes.
 */
import {
  DEFAULT_SIZE_BUDGET,
  budgetVerdict,
  utf8Size,
  type BudgetVerdict,
  type SizeBudget,
} from './budget'
import { coarseStats, coarseTint } from './coarseTint'
import { measureCoverage } from './coverage'
import { buildFindings } from './findings'
import { detectLanguage } from '../languages/detect'
import type { LanguageDetection, LanguageId } from '../languages/language'
import { GRAMMARS } from '../languages/registry'
import { COARSE_VOCABULARY } from '../languages/profiles'
import { buildLineIndex } from './lineIndex'
import type { LoadedGrammar } from './loader'
import { buildOutline } from './outline'
import { paintTree, type PaintNode } from './roles'
import type { AnalysisLanguage, AnalysisResult, Diagnostic, Segment } from './types'

type CaptureQuery = {
  captures(node: PaintNode): Iterable<{ name: string; node: PaintNode }>
}

/** The switches the analysis seam accepts. */
export type AnalyzeOptions = {
  /** The size past which findings are limited. Defaults to the documented budget. */
  budget?: SizeBudget
  /**
   * What detection saw, when the caller already ran it (the worker does, so it
   * can load the grammar the detection chose). Omitted for an automatic
   * request, the analysis detects for itself.
   */
  detection?: LanguageDetection | null
}

/** Group every capture by the node it landed on. */
export function groupCaptures(query: CaptureQuery, root: PaintNode): Map<number, string[]> {
  const byNode = new Map<number, string[]>()
  for (const capture of query.captures(root)) {
    const names = byNode.get(capture.node.id)
    if (names) names.push(capture.name)
    else byNode.set(capture.node.id, [capture.name])
  }
  return byNode
}

/**
 * Analyse a Source.
 *
 * The grammar is an input: load it with `loadGrammar` and hand it over. An
 * unknown language or a missing grammar is not an error: the coarse tint runs,
 * and a diagnostic says why. Analysis is synchronous and has no side effects.
 */
export function analyze(
  source: string,
  language: AnalysisLanguage | 'auto',
  grammar?: LoadedGrammar | null,
  options: AnalyzeOptions = {},
): AnalysisResult {
  // An explicit choice always wins and suppresses detection; an automatic one
  // asks the detector, unless the caller already did.
  const detection = language === 'auto' ? (options.detection ?? detectLanguage(source)) : null
  const chosen: AnalysisLanguage =
    language === 'auto' ? (detection?.language ?? 'unknown') : language

  const budget = options.budget ?? DEFAULT_SIZE_BUDGET
  const lines = buildLineIndex(source)
  const verdict: BudgetVerdict = budgetVerdict(utf8Size(source), lines.lineCount(), budget)
  const oversized = verdict.over
  const tooLarge = (): Diagnostic => ({ code: 'input.tooLarge', detail: verdict.detail })

  // No grammar means no tree: the coarse lexer is the whole analysis. The
  // outline and the findings stay empty rather than being invented from text
  // the tool cannot read.
  const spec = chosen === 'unknown' ? undefined : GRAMMARS[chosen as LanguageId]
  if (grammar === undefined || grammar === null || spec === undefined) {
    const missing =
      chosen === 'unknown' || spec === undefined
        ? 'no candidate grammar was available'
        : `the ${chosen} grammar is not available`
    const diagnostics: Diagnostic[] = []
    if (oversized) diagnostics.push(tooLarge())
    diagnostics.push({ code: 'language.unknown', detail: missing })
    return coarseResult(source, diagnostics, detection, verdict)
  }

  const tree = grammar.parser.parse(source)
  if (!tree) {
    const diagnostics: Diagnostic[] = []
    if (oversized) diagnostics.push(tooLarge())
    diagnostics.push({ code: 'parse.failed', detail: 'the source could not be parsed' })
    return coarseResult(source, diagnostics, detection, verdict)
  }

  const captures = groupCaptures(grammar.tintQuery, tree.rootNode)
  const painted = paintTree(tree.rootNode, captures, spec.restrictions)
  const segments: Segment[] = painted.segments

  const diagnostics: Diagnostic[] = []
  if (tree.rootNode.hasError) {
    diagnostics.push({ code: 'parse.failed', detail: 'the syntax tree contains an error node' })
  }
  if (oversized) diagnostics.push(tooLarge())

  const findings = buildFindings(tree.rootNode, grammar.findingQuery, lines)
  if (oversized && findings.length > budget.maxFindings) findings.length = budget.maxFindings

  return {
    language: chosen,
    detection,
    text: source,
    segments,
    outline: buildOutline(tree.rootNode, grammar.outlineQuery, lines),
    findings,
    diagnostics,
    stats: { ...painted.stats, coverage: measureCoverage(source, segments) },
    budget: verdict,
    rootHasError: tree.rootNode.hasError,
  }
}

/** The result the coarse lexer alone can produce. */
function coarseResult(
  source: string,
  diagnostics: Diagnostic[],
  detection: LanguageDetection | null,
  verdict: BudgetVerdict,
): AnalysisResult {
  const segments = coarseTint(source, COARSE_VOCABULARY)
  return {
    language: 'unknown',
    detection,
    text: source,
    segments,
    outline: [],
    findings: [],
    diagnostics,
    stats: coarseStats(source, segments),
    budget: verdict,
    rootHasError: false,
  }
}
