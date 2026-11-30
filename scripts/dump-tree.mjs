/**
 * Dump the syntax tree of a TypeScript snippet.
 *
 * The role model keys on the tree's shape - which node sits under which
 * parent - so when a role comes out wrong, the tree says why. This prints the
 * tree with the field names that matter, which is how the enum-member rule
 * was found: an enum member without a value is not an `enum_assignment`, it is
 * a `property_identifier` straight inside the `enum_body`.
 *
 *   node scripts/dump-tree.mjs            the samples below
 *   node scripts/dump-tree.mjs "enum E { A }"   one snippet
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Language, Parser } from 'web-tree-sitter'

const SAMPLES = [
  'enum Xi { Omicron }',
  'enum Xi { Omicron = 1 }',
  'export const zeta = 1',
  'export { zeta }',
  "import { epsilon } from 'mod'",
]

const FIELDS = [
  'name',
  'value',
  'pattern',
  'key',
  'source',
  'left',
  'right',
  'declaration',
  'operator',
  'object',
  'body',
  'parameter',
  'kind',
  'condition',
  'consequence',
  'alternative',
]

await Parser.init()
const wasm = readFileSync(
  resolve('node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm'),
)
const language = await Language.load(new Uint8Array(wasm))
const parser = new Parser()
parser.setLanguage(language)

function dump(node, depth = 0) {
  const fields = []
  for (const field of FIELDS) {
    const child = node.childForFieldName?.(field)
    if (child) fields.push(`${field}=${child.type}`)
  }
  const indent = '  '.repeat(depth)
  console.log(`${indent}${node.type} [${node.startIndex},${node.endIndex}] ${fields.join(' ')}`)
  for (let index = 0; index < node.childCount; index += 1) dump(node.child(index), depth + 1)
}

const snippets = process.argv.slice(2)
for (const source of snippets.length > 0 ? snippets : SAMPLES) {
  console.log(`=== ${source}`)
  const tree = parser.parse(source)
  if (tree === null) {
    console.log('the source did not parse')
    continue
  }
  dump(tree.rootNode)
}
