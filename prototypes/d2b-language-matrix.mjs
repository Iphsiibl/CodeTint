/**
 * D2b - the language matrix, end to end.
 *
 * D2 established the wasm side. This script closes the loop for every
 * language the spec promises:
 *
 *   1. the wasm loads under the shipped web-tree-sitter runtime
 *   2. it parses a real sample of that language
 *   3. the query stack (community + authored) compiles against its grammar
 *   4. the combined cold cost is: bytes over the wire + load + parse + query
 *
 * The wasm sources are NOT all npm packages: markdown and yaml only publish
 * prebuilt wasm in their GitHub releases, so the build has to vendor them.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { gzipSync, brotliCompressSync, constants } from 'node:zlib'
import { Parser, Language, Query } from 'web-tree-sitter'
import { execFileSync } from 'node:child_process'
import { rewriteQuery, predicateAudit } from './lib/rewrite.mjs'
import path from 'node:path'

await Parser.init()
mkdirSync(path.resolve('out'), { recursive: true })
mkdirSync(path.resolve('vendor'), { recursive: true })
const VENDOR = path.resolve('vendor')

function ghAsset(repo, tag, asset) {
  const out = path.join(VENDOR, asset)
  if (existsSync(out) && readFileSync(out).length > 0) return out
  const releases = JSON.parse(execFileSync('gh', ['api', `repos/${repo}/releases`], { encoding: 'utf8' }))
  const rel = releases.find((r) => r.tag_name === tag)
  const a = rel?.assets.find((x) => x.name === asset)
  if (!a) throw new Error(`asset ${asset} not found in ${repo}@${tag}`)
  const buf = execFileSync(
    'gh',
    ['api', '-H', 'Accept: application/octet-stream', `repos/${repo}/releases/assets/${a.id}`],
    { maxBuffer: 64 * 1024 * 1024 },
  )
  writeFileSync(out, buf)
  return out
}

/**
 * Every language the v1 spec promises, with:
 *   wasm       - where the browser gets the grammar
 *   queries    - the query stack, community + authored
 *   sample     - real code to parse
 */
const LANGS = [
  {
    id: 'typescript',
    wasm: 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm',
    queries: ['nvim/ecma__highlights.scm', 'nvim/typescript__highlights.scm', 'nvim/ecma__locals.scm', 'nvim/typescript__locals.scm', 'authored/typescript.scm'],
    outlineQueries: ['authored/typescript-outline.scm'],
    sample: 'corpus/ts/TypeScript-5.9.2/src/compiler/checker.ts',
  },
  {
    id: 'tsx',
    wasm: 'node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm',
    queries: ['nvim/ecma__highlights.scm', 'nvim/typescript__highlights.scm', 'nvim/jsx__highlights.scm', 'nvim/ecma__locals.scm', 'nvim/typescript__locals.scm', 'authored/typescript.scm'],
    outlineQueries: ['authored/typescript-outline.scm'],
    sample: 'corpus/tsx/query-main/packages/react-query/src/useQuery.ts',
  },
  {
    id: 'javascript',
    wasm: 'node_modules/tree-sitter-javascript/tree-sitter-javascript.wasm',
    queries: ['nvim/ecma__highlights.scm', 'nvim/javascript__highlights.scm', 'nvim/javascript__locals.scm'],
    outlineQueries: [],
    sample: null,
  },
  {
    id: 'json',
    wasm: 'node_modules/tree-sitter-json/tree-sitter-json.wasm',
    queries: ['nvim/json__highlights.scm'],
    outlineQueries: [],
    sample: null,
  },
  {
    id: 'css',
    wasm: 'node_modules/tree-sitter-css/tree-sitter-css.wasm',
    queries: ['nvim/css__highlights.scm'],
    outlineQueries: [],
    sample: null,
  },
  {
    id: 'html',
    wasm: 'node_modules/tree-sitter-html/tree-sitter-html.wasm',
    queries: ['nvim/html__highlights.scm', 'nvim/html__injections.scm'],
    outlineQueries: [],
    sample: null,
  },
  {
    id: 'markdown',
    wasm: 'vendor/tree-sitter-markdown.wasm',
    queries: ['nvim/markdown__highlights.scm', 'nvim/markdown__injections.scm'],
    outlineQueries: [],
    sample: null,
  },
  {
    id: 'yaml',
    wasm: 'vendor/tree-sitter-yaml.wasm',
    queries: ['nvim/yaml__highlights.scm', 'nvim/yaml__locals.scm'],
    outlineQueries: [],
    sample: null,
  },
]

const SAMPLES = {
  javascript: `export function greet(name) {
  const msg = \`hello \${name}\`;
  console.log(msg);
  return msg;
}
class Box { constructor(v) { this.v = v; } get value() { return this.v; } }
const r = new Box(1);
`,
  json: `{
  "name": "codetint",
  "version": 1,
  "nested": { "ok": true, "list": [1, 2, 3], "nil": null }
}
`,
  css: `:root { --brand: #2f6f4f; }
.card { color: var(--brand); padding: 12px 16px; }
.card:hover { text-decoration: underline; }
@media (max-width: 600px) { .card { padding: 8px; } }
`,
  html: `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>CodeTint</title></head>
  <body><main class="wrap"><h1>Hello</h1><p>Text &amp; more</p></main></body>
</html>
`,
  markdown: `# Title

Some **bold** text with \`code\` and a [link](https://example.com).

- item one
- item two

\`\`\`js
const x = 1;
\`\`\`
`,
  yaml: `name: codetint
version: 1
nested:
  ok: true
  list:
    - 1
    - 2
  nil: null
`,
}

const rows = []
for (const L of LANGS) {
  const row = { id: L.id, wasm: L.wasm }
  const bytes = readFileSync(path.resolve(L.wasm))
  row.raw = bytes.length
  row.gzip = gzipSync(bytes, { level: 9 }).length
  row.brotli = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length

  const parser = new Parser()
  const t0 = performance.now()
  const language = await Language.load(new Uint8Array(bytes))
  row.loadMs = +(performance.now() - t0).toFixed(2)
  row.abi = language.abiVersion
  row.nodeTypes = language.types?.length ?? null
  parser.setLanguage(language)

  // --- query stack ---
  const qParts = []
  for (const q of L.queries) {
    const p = path.resolve('queries', q)
    if (!existsSync(p)) {
      row.queryMissing = row.queryMissing ?? []
      row.queryMissing.push(q)
      continue
    }
    qParts.push({ path: q, source: rewriteQuery(readFileSync(p, 'utf8')) })
  }
  const qSource = qParts.map((p) => p.source).join('\n')
  row.queryBytes = qSource.length
  row.queryFiles = qParts.map((p) => ({ path: p.path, bytes: p.source.length }))
  row.predicateAudit = predicateAudit(qSource)
  try {
    const query = new Query(language, qSource)
    row.queryCompiles = true
    row.captureCount = query.captureNames.length
  } catch (e) {
    row.queryCompiles = false
    row.queryError = String(e.message ?? e)
  }

  // --- outline stack ---
  if (L.outlineQueries.length) {
    const oSource = L.outlineQueries
      .map((q) => rewriteQuery(readFileSync(path.resolve('queries', q), 'utf8')))
      .join('\n')
    try {
      new Query(language, oSource)
      row.outlineCompiles = true
    } catch (e) {
      row.outlineCompiles = false
      row.outlineError = String(e.message ?? e)
    }
  }

  // --- parse + query on a real sample ---
  const sampleRel = L.sample
  const sample = sampleRel ? readFileSync(path.resolve(sampleRel), 'utf8') : SAMPLES[L.id]
  row.sampleKind = sampleRel ? 'corpus file' : 'inline fixture'
  row.sampleBytes = Buffer.byteLength(sample)
  const t1 = performance.now()
  const tree = parser.parse(sample)
  row.parseMs = +(performance.now() - t1).toFixed(2)
  row.rootType = tree.rootNode.type
  row.rootHasError = tree.rootNode.hasError
  if (row.queryCompiles) {
    const query = new Query(language, qSource)
    const t2 = performance.now()
    const caps = query.captures(tree.rootNode)
    row.captureMs = +(performance.now() - t2).toFixed(2)
    row.captures = caps.length
    row.captureNames = [...new Set(caps.map((c) => c.name))].sort()
  }

  rows.push(row)
  console.log(
    `${L.id.padEnd(11)} raw ${String(row.raw).padStart(8)}  gzip ${String(row.gzip).padStart(7)}  br ${String(row.brotli).padStart(7)}  abi ${row.abi}  load ${row.loadMs}ms  parse ${row.parseMs}ms  captures ${row.captures ?? '-'}${row.queryCompiles === false ? `  QUERY ERROR: ${row.queryError}` : ''}`,
  )
  if (row.queryMissing) console.log(`   missing query files: ${row.queryMissing.join(', ')}`)
}

writeFileSync(path.resolve('out/d2b-language-matrix.json'), JSON.stringify(rows, null, 2))
console.log('\nwrote out/d2b-language-matrix.json')
