/**
 * D2g - can the markdown inline grammar be reached?
 *
 * D2f showed that inside a markdown document the `inline` node exposes only
 * anonymous tokens. The Rust rewrite of tree-sitter-markdown split the
 * grammar in two: `tree-sitter-markdown` (blocks) and
 * `tree-sitter-markdown-inline` (inline content). The community queries were
 * written against the OLD single-grammar layout, which is why markdown only
 * reached 41% coloured.
 *
 * This checks:
 *   1. the node types each wasm actually exposes
 *   2. whether the inline wasm can be loaded and queried on its own
 *   3. whether an OLDER markdown wasm (pre-split) is available
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery } from './lib/rewrite.mjs'
import path from 'node:path'

await Parser.init()
mkdirSync(path.resolve('out'), { recursive: true })

const out = {}

/** load the node types of a wasm */
async function typesOf(wasmPath) {
  const language = await Language.load(new Uint8Array(readFileSync(path.resolve(wasmPath))))
  return { abi: language.abiVersion, types: [...language.types].sort() }
}

out.block = await typesOf('vendor/tree-sitter-markdown.wasm')
out.inline = await typesOf('vendor/tree-sitter-markdown_inline.wasm')
console.log('block wasm types :', out.block.types.join(' '))
console.log('inline wasm types:', out.inline.types.join(' '))

/** can the inline grammar parse a bare inline fragment? */
const parser = new Parser()
parser.setLanguage(await Language.load(new Uint8Array(readFileSync(path.resolve('vendor/tree-sitter-markdown_inline.wasm')))))
const frag = 'Some **bold** text with `code` and a [link](https://example.com).'
const tree = parser.parse(frag)
console.log('\ninline fragment root:', tree.rootNode.type, 'hasError:', tree.rootNode.hasError)
const dump = (node, depth) => {
  console.log(`${' '.repeat(depth * 2)}${node.type}${node.isNamed ? '' : ' (anon)'} [${node.startIndex},${node.endIndex}] ${JSON.stringify(node.text.slice(0, 30))}`)
  for (let i = 0; i < node.childCount; i++) dump(node.child(i), depth + 1)
}
dump(tree.rootNode, 0)

/** do the community markdown queries match the inline grammar? */
try {
  const src = rewriteQuery(readFileSync(path.join('queries', 'nvim/markdown__highlights.scm'), 'utf8'))
  const q = new Query(await Language.load(new Uint8Array(readFileSync(path.resolve('vendor/tree-sitter-markdown_inline.wasm')))), src)
  const caps = q.captures(tree.rootNode)
  out.inlineCaptureNames = [...new Set(caps.map((c) => c.name))].sort()
  out.inlineCaptures = caps.length
  console.log('\ncommunity markdown query against the inline grammar:', caps.length, 'captures', out.inlineCaptureNames.join(' '))
} catch (e) {
  out.inlineQueryError = String(e.message ?? e)
  console.log('\ncommunity markdown query vs inline grammar FAILED:', out.inlineQueryError)
}

/** is there an older, single-grammar markdown wasm with release assets? */
try {
  const rels = JSON.parse(execFileSync('gh', ['api', 'repos/tree-sitter-grammars/tree-sitter-markdown/releases'], { encoding: 'utf8' }))
  out.releases = rels.map((r) => ({ tag: r.tag_name, assets: r.assets.map((a) => a.name) }))
} catch (e) {
  out.releasesError = String(e.message ?? e)
}

writeFileSync(path.resolve('out/d2g-markdown-grammar.json'), JSON.stringify(out, null, 2))
console.log('\nwrote out/d2g-markdown-grammar.json')
