/**
 * Finding a word in a source file.
 *
 * The language tests all pin the role of a piece of text in a fixture, and
 * all of them have to answer the same two questions: where is the nth
 * occurrence of this word, and what does the analyser paint there? The
 * answers live here so that every language test asks them the same way.
 */
import type { OutlineNode, Segment, SemanticRole } from '../../src/core/types'

/**
 * The offset of the nth whole-word occurrence of `text`.
 *
 * A word boundary is a letter, a digit, `_` or `$` on either side; `-` is part
 * of a JSX attribute name and of a kebab-case name, so it counts as one too.
 */
export function occurrenceAt(source: string, text: string, occurrence: number): number {
  const pattern = new RegExp(`(?<![\\w$-])${escapeRegExp(text)}(?![\\w$-])`, 'g')
  let seen = -1
  for (const match of source.matchAll(pattern)) {
    seen += 1
    if (seen === occurrence) return match.index
  }
  throw new Error(`the source has no occurrence ${occurrence} of ${text}`)
}

/** The role of the segment that covers the span `start`–`end`. */
export function roleOfSpan(
  segments: readonly Segment[],
  start: number,
  end: number,
): SemanticRole | undefined {
  return segments.find((one) => one.start <= start && end <= one.end)?.role
}

/** The role of the nth whole-word occurrence of `text`. */
export function roleAt(
  segments: readonly Segment[],
  source: string,
  text: string,
  occurrence: number,
): SemanticRole | undefined {
  const start = occurrenceAt(source, text, occurrence)
  return roleOfSpan(segments, start, start + text.length)
}

/** The outline entry named `name`, at any depth. */
export function findOutline(nodes: readonly OutlineNode[], name: string): OutlineNode | undefined {
  for (const node of nodes) {
    if (node.name === name) return node
    const found = findOutline(node.children, name)
    if (found) return found
  }
  return undefined
}

/**
 * The outline entry named `name` with the kind `kind`, at any depth.
 *
 * A name can appear twice in an outline: a constant and the export clause
 * that passes it on both carry the same name, and only the kind tells them
 * apart.
 */
export function findOutlineOfKind(
  nodes: readonly OutlineNode[],
  kind: string,
  name: string,
): OutlineNode | undefined {
  for (const node of nodes) {
    if (node.name === name && node.kind === kind) return node
    const found = findOutlineOfKind(node.children, kind, name)
    if (found) return found
  }
  return undefined
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Every outline entry, at every depth, in the order the outline lists them. */
export function flattenOutline(nodes: readonly OutlineNode[]): OutlineNode[] {
  const flat: OutlineNode[] = []
  for (const node of nodes) {
    flat.push(node, ...flattenOutline(node.children))
  }
  return flat
}
