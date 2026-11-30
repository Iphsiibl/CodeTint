/**
 * D5 probe - what node type is `undefined` in the TS grammar, and what
 * capture wins on it?
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery } from './lib/rewrite.mjs'

await Parser.init()

const wasm = 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm'
const lang = await Language.load(new Uint8Array(readFileSync(wasm)))
const parser = new Parser()
parser.setLanguage(lang)

const src = `const a = undefined;
const b = null;
const c = void 0;
let d: string | undefined;
class E { p = undefined; }
interface F { g?: undefined }
`

const QDIR = path.resolve('queries')
const parts = [
  'nvim/ecma__highlights.scm',
  'nvim/typescript__highlights.scm',
  'nvim/ecma__locals.scm',
  'nvim/typescript__locals.scm',
  'authored/typescript.scm',
]
const source = parts.map((p) => rewriteQuery(readFileSync(path.join(QDIR, p), 'utf8'))).join('\n')
const q = new Query(lang, source)

const tree = parser.parse(src)
const byNode = new Map()
for (const cap of q.captures(tree.rootNode)) {
  if (!byNode.has(cap.node.id)) byNode.set(cap.node.id, [])
  byNode.get(cap.node.id).push(cap.name)
}

const visit = (node) => {
  if (node.childCount === 0) {
    const text = node.text
    if (text === 'undefined' || text === 'null' || text === 'void') {
      console.log(
        `leaf ${JSON.stringify(text).padEnd(12)} type=${node.type.padEnd(14)} captures=${JSON.stringify(byNode.get(node.id) ?? [])}`,
      )
    }
    return
  }
  for (let i = 0; i < node.childCount; i++) visit(node.child(i))
}
visit(tree.rootNode)

// what node types exist that look like undefined?
const types = new Set()
const collect = (n) => {
  types.add(n.type)
  for (let i = 0; i < n.childCount; i++) collect(n.child(i))
}
collect(tree.rootNode)
console.log('\nnode types containing "undef":', [...types].filter((t) => /undef/i.test(t)))
console.log('node types containing "null":', [...types].filter((t) => /null/i.test(t)))
