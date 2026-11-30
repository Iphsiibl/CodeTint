/**
 * D1b - Which highlight-query source can actually produce the role set?
 *
 * Candidates for TypeScript:
 *   bundled  - queries/*.scm shipped inside tree-sitter-typescript
 *   nvim     - nvim-treesitter (MIT):  queries/ecma + queries/typescript
 *   helix    - helix (MPL-2.0):         runtime/queries/ecma + runtime/queries/_typescript
 *
 * For each candidate we resolve the `; inherits:` chain, compile the query with
 * web-tree-sitter (unsupported predicates are a hard failure), run it over a real
 * 3.1 MB / 53k-line TypeScript source file and measure token coverage.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { Parser, Language, Query } from 'web-tree-sitter'
import path from 'node:path'

await Parser.init()
mkdirSync(path.resolve('out'), { recursive: true })

const QDIR = path.resolve('queries')
const readQ = (p) => (p ? readFileSync(path.join(QDIR, p), 'utf8') : null)

/** resolve `; inherits: a,b` relative to a query set root */
function resolve(set, lang, kind) {
  const files = []
  const seen = new Set()
  const walk = (name) => {
    if (seen.has(name)) return
    seen.add(name)
    const candidates = [...new Set([`${name}/${kind}.scm`, `${lang}/${kind}.scm`])]
    for (const rel of candidates) {
      try {
        const text = readFileSync(path.join(QDIR, set, rel.replace(/\//g, '__')), 'utf8')
        files.push({ file: `${set}/${rel}`, text })
        const inh = [...text.matchAll(/^;\s*inherits:\s*(.+)$/gm)].flatMap((m) => m[1].split(',').map((s) => s.trim()))
        for (const i of inh) walk(i)
        return
      } catch { /* try next candidate */ }
    }
  }
  walk(lang)
  return files
}

const SUPPORTED_PREDICATES = new Set([
  'eq?', 'not-eq?', 'any-eq?', 'any-not-eq?', 'match?', 'not-match?',
  'any-of?', 'not-any-of?', 'is?', 'is-not?', 'set!',
])

const CANDIDATES = [
  { name: 'bundled', kind: 'highlights', files: [{ file: 'bundled/highlights.scm', text: readFileSync(path.resolve('node_modules/tree-sitter-typescript/queries/highlights.scm'), 'utf8') }] },
  { name: 'bundled+locals+tags', kind: 'highlights', files: [
    { file: 'bundled/highlights.scm', text: readFileSync(path.resolve('node_modules/tree-sitter-typescript/queries/highlights.scm'), 'utf8') },
    { file: 'bundled/locals.scm', text: readFileSync(path.resolve('node_modules/tree-sitter-typescript/queries/locals.scm'), 'utf8') },
    { file: 'bundled/tags.scm', text: readFileSync(path.resolve('node_modules/tree-sitter-typescript/queries/tags.scm'), 'utf8') },
  ] },
  { name: 'nvim', kind: 'highlights', files: resolve('nvim', 'typescript', 'highlights') },
  { name: 'nvim+locals', kind: 'highlights', files: [...resolve('nvim', 'typescript', 'highlights'), ...resolve('nvim', 'typescript', 'locals')] },
  { name: 'helix', kind: 'highlights', files: resolve('helix', 'typescript', 'highlights') },
  { name: 'helix+locals', kind: 'highlights', files: [...resolve('helix', 'typescript', 'highlights'), ...resolve('helix', 'typescript', 'locals')] },
]

const sample = path.resolve('corpus/ts/TypeScript-5.9.2/src/compiler/checker.ts')
const src = readFileSync(sample, 'utf8')

const parser = new Parser()
const tsLang = await Language.load(new Uint8Array(readFileSync(path.resolve('node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm'))))
parser.setLanguage(tsLang)
const tree = parser.parse(src)

// leaf inventory
const leaves = []
const collectLeaves = (n) => {
  if (n.childCount === 0) { leaves.push(n); return }
  for (let i = 0; i < n.childCount; i++) collectLeaves(n.child(i))
}
collectLeaves(tree.rootNode)
const leafTypes = new Map()
for (const l of leaves) leafTypes.set(l.type, (leafTypes.get(l.type) ?? 0) + 1)

const ROLE_PREFIXES = ['definition.', 'reference.', 'local.definition', 'local.reference', 'local.scope', 'name']

const report = { sample: { file: path.relative(process.cwd(), sample), bytes: src.length, lines: src.split('\n').length }, leafTotal: leaves.length, leafTypes: [...leafTypes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20), candidates: [] }

for (const c of CANDIDATES) {
  const source = c.files.map((f) => f.text).join('\n')
  const preds = [...source.matchAll(/#([\w!?-]+)/g)].map((m) => m[1])
  const unsupported = [...new Set(preds.filter((p) => !SUPPORTED_PREDICATES.has(p)))]

  const entry = { name: c.name, files: c.files.map((f) => ({ file: f.file, bytes: f.text.length })), sourceBytes: source.length, unsupportedPredicates: unsupported }
  let query
  try {
    query = new Query(tsLang, source)
  } catch (e) {
    entry.compileError = String(e.message ?? e)
    report.candidates.push(entry)
    continue
  }
  entry.compiled = true
  const captures = query.captures(tree.rootNode)
  const byName = new Map()
  const nodeCaptures = new Map()
  for (const cap of captures) {
    byName.set(cap.name, (byName.get(cap.name) ?? 0) + 1)
    if (!nodeCaptures.has(cap.node.id)) nodeCaptures.set(cap.node.id, [])
    nodeCaptures.get(cap.node.id).push(cap.name)
  }
  // coverage over leaves
  let covered = 0, roleCovered = 0
  const uncoveredTypes = new Map()
  for (const l of leaves) {
    const caps = nodeCaptures.get(l.id)
    if (caps) {
      covered++
      if (caps.some((n) => ROLE_PREFIXES.some((p) => n === p || n.startsWith(p)))) roleCovered++
    } else {
      uncoveredTypes.set(l.type, (uncoveredTypes.get(l.type) ?? 0) + 1)
    }
  }
  entry.totalCaptures = captures.length
  entry.leafCoveragePct = +((covered / leaves.length) * 100).toFixed(2)
  entry.roleLeafCoveragePct = +((roleCovered / leaves.length) * 100).toFixed(2)
  entry.captureHistogram = [...byName.entries()].sort((a, b) => b[1] - a[1]).map(([n, c2]) => ({ capture: n, count: c2 }))
  entry.topUncoveredLeafTypes = [...uncoveredTypes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t, c2]) => ({ type: t, count: c2 }))
  report.candidates.push(entry)
}

writeFileSync(path.resolve('out/d1b-query-sets.json'), JSON.stringify(report, null, 2))

console.log(`sample ${report.sample.file}: ${report.sample.lines} lines, ${leaves.length} leaves`)
console.log('leaf types:', report.leafTypes.slice(0, 10).map(([t, c]) => `${t}:${c}`).join(' '))
for (const c of report.candidates) {
  console.log(`\n== ${c.name} == (${c.files.map((f) => f.file).join(' + ')})`)
  console.log(`   source ${c.sourceBytes} B  unsupportedPredicates=[${c.unsupportedPredicates.join(',')}]`)
  if (c.compileError) { console.log(`   COMPILE FAILED: ${c.compileError}`); continue }
  console.log(`   captures=${c.totalCaptures}  leafCoverage=${c.leafCoveragePct}%  roleCoverage=${c.roleLeafCoveragePct}%`)
  console.log('   histogram:', c.captureHistogram.slice(0, 16).map((h) => `${h.capture}:${h.count}`).join(' '))
  console.log('   uncovered top:', c.topUncoveredLeafTypes.slice(0, 6).map((h) => `${h.type}:${h.count}`).join(' '))
}
console.log('\nwrote out/d1b-query-sets.json')
