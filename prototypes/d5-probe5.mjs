// d5-probe5.mjs — how do TSX intrinsic vs component tags appear on both sides?
import fs from 'node:fs'
import path from 'node:path'
import { Parser, Language } from 'web-tree-sitter'
import ts from 'typescript'

await Parser.init()
const wasmPath = path.join(process.cwd(), 'node_modules', 'tree-sitter-typescript', 'tree-sitter-tsx.wasm')
const lang = await Language.load(new Uint8Array(fs.readFileSync(wasmPath)))
const parser = new Parser()
parser.setLanguage(lang)

const src = `const a = <div className="x">hi</div>;
const b = <Foo bar={1} />;
const c = <foo.Baz />;
`

const tree = parser.parse(src)
const walk = (n, out = []) => { if (n.childCount === 0) out.push(n); for (let i = 0; i < n.childCount; i++) walk(n.child(i), out); return out }
console.log('--- tree-sitter tsx leaves ---')
for (const l of walk(tree.rootNode)) {
  console.log(`${l.type.padEnd(28)} [${l.startIndex},${l.endIndex}] ${JSON.stringify(src.slice(l.startIndex, l.endIndex))}`)
}

console.log('')
console.log('--- TS AST identifiers + jsx tag names ---')
const sf = ts.createSourceFile('a.tsx', src, ts.ScriptTarget.Latest, true)
const visit = (n) => {
  if (ts.isIdentifier(n)) console.log(`Identifier  [${n.getStart(sf)},${n.getEnd()}] ${JSON.stringify(n.getText(sf))} parent=${ts.SyntaxKind[n.parent.kind]}`)
  n.forEachChild(visit)
}
visit(sf)
