import { readFileSync } from 'node:fs'
import { Parser, Language } from 'web-tree-sitter'
await Parser.init()
const lang = await Language.load(new Uint8Array(readFileSync('vendor/tree-sitter-markdown.wasm')))
const p = new Parser()
p.setLanguage(lang)
const src = '# Title\n\nSome *text* here\n\n## Sub\n\n- item\n\n```js\nconst x=1;\n```\n'
const t = p.parse(src)
function walk(n, d) {
  if (d > 5) return
  const label = n.isNamed ? n.type : JSON.stringify(n.type)
  console.log('  '.repeat(d) + label + ' [' + n.startIndex + ',' + n.endIndex + '] ' + JSON.stringify(n.text.slice(0, 30)))
  for (let i = 0; i < n.childCount; i++) walk(n.child(i), d + 1)
}
walk(t.rootNode, 0)
