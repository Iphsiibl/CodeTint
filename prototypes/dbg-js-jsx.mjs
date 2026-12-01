/**
 * Can the JSX community queries compile against the JavaScript grammar?
 *
 * The JavaScript grammar has JSX nodes (`jsx_element`, `jsx_opening_element`,
 * ...) and the community JavaScript query file says `; inherits: ecma,jsx`, so
 * a `.js` file CAN hold JSX. This asks what the JSX query file needs from the
 * grammar, and whether the JavaScript grammar has it.
 *
 * The product compiles the REWRITTEN query files (see `src/core/queryRewrite.ts`),
 * so this rewrites them the same way before compiling.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Language, Parser, Query } from 'web-tree-sitter'
import { rewriteQuery } from './lib/rewrite.mjs'

await Parser.init()
const language = await Language.load(
  new Uint8Array(readFileSync(resolve('node_modules/tree-sitter-javascript/tree-sitter-javascript.wasm'))),
)
const parser = new Parser()
parser.setLanguage(language)

const FILES = [
  'queries/nvim/jsx__highlights.scm',
  'queries/nvim/ecma__highlights.scm',
  'queries/nvim/javascript__highlights.scm',
  'queries/nvim/ecma__locals.scm',
  'queries/nvim/javascript__locals.scm',
  '../src/core/queries/authored/javascript.scm',
]

for (const file of FILES) {
  const source = rewriteQuery(readFileSync(resolve(file), 'utf8'))
  try {
    const query = new Query(language, source)
    console.log(`${file}: compiled, ${query.captureNames.length} captures`)
  } catch (error) {
    console.log(`${file}: FAILED -> ${error.message}`)
  }
}

// The whole stack as one query, the way the product loads it.
const whole = FILES.map((file) => rewriteQuery(readFileSync(resolve(file), 'utf8'))).join('\n')
try {
  const query = new Query(language, whole)
  console.log(`JS stack with JSX: compiled, ${query.captureNames.length} captures`)
} catch (error) {
  console.log(`JS stack with JSX: FAILED -> ${error.message}`)
}

// Which node types the JSX file names, and which the JavaScript grammar has.
const jsxSource = rewriteQuery(readFileSync(resolve('queries/nvim/jsx__highlights.scm'), 'utf8'))
const named = [...jsxSource.matchAll(/\(([a-z_]+)[\s)]/g)].map((m) => m[1])
const grammarNodes = new Set()
const walk = (node) => {
  grammarNodes.add(node.type)
  for (let i = 0; i < node.childCount; i += 1) walk(node.child(i))
}
walk(parser.parse('const a = <div x="1">hi</div>;\n').rootNode)
const missing = [...new Set(named)].filter((name) => !grammarNodes.has(name))
console.log(`node types the JSX file names but this sample never shows: ${missing.join(', ')}`)
