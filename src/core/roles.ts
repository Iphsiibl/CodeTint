/**
 * The role model: how a tree-sitter capture becomes a SemanticRole.
 *
 * Three measured facts shape this file (see `docs/specs/0001-codetint-v1-evidence.md`,
 * section D1):
 *
 *  1. A per-leaf lookup CANNOT work. The community queries capture PARENT
 *     nodes for whole-token groups - `(string) @string` is the parent of
 *     `string_fragment` - so a leaf frequently has no capture of its own.
 *     The same node type carries different roles depending on its parent:
 *     `identifier` reached eighteen different parent types across the
 *     community sets and resolved to two different roles.
 *
 *  2. The role of a leaf is the role of the INNERMOST ancestor-or-self node
 *     that carries a capture. This is the rule tree-sitter-highlight uses, and
 *     it is what produces a flat, non-overlapping segment list.
 *
 *  3. Several captures can land on the SAME node. The winner is decided by an
 *     explicit priority table (a tier), not by file order, so the mapping is
 *     deterministic and testable.
 *
 * Capture names are dotted (`punctuation.bracket`, `keyword.conditional`,
 * `variable.member`), so a rule is resolved by the LONGEST dotted prefix that
 * names a known capture.
 */
import type { Segment, SegmentFlag, SemanticRole } from './types'

/**
 * Round a part-of-total ratio to a percentage with two decimals.
 *
 * The tint and the coarse fallback both report percentages; they use this one
 * definition so the two can never disagree about how a ratio is rounded.
 */
export function percentage(part: number, total: number): number {
  return total === 0 ? 0 : +((part / total) * 100).toFixed(2)
}

/**
 * Add a tile, merging it into the previous one when it continues it.
 *
 * Adjacent tiles with the same role and the same flags are one tile: the
 * segments tile the source exactly, and a merge must not hide a gap.
 */
export function mergeTiles(
  segments: Segment[],
  start: number,
  end: number,
  role: SemanticRole,
  flags: readonly SegmentFlag[] = [],
): void {
  const previous = segments[segments.length - 1]
  if (
    previous !== undefined &&
    previous.end === start &&
    previous.role === role &&
    previous.flags.length === flags.length &&
    previous.flags.every((flag, index) => flag === flags[index])
  ) {
    previous.end = end
    return
  }
  segments.push({ start, end, role, flags: [...flags] })
}

/**
 * capture name -> { role, tier }.
 *
 * The tier decides when several captures land on the same node. Higher wins.
 * The tiers are grouped by origin, from the most specific to the most general.
 */
export const CAPTURE_RULES: ReadonlyArray<{
  capture: string
  role: SemanticRole
  tier: number
}> = [
  // ---- authored structural (CodeTint's own rules) ------------------------
  { capture: 'import.source', role: 'import', tier: 92 },
  { capture: 'import', role: 'import', tier: 92 },
  { capture: 'export', role: 'export', tier: 92 },
  // A bare `definition` is the name of a named entity of a kind the vocabulary
  // does not separate: an animation a stylesheet defines, for one. The
  // `definition.*` family below names the kinds it does.
  { capture: 'definition', role: 'definition', tier: 90 },
  { capture: 'definition.function', role: 'definition', tier: 90 },
  { capture: 'definition.class', role: 'definition', tier: 90 },
  { capture: 'definition.interface', role: 'definition', tier: 90 },
  { capture: 'definition.type', role: 'definition', tier: 90 },
  { capture: 'definition.enum', role: 'definition', tier: 90 },
  { capture: 'definition.method', role: 'definition', tier: 90 },
  { capture: 'definition.property', role: 'definition', tier: 90 },
  { capture: 'definition.module', role: 'definition', tier: 90 },

  // ---- locals: local scope resolution -------------------------------------
  { capture: 'local.definition.function', role: 'definition', tier: 89 },
  { capture: 'local.definition.import', role: 'import', tier: 88 },
  { capture: 'local.definition.parameter', role: 'parameter', tier: 87 },
  { capture: 'local.definition.var', role: 'variable', tier: 86 },

  // ---- call sites ----------------------------------------------------------
  { capture: 'function.call', role: 'call', tier: 85 },
  { capture: 'function.method.call', role: 'call', tier: 85 },
  { capture: 'reference.call', role: 'call', tier: 85 },

  // ---- types ----------------------------------------------------------------
  { capture: 'constructor', role: 'type-reference', tier: 84 },
  { capture: 'reference.class', role: 'type-reference', tier: 84 },
  { capture: 'type', role: 'type-reference', tier: 83 },
  { capture: 'type.builtin', role: 'type-reference', tier: 82 },

  // ---- parameters -------------------------------------------------------------
  { capture: 'variable.parameter', role: 'parameter', tier: 80 },

  // ---- named entities ----------------------------------------------------------
  { capture: 'function.method', role: 'definition', tier: 74 },
  { capture: 'function', role: 'definition', tier: 74 },
  { capture: 'local.definition', role: 'definition', tier: 74 },
  { capture: 'module', role: 'import', tier: 74 },

  // ---- properties ----------------------------------------------------------------
  // An object literal's key is a property even when its value is a function:
  // the query names the capture, and `typescript.scm` says why it is needed.
  { capture: 'property.key', role: 'property', tier: 76 },
  { capture: 'variable.member', role: 'property', tier: 70 },
  { capture: 'property', role: 'property', tier: 70 },
  // An attribute is what a decorator and a markup attribute have in common:
  // it is applied to the thing it decorates. The tier has to outrank the
  // community sets' own reading of a decorator as a function, or a language's
  // own rules could not say what a decorator is.
  { capture: 'attribute', role: 'property', tier: 76 },

  // ---- variables ------------------------------------------------------------------
  { capture: 'constant', role: 'variable', tier: 62 },
  { capture: 'constant.builtin', role: 'null', tier: 60 },
  { capture: 'variable.builtin', role: 'variable', tier: 55 },
  { capture: 'module.builtin', role: 'variable', tier: 55 },
  { capture: 'function.builtin', role: 'variable', tier: 55 },
  { capture: 'variable', role: 'variable', tier: 55 },
  { capture: 'local.reference', role: 'variable', tier: 54 },
  { capture: 'label', role: 'variable', tier: 54 },

  // ---- comments ---------------------------------------------------------------------
  { capture: 'comment.documentation', role: 'comment', tier: 52 },
  { capture: 'comment', role: 'comment', tier: 51 },

  // ---- lexical -------------------------------------------------------------------------
  { capture: 'string.escape', role: 'string', tier: 50 },
  { capture: 'string.regexp', role: 'string', tier: 50 },
  { capture: 'string.special', role: 'string', tier: 50 },
  { capture: 'string', role: 'string', tier: 50 },
  { capture: 'character.special', role: 'string', tier: 50 },
  { capture: 'number', role: 'number', tier: 50 },
  { capture: 'boolean', role: 'boolean', tier: 50 },
  { capture: 'null', role: 'null', tier: 50 },
  { capture: 'keyword.conditional.ternary', role: 'operator', tier: 50 },
  { capture: 'keyword', role: 'keyword', tier: 50 },
  { capture: 'operator', role: 'operator', tier: 50 },
  { capture: 'punctuation', role: 'punctuation', tier: 50 },

  // ---- markup and data, folded onto the seventeen code roles ---------------------------
  // The community sets for HTML, Markdown, JSON, YAML and CSS use capture names the
  // code roles cannot express. Folding them onto the seventeen keeps the palette fixed;
  // the extended vocabulary was measured and rejected by the product owner.
  { capture: 'tag', role: 'keyword', tier: 66 },
  { capture: 'tag.builtin', role: 'keyword', tier: 66 },
  { capture: 'tag.attribute', role: 'property', tier: 70 },
  { capture: 'tag.delimiter', role: 'punctuation', tier: 50 },
  { capture: 'error', role: 'string', tier: 45 },
  { capture: 'markup.heading', role: 'keyword', tier: 66 },
  { capture: 'markup.list', role: 'punctuation', tier: 50 },
  { capture: 'markup.raw', role: 'string', tier: 50 },
  { capture: 'markup.link', role: 'string', tier: 50 },
  { capture: 'markup.quote', role: 'comment', tier: 51 },
  { capture: 'markup.italic', role: 'string', tier: 50 },
  { capture: 'markup.bold', role: 'string', tier: 50 },
  { capture: 'markup.strong', role: 'string', tier: 50 },
  { capture: 'markup.strikethrough', role: 'string', tier: 50 },
  { capture: 'markup.underline', role: 'string', tier: 50 },
  { capture: 'markup.list.unchecked', role: 'punctuation', tier: 50 },
  { capture: 'markup.list.checked', role: 'punctuation', tier: 50 },
  { capture: 'charset', role: 'keyword', tier: 66 },
  { capture: 'keyframes', role: 'keyword', tier: 66 },
  { capture: 'media', role: 'keyword', tier: 66 },
  { capture: 'supports', role: 'keyword', tier: 66 },
  { capture: 'scope', role: 'keyword', tier: 66 },
  { capture: 'namespace', role: 'keyword', tier: 66 },
  { capture: 'number.float', role: 'number', tier: 50 },
  { capture: 'string.special.url', role: 'string', tier: 50 },
  { capture: 'string.special.symbol', role: 'string', tier: 50 },
  { capture: 'string.special', role: 'string', tier: 50 },
  { capture: 'constant.numeric', role: 'number', tier: 50 },
  { capture: 'constant.numeric.float', role: 'number', tier: 50 },
  { capture: 'constant.numeric.integer', role: 'number', tier: 50 },
  { capture: 'constant.character.escape', role: 'string', tier: 50 },
  { capture: 'constant.builtin.boolean', role: 'boolean', tier: 50 },
  { capture: 'variable.other.member', role: 'property', tier: 70 },
  { capture: 'variable.other.member.private', role: 'property', tier: 70 },
  { capture: 'conceal', role: 'punctuation', tier: 40 },

  // ---- reset markers ------------------------------------------------------------------
  // nvim's `@none` means "do not colour this region".
  { capture: 'none', role: 'unknown', tier: 40 },
]

/**
 * Capture names that never contribute a role.
 *
 * `spell` and `local.scope` are auxiliary. nvim also uses `_`-prefixed
 * captures (`_jsx_element`, `_jsx_attribute`, `_tag`, `_attr`) purely as
 * anchors for `#set!` metadata and `#eq?` predicates - they are never meant
 * to paint.
 */
export const IGNORED_CAPTURES: ReadonlySet<string> = new Set([
  'spell',
  'local.scope',
  'comment.spell',
])

/** True for nvim's private helper captures (`_jsx_element`, `_tag`, ...). */
export function isHelperCapture(name: string): boolean {
  return name.startsWith('_')
}

type Rule = {
  capture: string
  role: SemanticRole
  tier: number
  order: number
}

const INDEX: Map<string, Rule> = new Map(
  CAPTURE_RULES.map((rule, order) => [rule.capture, { ...rule, order }]),
)

/**
 * Resolve a capture name to a rule: exact match first, then the longest
 * dotted prefix that names a known capture.
 */
export function ruleFor(captureName: string): Rule | null {
  const exact = INDEX.get(captureName)
  if (exact) return exact
  let cut = captureName.lastIndexOf('.')
  while (cut > 0) {
    const prefix = captureName.slice(0, cut)
    const hit = INDEX.get(prefix)
    if (hit) return hit
    cut = prefix.lastIndexOf('.')
  }
  return null
}

/**
 * Resolve the effective capture of a node.
 *
 * @param captureNames all capture names attached to the node
 * @param nodeType     the node's type
 * @param restrictions capture name -> the node types the capture may apply to
 *
 * `restrictions` exists because the community ECMA query set carries a
 * JavaScript-only heuristic - `((identifier) @type (#lua-match? @type
 * "^[A-Z]"))` - that classifies any capitalised identifier as a type.
 * TypeScript has a real `type_identifier` node, so in TS the heuristic must
 * not apply or every `Foo` used as a value would be painted as a type.
 */
export function effectiveCapture(
  captureNames: readonly string[],
  nodeType: string,
  restrictions?: Readonly<Record<string, readonly string[]>> | null,
): Rule | null {
  let best: Rule | null = null
  for (const name of captureNames) {
    if (IGNORED_CAPTURES.has(name) || isHelperCapture(name)) continue
    // `Object.hasOwn` rather than a plain lookup: a capture named
    // `constructor` or `toString` would otherwise find `Object.prototype`.
    const allowed =
      restrictions && Object.hasOwn(restrictions, name) ? restrictions[name] : undefined
    if (allowed && !allowed.includes(nodeType)) continue
    const rule = ruleFor(name)
    if (!rule) continue
    if (!best || rule.tier > best.tier || (rule.tier === best.tier && rule.order > best.order)) {
      best = rule
    }
  }
  return best
}

/** A tree-sitter node, as much of it as this module needs. */
export type PaintNode = {
  id: number
  type: string
  startIndex: number
  endIndex: number
  childCount: number
  child(index: number): PaintNode | null
}

export type PaintResult = {
  segments: Segment[]
  stats: {
    leaves: number
    coloured: number
    colouredPct: number
    unknownPct: number
    unknownExplicit: number
    unknownGap: number
    roleCounts: Record<string, number>
    unmappedCaptures: Array<{ capture: string; count: number }>
  }
}

/**
 * Paint the tree.
 *
 * Walks the tree once to resolve every leaf's role (the innermost
 * ancestor-or-self capture wins), then walks it again to merge adjacent
 * leaves that carry the same role into flat segments.
 */
export function paintTree(
  root: PaintNode,
  capsByNode: ReadonlyMap<number, readonly string[]>,
  restrictions?: Readonly<Record<string, readonly string[]>> | null,
): PaintResult {
  const leafRole = new Map<number, SemanticRole>()
  const roleCounts = new Map<SemanticRole, number>()
  const unmapped = new Map<string, number>()
  const stack: SemanticRole[] = []
  let leaves = 0
  let coloured = 0
  let unknownExplicit = 0
  let unknownGap = 0

  const visit = (node: PaintNode): void => {
    const names = capsByNode.get(node.id)
    let pushed: SemanticRole | null = null
    if (names && names.length > 0) {
      const effective = effectiveCapture(names, node.type, restrictions)
      if (effective) pushed = effective.role
      for (const name of names) {
        if (!IGNORED_CAPTURES.has(name) && !isHelperCapture(name) && !ruleFor(name)) {
          unmapped.set(name, (unmapped.get(name) ?? 0) + 1)
        }
      }
    }
    if (pushed) stack.push(pushed)

    if (node.childCount === 0) {
      leaves += 1
      const role: SemanticRole = stack.length > 0 ? stack[stack.length - 1]! : 'unknown'
      leafRole.set(node.id, role)
      roleCounts.set(role, (roleCounts.get(role) ?? 0) + 1)
      if (role === 'unknown') {
        // An unknown leaf is either EXPLICIT (an upstream `@none` marker - "do
        // not colour this region") or a GAP (no capture anywhere in the
        // ancestor chain). Only a GAP is a defect.
        if (stack.length > 0) unknownExplicit += 1
        else unknownGap += 1
      } else {
        coloured += 1
      }
    } else {
      for (let index = 0; index < node.childCount; index += 1) {
        const child = node.child(index)
        if (child) visit(child)
      }
    }

    if (pushed) stack.pop()
  }

  visit(root)

  const segments: Segment[] = []
  // The segments tile the Source exactly: every character belongs to exactly
  // one segment. Tree-sitter has no nodes for whitespace, so the gaps between
  // leaves become segments of their own, carrying the `unknown` role and the
  // `gap` flag. A gap is not painted and is excluded from the coverage
  // figure, which counts only bytes that carry a role.
  let cursor = root.startIndex
  const collect = (node: PaintNode): void => {
    if (node.childCount === 0) {
      const role = leafRole.get(node.id) ?? 'unknown'
      if (node.startIndex > cursor) {
        mergeTiles(segments, cursor, node.startIndex, 'unknown', ['gap'])
      }
      mergeTiles(segments, node.startIndex, node.endIndex, role)
      cursor = node.endIndex
      return
    }
    for (let index = 0; index < node.childCount; index += 1) {
      const child = node.child(index)
      if (child) collect(child)
    }
  }
  collect(root)
  if (cursor < root.endIndex) {
    mergeTiles(segments, cursor, root.endIndex, 'unknown', ['gap'])
  }

  return {
    segments,
    stats: {
      leaves,
      coloured,
      colouredPct: percentage(coloured, leaves),
      unknownPct: percentage(leaves - coloured, leaves),
      unknownExplicit,
      unknownGap,
      roleCounts: Object.fromEntries(
        [...roleCounts.entries()].sort((a, b) => b[1] - a[1]),
      ) as Record<string, number>,
      unmappedCaptures: [...unmapped.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([capture, count]) => ({ capture, count })),
    },
  }
}
