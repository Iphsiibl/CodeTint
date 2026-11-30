/**
 * D5 - IS THE ROLE MODEL CORRECT?
 *
 * Oracle: the TypeScript compiler API (syntax-only, no type checker).
 * Subject: the tree-sitter query stack + lib/roles.mjs role model, i.e. exactly
 *          what the product ships.
 *
 * Method
 *   1. parse every sampled file twice (ts.createSourceFile / tree-sitter),
 *   2. label every IDENTIFIER token on each side with a semantic role,
 *   3. match the two token streams by source span,
 *   4. report agreement, a confusion matrix, per-role precision/recall and
 *      the top disagreement classes,
 *   5. re-run with a patched authored query to measure the improvement.
 *
 * OFFSETS (MEASURED, see prototypes/d5-probe4.mjs): web-tree-sitter 0.27.2's
 * `parse(jsString)` reports node.startIndex / node.endIndex in UTF-16
 * CODE-UNITS - the same units as the TypeScript compiler API - NOT in UTF-8
 * bytes. The brief's "tree-sitter gives byte offsets" describes the native
 * binding's buffer path, not this WASM string path. Offsets are therefore
 * compared directly, and the unit is VERIFIED per file by asserting
 * `text.slice(start,end) === leaf.text` for every leaf (offsetUnitMismatches
 * is reported and must be 0).
 *
 * Determinism: the sample is chosen by a fixed rule over a sorted file list.
 * No network, no randomness.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import path from 'node:path'
import { Parser, Language, Query } from 'web-tree-sitter'
import ts from 'typescript'
import { rewriteQuery } from './lib/rewrite.mjs'
import { paintTree, effectiveCapture, ROLES } from './lib/roles.mjs'
import { walk } from './lib/harness.mjs'

const OUT = path.resolve('out')
mkdirSync(OUT, { recursive: true })
const QDIR = path.resolve('queries')

// ---------------------------------------------------------------------------
// 0. static configuration
// ---------------------------------------------------------------------------

/** tree-sitter node types that carry an identifier token */
const IDENT_NODE_TYPES = new Set([
  'identifier',
  'type_identifier',
  'property_identifier',
  'shorthand_property_identifier',
  'shorthand_property_identifier_pattern',
  'private_property_identifier',
  'statement_identifier',
  // tree-sitter-typescript gives these two their own node types even though
  // the TypeScript AST models them as ordinary Identifiers.
  'undefined',
  'arguments',
])

const TINT_PARTS = {
  typescript: [
    'nvim/ecma__highlights.scm',
    'nvim/typescript__highlights.scm',
    'nvim/ecma__locals.scm',
    'nvim/typescript__locals.scm',
    'authored/typescript.scm',
  ],
  tsx: [
    'nvim/ecma__highlights.scm',
    'nvim/typescript__highlights.scm',
    'nvim/jsx__highlights.scm',
    'nvim/ecma__locals.scm',
    'nvim/typescript__locals.scm',
    'authored/typescript.scm',
  ],
}

const WASM = {
  typescript: 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm',
  tsx: 'node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm',
}

const RESTRICTIONS = { type: ['type_identifier', 'predefined_type'] }

/**
 * The sample. Buckets are explicit so the report can name exactly which files
 * were used. `take` is applied with an even stride over the SORTED list, so
 * the selection is a spread across the directory, not a prefix of it.
 */
const DECORATOR_FILES = [
  'corpus/ts/TypeScript-5.9.2/src/testRunner/unittests/evaluation/esDecorators.ts',
  'corpus/ts/TypeScript-5.9.2/src/testRunner/unittests/evaluation/esDecoratorsMetadata.ts',
  'corpus/ts/TypeScript-5.9.2/src/testRunner/unittests/evaluation/autoAccessors.ts',
  'corpus/vue/core-main/packages/vue/__tests__/e2e/e2eBrowserUtils.ts',
]

const BUCKETS = [
  {
    id: 'ts-compiler',
    dir: 'corpus/ts/TypeScript-5.9.2/src/compiler',
    exts: ['.ts'],
    take: 20,
    skip: /__tests__|unittests/,
    note: 'TypeScript compiler internals - generics-heavy, 30k+ line files',
  },
  {
    id: 'ts-services',
    dir: 'corpus/ts/TypeScript-5.9.2/src/services',
    exts: ['.ts'],
    take: 6,
    skip: /__tests__|unittests/,
    note: 'TypeScript language services',
  },
  {
    id: 'ts-other',
    dir: 'corpus/ts/TypeScript-5.9.2/src',
    exts: ['.ts'],
    take: 6,
    skip: /__tests__|unittests|\\compiler\\|\\services\\|\\testRunner\\/,
    note: 'rest of the TypeScript src tree (scanner, emitter, module resolution)',
  },
  {
    id: 'tsx-react-tsx',
    dir: 'corpus/tsx/query-main/packages',
    exts: ['.tsx'],
    take: 40,
    skip: /__tests__|__testfixtures__|\.test\.|\.spec\.|\.d\.ts$/,
    note: 'real React / Solid / Preact .tsx components from react-query',
  },
  {
    id: 'tsx-react-ts',
    dir: 'corpus/tsx/query-main/packages',
    exts: ['.ts'],
    take: 8,
    skip: /__tests__|__testfixtures__|\.test\.|\.spec\.|\.d\.ts$/,
    note: 'react-query non-JSX sources',
  },
  {
    id: 'vue',
    dir: 'corpus/vue/core-main/packages',
    exts: ['.ts', '.tsx'],
    take: 8,
    skip: /__tests__|\.test\.|\.spec\.|\.d\.ts$/,
    note: 'Vue core packages',
  },
  {
    id: 'svelte',
    dir: 'corpus/svelte/svelte-main/packages',
    exts: ['.ts', '.tsx'],
    take: 4,
    skip: /__tests__|\.test\.|\.spec\.|\.d\.ts$/,
    note: 'Svelte packages',
  },
]

// ---------------------------------------------------------------------------
// 1. offset helpers
// ---------------------------------------------------------------------------

// NOTE: an earlier revision of this script assumed tree-sitter reported UTF-8
// BYTE offsets and converted them to UTF-16 with a per-file table.  That was
// MEASURED TO BE WRONG for web-tree-sitter 0.27.2: `parse(jsString)` reports
// UTF-16 CODE-UNIT offsets (probe: prototypes/d5-probe4.mjs).  The byte->utf16
// table double-converted and misaligned every non-ASCII file.  The table has
// been removed; offsets are now used verbatim and verified per file by
// checking `text.slice(start,end) === leaf.text` for every leaf.

// ---------------------------------------------------------------------------
// 2. THE ORACLE - TypeScript compiler API role labelling
// ---------------------------------------------------------------------------

/**
 * Every identifier is labelled with
 *   role  - the primary label derived from the v1 spec role definitions
 *   alt   - a second label that is equally defensible when the spec is
 *           ambiguous (recorded so the report can separate "the product is
 *           wrong" from "the spec is ambiguous")
 *   why   - the syntactic reason, used to group disagreements
 */
const CONTESTED = new Set([
  'type-parameter',
  'object-literal-key',
  'shorthand-property',
  'enum-member',
  'property-signature',
  'class-property',
  'jsx-tag',
  'heritage',
  'private-property',
])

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

/**
 * Is `q` the OUTERMOST QualifiedName of its chain?
 * `ts.server.PluginCreateInfo` parses as QualifiedName(left=QualifiedName(ts,server), right=PluginCreateInfo).
 * The outer right (`PluginCreateInfo`) is the TYPE; the inner right (`server`) is a NAMESPACE segment.
 */
function isFinalQualifiedNameSegment(q) {
  let cur = q
  while (cur.parent && ts.isQualifiedName(cur.parent)) cur = cur.parent
  return cur === q
}

/** is this binding element owned by a PARAMETER (not a variable declaration)? */
function isParameterOwnedBinding(bindingElement) {
  const owner = bindingElement.parent // ObjectBindingPattern | ArrayBindingPattern
  const decl = owner && owner.parent
  return !!(decl && decl.kind === ts.SyntaxKind.Parameter)
}

function classifyIdentifier(id) {
  const p = id.parent
  if (!p) return { role: 'variable', alt: null, why: 'no-parent' }
  const gp = p.parent

  // ---- import --------------------------------------------------------
  if (ts.isImportSpecifier(p)) return { role: 'import', alt: null, why: 'import-specifier' }
  if (ts.isImportClause(p) && p.name === id) return { role: 'import', alt: null, why: 'import-default' }
  if (ts.isNamespaceImport(p) && p.name === id) return { role: 'import', alt: null, why: 'namespace-import' }
  if (ts.isImportEqualsDeclaration(p) && p.name === id) return { role: 'import', alt: null, why: 'import-equals' }

  // ---- export --------------------------------------------------------
  // Only export SPECIFIERS get the `export` role (v1 spec wording).
  // `export default <expr>` / `export = <expr>` name a value, not a specifier.
  if (ts.isExportSpecifier(p)) return { role: 'export', alt: null, why: 'export-specifier' }
  if (ts.isNamespaceExportDeclaration(p) && p.name === id) return { role: 'export', alt: null, why: 'namespace-export' }

  // ---- parameter -----------------------------------------------------
  if (p.kind === ts.SyntaxKind.Parameter && p.name === id) return { role: 'parameter', alt: null, why: 'parameter' }

  // ---- definition (name of a NAMED ENTITY) ----------------------------
  if (isDefinitionName(p, id)) {
    if (p.kind === ts.SyntaxKind.TypeParameter) return { role: 'definition', alt: 'type-reference', why: 'type-parameter' }
    if (ts.isEnumMember(p)) return { role: 'definition', alt: 'property', why: 'enum-member' }
    if (ts.isPropertySignature(p)) return { role: 'definition', alt: 'property', why: 'property-signature' }
    if (ts.isPropertyDeclaration(p)) return { role: 'definition', alt: 'property', why: 'class-property' }
    return { role: 'definition', alt: null, why: ts.SyntaxKind[p.kind] }
  }

  // ---- call ----------------------------------------------------------
  if (ts.isCallExpression(p) && p.expression === id) return { role: 'call', alt: null, why: 'call-callee' }
  if (ts.isTaggedTemplateExpression(p) && p.tag === id) return { role: 'call', alt: null, why: 'tagged-template' }
  if (ts.isDecorator(p) && p.expression === id) return { role: 'property', alt: null, why: 'decorator' }

  // ---- constructor ----------------------------------------------------
  if (ts.isNewExpression(p) && p.expression === id) return { role: 'type-reference', alt: null, why: 'new-expression' }

  // ---- member access ---------------------------------------------------
  if (ts.isPropertyAccessExpression(p) && p.name === id) {
    if (gp && ts.isCallExpression(gp) && gp.expression === p) return { role: 'call', alt: null, why: 'method-call' }
    if (gp && ts.isNewExpression(gp) && gp.expression === p) return { role: 'type-reference', alt: null, why: 'method-new' }
    // `import('x').Y` / `typeof import('x').Y` - the qualifier names a TYPE
    // exported by the module, not a runtime member of a value.
    if (gp && ts.isImportTypeNode(gp)) return { role: 'type-reference', alt: null, why: 'import-type-qualifier' }
    // `implements ns.IFoo` / `extends ns.Base` - heritage clause qualifier.
    if (gp && ts.isExpressionWithTypeArguments(gp)) return { role: 'type-reference', alt: null, why: 'heritage-qualifier' }
    return { role: 'property', alt: null, why: 'property-access' }
  }

  // ---- type positions ----------------------------------------------------
  if (ts.isTypeReferenceNode(p) && p.typeName === id) return { role: 'type-reference', alt: null, why: 'type-reference' }
  if (ts.isExpressionWithTypeArguments(p) && p.expression === id) return { role: 'type-reference', alt: 'variable', why: 'heritage' }
  if (ts.isQualifiedName(p)) {
    if (p.right === id) {
      if (p.parent && ts.isImportEqualsDeclaration(p.parent)) return { role: 'variable', alt: null, why: 'import-equals-namespace' }
      if (!isFinalQualifiedNameSegment(p)) return { role: 'variable', alt: null, why: 'qualified-namespace-segment' }
      if (p.parent && ts.isTypeQueryNode(p.parent)) {
        // `typeof a.b` names a VALUE member -> property.
        // `typeof import('x').Y` names a TYPE export -> type-reference.
        if (ts.isImportTypeNode(p.parent.exprName)) return { role: 'type-reference', alt: null, why: 'typeof-import-type' }
        return { role: 'property', alt: null, why: 'typeof-member' }
      }
      return { role: 'type-reference', alt: null, why: 'qualified-type-right' }
    }
    return { role: 'variable', alt: null, why: 'qualified-name-left' }
  }
  if (ts.isTypeQueryNode(p) && p.exprName === id) return { role: 'variable', alt: null, why: 'typeof-value' }
  if (ts.isTypePredicateNode(p) && p.parameterName === id) return { role: 'variable', alt: null, why: 'type-predicate-param' }

  // ---- object literals ----------------------------------------------------
  if (ts.isPropertyAssignment(p) && p.name === id) return { role: 'property', alt: 'definition', why: 'object-literal-key' }
  if (ts.isShorthandPropertyAssignment(p) && p.name === id) return { role: 'variable', alt: 'property', why: 'shorthand-property' }

  // ---- bindings ------------------------------------------------------------
  if (ts.isBindingElement(p)) {
    // `const { node: alias } = x` - `node` is the SOURCE property name.
    if (p.propertyName === id) return { role: 'property', alt: null, why: 'binding-property-name' }
    if (p.name === id) {
      if (isParameterOwnedBinding(p)) return { role: 'parameter', alt: null, why: 'parameter-binding' }
      return { role: 'variable', alt: null, why: 'binding-element' }
    }
  }
  if (ts.isVariableDeclaration(p) && p.name === id) return { role: 'variable', alt: null, why: 'variable-declaration' }
  // `type T = [node: Node]` - the tuple member name is an entity being
  // introduced, not a reference to something.
  if (ts.isNamedTupleMember(p) && p.name === id) return { role: 'definition', alt: 'property', why: 'named-tuple-member' }

  // ---- JSX ------------------------------------------------------------------
  // The TypeScript AST gives BOTH `<div>` (intrinsic) and `<Foo>` (component)
  // an Identifier tagName, so the AST alone cannot tell them apart.  We split
  // them by the React/JSX convention (lower-case = intrinsic element,
  // upper-case = user component) and mark BOTH as contested, because the
  // v1 role set has no "tag"/"element" role.
  if (
    (ts.isJsxOpeningElement(p) || ts.isJsxSelfClosingElement(p) || ts.isJsxClosingElement(p)) &&
    p.tagName === id
  ) {
    const first = id.text.charAt(0)
    if (first === first.toUpperCase() && first !== first.toLowerCase()) {
      // capitalised -> a reference to a component (a class / function)
      return { role: 'type-reference', alt: 'variable', why: 'jsx-tag-component' }
    }
    // lower-case -> an intrinsic element (a global DOM name, not a type)
    return { role: 'variable', alt: 'type-reference', why: 'jsx-tag-intrinsic' }
  }
  if (ts.isJsxAttribute(p) && p.name === id) return { role: 'property', alt: null, why: 'jsx-attribute' }

  // ---- labels ------------------------------------------------------------------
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

/** walk a TS AST and collect every identifier token with its oracle role */
function oracleTokens(sf) {
  const out = []
  const visit = (node) => {
    if (ts.isIdentifier(node)) {
      const start = node.getStart(sf)
      const width = node.getWidth(sf)
      const c = classifyIdentifier(node)
      out.push({
        start,
        end: start + width,
        text: node.getText(sf),
        role: c.role,
        alt: c.alt,
        why: c.why,
        kind: 'Identifier',
      })
    } else if (node.kind === ts.SyntaxKind.PrivateIdentifier) {
      const start = node.getStart(sf)
      const width = node.getWidth(sf)
      const c = classifyPrivateIdentifier(node)
      out.push({
        start,
        end: start + width,
        text: node.getText(sf),
        role: c.role,
        alt: c.alt,
        why: c.why,
        kind: 'PrivateIdentifier',
      })
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

// ---------------------------------------------------------------------------
// 3. tree-sitter side
// ---------------------------------------------------------------------------

/**
 * Mirror of lib/roles.mjs#paintTree that also records WHICH capture won.
 * Cross-checked against the real paintTree() below - a mismatch is a bug.
 */
function paintWithCaptures(root, capsByNode, restrictions) {
  const leafRole = new Map()
  const leafCapture = new Map()
  const stack = []
  const visit = (node) => {
    const names = capsByNode.get(node.id)
    let pushed = null
    if (names && names.length) {
      const eff = effectiveCapture(names, node.type, restrictions, 'code')
      if (eff) pushed = eff
    }
    if (pushed) stack.push(pushed)
    if (node.childCount === 0) {
      leafRole.set(node.id, stack.length ? stack[stack.length - 1].role : 'unknown')
      leafCapture.set(node.id, stack.length ? stack[stack.length - 1].capture : null)
    } else {
      for (let i = 0; i < node.childCount; i++) visit(node.child(i))
    }
    if (pushed) stack.pop()
  }
  visit(root)
  return { leafRole, leafCapture }
}

function collectLeaves(root) {
  const leaves = []
  const visit = (node) => {
    if (node.childCount === 0) { leaves.push(node); return }
    for (let i = 0; i < node.childCount; i++) visit(node.child(i))
  }
  visit(root)
  return leaves
}

function buildQueryStack(language, authoredFile, extraFile) {
  const parts = TINT_PARTS[language === 'tsx' ? 'tsx' : 'typescript'].slice()
  const idx = parts.indexOf('authored/typescript.scm')
  if (authoredFile) parts[idx] = authoredFile
  if (extraFile) parts.push(extraFile)
  const source = parts.map((p) => rewriteQuery(readFileSync(path.join(QDIR, p), 'utf8'))).join('\n')
  return { parts, source, query: new Query(language, source) }
}

// ---------------------------------------------------------------------------
// 4. sample selection
// ---------------------------------------------------------------------------

function takeEvenly(list, n) {
  const sorted = [...list].sort()
  if (sorted.length <= n) return sorted
  const out = []
  const step = sorted.length / n
  for (let i = 0; i < n; i++) out.push(sorted[Math.floor(i * step)])
  return out
}

function chooseSample() {
  const files = []
  const buckets = []
  for (const b of BUCKETS) {
    const all = walk(b.dir, b.exts, [])
    const kept = all.filter((f) => !b.skip.test(f))
    const picked = takeEvenly(kept, b.take)
    buckets.push({ id: b.id, dir: b.dir, note: b.note, candidates: all.length, eligible: kept.length, picked: picked.length })
    for (const f of picked) files.push({ file: f, bucket: b.id })
  }
  const decPicked = []
  for (const f of DECORATOR_FILES) {
    if (!existsSync(f)) continue
    if (!files.some((x) => x.file === f)) { files.push({ file: f, bucket: 'decorators' }); decPicked.push(f) }
  }
  buckets.push({ id: 'decorators', dir: 'explicit list', note: 'files that actually contain decorators', candidates: DECORATOR_FILES.length, eligible: DECORATOR_FILES.length, picked: decPicked.length })
  files.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
  return { files, buckets }
}

// ---------------------------------------------------------------------------
// 5. per-file comparison
// ---------------------------------------------------------------------------

function snippet(text, start, end) {
  const from = Math.max(0, start - 45)
  const to = Math.min(text.length, end + 45)
  const pre = text.slice(from, start).replace(/\n/g, '\\n')
  const mid = text.slice(start, end)
  const post = text.slice(end, to).replace(/\n/g, '\\n')
  return `...${pre}[${mid}]${post}...`
}

function compareFile(rel, lang, stack, parsers, restrictions = RESTRICTIONS) {
  const buf = readFileSync(rel)
  const text = buf.toString('utf8')
  const asciiOnly = !/[^\x00-\x7f]/.test(text)

  // ---- tree-sitter ----
  // OFFSET UNITS (measured, see d5-probe4.mjs): web-tree-sitter's
  // `parse(jsString)` feeds the WASM parser UTF-16 and reports node.startIndex /
  // node.endIndex in UTF-16 CODE UNITS, NOT UTF-8 bytes.  The task brief's
  // "tree-sitter gives byte offsets" is true for the native binding's buffer
  // path; it is FALSE for this WASM build's string path.  We therefore use the
  // raw offsets as-is and VERIFY the unit per file: for every leaf we check
  // `text.slice(start,end) === leaf.text`.  If the unit were bytes, this check
  // would fail on every leaf of a non-ASCII file.
  const tree = parsers[lang].parse(text)
  const capsByNode = new Map()
  for (const cap of stack.query.captures(tree.rootNode)) {
    if (!capsByNode.has(cap.node.id)) capsByNode.set(cap.node.id, [])
    capsByNode.get(cap.node.id).push(cap.name)
  }
  const painted = paintTree(tree.rootNode, capsByNode, { restrictions })
  const mine = paintWithCaptures(tree.rootNode, capsByNode, restrictions)

  let paintMismatch = 0
  for (const [id, role] of painted.leafRole) {
    if (mine.leafRole.get(id) !== role) paintMismatch++
  }

  let offsetUnitMismatches = 0
  const tsTokens = []
  for (const leaf of collectLeaves(tree.rootNode)) {
    if (text.slice(leaf.startIndex, leaf.endIndex) !== leaf.text) offsetUnitMismatches++
    if (!IDENT_NODE_TYPES.has(leaf.type)) continue
    tsTokens.push({
      start: leaf.startIndex,
      end: leaf.endIndex,
      text: leaf.text,
      nodeType: leaf.type,
      role: painted.leafRole.get(leaf.id),
      capture: mine.leafCapture.get(leaf.id) ?? null,
      captures: capsByNode.get(leaf.id) ?? [],
    })
  }

  // ---- TypeScript oracle ----
  const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true)
  const oracle = oracleTokens(sf)

  // ---- match by span ----
  const oracleByStart = new Map()
  for (const o of oracle) oracleByStart.set(o.start, o)
  const tsByStart = new Map()
  for (const t of tsTokens) tsByStart.set(t.start, t)

  const pairs = []
  const oracleOnly = []
  const tsOnly = []
  for (const o of oracle) {
    const t = tsByStart.get(o.start)
    if (t && t.end === o.end) pairs.push({ o, t })
    else oracleOnly.push(o)
  }
  for (const t of tsTokens) {
    if (!oracleByStart.has(t.start)) tsOnly.push(t)
  }
  // same start but different end -> a boundary mismatch, report on both sides
  const boundaryMismatch = oracleOnly.filter((o) => tsByStart.has(o.start)).length
  oracleOnly.splice(0, oracleOnly.length)
  for (const o of oracle) {
    const t = tsByStart.get(o.start)
    if (!(t && t.end === o.end)) oracleOnly.push(o)
  }

  return {
    file: rel,
    lang,
    bytes: buf.length,
    chars: text.length,
    lines: text.split('\n').length,
    asciiOnly,
    offsetUnitMismatches,
    hasBom: text.charCodeAt(0) === 0xfeff,
    paintMismatch,
    tsRootHasError: tree.rootNode.hasError,
    tsParseDiagnostics: sf.parseDiagnostics.length,
    oracleTokens: oracle.length,
    tsTokens: tsTokens.length,
    pairs,
    oracleOnly,
    tsOnly,
    boundaryMismatch,
    text,
  }
}

// ---------------------------------------------------------------------------
// 6. aggregation
// ---------------------------------------------------------------------------

function aggregate(results, label) {
  const confusion = new Map() // `${oracle}|${ts}` -> count
  let matched = 0
  let agree = 0
  let altAgree = 0
  const disagreements = []
  let oracleOnly = 0
  let tsOnly = 0
  let boundaryMismatch = 0
  const oracleOnlyInv = new Map()
  const tsOnlyInv = new Map()

  const bump = (map, key, example) => {
    if (!map.has(key)) map.set(key, { key, count: 0, example })
    map.get(key).count++
  }

  for (const r of results) {
    for (const { o, t } of r.pairs) {
      matched++
      confusion.set(`${o.role}|${t.role}`, (confusion.get(`${o.role}|${t.role}`) ?? 0) + 1)
      if (o.role === t.role) agree++
      else if (o.alt && o.alt === t.role) altAgree++
      if (o.role !== t.role) {
        disagreements.push({
          file: r.file,
          bucket: r.bucket,
          start: o.start,
          text: o.text,
          oracle: o.role,
          oracleAlt: o.alt,
          oracleWhy: o.why,
          ts: t.role,
          tsNodeType: t.nodeType,
          tsCapture: t.capture,
          snippet: snippet(r.text, o.start, o.end),
        })
      }
    }
    for (const o of r.oracleOnly) {
      oracleOnly++
      bump(oracleOnlyInv, `${o.kind}|${o.why}|${o.role}`, { file: r.file, text: o.text, snippet: snippet(r.text, o.start, o.end) })
    }
    for (const t of r.tsOnly) {
      tsOnly++
      bump(tsOnlyInv, `${t.nodeType}|${t.capture ?? 'none'}|${t.role}`, { file: r.file, text: t.text, snippet: snippet(r.text, t.start, t.end) })
    }
    boundaryMismatch += r.boundaryMismatch
  }

  // per-role precision / recall (tree-sitter = prediction, oracle = truth)
  const roleStats = {}
  for (const role of ROLES) {
    let tp = 0; let fp = 0; let fn = 0; let oracleCount = 0; let predCount = 0
    for (const r of results) {
      for (const { o, t } of r.pairs) {
        if (o.role === role) oracleCount++
        if (t.role === role) predCount++
        if (o.role === role && t.role === role) tp++
        else {
          if (t.role === role) fp++
          if (o.role === role) fn++
        }
      }
    }
    const precision = tp + fp ? tp / (tp + fp) : null
    const recall = tp + fn ? tp / (tp + fn) : null
    const f1 = precision !== null && recall !== null && precision + recall > 0
      ? (2 * precision * recall) / (precision + recall)
      : null
    roleStats[role] = {
      oracleCount,
      predictedCount: predCount,
      tp, fp, fn,
      precision: precision === null ? null : +precision.toFixed(4),
      recall: recall === null ? null : +recall.toFixed(4),
      f1: f1 === null ? null : +f1.toFixed(4),
    }
  }

  // group disagreements into patterns
  const groups = new Map()
  for (const d of disagreements) {
    const key = `${d.oracle}->${d.ts}|${d.oracleWhy}|${d.tsNodeType}|${d.tsCapture ?? 'none'}`
    if (!groups.has(key)) groups.set(key, { key, count: 0, example: d, files: new Set() })
    const g = groups.get(key)
    g.count++
    g.files.add(d.file)
  }
  const patterns = [...groups.values()]
    .map((g) => ({
      pattern: g.key,
      count: g.count,
      files: g.files.size,
      oracle: g.example.oracle,
      oracleAlt: g.example.oracleAlt,
      ts: g.example.ts,
      oracleWhy: g.example.oracleWhy,
      tsNodeType: g.example.tsNodeType,
      tsCapture: g.example.tsCapture,
      example: g.example,
    }))
    .sort((a, b) => b.count - a.count)

  return {
    label,
    files: results.length,
    matched,
    agree,
    agreementPct: matched ? +((agree / matched) * 100).toFixed(2) : null,
    altAgree,
    altAgreementPct: matched ? +((altAgree / matched) * 100).toFixed(2) : null,
    agreementPctWithAlts: matched ? +(((agree + altAgree) / matched) * 100).toFixed(2) : null,
    hardDisagreements: matched - agree - altAgree,
    hardDisagreementPct: matched ? +(((matched - agree - altAgree) / matched) * 100).toFixed(2) : null,
    oracleOnlyTokens: oracleOnly,
    tsOnlyTokens: tsOnly,
    boundaryMismatch,
    confusion,
    roleStats,
    patterns,
    disagreements,
    oracleOnlyInventory: [...oracleOnlyInv.values()].sort((a, b) => b.count - a.count),
    tsOnlyInventory: [...tsOnlyInv.values()].sort((a, b) => b.count - a.count),
  }
}

// ---------------------------------------------------------------------------
// 7. run
// ---------------------------------------------------------------------------

await Parser.init()

const parsers = {}
for (const lang of ['typescript', 'tsx']) {
  const p = new Parser()
  const language = await Language.load(new Uint8Array(readFileSync(path.resolve(WASM[lang]))))
  p.setLanguage(language)
  parsers[lang] = p
  parsers[lang]._language = language
}

const { files: sample, buckets } = chooseSample()

// ---------------------------------------------------------------------------
// 7. variants: baseline + the D5 improvement passes
// ---------------------------------------------------------------------------

const BASELINE_RESTRICTIONS = { type: ['type_identifier', 'predefined_type'] }
// The community ECMA set paints *expression* occurrences of the JS builtin
// globals (`Object`, `Array`, `Promise`, ...) with @type.builtin -> role
// `type-reference`, because `type.builtin` has tier 82 and the generic
// `(identifier) @variable` only has tier 55.  The community TS set already
// paints the real `predefined_type` node with @type.builtin, so restricting
// the capture to that node type removes the false positives.
const BUILTIN_RESTRICTIONS = {
  type: ['type_identifier', 'predefined_type'],
  'type.builtin': ['predefined_type'],
}

const VARIANTS = [
  {
    id: 'baseline',
    label: 'baseline (community queries + authored/typescript.scm)',
    typescript: { file: null, extra: null, restrictions: BASELINE_RESTRICTIONS },
    tsx: { file: null, extra: null, restrictions: BASELINE_RESTRICTIONS },
  },
  {
    id: 'patched-queries',
    label: 'patched-queries (authored/d5-authored-typescript.scm - unambiguous bug fixes only)',
    typescript: { file: 'authored/d5-authored-typescript.scm', extra: null, restrictions: BASELINE_RESTRICTIONS },
    tsx: { file: 'authored/d5-authored-typescript.scm', extra: null, restrictions: BASELINE_RESTRICTIONS },
  },
  {
    id: 'patched-all',
    label: 'patched-all (bug fixes + spec-ambiguity resolutions + type.builtin restriction)',
    typescript: {
      file: 'authored/d5-authored-typescript.scm',
      extra: 'authored/d5-authored-spec-typescript.scm',
      restrictions: BUILTIN_RESTRICTIONS,
    },
    tsx: {
      file: 'authored/d5-authored-typescript.scm',
      extra: 'authored/d5-authored-spec-tsx.scm',
      restrictions: BUILTIN_RESTRICTIONS,
    },
  },
]

const stackCache = new Map()
function getStack(langKey, languageObj, file, extra) {
  const key = `${langKey}|${file}|${extra}`
  if (!stackCache.has(key)) stackCache.set(key, buildQueryStack(languageObj, file, extra))
  return stackCache.get(key)
}

console.log(`D5 sample: ${sample.length} files`)

const variantResults = {}
for (const v of VARIANTS) {
  const missing = ['typescript', 'tsx']
    .flatMap((k) => [v[k].file, v[k].extra])
    .filter((f) => f && !existsSync(path.join(QDIR, f)))
  if (missing.length) {
    console.log(`variant ${v.id}: SKIPPED (missing ${missing.join(', ')})`)
    continue
  }
  const results = []
  for (const s of sample) {
    const lang = s.file.endsWith('.tsx') ? 'tsx' : 'typescript'
    const cfg = v[lang]
    const stack = getStack(lang, parsers[lang]._language, cfg.file, cfg.extra)
    const r = compareFile(s.file, lang, stack, parsers, cfg.restrictions)
    r.bucket = s.bucket
    results.push(r)
  }
  variantResults[v.id] = results
}

const baselineResults = variantResults.baseline
const variantAgg = {}
for (const v of VARIANTS) {
  if (!variantResults[v.id]) continue
  variantAgg[v.id] = aggregate(variantResults[v.id], v.label)
}

const baseline = variantAgg.baseline
const patched = variantAgg['patched-all'] ?? variantAgg['patched-queries'] ?? null


// ---------------------------------------------------------------------------
// 8. write raw results
// ---------------------------------------------------------------------------

const fileReport = baselineResults.map((r) => ({
  file: r.file,
  bucket: r.bucket,
  lang: r.lang,
  bytes: r.bytes,
  lines: r.lines,
  asciiOnly: r.asciiOnly,
  offsetUnitMismatches: r.offsetUnitMismatches,
  hasBom: r.hasBom,
  treeSitterRootHasError: r.tsRootHasError,
  tsParseDiagnostics: r.tsParseDiagnostics,
  oracleTokens: r.oracleTokens,
  treeSitterIdentifierTokens: r.tsTokens,
  matched: r.pairs.length,
  agree: r.pairs.filter((p) => p.o.role === p.t.role).length,
  oracleOnly: r.oracleOnly.length,
  tsOnly: r.tsOnly.length,
  boundaryMismatch: r.boundaryMismatch,
  paintMismatch: r.paintMismatch,
}))

function patternDiff(a, b) {
  const ma = new Map(a.patterns.map((p) => [p.pattern, p.count]))
  const mb = new Map(b.patterns.map((p) => [p.pattern, p.count]))
  const keys = new Set([...ma.keys(), ...mb.keys()])
  return [...keys]
    .map((k) => ({
      pattern: k,
      before: ma.get(k) ?? 0,
      after: mb.get(k) ?? 0,
      delta: (mb.get(k) ?? 0) - (ma.get(k) ?? 0),
    }))
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta) || y.after - x.after)
}

function variantBlock(a) {
  if (!a) return null
  return {
    label: a.label,
    matched: a.matched,
    agree: a.agree,
    agreementPct: a.agreementPct,
    altAgree: a.altAgree,
    altAgreementPct: a.altAgreementPct,
    agreementPctWithAlts: a.agreementPctWithAlts,
    hardDisagreements: a.hardDisagreements,
    hardDisagreementPct: a.hardDisagreementPct,
    oracleOnlyTokens: a.oracleOnlyTokens,
    tsOnlyTokens: a.tsOnlyTokens,
    boundaryMismatch: a.boundaryMismatch,
    oracleOnlyInventory: a.oracleOnlyInventory,
    tsOnlyInventory: a.tsOnlyInventory,
    confusion: [...a.confusion.entries()].map(([k, v]) => {
      const [oracle, ts] = k.split('|')
      return { oracle, ts, count: v }
    }).sort((x, y) => y.count - x.count),
    roleStats: a.roleStats,
    patterns: a.patterns,
    disagreements: a.disagreements,
  }
}

const payload = {
  study: 'D5 - role model validation against the TypeScript compiler API',
  generated: 'deterministic, no network',
  sample: {
    files: sample.map((s) => ({ file: s.file, bucket: s.bucket })),
    buckets,
    counts: {
      files: sample.length,
      nonAsciiFiles: baselineResults.filter((r) => !r.asciiOnly).length,
      asciiFiles: baselineResults.filter((r) => r.asciiOnly).length,
      bomFiles: baselineResults.filter((r) => r.hasBom).length,
      excludedForEncoding: 0,
      offsetUnit: 'utf16-code-units (web-tree-sitter parse(string), measured)',
      offsetUnitMismatchLeaves: baselineResults.reduce((a, r) => a + r.offsetUnitMismatches, 0),
      tsxFiles: baselineResults.filter((r) => r.lang === 'tsx').length,
      tsFiles: baselineResults.filter((r) => r.lang === 'typescript').length,
      filesWithTreeSitterError: baselineResults.filter((r) => r.tsRootHasError).length,
      filesWithTsParseDiagnostics: baselineResults.filter((r) => r.tsParseDiagnostics > 0).length,
      paintMismatchLeaves: baselineResults.reduce((a, r) => a + r.paintMismatch, 0),
    },
  },
  oracleRules: {
    definition: 'name of a named entity: function/class/interface/type alias/enum/method/property/module/type parameter',
    variable: 'plain identifier - variable declaration or reference (NOT a definition)',
    parameter: 'parameter name',
    call: 'call site (callee of a call expression, method call, tagged template)',
    'type-reference': 'reference to a type / class / constructor (type position, heritage, new expression, JSX tag)',
    import: 'import specifier / default import / namespace import / import-equals',
    export: 'export specifier / namespace export',
    property: 'member access, object literal key, JSX attribute, decorator identifier',
  },
  baseline: variantBlock(baseline),
  patched: variantBlock(patched),
  variants: VARIANTS.filter((v) => variantAgg[v.id]).map((v) => ({
    id: v.id,
    label: v.label,
    typescript: v.typescript,
    tsx: v.tsx,
    patternDiffVsBaseline: v.id === 'baseline' ? [] : patternDiff(baseline, variantAgg[v.id]),
    ...variantBlock(variantAgg[v.id]),
  })),
  perFile: fileReport,
}

writeFileSync(path.join(OUT, 'd5-oracle.json'), JSON.stringify(payload, null, 2))

// ---------------------------------------------------------------------------
// 9. human summary
// ---------------------------------------------------------------------------

const pct = (n, d) => (d ? `${((n / d) * 100).toFixed(2)}%` : 'n/a')
console.log('')
console.log('='.repeat(78))
console.log('D5 - tree-sitter role model vs the TypeScript compiler API')
console.log('='.repeat(78))
console.log(`files sampled            : ${sample.length}`)
console.log(`  ts / tsx               : ${payload.sample.counts.tsFiles} / ${payload.sample.counts.tsxFiles}`)
console.log(`  non-ascii files          : ${payload.sample.counts.nonAsciiFiles}  (ascii: ${payload.sample.counts.asciiFiles})`)
console.log(`  offset unit              : ${payload.sample.counts.offsetUnit}`)
console.log(`  offset-unit mismatches   : ${payload.sample.counts.offsetUnitMismatchLeaves} leaves`)
console.log(`  tree-sitter parse error : ${payload.sample.counts.filesWithTreeSitterError} files`)
console.log(`  TS parse diagnostics    : ${payload.sample.counts.filesWithTsParseDiagnostics} files`)
console.log('')
console.log(`identifier tokens matched : ${baseline.matched}`)
console.log(`agreement (exact)         : ${baseline.agree} / ${baseline.matched} = ${baseline.agreementPct}%`)
console.log(`agreement (+ spec-ambiguous alt): ${baseline.agreementPctWithAlts}%  (alt resolves ${baseline.altAgree})`)
console.log(`hard disagreements        : ${baseline.hardDisagreements} (${baseline.hardDisagreementPct}%)`)
console.log(`oracle-only tokens        : ${baseline.oracleOnlyTokens}`)
console.log(`tree-sitter-only tokens   : ${baseline.tsOnlyTokens}`)
console.log('')
console.log('--- tokenization gaps ---')
console.log('oracle-only (TS saw it, tree-sitter did not emit an identifier leaf):')
for (const x of baseline.oracleOnlyInventory.slice(0, 12)) console.log(`   ${String(x.count).padStart(6)}  ${x.key}   e.g. ${x.example.snippet}`)
console.log('tree-sitter-only (tree-sitter emitted it, TS did not):')
for (const x of baseline.tsOnlyInventory.slice(0, 12)) console.log(`   ${String(x.count).padStart(6)}  ${x.key}   e.g. ${x.example.snippet}`)
console.log('')
console.log('--- per-role precision / recall (tree-sitter = prediction) ---')
console.log('role            oracle   predicted      TP      FP      FN   precision   recall       F1')
for (const [role, s] of Object.entries(baseline.roleStats)) {
  if (!s.oracleCount && !s.predictedCount) continue
  console.log(
    `${role.padEnd(14)} ${String(s.oracleCount).padStart(6)} ${String(s.predictedCount).padStart(10)} ${String(s.tp).padStart(7)} ${String(s.fp).padStart(7)} ${String(s.fn).padStart(7)}   ${String(s.precision ?? '-').padStart(9)} ${String(s.recall ?? '-').padStart(8)} ${String(s.f1 ?? '-').padStart(8)}`,
  )
}
console.log('')
console.log('--- top 20 disagreement patterns ---')
for (const p of baseline.patterns.slice(0, 20)) {
  console.log(`${String(p.count).padStart(6)}  oracle=${p.oracle} ts=${p.ts}  [${p.oracleWhy} / ${p.tsNodeType} / @${p.tsCapture ?? 'none'}]`)
  console.log(`        ${p.example.snippet}`)
}
console.log('')
console.log('--- improvement pass (variants) ---')
for (const v of VARIANTS) {
  const a = variantAgg[v.id]
  if (!a) continue
  const d = (a.agreementPct - baseline.agreementPct).toFixed(2)
  console.log(
    `${v.id.padEnd(16)} exact ${String(a.agreementPct).padStart(6)}%  (+alt ${String(a.agreementPctWithAlts).padStart(6)}%)  hard ${String(a.hardDisagreements).padStart(5)}  delta ${d} pts`,
  )
}
for (const v of VARIANTS) {
  const a = variantAgg[v.id]
  if (!a || v.id === 'baseline') continue
  console.log('')
  console.log(`--- per-class delta: baseline -> ${v.id} ---`)
  for (const row of patternDiff(baseline, a).filter((x) => x.delta !== 0).slice(0, 25)) {
    console.log(`${String(row.delta).padStart(7)}  ${String(row.before).padStart(5)} -> ${String(row.after).padStart(5)}  ${row.pattern}`)
  }
}

console.log('')
console.log(`wrote ${path.join(OUT, 'd5-oracle.json')}`)
