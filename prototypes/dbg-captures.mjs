import { readFileSync } from 'node:fs'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery } from './lib/rewrite.mjs'
import path from 'node:path'

await Parser.init()
const Q = path.resolve('queries')
const read = (p) => readFileSync(path.join(Q, p), 'utf8')
const parts = [
  ['nvim/ecma__highlights.scm', 'highlights'],
  ['nvim/typescript__highlights.scm', 'highlights'],
  ['nvim/ecma__locals.scm', 'locals'],
  ['nvim/typescript__locals.scm', 'locals'],
  ['tags', 'tags'],
  ['authored/typescript.scm', 'authored'],
]
const srcParts = parts.map(([p]) => (p === 'tags'
  ? readFileSync(path.resolve('node_modules/tree-sitter-typescript/queries/tags.scm'), 'utf8')
  : read(p)))
const source = srcParts.map(rewriteQuery).join('\n')

const parser = new Parser()
const language = await Language.load(new Uint8Array(readFileSync(path.resolve('node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm'))))
parser.setLanguage(language)
const q = new Query(language, source)

const file = path.resolve('corpus/ts/TypeScript-5.9.2/src/compiler/checker.ts')
const src = readFileSync(file, 'utf8')
const tree = parser.parse(src)

const caps = q.captures(tree.rootNode)
console.log('total captures:', caps.length)
const byName = new Map()
for (const c of caps) byName.set(c.name, (byName.get(c.name) ?? 0) + 1)
console.log('capture names:', [...byName.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n}:${c}`).join(' '))

// check node id equality between a leaf walk and capture nodes
const leaves = []
const collect = (n) => { if (n.childCount === 0) { leaves.push(n); return } for (let i = 0; i < n.childCount; i++) collect(n.child(i)) }
collect(tree.rootNode)
console.log('leaves:', leaves.length, 'first leaf id', leaves[0].id, 'type', leaves[0].type)
const capNodes = caps.slice(0, 5)
for (const c of capNodes) console.log(' cap', c.name, 'node.id', c.node.id, 'type', c.node.type, 'start', c.node.startIndex)

// find a function_declaration
const fns = tree.rootNode.descendantsOfType('function_declaration')
console.log('function_declaration count:', fns.length)
if (fns.length) {
  const fn = fns[0]
  const name = fn.childForFieldName('name')
  console.log('fn name node:', name?.type, 'id', name?.id, 'text', name?.text.slice(0, 40))
  const matching = caps.filter((c) => c.node.id === name?.id)
  console.log('captures on that node:', matching.map((c) => c.name))
  // compare by identity instead of id
  const matching2 = caps.filter((c) => c.node.startIndex === name?.startIndex && c.node.endIndex === name?.endIndex)
  console.log('captures on that node (by range):', matching2.map((c) => c.name))
}
