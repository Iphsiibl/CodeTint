/**
 * The analysis seam.
 *
 * `analyze(source, language, grammar)` is the one pure function the whole
 * application is built on. It takes text, a language and the grammar to read
 * it with, and returns the tinted segments, the statistics and the coverage.
 * It knows nothing about colours, about the interface, or about the DOM, and
 * it reads no ambient state: the grammar is an input, not something it looks
 * up.
 *
 * The offsets in the result are UTF-16 code units, because that is what the
 * tree-sitter binding reports (evidence report, section D3). Coverage is
 * reported in UTF-8 bytes.
 *
 * The spec's seam also takes an options bag, carrying the analysis switches
 * and the size budget. That bag is empty until the degradation work lands
 * (issue #11); there is no switch to set yet, so there is no parameter.
 */
import { GRAMMARS, type LanguageId } from './grammarRegistry'
import type { LoadedGrammar } from './loader'
import { measureCoverage } from './coverage'
import { buildFindings } from './findings'
import { buildLineIndex } from './lineIndex'
import { buildOutline } from './outline'
import { paintTree, type PaintNode } from './roles'
import type { AnalysisResult, Segment } from './types'

type CaptureQuery = {
  captures(node: PaintNode): Iterable<{ name: string; node: PaintNode }>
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
 * The grammar is an input: load it with `loadGrammar` and hand it over.
 * Analysis is synchronous and has no side effects.
 */
export function analyze(
  source: string,
  language: LanguageId,
  grammar: LoadedGrammar,
): AnalysisResult {
  const spec = GRAMMARS[language]
  const tree = grammar.parser.parse(source)
  if (!tree) throw new Error('the source could not be parsed')
  const captures = groupCaptures(grammar.tintQuery, tree.rootNode)
  const painted = paintTree(tree.rootNode, captures, spec.restrictions)
  const segments: Segment[] = painted.segments

  // The line index is built ONCE per file, and every line number the outline
  // carries comes out of it. Counting a line by re-slicing the source at every
  // site would make the outline quadratic in the size of the file.
  const lines = buildLineIndex(source)

  return {
    language,
    text: source,
    segments,
    outline: buildOutline(tree.rootNode, grammar.outlineQuery, lines),
    findings: buildFindings(tree.rootNode, grammar.findingQuery, lines),
    stats: { ...painted.stats, coverage: measureCoverage(source, segments) },
    rootHasError: tree.rootNode.hasError,
  }
}
