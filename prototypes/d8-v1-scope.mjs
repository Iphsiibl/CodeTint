/**
 * D8 - the v1 scope decision, measured.
 *
 * The product owner narrowed v1 to: source code only (not logs / stack
 * traces), the folded 17-role vocabulary, TypeScript + TSX + JavaScript +
 * JSON, no paid domain / analytics / login, dark + light + high-contrast
 * palettes with a Chinese/English toggle, and no git commit yet.
 *
 * This script measures what that scope actually costs to ship, so the spec
 * can state a payload figure instead of an estimate.
 *
 *   node d8-v1-scope.mjs
 */
import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { gzipSync, brotliCompressSync, constants } from 'node:zlib'
import { LANGUAGES } from './lib/pipeline.mjs'

const V1 = ['typescript', 'tsx', 'javascript', 'json']
const ALL = Object.keys(LANGUAGES)

function sizes(file) {
  const raw = readFileSync(file)
  return {
    raw: raw.length,
    gzip: gzipSync(raw, { level: 9 }).length,
    brotli: brotliCompressSync(raw, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
    }).length,
  }
}

const sum = (rows) =>
  rows.reduce(
    (acc, r) => ({
      raw: acc.raw + r.raw,
      gzip: acc.gzip + r.gzip,
      brotli: acc.brotli + r.brotli,
    }),
    { raw: 0, gzip: 0, brotli: 0 },
  )

// --- grammars -----------------------------------------------------------
const grammars = ALL.map((id) => {
  const file = path.resolve(LANGUAGES[id].wasm)
  return { id, file, ...sizes(file) }
})

// --- query files --------------------------------------------------------
// The query sets are shipped as static assets too. A language's asset set is
// the union of its tint queries and its outline queries.
const queryAssets = {}
for (const id of ALL) {
  const cfg = LANGUAGES[id]
  const files = [...new Set([...(cfg.tint ?? []), ...(cfg.outline ?? [])])]
  const rows = files.map((rel) => ({
    rel,
    ...sizes(path.resolve('queries', rel)),
  }))
  queryAssets[id] = rows
}

// --- the binding and its wasm -------------------------------------------
const binding = {
  js: sizes(path.resolve('node_modules/web-tree-sitter/web-tree-sitter.js')),
  wasm: sizes(path.resolve('node_modules/web-tree-sitter/web-tree-sitter.wasm')),
}

// --- prettier plugin subsets --------------------------------------------
// Which plugins does the browser standalone build need for the v1 parsers?
// Probe by loading the browser bundle and formatting with a subset.
const prettierDir = path.resolve('node_modules/prettier')
const pluginFiles = {
  standalone: 'standalone.mjs',
  estree: 'plugins/estree.mjs',
  babel: 'plugins/babel.mjs',
  typescript: 'plugins/typescript.mjs',
  postcss: 'plugins/postcss.mjs',
  html: 'plugins/html.mjs',
  markdown: 'plugins/markdown.mjs',
  yaml: 'plugins/yaml.mjs',
}

async function tryFormat(parser, plugins, { src = 'const a=1\n', extra = {} } = {}) {
  const standalone = await import(
    `file://${path.join(prettierDir, 'standalone.mjs')}?t=${Date.now()}`
  )
  const loaded = []
  for (const p of plugins) {
    loaded.push(
      await import(`file://${path.join(prettierDir, pluginFiles[p])}?t=${Date.now()}`),
    )
  }
  try {
    const out = await standalone.format(src, {
      parser,
      plugins: loaded,
      ...extra,
    })
    return { ok: true, out }
  } catch (err) {
    return { ok: false, error: String(err.message ?? err) }
  }
}

const candidates = [
  { name: 'standalone', plugins: ['standalone'] },
  { name: 'standalone+estree', plugins: ['standalone', 'estree'] },
  { name: 'standalone+babel', plugins: ['standalone', 'babel'] },
  { name: 'standalone+typescript', plugins: ['standalone', 'typescript'] },
  {
    name: 'standalone+estree+babel',
    plugins: ['standalone', 'estree', 'babel'],
  },
  {
    name: 'standalone+estree+typescript',
    plugins: ['standalone', 'estree', 'typescript'],
  },
  {
    name: 'standalone+estree+babel+typescript',
    plugins: ['standalone', 'estree', 'babel', 'typescript'],
  },
  {
    name: 'standalone+estree+babel+typescript+postcss+html+markdown+yaml',
    plugins: [
      'standalone',
      'estree',
      'babel',
      'typescript',
      'postcss',
      'html',
      'markdown',
      'yaml',
    ],
  },
]

// One real sample per language mode CodeTint v1 will offer.
const formatTargets = [
  { lang: 'typescript', parser: 'typescript', src: 'const a:number=1\n' },
  {
    lang: 'tsx',
    parser: 'typescript',
    src: 'const a=<div x="1"/>\n',
    extra: { jsx: true },
  },
  { lang: 'javascript', parser: 'babel', src: 'const a=1\n' },
  { lang: 'json', parser: 'json', src: '{"a":1}\n' },
]

const parserMatrix = {}
for (const cand of candidates) {
  for (const target of formatTargets) {
    const res = await tryFormat(target.parser, cand.plugins, {
      src: target.src,
      extra: target.extra,
    })
    parserMatrix[`${cand.name} :: ${target.lang} (${target.parser})`] = res.ok
      ? 'OK'
      : res.error.replace(/\s+/g, ' ').slice(0, 140)
  }
}

// --- prettier payload ----------------------------------------------------
const prettierRows = Object.entries(pluginFiles).map(([name, rel]) => ({
  name,
  ...sizes(path.join(prettierDir, rel)),
}))

// --- totals -------------------------------------------------------------
// Query files are shared between languages (nvim/ecma__highlights.scm is used
// by four of them), so the shipped payload counts each file ONCE.
function totalFor(ids) {
  const g = sum(grammars.filter((x) => ids.includes(x.id)))
  const unique = new Map()
  for (const id of ids) for (const r of queryAssets[id]) unique.set(r.rel, r)
  const q = sum([...unique.values()])
  return {
    grammars: g,
    queries: q,
    queryFileCount: unique.size,
    combined: { ...g, ...sum([g, q]) },
  }
}

const v1 = totalFor(V1)
const all = totalFor(ALL)
const v1Prettier = sum(
  prettierRows.filter((r) =>
    ['standalone', 'estree', 'babel', 'typescript'].includes(r.name),
  ),
)
const allPrettier = sum(prettierRows)

const v1Whole = {
  raw: v1.combined.raw + binding.js.raw + binding.wasm.raw + v1Prettier.raw,
  gzip: v1.combined.gzip + binding.js.gzip + binding.wasm.gzip + v1Prettier.gzip,
  brotli:
    v1.combined.brotli +
    binding.js.brotli +
    binding.wasm.brotli +
    v1Prettier.brotli,
}
const allWhole = {
  raw: all.combined.raw + binding.js.raw + binding.wasm.raw + allPrettier.raw,
  gzip: all.combined.gzip + binding.js.gzip + binding.wasm.gzip + allPrettier.gzip,
  brotli:
    all.combined.brotli +
    binding.js.brotli +
    binding.wasm.brotli +
    allPrettier.brotli,
}

const out = {
  generated: new Date().toISOString(),
  scope: { v1: V1, all: ALL },
  grammars,
  queryAssets,
  binding,
  prettier: prettierRows,
  parserMatrix,
  totals: {
    v1: { ...v1, prettier: v1Prettier, whole: v1Whole },
    all: { ...all, prettier: allPrettier, whole: allWhole },
  },
}

console.log(JSON.stringify(out, null, 2))
