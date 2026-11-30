import fs from 'node:fs'
import path from 'node:path'
import { Parser, Language } from 'web-tree-sitter'
await Parser.init()
const wasmPath = path.join(process.cwd(), 'node_modules', 'tree-sitter-typescript', 'tree-sitter-typescript.wasm')
const lang = await Language.load(new Uint8Array(fs.readFileSync(wasmPath)))
const parser = new Parser(); parser.setLanguage(lang)
const src = `export class A {}
export abstract class B {}
abstract class C {}
export default class D {}
declare class E {}
class F {}
export class G<T> extends H {}
`
const tree = parser.parse(src)
const walk = (n, d = 0) => {
  console.log('  '.repeat(d) + `${n.type} [${n.startIndex},${n.endIndex}] ${JSON.stringify(src.slice(n.startIndex, n.endIndex).slice(0, 40))}`)
  for (let i = 0; i < n.childCount; i++) walk(n.child(i), d + 1)
}
walk(tree.rootNode)
