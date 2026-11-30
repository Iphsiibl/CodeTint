/**
 * D1f - The role painting model, measured.
 *
 * Builds the CodeTint query stack for TypeScript/TSX and paints the tree with the
 * innermost-ancestor model implemented in lib/roles.mjs, then reports:
 *   - role distribution
 *   - coloured vs unknown coverage over the leaf surface
 *   - how many leaves are unknown and of which node types
 *   - which capture names are still unmapped
 *
 * The sample is a real, large file from the TypeScript compiler
 * (src/compiler/checker.ts, 53k lines) and a real React/TSX file.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery, predicateAudit } from './lib/rewrite.mjs'
import { paintTree, ROLES } from './lib/roles.mjs'
import path from 'node:path'

await Parser.init()
mkdirSync(path.resolve('out'), { recursive: true })

const Q = path.resolve('queries')
const read = (p) => readFileSync(path.join(Q, p), 'utf8')

const LANG_CONFIG = {
  typescript: {
    wasm: 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm',
    parts: [
      ['nvim/ecma__highlights.scm', 'highlights'],
      ['nvim/typescript__highlights.scm', 'highlights'],
      ['nvim/ecma__locals.scm', 'locals'],
      ['nvim/typescript__locals.scm', 'locals'],
      ['tags', 'tags'],
      ['authored/typescript.scm', 'authored'],
    ],
    file: 'corpus/ts/TypeScript-5.9.2/src/compiler/checker.ts',
  },
  tsx: {
    wasm: 'node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm',
    parts: [
      ['nvim/ecma__highlights.scm', 'highlights'],
      ['nvim/typescript__highlights.scm', 'highlights'],
      ['nvim/jsx__highlights.scm', 'highlights'],
      ['nvim/ecma__locals.scm', 'locals'],
      ['nvim/typescript__locals.scm', 'locals'],
      ['tags', 'tags'],
      ['authored/typescript.scm', 'authored'],
    ],
    file: 'corpus/tsx/query-main/packages/react-query/src/useQuery.ts',
  },
}

function loadPart(spec) {
  if (spec === 'tags') {
    return readFileSync(path.resolve('node_modules/tree-sitter-typescript/queries/tags.scm'), 'utf8')
  }
  return read(spec)
}

const results = {}
for (const lang of Object.keys(LANG_CONFIG)) {
  const cfg = LANG_CONFIG[lang]
  const parts = cfg.parts.map(([p, kind]) => ({ path: p, kind, source: rewriteQuery(loadPart(p)) }))
  const source = parts.map((p) => p.source).join('\n')
  const audit = predicateAudit(source)

  const parser = new Parser()
  const language = await Language.load(new Uint8Array(readFileSync(path.resolve(cfg.wasm))))
  parser.setLanguage(language)

  const entry = {
    lang,
    parts: parts.map((p) => ({ path: p.path, kind: p.kind, bytes: p.source.length })),
    sourceBytes: source.length,
    predicateAudit: audit,
  }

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

  const file = path.resolve(cfg.file)
  const src = readFileSync(file, 'utf8')
  const tree = parser.parse(src)

  const capsByNode = new Map()
  for (const cap of query.captures(tree.rootNode)) {
    if (!capsByNode.has(cap.node.id)) capsByNode.set(cap.node.id, [])
    capsByNode.get(cap.node.id).push(cap.name)
  }
  entry.captureCount = [...capsByNode.values()].reduce((n, v) => n + v.length, 0)
  entry.capturedNodes = capsByNode.size

  const painted = paintTree(tree.rootNode, capsByNode)
  entry.sample = {
    file: path.relative(process.cwd(), file),
    bytes: src.length,
    lines: src.split('\n').length,
  }
  entry.stats = painted.stats
  entry.segments = painted.segments.length
  entry.roles = ROLES
  entry.roleCounts = painted.stats.roleCounts
  entry.colouredPct = painted.stats.colouredPct
  entry.unknownPct = painted.stats.unknownPct
  results[lang] = entry

  console.log(`\n== ${lang} ==  query ${source.length} B  captures ${entry.captureCount} on ${entry.capturedNodes} nodes`)
  console.log(`   sample ${entry.sample.file} (${entry.sample.lines} lines)`)
  console.log(`   leaves ${painted.stats.leaves}  segments ${painted.segments.length}  coloured ${entry.colouredPct}%  unknown ${entry.unknownPct}%`)
  console.log('   roles:', Object.entries(painted.stats.roleCounts).map(([r, c]) => `${r}:${c}`).join(' '))
  console.log('   unmapped:', painted.stats.unmappedCaptures.map((u) => `${u.capture}:${u.count}`).join(' ') || '(none)')
  console.log('   top unknown node types:', painted.stats.topUnknownNodeTypes.map((u) => `${u.type}:${u.count}`).join(' ') || '(none)')
}

writeFileSync(path.resolve('out/d1f-role-painting.json'), JSON.stringify(results, null, 2))
console.log('\nwrote out/d1f-role-painting.json')
