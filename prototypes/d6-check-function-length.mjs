/**
 * D6-check-function-length — sanity check on D6's function-length and
 * parameter-count distributions, which reported a 52,057-line "function".
 *
 * Method (independent of d6-thresholds.mjs): walk the tree-sitter tree, and
 * for each function-like node compute the number of source LINES it spans
 * (endPosition.row - startPosition.row + 1), plus the number of parameters.
 * Report the top offenders by name so a runaway measurement is visible.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { Parser, Language } from 'web-tree-sitter'
import { wasmPath, walk } from './lib/harness.mjs'

const FN = new Set([
  'function_declaration',
  'function_expression',
  'generator_function_declaration',
  'generator_function',
  'arrow_function',
  'method_definition',
])

await Parser.init()
const parser = new Parser()
parser.setLanguage(await Language.load(new Uint8Array(readFileSync(wasmPath('typescript')))))

const ROOTS = [
  ['ts', 'corpus/ts/TypeScript-5.9.2/src'],
  ['tsx', 'corpus/tsx/query-main/packages'],
  ['vue', 'corpus/vue'],
  ['svelte', 'corpus/svelte'],
]

const lines = []
const params = []
const top = []
let files = 0
let errorFiles = 0

const countParams = (node) => {
  const fp = node.childForFieldName('parameters')
  if (!fp) return node.childForFieldName('parameter') ? 1 : 0
  let n = 0
  for (let i = 0; i < fp.namedChildCount; i++) {
    const c = fp.namedChild(i)
    if (c.type === 'required_parameter' || c.type === 'optional_parameter') n++
    else if (c.type === 'identifier' || c.type === 'rest_pattern' || c.type === 'object_pattern' || c.type === 'array_pattern') n++
  }
  return n
}

for (const [id, dir] of ROOTS) {
  for (const f of walk(dir, ['.ts', '.tsx'])) {
    if (f.endsWith('.d.ts')) continue
    let src
    try {
      src = readFileSync(f, 'utf8')
    } catch {
      continue
    }
    const tree = parser.parse(src)
    if (tree.rootNode.hasError) {
      errorFiles++
      continue
    }
    files++
    const visit = (node) => {
      if (FN.has(node.type)) {
        const l = node.endPosition.row - node.startPosition.row + 1
        const p = countParams(node)
        lines.push(l)
        params.push(p)
        top.push({ file: f, type: node.type, line: node.startPosition.row + 1, lines: l, params: p })
      }
      for (let i = 0; i < node.childCount; i++) visit(node.child(i))
    }
    visit(tree.rootNode)
  }
}

const pct = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]
}
const hist = (arr) => {
  const m = new Map()
  for (const v of arr) m.set(v, (m.get(v) ?? 0) + 1)
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => ({ value: k, count: v }))
}

console.log(`files measured: ${files} (parse errors skipped: ${errorFiles})`)
console.log(`functions: ${lines.length}`)
console.log(
  `function lines: p50=${pct(lines, 50)} p75=${pct(lines, 75)} p90=${pct(lines, 90)} p95=${pct(lines, 95)} p99=${pct(lines, 99)} p99.9=${pct(lines, 99.9)} max=${Math.max(...lines)}`,
)
console.log(
  `parameter count: p50=${pct(params, 50)} p75=${pct(params, 75)} p90=${pct(params, 90)} p95=${pct(params, 95)} p99=${pct(params, 99)} max=${Math.max(...params)}`,
)
console.log('parameter-count histogram:', JSON.stringify(hist(params).filter((h) => h.count > 100)))
top.sort((a, b) => b.lines - a.lines)
console.log('longest functions:')
for (const t of top.slice(0, 10)) console.log(`  ${t.lines} lines  ${t.type}  ${t.file}:${t.line}`)

mkdirSync(path.resolve('out'), { recursive: true })
writeFileSync(
  path.resolve('out/d6-check-function-length.json'),
  JSON.stringify(
    {
      note: 'Independent re-measurement of function length and parameter count.',
      filesMeasured: files,
      parseErrorFilesSkipped: errorFiles,
      functions: lines.length,
      functionLines: {
        p50: pct(lines, 50),
        p75: pct(lines, 75),
        p90: pct(lines, 90),
        p95: pct(lines, 95),
        p99: pct(lines, 99),
        p999: pct(lines, 99.9),
        max: Math.max(...lines),
      },
      parameterCount: {
        p50: pct(params, 50),
        p75: pct(params, 75),
        p90: pct(params, 90),
        p95: pct(params, 95),
        p99: pct(params, 99),
        max: Math.max(...params),
      },
      parameterHistogram: hist(params),
      longestFunctions: top.slice(0, 25),
    },
    null,
    2,
  ),
)
console.log('\nwrote out/d6-check-function-length.json')
