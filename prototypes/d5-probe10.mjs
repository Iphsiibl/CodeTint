import { readFileSync } from 'node:fs'
import { Parser, Language, Query } from 'web-tree-sitter'
import { wasmPath } from './lib/harness.mjs'
import { rewriteQuery } from './lib/rewrite.mjs'
import { effectiveCapture } from './lib/roles.mjs'
import path from 'node:path'

await Parser.init()
const parser = new Parser()
const language = await Language.load(new Uint8Array(readFileSync(wasmPath('typescript'))))
parser.setLanguage(language)

const parts = [
  'nvim/ecma__highlights.scm',
  'nvim/typescript__highlights.scm',
  'nvim/ecma__locals.scm',
  'nvim/typescript__locals.scm',
  'authored/d5-authored-typescript.scm',
]
const source = parts.map((p) => rewriteQuery(readFileSync(path.join('queries', p), 'utf8'))).join('\n')
const query = new Query(language, source)

const src = `enum E { A, B = 1, C = 'x' }\n`
const tree = parser.parse(src)
const caps = query.captures(tree.rootNode)
for (const c of caps) {
  console.log(c.node.type, c.node.text, '=>', c.name, '| effective:', effectiveCapture([c.name], c.node.type, { type: ['type_identifier', 'predefined_type'] }))
}
// show all captures grouped per node
const byNode = new Map()
for (const c of caps) {
  if (!byNode.has(c.node.id)) byNode.set(c.node.id, { node: c.node, names: [] })
  byNode.get(c.node.id).names.push(c.name)
}
for (const { node, names } of byNode.values()) {
  console.log(node.type, JSON.stringify(node.text), names, '->', effectiveCapture(names, node.type, { type: ['type_identifier', 'predefined_type'] }))
}
