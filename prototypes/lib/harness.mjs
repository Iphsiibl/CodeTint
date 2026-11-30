import { readFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { gzipSync, brotliCompressSync, constants } from 'node:zlib'
import path from 'node:path'

const require = createRequire(import.meta.url)
export const NM = path.resolve('node_modules')

/** language id -> npm package that ships the prebuilt wasm + tree-sitter queries */
export const GRAMMARS = {
  typescript: { pkg: 'tree-sitter-typescript', wasm: 'tree-sitter-typescript.wasm' },
  tsx: { pkg: 'tree-sitter-typescript', wasm: 'tree-sitter-tsx.wasm' },
  javascript: { pkg: 'tree-sitter-javascript', wasm: 'tree-sitter-javascript.wasm' },
  json: { pkg: 'tree-sitter-json', wasm: 'tree-sitter-json.wasm' },
  css: { pkg: 'tree-sitter-css', wasm: 'tree-sitter-css.wasm' },
  html: { pkg: 'tree-sitter-html', wasm: 'tree-sitter-html.wasm' },
  markdown: { pkg: 'tree-sitter-markdown', wasm: 'tree-sitter-markdown.wasm' },
  yaml: { pkg: 'tree-sitter-yaml', wasm: 'tree-sitter-yaml.wasm' },
}

export function pkgDir(lang) {
  const g = GRAMMARS[lang]
  return path.join(NM, g.pkg)
}

export function wasmPath(lang) {
  const g = GRAMMARS[lang]
  return path.join(NM, g.pkg, g.wasm)
}

export function hasWasm(lang) {
  return existsSync(wasmPath(lang))
}

export function wasmBytes(lang) {
  const p = wasmPath(lang)
  if (!existsSync(p)) return null
  return readFileSync(p)
}

export function compressedSizes(lang) {
  const b = wasmBytes(lang)
  if (!b) return null
  return {
    raw: b.length,
    gzip: gzipSync(b, { level: 9 }).length,
    brotli: brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
  }
}

/** list every tree-sitter query file shipped by the grammar package */
export function queryFiles(lang) {
  const dir = path.join(pkgDir(lang), 'queries')
  if (!existsSync(dir)) return []
  const { readdirSync } = require('node:fs')
  return readdirSync(dir).filter((f) => f.endsWith('.scm')).map((f) => ({
    name: f,
    bytes: readFileSync(path.join(dir, f)).length,
    source: readFileSync(path.join(dir, f), 'utf8'),
  }))
}

/** every capture name defined in a query source, plus the node types it can match */
export function captureInventory(source) {
  const names = new Set()
  const nodeTypes = new Set()
  for (const m of source.matchAll(/@([A-Za-z_][\w.]*)/g)) names.add(m[1])
  for (const m of source.matchAll(/\(([a-z_][\w.]*)\s/g)) nodeTypes.add(m[1])
  return { names: [...names].sort(), nodeTypes: [...nodeTypes].sort() }
}

export function nodeTypesJson(lang) {
  const dirs = ['', 'typescript/', 'tsx/']
  for (const d of dirs) {
    const p = path.join(pkgDir(lang), d, 'src', 'node-types.json')
    if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8'))
  }
  return null
}

/** every .ts/.tsx file under a directory, filtered to plausible source */
export function walk(dir, exts, out = []) {
  if (!existsSync(dir)) return out
  const { readdirSync, statSync } = require('node:fs')
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) walk(full, exts, out)
    else if (exts.some((x) => e.name.endsWith(x))) out.push(full)
  }
  return out
}
