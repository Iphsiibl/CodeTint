/**
 * D5 probe 2 - the node types we need to author the fix queries.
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

const CASES = {
  undefined: `const a = undefined;`,
  typeParam: `interface Box<T extends Element = Element> { v: T }`,
  propSignature: `interface I { foo: string; bar(): void }`,
  heritage: `class A extends Base implements ts.IFace {}`,
  jsx: `const x = <div className="a" />;`,
  shorthand: `const o = { target };`,
  computed: `const o = { [target]: 1 };`,
  typeLit: `type T = { error: EventListener, rejection: EventListener };`,
  objLitFn: `const o = { onload: () => {} };`,
}

for (const [name, src] of Object.entries(CASES)) {
  const tree = parser.parse(src)
  const types = new Set()
  const leaves = []
  const visit = (n, d) => {
    types.add(n.type)
    if (n.childCount === 0) leaves.push(`${n.type}(${JSON.stringify(n.text)})`)
    for (let i = 0; i < n.childCount; i++) visit(n.child(i), d + 1)
  }
  visit(tree.rootNode, 0)
  console.log(`\n=== ${name}: ${src}`)
  console.log('  types:', [...types].join(', '))
  console.log('  leaves:', leaves.join(' '))
}

// what fields does the grammar expose?
const probe = parser.parse('interface Box<T> { v: T }')
console.log('\n--- node-types.json present? ---')
import { existsSync, readdirSync } from 'node:fs'
const cand = [
  'node_modules/tree-sitter-typescript/src/node-types.json',
  'node_modules/tree-sitter-typescript/tree-sitter-typescript/src/node-types.json',
]
for (const c of cand) console.log(c, existsSync(c))
console.log(readdirSync('node_modules/tree-sitter-typescript'))
