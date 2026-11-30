// D5 probe 8 - object binding pattern with a computed key.
import { readFileSync } from 'node:fs'
import { Parser, Language } from 'web-tree-sitter'

await Parser.init()
const wasm = readFileSync('node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm')
const lang = await Language.load(new Uint8Array(wasm))
const parser = new Parser()
parser.setLanguage(lang)

const src = 'const { introducesError, [node]: exprName } = resolver.x;'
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
