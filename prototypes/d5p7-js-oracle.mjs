/**
 * Measure the JavaScript role mapping against the TypeScript compiler API.
 *
 * The same measurement the TypeScript and TSX stacks answer to, run over
 * JavaScript files. The oracle is `ts.createSourceFile` reading a `.js`
 * file, so the AST is the JavaScript one; the subject is the JavaScript
 * query stack, i.e. exactly what the product ships.
 *
 * Run it from inside `prototypes/`, where the query paths resolve:
 *
 *     node d5p7-js-oracle.mjs [root ...]
 *
 * It prints the numbers and writes them to `out/d5p7-js-oracle.json`, which
 * is what `README.md` and `docs/plans/0007-javascript.md` quote. The default
 * root is `corpus/js`, which has to be fetched first - see `README.md`.
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { Parser, Language, Query } from 'web-tree-sitter'
import ts from 'typescript'
import { rewriteQuery } from './lib/rewrite.mjs'
import { paintTree } from './lib/roles.mjs'

const QDIR = path.resolve('queries')

const TINT_PARTS = [
  'nvim/ecma__highlights.scm',
  'nvim/javascript__highlights.scm',
  'nvim/jsx__highlights.scm',
  'nvim/ecma__locals.scm',
  'nvim/javascript__locals.scm',
]

/** The authored rules live in the product, not in the prototype. */
const AUTHORED = [
  '../src/core/queries/authored/javascript.scm',
  // JSX is a syntax, not a language: this one file serves TSX and JavaScript.
  '../src/core/queries/authored/jsx.scm',
]

/**
 * The restriction variants, measured against each other.
 *
 * `type` is the community ECMA set's capitalised-identifier heuristic. In
 * TypeScript it is restricted away, because TypeScript has a real
 * `type_identifier` node to carry the signal instead. JavaScript has no type
 * syntax at all, so the question is whether the heuristic should stand.
 */
const VARIANTS = {
  'heuristic-on': { 'type.builtin': [] },
  'heuristic-off': { type: [], 'type.builtin': [] },
  'heuristic-off-and-this': { type: [], 'type.builtin': [], 'local.definition.var': ['identifier'] },
}

/** The variant this run measured, by name. */
const VARIANT = process.env.JS_VARIANT ?? 'heuristic-off-and-this'

/**
 * Every variant suppresses the two JSX tag captures, the way the product
 * does: an intrinsic element is a name in the file, not a markup keyword.
 */
const RESTRICTIONS = { tag: [], 'tag.builtin': [], ...VARIANTS[VARIANT] }

const WASM = 'node_modules/tree-sitter-javascript/tree-sitter-javascript.wasm'

/**
 * The size window the corpus is measured in.
 *
 * A file smaller than this is too short to carry a role worth measuring and a
 * file larger than this is a generated bundle. The unit test takes the first
 * forty files of the window, for speed; this script measures all of them.
 */
const MIN_BYTES = 4_000
const MAX_BYTES = 60_000

function walk(root, out = []) {
  if (!existsSync(root)) return out
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (entry.name.endsWith('.js')) {
      const size = statSync(full).size
      if (size >= MIN_BYTES && size <= MAX_BYTES) out.push(full)
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// The oracle: the same classification the product's test helper uses.
//
// It is copied from `d5-oracle.mjs` rather than imported: the prototypes are
// diagnostics, not a library, and this file has to keep measuring the stack it
// names even if that script is rewritten. `tests/helpers/oracle.ts` is the copy
// that has to agree with the compiler - this one only has to agree with it too.
// ---------------------------------------------------------------------------
function isDefinitionName(p, id) {
  switch (p.kind) {
    case ts.SyntaxKind.FunctionDeclaration:
    case ts.SyntaxKind.FunctionExpression:
    case ts.SyntaxKind.ClassDeclaration:
    case ts.SyntaxKind.ClassExpression:
    case ts.SyntaxKind.InterfaceDeclaration:
    case ts.SyntaxKind.TypeAliasDeclaration:
    case ts.SyntaxKind.EnumDeclaration:
    case ts.SyntaxKind.ModuleDeclaration:
    case ts.SyntaxKind.MethodDeclaration:
    case ts.SyntaxKind.MethodSignature:
    case ts.SyntaxKind.GetAccessor:
    case ts.SyntaxKind.SetAccessor:
    case ts.SyntaxKind.PropertyDeclaration:
    case ts.SyntaxKind.PropertySignature:
    case ts.SyntaxKind.EnumMember:
    case ts.SyntaxKind.TypeParameter:
      return p.name === id
    default:
      return false
  }
}

function isFinalQualifiedNameSegment(q) {
  let cur = q
  while (cur.parent && ts.isQualifiedName(cur.parent)) cur = cur.parent
  return cur === q
}

function isParameterOwnedBinding(bindingElement) {
  const owner = bindingElement.parent
  const declaration = owner && owner.parent
  return !!declaration && declaration.kind === ts.SyntaxKind.Parameter
}

function classifyIdentifier(id) {
  const p = id.parent
  if (!p) return { role: 'variable', alt: null, why: 'no-parent' }
  const gp = p.parent

  if (ts.isImportSpecifier(p)) return { role: 'import', alt: null, why: 'import-specifier' }
  if (ts.isImportClause(p) && p.name === id) return { role: 'import', alt: null, why: 'import-default' }
  if (ts.isNamespaceImport(p) && p.name === id) return { role: 'import', alt: null, why: 'namespace-import' }
  if (ts.isImportEqualsDeclaration(p) && p.name === id)
    return { role: 'import', alt: null, why: 'import-equals' }

  if (ts.isExportSpecifier(p)) return { role: 'export', alt: null, why: 'export-specifier' }
  if (ts.isNamespaceExportDeclaration(p) && p.name === id)
    return { role: 'export', alt: null, why: 'namespace-export' }

  if (p.kind === ts.SyntaxKind.Parameter && p.name === id)
    return { role: 'parameter', alt: null, why: 'parameter' }

  if (isDefinitionName(p, id)) {
    if (p.kind === ts.SyntaxKind.TypeParameter)
      return { role: 'definition', alt: 'type-reference', why: 'type-parameter' }
    if (ts.isEnumMember(p)) return { role: 'definition', alt: 'property', why: 'enum-member' }
    if (ts.isPropertySignature(p)) return { role: 'definition', alt: 'property', why: 'property-signature' }
    if (ts.isPropertyDeclaration(p)) return { role: 'definition', alt: 'property', why: 'class-property' }
    return { role: 'definition', alt: null, why: ts.SyntaxKind[p.kind] }
  }

  if (ts.isCallExpression(p) && p.expression === id) return { role: 'call', alt: null, why: 'call-callee' }
  if (ts.isTaggedTemplateExpression(p) && p.tag === id)
    return { role: 'call', alt: null, why: 'tagged-template' }
  if (ts.isDecorator(p) && p.expression === id) return { role: 'property', alt: null, why: 'decorator' }

  if (ts.isNewExpression(p) && p.expression === id)
    return { role: 'type-reference', alt: null, why: 'new-expression' }

  if (ts.isPropertyAccessExpression(p) && p.name === id) {
    if (gp && ts.isCallExpression(gp) && gp.expression === p) return { role: 'call', alt: null, why: 'method-call' }
    if (gp && ts.isNewExpression(gp) && gp.expression === p)
      return { role: 'type-reference', alt: null, why: 'method-new' }
    if (gp && ts.isImportTypeNode(gp)) return { role: 'type-reference', alt: null, why: 'import-type-qualifier' }
    if (gp && ts.isExpressionWithTypeArguments(gp))
      return { role: 'type-reference', alt: null, why: 'heritage-qualifier' }
    return { role: 'property', alt: null, why: 'property-access' }
  }

  if (ts.isTypeReferenceNode(p) && p.typeName === id)
    return { role: 'type-reference', alt: null, why: 'type-reference' }
  if (ts.isExpressionWithTypeArguments(p) && p.expression === id)
    return { role: 'type-reference', alt: 'variable', why: 'heritage' }
  if (ts.isQualifiedName(p)) {
    if (p.right === id) {
      if (p.parent && ts.isImportEqualsDeclaration(p.parent))
        return { role: 'variable', alt: null, why: 'import-equals-namespace' }
      if (!isFinalQualifiedNameSegment(p)) return { role: 'variable', alt: null, why: 'qualified-namespace-segment' }
      if (p.parent && ts.isTypeQueryNode(p.parent)) {
        if (ts.isImportTypeNode(p.parent.exprName))
          return { role: 'type-reference', alt: null, why: 'typeof-import-type' }
        return { role: 'property', alt: null, why: 'typeof-member' }
      }
      return { role: 'type-reference', alt: null, why: 'qualified-type-right' }
    }
    return { role: 'variable', alt: null, why: 'qualified-name-left' }
  }
  if (ts.isTypeQueryNode(p) && p.exprName === id) return { role: 'variable', alt: null, why: 'typeof-value' }
  if (ts.isTypePredicateNode(p) && p.parameterName === id)
    return { role: 'variable', alt: null, why: 'type-predicate-param' }

  if (ts.isPropertyAssignment(p) && p.name === id)
    return { role: 'property', alt: 'definition', why: 'object-literal-key' }
  if (ts.isShorthandPropertyAssignment(p) && p.name === id)
    return { role: 'variable', alt: 'property', why: 'shorthand-property' }

  if (ts.isBindingElement(p)) {
    if (p.propertyName === id) return { role: 'property', alt: null, why: 'binding-property-name' }
    if (p.name === id) {
      if (isParameterOwnedBinding(p)) return { role: 'parameter', alt: null, why: 'parameter-binding' }
      return { role: 'variable', alt: null, why: 'binding-element' }
    }
  }
  if (ts.isVariableDeclaration(p) && p.name === id)
    return { role: 'variable', alt: null, why: 'variable-declaration' }
  if (ts.isNamedTupleMember(p) && p.name === id)
    return { role: 'definition', alt: 'property', why: 'named-tuple-member' }

  if (
    (ts.isJsxOpeningElement(p) || ts.isJsxSelfClosingElement(p) || ts.isJsxClosingElement(p)) &&
    p.tagName === id
  ) {
    const first = id.text.charAt(0)
    if (first === first.toUpperCase() && first !== first.toLowerCase()) {
      return { role: 'type-reference', alt: 'variable', why: 'jsx-tag-component' }
    }
    return { role: 'variable', alt: 'type-reference', why: 'jsx-tag-intrinsic' }
  }
  if (ts.isJsxAttribute(p) && p.name === id) return { role: 'property', alt: null, why: 'jsx-attribute' }

  if (
    (ts.isLabeledStatement(p) || ts.isBreakStatement(p) || ts.isContinueStatement(p)) &&
    p.label === id
  ) {
    return { role: 'variable', alt: null, why: 'label' }
  }

  return { role: 'variable', alt: null, why: 'default' }
}

function classifyPrivateIdentifier(id) {
  const p = id.parent
  if (p && ts.isPropertyDeclaration(p) && p.name === id) {
    return { role: 'definition', alt: 'property', why: 'private-property' }
  }
  if (p && ts.isPropertyAccessExpression(p) && p.name === id) {
    if (p.parent && ts.isCallExpression(p.parent) && p.parent.expression === p) {
      return { role: 'call', alt: null, why: 'private-method-call' }
    }
    return { role: 'property', alt: null, why: 'private-property-access' }
  }
  return { role: 'property', alt: null, why: 'private-other' }
}

function oracleTokens(sf) {
  const out = []
  const visit = (node) => {
    if (ts.isIdentifier(node)) {
      const start = node.getStart(sf)
      out.push({
        start,
        end: start + node.getWidth(sf),
        text: node.getText(sf),
        label: classifyIdentifier(node),
      })
    } else if (node.kind === ts.SyntaxKind.PrivateIdentifier) {
      const start = node.getStart(sf)
      out.push({
        start,
        end: start + node.getWidth(sf),
        text: node.getText(sf),
        label: classifyPrivateIdentifier(node),
      })
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

// ---------------------------------------------------------------------------
// The subject
// ---------------------------------------------------------------------------
const IDENT_NODE_TYPES = new Set([
  'identifier',
  'property_identifier',
  'shorthand_property_identifier',
  'shorthand_property_identifier_pattern',
  'private_property_identifier',
  'statement_identifier',
  'undefined',
  'arguments',
])

await Parser.init()
const language = await Language.load(new Uint8Array(readFileSync(path.resolve(WASM))))
const parser = new Parser()
parser.setLanguage(language)

const QUERY_FILES = [...TINT_PARTS.map((p) => path.join(QDIR, p)), ...AUTHORED]
const source = QUERY_FILES.map((p) => rewriteQuery(readFileSync(p, 'utf8'))).join('\n')
const query = new Query(language, source)

const roots = process.argv.slice(2)
const files = roots.length > 0 ? roots.flatMap((r) => walk(r)) : walk(path.resolve('corpus/js'))
files.sort()

let matched = 0
let agree = 0
let altAgree = 0
let hard = 0
let unmatched = 0
let boundary = 0
let offsetMismatch = 0
const confusion = new Map()
const patterns = new Map()

/**
 * The segment edges that fall strictly inside a span.
 *
 * An empty list means the analyser agrees with the span's own edges: it
 * neither cuts the span in half nor starts or stops in the middle of it. A
 * non-empty list is the offset model being wrong, which is a different defect
 * from the taxonomy being wrong.
 */
function boundariesInside(segments, start, end) {
  const inside = []
  for (const segment of segments) {
    if (segment.end <= start || segment.start >= end) continue
    if (segment.start > start && segment.start < end) inside.push(segment.start)
    if (segment.end > start && segment.end < end) inside.push(segment.end)
  }
  return inside
}

for (const file of files) {
  const text = readFileSync(file, 'utf8')
  const tree = parser.parse(text)
  const capsByNode = new Map()
  for (const cap of query.captures(tree.rootNode)) {
    if (!capsByNode.has(cap.node.id)) capsByNode.set(cap.node.id, [])
    capsByNode.get(cap.node.id).push(cap.name)
  }
  const painted = paintTree(tree.rootNode, capsByNode, { restrictions: RESTRICTIONS })

  const tsTokens = []
  const leafRole = new Map()
  const visit = (node) => {
    if (node.childCount === 0) {
      const role = painted.leafRole.get(node.id)
      if (IDENT_NODE_TYPES.has(node.type)) {
        tsTokens.push({
          start: node.startIndex,
          end: node.endIndex,
          text: node.text,
          nodeType: node.type,
          role,
        })
      }
      return
    }
    for (let i = 0; i < node.childCount; i++) visit(node.child(i))
  }
  visit(tree.rootNode)

  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const oracle = oracleTokens(sf)

  const byStart = new Map()
  for (const t of tsTokens) byStart.set(t.start, t)
  const oracleByStart = new Map()
  for (const o of oracle) oracleByStart.set(o.start, o)

  for (const o of oracle) {
    if (text.slice(o.start, o.end) !== o.text) {
      offsetMismatch++
      continue
    }
    const t = byStart.get(o.start)
    if (!t || t.end !== o.end) {
      unmatched++
      if (unmatched <= 8) {
        const from = Math.max(0, o.start - 40)
        const to = Math.min(text.length, o.end + 40)
        console.log(
          `  UNMATCHED ${path.basename(file)} ${JSON.stringify(o.text)} (${o.label.why}): ...${text.slice(from, o.start)}[${text.slice(o.start, o.end)}]${text.slice(o.end, to)}...`,
        )
      }
      continue
    }
    matched++
    if (boundariesInside(painted.segments, o.start, o.end).length > 0) boundary++
    const key = `${o.label.role}|${t.role}`
    confusion.set(key, (confusion.get(key) ?? 0) + 1)
    if (o.label.role === t.role) {
      agree++
    } else if (o.label.alt && o.label.alt === t.role) {
      altAgree++
    } else {
      hard++
      const pattern = `${o.label.role}->${t.role}|${o.label.why}|${t.nodeType}`
      if (!patterns.has(pattern)) {
        patterns.set(pattern, { count: 0, examples: [] })
      }
      const info = patterns.get(pattern)
      info.count++
      if (info.examples.length < 5) {
        const from = Math.max(0, o.start - 40)
        const to = Math.min(text.length, o.end + 40)
        info.examples.push(
          `${path.basename(file)}: ...${text.slice(from, o.start)}[${text.slice(o.start, o.end)}]${text.slice(o.end, to)}...`,
        )
      }
    }
  }
}

const pct = (n) => (matched === 0 ? 'n/a' : ((n / matched) * 100).toFixed(2))
console.log(`variant: ${VARIANT}`)
console.log(`files: ${files.length}`)
console.log(`matched tokens: ${matched}`)
console.log(`strict agreement: ${agree} (${pct(agree)} %)`)
console.log(`alternate agreement: ${altAgree}`)
console.log(`hard disagreements: ${hard} (${pct(hard)} %)`)
console.log(`unmatched: ${unmatched}`)
console.log(`offset mismatches: ${offsetMismatch}`)
console.log(`boundary mismatches: ${boundary}`)
console.log('')
console.log('confusion:')
for (const [key, count] of [...confusion.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)) {
  console.log(`  ${String(count).padStart(6)}  ${key}`)
}
console.log('')
console.log('hard disagreement patterns:')
for (const [pattern, info] of [...patterns.entries()].sort((a, b) => b[1].count - a[1].count)) {
  console.log(`  ${String(info.count).padStart(6)}  ${pattern}`)
  for (const example of info.examples) console.log(`          ${example}`)
}

// The artefact: what this run measured, in a form a later reader can quote
// without re-running it.
const artefact = {
  question: 'D5 p7: does the JavaScript role mapping agree with the TypeScript compiler API?',
  variant: VARIANT,
  restrictions: RESTRICTIONS,
  queryFiles: QUERY_FILES.map((file) => path.relative(path.resolve('.'), file).replace(/\\/g, '/')),
  measuredRoots: (roots.length > 0 ? roots : ['corpus/js']).map((root) =>
    path.relative(path.resolve('.'), path.resolve(root)).replace(/\\/g, '/'),
  ),
  byteWindow: { min: MIN_BYTES, max: MAX_BYTES },
  files: files.map((file) => path.relative(path.resolve('.'), file).replace(/\\/g, '/')),
  matched,
  agree,
  strictPct: matched === 0 ? 0 : +((agree / matched) * 100).toFixed(2),
  altAgree,
  hard,
  hardPct: matched === 0 ? 0 : +((hard / matched) * 100).toFixed(2),
  unmatched,
  offsetMismatch,
  boundary,
  confusion: Object.fromEntries([...confusion.entries()].sort((a, b) => b[1] - a[1])),
  hardPatterns: Object.fromEntries(
    [...patterns.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .map(([pattern, info]) => [pattern, { count: info.count, examples: info.examples }]),
  ),
}

mkdirSync('out', { recursive: true })
writeFileSync('out/d5p7-js-oracle.json', `${JSON.stringify(artefact, null, 2)}\n`)
console.log('')
console.log('artefact: out/d5p7-js-oracle.json')
