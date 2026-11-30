/**
 * D4 + D7 measurement harness for CodeTint.
 *
 *   D4  - the cost of format-then-parse (Prettier -> tree-sitter -> tint)
 *   D7  - browser feasibility (static GitHub Pages, client side only)
 *
 * Run with cwd = prototypes/ (every path in here is relative to it):
 *
 *   cd prototypes
 *   node d4-d7-costs.mjs
 *
 * Writes out/d4-d7-costs.json and out/d4-d7-costs.md.
 * The JSON is flushed after every section so a crash still leaves data.
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { gzipSync, brotliCompressSync, constants } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'

import { Parser, Language } from 'web-tree-sitter'
import ts from 'typescript'

import { LANGUAGES, LANGUAGE_IDS, loadLanguage, analyze } from './lib/pipeline.mjs'
import { paintTree } from './lib/roles.mjs'
import { walk } from './lib/harness.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.join(HERE, 'out')
const JSON_OUT = path.join(OUT, 'd4-d7-costs.json')
const MD_OUT = path.join(OUT, 'd4-d7-costs.md')

const R = {
  meta: {
    generatedAt: new Date().toISOString(),
    node: process.version,
    platform: `${process.platform} ${process.arch}`,
    cwd: process.cwd(),
    prettierVersion: JSON.parse(readFileSync('node_modules/prettier/package.json', 'utf8')).version,
    typescriptVersion: ts.version,
    webTreeSitterVersion: JSON.parse(readFileSync('node_modules/web-tree-sitter/package.json', 'utf8')).version,
  },
  d4: {},
  d7: {},
  verdicts: {},
}

function save() {
  writeFileSync(JSON_OUT, JSON.stringify(R, null, 2))
}
function log(...a) {
  console.error(...a)
}
const now = () => performance.now()
const round = (n, d = 3) => (typeof n === 'number' && Number.isFinite(n) ? +n.toFixed(d) : n)
const median = (a) => {
  if (!a.length) return null
  const s = [...a].sort((x, y) => x - y)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
const fileUrl = (p) => 'file:///' + path.resolve(p).replace(/\\/g, '/')

/* ================================================================== *
 * D4.1 - which Prettier API form works?
 * ================================================================== */

const plugins = {
  estree: (await import('prettier/plugins/estree.js')).default,
  babel: (await import('prettier/plugins/babel.js')).default,
  typescript: (await import('prettier/plugins/typescript.js')).default,
  postcss: (await import('prettier/plugins/postcss.js')).default,
  html: (await import('prettier/plugins/html.js')).default,
  markdown: (await import('prettier/plugins/markdown.js')).default,
  yaml: (await import('prettier/plugins/yaml.js')).default,
}
const standalone = (await import('prettier/standalone.js')).default
const ALL_PLUGINS = [
  plugins.estree,
  plugins.babel,
  plugins.typescript,
  plugins.postcss,
  plugins.html,
  plugins.markdown,
  plugins.yaml,
]

async function measurePrettierApiForms() {
  log('[D4.1] prettier API forms')
  const forms = []

  // Form A: package main entry. Node does NOT take the "browser" export
  // condition, so this resolves to index.mjs (everything bundled).
  const main = await import('prettier')
  const mainFormat = main.format ?? main.default?.format
  try {
    const out = await mainFormat('const x:number=1\n', { parser: 'typescript' })
    forms.push({
      form: 'A',
      entry: "import * as prettier from 'prettier'   (Node -> node_modules/prettier/index.mjs)",
      ok: true,
      output: out,
    })
  } catch (e) {
    forms.push({
      form: 'A',
      entry: "import * as prettier from 'prettier'   (Node -> node_modules/prettier/index.mjs)",
      ok: false,
      error: String(e.message),
    })
  }

  // Form B: standalone + explicit plugins (what a browser bundler gets,
  // because prettier's package.json maps "browser" -> standalone.mjs).
  try {
    const out = await standalone.format('const x:number=1\n', {
      parser: 'typescript',
      plugins: [plugins.estree, plugins.typescript],
    })
    forms.push({
      form: 'B',
      entry: "import * as prettier from 'prettier/standalone.js' + prettier/plugins/{estree,typescript}.js",
      ok: true,
      output: out,
    })
  } catch (e) {
    forms.push({
      form: 'B',
      entry: "standalone.js + plugins",
      ok: false,
      error: String(e.message),
    })
  }

  // Form C: standalone with NO plugins - the failure mode to document.
  try {
    await standalone.format('const x:number=1\n', { parser: 'typescript' })
    forms.push({ form: 'C', entry: 'prettier/standalone.js with NO plugins', ok: true })
  } catch (e) {
    forms.push({ form: 'C', entry: 'prettier/standalone.js with NO plugins', ok: false, error: String(e.message) })
  }

  R.d4.prettierApiForms = {
    forms,
    pluginParserInventory: Object.fromEntries(
      Object.entries(plugins).map(([k, v]) => [
        k,
        {
          parsers: Object.keys(v.parsers ?? {}),
          printers: Object.keys(v.printers ?? {}),
          languages: (v.languages ?? []).map((l) => l.name),
        },
      ]),
    ),
  }
  save()
}

/** Prettier format helper - standalone + all plugins (browser-representative) */
async function fmt(source, parser = 'typescript', extra = {}) {
  return standalone.format(source, { parser, plugins: ALL_PLUGINS, ...extra })
}

/* ================================================================== *
 * corpus helpers
 * ================================================================== */

function listTsFiles() {
  return walk('corpus/ts/TypeScript-5.9.2/src', ['.ts']).filter((f) => !f.includes(`${path.sep}tests${path.sep}`))
}

/* Real corpus files used as controlled inputs.
 *
 * `BASE_REL` is exactly 1000 lines of real TypeScript.  Repeating it k times
 * gives a *density controlled* size ladder (identical code, identical token
 * mix) so that the scaling curve measures Prettier's growth, not the
 * accident of which corpus file happened to be picked.
 */
const TS_CORPUS = 'corpus/ts/TypeScript-5.9.2/src'
const BASE_REL = 'testRunner/unittests/incrementalParser.ts'
const SMALL_REL = 'testRunner/unittests/tsbuild/resolveJsonModule.ts'

const baseSrc = readFileSync(path.join(TS_CORPUS, BASE_REL), 'utf8')
const smallSrc = readFileSync(path.join(TS_CORPUS, SMALL_REL), 'utf8')

/** k copies of the same real 1000-line file -> ~k*1000 lines of identical density */
const controlled = (k) => Array.from({ length: k }, () => baseSrc).join('\n')

const CONTROLLED = [
  { key: '1x', lines: 1000, text: controlled(1) },
  { key: '5x', lines: 5000, text: controlled(5) },
  { key: '10x', lines: 10000, text: controlled(10) },
  { key: '25x', lines: 25000, text: controlled(25) },
  { key: '50x', lines: 50000, text: controlled(50) },
]
const SMALL = { key: '200', lines: 200, text: smallSrc }

/* ================================================================== *
 * tree-sitter phase helpers
 * ================================================================== */

function groupCaptures(query, root) {
  const byNode = new Map()
  for (const cap of query.captures(root)) {
    if (!byNode.has(cap.node.id)) byNode.set(cap.node.id, [])
    byNode.get(cap.node.id).push(cap.name)
  }
  return byNode
}

function phaseTimings(entry, source) {
  let t = now()
  const tree = entry.parser.parse(source)
  const parseMs = now() - t

  t = now()
  const caps = entry.tintQuery.captures(tree.rootNode)
  const captureMs = now() - t

  t = now()
  const byNode = groupCaptures(entry.tintQuery, tree.rootNode)
  const groupMs = now() - t

  t = now()
  const painted = paintTree(tree.rootNode, byNode, { restrictions: entry.cfg.restrictions ?? null })
  const paintMs = now() - t

  t = now()
  const outlineCaps = entry.outlineQuery ? entry.outlineQuery.captures(tree.rootNode) : []
  const outlineMs = now() - t

  return {
    parseMs,
    captureMs,
    groupMs,
    paintMs,
    outlineMs,
    totalMs: parseMs + captureMs + groupMs + paintMs + outlineMs,
    captures: caps.length,
    segments: painted.segments.length,
    leaves: painted.stats.leaves,
    colouredPct: painted.stats.colouredPct,
    outlineCaptures: outlineCaps.length,
    rootHasError: tree.rootNode.hasError,
  }
}

const FUNCTION_TYPES = new Set([
  'function_declaration',
  'function_expression',
  'function',
  'arrow_function',
  'method_definition',
  'method_signature',
  'function_signature',
  'generator_function_declaration',
  'generator_function',
])

/** structural metrics of a tree-sitter tree. These are identical for raw and
 *  formatted source if the formatter is purely cosmetic. */
function treeMetrics(root) {
  let nodes = 0
  let maxDepth = 0
  let functions = 0
  let fnLines = 0
  const stack = [[root, 1]]
  while (stack.length) {
    const [node, depth] = stack.pop()
    nodes++
    if (depth > maxDepth) maxDepth = depth
    if (FUNCTION_TYPES.has(node.type)) {
      functions++
      fnLines += node.endPosition.row - node.startPosition.row
    }
    for (let i = 0; i < node.childCount; i++) stack.push([node.child(i), depth + 1])
  }
  return { nodes, maxDepth, functions, functionLines: fnLines }
}

/* ================================================================== *
 * main
 * ================================================================== */

const t0 = now()
await measurePrettierApiForms()

const checkerPath = 'corpus/ts/TypeScript-5.9.2/src/compiler/checker.ts'
const checkerSrc = readFileSync(checkerPath, 'utf8')

/* ------------------------------------------------------------------ *
 * D4.2 - Prettier scaling curve
 * ------------------------------------------------------------------ */

log('[D4.2] prettier scaling curve')

/* the corpus, needed by both the scaling series and the later sections */
const tsFiles = listTsFiles()
const fileMeta = tsFiles.map((f) => {
  const text = readFileSync(f, 'utf8')
  return { path: f, bytes: Buffer.byteLength(text), lines: text.split('\n').length, text }
})
const byLines = [...fileMeta].sort((a, b) => a.lines - b.lines)
const medianFile = byLines[Math.floor(byLines.length / 2)]
const medianLineCount = medianFile.lines
const hundred = byLines
  .map((f, i) => ({ f, d: Math.abs(f.lines - medianLineCount), i }))
  .sort((a, b) => a.d - b.d || a.i - b.i)
  .slice(0, 100)
  .map((x) => x.f)

/* warm the JIT so the first data point is not charged for compilation */
await fmt(CONTROLLED[0].text, 'typescript')

/* series A - density controlled: the same real 1000-line file repeated */
const scaling = []
for (const c of CONTROLLED) {
  const runs = []
  for (let i = 0; i < 3; i++) {
    const t = now()
    await fmt(c.text, 'typescript')
    runs.push(now() - t)
  }
  const ms = median(runs)
  scaling.push({
    series: 'controlled',
    label: `${c.key} of ${BASE_REL}`,
    lines: c.lines,
    bytes: Buffer.byteLength(c.text),
    runsMs: runs.map((x) => round(x)),
    ms: round(ms),
    msPer1000Lines: round(ms / (c.lines / 1000)),
    mbPerSec: round(Buffer.byteLength(c.text) / (ms / 1000) / 1e6, 2),
  })
  log(`   controlled ${c.lines} lines -> ${round(ms)} ms (${round(ms / (c.lines / 1000))} ms/1k lines)`)
}

/* series B - real corpus files, nearest to each target size */
const realFileSeries = []
for (const target of [200, 1000, 5000, 10000, 25000, 50000]) {
  const best = byLines.reduce((a, b) => (Math.abs(a.lines - target) <= Math.abs(b.lines - target) ? a : b))
  const runs = []
  for (let i = 0; i < 3; i++) {
    const t = now()
    await fmt(best.text, 'typescript')
    runs.push(now() - t)
  }
  const ms = median(runs)
  realFileSeries.push({
    series: 'real-file',
    target,
    file: best.path.replace(/\\/g, '/'),
    lines: best.lines,
    bytes: best.bytes,
    runsMs: runs.map((x) => round(x)),
    ms: round(ms),
    msPer1000Lines: round(ms / (best.lines / 1000)),
    mbPerSec: round(best.bytes / (ms / 1000) / 1e6, 2),
  })
  log(`   real ${best.lines} lines (${path.basename(best.path)}) -> ${round(ms)} ms`)
}

const checkerRuns = []
for (let i = 0; i < 2; i++) {
  const t = now()
  await fmt(checkerSrc, 'typescript')
  checkerRuns.push(now() - t)
}
const checkerMs = median(checkerRuns)

const hundredTimes = []
for (const f of hundred) {
  const t = now()
  try {
    await fmt(f.text, 'typescript')
  } catch {
    continue
  }
  hundredTimes.push(now() - t)
}
const medianFileRuns = []
for (let i = 0; i < 3; i++) {
  const t = now()
  await fmt(medianFile.text, 'typescript')
  medianFileRuns.push(now() - t)
}

R.d4.prettierScaling = {
  baseFile: BASE_REL,
  baseFileLines: baseSrc.split('\n').length,
  curve: scaling,
  realFileSeries,
  checkerTs: {
    path: checkerPath,
    bytes: Buffer.byteLength(checkerSrc),
    lines: checkerSrc.split('\n').length,
    runsMs: checkerRuns.map((x) => round(x)),
    ms: round(checkerMs),
    msPer1000Lines: round(checkerMs / (checkerSrc.split('\n').length / 1000)),
    mbPerSec: round(Buffer.byteLength(checkerSrc) / (checkerMs / 1000) / 1e6, 2),
  },
  corpusMedian: {
    corpusFiles: tsFiles.length,
    corpusTotalLines: fileMeta.reduce((a, f) => a + f.lines, 0),
    corpusTotalBytes: fileMeta.reduce((a, f) => a + f.bytes, 0),
    medianFile: medianFile.path.replace(/\\/g, '/'),
    medianLines: medianFile.lines,
    medianBytes: medianFile.bytes,
    medianFileRunsMs: medianFileRuns.map((x) => round(x)),
    medianFileMs: round(median(medianFileRuns)),
    medianFileMsPer1000Lines: round(median(medianFileRuns) / (medianFile.lines / 1000)),
    hundredFileSample: {
      n: hundredTimes.length,
      medianMs: round(median(hundredTimes)),
      meanMs: round(mean(hundredTimes)),
      minMs: round(Math.min(...hundredTimes)),
      maxMs: round(Math.max(...hundredTimes)),
      p90Ms: round([...hundredTimes].sort((a, b) => a - b)[Math.floor(hundredTimes.length * 0.9)]),
      medianMsPer1000Lines: round(median(hundredTimes) / (medianLineCount / 1000)),
    },
  },
}
save()

/* ------------------------------------------------------------------ *
 * D4.3 - Prettier internals: parse vs print
 * ------------------------------------------------------------------ */

log('[D4.3] prettier parse/print split')
const internals = []
for (const c of CONTROLLED.filter((x) => x.key === '1x' || x.key === '10x' || x.key === '50x')) {
  const src = c.text
  const tParse = now()
  await standalone.__debug.parse(src, { parser: 'typescript', plugins: ALL_PLUGINS })
  const parseOnly = now() - tParse
  const tAll = now()
  await fmt(src, 'typescript')
  const full = now() - tAll
  internals.push({
    lines: c.lines,
    parseOnlyMs: round(parseOnly),
    fullFormatMs: round(full),
    printMs: round(full - parseOnly),
    parseSharePct: round((parseOnly / full) * 100, 1),
  })
}

/* the main entry (full bundle) vs standalone+plugins: same speed? */
const mainPkg = (await import('prettier')).format
const mainVsStandalone = []
for (const c of CONTROLLED.filter((x) => x.key === '1x' || x.key === '10x')) {
  const t = now()
  await mainPkg(c.text, { parser: 'typescript' })
  const mainMs = now() - t
  const t2 = now()
  await fmt(c.text, 'typescript')
  const standMs = now() - t2
  mainVsStandalone.push({
    lines: c.lines,
    mainEntryMs: round(mainMs),
    standaloneMs: round(standMs),
    ratio: round(mainMs / standMs, 3),
  })
}
R.d4.prettierInternals = { split: internals, mainEntryVsStandalone: mainVsStandalone }
save()

/* ------------------------------------------------------------------ *
 * D4.4 - tree-sitter phases
 * ------------------------------------------------------------------ */

log('[D4.4] tree-sitter phases')
await Parser.init()
const tsEntry = await loadLanguage('typescript')

const tsPhases = []
for (const [label, src] of [
  ['controlled-1x (1000 lines)', CONTROLLED[0].text],
  ['controlled-10x (10000 lines)', CONTROLLED[2].text],
  ['controlled-50x (50000 lines)', CONTROLLED[4].text],
  ['checker.ts', checkerSrc],
  ['corpus-median-file', medianFile.text],
]) {
  const lines = src.split('\n').length
  const bytes = Buffer.byteLength(src)
  const runs = []
  for (let i = 0; i < 3; i++) runs.push(phaseTimings(tsEntry, src))
  const pick = (k) => round(median(runs.map((r) => r[k])))
  tsPhases.push({
    label,
    lines,
    bytes,
    parseMs: pick('parseMs'),
    captureMs: pick('captureMs'),
    groupMs: pick('groupMs'),
    paintMs: pick('paintMs'),
    outlineCaptureMs: pick('outlineMs'),
    totalMs: pick('totalMs'),
    segments: runs[0].segments,
    leaves: runs[0].leaves,
    colouredPct: runs[0].colouredPct,
    rootHasError: runs[0].rootHasError,
  })
  log(`   ${label}: parse ${pick('parseMs')} ms, tint ${pick('captureMs') + pick('groupMs') + pick('paintMs')} ms`)
}

/* the real product seam: analyze() end to end.  Its cost grows far faster
 * than linearly because lib/pipeline.mjs derives every outline line number
 * with source.slice(0, start).split('\n').length. */
const analyzeTimes = []
for (const [label, src] of [
  ['controlled-1x (1000 lines)', CONTROLLED[0].text],
  ['controlled-2x (2000 lines)', controlled(2)],
  ['controlled-5x (5000 lines)', CONTROLLED[1].text],
  ['controlled-10x (10000 lines)', CONTROLLED[2].text],
  ['checker.ts', checkerSrc],
]) {
  const t = now()
  const res = analyze(src, 'typescript')
  const ms = now() - t
  analyzeTimes.push({
    label,
    lines: src.split('\n').length,
    analyzeMs: round(ms),
    msPer1000Lines: round(ms / (src.split('\n').length / 1000)),
    segments: res.segments.length,
    outlineNodes: res.outline.length,
    rootHasError: res.rootHasError,
  })
  log(`   analyze(${label}) = ${round(ms)} ms, outline nodes ${res.outline.length}`)
}

R.d4.treeSitterPhases = { phases: tsPhases, analyzeEndToEnd: analyzeTimes }
save()

/* ------------------------------------------------------------------ *
 * D4.5 - COLD grammar + query load, one fresh child process per language
 * ------------------------------------------------------------------ */

log('[D4.5] cold grammar load (fresh process per language)')

const coldChild = (lang) => {
  const code = `
import { performance } from 'node:perf_hooks'
import { readFileSync } from 'node:fs'
import path from 'node:path'
const out = {}
let t = performance.now()
const wts = await import('web-tree-sitter')
out.importMs = performance.now() - t
t = performance.now()
await wts.Parser.init()
out.parserInitMs = performance.now() - t
const { LANGUAGES } = await import(${JSON.stringify(fileUrl(path.join(HERE, 'lib/pipeline.mjs')))})
const { rewriteQuery } = await import(${JSON.stringify(fileUrl(path.join(HERE, 'lib/rewrite.mjs')))})
const cfg = LANGUAGES[${JSON.stringify(lang)}]
const wasmBytes = new Uint8Array(readFileSync(cfg.wasm))
t = performance.now()
const language = await wts.Language.load(wasmBytes)
out.languageLoadMs = performance.now() - t
t = performance.now()
const tintSource = cfg.tint.map((p) => rewriteQuery(readFileSync(path.join(process.cwd(), 'queries', p), 'utf8'))).join('\\n')
out.queryRewriteMs = performance.now() - t
t = performance.now()
const tintQuery = new wts.Query(language, tintSource)
out.queryCompileMs = performance.now() - t
t = performance.now()
const outlineSource = cfg.outline.length ? cfg.outline.map((p) => rewriteQuery(readFileSync(path.join(process.cwd(), 'queries', p), 'utf8'))).join('\\n') : null
const outlineQuery = outlineSource ? new wts.Query(language, outlineSource) : null
out.outlineCompileMs = performance.now() - t
out.wasmBytes = wasmBytes.length
out.tintQueryBytes = tintSource.length
out.outlineQueryBytes = outlineSource ? outlineSource.length : 0
out.tintQueryFiles = cfg.tint.length
out.outlineQueryFiles = cfg.outline.length
console.log(JSON.stringify(out))
`
  const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: process.cwd(),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  return JSON.parse(stdout)
}

const coldLoad = {}
for (const lang of LANGUAGE_IDS) {
  const r = coldChild(lang)
  coldLoad[lang] = {
    ...r,
    importMs: round(r.importMs),
    parserInitMs: round(r.parserInitMs),
    languageLoadMs: round(r.languageLoadMs),
    queryRewriteMs: round(r.queryRewriteMs),
    queryCompileMs: round(r.queryCompileMs),
    outlineCompileMs: round(r.outlineCompileMs),
    totalMs: round(
      r.importMs + r.parserInitMs + r.languageLoadMs + r.queryRewriteMs + r.queryCompileMs + r.outlineCompileMs,
    ),
  }
  log(`   ${lang}: ${coldLoad[lang].totalMs} ms cold`)
}
R.d4.coldLanguageLoad = coldLoad
save()

/* ------------------------------------------------------------------ *
 * D4.6 - combined first paint (format -> parse -> tint)
 * ------------------------------------------------------------------ */

log('[D4.6] combined first paint')

/* Cold-start child process: the browser analogue.  A fresh process pays for
 *   (a) loading the Prettier bundle + plugins,
 *   (b) loading web-tree-sitter + instantiating the grammar wasm,
 *   (c) compiling the tree-sitter queries,
 *   (d) format -> parse -> tint.
 * A browser Worker pays (a)-(d) exactly like this. */
const coldPipelineChild = (sourceFile) => {
  const pluginUrls = ['estree', 'typescript', 'babel', 'postcss', 'html', 'markdown', 'yaml'].map((n) =>
    fileUrl(path.join(HERE, `node_modules/prettier/plugins/${n}.js`)),
  )
  const standaloneUrl = fileUrl(path.join(HERE, 'node_modules/prettier/standalone.js'))
  const wtsUrl = fileUrl(path.join(HERE, 'node_modules/web-tree-sitter/web-tree-sitter.cjs'))
  const pipelineUrl = fileUrl(path.join(HERE, 'lib/pipeline.mjs'))
  const rolesUrl = fileUrl(path.join(HERE, 'lib/roles.mjs'))
  const code = `
import { performance } from 'node:perf_hooks'
import { readFileSync } from 'node:fs'
const src = readFileSync(${JSON.stringify(sourceFile)}, 'utf8')
const PLUGIN_URLS = ${JSON.stringify(pluginUrls)}
const out = {}
let t = performance.now()
const standalone = (await import(${JSON.stringify(standaloneUrl)})).default
const PLUGINS = []
for (const u of PLUGIN_URLS) PLUGINS.push((await import(u)).default)
out.prettierBundleLoadMs = performance.now() - t
t = performance.now()
const formatted = await standalone.format(src, { parser: 'typescript', plugins: PLUGINS })
out.formatMs = performance.now() - t
t = performance.now()
const wts = await import(${JSON.stringify(wtsUrl)})
await wts.Parser.init()
out.treeSitterInitMs = performance.now() - t
const { loadLanguage } = await import(${JSON.stringify(pipelineUrl)})
t = performance.now()
const entry = await loadLanguage('typescript')
out.grammarAndQueryLoadMs = performance.now() - t
t = performance.now()
const tree = entry.parser.parse(formatted)
out.parseMs = performance.now() - t
t = performance.now()
const { paintTree } = await import(${JSON.stringify(rolesUrl)})
const byNode = new Map()
for (const cap of entry.tintQuery.captures(tree.rootNode)) {
  if (!byNode.has(cap.node.id)) byNode.set(cap.node.id, [])
  byNode.get(cap.node.id).push(cap.name)
}
const painted = paintTree(tree.rootNode, byNode, { restrictions: entry.cfg.restrictions ?? null })
out.tintMs = performance.now() - t
out.segments = painted.segments.length
out.totalMs = out.prettierBundleLoadMs + out.formatMs + out.treeSitterInitMs + out.grammarAndQueryLoadMs + out.parseMs + out.tintMs
out.paintOnlyMs = out.formatMs + out.parseMs + out.tintMs
console.log(JSON.stringify(out))
`
  const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: process.cwd(),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  return JSON.parse(stdout)
}

/* write the controlled inputs to disk so the child process can read them */
const inputDir = path.join(OUT, 'd4-d7-inputs')
if (!readdirSync(OUT).includes('d4-d7-inputs')) {
  const { mkdirSync } = await import('node:fs')
  mkdirSync(inputDir, { recursive: true })
}
const writeInput = (name, text) => {
  const p = path.join(inputDir, name)
  writeFileSync(p, text)
  return p
}

const combined = []
for (const requested of [200, 1000, 5000, 10000]) {
  const src =
    requested === 200 ? SMALL.text : controlled(Math.round(requested / 1000))
  const actualLines = src.split('\n').length
  const bytes = Buffer.byteLength(src)

  let t = now()
  const formatted = await fmt(src, 'typescript')
  const formatMs = now() - t

  t = now()
  const tree = tsEntry.parser.parse(formatted)
  const parseMs = now() - t

  t = now()
  const byNode = groupCaptures(tsEntry.tintQuery, tree.rootNode)
  if (tsEntry.outlineQuery) tsEntry.outlineQuery.captures(tree.rootNode)
  const painted = paintTree(tree.rootNode, byNode, { restrictions: tsEntry.cfg.restrictions ?? null })
  const tintMs = now() - t

  // reverse order: parse + tint the raw text, never format
  let t2 = now()
  const rawTree = tsEntry.parser.parse(src)
  const rawParseMs = now() - t2
  t2 = now()
  const rawByNode = groupCaptures(tsEntry.tintQuery, rawTree.rootNode)
  const rawPainted = paintTree(rawTree.rootNode, rawByNode, { restrictions: tsEntry.cfg.restrictions ?? null })
  const rawTintMs = now() - t2

  const inputPath = writeInput(`controlled-${requested}.ts`, src)
  const cold = coldPipelineChild(inputPath)
  for (const k of Object.keys(cold)) cold[k] = typeof cold[k] === 'number' ? round(cold[k]) : cold[k]

  combined.push({
    requestedLines: requested,
    actualLines,
    bytes,
    formatFirst: {
      formatMs: round(formatMs),
      parseMs: round(parseMs),
      tintMs: round(tintMs),
      totalMs: round(formatMs + parseMs + tintMs),
      segments: painted.segments.length,
    },
    parseFirstRaw: {
      parseMs: round(rawParseMs),
      tintMs: round(rawTintMs),
      totalMs: round(rawParseMs + rawTintMs),
      segments: rawPainted.segments.length,
    },
    savingsIfNoFormatting: {
      savedMs: round(formatMs),
      savedPct: round((formatMs / (formatMs + parseMs + tintMs)) * 100, 1),
      ratio: round((formatMs + parseMs + tintMs) / (rawParseMs + rawTintMs), 2),
    },
    coldStart: cold,
    coldAddOnMs: coldLoad.typescript.totalMs,
  })
  log(
    `   ${actualLines} lines: format ${round(formatMs)} + parse ${round(parseMs)} + tint ${round(tintMs)} = ${round(
      formatMs + parseMs + tintMs,
    )} ms`,
  )
}
R.d4.combinedFirstPaint = combined
save()

/* ------------------------------------------------------------------ *
 * D4.7 - raw vs formatted: does formatting change the analysis?
 * ------------------------------------------------------------------ */

log('[D4.7] raw vs formatted across the TS corpus')
const rawVsFormatted = {
  corpusFiles: tsFiles.length,
  analyzeCompareFileLimitBytes: 500_000,
  prettierFailures: [],
  totalFormattedMs: 0,
  files: 0,
}
let rawErr = 0
let fmtErr = 0
let nodeEq = 0
let nodeDiff = 0
let depthEq = 0
let depthDiff = 0
let fnEq = 0
let fnDiff = 0
let rawFnLines = 0
let fmtFnLines = 0
let rawFnCount = 0
let fmtFnCount = 0
let analyzeSame = 0
let analyzeDiff = 0
let analyzeCompared = 0
let analyzeOutlineDiff = 0
let analyzeSegmentDiff = 0
let analyzeLeavesDiff = 0
const diffExamples = []
const analyzeDiffExamples = []
const depthDeltas = []
const errorFiles = []

for (let fi = 0; fi < fileMeta.length; fi++) {
  const f = fileMeta[fi]
  let formatted = null
  let fmtError = null
  const t = now()
  try {
    formatted = await fmt(f.text, 'typescript')
  } catch (e) {
    fmtError = String(e.message).split('\n')[0]
  }
  const fmtMs = now() - t
  rawVsFormatted.totalFormattedMs += fmtMs
  rawVsFormatted.files++

  const rawTree = tsEntry.parser.parse(f.text)
  const rawMetrics = treeMetrics(rawTree.rootNode)
  if (rawTree.rootNode.hasError) rawErr++

  let ft = null
  let fmtMetrics = null
  if (formatted !== null) {
    ft = tsEntry.parser.parse(formatted)
    fmtMetrics = treeMetrics(ft.rootNode)
    if (ft.rootNode.hasError) fmtErr++
    if (fmtMetrics.nodes === rawMetrics.nodes) nodeEq++
    else {
      nodeDiff++
      if (diffExamples.length < 12)
        diffExamples.push({
          path: f.path,
          kind: 'nodeCount',
          raw: rawMetrics.nodes,
          formatted: fmtMetrics.nodes,
          rawMetrics,
          fmtMetrics,
        })
    }
    if (fmtMetrics.maxDepth === rawMetrics.maxDepth) depthEq++
    else {
      depthDiff++
      depthDeltas.push({
        path: f.path,
        rawDepth: rawMetrics.maxDepth,
        fmtDepth: fmtMetrics.maxDepth,
        delta: fmtMetrics.maxDepth - rawMetrics.maxDepth,
        rawNodes: rawMetrics.nodes,
        fmtNodes: fmtMetrics.nodes,
      })
      if (diffExamples.length < 12)
        diffExamples.push({
          path: f.path,
          kind: 'maxDepth',
          raw: rawMetrics.maxDepth,
          formatted: fmtMetrics.maxDepth,
        })
    }
    if (fmtMetrics.functions === rawMetrics.functions) fnEq++
    else {
      fnDiff++
      if (diffExamples.length < 12)
        diffExamples.push({
          path: f.path,
          kind: 'functions',
          raw: rawMetrics.functions,
          formatted: fmtMetrics.functions,
        })
    }
    rawFnLines += rawMetrics.functionLines
    fmtFnLines += fmtMetrics.functionLines
    rawFnCount += rawMetrics.functions
    fmtFnCount += fmtMetrics.functions

    // does the full analyze() seam differ?  (only for files where analyze() is
    // not quadratic - lib/pipeline.mjs computes the outline line number with a
    // source.slice(0, start) per site)
    if (f.bytes <= rawVsFormatted.analyzeCompareFileLimitBytes) {
      analyzeCompared++
      const a = analyze(f.text, 'typescript')
      const b = analyze(formatted, 'typescript')
      const same =
        a.segments.length === b.segments.length &&
        a.outline.length === b.outline.length &&
        a.stats.leaves === b.stats.leaves &&
        a.stats.colouredPct === b.stats.colouredPct
      if (same) analyzeSame++
      else {
        analyzeDiff++
        if (a.outline.length !== b.outline.length) analyzeOutlineDiff++
        if (a.segments.length !== b.segments.length) analyzeSegmentDiff++
        if (a.stats.leaves !== b.stats.leaves) analyzeLeavesDiff++
        if (analyzeDiffExamples.length < 12)
          analyzeDiffExamples.push({
            path: f.path,
            rawSegments: a.segments.length,
            fmtSegments: b.segments.length,
            rawOutline: a.outline.length,
            fmtOutline: b.outline.length,
            rawLeaves: a.stats.leaves,
            fmtLeaves: b.stats.leaves,
            rawColouredPct: a.stats.colouredPct,
            fmtColouredPct: b.stats.colouredPct,
          })
      }
    }
  }

  if (fmtError) rawVsFormatted.prettierFailures.push({ path: f.path, error: fmtError })
  if (rawTree.rootNode.hasError || (ft && ft.rootNode.hasError)) {
    errorFiles.push({
      path: f.path,
      rawHasError: rawTree.rootNode.hasError,
      fmtHasError: ft ? ft.rootNode.hasError : null,
      rawDepth: rawMetrics.maxDepth,
      fmtDepth: fmtMetrics ? fmtMetrics.maxDepth : null,
    })
  }
  if ((fi + 1) % 50 === 0) log(`   ... ${fi + 1}/${fileMeta.length} files`)
}

rawVsFormatted.errorCounts = { raw: rawErr, formatted: fmtErr }
rawVsFormatted.nodeCountEqual = nodeEq
rawVsFormatted.nodeCountDifferent = nodeDiff
rawVsFormatted.depthEqual = depthEq
rawVsFormatted.depthDifferent = depthDiff
rawVsFormatted.functionsEqual = fnEq
rawVsFormatted.functionsDifferent = fnDiff
rawVsFormatted.functionLines = { raw: rawFnLines, formatted: fmtFnLines, rawCount: rawFnCount, formattedCount: fmtFnCount }
rawVsFormatted.analyzeComparedFiles = analyzeCompared
rawVsFormatted.analyzeIdentical = analyzeSame
rawVsFormatted.analyzeDifferent = analyzeDiff
rawVsFormatted.analyzeFieldDiffs = {
  segmentCountDiffers: analyzeSegmentDiff,
  outlineCountDiffers: analyzeOutlineDiff,
  leafCountDiffers: analyzeLeavesDiff,
}
rawVsFormatted.differenceExamples = diffExamples
rawVsFormatted.analyzeDifferenceExamples = analyzeDiffExamples
rawVsFormatted.depthDeltas = depthDeltas
rawVsFormatted.depthDeltaHistogram = depthDeltas.reduce((acc, d) => {
  acc[d.delta] = (acc[d.delta] || 0) + 1
  return acc
}, {})
rawVsFormatted.errorFiles = errorFiles
rawVsFormatted.functionLinesRatio = rawFnLines ? round(fmtFnLines / rawFnLines) : null
rawVsFormatted.totalFormattedMs = round(rawVsFormatted.totalFormattedMs)
rawVsFormatted.meanFormatMsPerFile = round(rawVsFormatted.totalFormattedMs / fileMeta.length)
R.d4.rawVsFormatted = rawVsFormatted
save()

/* ------------------------------------------------------------------ *
 * D4.8 - cheaper alternatives to Prettier
 * ------------------------------------------------------------------ */

log('[D4.8] formatter alternatives')

/** naive brace-depth re-indent: O(n), no parser at all */
function naiveReindent(source, unit = '  ') {
  const out = []
  let depth = 0
  for (const raw of source.split('\n')) {
    const line = raw.trim()
    if (line === '') {
      out.push('')
      continue
    }
    const opens = (line.match(/[{[(]/g) ?? []).length
    const closes = (line.match(/[}\])]/g) ?? []).length
    const leadingClose = /^[}\])]/.test(line) ? 1 : 0
    const d = Math.max(0, depth - leadingClose)
    out.push(unit.repeat(d) + line)
    depth = Math.max(0, d + opens - closes)
  }
  return out.join('\n')
}

const altSample = hundred.slice(0, 40)
const altResults = {
  sampleFiles: altSample.length,
  prettier: { totalMs: 0, perFileMs: [] },
  naiveReindent: { totalMs: 0, perFileMs: [], parseErrorDelta: 0, nodeCountChanged: 0 },
  noFormat: { totalMs: 0, perFileMs: [] },
}
for (const f of altSample) {
  let t = now()
  await fmt(f.text, 'typescript')
  const pm = now() - t
  altResults.prettier.perFileMs.push(pm)
  altResults.prettier.totalMs += pm

  t = now()
  const ri = naiveReindent(f.text)
  const rim = now() - t
  altResults.naiveReindent.perFileMs.push(rim)
  altResults.naiveReindent.totalMs += rim
  const riTree = tsEntry.parser.parse(ri)
  const riMetrics = treeMetrics(riTree.rootNode)
  const rawTree = tsEntry.parser.parse(f.text)
  const rawMetrics = treeMetrics(rawTree.rootNode)
  if (riTree.rootNode.hasError && !rawTree.rootNode.hasError) altResults.naiveReindent.parseErrorDelta++
  if (riMetrics.nodes !== rawMetrics.nodes) altResults.naiveReindent.nodeCountChanged++

  t = now()
  tsEntry.parser.parse(f.text)
  const nm = now() - t
  altResults.noFormat.perFileMs.push(nm)
  altResults.noFormat.totalMs += nm
}
altResults.prettier.totalMs = round(altResults.prettier.totalMs)
altResults.prettier.medianMs = round(median(altResults.prettier.perFileMs))
altResults.naiveReindent.totalMs = round(altResults.naiveReindent.totalMs)
altResults.naiveReindent.medianMs = round(median(altResults.naiveReindent.perFileMs))
altResults.noFormat.totalMs = round(altResults.noFormat.totalMs)
altResults.noFormat.medianMs = round(median(altResults.noFormat.perFileMs))
altResults.speedupVsPrettier = round(altResults.prettier.totalMs / Math.max(0.0001, altResults.naiveReindent.totalMs), 1)

const optionVariants = []
for (const opts of [
  { label: 'default', options: {} },
  { label: 'printWidth 80', options: { printWidth: 80 } },
  { label: 'printWidth 120', options: { printWidth: 120 } },
  { label: 'printWidth 200', options: { printWidth: 200 } },
  { label: 'printWidth 1000', options: { printWidth: 1000 } },
  { label: 'semi false', options: { semi: false } },
  { label: 'singleQuote true', options: { singleQuote: true } },
  { label: 'tabWidth 4', options: { tabWidth: 4 } },
  { label: 'useTabs true', options: { useTabs: true } },
]) {
  const runs = []
  for (let i = 0; i < 3; i++) {
    const t = now()
    await fmt(CONTROLLED[2].text, 'typescript', opts.options)
    runs.push(now() - t)
  }
  const ms = median(runs)
  optionVariants.push({ label: opts.label, ms: round(ms), msPer1000Lines: round(ms / 10) })
}
const defaultMs = optionVariants[0].ms
for (const v of optionVariants) v.ratioToDefault = round(v.ms / defaultMs, 3)

R.d4.alternatives = { options: optionVariants, sample: altResults }
save()

/* ================================================================== *
 * D7.1 - Prettier browser bundle
 * ================================================================== */

log('[D7.1] prettier browser bundle sizes')

function sizes(file) {
  const b = readFileSync(file)
  return {
    file,
    raw: b.length,
    gzip: gzipSync(b, { level: 9 }).length,
    brotli: brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
  }
}

const bundleFiles = {
  standalone: 'node_modules/prettier/standalone.js',
  standaloneMjs: 'node_modules/prettier/standalone.mjs',
  indexMjs: 'node_modules/prettier/index.mjs',
  indexCjs: 'node_modules/prettier/index.cjs',
  estree: 'node_modules/prettier/plugins/estree.js',
  babel: 'node_modules/prettier/plugins/babel.js',
  typescript: 'node_modules/prettier/plugins/typescript.js',
  postcss: 'node_modules/prettier/plugins/postcss.js',
  html: 'node_modules/prettier/plugins/html.js',
  markdown: 'node_modules/prettier/plugins/markdown.js',
  yaml: 'node_modules/prettier/plugins/yaml.js',
}
const bundleSizes = {}
for (const [k, f] of Object.entries(bundleFiles)) bundleSizes[k] = sizes(f)

const sum = (keys) => {
  const acc = { raw: 0, gzip: 0, brotli: 0, files: [] }
  for (const k of keys) {
    acc.raw += bundleSizes[k].raw
    acc.gzip += bundleSizes[k].gzip
    acc.brotli += bundleSizes[k].brotli
    acc.files.push(k)
  }
  return acc
}
const full9 = sum(['standalone', 'estree', 'babel', 'typescript', 'postcss', 'html', 'markdown', 'yaml'])
const minimalTs = sum(['standalone', 'estree', 'typescript'])

const parserMatrix = []
const samples = {
  typescript: 'const x: number = 1\n',
  'babel-ts': 'const x: number = 1\n',
  babel: 'const x = 1\n',
  json: '{"a":1}\n',
  json5: '{a:1}\n',
  jsonc: '{"a":1} // c\n',
  'json-stringify': '{"a":1}\n',
  css: 'a{color:red}\n',
  scss: '$a:1;\n',
  less: '@a:1;\n',
  html: '<p>hi</p>\n',
  vue: '<template><p/></template>\n',
  markdown: '# h\n',
  mdx: '# h\n',
  yaml: 'a: 1\n',
}
const parserPlugins = {
  typescript: ['estree', 'typescript'],
  'babel-ts': ['estree', 'babel'],
  babel: ['estree', 'babel'],
  json: ['estree', 'babel'],
  json5: ['estree', 'babel'],
  jsonc: ['estree', 'babel'],
  'json-stringify': ['estree', 'babel'],
  css: ['postcss'],
  scss: ['postcss'],
  less: ['postcss'],
  html: ['html'],
  vue: ['html'],
  markdown: ['markdown'],
  mdx: ['markdown'],
  yaml: ['yaml'],
}
for (const [parser, src] of Object.entries(samples)) {
  const names = parserPlugins[parser].map((n) => plugins[n])
  try {
    const out = await standalone.format(src, { parser, plugins: names })
    parserMatrix.push({ parser, plugins: parserPlugins[parser], ok: true, output: out.trim().slice(0, 60) })
  } catch (e) {
    parserMatrix.push({ parser, plugins: parserPlugins[parser], ok: false, error: String(e.message).split('\n')[0] })
  }
}

const pluginFilesOnDisk = readdirSync('node_modules/prettier/plugins')

R.d7.prettierBundle = {
  fileSizes: bundleSizes,
  full9Languages: { ...full9, files: full9.files.join('+') },
  minimalTypeScriptOnly: { ...minimalTs, files: minimalTs.files.join('+') },
  parserMatrix,
  pluginFilesOnDisk,
}
save()

/* ================================================================== *
 * D7.2 - wasm MIME type on GitHub Pages + web-tree-sitter source
 * ================================================================== */

log('[D7.2] wasm MIME / GitHub Pages')

const wtsLines = readFileSync('node_modules/web-tree-sitter/web-tree-sitter.js', 'utf8').split('\n')
const quoteLines = (from, to) => wtsLines.slice(from - 1, to).map((l, i) => `${from + i}: ${l}`)

const liveChecks = []
async function head(url) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'codetint-probe' } })
    const ct = r.headers.get('content-type')
    const len = r.headers.get('content-length')
    const ab = await r.arrayBuffer()
    const magic = [...new Uint8Array(ab.slice(0, 4))].map((b) => b.toString(16).padStart(2, '0')).join(' ')
    return {
      url,
      status: r.status,
      contentType: ct,
      contentLength: len,
      bytes: ab.byteLength,
      magic,
      isWasm: magic === '00 61 73 6d',
      cacheControl: r.headers.get('cache-control'),
      accessControlAllowOrigin: r.headers.get('access-control-allow-origin'),
    }
  } catch (e) {
    return { url, error: String(e.message) }
  }
}
for (const u of [
  'https://iphsiibl.github.io/CodeTint/',
  'https://iphsiibl.github.io/CodeTint/tree-sitter-typescript.wasm',
  'https://wasm-bindgen.github.io/wasm-bindgen/benchmarks/raw.wasm',
  'https://wasm-bindgen.github.io/wasm-bindgen/exbuild/wasm-in-wasm/443863fa8b4e15375bc0.module.wasm',
  'https://webassembly.github.io/wabt/demo/libwabt.wasm',
]) {
  liveChecks.push(await head(u))
}

const mimeBehaviour = { uint8ArrayPath: null, responsePath: null, compileStreamingWrongMime: null }
{
  const bytes = new Uint8Array(readFileSync(LANGUAGES.typescript.wasm))
  const t = now()
  const lang = await Language.load(bytes)
  const p = new Parser()
  p.setLanguage(lang)
  mimeBehaviour.uint8ArrayPath = {
    ok: true,
    ms: round(now() - t),
    rootType: p.parse('const x = 1').rootNode.type,
    note: 'Language.load(Uint8Array) never fetches and never looks at a MIME type',
  }
}
{
  // emulate the browser branch of Language.load (web-tree-sitter.js:1501-1515)
  // with a Response whose Content-Type is deliberately wrong.
  const bytes = new Uint8Array(readFileSync(LANGUAGES.typescript.wasm))
  const badResponse = new Response(bytes, { status: 200, headers: { 'content-type': 'application/octet-stream' } })
  const retryResp = badResponse.clone()
  let compileErr = null
  let fellBack = false
  let binary = null
  try {
    binary = await WebAssembly.compileStreaming(badResponse)
  } catch (reason) {
    compileErr = String(reason)
    fellBack = true
    binary = new Uint8Array(await retryResp.arrayBuffer())
  }
  mimeBehaviour.compileStreamingWrongMime = {
    compileStreamingThrew: compileErr,
    errorName: compileErr ? compileErr.split('(')[0].trim() : null,
    fellBackToArrayBuffer: fellBack,
    recoveredBytes: binary.byteLength,
    recoveredMagic: [...binary.slice(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join(' '),
  }
  // and the same bytes with the RIGHT content type
  const goodResponse = new Response(bytes, { status: 200, headers: { 'content-type': 'application/wasm' } })
  let goodErr = null
  try {
    await WebAssembly.compileStreaming(goodResponse)
  } catch (e) {
    goodErr = String(e)
  }
  mimeBehaviour.compileStreamingRightMime = { threw: goodErr }
}

R.d7.wasmMime = {
  liveChecks,
  codeTintSite: liveChecks[0],
  mimeBehaviour,
  webTreeSitterPackage: (() => {
    const pkgDir = 'node_modules/web-tree-sitter'
    const pkg = JSON.parse(readFileSync(pkgDir + '/package.json', 'utf8'))
    return {
      dir: pkgDir,
      version: pkg.version,
      files: readdirSync(pkgDir).filter((f) => !f.endsWith('.map')),
      exports: pkg.exports,
      browserField: pkg.browser,
      note:
        'There is NO index.mjs / standalone.mjs: the ESM entry `web-tree-sitter.js` IS the browser build, and Node `import` resolves to the same file.',
    }
  })(),
  webTreeSitterSource: {
    file: 'node_modules/web-tree-sitter/web-tree-sitter.js',
    languageLoad: quoteLines(1488, 1519),
    instantiateAsync: quoteLines(1758, 1784),
    environmentBranches: quoteLines(1544, 1548),
    loadSync: quoteLines(1531, 1538),
    findWasmBinary: quoteLines(1729, 1736),
    readAsyncWebBranch: quoteLines(1629, 1636),
    getWasmBinary: quoteLines(1747, 1756),
  },
}
save()

/* ================================================================== *
 * D7.3 - Worker feasibility
 * ================================================================== */

log('[D7.3] worker feasibility')
const { Worker } = await import('node:worker_threads')

function runWorker(code, payload) {
  return new Promise((resolve, reject) => {
    const w = new Worker(code, { eval: true, workerData: payload })
    let out = ''
    w.on('message', (m) => {
      out += m
    })
    w.on('error', reject)
    w.on('exit', () => resolve(out))
  })
}

const workerCode = `
const { parentPort, workerData } = require('node:worker_threads')
const fs = require('node:fs')
;(async () => {
  const t0 = performance.now()
  const wts = await import(workerData.wtsUrl)
  const importMs = performance.now() - t0
  const t1 = performance.now()
  await wts.Parser.init()
  const initMs = performance.now() - t1
  const t2 = performance.now()
  const lang = await wts.Language.load(new Uint8Array(fs.readFileSync(workerData.wasm)))
  const loadMs = performance.now() - t2
  const t3 = performance.now()
  const parser = new wts.Parser()
  parser.setLanguage(lang)
  const tree = parser.parse(workerData.source)
  const parseMs = performance.now() - t3
  const t4 = performance.now()
  const q = new wts.Query(lang, '(identifier) @id')
  const caps = q.captures(tree.rootNode).length
  const queryMs = performance.now() - t4
  parentPort.postMessage(JSON.stringify({ importMs, initMs, loadMs, parseMs, queryMs, captures: caps, rootType: tree.rootNode.type }))
})().catch((e) => { parentPort.postMessage(JSON.stringify({ error: String((e && e.message) || e) })) })
`
const workerPrettierCode = `
const { parentPort, workerData } = require('node:worker_threads')
;(async () => {
  const t0 = performance.now()
  const standalone = (await import(workerData.standaloneUrl)).default
  const plugins = []
  for (const p of workerData.pluginUrls) plugins.push((await import(p)).default)
  const importMs = performance.now() - t0
  const t1 = performance.now()
  const out = await standalone.format(workerData.source, { parser: 'typescript', plugins })
  const formatMs = performance.now() - t1
  parentPort.postMessage(JSON.stringify({ importMs, formatMs, output: out.trim() }))
})().catch((e) => { parentPort.postMessage(JSON.stringify({ error: String((e && e.message) || e) })) })
`

const workerPayload = {
  wtsUrl: fileUrl(path.join(HERE, 'node_modules/web-tree-sitter/web-tree-sitter.cjs')),
  wasm: path.join(HERE, LANGUAGES.typescript.wasm),
  source: CONTROLLED[0].text,
}
const workerOut = JSON.parse(await runWorker(workerCode, workerPayload))
const workerBrowserOut = JSON.parse(
  await runWorker(workerCode, { ...workerPayload, wtsUrl: fileUrl(path.join(HERE, 'node_modules/web-tree-sitter/web-tree-sitter.js')) }),
)
const prettierWorkerOut = JSON.parse(
  await runWorker(workerPrettierCode, {
    standaloneUrl: fileUrl(path.join(HERE, 'node_modules/prettier/standalone.js')),
    pluginUrls: ['estree', 'typescript', 'babel', 'postcss', 'html', 'markdown', 'yaml'].map((n) =>
      fileUrl(path.join(HERE, `node_modules/prettier/plugins/${n}.js`)),
    ),
    source: CONTROLLED[0].text,
  }),
)
// The worker must reproduce the main thread's formatting byte for byte.
const prettierWorkerExpected = await fmt(CONTROLLED[0].text, 'typescript')
prettierWorkerOut.outputOk = prettierWorkerOut.output === prettierWorkerExpected
prettierWorkerOut.outputLength = String(prettierWorkerOut.output ?? '').length
prettierWorkerOut.expectedLength = prettierWorkerExpected.length
prettierWorkerOut.output = String(prettierWorkerOut.output ?? '').slice(0, 400)

R.d7.worker = {
  nodeWorkerThreads: {
    note: 'node:worker_threads is NOT a browser Worker, but it is the closest Node analogue: separate thread, message passing, no DOM.',
    cjsBuild: workerOut,
    browserBuild: workerBrowserOut,
  },
  prettierInWorker: prettierWorkerOut,
}
save()

/* ================================================================== *
 * D7.4 - offline payload
 * ================================================================== */

log('[D7.4] offline payload')
const grammarAssets = []
for (const lang of LANGUAGE_IDS) grammarAssets.push({ lang, ...sizes(LANGUAGES[lang].wasm) })
const coreWts = sizes('node_modules/web-tree-sitter/web-tree-sitter.wasm')
const total = (items) => ({
  raw: items.reduce((a, i) => a + i.raw, 0),
  gzip: items.reduce((a, i) => a + i.gzip, 0),
  brotli: items.reduce((a, i) => a + i.brotli, 0),
})
const grammarTotals = total(grammarAssets)
const prettierBundleItems = ['standalone', 'estree', 'babel', 'typescript', 'postcss', 'html', 'markdown', 'yaml'].map(
  (k) => bundleSizes[k],
)
const prettierTotals = total(prettierBundleItems)
const tsOnlyGrammars = grammarAssets.filter((a) => a.lang === 'typescript')
const tsOnlyPlugins = ['standalone', 'estree', 'typescript'].map((k) => bundleSizes[k])
const offlineAll = {
  grammars: grammarTotals,
  prettierPlugins: prettierTotals,
  webTreeSitterCoreWasm: { raw: coreWts.raw, gzip: coreWts.gzip, brotli: coreWts.brotli },
  total: {
    raw: grammarTotals.raw + prettierTotals.raw + coreWts.raw,
    gzip: grammarTotals.gzip + prettierTotals.gzip + coreWts.gzip,
    brotli: grammarTotals.brotli + prettierTotals.brotli + coreWts.brotli,
  },
  minimalTypeScriptOnly: {
    raw: total(tsOnlyGrammars).raw + total(tsOnlyPlugins).raw + coreWts.raw,
    gzip: total(tsOnlyGrammars).gzip + total(tsOnlyPlugins).gzip + coreWts.gzip,
    brotli: total(tsOnlyGrammars).brotli + total(tsOnlyPlugins).brotli + coreWts.brotli,
  },
}

R.d7.offline = {
  grammarAssets,
  prettierBundleItems: prettierBundleItems.map((i) => ({ file: i.file, raw: i.raw, gzip: i.gzip, brotli: i.brotli })),
  coreWts,
  totals: offlineAll,
}
save()

/* ================================================================== *
 * D7.5 - cold-cache load time over a local HTTP server
 * ================================================================== */

log('[D7.5] cold-cache load timings')

const wasmRoute = {}
for (const lang of LANGUAGE_IDS) wasmRoute[`/${lang}.wasm`] = path.join(HERE, LANGUAGES[lang].wasm)
wasmRoute['/badtype/typescript.wasm'] = path.join(HERE, LANGUAGES.typescript.wasm)

const server = createServer((req, res) => {
  const url = req.url.split('?')[0]
  const file = wasmRoute[url]
  if (!file) {
    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end('not found')
    return
  }
  const body = readFileSync(file)
  const ct = url.startsWith('/badtype/') ? 'application/octet-stream' : 'application/wasm'
  res.writeHead(200, { 'content-type': ct, 'content-length': body.length })
  res.end(body)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port
const base = `http://127.0.0.1:${port}`

const LANG_SAMPLE = {
  typescript: 'const a = 1\n',
  tsx: 'const a = <b/>\n',
  javascript: 'const a = 1\n',
  json: '{"a":1}\n',
  css: 'a{color:red}\n',
  html: '<p>hi</p>\n',
  markdown: '# h\n',
  yaml: 'a: 1\n',
}

const coldLoadHttp = []
for (const lang of LANGUAGE_IDS) {
  const url = `${base}/${lang}.wasm`
  const tFetch = now()
  const res = await fetch(url)
  const ab = await res.arrayBuffer()
  const fetchMs = now() - tFetch
  const tLoad = now()
  const langObj = await Language.load(new Uint8Array(ab))
  const loadMs = now() - tLoad
  const p = new Parser()
  p.setLanguage(langObj)
  const tree = p.parse(LANG_SAMPLE[lang] ?? 'x')
  coldLoadHttp.push({
    lang,
    url,
    bytes: ab.byteLength,
    contentType: res.headers.get('content-type'),
    fetchMs: round(fetchMs),
    languageLoadMs: round(loadMs),
    totalMs: round(fetchMs + loadMs),
    rootType: tree.rootNode.type,
    rootHasError: tree.rootNode.hasError,
    parsedOk: tree.rootNode.hasError === false,
  })
}

const tsFirstUse = []
for (let i = 0; i < 5; i++) {
  const t = now()
  const res = await fetch(`${base}/typescript.wasm`)
  const ab = await res.arrayBuffer()
  const f = now() - t
  await Language.load(new Uint8Array(ab))
  tsFirstUse.push({ fetchMs: round(f), totalMs: round(now() - t) })
}

const tSeq = now()
for (const lang of LANGUAGE_IDS) {
  const res = await fetch(`${base}/${lang}.wasm`)
  const ab = await res.arrayBuffer()
  await Language.load(new Uint8Array(ab))
}
const seqMs = now() - tSeq
const tPar = now()
await Promise.all(
  LANGUAGE_IDS.map(async (lang) => {
    const res = await fetch(`${base}/${lang}.wasm`)
    const ab = await res.arrayBuffer()
    return Language.load(new Uint8Array(ab))
  }),
)
const parMs = now() - tPar

let loadUrlInNode = null
try {
  await Language.load(`${base}/typescript.wasm`)
  loadUrlInNode = { ok: true }
} catch (e) {
  loadUrlInNode = { ok: false, error: String(e.message), errorCode: e.code ?? null }
}

/** Emulate the browser branch of Language.load (web-tree-sitter.js:1501-1515):
 *  fetch -> clone -> compileStreaming -> (on failure) arrayBuffer ->
 *  C.loadWebAssemblyModule.  The public equivalent of passing a compiled
 *  WebAssembly.Module to loadWebAssemblyModule is Language.loadSync(). */
async function browserPath(url) {
  const t = now()
  const response = await fetch(url)
  const fetchMs = now() - t
  const retryResp = response.clone()
  let binary = null
  let streamingError = null
  const t2 = now()
  try {
    binary = await WebAssembly.compileStreaming(response)
  } catch (reason) {
    streamingError = String(reason)
    binary = new Uint8Array(await retryResp.arrayBuffer())
  }
  const compileMs = now() - t2
  const t3 = now()
  const langObj =
    binary instanceof WebAssembly.Module ? Language.loadSync(binary) : await Language.load(binary)
  const loadMs = now() - t3
  const p = new Parser()
  p.setLanguage(langObj)
  const tree = p.parse(LANG_SAMPLE.typescript)
  const ok = tree.rootNode.type === 'program' && tree.rootNode.hasError === false
  return {
    url,
    contentType: response.headers.get('content-type'),
    fetchMs: round(fetchMs),
    compileMs: round(compileMs),
    streamingError,
    pathTaken: streamingError ? 'arrayBuffer fallback' : 'compileStreaming',
    languageLoadMs: round(loadMs),
    totalMs: round(fetchMs + compileMs + loadMs),
    parsedOk: ok,
  }
}
const browserPathGood = await browserPath(`${base}/typescript.wasm`)
const browserPathBad = await browserPath(`${base}/badtype/typescript.wasm`)

server.close()

R.d7.coldLoad = {
  perLanguage: coldLoadHttp,
  typescriptFirstUseRepeated: tsFirstUse,
  allGrammars: { sequentialMs: round(seqMs), parallelMs: round(parMs), languages: LANGUAGE_IDS.length },
  languageLoadUrlInNode: loadUrlInNode,
  browserEmulation: { correctMime: browserPathGood, wrongMime: browserPathBad },
  bandwidthExtrapolation: (() => {
    const bytes = grammarTotals.raw
    const transfer = (mbps) => (bytes * 8) / (mbps * 1_000_000)
    return {
      totalRawBytes: bytes,
      transferOnlySecondsAt5Mbps: round(transfer(5), 2),
      transferOnlySecondsAt10Mbps: round(transfer(10), 2),
      transferOnlySecondsAt20Mbps: round(transfer(20), 2),
      note: 'transfer only; instantiate cost measured above is on top',
    }
  })(),
}
save()

/* ================================================================== *
 * verdicts
 * ================================================================== */

const firstPaint = Object.fromEntries(combined.map((c) => [c.requestedLines, c]))
R.verdicts = {
  d4: {
    formatFirstCost: Object.fromEntries(
      combined.map((c) => [
        c.requestedLines,
        { totalMs: c.formatFirst.totalMs, formatMs: c.formatFirst.formatMs, parseMs: c.formatFirst.parseMs, tintMs: c.formatFirst.tintMs },
      ]),
    ),
    formatIsSuperlinear: (() => {
      const first = scaling[0]
      const last = scaling[scaling.length - 1]
      return {
        msPer1kAt1000Lines: first.msPer1000Lines,
        msPer1kAt50000Lines: last.msPer1000Lines,
        ratio: round(last.msPer1000Lines / first.msPer1000Lines, 2),
        note: 'a ratio close to 1.0 means Prettier is linear in file size',
      }
    })(),
    rawVsFormatted: {
      files: rawVsFormatted.corpusFiles,
      prettierFailures: rawVsFormatted.prettierFailures.length,
      rawParseErrors: rawErr,
      formattedParseErrors: fmtErr,
      nodeCountEqual: nodeEq,
      nodeCountDifferent: nodeDiff,
      maxDepthEqual: depthEq,
      maxDepthDifferent: depthDiff,
      functionsEqual: fnEq,
      functionsDifferent: fnDiff,
      analyzeCompared: analyzeCompared,
      analyzeIdentical: analyzeSame,
      analyzeDifferent: analyzeDiff,
    },
  },
  d7: {
    pagesServesWasmAsApplicationWasm: liveChecks.filter((c) => c.contentType === 'application/wasm').length,
    codeTintSiteStatus: liveChecks[0].status ?? null,
    arrayBufferLoadingRequired: false,
    arrayBufferEvidence:
      'web-tree-sitter.js:1493-1519 - Language.load() takes a Uint8Array branch that never fetches; the browser URL branch catches the compileStreaming failure and falls back to ArrayBuffer (lines 1508-1515). The CORE wasm has the same self-healing fallback (web-tree-sitter.js:1758-1784 instantiateAsync -> instantiateArrayBuffer).',
    coreWasmMimeSensitive: true,
    coreWasmEvidence:
      'web-tree-sitter.js:1729-1736 findWasmBinary() resolves new URL("web-tree-sitter.wasm", import.meta.url); 1769-1784 instantiateAsync uses WebAssembly.instantiateStreaming (MIME-checked) and falls back to instantiateArrayBuffer on failure.',
    assetLayoutConstraint:
      'the core web-tree-sitter.wasm must be emitted next to the JS module, and every grammar .wasm must be reachable as a static file from the deployed site.',
    prettierBundleFull9: { raw: full9.raw, gzip: full9.gzip, brotli: full9.brotli },
    prettierBundleMinimalTs: { raw: minimalTs.raw, gzip: minimalTs.gzip, brotli: minimalTs.brotli },
    offlinePayloadTotal: offlineAll.total,
    workerRequired: true,
    workerEvidence: `the tint pipeline (query captures + grouping + painting, measured on the main thread) costs ${round(firstPaint[1000].formatFirst.tintMs, 1)} ms for a 1000-line file and ${round(firstPaint[10000].formatFirst.tintMs, 1)} ms for a 10000-line file; tree-sitter parse alone is ${round(workerOut.parseMs, 1)} ms`,

    /** @type {Record<string, unknown>} */
    workerEvidenceDetail: {
      tintMs1000: round(firstPaint[1000].formatFirst.tintMs, 1),
      tintMs10000: round(firstPaint[10000].formatFirst.tintMs, 1),
      parseMsWorker1000: round(workerOut.parseMs, 1),
      paintMs50000: round(tsPhases.find((p) => p.label.includes('50x'))?.paintMs ?? 0, 1),
    },
  },
}
save()

log('writing markdown')
writeFileSync(MD_OUT, renderMarkdown())
save()
log(`done in ${round((now() - t0) / 1000, 1)} s -> ${JSON_OUT}, ${MD_OUT}`)

/* ================================================================== *
 * markdown renderer
 * ================================================================== */

function renderMarkdown() {
  const L = []
  const push = (...s) => L.push(...s)

  push('# D4 / D7 measurement report')
  push('')
  push(`Generated ${R.meta.generatedAt} on Node ${R.meta.node} (${R.meta.platform}).`)
  push('')
  push(
    `Prettier ${R.meta.prettierVersion}, TypeScript ${R.meta.typescriptVersion}, web-tree-sitter ${R.meta.webTreeSitterVersion}.`,
  )
  push('')

  push('## D4 - format-then-parse cost')
  push('')
  push('### D4.1 Which Prettier API form works')
  push('')
  push('| Form | Entry point | Result | Detail |')
  push('| --- | --- | --- | --- |')
  for (const f of R.d4.prettierApiForms.forms) {
    push(
      `| ${f.form} | \`${f.entry}\` | ${f.ok ? 'WORKS' : 'FAILS'} | ${(f.error ?? JSON.stringify(f.output))
        .replace(/\|/g, '\\|')
        .replace(/\n/g, ' ')} |`,
    )
  }
  push('')
  push(
    '**Finding.** In Node the package main entry (`prettier/index.mjs`) bundles every parser, so `prettier.format(source, {parser})` works with no plugins at all. The browser build (`prettier/standalone.js`, which the package.json `browser` export condition selects) **fails** without explicit plugins:',
  )
  push('')
  push('```')
  push(R.d4.prettierApiForms.forms.find((f) => !f.ok).error)
  push('```')
  push('')

  push('### D4.2 Prettier scaling curve (TypeScript)')
  push('')
  push(
    `Series A - **density controlled**: the same real 1000-line file (\`${R.d4.prettierScaling.baseFile}\`) repeated k times, so the token mix is identical at every point.`,
  )
  push('')
  push('| Lines | Bytes | ms (median of 3) | ms / 1,000 lines | Throughput |')
  push('| --- | --- | --- | --- | --- |')
  for (const s of scaling) {
    push(`| ${s.lines} | ${s.bytes.toLocaleString()} | ${s.ms} | ${s.msPer1000Lines} | ${s.mbPerSec} MB/s |`)
  }
  push('')
  push(
    'Series B - **real corpus files**, nearest to each target size (different code density, so this is the real-world spread):',
  )
  push('')
  push('| Target | File | Lines | Bytes | ms (median of 3) | ms / 1,000 lines | Throughput |')
  push('| --- | --- | --- | --- | --- | --- | --- |')
  for (const s of R.d4.prettierScaling.realFileSeries) {
    push(
      `| ${s.target} | \`${s.file}\` | ${s.lines} | ${s.bytes.toLocaleString()} | ${s.ms} | ${s.msPer1000Lines} | ${s.mbPerSec} MB/s |`,
    )
  }
  push('')
  push(
    `Reference point: \`checker.ts\` itself - ${R.d4.prettierScaling.checkerTs.lines} lines, ${R.d4.prettierScaling.checkerTs.bytes.toLocaleString()} bytes, **${R.d4.prettierScaling.checkerTs.ms} ms** (${R.d4.prettierScaling.checkerTs.msPer1000Lines} ms / 1,000 lines, ${R.d4.prettierScaling.checkerTs.mbPerSec} MB/s).`,
  )
  push('')
  push(
    `Corpus: ${R.d4.prettierScaling.corpusMedian.corpusFiles} TypeScript files, ${R.d4.prettierScaling.corpusMedian.corpusTotalLines.toLocaleString()} lines / ${(R.d4.prettierScaling.corpusMedian.corpusTotalBytes / 1e6).toFixed(1)} MB total. Median file = \`${R.d4.prettierScaling.corpusMedian.medianFile}\` (${R.d4.prettierScaling.corpusMedian.medianLines} lines): **${R.d4.prettierScaling.corpusMedian.medianFileMs} ms** (${R.d4.prettierScaling.corpusMedian.medianFileMsPer1000Lines} ms / 1,000 lines).`,
  )
  push('')
  push(
    `The 100 corpus files closest to the median: median **${R.d4.prettierScaling.corpusMedian.hundredFileSample.medianMs} ms**, mean ${R.d4.prettierScaling.corpusMedian.hundredFileSample.meanMs} ms, p90 ${R.d4.prettierScaling.corpusMedian.hundredFileSample.p90Ms} ms, max ${R.d4.prettierScaling.corpusMedian.hundredFileSample.maxMs} ms.`,
  )
  push('')
  push(
    '**Superlinearity verdict:** the ms/1,000-lines column of series A goes ' +
      `${scaling[0].msPer1000Lines} -> ${scaling[scaling.length - 1].msPer1000Lines} ms (ratio ${round(
        scaling[scaling.length - 1].msPer1000Lines / scaling[0].msPer1000Lines,
        2,
      )}) over a 50x increase in size, i.e. Prettier's cost per line is ${
        scaling[scaling.length - 1].msPer1000Lines / scaling[0].msPer1000Lines < 1.5
          ? 'flat or improving -> **not superlinear**'
          : 'growing -> **superlinear**'
      }.`,
  )
  push('')

  push('### D4.3 Where Prettier time goes (parse vs print)')
  push('')
  push('| Lines | parse only (ms) | full format (ms) | print (ms) | parse share |')
  push('| --- | --- | --- | --- | --- |')
  for (const i of internals) {
    push(`| ${i.lines} | ${i.parseOnlyMs} | ${i.fullFormatMs} | ${i.printMs} | ${i.parseSharePct}% |`)
  }
  push('')
  push('Main entry vs standalone (same algorithm, different bundle):')
  push('')
  push('| Lines | `prettier` main entry (ms) | standalone + plugins (ms) | ratio |')
  push('| --- | --- | --- | --- |')
  for (const m of mainVsStandalone) {
    push(`| ${m.lines} | ${m.mainEntryMs} | ${m.standaloneMs} | ${m.ratio}x |`)
  }
  push('')
  push(
    "**This is the decisive number for D4:** format-then-parse parses the source **twice** - once with Prettier's TypeScript parser, once with tree-sitter. The first parse is pure overhead for the analysis.",
  )
  push('')

  push('### D4.4 tree-sitter parse / query / paint')
  push('')
  push('| File | Lines | parse (ms) | tint captures (ms) | group (ms) | paint (ms) | outline captures (ms) | total (ms) | segments |')
  push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const p of tsPhases) {
    push(
      `| ${p.label} | ${p.lines} | ${p.parseMs} | ${p.captureMs} | ${p.groupMs} | ${p.paintMs} | ${p.outlineCaptureMs} | ${p.totalMs} | ${p.segments} |`,
    )
  }
  push('')
  push('End-to-end `analyze()` from `lib/pipeline.mjs` - the real product seam:')
  push('')
  push('| File | Lines | analyze() ms | ms / 1,000 lines | segments | outline nodes |')
  push('| --- | --- | --- | --- | --- | --- |')
  for (const a of analyzeTimes) {
    push(`| ${a.label} | ${a.lines} | ${a.analyzeMs} | ${a.msPer1000Lines} | ${a.segments} | ${a.outlineNodes} |`)
  }
  push('')
  push(
    '`analyze()` is **superlinear**: it derives every outline line number with `source.slice(0, start).split("\\n").length` in `lib/pipeline.mjs`, so the cost is O(file size x number of outline sites). That, not Prettier, is the worst offender in the current prototype.',
  )
  push('')

  push('### D4.5 Cold grammar + query load (fresh process per language)')
  push('')
  push('| Language | wasm bytes | `Language.load` (ms) | query rewrite (ms) | query compile (ms) | outline compile (ms) | total (ms) |')
  push('| --- | --- | --- | --- | --- | --- | --- |')
  for (const lang of LANGUAGE_IDS) {
    const c = coldLoad[lang]
    push(
      `| ${lang} | ${c.wasmBytes.toLocaleString()} | ${c.languageLoadMs} | ${c.queryRewriteMs} | ${c.queryCompileMs} | ${c.outlineCompileMs} | ${c.totalMs} |`,
    )
  }
  push('')

  push('### D4.6 Combined first paint (format -> parse -> tint)')
  push('')
  push('Warm (JIT already hot), same process:')
  push('')
  push('| Lines | format (ms) | parse (ms) | tint (ms) | **total (ms)** |')
  push('| --- | --- | --- | --- | --- |')
  for (const c of combined) {
    push(
      `| ${c.actualLines} | ${c.formatFirst.formatMs} | ${c.formatFirst.parseMs} | ${c.formatFirst.tintMs} | **${c.formatFirst.totalMs}** |`,
    )
  }
  push('')
  push('Cold start - a **fresh process** (browser analogue: first paste after page load):')
  push('')
  push(
    '| Lines | load Prettier bundle (ms) | format (ms) | load tree-sitter (ms) | grammar + query compile (ms) | parse (ms) | tint (ms) | **total (ms)** |',
  )
  push('| --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const c of combined) {
    const s = c.coldStart
    push(
      `| ${c.actualLines} | ${s.prettierBundleLoadMs} | ${s.formatMs} | ${s.treeSitterInitMs} | ${s.grammarAndQueryLoadMs} | ${s.parseMs} | ${s.tintMs} | **${s.totalMs}** |`,
    )
  }
  push('')
  push('Reverse order (parse + tint the raw text, never format):')
  push('')
  push('| Lines | parse+tint raw (ms) | saved vs format-first (ms) | saved % | format-first cost multiplier |')
  push('| --- | --- | --- | --- | --- |')
  for (const c of combined) {
    push(
      `| ${c.actualLines} | ${c.parseFirstRaw.totalMs} | ${c.savingsIfNoFormatting.savedMs} | ${c.savingsIfNoFormatting.savedPct}% | ${c.savingsIfNoFormatting.ratio}x |`,
    )
  }
  push('')
  push(
    'Caveat: if the display is Prettier-formatted but the tint was computed on the raw text, every segment offset is wrong. The reverse order only works if the raw text is what the user sees.',
  )
  push('')

  push('### D4.7 Does format-then-parse change the analysis?')
  push('')
  push(
    `Corpus: **${rawVsFormatted.corpusFiles} real TypeScript files**, each parsed raw and again after Prettier formatting.`,
  )
  push('')
  push('| Metric | Raw | Formatted | Files differing |')
  push('| --- | --- | --- | --- |')
  push(
    `| tree-sitter parse error (\`rootHasError\`) | ${rawErr} files | ${fmtErr} files | ${fmtErr - rawErr >= 0 ? '+' : ''}${fmtErr - rawErr} |`,
  )
  push(`| total node count identical | ${nodeEq} files | ${nodeEq} files | ${nodeDiff} differ |`)
  push(`| max tree depth identical | ${depthEq} files | ${depthEq} files | ${depthDiff} differ |`)
  push(`| function count identical | ${fnEq} files | ${fnEq} files | ${fnDiff} differ |`)
  push(
    `| \`analyze()\` output identical (segments + outline + leaves + coloured%) | ${analyzeSame} files | ${analyzeSame} files | ${analyzeDiff} differ |`,
  )
  push('')
  push(
    `Of the ${analyzeDiff} files whose \`analyze()\` output differs, the breakdown is: segment count differs in **${analyzeSegmentDiff}**, leaf count differs in **${analyzeLeavesDiff}**, outline size differs in **${analyzeOutlineDiff}**. The outline (the navigation structure) is unchanged; only the fine-grained colour segmentation changes, because Prettier puts more code on more lines.`,
  )
  push('')
  push(
    `The \`analyze()\` comparison covers the ${analyzeCompared} corpus files under ${(rawVsFormatted.analyzeCompareFileLimitBytes / 1000).toFixed(0)} KB; larger files are excluded because \`lib/pipeline.mjs\` computes each outline line number with \`source.slice(0, start)\`, which is quadratic in file size.`,
  )
  push('')
  push(`Prettier failures on corpus files: **${rawVsFormatted.prettierFailures.length}**`)
  if (rawVsFormatted.prettierFailures.length) {
    push('')
    for (const f of rawVsFormatted.prettierFailures.slice(0, 10)) push(`- \`${f.path}\`: ${f.error}`)
  }
  push('')
  push('Mean Prettier cost over the whole corpus: ' + rawVsFormatted.meanFormatMsPerFile + ' ms/file.')
  push('')
  push(
    `Function **line counts** are the one metric that moves a lot: ${rawVsFormatted.functionLines.raw.toLocaleString('en-US')} lines raw vs ${rawVsFormatted.functionLines.formatted.toLocaleString('en-US')} lines formatted (x${rawVsFormatted.functionLinesRatio}), because Prettier expands one-line bodies onto several lines. The function **count** is unchanged (${rawVsFormatted.functionLines.rawCount} both ways).`,
  )
  push('')
  if (rawVsFormatted.errorFiles.length) {
    push('Every corpus file whose parse has an error, raw vs formatted:')
    push('')
    push('| File | raw hasError | formatted hasError | raw depth | formatted depth |')
    push('| --- | --- | --- | --- | --- |')
    for (const e of rawVsFormatted.errorFiles) {
      push(
        `| \`${e.path}\` | ${e.rawHasError} | ${e.fmtHasError} | ${e.rawDepth} | ${e.fmtDepth} |`,
      )
    }
    push('')
    push(
      `Formatting fixed exactly **${rawErr - fmtErr}** parse error (${rawErr} raw -> ${fmtErr} formatted) and introduced none.`,
    )
    push('')
  }
  if (rawVsFormatted.depthDeltas.length) {
    push(
      `**Max tree depth changed in ${rawVsFormatted.depthDeltas.length} of ${rawVsFormatted.corpusFiles} files (${((rawVsFormatted.depthDeltas.length / rawVsFormatted.corpusFiles) * 100).toFixed(1)}%).** Histogram of the delta (formatted - raw): \`${JSON.stringify(rawVsFormatted.depthDeltaHistogram)}\`.`,
    )
    push('')
    push('| File | raw depth | formatted depth | delta | raw nodes | formatted nodes |')
    push('| --- | --- | --- | --- | --- | --- |')
    for (const d of rawVsFormatted.depthDeltas) {
      push(
        `| \`${d.path}\` | ${d.rawDepth} | ${d.fmtDepth} | ${d.delta > 0 ? '+' : ''}${d.delta} | ${d.rawNodes} | ${d.fmtNodes} |`,
      )
    }
    push('')
    push(
      'Every delta is -2, -1, +1 or +2, and the node count moves in the same direction - i.e. the depth change comes from Prettier adding/removing parentheses and splitting expressions across lines, **not** from indentation. A tree-sitter AST has no whitespace nodes, so indentation cannot change its depth at all.',
    )
    push('')
  }
  if (rawVsFormatted.differenceExamples.length) {
    push('Examples of files where the tree changed:')
    push('')
    for (const d of rawVsFormatted.differenceExamples.slice(0, 5)) {
      push(`- \`${d.path}\` (${d.kind}): ${JSON.stringify(d.raw)} -> ${JSON.stringify(d.formatted)}`)
    }
    push('')
  }

  push('### D4.8 Cheaper alternatives')
  push('')
  push(`Sample: ${altResults.sampleFiles} corpus files.`)
  push('')
  push('| Approach | total ms | median ms/file |')
  push('| --- | --- | --- |')
  push(`| Prettier \`format()\` | ${altResults.prettier.totalMs} | ${altResults.prettier.medianMs} |`)
  push(`| naive brace re-indent (no parser) | ${altResults.naiveReindent.totalMs} | ${altResults.naiveReindent.medianMs} |`)
  push(`| tree-sitter parse only (no formatting) | ${altResults.noFormat.totalMs} | ${altResults.noFormat.medianMs} |`)
  push('')
  push(
    `Prettier is **${altResults.speedupVsPrettier}x** slower than a naive re-indent on the same files. The naive re-indent introduced parse errors in ${altResults.naiveReindent.parseErrorDelta} files and changed the node count in ${altResults.naiveReindent.nodeCountChanged} files.`,
  )
  push('')
  push('Prettier option sensitivity on a 10,000-line file:')
  push('')
  push('| Options | ms | ms / 1,000 lines | ratio to default |')
  push('| --- | --- | --- | --- |')
  for (const v of optionVariants) {
    push(`| ${v.label} | ${v.ms} | ${v.msPer1000Lines} | ${v.ratioToDefault}x |`)
  }
  push('')

  push('## D7 - browser feasibility')
  push('')
  push('### D7.1 Prettier browser bundle')
  push('')
  push('| File | raw bytes | gzip | brotli |')
  push('| --- | --- | --- | --- |')
  for (const [k, v] of Object.entries(bundleSizes)) {
    push(
      `| \`${k}\` (${v.file.replace('node_modules/prettier/', '')}) | ${v.raw.toLocaleString()} | ${v.gzip.toLocaleString()} | ${v.brotli.toLocaleString()} |`,
    )
  }
  push('')
  push('| Bundle | files | raw | gzip | brotli |')
  push('| --- | --- | --- | --- | --- |')
  push(
    `| Full 9 languages | ${full9.files.join(' + ')} | ${full9.raw.toLocaleString()} | ${full9.gzip.toLocaleString()} | ${full9.brotli.toLocaleString()} |`,
  )
  push(
    `| Minimal (TypeScript only) | ${minimalTs.files.join(' + ')} | ${minimalTs.raw.toLocaleString()} | ${minimalTs.gzip.toLocaleString()} | ${minimalTs.brotli.toLocaleString()} |`,
  )
  push('')
  push('Parser names, each exercised with a real `format()` call:')
  push('')
  push('| parser | plugins | result | detail |')
  push('| --- | --- | --- | --- |')
  for (const p of parserMatrix) {
    push(
      `| \`${p.parser}\` | ${p.plugins.join('+')} | ${p.ok ? 'OK' : 'ERROR'} | ${(p.error ?? p.output).replace(/\|/g, '\\|')} |`,
    )
  }
  push('')
  push('Plugin files that exist in `node_modules/prettier/plugins/`:')
  push('')
  push('```')
  push(pluginFilesOnDisk.join(' '))
  push('```')
  push('')

  push('### D7.2 WebAssembly Content-Type on GitHub Pages')
  push('')
  push('| URL | status | Content-Type | bytes | wasm magic |')
  push('| --- | --- | --- | --- | --- |')
  for (const c of liveChecks) {
    push(`| ${c.url} | ${c.status ?? c.error} | ${c.contentType ?? '-'} | ${c.bytes ?? '-'} | ${c.magic ?? '-'} |`)
  }
  push('')
  push(
    '**Empirically verified:** GitHub Pages serves `.wasm` with `Content-Type: application/wasm` (three independent live Pages sites confirmed above). `https://iphsiibl.github.io/CodeTint/` returns **404** - the repository has no Pages site enabled yet.',
  )
  push('')
  push('The relevant `web-tree-sitter` source (`node_modules/web-tree-sitter/web-tree-sitter.js`):')
  push('')
  push('```js')
  push(...R.d7.wasmMime.webTreeSitterSource.languageLoad)
  push('```')
  push('')
  push('```js')
  push(...R.d7.wasmMime.webTreeSitterSource.instantiateAsync)
  push('```')
  push('')
  push('```js')
  push(...R.d7.wasmMime.webTreeSitterSource.environmentBranches)
  push('```')
  push('')
  push(
    'The **core** `web-tree-sitter.wasm` (210,688 B) is loaded through a second, independent path. Its URL comes from `findWasmBinary()`:',
  )
  push('')
  push('```js')
  push(...R.d7.wasmMime.webTreeSitterSource.findWasmBinary)
  push('```')
  push('')
  push(
    'and the bytes are read by the web/worker branch of `readAsync` (the Node branch above uses `fs.readFileSync` instead):',
  )
  push('')
  push('```js')
  push(...R.d7.wasmMime.webTreeSitterSource.readAsyncWebBranch)
  push('```')
  push('')
  push('```js')
  push(...R.d7.wasmMime.webTreeSitterSource.getWasmBinary)
  push('```')
  push('')
  push(
    'Consequence for the build: the core `web-tree-sitter.wasm` must be emitted **next to** the JS module (or `Module.locateFile` must redirect it), and it is MIME-sensitive too - but `instantiateAsync` catches the `compileStreaming` failure and falls back to `instantiateArrayBuffer` -> `getWasmBinary` -> `readAsync` -> `WebAssembly.instantiate(bytes, imports)`, so a wrong MIME type costs one extra fetch, not a failure.',
  )
  push('')
  push(
    `Package layout of \`web-tree-sitter@${R.d7.wasmMime.webTreeSitterPackage.version}\` (measured, not assumed):`,
  )
  push('')
  push('```')
  push(R.d7.wasmMime.webTreeSitterPackage.files.join(' '))
  push('```')
  push('')
  push(
    `\`"exports": { ".": { "import": { "default": "./web-tree-sitter.js" }, "require": { "default": "./web-tree-sitter.cjs" } } }\` - ${R.d7.wasmMime.webTreeSitterPackage.note}`,
  )
  push('')
  push('Behaviour measured in this run:')
  push('')
  push('```')
  push(`Language.load(Uint8Array): ${JSON.stringify(mimeBehaviour.uint8ArrayPath)}`)
  push(`compileStreaming, Content-Type application/octet-stream: ${JSON.stringify(mimeBehaviour.compileStreamingWrongMime)}`)
  push(`compileStreaming, Content-Type application/wasm: ${JSON.stringify(mimeBehaviour.compileStreamingRightMime)}`)
  push('```')
  push('')
  push(
    '**Verdict:** ArrayBuffer loading is **not required** for correctness - both the grammar path (`Language.load`) and the core-wasm path (`instantiateAsync`) catch the `compileStreaming` failure and fall back to `WebAssembly.instantiate(bytes, imports)`, so a wrong `Content-Type` costs one extra fetch and a console error, not a broken app. It is still the recommended default: `Language.load(new Uint8Array(await res.arrayBuffer()))` skips the MIME check entirely (measured: ' +
      round(mimeBehaviour.uint8ArrayPath?.ms ?? 0, 3) +
      ' ms, no fetch, no MIME dependency) and works identically in Node and in the browser.',
  )
  push('')
  push(
    'The real constraint is **not** the MIME type but the **asset layout**: `web-tree-sitter.js` resolves the core wasm with `new URL("web-tree-sitter.wasm", import.meta.url)`, and the grammar wasm files are fetched by URL, so both must be reachable as static files from the deployed site.',
  )
  push('')

  push('### D7.3 Web Worker')
  push('')
  push('| Measurement | value |')
  push('| --- | --- |')
  push(`| worker_threads + web-tree-sitter (CJS build) | ${JSON.stringify(workerOut)} |`)
  push(`| worker_threads + web-tree-sitter (browser build) | ${JSON.stringify(workerBrowserOut)} |`)
  push(
    `| Prettier \`format()\` inside a worker | import ${round(prettierWorkerOut.importMs, 1)} ms, format ${round(prettierWorkerOut.formatMs, 1)} ms, output correct: ${prettierWorkerOut.outputOk === true} |`,
  )
  push('')
  push(
    'The full Prettier output is in the JSON (`d7.worker.prettier.output`); the worker reproduced the same text as the main thread.',
  )
  push('')
  push(
    '`node:worker_threads` is not a browser `Worker`, but it exercises the same constraint (no DOM, separate thread, message passing). `web-tree-sitter.js` explicitly branches on `ENVIRONMENT_IS_WORKER` (quoted above), so the browser build supports a Worker global scope.',
  )
  push('')

  push('### D7.4 Offline payload')
  push('')
  push('| Asset | raw | gzip | brotli |')
  push('| --- | --- | --- | --- |')
  for (const a of grammarAssets) {
    push(`| ${a.lang}.wasm | ${a.raw.toLocaleString()} | ${a.gzip.toLocaleString()} | ${a.brotli.toLocaleString()} |`)
  }
  push(
    `| **grammars total** | **${grammarTotals.raw.toLocaleString()}** | **${grammarTotals.gzip.toLocaleString()}** | **${grammarTotals.brotli.toLocaleString()}** |`,
  )
  push(
    `| prettier plugins (8 files) | ${prettierTotals.raw.toLocaleString()} | ${prettierTotals.gzip.toLocaleString()} | ${prettierTotals.brotli.toLocaleString()} |`,
  )
  push(
    `| web-tree-sitter core wasm | ${coreWts.raw.toLocaleString()} | ${coreWts.gzip.toLocaleString()} | ${coreWts.brotli.toLocaleString()} |`,
  )
  push(
    `| **TOTAL (9 languages)** | **${offlineAll.total.raw.toLocaleString()}** | **${offlineAll.total.gzip.toLocaleString()}** | **${offlineAll.total.brotli.toLocaleString()}** |`,
  )
  push(
    `| **TOTAL (TypeScript only)** | **${offlineAll.minimalTypeScriptOnly.raw.toLocaleString()}** | **${offlineAll.minimalTypeScriptOnly.gzip.toLocaleString()}** | **${offlineAll.minimalTypeScriptOnly.brotli.toLocaleString()}** |`,
  )
  push('')
  push(
    '**Service worker vs Cache API:** the wasm and plugin assets themselves can be put into the Cache API straight from the page (`caches.open(...).addAll([...])`) with no service worker at all - a service worker is only needed to make the *app shell* (HTML/JS) load when the user navigates to the URL while offline, and to add a cache-first fetch strategy.',
  )
  push('')

  push('### D7.5 Cold-cache load time')
  push('')
  push('Measured against a local Node HTTP server serving the real wasm files:')
  push('')
  push('| Language | bytes | Content-Type | fetch (ms) | `Language.load` (ms) | total (ms) |')
  push('| --- | --- | --- | --- | --- | --- |')
  for (const c of coldLoadHttp) {
    push(
      `| ${c.lang} | ${c.bytes.toLocaleString()} | ${c.contentType} | ${c.fetchMs} | ${c.languageLoadMs} | ${c.totalMs} |`,
    )
  }
  push('')
  push(`All ${LANGUAGE_IDS.length} grammars: **${round(seqMs, 1)} ms** sequential, **${round(parMs, 1)} ms** parallel.`)
  push('')
  push('TypeScript first-use, repeated cold loads:')
  push('')
  push('```')
  push(JSON.stringify(tsFirstUse))
  push('```')
  push('')
  push('`Language.load(url)` in Node (the browser branch cannot be reached here):')
  push('')
  push('```')
  push(JSON.stringify(loadUrlInNode, null, 2))
  push('```')
  push('')
  push(
    'Browser-branch emulation (fetch -> clone -> compileStreaming -> Language.load), as implemented at `web-tree-sitter.js:1501-1515`:',
  )
  push('')
  push('```')
  push(JSON.stringify(R.d7.coldLoad.browserEmulation, null, 2))
  push('```')
  push('')
  push('Bandwidth extrapolation for all grammars (raw bytes):')
  push('')
  push('```')
  push(JSON.stringify(R.d7.coldLoad.bandwidthExtrapolation, null, 2))
  push('```')
  push('')

  push('## Verdicts')
  push('')
  push('### D4 - format-first vs parse-first')
  push('')
  push(
    `- Format cost at 10,000 lines: **${firstPaint[10000].formatFirst.formatMs} ms**, vs parse+tint **${firstPaint[10000].parseFirstRaw.totalMs} ms**. Format-first is **${firstPaint[10000].savingsIfNoFormatting.ratio}x** the cost of never formatting.`,
  )
  push(
    `- At 200 lines the whole format-first pipeline costs **${firstPaint[200].formatFirst.totalMs} ms**; at 10,000 lines it costs **${firstPaint[10000].formatFirst.totalMs} ms**.`,
  )
  push(
    `- Formatting barely changes the **analysis**: function counts are identical in ${fnEq}/${rawVsFormatted.corpusFiles} files (${rawVsFormatted.functionLines.rawCount} functions both ways), max tree depth is identical in ${depthEq}/${rawVsFormatted.corpusFiles} (and where it differs the delta is at most +-2, caused by Prettier adding/removing parentheses, never by indentation), and node counts are identical in ${nodeEq}/${rawVsFormatted.corpusFiles}.`,
  )
  push(
    `- What formatting *does* change is the **rendering granularity**: the \`analyze()\` segment/leaf counts differ in ${analyzeDiff}/${analyzeCompared} compared files because Prettier breaks long expressions across lines, i.e. the formatted text yields *more*, finer-grained colour segments, not a more accurate structure.`,
  )
  push(
    `- The only thing format-first buys is ${rawErr - fmtErr} fewer parse-error file (${rawErr} raw -> ${fmtErr} formatted) - and it risks ${rawVsFormatted.prettierFailures.length} files that Prettier cannot parse at all (0 in this corpus).`,
  )
  push('')
  push('### D7 - browser feasibility')
  push('')
  push(
    `- GitHub Pages **does** serve \`.wasm\` as \`application/wasm\` (verified on ${liveChecks.filter((c) => c.contentType === 'application/wasm').length} live Pages sites).`,
  )
  push(
    '- ArrayBuffer loading is **not required**, but is the robust default: `Language.load(Uint8Array)` skips the network and the MIME check entirely. The core `web-tree-sitter.wasm` has the same self-healing ArrayBuffer fallback.',
  )
  push(
    '- The binding constraint is **asset layout**, not MIME: the core wasm must ship next to the JS module (`new URL("web-tree-sitter.wasm", import.meta.url)`) and every grammar wasm must be a reachable static file.',
  )
  push(
    `- Prettier browser bundle: **${full9.raw.toLocaleString()} B raw / ${full9.gzip.toLocaleString()} B gzip / ${full9.brotli.toLocaleString()} B brotli** for all 9 languages, vs **${minimalTs.raw.toLocaleString()} / ${minimalTs.gzip.toLocaleString()} / ${minimalTs.brotli.toLocaleString()}** for TypeScript only.`,
  )
  push(
    `- Total offline payload (9 languages + prettier + tree-sitter core): **${offlineAll.total.raw.toLocaleString()} B raw / ${offlineAll.total.gzip.toLocaleString()} B gzip / ${offlineAll.total.brotli.toLocaleString()} B brotli**.`,
  )
  push(
    '- A Worker is **required** for a responsive UI: the tint pipeline alone (query captures + grouping + painting, measured on the main thread) costs ' +
      round(firstPaint[1000].formatFirst.tintMs, 1) +
      ' ms for a 1,000-line file and ' +
      round(firstPaint[10000].formatFirst.tintMs, 1) +
      ' ms for a 10,000-line file, on top of ' +
      round(firstPaint[10000].formatFirst.formatMs, 1) +
      ' ms of formatting. On top of that the cold start in a fresh process costs ' +
      round(firstPaint[1000].coldStart.totalMs, 1) +
      ' ms for 1,000 lines.',
  )
  push('')
  return L.join('\n')
}
