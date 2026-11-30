/**
 * D2a - probe candidate prebuilt wasm sources for markdown / yaml.
 *
 * Question: can we ship a markdown and a yaml grammar to the browser WITHOUT
 * an emscripten toolchain? Candidates:
 *   A. tree-sitter-wasms@0.1.13 (npm, ships yaml + ts + tsx + json + html + css + js)
 *   B. tree-sitter-{markdown,yaml} npm packages (no wasm - already measured in D1)
 *   C. @tree-sitter-grammars/tree-sitter-markdown (queries only, no wasm - already measured in D1)
 *
 * We check: does the wasm load under web-tree-sitter 0.27.2 (ABI window), what is
 * the compressed payload size, and does it parse real input.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs'
import { gzipSync, brotliCompressSync, constants } from 'node:zlib'
import path from 'node:path'
import { Parser, Language } from 'web-tree-sitter'

await Parser.init()
mkdirSync(path.resolve('out'), { recursive: true })

const report = {
  runtime: { abiWindow: [13, 15] },
  candidates: [],
}

function payload(file) {
  const raw = readFileSync(file)
  return {
    rawBytes: raw.length,
    gzipBytes: gzipSync(raw, { level: 9 }).length,
    brotliBytes: brotliCompressSync(raw, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length },
    }).length,
  }
}

const FIXTURES = {
  yaml: 'a: 1\nb:\n  - x\n  - y\n',
  markdown: '# Title\n\nSome *text* and `code`.\n\n```js\nconst a = 1\n```\n',
}

const CANDIDATES = [
  { id: 'tree-sitter-wasms/yaml', file: 'package/out/tree-sitter-yaml.wasm', lang: 'yaml' },
  { id: 'tree-sitter-wasms/typescript', file: 'package/out/tree-sitter-typescript.wasm', lang: 'typescript' },
  { id: 'tree-sitter-wasms/tsx', file: 'package/out/tree-sitter-tsx.wasm', lang: 'tsx' },
  { id: 'tree-sitter-wasms/json', file: 'package/out/tree-sitter-json.wasm', lang: 'json' },
  { id: 'tree-sitter-wasms/html', file: 'package/out/tree-sitter-html.wasm', lang: 'html' },
  { id: 'tree-sitter-wasms/css', file: 'package/out/tree-sitter-css.wasm', lang: 'css' },
  { id: 'tree-sitter-wasms/javascript', file: 'package/out/tree-sitter-javascript.wasm', lang: 'javascript' },
]

for (const c of CANDIDATES) {
  const entry = { id: c.id, file: c.file, lang: c.lang }
  if (!existsSync(c.file)) {
    entry.status = 'missing-file'
    report.candidates.push(entry)
    continue
  }
  entry.payload = payload(c.file)
  try {
    const lang = await Language.load(readFileSync(c.file))
    entry.status = 'loaded'
    entry.abiVersion = lang.abiVersion
    entry.abiOk = lang.abiVersion >= 13 && lang.abiVersion <= 15
    entry.nodeTypeCount = lang.types?.length ?? null
    const parser = new Parser()
    parser.setLanguage(lang)
    const fixture = FIXTURES[c.lang] ?? 'const a = 1\n'
    const tree = parser.parse(fixture)
    entry.parseOk = !tree.rootNode.hasError
    entry.rootType = tree.rootNode.type
    entry.errorNodeCount = countErrors(tree.rootNode)
  } catch (e) {
    entry.status = 'load-failed'
    entry.error = String(e?.message ?? e).slice(0, 300)
  }
  report.candidates.push(entry)
  console.log(c.id.padEnd(34), entry.status, entry.abiVersion ?? '', 'abiOk=' + (entry.abiOk ?? '-'), JSON.stringify(entry.payload ?? {}), entry.error ?? '')
}

function countErrors(node) {
  let n = 0
  if (node.type === 'ERROR' || node.isMissing) n++
  for (let i = 0; i < node.childCount; i++) n += countErrors(node.child(i))
  return n
}

writeFileSync(path.resolve('out/d2a-wasms-probe.json'), JSON.stringify(report, null, 2))
console.log('\nwrote out/d2a-wasms-probe.json')
