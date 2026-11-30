import { readFileSync } from 'node:fs'
import { Parser, Language } from 'web-tree-sitter'
import { wasmPath } from './lib/harness.mjs'

const wasm = wasmPath('typescript')
await Parser.init()
const lang = await Language.load(new Uint8Array(readFileSync(wasm)))
const parser = new Parser()
parser.setLanguage(lang)

const src = `
type A = import('./x').Y
type B = ReturnType<typeof import('./assert').test>
type C = ts.server.PluginCreateInfo
type D = ts.server.Sub<T>
function e(...props: T) {}
const f = (...args: string[]) => args
type G = { [k: string]: number }
`
const tree = parser.parse(src)
function walk(node, depth = 0) {
  const field = ''
  console.log(`${' '.repeat(depth * 2)}${node.type}${node.isNamed ? '' : ' (anon)'} [${node.startIndex},${node.endIndex}] ${JSON.stringify(node.text.slice(0, 40))}`)
  for (let i = 0; i < node.childCount; i++) walk(node.child(i), depth + 1)
}
walk(tree.rootNode)
