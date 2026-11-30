/**
 * D2 - the language matrix, measured.
 *
 * Questions:
 *   1. Which grammars can actually reach the browser as wasm?
 *   2. What does each one cost (raw / gzip / brotli)?
 *   3. Do they load under the web-tree-sitter runtime we will ship?
 *   4. How long does a cold load take (bytes fetched -> parse ready)?
 *
 * D2a already established:
 *   - no npm release of tree-sitter-markdown / tree-sitter-yaml ships a .wasm
 *   - npm `tree-sitter-wasms@0.1.13` ships one but every file carries the
 *     OLD emscripten custom section `linking` instead of `dylink.0`, so
 *     web-tree-sitter 0.27.x rejects them
 * This script tests the remaining candidate: the PREBUILT wasm published in
 * the grammar repositories' GitHub releases.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { gzipSync, brotliCompressSync, constants } from 'node:zlib'
import { Parser, Language } from 'web-tree-sitter'
import { execFileSync } from 'node:child_process'
import path from 'node:path'

await Parser.init()
mkdirSync(path.resolve('out'), { recursive: true })
mkdirSync(path.resolve('vendor'), { recursive: true })

const VENDOR = path.resolve('vendor')

/** download a release asset with gh (already authenticated) */
function fetchAsset(repo, tag, asset, dest) {
  if (existsSync(dest)) return dest
  const json = execFileSync('gh', ['api', `repos/${repo}/releases`], { encoding: 'utf8' })
  const releases = JSON.parse(json)
  const rel = releases.find((r) => r.tag_name === tag)
  if (!rel) throw new Error(`release ${tag} not found in ${repo}`)
  const a = rel.assets.find((x) => x.name === asset)
  if (!a) throw new Error(`asset ${asset} not found in ${repo}@${tag}`)
  const out = path.join(VENDOR, asset)
  const buf = execFileSync(
    'gh',
    ['api', '-H', 'Accept: application/octet-stream', `repos/${repo}/releases/assets/${a.id}`],
    { maxBuffer: 64 * 1024 * 1024 },
  )
  writeFileSync(out, buf)
  return out
}

/** every wasm candidate we know about, with where it comes from */
const CANDIDATES = [
  {
    lang: 'markdown',
    label: 'npm tree-sitter-markdown@0.7.1',
    kind: 'npm',
    bytes: null,
    note: 'ships no wasm, no queries (Rust rewrite)',
  },
  {
    lang: 'yaml',
    label: 'npm tree-sitter-yaml@0.5.0',
    kind: 'npm',
    bytes: null,
    note: 'ships no wasm, no queries (Rust rewrite)',
  },
  {
    lang: 'markdown',
    label: 'github tree-sitter-grammars/tree-sitter-markdown v0.5.4',
    kind: 'release',
    asset: 'tree-sitter-markdown.wasm',
    repo: 'tree-sitter-grammars/tree-sitter-markdown',
    tag: 'v0.5.4',
  },
  {
    lang: 'markdown',
    label: 'github tree-sitter-grammars/tree-sitter-markdown v0.5.4 (inline)',
    kind: 'release',
    asset: 'tree-sitter-markdown_inline.wasm',
    repo: 'tree-sitter-grammars/tree-sitter-markdown',
    tag: 'v0.5.4',
  },
  {
    lang: 'yaml',
    label: 'github tree-sitter-grammars/tree-sitter-yaml v0.7.2',
    kind: 'release',
    asset: 'tree-sitter-yaml.wasm',
    repo: 'tree-sitter-grammars/tree-sitter-yaml',
    tag: 'v0.7.2',
  },
]

const results = []
for (const c of CANDIDATES) {
  const row = { ...c }
  if (c.kind === 'release') {
    try {
      const p = fetchAsset(c.repo, c.tag, c.asset, path.join(VENDOR, c.asset))
      const b = readFileSync(p)
      row.bytes = b.length
      row.gzip = gzipSync(b, { level: 9 }).length
      row.brotli = brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length
      row.path = path.relative(process.cwd(), p)
      // try to load it under the runtime we ship
      const t0 = performance.now()
      try {
        const lang = await Language.load(new Uint8Array(b))
        row.loadMs = +(performance.now() - t0).toFixed(2)
        row.abiVersion = lang.abiVersion
        row.loadable = true
      } catch (e) {
        row.loadable = false
        row.loadError = String(e.message ?? e)
      }
    } catch (e) {
      row.error = String(e.message ?? e)
    }
  }
  results.push(row)
  console.log(
    `${c.lang.padEnd(9)} ${c.label.padEnd(58)} ${
      row.bytes ? `${row.bytes} B (gzip ${row.gzip}, br ${row.brotli})` : row.note ?? ''
    } ${row.loadable === undefined ? '' : row.loadable ? `LOADS abi=${row.abiVersion}` : `FAILS: ${row.loadError}`}`,
  )
}

// ---- the rest of the matrix: npm-shipped grammars that DO have wasm ----
const NPM_GRAMMARS = [
  ['typescript', 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm'],
  ['tsx', 'node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm'],
  ['javascript', 'node_modules/tree-sitter-javascript/tree-sitter-javascript.wasm'],
  ['json', 'node_modules/tree-sitter-json/tree-sitter-json.wasm'],
  ['css', 'node_modules/tree-sitter-css/tree-sitter-css.wasm'],
  ['html', 'node_modules/tree-sitter-html/tree-sitter-html.wasm'],
]

console.log('\n== npm-shipped grammars ==')
const npmRows = []
for (const [lang, rel] of NPM_GRAMMARS) {
  const b = readFileSync(path.resolve(rel))
  const row = {
    lang,
    label: rel,
    bytes: b.length,
    gzip: gzipSync(b, { level: 9 }).length,
    brotli: brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
  }
  const t0 = performance.now()
  try {
    const l = await Language.load(new Uint8Array(b))
    row.loadMs = +(performance.now() - t0).toFixed(2)
    row.abiVersion = l.abiVersion
    row.loadable = true
    row.nodeTypeCount = l.types?.length ?? null
  } catch (e) {
    row.loadable = false
    row.loadError = String(e.message ?? e)
  }
  npmRows.push(row)
  console.log(
    `${lang.padEnd(9)} ${row.bytes} B  gzip ${row.gzip}  br ${row.brotli}  abi ${row.abiVersion ?? '-'}  load ${row.loadMs ?? '-'}ms  nodeTypes ${row.nodeTypeCount ?? '-'}`,
  )
}

writeFileSync(
  path.resolve('out/d2-language-matrix.json'),
  JSON.stringify({ releaseCandidates: results, npmGrammars: npmRows }, null, 2),
)
console.log('\nwrote out/d2-language-matrix.json')
