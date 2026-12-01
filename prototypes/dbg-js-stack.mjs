/**
 * Compile the candidate JavaScript query stack against the JavaScript grammar.
 *
 * The TypeScript rules name node types that only the TypeScript grammar has,
 * so a JavaScript stack has to be its own. This checks that the stack the
 * product would load compiles, and that the TypeScript stack does not.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Language, Parser, Query } from 'web-tree-sitter'

const JS_WASM = 'node_modules/tree-sitter-javascript/tree-sitter-javascript.wasm'
const TS_WASM = 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm'

const JS_STACK = [
  'queries/nvim/ecma__highlights.scm',
  'queries/nvim/javascript__highlights.scm',
  'queries/nvim/ecma__locals.scm',
  'queries/nvim/javascript__locals.scm',
]

await Parser.init()

async function load(wasm) {
  return Language.load(new Uint8Array(readFileSync(resolve(wasm))))
}

const js = await load(JS_WASM)
const ts = await load(TS_WASM)

function compile(language, label, files) {
  const source = files.map((f) => readFileSync(resolve(f), 'utf8')).join('\n')
  try {
    const query = new Query(language, source)
    console.log(`${label}: compiled, ${query.captureNames.length} captures`)
    return query
  } catch (error) {
    console.log(`${label}: FAILED -> ${error.message}`)
    return null
  }
}

compile(js, 'community JS stack', JS_STACK)
compile(ts, 'community TS stack (control)', [
  'queries/nvim/ecma__highlights.scm',
  'queries/nvim/typescript__highlights.scm',
  'queries/nvim/ecma__locals.scm',
  'queries/nvim/typescript__locals.scm',
])

// The TypeScript authored files must NOT compile against the JavaScript
// grammar: that is why JavaScript needs its own.
compile(js, 'authored typescript.scm against JS', [
  '../src/core/queries/authored/typescript.scm',
])
compile(js, 'authored typescript-outline.scm against JS', [
  '../src/core/queries/authored/typescript-outline.scm',
])
compile(js, 'authored typescript-findings.scm against JS', [
  '../src/core/queries/authored/typescript-findings.scm',
])
compile(js, 'authored jsx.scm against JS', ['../src/core/queries/authored/jsx.scm'])
