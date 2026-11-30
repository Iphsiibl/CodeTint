/**
 * D1d - The role mapping.
 *
 * Builds the CodeTint query stack for TypeScript from
 *   base    : nvim-treesitter (MIT) ecma + typescript highlights & locals,
 *             rewritten so web-tree-sitter evaluates every predicate
 *   tags    : tree-sitter-typescript's own queries/tags.scm (definition/reference of
 *             functions, classes, interfaces, types)
 *   authored: prototypes/queries/authored/typescript.scm (import/export/literal/definition)
 * then maps every capture to one of the 17 roles from the v1 spec and measures how
 * much of the token surface actually receives a role.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery, predicateAudit } from './lib/rewrite.mjs'
import path from 'node:path'

await Parser.init()
mkdirSync(path.resolve('out'), { recursive: true })

const Q = path.resolve('queries')
const read = (p) => readFileSync(path.join(Q, p), 'utf8')

/** the 17 roles the v1 spec defines */
const ROLES = ['definition', 'call', 'type-reference', 'import', 'export', 'keyword', 'operator',
  'punctuation', 'property', 'variable', 'parameter', 'string', 'number', 'boolean', 'null',
  'comment', 'unknown']

/** capture name -> role. Evaluated in order; the first hit for a node wins. */
const ROLE_TABLE = [
  ['local.definition.parameter', 'parameter'],
  ['variable.parameter', 'parameter'],
  ['local.definition.import', 'import'],
  ['import.source', 'import'],
  ['import', 'import'],
  ['export', 'export'],
  ['definition.function', 'definition'],
  ['definition.class', 'definition'],
  ['definition.interface', 'definition'],
  ['definition.type', 'definition'],
  ['definition.enum', 'definition'],
  ['definition.method', 'definition'],
  ['definition.property', 'definition'],
  ['definition.variable', 'definition'],
  ['definition.constant', 'definition'],
  ['definition.module', 'definition'],
  ['local.definition.var', 'definition'],
  ['local.definition.function', 'definition'],
  ['local.definition', 'definition'],
  ['name', 'definition'],
  ['function.call', 'call'],
  ['function.method.call', 'call'],
  ['reference.call', 'call'],
  ['type', 'type-reference'],
  ['type.builtin', 'type-reference'],
  ['reference.type', 'type-reference'],
  ['reference.class', 'type-reference'],
  ['variable.member', 'property'],
  ['variable.other.member', 'property'],
  ['property', 'property'],
  ['function', 'definition'],
  ['function.method', 'definition'],
  ['constructor', 'definition'],
  ['local.reference', 'variable'],
  ['variable', 'variable'],
  ['constant', 'variable'],
  ['string', 'string'],
  ['string.special', 'string'],
  ['string.special.url', 'string'],
  ['string.escape', 'string'],
  ['string.regexp', 'string'],
  ['character.special', 'string'],
  ['number', 'number'],
  ['boolean', 'boolean'],
  ['null', 'null'],
  ['comment', 'comment'],
  ['comment.documentation', 'comment'],
  ['keyword', 'keyword'],
  ['operator', 'operator'],
  ['punctuation', 'punctuation'],
]
const ROLE_BY_CAPTURE = new Map(ROLE_TABLE)
function roleOf(capture) {
  if (ROLE_BY_CAPTURE.has(capture)) return ROLE_BY_CAPTURE.get(capture)
  const dotted = capture.split('.')
  while (dotted.length > 1) {
    dotted.pop()
    const k = dotted.join('.')
    if (ROLE_BY_CAPTURE.has(k)) return ROLE_BY_CAPTURE.get(k)
  }
  return null
}

const LANG_CONFIG = {
  typescript: {
    wasm: 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm',
    base: [
      ['nvim/ecma__highlights.scm', 'highlights'],
      ['nvim/typescript__highlights.scm', 'highlights'],
      ['nvim/ecma__locals.scm', 'locals'],
      ['nvim/typescript__locals.scm', 'locals'],
      ['tags', 'tags'],
      ['authored/typescript.scm', 'authored'],
    ],
  },
  tsx: {
    wasm: 'node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm',
    base: [
      ['nvim/ecma__highlights.scm', 'highlights'],
      ['nvim/typescript__highlights.scm', 'highlights'],
      ['nvim/jsx__highlights.scm', 'highlights'],
      ['nvim/ecma__locals.scm', 'locals'],
      ['nvim/typescript__locals.scm', 'locals'],
      ['tags', 'tags'],
      ['authored/typescript.scm', 'authored'],
    ],
  },
}

function loadPart(spec) {
  if (spec === 'tags') return readFileSync(path.resolve('node_modules/tree-sitter-typescript/queries/tags.scm'), 'utf8')
  return read(spec)
}

const results = {}
for (const lang of Object.keys(LANG_CONFIG)) {
  const cfg = LANG_CONFIG[lang]
  const parts = cfg.base.map(([p, kind]) => ({ path: p, kind, source: rewriteQuery(loadPart(p)) }))
  const source = parts.map((p) => p.source).join('\n')
  const audit = predicateAudit(source)

  const parser = new Parser()
  const language = await Language.load(new Uint8Array(readFileSync(path.resolve(cfg.wasm))))
  parser.setLanguage(language)

  const entry = { lang, parts: parts.map((p) => ({ path: p.path, kind: p.kind, bytes: p.source.length })), sourceBytes: source.length, predicateAudit: audit }
  let query
  try {
    query = new Query(language, source)
  } catch (e) {
    entry.compileError = String(e.message ?? e)
    results[lang] = entry
    console.log(`${lang}: COMPILE FAILED -> ${entry.compileError}`)
    continue
  }
  entry.compiled = true

  // measure on a real file
  const file = lang === 'tsx'
    ? path.resolve('corpus/tsx/query-main/packages/react-query/src/useQuery.ts')
    : path.resolve('corpus/ts/TypeScript-5.9.2/src/compiler/checker.ts')
  const src = readFileSync(file, 'utf8')
  const tree = parser.parse(src)
  const leaves = []
  const collect = (n) => { if (n.childCount === 0) { leaves.push(n); return } for (let i = 0; i < n.childCount; i++) collect(n.child(i)) }
  collect(tree.rootNode)

  const capsByNode = new Map()
  for (const cap of query.captures(tree.rootNode)) {
    if (!capsByNode.has(cap.node.id)) capsByNode.set(cap.node.id, [])
    capsByNode.get(cap.node.id).push(cap.name)
  }

  const roleCount = new Map()
  const unknownByType = new Map()
  const unmappedCaptures = new Map()
  let coloured = 0
  for (const l of leaves) {
    const caps = capsByNode.get(l.id) ?? []
    let role = null
    for (const c of caps) {
      const r = roleOf(c)
      if (r) { role = r; break }
      unmappedCaptures.set(c, (unmappedCaptures.get(c) ?? 0) + 1)
    }
    if (!role) {
      role = 'unknown'
      unknownByType.set(l.type, (unknownByType.get(l.type) ?? 0) + 1)
    } else coloured++
    roleCount.set(role, (roleCount.get(role) ?? 0) + 1)
  }

  entry.sample = { file: path.relative(process.cwd(), file), bytes: src.length, lines: src.split('\n').length, leaves: leaves.length }
  entry.roleCounts = Object.fromEntries([...roleCount.entries()].sort((a, b) => b[1] - a[1]))
  entry.colouredPct = +((coloured / leaves.length) * 100).toFixed(2)
  entry.unknownPct = +(100 - entry.colouredPct).toFixed(2)
  entry.topUnknownNodeTypes = [...unknownByType.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t, c]) => ({ type: t, count: c }))
  entry.unmappedCaptures = [...unmappedCaptures.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => ({ capture: c, count: n }))
  results[lang] = entry

  console.log(`\n== ${lang} ==  source ${source.length} B  predicates unsupported=[${audit.unsupported.join(',')}]`)
  console.log(`   sample ${entry.sample.file} (${entry.sample.lines} lines, ${leaves.length} leaves)`)
  console.log(`   coloured ${entry.colouredPct}%  unknown ${entry.unknownPct}%`)
  console.log('   roles:', Object.entries(entry.roleCounts).map(([r, c]) => `${r}:${c}`).join(' '))
  console.log('   unmapped captures:', entry.unmappedCaptures.slice(0, 12).map((u) => `${u.capture}:${u.count}`).join(' '))
  console.log('   top unknown node types:', entry.topUnknownNodeTypes.slice(0, 8).map((u) => `${u.type}:${u.count}`).join(' '))
}

writeFileSync(path.resolve('out/d1d-role-mapping.json'), JSON.stringify(results, null, 2))
console.log('\nwrote out/d1d-role-mapping.json')
