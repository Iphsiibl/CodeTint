/**
 * The structure outline.
 *
 * The outline is the skeleton of the Source: what the file defines, where it
 * defines it, and what that contains. It is read from the syntax tree, never
 * from the text of the file - the outline rules are a SECOND query stack,
 * compiled separately from the tint rules, because the two answer different
 * questions. The tint paints leaf roles; the outline captures definition
 * sites. The two are never merged.
 *
 * The outline rules have the shape
 *
 *   (declaration ... name: (identifier) @name) @outline.<kind>
 *
 * so that every match carries both halves at once: the outer capture is the
 * SPAN of the definition, which is what the entries are nested by, and the
 * `@name` capture is the LABEL the reader sees. The kind is the capture's
 * name with its `outline.` prefix taken off.
 *
 * Nesting comes from the tree: an entry sits inside another when the syntax
 * tree says it does. A function inside a method is inside the method; a
 * method inside a class is inside the class; a declaration inside a namespace
 * is inside the namespace, and so sits at the top of the outline when the
 * namespace itself is not a kind the outline speaks in.
 */
import type { LineIndex } from './lineIndex'
import { OUTLINE_KINDS, type OutlineKind, type OutlineNode } from './types'

/** A tree-sitter node, as much of it as the outline needs. */
export type OutlineSite = {
  /** The node's id, unique within its tree. */
  id: number
  /** Start offset in UTF-16 code units. */
  startIndex: number
  /** End offset in UTF-16 code units, exclusive. */
  endIndex: number
  /** The source text of the node. */
  text: string
  /** The node that holds this one, or null at the root. */
  parent: OutlineSite | null
}

/** A query match, as much of it as the outline needs. */
export type OutlineMatch = {
  captures: readonly { name: string; node: OutlineSite }[]
}

/** A query that can find outline sites. */
export type OutlineQuery = {
  matches(node: OutlineSite): readonly OutlineMatch[]
}

/** The prefix every outline capture carries. */
const OUTLINE_PREFIX = 'outline.'

/** The capture that names an entry. */
const NAME_CAPTURE = 'name'

/** How long a label may be before it is cut short. */
const MAX_NAME_LENGTH = 80

/**
 * Which kind wins when two rules claim the same span.
 *
 * `const helper = () => {}` is both a constant and a function: the constant
 * rule and the arrow-function rule match the same declarator. It is one
 * thing, and it is a function.
 */
const KIND_PRECEDENCE: Record<OutlineKind, number> = {
  function: 100,
  method: 95,
  class: 90,
  interface: 88,
  type: 86,
  enum: 84,
  rule: 80,
  constant: 50,
  property: 40,
  import: 30,
  export: 30,
}

/** One definition site, before it is nested and measured. */
type Site = {
  kind: OutlineKind
  name: string
  start: number
  end: number
  /** The node the rule matched, and the tree it sits in. */
  node: OutlineSite
}

/**
 * Build the outline of a parsed source.
 *
 * The line index is an input: it is built once per file and answers every
 * line question the outline asks.
 */
export function buildOutline(
  root: OutlineSite,
  query: OutlineQuery,
  index: LineIndex,
): OutlineNode[] {
  const sites = collectSites(root, query)
  return nest(sites, index)
}

/**
 * Find every definition site the outline rules matched.
 *
 * Two rules can match the same span - a `const` holding an arrow function is
 * both - so the sites are collected per span, and the kind with the higher
 * precedence keeps the span.
 */
function collectSites(root: OutlineSite, query: OutlineQuery): Site[] {
  const bySpan = new Map<string, Site>()
  for (const match of query.matches(root)) {
    let kind: string | null = null
    let site: OutlineSite | null = null
    let nameNode: OutlineSite | null = null
    for (const capture of match.captures) {
      if (capture.name.startsWith(OUTLINE_PREFIX)) {
        kind = capture.name.slice(OUTLINE_PREFIX.length)
        site = capture.node
      } else if (capture.name === NAME_CAPTURE) {
        nameNode = capture.node
      }
    }
    if (kind === null || site === null) continue
    // The kind comes out of a capture name, so it is checked against the
    // kinds the outline speaks in: a rule with a misspelled kind is a rule
    // that says nothing, not an entry of a kind that does not exist.
    if (!isOutlineKind(kind)) continue

    const name = label(nameNode ? nameNode.text : site.text)
    if (!name) continue

    const span: Site = {
      kind,
      name,
      start: site.startIndex,
      end: site.endIndex,
      node: site,
    }
    const key = `${span.start}:${span.end}`
    const existing = bySpan.get(key)
    if (!existing || KIND_PRECEDENCE[span.kind] > KIND_PRECEDENCE[existing.kind]) {
      bySpan.set(key, span)
    }
  }
  return [...bySpan.values()]
}

/** Whether a name is one of the kinds the outline speaks in. */
function isOutlineKind(value: string): value is OutlineKind {
  return (OUTLINE_KINDS as readonly string[]).includes(value)
}

/**
 * The label of an entry.
 *
 * A name node is not always a bare identifier: an import's name is the
 * module's string literal, an export clause's name is `{ a, b }`. The quotes
 * and the braces come off, so the reader sees the name rather than the
 * punctuation around it.
 */
function label(text: string): string {
  let value = text.trim()
  if (value.startsWith('{') && value.endsWith('}')) value = value.slice(1, -1).trim()
  value = value
    .replace(/^['"`]/, '')
    .replace(/['"`]$/, '')
    .trim()
  return value.length > MAX_NAME_LENGTH ? value.slice(0, MAX_NAME_LENGTH) : value
}

/**
 * Nest the sites the way the tree holds them.
 *
 * The sites are ordered by where they start, so the outline reads top to
 * bottom. Each site then asks the tree what holds it: walking up the parents
 * finds the nearest ancestor that is itself an entry, and that entry is the
 * site's parent. A site the tree holds at the top of the file is a root.
 */
function nest(sites: readonly Site[], index: LineIndex): OutlineNode[] {
  const ordered = [...sites].sort((left, right) =>
    left.start === right.start ? right.end - left.end : left.start - right.start,
  )

  const byNode = new Map<number, Site>()
  for (const site of ordered) byNode.set(site.node.id, site)

  const nodes = new Map<number, OutlineNode>()
  for (const site of ordered) nodes.set(site.node.id, measure(site, index))

  const roots: OutlineNode[] = []
  for (const site of ordered) {
    const node = nodes.get(site.node.id)!
    const enclosing = enclosingSite(site, byNode)
    const parent = enclosing ? nodes.get(enclosing.node.id) : undefined
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  return roots
}

/**
 * The entry that holds this one, if the tree holds it in another entry.
 *
 * The walk goes up the parents until it finds a node the outline also matched;
 * that node's entry is the one that holds this one.
 */
function enclosingSite(site: Site, byNode: ReadonlyMap<number, Site>): Site | null {
  let parent = site.node.parent
  while (parent) {
    const found = byNode.get(parent.id)
    if (found) return found
    parent = parent.parent
  }
  return null
}

/** Turn a site into an entry, with its line and the number of lines it spans. */
function measure(site: Site, index: LineIndex): OutlineNode {
  const line = index.lineAt(site.start)
  const lastLine = site.end > site.start ? index.lineAt(site.end - 1) : line
  return {
    kind: site.kind,
    name: site.name,
    start: site.start,
    end: site.end,
    line,
    lineCount: lastLine - line + 1,
    children: [],
  }
}
