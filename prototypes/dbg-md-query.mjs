import { readFileSync } from 'node:fs'
import { Parser, Language, Query } from 'web-tree-sitter'
await Parser.init()
const lang = await Language.load(new Uint8Array(readFileSync('vendor/tree-sitter-markdown.wasm')))
const candidates = [
  '(atx_heading) @outline.heading',
  '(atx_heading (inline)) @outline.heading',
  '(atx_heading (inline) @name) @outline.heading',
  '(atx_heading inline: (inline) @name) @outline.heading',
  '(setext_heading (inline) @name) @outline.heading',
  '(fenced_code_block (info_string (language) @name)) @outline.code-block',
  '(link_reference_definition (link_label) @name) @outline.link-definition',
]
for (const c of candidates) {
  try {
    const q = new Query(lang, c)
    console.log('OK  ', c)
  } catch (e) {
    console.log('FAIL', c, '=>', String(e.message).slice(0, 160))
  }
}
