import { readFileSync } from 'node:fs'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery } from './lib/rewrite.mjs'
import path from 'node:path'

await Parser.init()
const Q = path.resolve('queries')
const read = (p) => readFileSync(path.join(Q, p), 'utf8')
const source = [
  rewriteQuery(read('nvim/ecma__highlights.scm')),
  rewriteQuery(read('nvim/typescript__highlights.scm')),
  rewriteQuery(read('nvim/ecma__locals.scm')),
  rewriteQuery(read('nvim/typescript__locals.scm')),
].join('\n')

const parser = new Parser()
const language = await Language.load(new Uint8Array(readFileSync(path.resolve('node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm'))))
parser.setLanguage(language)
const query = new Query(language, source)

const file = path.resolve('corpus/ts/TypeScript-5.9.2/src/compiler/checker.ts')
const src = readFileSync(file, 'utf8')
const tree = parser.parse(src)

const capIds = new Set(query.captures(tree.rootNode).map((c) => c.node.id))
const counts = new Map()
const named = new Map()
let leaves = 0
const walk = (n) => {
  if (n.childCount === 0) {
    leaves++
    if (!capIds.has(n.id)) {
      const key = n.isNamed ? `NAMED ${n.type}` : `ANON ${JSON.stringify(n.type)}`
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return
  }
  for (let i = 0; i < n.childCount; i++) walk(n.child(i))
}
walk(tree.rootNode)
console.log('leaves', leaves)
for (const [k, v] of [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log('  ', k, v)
