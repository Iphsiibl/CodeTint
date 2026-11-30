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
].join('\n')

const parser = new Parser()
const language = await Language.load(new Uint8Array(readFileSync(path.resolve('node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm'))))
parser.setLanguage(language)
const query = new Query(language, source)

const src = `function f(a, b) { return a + b; }\nconst x = { y: 1 };\n`
const tree = parser.parse(src)

const caps = query.captures(tree.rootNode)
console.log('captures:', caps.length)
const seen = new Map()
for (const c of caps) {
  const k = `${c.name}|${c.node.type}|${c.node.startIndex}`
  seen.set(k, (seen.get(k) ?? 0) + 1)
}
for (const [k, v] of seen) console.log(' ', k, 'x' + v)

// enumerate leaves and see which ids appear in the capture set
const capIds = new Set(caps.map((c) => c.node.id))
const capById = new Map()
for (const c of caps) {
  if (!capById.has(c.node.id)) capById.set(c.node.id, [])
  capById.get(c.node.id).push(`${c.name}(${c.node.type})`)
}
const walk = (n, depth) => {
  const hits = capById.get(n.id)
  if (hits) console.log(`${'  '.repeat(depth)}${n.type} id=${n.id} [${n.startIndex},${n.endIndex}] -> ${hits.join(',')}`)
  for (let i = 0; i < n.childCount; i++) walk(n.child(i), depth + 1)
}
walk(tree.rootNode, 0)
