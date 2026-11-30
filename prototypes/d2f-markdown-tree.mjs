/**
 * D2f - why markdown is only 41% coloured.
 *
 * D2e left markdown at 41.38% coloured even with the extended vocabulary, so
 * something structural is missing. This dumps the markdown tree to see which
 * leaves never receive a capture.
 */
import { readFileSync } from 'node:fs'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery } from './lib/rewrite.mjs'
import path from 'node:path'

await Parser.init()

const parser = new Parser()
const language = await Language.load(new Uint8Array(readFileSync(path.resolve('vendor/tree-sitter-markdown.wasm'))))
parser.setLanguage(language)

const src = `# Title

Some **bold** text with \`code\` and a [link](https://example.com).

- item one
- item two
`
const tree = parser.parse(src)
console.log('root:', tree.rootNode.type, 'hasError:', tree.rootNode.hasError)

const source = rewriteQuery(readFileSync(path.join('queries', 'nvim/markdown__highlights.scm'), 'utf8'))
const query = new Query(language, source)
const caps = query.captures(tree.rootNode)
const capNodes = new Set(caps.map((c) => c.node.id))
console.log('captures:', caps.length, caps.map((c) => `${c.name}@${c.node.type}`).join(' '))

const walk = (node, depth) => {
  const isLeaf = node.childCount === 0
  const hasCap = capNodes.has(node.id)
  console.log(
    `${' '.repeat(depth * 2)}${node.type}${node.isNamed ? '' : ' (anon)'} [${node.startIndex},${node.endIndex}]${hasCap ? ' *CAP*' : ''} ${JSON.stringify(node.text.slice(0, 24))}`,
  )
  if (!isLeaf) for (let i = 0; i < node.childCount; i++) walk(node.child(i), depth + 1)
}
walk(tree.rootNode, 0)
