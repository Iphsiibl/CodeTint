/**
 * Markdown needs TWO grammars.
 *
 * The Rust rewrite of tree-sitter-markdown split the grammar in two:
 *
 *   tree-sitter-markdown.wasm        - blocks (headings, lists, tables, fences)
 *   tree-sitter-markdown_inline.wasm - inline content (emphasis, code spans,
 *                                      links, images, autolinks)
 *
 * The block grammar exposes `inline` as an opaque node, so bold / italic /
 * code-span / link content is invisible to a single-grammar query. The
 * community query set is also split along the same seam: nvim ships
 * `markdown/highlights.scm` (block) and Helix ships `markdown.inline/
 * highlights.scm` (inline).
 *
 * So the product must run two passes:
 *
 *   pass 1  parse the document with the BLOCK grammar, paint block structure
 *   pass 2  for every `inline` node, re-parse its text with the INLINE
 *           grammar and paint that, overriding pass 1 inside the node
 *
 * Byte offsets survive the round trip: tree-sitter slices on token
 * boundaries, so the slice is valid UTF-8 and its relative byte offsets are
 * exactly the original document's byte offsets minus node.startIndex.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery } from './rewrite.mjs'
import { paintTree } from './roles.mjs'
import { ensureInit } from './pipeline.mjs'

const QDIR = path.resolve('queries')

/** group query captures by the node they attach to */
export function groupCaptures(query, root) {
  const byNode = new Map()
  for (const cap of query.captures(root)) {
    if (!byNode.has(cap.node.id)) byNode.set(cap.node.id, [])
    byNode.get(cap.node.id).push(cap.name)
  }
  return byNode
}

let cached = null

/** load both markdown grammars + both query stacks */
export async function loadMarkdown() {
  if (cached) return cached
  await ensureInit()

  const blockLang = await Language.load(
    new Uint8Array(readFileSync(path.resolve('vendor/tree-sitter-markdown.wasm'))),
  )
  const inlineLang = await Language.load(
    new Uint8Array(readFileSync(path.resolve('vendor/tree-sitter-markdown_inline.wasm'))),
  )

  const blockParser = new Parser()
  blockParser.setLanguage(blockLang)
  const inlineParser = new Parser()
  inlineParser.setLanguage(inlineLang)

  const blockQuery = new Query(
    blockLang,
    rewriteQuery(readFileSync(path.join(QDIR, 'nvim/markdown__highlights.scm'), 'utf8')),
  )
  const inlineQuery = new Query(
    inlineLang,
    rewriteQuery(readFileSync(path.join(QDIR, 'helix/markdown.inline__highlights.scm'), 'utf8')),
  )

  const outlineQuery = new Query(
    blockLang,
    rewriteQuery(readFileSync(path.join(QDIR, 'authored/markdown-outline.scm'), 'utf8')),
  )

  cached = {
    blockLang,
    inlineLang,
    blockParser,
    inlineParser,
    blockQuery,
    inlineQuery,
    outlineQuery,
  }
  return cached
}

/**
 * Two-pass markdown analysis.
 *
 * @returns {{segments: Array<{start,end,role}>, stats: object, inlineFragments: number}}
 */
/** nest definition sites by containment -> OutlineNode tree */
function nestOutlineSites(sites, source) {
  const root = { children: [] }
  const stack = [{ end: Infinity, node: root }]
  for (const s of sites) {
    const label = s.name.split('\n')[0].trim()
    const node = {
      kind: s.kind,
      label,
      start: s.start,
      end: s.end,
      line: source.slice(0, s.start).split('\n').length,
      children: [],
    }
    while (stack.length && s.start >= stack[stack.length - 1].end) stack.pop()
    stack[stack.length - 1].node.children.push(node)
    stack.push({ end: s.end, node })
  }
  return root.children
}

export function analyzeMarkdown(source, options = {}) {
  const { blockParser, inlineParser, blockQuery, inlineQuery, outlineQuery } = options.entry ?? {}
  if (!blockParser) throw new Error('markdown not loaded: call loadMarkdown() first')

  const variant = options.variant ?? 'folded'
  const restrictions = options.restrictions ?? null

  // ---- pass 1: block grammar -------------------------------------------
  const tree = blockParser.parse(source)
  const blockPainted = paintTree(tree.rootNode, groupCaptures(blockQuery, tree.rootNode), {
    restrictions,
    variant,
  })

  // ---- find every `inline` node ----------------------------------------
  const inlineNodes = []
  const collect = (node) => {
    if (node.type === 'inline') inlineNodes.push(node)
    for (let i = 0; i < node.childCount; i++) collect(node.child(i))
  }
  collect(tree.rootNode)

  // ---- pass 2: re-parse each inline fragment with the inline grammar ----
  const inlineSegments = []
  let inlineCaptures = 0
  let inlineLeaves = 0
  let inlineColoured = 0
  const inlineRoleCounts = new Map()
  for (const node of inlineNodes) {
    const text = node.text
    const sub = inlineParser.parse(text)
    const caps = groupCaptures(inlineQuery, sub.rootNode)
    inlineCaptures += inlineQuery.captures(sub.rootNode).length
    const painted = paintTree(sub.rootNode, caps, { restrictions, variant })
    inlineLeaves += painted.stats.leaves
    inlineColoured += painted.stats.coloured
    for (const [role, count] of Object.entries(painted.stats.roleCounts)) {
      inlineRoleCounts.set(role, (inlineRoleCounts.get(role) ?? 0) + count)
    }
    // shift the inline-relative byte offsets back into document coordinates
    for (const seg of painted.segments) {
      inlineSegments.push({ start: seg.start + node.startIndex, end: seg.end + node.startIndex, role: seg.role })
    }
  }

  // ---- merge: pass 2 wins inside an inline node ------------------------
  const inlineRanges = inlineNodes.map((n) => [n.startIndex, n.endIndex]).sort((a, b) => a[0] - b[0])
  const inInline = (start, end) => {
    for (const [s, e] of inlineRanges) {
      if (start >= s && end <= e) return true
      if (s > start) break
    }
    return false
  }

  const merged = []
  const push = (seg) => {
    const last = merged[merged.length - 1]
    if (last && last.role === seg.role && last.end === seg.start) last.end = seg.end
    else merged.push({ ...seg })
  }
  for (const seg of blockPainted.segments) {
    if (inInline(seg.start, seg.end)) continue
    push(seg)
  }
  for (const seg of inlineSegments) push(seg)
  merged.sort((a, b) => a.start - b.start)

  // sanity: the merged list must be non-overlapping and in order
  let overlaps = 0
  for (let i = 1; i < merged.length; i++) {
    if (merged[i].start < merged[i - 1].end) overlaps++
  }

  // ---- byte coverage -----------------------------------------------------
  const bytes = Buffer.byteLength(source, 'utf8')
  const covered = new Uint8Array(bytes)
  for (const seg of merged) {
    if (seg.role === 'unknown') continue
    for (let i = seg.start; i < seg.end && i < bytes; i++) covered[i] = 1
  }
  let colouredBytes = 0
  for (let i = 0; i < bytes; i++) colouredBytes += covered[i]

  // ---- outline: headings, code fences, link definitions --------------------
  const sites = []
  if (outlineQuery) {
    for (const m of outlineQuery.matches(tree.rootNode)) {
      let kind = null
      let site = null
      let nameNode = null
      for (const c of m.captures) {
        if (c.name.startsWith('outline.')) {
          kind = c.name.slice('outline.'.length)
          site = c.node
        } else if (c.name === 'name' && !nameNode) {
          nameNode = c.node
        }
      }
      if (!kind || !site) continue
      sites.push({
        kind,
        start: site.startIndex,
        end: site.endIndex,
        name: nameNode ? nameNode.text.slice(0, 80) : site.text.slice(0, 80),
      })
    }
  }
  sites.sort((a, b) => a.start - b.start || b.end - a.end)
  const outline = nestOutlineSites(sites, source)

  return {
    segments: merged,
    outline,
    inlineFragments: inlineNodes.length,
    inlineCaptures,
    stats: {
      leaves: blockPainted.stats.leaves + inlineLeaves,
      coloured: blockPainted.stats.coloured + inlineColoured,
      colouredPct: blockPainted.stats.colouredPct,
      unknownPct: blockPainted.stats.unknownPct,
      roleCounts: blockPainted.stats.roleCounts,
      inlineRoleCounts: Object.fromEntries([...inlineRoleCounts.entries()].sort((a, b) => b[1] - a[1])),
      topUnknownNodeTypes: blockPainted.stats.topUnknownNodeTypes,
      unmappedCaptures: blockPainted.stats.unmappedCaptures,
      bytes,
      colouredBytes,
      colouredBytePct: +((colouredBytes / bytes) * 100).toFixed(2),
      mergedOverlaps: overlaps,
    },
    rootHasError: tree.rootNode.hasError,
  }
}
