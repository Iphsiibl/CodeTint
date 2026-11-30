// Probe: for a set of representative TS snippets, print every identifier-ish
// node with its type, the captures attached to it, and the role the CURRENT
// role model would assign. Used to author the D5 patched query files.
//
// Usage: node d5p5-capture-probe.mjs

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Parser, Language, Query } from 'web-tree-sitter'
import { effectiveCapture } from './lib/roles.mjs'

const RESTRICTIONS = { type: ['type_identifier', 'predefined_type'] }

const SNIPPETS = [
  ['param-name', 'function f(a: number, b: string = "x") {}'],
  ['param-default', 'function g(a: number = other) {}'],
  ['arrow-param', 'const h = (node: Node) => node;'],
  ['undefined', 'const x = undefined;'],
  ['object-builtin', 'const d = [Object].getOwnPropertyDescriptor(C.prototype, "x");'],
  ['overload', 'export function over(a: string): void;\nexport function over(a: number): void;\nexport function over(a: any): void {}'],
  ['interface', 'interface I { a: string; b(): void; [k: string]: T }'],
  ['assign-member', 'script.onload = () => {};'],
  ['assign-ident', 'tick = () => {};'],
  ['new-member', 'const v = new ts.Version(1);'],
  ['nested-type', 'export function f(info: ts.server.PluginCreateInfo): ts.LanguageService {}'],
  ['type-alias-import', 'type P = import("../m.js").BindingProperty;'],
  ['type-query', 'type Q = typeof import("./m.js").test;'],
  ['enum', 'enum E { A = 1 }'],
  ['object-literal', 'const o = { key: 1, fn: () => {} };'],
  ['type-param', 'function tp<T>(x: T): T { return x; }'],
  ['extends', 'class A extends Base {}'],
  ['abstract', 'export abstract class B extends Base {}'],
  ['module', 'declare namespace Intl { }'],
  ['jsx', 'const el = <div className="x">{y}</div>;'],
]

async function main() {
  await Parser.init()
  const wasm = readFileSync(resolve('node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm'))
  const language = await Language.load(new Uint8Array(wasm))
  const parser = new Parser()
  parser.setLanguage(language)

  // community + authored query stack, exactly like d5-oracle's baseline
  const parts = [
    'queries/nvim/ecma__highlights.scm',
    'queries/nvim/typescript__highlights.scm',
    'queries/nvim/ecma__locals.scm',
    'queries/nvim/typescript__locals.scm',
    'queries/authored/typescript.scm',
  ]
  const source = parts.map((p) => readFileSync(resolve(p), 'utf8')).join('\n')
  const query = new Query(language, source)

  for (const [label, code] of SNIPPETS) {
    console.log(`\n===== ${label} :: ${code.replace(/\n/g, '\\n')}`)
    const tree = parser.parse(code)
    const capsByNode = new Map()
    for (const cap of query.captures(tree.rootNode)) {
      const list = capsByNode.get(cap.node.id) ?? []
      list.push(cap.name)
      capsByNode.set(cap.node.id, list)
    }
    const visit = (node) => {
      const names = capsByNode.get(node.id)
      if (names) {
        const eff = effectiveCapture(names, node.type, RESTRICTIONS, 'code')
        const text = code.slice(node.startIndex, node.endIndex)
        console.log(
          `  ${node.type.padEnd(28)} ${JSON.stringify(text).padEnd(28)} caps=${JSON.stringify(names)} role=${eff ? eff.role : 'NONE'} (${eff ? eff.capture : '-'})`,
        )
      }
      for (let i = 0; i < node.childCount; i++) visit(node.child(i))
    }
    visit(tree.rootNode)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
