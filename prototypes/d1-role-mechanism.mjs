/**
 * D1 - Role mechanism.
 * Question: can semantic roles be derived from a node-type lookup table
 * (as the v1 spec assumed), or must they come from tree-sitter queries
 * that match node *context* (parent + field)?
 *
 * Method:
 *  1. For every grammar that ships a wasm: report ABI version, grammar version, payload size.
 *  2. Dump every bundled query file and the capture names it defines.
 *  3. Parse a real-world TypeScript file and run each bundled query against it.
 *  4. For every captured node record (nodeType, parentType, field, captureName).
 *     Then measure: for a single node type, how many distinct capture names /
 *     parent types occur?  If >1, a node-type -> role table cannot work.
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { Parser, Language, Query, LANGUAGE_VERSION, MIN_COMPATIBLE_VERSION } from 'web-tree-sitter'
import {
  GRAMMARS, hasWasm, wasmPath, compressedSizes, queryFiles, captureInventory, walk,
} from './lib/harness.mjs'
import path from 'node:path'

const OUT = path.resolve('out')
mkdirSync(OUT, { recursive: true })

await Parser.init()

const report = { generatedAt: new Date().toISOString(), runtime: { LANGUAGE_VERSION, MIN_COMPATIBLE_VERSION } }

// ---------------------------------------------------------------- 1. grammars
report.grammars = []
for (const lang of Object.keys(GRAMMARS)) {
  const entry = { lang, pkg: GRAMMARS[lang].pkg, wasm: GRAMMARS[lang].wasm }
  if (!hasWasm(lang)) {
    entry.hasWasm = false
    entry.queries = queryFiles(lang).map((q) => ({ name: q.name, bytes: q.bytes }))
    report.grammars.push(entry)
    continue
  }
  entry.hasWasm = true
  entry.sizes = compressedSizes(lang)
  const lang_ = await Language.load(new Uint8Array((await import('node:fs')).readFileSync(wasmPath(lang))))
  entry.abiVersion = lang_.abiVersion
  entry.grammarVersion = lang_.metadata
  entry.abiCompatible = lang_.abiVersion >= MIN_COMPATIBLE_VERSION && lang_.abiVersion <= LANGUAGE_VERSION
  entry.queries = queryFiles(lang).map((q) => ({ name: q.name, bytes: q.bytes, captures: captureInventory(q.source).names }))
  report.grammars.push(entry)
}

// ------------------------------------------------- 2. real file + query runs
const CORPUS = path.resolve('corpus')
const sample = path.join(CORPUS, 'ts', 'TypeScript-5.9.2', 'src', 'compiler', 'checker.ts')
const src = (await import('node:fs')).readFileSync(sample, 'utf8')

const parser = new Parser()
const tsLang = await Language.load(new Uint8Array((await import('node:fs')).readFileSync(wasmPath('typescript'))))
parser.setLanguage(tsLang)
const tree = parser.parse(src)

report.sample = { file: path.relative(CORPUS, sample), bytes: Buffer.byteLength(src), lines: src.split('\n').length }
report.sample.nodeCount = tree.rootNode.descendantCount

// node type frequency (top 25)
const typeFreq = new Map()
const cursor = tree.walk()
const visit = (n) => {
  typeFreq.set(n.type, (typeFreq.get(n.type) ?? 0) + 1)
  for (let i = 0; i < n.childCount; i++) visit(n.child(i))
}
visit(tree.rootNode)
report.sample.topNodeTypes = [...typeFreq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)
  .map(([t, c]) => ({ type: t, count: c }))

// ------------------------------------------------- 3. run every bundled query
report.queryRuns = []
for (const q of queryFiles('typescript')) {
  let query
  try {
    query = new Query(tsLang, q.source)
  } catch (e) {
    report.queryRuns.push({ query: q.name, error: String(e.message ?? e) })
    continue
  }
  const captures = query.captures(tree.rootNode)
  const byName = new Map()
  // nodeType + parentType + field  =>  which capture names land on which node type
  const byNodeType = new Map()
  for (const c of captures) {
    byName.set(c.name, (byName.get(c.name) ?? 0) + 1)
    const n = c.node
    const parent = n.parent
    const field = parent ? parent.fieldNameForChild(n.id - parent.id) : null
    const key = n.type
    if (!byNodeType.has(key)) byNodeType.set(key, { nodeType: key, count: 0, captureNames: new Set(), parentTypes: new Set(), fields: new Set() })
    const e = byNodeType.get(key)
    e.count++
    e.captureNames.add(c.name)
    if (parent) e.parentTypes.add(parent.type)
    if (field) e.fields.add(field)
  }
  report.queryRuns.push({
    query: q.name,
    source: q.source,
    totalCaptures: captures.length,
    captureCounts: [...byName.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => ({ capture: n, count: c })),
    byNodeType: [...byNodeType.values()]
      .sort((a, b) => b.count - a.count)
      .map((e) => ({
        nodeType: e.nodeType,
        count: e.count,
        captureNames: [...e.captureNames].sort(),
        parentTypes: [...e.parentTypes].sort().slice(0, 12),
        parentTypeCount: e.parentTypes.size,
        fields: [...e.fields].sort(),
      })),
  })
}

// ------------------------------------- 4. can node type alone determine role?
const ambiguity = []
for (const run of report.queryRuns) {
  if (!run.byNodeType) continue
  for (const e of run.byNodeType) {
    if (e.captureNames.length > 1) {
      ambiguity.push({ query: run.query, nodeType: e.nodeType, count: e.count, captureNames: e.captureNames, parentTypeCount: e.parentTypeCount, parentTypes: e.parentTypes })
    }
  }
}
report.ambiguousNodeTypes = ambiguity.sort((a, b) => b.count - a.count)
report.ambiguitySummary = {
  queriesRun: report.queryRuns.length,
  nodeTypesWithMultipleRoles: ambiguity.length,
  totalNodeTypesExamined: report.queryRuns.reduce((n, r) => n + (r.byNodeType?.length ?? 0), 0),
}

writeFileSync(path.join(OUT, 'd1-role-mechanism.json'), JSON.stringify(report, null, 2))

// ------------------------------------------------------------ console summary
const f = (n) => n.toLocaleString('en-US')
console.log(`runtime LANGUAGE_VERSION=${LANGUAGE_VERSION} MIN_COMPATIBLE_VERSION=${MIN_COMPATIBLE_VERSION}`)
console.log('\n== grammar matrix ==')
for (const g of report.grammars) {
  if (!g.hasWasm) { console.log(`  ${g.lang.padEnd(11)} NO WASM  queries: ${g.queries.map((q) => q.name).join(',') || '(none)'}`); continue }
  console.log(`  ${g.lang.padEnd(11)} wasm raw=${f(g.sizes.raw)} gzip=${f(g.sizes.gzip)} br=${f(g.sizes.brotli)} abi=${g.abiVersion} ok=${g.abiCompatible} v=${g.grammarVersion?.major_version}.${g.grammarVersion?.minor_version}.${g.grammarVersion?.patch_version}`)
  for (const q of g.queries) console.log(`      query ${q.name} (${q.bytes}B) captures: ${q.captures.join(' ') || '(none)'}`)
}
console.log(`\n== sample: ${report.sample.file} (${f(report.sample.bytes)} B, ${f(report.sample.lines)} lines, ${f(report.sample.nodeCount)} nodes) ==`)
console.log('top node types:', report.sample.topNodeTypes.slice(0, 12).map((t) => `${t.type}:${t.count}`).join(' '))
for (const run of report.queryRuns) {
  console.log(`\n-- query ${run.query} -- ${run.error ?? `${run.totalCaptures} captures`}`)
  if (run.captureCounts) console.log('   captures:', run.captureCounts.map((c) => `${c.capture}:${c.count}`).join(' '))
  if (run.byNodeType) {
    console.log('   node types touched:', run.byNodeType.length)
    for (const e of run.byNodeType.slice(0, 14)) {
      console.log(`     ${e.nodeType} x${e.count} -> [${e.captureNames.join(',')}] parents=${e.parentTypeCount} ${e.parentTypes.slice(0, 6).join('|')}`)
    }
  }
}
console.log('\n== ambiguity ==')
console.log(JSON.stringify(report.ambiguitySummary))
for (const a of ambiguity.slice(0, 12)) {
  console.log(`  ${a.query} ${a.nodeType} x${a.count}: roles=[${a.captureNames.join(',')}] distinctParents=${a.parentTypeCount}`)
}
console.log(`\nwrote out/d1-role-mechanism.json`)
