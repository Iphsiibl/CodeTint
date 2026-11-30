/**
 * D4 + D7 — cost of the format-then-parse pipeline, and browser feasibility.
 *
 * D4: how long does it take to (a) format with Prettier standalone,
 *     (b) parse with tree-sitter, (c) do both, and does the order matter?
 * D7: can this ship as a static site on GitHub Pages?
 *     - which Prettier browser plugins exist, and how big are they?
 *     - what does web-tree-sitter do when the server sends the wrong
 *       Content-Type for a .wasm file? (source lines quoted from
 *       node_modules/web-tree-sitter/web-tree-sitter.js)
 *     - what is the total offline payload?
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { gzipSync, brotliCompressSync, constants as zc } from 'node:zlib'
import { Parser, Language } from 'web-tree-sitter'
import * as prettier from 'prettier/standalone'
import babelPlugin from 'prettier/plugins/babel.mjs'
import estreePlugin from 'prettier/plugins/estree.mjs'
import typescriptPlugin from 'prettier/plugins/typescript.mjs'
import postcssPlugin from 'prettier/plugins/postcss.mjs'
import htmlPlugin from 'prettier/plugins/html.mjs'
import markdownPlugin from 'prettier/plugins/markdown.mjs'
import yamlPlugin from 'prettier/plugins/yaml.mjs'
import { wasmPath } from './lib/harness.mjs'

const PLUGINS = {
  babel: babelPlugin,
  estree: estreePlugin,
  typescript: typescriptPlugin,
  postcss: postcssPlugin,
  html: htmlPlugin,
  markdown: markdownPlugin,
  yaml: yamlPlugin,
}

/** Prettier parser -> the plugin that provides it (browser bundles) */
const PARSER_PLUGIN = {
  babel: 'babel',
  'babel-flow': 'babel',
  'babel-ts': 'typescript',
  typescript: 'typescript',
  acorn: 'babel',
  espree: 'babel',
  meriyah: 'babel',
  flow: 'babel',
  json: 'babel',
  json5: 'babel',
  jsonc: 'babel',
  'json-stringify': 'babel',
  css: 'postcss',
  less: 'postcss',
  scss: 'postcss',
  html: 'html',
  vue: 'html',
  angular: 'html',
  markdown: 'markdown',
  mdx: 'markdown',
  yaml: 'yaml',
}

const gz = (b) => gzipSync(b, { level: zc.Z_BEST_COMPRESSION }).length
const br = (b) => brotliCompressSync(b, { params: { [zc.BROTLI_PARAM_QUALITY]: 11 } }).length

// ---------------------------------------------------------------- D4 timing

const CHECKER = 'corpus/ts/TypeScript-5.9.2/src/compiler/checker.ts'
const PROGRAM = 'corpus/ts/TypeScript-5.9.2/src/compiler/program.ts'

/** build a synthetic TS file of roughly `lines` lines */
function syntheticTs(lines) {
  const out = []
  for (let i = 0; i < lines; i++) {
    out.push(`export function fn${i}(a: number, b: string): string {`)
    out.push(`  const x${i} = a + ${i};`)
    out.push(`  if (x${i} > 10) { return b + x${i}; }`)
    out.push(`  return b;`)
    out.push(`}`)
  }
  return out.join('\n')
}

const time = (fn, reps = 1) => {
  const t0 = performance.now()
  let r
  for (let i = 0; i < reps; i++) r = fn()
  return { ms: (performance.now() - t0) / reps, value: r }
}

await Parser.init()
const tsLang = await Language.load(new Uint8Array(readFileSync(wasmPath('typescript'))))
const parser = new Parser()
parser.setLanguage(tsLang)

const samples = {
  checker: readFileSync(CHECKER, 'utf8'),
  program: readFileSync(PROGRAM, 'utf8'),
  synthetic10k: syntheticTs(10000),
  synthetic1k: syntheticTs(1000),
}

const d4 = {}
// Warm-up: the FIRST prettier.format call in a process pays a one-time cost
// (plugin module init, JIT warm-up). Without this, the first sample looks
// 2x slower than the rest and the order comparison is meaningless.
{
  const w = syntheticTs(20)
  await prettier.format(w, { parser: 'typescript', plugins: [PLUGINS.typescript, PLUGINS.estree] })
  parser.parse(w)
}

for (const [name, src] of Object.entries(samples)) {
  const lines = src.split('\n').length
  const bytes = Buffer.byteLength(src, 'utf8')

  // prettier.format is async — measure it with await
  const t0 = performance.now()
  const formatted = await prettier.format(src, {
    parser: 'typescript',
    plugins: [PLUGINS.typescript, PLUGINS.estree],
    semi: false,
    singleQuote: true,
    printWidth: 100,
  })
  const formatMs = performance.now() - t0

  const parse = time(() => parser.parse(src).rootNode)

  const t1 = performance.now()
  const f2 = await prettier.format(src, {
    parser: 'typescript',
    plugins: [PLUGINS.typescript, PLUGINS.estree],
    semi: false,
    singleQuote: true,
    printWidth: 100,
  })
  const p2 = parser.parse(f2).rootNode
  const formatThenParseMs = performance.now() - t1

  const t2 = performance.now()
  const p3 = parser.parse(src).rootNode
  const f3 = await prettier.format(src, {
    parser: 'typescript',
    plugins: [PLUGINS.typescript, PLUGINS.estree],
    semi: false,
    singleQuote: true,
    printWidth: 100,
  })
  const parseThenFormatMs = performance.now() - t2

  d4[name] = {
    bytes,
    lines,
    formatMs: +formatMs.toFixed(2),
    parseMs: +parse.ms.toFixed(2),
    formatThenParseMs: +formatThenParseMs.toFixed(2),
    parseThenFormatMs: +parseThenFormatMs.toFixed(2),
    orderDeltaMs: +(formatThenParseMs - parseThenFormatMs).toFixed(2),
    formattedBytes: Buffer.byteLength(formatted, 'utf8'),
    formatChangedBytes: src === formatted ? 0 : Buffer.byteLength(formatted, 'utf8') - bytes,
  }
  console.log(
    `${name}: ${lines} lines / ${bytes} B  format=${formatMs.toFixed(1)}ms parse=${parse.ms.toFixed(1)}ms  fmt→parse=${formatThenParseMs.toFixed(1)}ms  parse→fmt=${parseThenFormatMs.toFixed(1)}ms`,
  )
}

// ------------------------------------------------- D7 prettier plugin sizes

const PLUGIN_FILES = {
  babel: 'node_modules/prettier/plugins/babel.mjs',
  estree: 'node_modules/prettier/plugins/estree.mjs',
  typescript: 'node_modules/prettier/plugins/typescript.mjs',
  postcss: 'node_modules/prettier/plugins/postcss.mjs',
  html: 'node_modules/prettier/plugins/html.mjs',
  markdown: 'node_modules/prettier/plugins/markdown.mjs',
  yaml: 'node_modules/prettier/plugins/yaml.mjs',
  standalone: 'node_modules/prettier/standalone.mjs',
}

const pluginSizes = {}
for (const [k, f] of Object.entries(PLUGIN_FILES)) {
  const b = readFileSync(f)
  pluginSizes[k] = { raw: b.length, gzip: gz(b), brotli: br(b) }
}

/** which languages can Prettier format in the browser, with which plugin? */
const LANGUAGE_PARSER = {
  javascript: 'babel',
  typescript: 'typescript',
  jsx: 'babel',
  tsx: 'typescript',
  json: 'json',
  css: 'css',
  html: 'html',
  markdown: 'markdown',
  yaml: 'yaml',
}

const formatSupport = {}
const FIXTURES = {
  javascript: 'const a = 1;\nfunction f(x) { return x + a; }\n',
  typescript: 'const a: number = 1;\nfunction f(x: string): string { return x; }\n',
  jsx: 'const A = () => <div className="x">hi</div>;\n',
  tsx: 'const A = (): JSX.Element => <div className="x">hi</div>;\n',
  json: '{"a": 1, "b": [1, 2, 3]}\n',
  css: 'a { color: red; }\n',
  html: '<!doctype html>\n<html><body><p>hi</p></body></html>\n',
  markdown: '# Title\n\nSome **bold** text.\n',
  yaml: 'a: 1\nb:\n  - x\n',
}
for (const [lang, parserName] of Object.entries(LANGUAGE_PARSER)) {
  const plugin = PARSER_PLUGIN[parserName]
  const need = new Set([plugin])
  if (parserName === 'babel') need.add('estree')
  if (parserName === 'typescript') need.add('estree')
  const plugins = [...need].map((n) => PLUGINS[n])
  try {
    const out = await prettier.format(FIXTURES[lang], { parser: parserName, plugins })
    formatSupport[lang] = {
      parser: parserName,
      plugin,
      plugins: [...need],
      ok: true,
      outputBytes: Buffer.byteLength(out, 'utf8'),
    }
  } catch (e) {
    formatSupport[lang] = { parser: parserName, plugin, plugins: [...need], ok: false, error: String(e.message).slice(0, 300) }
  }
  console.log(`prettier browser ${lang}: ${formatSupport[lang].ok ? 'OK' : 'FAIL ' + formatSupport[lang].error}`)
}

// ------------------------------------------------------ D7 wasm + payload

const WASM_FILES = {
  typescript: 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm',
  tsx: 'node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm',
  javascript: 'node_modules/tree-sitter-javascript/tree-sitter-javascript.wasm',
  json: 'node_modules/tree-sitter-json/tree-sitter-json.wasm',
  css: 'node_modules/tree-sitter-css/tree-sitter-css.wasm',
  html: 'node_modules/tree-sitter-html/tree-sitter-html.wasm',
  'markdown(block)': 'vendor/tree-sitter-markdown.wasm',
  'markdown(inline)': 'vendor/tree-sitter-markdown_inline.wasm',
  yaml: 'vendor/tree-sitter-yaml.wasm',
}
const wasmSizes = {}
for (const [k, f] of Object.entries(WASM_FILES)) {
  const b = readFileSync(f)
  wasmSizes[k] = { raw: b.length, gzip: gz(b), brotli: br(b) }
}

const WTS = 'node_modules/web-tree-sitter/web-tree-sitter.js'
const WTS_WASM = 'node_modules/web-tree-sitter/web-tree-sitter.wasm'
const wtsJs = readFileSync(WTS)
const wtsWasm = readFileSync(WTS_WASM)

// ---------------------------------------------------------------- the report

const totalWasmGzip = Object.values(wasmSizes).reduce((a, s) => a + s.gzip, 0)
const totalWasmBrotli = Object.values(wasmSizes).reduce((a, s) => a + s.brotli, 0)
const pluginBytes = {
  standaloneGzip: pluginSizes.standalone.gzip,
  allPluginsGzip: Object.entries(pluginSizes)
    .filter(([k]) => k !== 'standalone')
    .reduce((a, [, s]) => a + s.gzip, 0),
}

const result = {
  generated: new Date().toISOString(),
  d4,
  d7: {
    prettierPluginSizes: pluginSizes,
    prettierFormatSupport: formatSupport,
    wasmSizes,
    webTreeSitter: {
      js: { raw: wtsJs.length, gzip: gz(wtsJs), brotli: br(wtsJs) },
      wasm: { raw: wtsWasm.length, gzip: gz(wtsWasm), brotli: br(wtsWasm) },
    },
    payload: {
      allWasmGzip: totalWasmGzip,
      allWasmBrotli: totalWasmBrotli,
      maxSingleWasmGzip: Math.max(...Object.values(wasmSizes).map((s) => s.gzip)),
      ...pluginBytes,
    },
    contentTypeHandling: {
      source: 'node_modules/web-tree-sitter/web-tree-sitter.js:1493-1519',
      behaviour:
        'Language.load(input) with a URL does fetch(input) then WebAssembly.compileStreaming(response); if streaming compile throws it logs "wasm streaming compile failed:" + "falling back to ArrayBuffer instantiation" and retries with retryResp.arrayBuffer(). A wrong Content-Type therefore degrades to a working (slower) ArrayBuffer path instead of failing.',
      relevantLines: [
        '1501:  const response = await fetch(input);',
        '1509:      const retryResp = response.clone();',
        '1510:        binary2 = await WebAssembly.compileStreaming(response);',
        '1511:      } catch (reason) {',
        '1512:        console.error("wasm streaming compile failed:", reason);',
        '1513:        console.error("falling back to ArrayBuffer instantiation");',
        '1514:        binary2 = new Uint8Array(await retryResp.arrayBuffer());',
      ],
    },
  },
}

mkdirSync(path.resolve('out'), { recursive: true })
writeFileSync(path.resolve('out/d4-d7-costs.json'), JSON.stringify(result, null, 2))
console.log('\nwrote out/d4-d7-costs.json')
console.log('all wasm gzip total:', totalWasmGzip, 'brotli total:', totalWasmBrotli)
console.log('web-tree-sitter js gzip:', gz(wtsJs), 'wasm gzip:', gz(wtsWasm))
console.log('prettier standalone gzip:', pluginSizes.standalone.gzip, 'all plugins gzip:', pluginBytes.allPluginsGzip)
