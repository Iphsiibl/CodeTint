/**
 * D5 probe - verify the API facts this study depends on.
 * Temporary scaffolding; superseded by d5-oracle.mjs.
 */
import { readFileSync } from 'node:fs'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery } from './lib/rewrite.mjs'
import { paintTree, effectiveCapture } from './lib/roles.mjs'
import path from 'node:path'
import ts from 'typescript'

await Parser.init()

const source = `
import { foo as bar } from "./mod";
export { bar };
export default class Klass extends Base implements IFoo {
  prop: Foo = new Foo();
  method(a: Bar, b?: Baz): Qux { return a.b(); }
  get acc() { return 1 }
}
const f = (x: T): U => x;
const g = function named() {};
type Alias = Record<string, number>;
interface I { m(p: string): void; q?: number }
enum E { A, B = 2 }
@dec
class C { #priv = 1; static s = 2; }
namespace NS { export const z = 1 }
declare module "m" { }
const el = <Foo prop={1} />;
label: for (const k of ks) { break label; }
type Q = typeof someVal;
import eq = require("x");
`

// ---------- tree-sitter side ----------
const parser = new Parser()
const language = await Language.load(
  new Uint8Array(readFileSync(path.resolve('node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm'))),
)
parser.setLanguage(language)

const QDIR = path.resolve('queries')
const parts = [
  'nvim/ecma__highlights.scm',
  'nvim/typescript__highlights.scm',
  'nvim/jsx__highlights.scm',
  'nvim/ecma__locals.scm',
  'nvim/typescript__locals.scm',
  'authored/typescript.scm',
]
const qsrc = parts.map((p) => rewriteQuery(readFileSync(path.join(QDIR, p), 'utf8'))).join('\n')
const query = new Query(language, qsrc)

const tree = parser.parse(source)
const capsByNode = new Map()
for (const cap of query.captures(tree.rootNode)) {
  if (!capsByNode.has(cap.node.id)) capsByNode.set(cap.node.id, [])
  capsByNode.get(cap.node.id).push(cap.name)
}
const painted = paintTree(tree.rootNode, capsByNode, { restrictions: { type: ['type_identifier', 'predefined_type'] } })

const IDENT_TYPES = new Set([
  'identifier',
  'type_identifier',
  'property_identifier',
  'shorthand_property_identifier',
  'shorthand_property_identifier_pattern',
  'private_property_identifier',
  'statement_identifier',
  'nested_identifier',
  'nested_type_identifier',
])

const leaves = []
const walkLeaves = (node) => {
  if (node.childCount === 0) { leaves.push(node); return }
  for (let i = 0; i < node.childCount; i++) walkLeaves(node.child(i))
}
walkLeaves(tree.rootNode)

console.log('--- tree-sitter identifier leaves ---')
for (const leaf of leaves) {
  if (!IDENT_TYPES.has(leaf.type)) continue
  const role = painted.leafRole.get(leaf.id)
  const caps = capsByNode.get(leaf.id) ?? []
  console.log(
    `${String(leaf.startIndex).padStart(4)}-${String(leaf.endIndex).padEnd(4)} ${leaf.type.padEnd(34)} role=${String(role).padEnd(14)} text=${JSON.stringify(leaf.text)} caps=[${caps.join(',')}]`,
  )
}

// verify node.id stability
const n0 = tree.rootNode.child(0)
console.log('id stability:', n0.id, tree.rootNode.child(0).id, n0.id === tree.rootNode.child(0).id)

// ---------- TS side ----------
const sf = ts.createSourceFile('t.tsx', source, ts.ScriptTarget.Latest, true)
console.log('\n--- TS identifiers ---')
const visit = (node) => {
  if (ts.isIdentifier(node)) {
    console.log(
      `${String(node.getStart(sf)).padStart(4)}-${String(node.getStart(sf) + node.getWidth(sf)).padEnd(4)} ${ts.SyntaxKind[node.parent.kind].padEnd(30)} text=${JSON.stringify(node.getText(sf))}`,
    )
  }
  ts.forEachChild(node, visit)
}
visit(sf)
console.log('ts version', ts.version)
