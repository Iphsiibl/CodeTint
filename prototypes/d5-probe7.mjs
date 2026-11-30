// D5 probe 7 - grammar details needed for the improvement pass.
import { readFileSync } from 'node:fs'
import { Parser, Language, Query } from 'web-tree-sitter'

await Parser.init()
const wasm = readFileSync('node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm')
const lang = await Language.load(new Uint8Array(wasm))
const parser = new Parser()
parser.setLanguage(lang)

const src = [
  'const o = { [node]: newName, plain: 1, "s": 2 };',
  'function f(a: number, {b}: X, ...c: number[]) {}',
  'interface M { [index: string]: number }',
  'function g(x = 1) {}',
  'const u = undefined;',
].join('\n')

const tree = parser.parse(src)
const dump = (n, d = 0) => {
  const fields = []
  for (let i = 0; i < n.childCount; i++) {
    const fn = n.fieldNameForChild ? n.fieldNameForChild(i) : null
    if (fn) fields.push(`${fn}=${n.child(i).type}`)
  }
  console.log('  '.repeat(d) + n.type + (n.isNamed ? '' : ' (anon)') + (fields.length ? ' [' + fields.join(', ') + ']' : '') + (n.childCount === 0 ? `  ${JSON.stringify(n.text)}` : ''))
  for (let i = 0; i < n.childCount; i++) dump(n.child(i), d + 1)
}
dump(tree.rootNode)

console.log('\n--- node-types: computed_property_name / required_parameter ---')
const nt = JSON.parse(readFileSync('node_modules/tree-sitter-typescript/typescript/src/node-types.json', 'utf8'))
for (const t of ['computed_property_name', 'required_parameter', 'object_binding_pattern', 'pair']) {
  const n = nt.find((x) => x.type === t)
  console.log(t, JSON.stringify({ fields: n && n.fields, children: n && n.children && n.children.types }))
}
