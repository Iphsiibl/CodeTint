/** Probe which community query directives web-tree-sitter 0.27.2 can compile. */
import { readFileSync } from 'node:fs'
import { Parser, Language, Query } from 'web-tree-sitter'
import path from 'node:path'

await Parser.init()
const parser = new Parser()
const language = await Language.load(new Uint8Array(readFileSync(path.resolve('node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm'))))
parser.setLanguage(language)

const CASES = [
  ['set! capture+key+value (nvim form)', '((identifier) @x (#set! @x bo.commentstring "{/* %s */}"))'],
  ['set! key+value (unquoted key)', '((identifier) @x (#set! injection.language "html"))'],
  ['set! key+value (quoted key)', '((identifier) @x (#set! "injection.language" "html"))'],
  ['set! key only', '((identifier) @x (#set! injection.language))'],
  ['offset! capture 4 args (nvim)', '((identifier) @x (#offset! @x 0 0 0 0))'],
  ['is-not? local', '((identifier) @x (#is-not? local))'],
  ['not-any-of?', '((identifier) @x (#not-any-of? "a" "b"))'],
  ['unknown operator', '((identifier) @x (#frobnicate? @x "a"))'],
  ['match? with escaped star', '((identifier) @x (#match? @x "^/\\\\*\\\\*[^\\\\*].*\\\\*/$"))'],
]

for (const [label, src] of CASES) {
  try {
    const q = new Query(language, src)
    const tree = parser.parse('const alpha = 1')
    const caps = q.captures(tree.rootNode)
    let matches = null
    let matchErr = null
    try { matches = q.matches(tree.rootNode).length } catch (e) { matchErr = String(e.message ?? e) }
    console.log(`OK   ${label}\n       captures=${caps.length} names=${[...new Set(caps.map((c) => c.name))].join(',')}` +
      (matchErr ? ` matches() THREW: ${matchErr}` : ` matches=${matches}`))
  } catch (e) {
    console.log(`FAIL ${label}\n       ${String(e.message ?? e).split('\n')[0]}`)
  }
}
