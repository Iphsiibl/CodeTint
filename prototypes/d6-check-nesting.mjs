/**
 * D6-check - independent verification of the "deep nesting" rule.
 *
 * D6 (prototypes/d6-thresholds.mjs) reported deep-nesting as "NEARLY DEAD
 * (0 % of files trip it)" at every threshold, and its own distribution said
 * control-flow depth was 1 for EVERY construct. That is implausible for the
 * TypeScript compiler source, so this script re-measures the same quantity
 * with a different method and checks which one is right.
 *
 * The D6 method (see d6-thresholds.mjs:236-241) computes a control
 * construct's level as `parentCtrl + 1` and NEVER increments the counter when
 * descending through a `statement_block`. So `if { if { } }` gives both `if`s
 * level 1. That is why its sweep found nothing.
 *
 * The method used here (ESLint `max-depth` semantics):
 *   - carry the depth down the tree
 *   - a control-flow construct sits at depth+1
 *   - entering a function-like scope resets the depth to 0
 *   - `catch_clause` does not add a level (it inherits its `try`'s level)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { Parser, Language } from 'web-tree-sitter'
import { wasmPath, walk } from './lib/harness.mjs'

const CTRL = new Set([
  'if_statement',
  'for_statement',
  'for_in_statement',
  'while_statement',
  'do_statement',
  'switch_statement',
  'try_statement',
])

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

/** max control-flow depth in the file + the depth histogram of constructs */
function ctrlDepth(root) {
  let max = 0
  const hist = {}
  const visit = (node, depth) => {
    let d = depth
    if (CTRL.has(node.type)) {
      d = depth + 1
      hist[d] = (hist[d] ?? 0) + 1
      if (d > max) max = d
    }
    const childDepth = FN.has(node.type) ? 0 : d
    for (let i = 0; i < node.childCount; i++) visit(node.child(i), childDepth)
  }
  visit(root, 0)
  return { max, hist }
}

const ROOTS = [
  ['ts', 'corpus/ts/TypeScript-5.9.2/src'],
  ['tsx', 'corpus/tsx/query-main/packages'],
  ['vue', 'corpus/vue'],
  ['svelte', 'corpus/svelte'],
]

const depths = []
const withDepth = []
let files = 0
let errorFiles = 0
const hist = {}
const perThreshold = { 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }
const occurrences = { 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }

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
    const { max, hist: h } = ctrlDepth(tree.rootNode)
    depths.push(max)
    withDepth.push({ file: f, max })
    for (const [lvl, c] of Object.entries(h)) hist[lvl] = (hist[lvl] ?? 0) + c
    for (const t of Object.keys(perThreshold)) {
      const T = Number(t)
      if (max >= T) perThreshold[t]++
      occurrences[t] += Object.entries(h).reduce((a, [lvl, c]) => a + (Number(lvl) >= T ? c : 0), 0)
    }
  }
}

depths.sort((a, b) => a - b)
const pc = (p) => depths[Math.min(depths.length - 1, Math.ceil((p / 100) * depths.length) - 1)]
console.log(`files measured: ${files} (parse errors skipped: ${errorFiles})`)
console.log(
  `max ctrl depth per file: min=${depths[0]} p50=${pc(50)} p75=${pc(75)} p90=${pc(90)} p95=${pc(95)} p99=${pc(99)} max=${depths[depths.length - 1]}`,
)
console.log('control constructs by depth:', JSON.stringify(hist))
console.log('file-level trip rate and occurrence counts:')
for (const [t, n] of Object.entries(perThreshold)) {
  console.log(
    `  depth >= ${t}: ${n} files (${((n / files) * 100).toFixed(2)} %), ${occurrences[t]} constructs at or above that depth`,
  )
}
withDepth.sort((a, b) => b.max - a.max)
console.log('deepest files:')
for (const d of withDepth.slice(0, 12)) console.log(`  depth ${d.max}  ${d.file}`)

mkdirSync(path.resolve('out'), { recursive: true })
writeFileSync(
  path.resolve('out/d6-check-nesting.json'),
  JSON.stringify(
    {
      note: 'Independent re-measurement of control-flow nesting depth (ESLint max-depth semantics).',
      filesMeasured: files,
      parseErrorFilesSkipped: errorFiles,
      maxDepthPerFile: {
        min: depths[0],
        p50: pc(50),
        p75: pc(75),
        p90: pc(90),
        p95: pc(95),
        p99: pc(99),
        max: depths[depths.length - 1],
      },
      constructsByDepth: hist,
      fileLevelTripRate: perThreshold,
      occurrencesAtOrAbove: occurrences,
      deepestFiles: withDepth.slice(0, 25),
    },
    null,
    2,
  ),
)
console.log('\nwrote out/d6-check-nesting.json')
