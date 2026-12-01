/**
 * What the TypeScript stack paints, on the same constructs.
 *
 * The JavaScript stack has to agree with the TypeScript one where the two
 * languages have the same construct: `this.foo = 1` is the same code in
 * both, and the reader should see the same role. This prints what the
 * TypeScript stack paints, so a JavaScript rule that would diverge from it
 * is caught.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery } from './lib/rewrite.mjs'
import { effectiveCapture } from './lib/roles.mjs'

const QDIR = path.resolve('queries')

await Parser.init()
const language = await Language.load(
  new Uint8Array(readFileSync('node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm')),
)
const parser = new Parser()
parser.setLanguage(language)

const FILES = [
  'nvim/ecma__highlights.scm',
  'nvim/typescript__highlights.scm',
  'nvim/ecma__locals.scm',
  'nvim/typescript__locals.scm',
]

const AUTHORED = '../src/core/queries/authored/typescript.scm'

const RESTRICTIONS = { type: ['type_identifier', 'predefined_type'], 'type.builtin': ['predefined_type'] }

const source = [...FILES.map((p) => path.join(QDIR, p)), AUTHORED]
  .map((p) => rewriteQuery(readFileSync(p, 'utf8')))
  .join('\n')
const query = new Query(language, source)

const CASES = [
  ['this.foo = 1;', 'foo'],
  ['x.y = function () {};', 'y'],
  ['const o = { m: function () {} };', 'm'],
  ['class A { x = 1; m() {} }', 'x'],
  ['class A { m() {} }', 'm'],
  ['const x = new Object();', 'Object'],
  ['const ONE = 1;', 'ONE'],
  ['import { a } from "m";', 'a'],
  ['export { a };', 'a'],
  ['function f(a) {}', 'a'],
]

for (const [src, token] of CASES) {
  const tree = parser.parse(src)
  const capsByNode = new Map()
  for (const cap of query.captures(tree.rootNode)) {
    if (!capsByNode.has(cap.node.id)) capsByNode.set(cap.node.id, [])
    capsByNode.get(cap.node.id).push(cap.name)
  }
  const visit = (node) => {
    if (node.childCount === 0) {
      if (node.text === token) {
        const names = capsByNode.get(node.id) ?? []
        const win = effectiveCapture(names, node.type, RESTRICTIONS)
        console.log(
          `${JSON.stringify(src)} ${token}: ${node.type} captures=[${names.join(',')}] -> ${win?.role ?? 'unknown'}`,
        )
      }
      return
    }
    for (let i = 0; i < node.childCount; i++) visit(node.child(i))
  }
  visit(tree.rootNode)
}
