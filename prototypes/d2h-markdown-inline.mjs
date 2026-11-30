/**
 * D2h - the markdown inline problem, and the fix.
 *
 * D2g proved the Rust rewrite of tree-sitter-markdown ships TWO grammars:
 *
 *   tree-sitter-markdown.wasm        - blocks (headings, lists, tables, fences)
 *   tree-sitter-markdown_inline.wasm - inline content (emphasis, code spans,
 *                                      links, images, autolinks)
 *
 * The community markdown query mixes node names from BOTH, so it cannot
 * compile against either grammar alone: `Bad node name 'setext_heading'`.
 * The block grammar exposes `inline` as an opaque node, which is why markdown
 * only reached 41% coloured.
 *
 * Two ways out:
 *   A. find an older single-grammar markdown wasm
 *   B. two-pass: parse blocks, re-parse every `inline` fragment with the
 *      inline grammar, merge the results
 *
 * This measures A and B.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery } from './lib/rewrite.mjs'
import path from 'node:path'

await Parser.init()
mkdirSync(path.resolve('out'), { recursive: true })

const out = {}

// ---------------------------------------------------------------- A. old wasm
try {
  const rels = JSON.parse(execFileSync('gh', ['api', 'repos/MDeiml/tree-sitter-markdown/releases'], { encoding: 'utf8' }))
  out.mdOriginalReleases = rels.map((r) => ({ tag: r.tag_name, assets: r.assets.map((a) => a.name) }))
  console.log('MDeiml/tree-sitter-markdown releases:')
  for (const r of out.mdOriginalReleases) console.log(`   ${r.tag}: ${r.assets.join(', ') || '(no assets)'}`)
} catch (e) {
  out.mdOriginalReleasesError = String(e.message ?? e)
  console.log('MDeiml releases lookup failed:', out.mdOriginalReleasesError)
}

// ------------------------------------------------- B. two-pass inline parsing
const blockParser = new Parser()
const inlineParser = new Parser()
const blockLang = await Language.load(new Uint8Array(readFileSync(path.resolve('vendor/tree-sitter-markdown.wasm'))))
const inlineLang = await Language.load(new Uint8Array(readFileSync(path.resolve('vendor/tree-sitter-markdown_inline.wasm'))))
blockParser.setLanguage(blockLang)
inlineParser.setLanguage(inlineLang)

/**
 * Split the community markdown query into the part that compiles against the
 * BLOCK grammar and the part that compiles against the INLINE grammar.
 *
 * The community file interleaves both. The split is done by trying to compile
 * the whole file against each grammar and, on failure, removing the offending
 * pattern. That is slow but exact - and it runs once at build time, not at
 * runtime.
 */
function splitQuery(source, lang, langName) {
  const errors = []
  let current = source
  // repeatedly try to compile; on failure drop the offending pattern
  for (let attempt = 0; attempt < 400; attempt++) {
    try {
      new Query(lang, current)
      return { source: current, errors, ok: true }
    } catch (e) {
      const msg = String(e.message ?? e)
      errors.push(msg)
      const m = msg.match(/Bad node name '([^']+)'/)
      if (!m) return { source: current, errors, ok: false }
      const bad = m[1]
      // drop every top-level pattern mentioning the bad node name
      const lines = current.split('\n')
      const kept = []
      let dropping = false
      let depth = 0
      for (const line of lines) {
        const opens = (line.match(/\(/g) ?? []).length
        const closes = (line.match(/\)/g) ?? []).length
        if (!dropping && line.includes(bad) && opens > closes) {
          dropping = true
          depth = opens - closes
          continue
        }
        if (dropping) {
          depth += opens - closes
          if (depth <= 0) dropping = false
          continue
        }
        kept.push(line)
      }
      if (kept.length === lines.length) {
        // the bad node name appears in a multi-line list; drop the whole line
        const next = lines.filter((l) => !l.includes(bad))
        if (next.length === lines.length) return { source: current, errors, ok: false }
        current = next.join('\n')
        continue
      }
      current = kept.join('\n')
    }
  }
  return { source: current, errors, ok: false }
}

const communityMd = rewriteQuery(readFileSync(path.join('queries', 'nvim/markdown__highlights.scm'), 'utf8'))
const blockSplit = splitQuery(communityMd, blockLang, 'block')
const inlineSplit = splitQuery(communityMd, inlineLang, 'inline')
out.blockSplit = { ok: blockSplit.ok, bytes: blockSplit.source.length, errors: blockSplit.errors.slice(0, 20), errorCount: blockSplit.errors.length }
out.inlineSplit = { ok: inlineSplit.ok, bytes: inlineSplit.source.length, errors: inlineSplit.errors.slice(0, 20), errorCount: inlineSplit.errors.length }
console.log(`\nblock split ok=${blockSplit.ok} bytes=${blockSplit.source.length} errors=${blockSplit.errors.length}`)
console.log(`inline split ok=${inlineSplit.ok} bytes=${inlineSplit.source.length} errors=${inlineSplit.errors.length}`)
console.log('block split source:\n' + blockSplit.source)
console.log('inline split source:\n' + inlineSplit.source)

// --------------------------------------------------- measure the two-pass paint
const src = `# Title

Some **bold** text with \`code\` and a [link](https://example.com).

- item one
- item two

\`\`\`js
const x = 1;
\`\`\`
`
const tree = blockParser.parse(src)
const blockQuery = new Query(blockLang, blockSplit.source)

const caps = new Map()
for (const cap of blockQuery.captures(tree.rootNode)) {
  if (!caps.has(cap.node.id)) caps.set(cap.node.id, [])
  caps.get(cap.node.id).push(cap.name)
}

/** every `inline` node in the document */
const inlineNodes = []
const collect = (node) => {
  if (node.type === 'inline') inlineNodes.push(node)
  for (let i = 0; i < node.childCount; i++) collect(node.child(i))
}
collect(tree.rootNode)

console.log(`\ninline fragments found: ${inlineNodes.length}`)

const inlineQuery = inlineSplit.ok ? new Query(inlineLang, inlineSplit.source) : null
let inlineCaptures = 0
for (const node of inlineNodes) {
  if (!inlineQuery) break
  const sub = inlineParser.parse(node.text)
  for (const cap of inlineQuery.captures(sub.rootNode)) {
    inlineCaptures++
  }
}
out.inlineFragments = inlineNodes.length
out.inlineCaptures = inlineCaptures
console.log(`inline captures from the community inline query: ${inlineCaptures}`)

writeFileSync(path.resolve('out/d2h-markdown-inline.json'), JSON.stringify(out, null, 2))
console.log('\nwrote out/d2h-markdown-inline.json')
