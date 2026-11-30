/**
 * CodeTint role model.
 *
 * D1d run 2 and D1f proved three things that shape this file:
 *
 *  1. A per-leaf lookup CANNOT work. The community queries capture PARENT
 *     nodes for whole-token groups - `(string) @string` (parent of
 *     string_fragment), `(template_string) @string`, `(comment) @comment` -
 *     so a leaf frequently has no capture of its own.
 *
 *  2. The role of a leaf is the role of the INNERMOST ancestor-or-self node
 *     that carries a capture. This is the same rule tree-sitter-highlight
 *     uses (inner captures override outer ones) and it is what produces a
 *     flat, non-overlapping segment list - the shape GLOSSARY.md calls a
 *     `Segment`.
 *
 *  3. Several captures can land on the SAME node. The winner is decided by
 *     an explicit priority table (tier), not by file order, so the mapping
 *     is deterministic and testable.
 *
 * The capture vocabulary is dotted (`punctuation.bracket`,
 * `keyword.conditional`, `variable.member`), so rules are resolved by
 * LONGEST PREFIX first, then by progressively shorter prefixes.
 *
 * ROLE SEMANTICS (decided in D1, to be cross-checked in D5):
 *   definition      named entity being introduced: function, class,
 *                   interface, type alias, enum, method, property, module
 *   variable        a plain identifier - variable declaration or reference
 *   parameter       a parameter name
 *   call            a call site
 *   type-reference  a reference to a type / class / constructor
 *   import / export module-level binding edges
 *   keyword / operator / punctuation / string / number / boolean / null /
 *   comment         lexical categories
 *   property        member access (`obj.prop`) and decorators
 *   unknown         no capture resolved to this leaf
 */

export const ROLES = [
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
]

/**
 * The PROPOSED extended vocabulary.
 *
 * D2c measured that the 17 code roles do NOT cover markup and data languages:
 * HTML reached only 23.5% coloured leaves and Markdown 13.8%, because their
 * community queries use a different vocabulary (`tag`, `tag.attribute`,
 * `markup.heading.1`, `markup.list`, `markup.raw.block`, `markup.link.url`).
 *
 * These are the extra roles needed to paint those languages, plus the capture
 * names that map onto them. Whether the product ships this extended set is a
 * PRODUCT decision (Phase 4 of the evidence report) - the numbers here are
 * the input to that decision, not the decision itself.
 */
export const EXTENDED_ROLES = [
  'tag',
  'attribute',
  'heading',
  'link',
  'list',
  'code-block',
  'quote',
  'emphasis',
]

export const ALL_ROLES = [...ROLES, ...EXTENDED_ROLES]

/**
 * capture name -> { role, tier }
 *
 * tier decides when several captures land on the same node. Higher wins.
 */
export const CAPTURE_RULES = [
  // ---- authored structural (CodeTint's own rules) --------------------
  { capture: 'import.source', role: 'import', tier: 92 },
  { capture: 'import', role: 'import', tier: 92 },
  { capture: 'export', role: 'export', tier: 92 },
  { capture: 'definition.function', role: 'definition', tier: 90 },
  { capture: 'definition.class', role: 'definition', tier: 90 },
  { capture: 'definition.interface', role: 'definition', tier: 90 },
  { capture: 'definition.type', role: 'definition', tier: 90 },
  { capture: 'definition.enum', role: 'definition', tier: 90 },
  { capture: 'definition.method', role: 'definition', tier: 90 },
  { capture: 'definition.property', role: 'definition', tier: 90 },
  { capture: 'definition.module', role: 'definition', tier: 90 },

  // ---- locals: local scope resolution --------------------------------
  { capture: 'local.definition.function', role: 'definition', tier: 89 },
  { capture: 'local.definition.import', role: 'import', tier: 88 },
  { capture: 'local.definition.parameter', role: 'parameter', tier: 87 },
  { capture: 'local.definition.var', role: 'variable', tier: 86 },

  // ---- call sites -----------------------------------------------------
  { capture: 'function.call', role: 'call', tier: 85 },
  { capture: 'function.method.call', role: 'call', tier: 85 },
  { capture: 'reference.call', role: 'call', tier: 85 },

  // ---- types ------------------------------------------------------------
  { capture: 'constructor', role: 'type-reference', tier: 84 },
  { capture: 'reference.class', role: 'type-reference', tier: 84 },
  { capture: 'type', role: 'type-reference', tier: 83 },
  { capture: 'type.builtin', role: 'type-reference', tier: 82 },

  // ---- parameters -------------------------------------------------------
  { capture: 'variable.parameter', role: 'parameter', tier: 80 },

  // ---- named entities ----------------------------------------------------
  { capture: 'function.method', role: 'definition', tier: 74 },
  { capture: 'function', role: 'definition', tier: 74 },
  { capture: 'local.definition', role: 'definition', tier: 74 },
  { capture: 'module', role: 'import', tier: 74 },

  // ---- properties ---------------------------------------------------------
  { capture: 'variable.member', role: 'property', tier: 70 },
  { capture: 'property', role: 'property', tier: 70 },
  { capture: 'attribute', role: 'property', tier: 70 },

  // ---- variables ------------------------------------------------------------
  { capture: 'constant.builtin', role: 'null', tier: 60 },
  { capture: 'constant', role: 'variable', tier: 62 },
  { capture: 'variable.builtin', role: 'variable', tier: 55 },
  { capture: 'module.builtin', role: 'variable', tier: 55 },
  { capture: 'function.builtin', role: 'variable', tier: 55 },
  { capture: 'variable', role: 'variable', tier: 55 },
  { capture: 'local.reference', role: 'variable', tier: 54 },
  { capture: 'label', role: 'variable', tier: 54 },

  // ---- comments ---------------------------------------------------------------
  { capture: 'comment.documentation', role: 'comment', tier: 52 },
  { capture: 'comment', role: 'comment', tier: 51 },

  // ---- lexical -----------------------------------------------------------------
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

  // ---- reset markers --------------------------------------------------------------
  // nvim's `@none` means "do not colour this region".
  { capture: 'none', role: 'unknown', tier: 40 },
]

/**
 * Capture names that never contribute a role.
 *
 * `spell` / `local.scope` are auxiliary. nvim also uses `_`-prefixed captures
 * (`_jsx_element`, `_jsx_attribute`, `_tag`, `_attr`) purely as anchors for
 * `#set!` metadata and `#eq?` predicates - they are never meant to paint.
 */
export const IGNORED_CAPTURES = new Set(['spell', 'local.scope', 'comment.spell'])

/** true for nvim's private helper captures (`_jsx_element`, `_tag`, ...) */
export function isHelperCapture(name) {
  return name.startsWith('_')
}

/**
 * The MARKUP / DATA capture vocabulary.
 *
 * The community queries for HTML, Markdown, JSON, YAML and CSS use capture
 * names that the 17 code roles cannot express. D2e measures two ways of
 * handling them:
 *
 *   FOLDED   - map them onto the existing 17 roles (no new palette colours)
 *   EXTENDED - add 8 markup roles (new palette colours, more precision)
 *
 * The rules below implement the FOLDED option, because it is the one that
 * keeps the palette fixed. EXTENDED is built on top of the same table.
 */
export const MARKUP_RULES_FOLDED = [
  // ---- HTML -------------------------------------------------------------
  { capture: 'tag', role: 'keyword', tier: 66 },
  { capture: 'tag.builtin', role: 'keyword', tier: 66 },
  { capture: 'tag.attribute', role: 'property', tier: 70 },
  { capture: 'tag.delimiter', role: 'punctuation', tier: 50 },
  { capture: 'error', role: 'string', tier: 45 },

  // ---- Markdown ---------------------------------------------------------
  { capture: 'markup.heading', role: 'keyword', tier: 66 },
  { capture: 'markup.list', role: 'punctuation', tier: 50 },
  { capture: 'markup.raw', role: 'string', tier: 50 },
  { capture: 'markup.link', role: 'string', tier: 50 },
  { capture: 'markup.quote', role: 'comment', tier: 51 },
  // inline-grammar captures (Helix markdown.inline/highlights.scm)
  { capture: 'markup.italic', role: 'string', tier: 50 },
  { capture: 'markup.bold', role: 'string', tier: 50 },
  { capture: 'markup.strong', role: 'string', tier: 50 },
  { capture: 'markup.strikethrough', role: 'string', tier: 50 },
  { capture: 'markup.underline', role: 'string', tier: 50 },
  { capture: 'markup.list.unchecked', role: 'punctuation', tier: 50 },
  { capture: 'markup.list.checked', role: 'punctuation', tier: 50 },

  // ---- CSS --------------------------------------------------------------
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

  // ---- JSON -------------------------------------------------------------
  { capture: 'conceal', role: 'punctuation', tier: 40 },
]

/**
 * The EXTENDED option: same as FOLDED, but markup gets its own roles.
 */
export const MARKUP_RULES_EXTENDED = [
  { capture: 'tag', role: 'tag', tier: 66 },
  { capture: 'tag.builtin', role: 'tag', tier: 66 },
  { capture: 'tag.attribute', role: 'attribute', tier: 70 },
  { capture: 'tag.delimiter', role: 'punctuation', tier: 50 },
  { capture: 'error', role: 'string', tier: 45 },
  { capture: 'markup.heading', role: 'heading', tier: 66 },
  { capture: 'markup.list', role: 'punctuation', tier: 50 },
  { capture: 'markup.raw', role: 'code-block', tier: 50 },
  { capture: 'markup.link', role: 'link', tier: 50 },
  { capture: 'markup.quote', role: 'quote', tier: 51 },
  { capture: 'markup.strong', role: 'emphasis', tier: 52 },
  { capture: 'markup.italic', role: 'emphasis', tier: 52 },
  { capture: 'markup.bold', role: 'emphasis', tier: 52 },
  { capture: 'markup.underline', role: 'emphasis', tier: 52 },
  { capture: 'markup.strikethrough', role: 'emphasis', tier: 52 },
]

/** rule tables, selected by variant */
export const RULE_SETS = {
  code: CAPTURE_RULES,
  folded: [...CAPTURE_RULES, ...MARKUP_RULES_FOLDED],
  extended: [...CAPTURE_RULES, ...MARKUP_RULES_FOLDED, ...MARKUP_RULES_EXTENDED],
}

/** build the capture-name lookup for a rule set */
function buildIndex(rules) {
  return new Map(rules.map((r, i) => [r.capture, { ...r, order: i }]))
}

const INDEXES = {
  code: buildIndex(RULE_SETS.code),
  folded: buildIndex(RULE_SETS.folded),
  extended: buildIndex(RULE_SETS.extended),
}

/**
 * Resolve a capture name to a rule: exact match first, then the longest
 * dotted prefix that is a known rule.
 */
export function ruleFor(captureName, variant = 'code') {
  const index = INDEXES[variant] ?? INDEXES.code
  const exact = index.get(captureName)
  if (exact) return exact
  let cut = captureName.lastIndexOf('.')
  while (cut > 0) {
    const prefix = captureName.slice(0, cut)
    const hit = index.get(prefix)
    if (hit) return hit
    cut = prefix.lastIndexOf('.')
  }
  return null
}

/**
 * Resolve the effective capture of a node.
 *
 * @param captureNames string[]   all capture names attached to the node
 * @param nodeType     string     the node's type
 * @param restrictions object     capture name -> allowed node types
 *
 * `restrictions` exists because the community ECMA query set carries a
 * JavaScript-only heuristic - `((identifier) @type (#lua-match? @type
 * "^[A-Z]"))` - that classifies any capitalised identifier as a type.
 * TypeScript has a real `type_identifier` node, so in TS/TSX the heuristic
 * must not apply or every `Foo` used as a value would be painted as a type.
 */
export function effectiveCapture(captureNames, nodeType, restrictions = null, variant = 'code') {
  let best = null
  for (const name of captureNames) {
    if (IGNORED_CAPTURES.has(name) || isHelperCapture(name)) continue
    if (restrictions && Object.hasOwn(restrictions, name) && !restrictions[name].includes(nodeType)) continue
    const rule = ruleFor(name, variant)
    if (!rule) continue
    if (!best || rule.tier > best.tier || (rule.tier === best.tier && rule.order > best.order)) {
      best = rule
    }
  }
  return best
}

/**
 * Paint the tree.
 *
 * @param root       tree-sitter root node
 * @param capsByNode Map<nodeId, string[]> captures attached to each node
 * @param opts       { restrictions?: object } capture name -> allowed node types
 * @returns { leafRole, segments, stats }
 */
export function paintTree(root, capsByNode, opts = {}) {
  const restrictions = opts.restrictions ?? null
  const variant = opts.variant ?? 'code'
  const leafRole = new Map()
  const segments = []
  const roleCounts = new Map()
  const unknownByType = new Map()
  const unmapped = new Map()
  let leaves = 0
  let coloured = 0
  let unknownExplicit = 0
  let unknownGap = 0

  const stack = []

  const visit = (node) => {
    const names = capsByNode.get(node.id)
    let pushed = null
    if (names && names.length) {
      const eff = effectiveCapture(names, node.type, restrictions, variant)
      if (eff) pushed = eff.role
      for (const n of names) {
        if (!IGNORED_CAPTURES.has(n) && !isHelperCapture(n) && !ruleFor(n, variant)) {
          unmapped.set(n, (unmapped.get(n) ?? 0) + 1)
        }
      }
    }
    if (pushed) stack.push(pushed)

    if (node.childCount === 0) {
      leaves++
      const role = stack.length ? stack[stack.length - 1] : 'unknown'
      leafRole.set(node.id, role)
      roleCounts.set(role, (roleCounts.get(role) ?? 0) + 1)
      if (role === 'unknown') {
        unknownByType.set(node.type, (unknownByType.get(node.type) ?? 0) + 1)
        // An 'unknown' leaf is either EXPLICIT (an upstream `@none` marker -
        // nvim's "do not colour this region") or a GAP (no capture anywhere
        // in the ancestor chain). Only a GAP is a defect.
        if (stack.length) unknownExplicit++
        else unknownGap++
      } else coloured++
    } else {
      for (let i = 0; i < node.childCount; i++) visit(node.child(i))
    }

    if (pushed) stack.pop()
  }

  visit(root)

  const ordered = []
  const collect = (node) => {
    if (node.childCount === 0) {
      ordered.push({ start: node.startIndex, end: node.endIndex, role: leafRole.get(node.id) })
      return
    }
    for (let i = 0; i < node.childCount; i++) collect(node.child(i))
  }
  collect(root)

  for (const leaf of ordered) {
    const last = segments[segments.length - 1]
    if (last && last.role === leaf.role && last.end === leaf.start) last.end = leaf.end
    else segments.push({ ...leaf })
  }

  return {
    leafRole,
    segments,
    stats: {
      leaves,
      coloured,
      colouredPct: +((coloured / leaves) * 100).toFixed(2),
      unknownPct: +(100 - (coloured / leaves) * 100).toFixed(2),
      unknownExplicit,
      unknownGap,
      roleCounts: Object.fromEntries([...roleCounts.entries()].sort((a, b) => b[1] - a[1])),
      topUnknownNodeTypes: [...unknownByType.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([type, count]) => ({ type, count })),
      unmappedCaptures: [...unmapped.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([capture, count]) => ({ capture, count })),
    },
  }
}
