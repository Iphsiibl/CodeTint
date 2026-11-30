/**
 * D5 improvement pass - probe #4.
 *
 * Prints the tree-sitter tree (with FIELD names) for the snippets whose
 * capture behaviour the D5 oracle study flagged as a disagreement class.
 * The output is the input to the authored query files.
 */
import { readFileSync } from 'node:fs'
import { Parser, Language } from 'web-tree-sitter'

await Parser.init()

const WASM = 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm'
const language = await Language.load(new Uint8Array(readFileSync(WASM)))
const parser = new Parser()
parser.setLanguage(language)

const SNIPPETS = [
  ['undefined-as-argument', 'foo(undefined)'],
  ['undefined-in-ts', 'const x = undefined as unknown'],
  ['builtin-value', 'Object.keys(x)'],
  ['function-signature', 'export function over(a: string): void;'],
  ['function-declaration', 'export function over(a: string): void { }'],
  ['param-default', 'function f(a: number, b: number = other) { }'],
  ['param-plain', 'function f(a: number) { }'],
  ['assignment-member-fn', 'script.onload = () => {}'],
  ['assignment-identifier-fn', 'tick = () => {}'],
  ['new-member', 'const v = new ts.Version(1)'],
  ['qualified-type', 'let v: ts.server.PluginCreateInfo'],
  ['import-type-qualifier', 'type V = import("mod").BindingProperty'],
  ['typeof-import', 'type V = typeof import("mod").test'],
  ['interface-property', 'interface I { a: string; b(): void }'],
  ['enum-member', 'enum E { A = 1 }'],
  ['object-literal-key', 'const o = { key: 1, fn: () => {} }'],
  ['type-parameter', 'function f<T>(x: T): T { return x }'],
  ['class-extends', 'class A extends Base { }'],
  ['abstract-class', 'abstract class A extends B { }'],
  ['module-decl', 'declare module "mod" { }'],
  ['index-signature', 'interface I { [index: string]: T }'],
  ['jsx-like', 'const a = <Foo bar={1} />'],
]

function dump(node, depth = 0, field = null) {
  const pad = '  '.repeat(depth)
  const f = field ? `${field}: ` : ''
  const label = node.isNamed ? node.type : JSON.stringify(node.text)
  console.log(`${pad}${f}${label}  [${node.startIndex},${node.endIndex}]`)
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i)
    dump(child, depth + 1, node.fieldNameForChild(i))
  }
}

for (const [name, src] of SNIPPETS) {
  console.log(`\n===== ${name} :: ${src}`)
  const tree = parser.parse(src)
  dump(tree.rootNode)
}
