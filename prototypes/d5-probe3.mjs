import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery } from './lib/rewrite.mjs'
import { effectiveCapture } from './lib/roles.mjs'

await Parser.init()
const p = new Parser()
const lang = await Language.load(new Uint8Array(readFileSync(path.resolve('node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm'))))
p.setLanguage(lang)

const parts = [
  'nvim/ecma__highlights.scm',
  'nvim/typescript__highlights.scm',
  'nvim/ecma__locals.scm',
  'nvim/typescript__locals.scm',
  'authored/typescript.scm',
]
const source = parts.map((f) => rewriteQuery(readFileSync(path.join('queries', f), 'utf8'))).join('\n')
const q = new Query(lang, source)

const src = `
const f = (bind): void => {};
const g = (node: Node) => {};
function makeDefaultProxy(info: ts.server.PluginCreateInfo): ts.LanguageService { return null! }
const v = new ts.Version(process.versions.node);
const w = new Foo();
const { a, b } = obj;
const [c, d] = arr;
`
const tree = p.parse(src)
const caps = new Map()
for (const c of q.captures(tree.rootNode)) {
  if (!caps.has(c.node.id)) caps.set(c.node.id, [])
  caps.get(c.node.id).push(c.name)
}
function walk(node, d = 0) {
  const pad = ' '.repeat(d * 2)
  if (node.childCount === 0) {
    const names = caps.get(node.id) ?? []
    const eff = effectiveCapture(names, node.type, { type: ['type_identifier', 'predefined_type'] }, 'code')
    console.log(`${pad}${node.type.padEnd(30)} ${JSON.stringify(node.text).padEnd(18)} caps=[${names.join(',')}] -> ${eff ? eff.role + ' @' + eff.capture : 'none'}`)
    return
  }
  console.log(`${pad}${node.type}`)
  for (let i = 0; i < node.childCount; i++) walk(node.child(i), d + 1)
}
walk(tree.rootNode)
