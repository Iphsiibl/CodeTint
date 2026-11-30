import { readFileSync } from 'node:fs'
import { Parser, Language } from 'web-tree-sitter'
import path from 'node:path'

await Parser.init()
const parser = new Parser()
const language = await Language.load(new Uint8Array(readFileSync(path.resolve('node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm'))))
parser.setLanguage(language)

const src = `const a = "hi\\n";
const b = \`t\${x}\`;
let c: string = 1;
const d = 'sq';
const e = true;
const f = null;
`
const tree = parser.parse(src)
const walk = (n, d) => {
  console.log(`${'  '.repeat(d)}${n.isNamed ? '' : 'ANON '}${n.type} [${n.startIndex},${n.endIndex}] ${JSON.stringify(src.slice(n.startIndex, n.endIndex))}`)
  for (let i = 0; i < n.childCount; i++) walk(n.child(i), d + 1)
}
walk(tree.rootNode, 0)
