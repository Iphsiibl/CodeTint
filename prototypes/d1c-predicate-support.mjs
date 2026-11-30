/**
 * D1c - Which query predicates does web-tree-sitter 0.27 actually implement?
 *
 * nvim-treesitter uses `#lua-match?` (a Neovim Lua function). If web-tree-sitter
 * silently treats an unknown predicate as "always true", every nvim query that
 * relies on it over-matches. This measures that directly.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { Parser, Language, Query } from 'web-tree-sitter'
import path from 'node:path'

await Parser.init()
const parser = new Parser()
const lang = await Language.load(new Uint8Array(readFileSync(path.resolve('node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm'))))
parser.setLanguage(lang)

const src = 'const alpha = 1\nconst BETA = 2\nclass Foo { bar() {} }\nfoo.bar()\n'
const tree = parser.parse(src)

const CASES = [
  { name: 'plain capture', q: '(identifier) @id' },
  { name: '#any-of? (supported)', q: '((identifier) @id (#any-of? @id "alpha" "Foo"))' },
  { name: '#eq? (supported)', q: '((identifier) @id (#eq? @id "alpha"))' },
  { name: '#match? regex (supported?)', q: '((identifier) @id (#match? @id "^[A-Z]"))' },
  { name: '#not-match? (supported?)', q: '((identifier) @id (#not-match? @id "^[A-Z]"))' },
  { name: '#lua-match? (nvim-only)', q: '((identifier) @id (#lua-match? @id "^[A-Z]"))' },
  { name: '#any-of? with wrong arity', q: '((identifier) @id (#any-of? @id))' },
  { name: '#set! directive', q: '(identifier) @id (#set! "foo" "bar")' },
  { name: '#is? local', q: '(identifier) @id (#is? local)' },
]

const EXPECTED = {
  'plain capture': ['alpha', 'BETA', 'Foo', 'bar', 'foo'],
  '#any-of? (supported)': ['alpha', 'Foo'],
  '#eq? (supported)': ['alpha'],
  '#match? regex (supported?)': ['BETA', 'Foo'],
  '#not-match? (supported?)': ['alpha', 'bar', 'foo'],
}

const results = []
for (const c of CASES) {
  const rec = { name: c.name, query: c.q }
  try {
    const query = new Query(lang, c.q)
    const caps = query.captures(tree.rootNode)
    rec.compiled = true
    rec.captures = caps.map((x) => x.node.text)
    rec.correct = c.name.includes('lua-match')
      ? null
      : JSON.stringify(rec.captures) === JSON.stringify(EXPECTED[c.name])
  } catch (e) {
    rec.compiled = false
    rec.error = String(e.message ?? e)
  }
  results.push(rec)
  console.log(`${rec.compiled ? 'OK  ' : 'FAIL'} ${c.name.padEnd(34)} ${rec.compiled ? JSON.stringify(rec.captures) : rec.error}`)
}

writeFileSync(path.resolve('out/d1c-predicate-support.json'), JSON.stringify(results, null, 2))
console.log('\nwrote out/d1c-predicate-support.json')
