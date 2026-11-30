// Probe: the remaining grammar facts the D5 authored query files need.
//
// Usage: node d5p6-facts.mjs

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Parser, Language } from 'web-tree-sitter'

const SNIPPETS = [
  ['undefined-type-alias', 'type A = undefined;'],
  ['undefined-annotation', 'const x: undefined = 1;'],
  ['undefined-param-type', 'function f(a: undefined) {}'],
  ['undefined-value', 'const y = undefined;'],
  ['null-value', 'const n = null;'],
  ['tuple-named', 'type T = [specifier: string, mode: number];'],
  ['index-signature', 'interface I { [index: string]: T }'],
  ['namespace-decl', 'declare namespace Intl { }'],
  ['module-decl', 'declare module "mod" { }'],
  ['extends-member', 'class F extends ts.server.Session { }'],
  ['implements', 'class G implements ts.IFace { }'],
  ['param-default', 'function g(a: number = other) {}'],
  ['param-rest', 'function h({ a, ...props }: Opts) {}'],
  ['param-rest-var', 'const { a, ...props } = opts;'],
  ['assign-member', 'script.onload = () => {};'],
  ['assign-ident', 'tick = () => {};'],
  ['new-member', 'const v = new ts.Version(1);'],
  ['property-signature', 'interface I { a: string }'],
  ['object-literal', 'const o = { key: 1, fn: () => {} };'],
  ['shorthand', 'const p = { a };'],
  ['enum-member', 'enum E { A = 1 }'],
  ['abstract-class', 'export abstract class B extends Base {}'],
  ['jsx-opening', 'const el = <div className="x">{y}</div>;'],
]

function dump(node, src, depth = 0, field = null) {
  const label = field ? `${field}: ` : ''
  const text = src.slice(node.startIndex, node.endIndex)
  const shown = text.length > 40 ? text.slice(0, 40) + '…' : text
  console.log(`${'  '.repeat(depth)}${label}${node.type}  ${JSON.stringify(shown)}`)
  for (let i = 0; i < node.childCount; i++) {
    dump(node.child(i), src, depth + 1, node.fieldNameForChild(i))
  }
}

async function main() {
  await Parser.init()
  const langs = [
    ['ts', 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm'],
    ['tsx', 'node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm'],
  ]
  for (const [label, wasmPath] of langs) {
    const language = await Language.load(new Uint8Array(readFileSync(resolve(wasmPath))))
    const parser = new Parser()
    parser.setLanguage(language)
    console.log(`\n############ ${label}`)
    for (const [name, code] of SNIPPETS) {
      if (label === 'ts' && name === 'jsx-opening') continue
      console.log(`\n===== ${name} :: ${code.replace(/\n/g, '\\n')}`)
      const tree = parser.parse(code)
      dump(tree.rootNode, code)
    }
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
