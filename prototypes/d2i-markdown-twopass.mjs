/**
 * D2i - the markdown two-pass decision.
 *
 * D2h proved the community markdown query is BLOCK-ONLY and that the Rust
 * rewrite of tree-sitter-markdown ships TWO grammars. Helix ships the
 * matching inline query (`markdown.inline/highlights.scm`, 670 B, credited to
 * nvim-treesitter).
 *
 * This measures three candidates for markdown:
 *
 *   A. block grammar only          - one wasm, no inline detail
 *   B. two-pass (block + inline)   - two wasms, inline re-parsed per fragment
 *   C. two-pass with the EXTENDED role set
 *
 * and reports BOTH leaf coverage (the metric used so far) and BYTE coverage
 * (what the user actually sees coloured).
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { loadMarkdown, analyzeMarkdown, groupCaptures } from './lib/markdown.mjs'
import { paintTree } from './lib/roles.mjs'
import { rewriteQuery } from './lib/rewrite.mjs'
import { Language, Query } from 'web-tree-sitter'

mkdirSync(path.resolve('out'), { recursive: true })
const out = {}

const entry = await loadMarkdown()

// ------------------------------------------------------------------ samples
const SAMPLE = `# Release notes

Some **bold** text, some *italic* text, ~~struck~~ text and \`inline code\`.

A [link](https://example.com) plus an ![image](./img.png) and an
autolink <https://example.org>.

- first item
- second item with [a link](https://example.net)
- [ ] todo
- [x] done

> a block quote
> spanning two lines

\`\`\`js
const x = 1
\`\`\`

| a | b |
|---|---|
| 1 | 2 |

---
`

// ------------------------------------------------------- A. block only
{
  const tree = entry.blockParser.parse(SAMPLE)
  const painted = paintTree(tree.rootNode, groupCaptures(entry.blockQuery, tree.rootNode), {
    variant: 'folded',
  })
  const bytes = Buffer.byteLength(SAMPLE, 'utf8')
  let colouredBytes = 0
  for (const seg of painted.segments) {
    if (seg.role === 'unknown') continue
    colouredBytes += seg.end - seg.start
  }
  out.blockOnly = {
    wasmCount: 1,
    segments: painted.segments.length,
    leaves: painted.stats.leaves,
    leafColouredPct: painted.stats.colouredPct,
    bytes,
    colouredBytes,
    colouredBytePct: +((colouredBytes / bytes) * 100).toFixed(2),
    roleCounts: painted.stats.roleCounts,
    unmappedCaptures: painted.stats.unmappedCaptures,
  }
  console.log('A. block only          ->', JSON.stringify(out.blockOnly.roleCounts))
  console.log(`   leaf ${out.blockOnly.leafColouredPct}%  byte ${out.blockOnly.colouredBytePct}%`)
}

// ------------------------------------------- B/C. two-pass
for (const variant of ['folded', 'extended']) {
  const r = analyzeMarkdown(SAMPLE, { entry, variant })
  out[variant === 'folded' ? 'twoPassFolded' : 'twoPassExtended'] = {
    wasmCount: 2,
    inlineFragments: r.inlineFragments,
    inlineCaptures: r.inlineCaptures,
    segments: r.segments.length,
    leafColouredPct: r.stats.colouredPct,
    bytes: r.stats.bytes,
    colouredBytes: r.stats.colouredBytes,
    colouredBytePct: r.stats.colouredBytePct,
    roleCounts: r.stats.roleCounts,
    inlineRoleCounts: r.stats.inlineRoleCounts,
  }
  console.log(`\n${variant} two-pass ->`, JSON.stringify(r.stats.roleCounts))
  console.log(`   inline fragments ${r.inlineFragments}, inline captures ${r.inlineCaptures}`)
  console.log(`   inline roles`, JSON.stringify(r.stats.inlineRoleCounts))
  console.log(`   leaf ${r.stats.colouredPct}%  byte ${r.stats.colouredBytePct}%`)
}

// ------------------------------------------------- the inline tree shape
{
  const tree = entry.blockParser.parse(SAMPLE)
  const inlineNodes = []
  const collect = (n) => {
    if (n.type === 'inline') inlineNodes.push(n)
    for (let i = 0; i < n.childCount; i++) collect(n.child(i))
  }
  collect(tree.rootNode)
  out.inlineNodes = inlineNodes.map((n) => ({
    start: n.startIndex,
    end: n.endIndex,
    children: n.childCount,
    childTypes: Array.from({ length: n.childCount }, (_, i) => n.child(i).type),
    text: n.text.slice(0, 60),
  }))
  console.log(`\ninline nodes in the block tree: ${inlineNodes.length}`)
  for (const n of out.inlineNodes) {
    console.log(`   [${n.start},${n.end}] children=${n.children} ${n.childTypes.join(',')} ${JSON.stringify(n.text)}`)
  }
}

// ------------------------------------- cost of the second grammar
{
  const bytes = readFileSync(path.resolve('vendor/tree-sitter-markdown_inline.wasm')).length
  out.inlineWasmBytes = bytes
  console.log(`\ninline wasm: ${bytes} bytes (block wasm: ${readFileSync(path.resolve('vendor/tree-sitter-markdown.wasm')).length} bytes)`)
}

writeFileSync(path.resolve('out/d2i-markdown-twopass.json'), JSON.stringify(out, null, 2))
console.log('\nwrote out/d2i-markdown-twopass.json')
