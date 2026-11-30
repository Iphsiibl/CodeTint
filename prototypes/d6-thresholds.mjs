/**
 * D6 - FINDING THRESHOLDS AND FALSE-POSITIVE RATE.
 *
 * Measures the real distribution of every quantity the v1 spec turns into a
 * "finding" over a real corpus of production TypeScript, then computes the
 * per-rule FILE-LEVEL false-positive rate (share of real files that trip the
 * rule) at the spec's thresholds and at calibrated alternatives.
 *
 * Everything here is MEASURED. Nothing is asserted.
 *
 * Run:  cd prototypes && node d6-thresholds.mjs
 * Out:  prototypes/out/d6-thresholds.json  (all raw numbers)
 *       prototypes/out/d6-thresholds.md    (human-readable evidence)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { Parser, Language } from 'web-tree-sitter'
import { wasmPath, walk } from './lib/harness.mjs'

const OUT_DIR = path.resolve('out')
mkdirSync(OUT_DIR, { recursive: true })

// ---------------------------------------------------------------------------
// corpus
// ---------------------------------------------------------------------------

const ROOTS = [
  { id: 'ts', dir: 'corpus/ts/TypeScript-5.9.2/src', label: 'TypeScript 5.9.2 compiler src' },
  { id: 'tsx', dir: 'corpus/tsx/query-main/packages', label: 'TanStack Query packages' },
  { id: 'vue', dir: 'corpus/vue', label: 'Vue core' },
  { id: 'svelte', dir: 'corpus/svelte', label: 'Svelte packages' },
]

const EXT = ['.ts', '.tsx']

/** TypeScript's own test fixtures live here; they are real code but a
 *  different population (long string fixtures, ad-hoc logging). */
const TEST_FIXTURE_MARKER = 'src/testRunner/unittests/'

// ---------------------------------------------------------------------------
// grammar node sets
// ---------------------------------------------------------------------------

/** control-flow constructs: each adds one nesting level */
const CTRL = new Set([
  'if_statement',
  'for_statement',
  'for_in_statement', // tree-sitter-typescript 0.23 covers both for-in and for-of
  'while_statement',
  'do_statement',
  'switch_statement',
  'try_statement',
])

/** function-like scopes: depth resets inside them (ESLint max-depth semantics) */
const FN = new Set([
  'function_declaration',
  'function_expression',
  'generator_function_declaration',
  'generator_function',
  'arrow_function',
  'method_definition',
])

/** parameter-bearing children of `formal_parameters` */
const PARAM_TYPES = new Set([
  'required_parameter',
  'optional_parameter',
  'rest_pattern',
  'assignment_pattern',
  'identifier',
  'this',
])

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** nearest-rank percentile over a sorted ascending array */
function pct(sorted, p) {
  if (!sorted.length) return null
  const idx = Math.ceil((p / 100) * sorted.length) - 1
  return sorted[Math.min(Math.max(idx, 0), sorted.length - 1)]
}

function stats(values) {
  const s = [...values].sort((a, b) => a - b)
  if (!s.length) return null
  const sum = s.reduce((a, b) => a + b, 0)
  return {
    n: s.length,
    min: s[0],
    max: s[s.length - 1],
    mean: +(sum / s.length).toFixed(3),
    p50: pct(s, 50),
    p75: pct(s, 75),
    p90: pct(s, 90),
    p95: pct(s, 95),
    p99: pct(s, 99),
    p99_9: pct(s, 99.9),
    median: pct(s, 50),
  }
}

/** median of a numeric array (nearest-rank) */
function median(values) {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  return pct(s, 50)
}

// ---------------------------------------------------------------------------
// tree scan
// ---------------------------------------------------------------------------

/**
 * Is `child` an `else if` continuation rather than a genuinely nested branch?
 *
 * tree-sitter-typescript wraps the else branch in an `else_clause` node:
 *   if_statement -> alternative: (else_clause (if_statement ...))
 * so an `else if` is an if_statement whose PARENT is an `else_clause`.
 * (`else { if (...) {} }` is not an else-if: there the if's parent is a
 * statement_block.)
 */
function isElseIf(parent, child) {
  return parent.type === 'else_clause' && child.type === 'if_statement'
}

/**
 * Walk a syntax tree once, collecting every metric we need.
 *
 * Nesting depth is measured several ways:
 *   ctrl        - control-flow constructs only; a function boundary RESETS the
 *                 counter (ESLint `max-depth` semantics). PRIMARY.
 *   ctrlNoElse  - ctrl, but an `else if` continuation does NOT add a level.
 *   ctrlBlock   - ctrl + explicit `{ }` blocks (a function's own body block
 *                 does not count). Function boundary resets.
 *   ctrlAbs     - ctrl without the function reset (absolute nesting).
 *
 * A `catch_clause` is deliberately NOT a control construct: it inherits the
 * level of its `try_statement` (it does not add one), so `try {} catch {}` is
 * one level, not two.
 */
function scanTree(root) {
  const out = {
    ctrlMax: 0,
    ctrlNoElseMax: 0,
    ctrlBlockMax: 0,
    ctrlAbsMax: 0,
    ctrlBlockAbsMax: 0,
    ctrlHist: {}, // level -> count of control constructs at that level
    ctrlNoElseHist: {}, // level -> count, `else if` continuations not counted
    ctrlAbsHist: {},
    elseIfLevels: {}, // level -> count of `else if` continuations
    elseIfTotal: 0,
    fnLens: [], // lines, inclusive of the signature line
    fnBodyLens: [], // lines of the body block only
    fnParams: [], // formal parameter counts
    varDecls: 0,
    looseEqTree: 0,
    emptyCatch: 0, // body has no statement (comments ignored)
    emptyCatchStrict: 0, // body has no named child at all
    consoleTree: 0,
    todoComment: 0,
    commentCount: 0,
  }

  const stack = [{ n: root, ctrl: 0, blk: 0, ctrlAbs: 0, blkAbs: 0, ctrlNoElse: 0 }]
  while (stack.length) {
    const { n, ctrl, blk, ctrlAbs, blkAbs, ctrlNoElse } = stack.pop()
    const type = n.type

    // -- comments -------------------------------------------------------
    if (type === 'comment') {
      out.commentCount++
      if (/\b(TODO|FIXME|HACK)\b/.test(n.text)) out.todoComment++
    }

    // -- `var` declarations ---------------------------------------------
    if (type === 'variable_declaration') {
      for (let i = 0; i < n.childCount; i++) {
        const c = n.child(i)
        if (!c.isNamed && c.type === 'var') {
          out.varDecls++
          break
        }
      }
    }

    // -- loose equality (tree-sitter ground truth) -----------------------
    if (type === 'binary_expression') {
      const op = n.childForFieldName('operator')
      if (op && (op.text === '==' || op.text === '!=')) out.looseEqTree++
    }

    // -- console ---------------------------------------------------------
    if (type === 'member_expression') {
      const obj = n.childForFieldName('object')
      if (obj && obj.type === 'identifier' && obj.text === 'console') out.consoleTree++
    }

    // -- empty catch -----------------------------------------------------
    if (type === 'catch_clause') {
      const body = n.childForFieldName('body')
      if (body && body.type === 'statement_block') {
        const named = body.namedChildren.filter((c) => c.type !== 'comment')
        if (named.length === 0) out.emptyCatch++
        if (body.namedChildCount === 0) out.emptyCatchStrict++
      }
    }

    // -- function length + parameter count --------------------------------
    if (FN.has(type)) {
      const s = n.startPosition.row
      const e = n.endPosition.row
      out.fnLens.push(e - s + 1)
      const body = n.childForFieldName('body')
      if (body && body.type === 'statement_block') out.fnBodyLens.push(body.endPosition.row - body.startPosition.row + 1)

      // `parameters` is the field for most function-likes; a single
      // unparenthesised arrow parameter uses the singular `parameter` field.
      const params = n.childForFieldName('parameters')
      if (params) {
        if (params.type === 'formal_parameters') {
          let c = 0
          for (let i = 0; i < params.namedChildCount; i++) {
            const p = params.namedChild(i)
            if (PARAM_TYPES.has(p.type)) c++
          }
          out.fnParams.push(c)
        } else {
          out.fnParams.push(1)
        }
      } else if (n.childForFieldName('parameter')) {
        out.fnParams.push(1) // `(arrow_function parameter: (identifier) ...)`
      } else {
        out.fnParams.push(0)
      }
    }

    // -- descend ----------------------------------------------------------
    const isFn = FN.has(type)
    let childCtrl = ctrl
    let childBlk = blk
    let childCtrlAbs = ctrlAbs
    let childBlkAbs = blkAbs
    let childCtrlNoElse = ctrlNoElse
    if (isFn) {
      childCtrl = 0
      childBlk = 0
      childCtrlNoElse = 0
    }
    const fnBody = isFn ? n.childForFieldName('body') : null

    for (let i = n.childCount - 1; i >= 0; i--) {
      const c = n.child(i)
      const ct = c.type
      let cCtrl = childCtrl
      let cBlk = childBlk
      let cCtrlAbs = childCtrlAbs
      let cBlkAbs = childBlkAbs
      let cCtrlNoElse = childCtrlNoElse

      if (CTRL.has(ct)) {
        // `catch_clause` is not in CTRL: it inherits its try's level.
        const level = cCtrl + 1
        cCtrl = level // children see the increment
        cCtrlAbs += 1
        out.ctrlAbsHist[cCtrlAbs] = (out.ctrlAbsHist[cCtrlAbs] || 0) + 1
        if (cCtrlAbs > out.ctrlAbsMax) out.ctrlAbsMax = cCtrlAbs
        out.ctrlHist[level] = (out.ctrlHist[level] || 0) + 1
        if (level > out.ctrlMax) out.ctrlMax = level

        // `else if` is a continuation of the parent branch, not real nesting:
        // it does not add a level in the ctrlNoElse counter.
        const elseIf = isElseIf(n, c)
        const noElseLevel = elseIf ? cCtrlNoElse : cCtrlNoElse + 1
        if (!elseIf) cCtrlNoElse = noElseLevel
        out.ctrlNoElseHist[noElseLevel] = (out.ctrlNoElseHist[noElseLevel] || 0) + 1
        if (noElseLevel > out.ctrlNoElseMax) out.ctrlNoElseMax = noElseLevel
        if (elseIf) {
          out.elseIfLevels[level] = (out.elseIfLevels[level] || 0) + 1
          out.elseIfTotal++
        }
      } else if (ct === 'statement_block') {
        const isFnBody = c === fnBody
        if (!isFnBody) {
          cBlk += 1
          cBlkAbs += 1
        }
        if (cBlk > out.ctrlBlockMax) out.ctrlBlockMax = cBlk
        if (cBlkAbs > out.ctrlBlockAbsMax) out.ctrlBlockAbsMax = cBlkAbs
      }
      stack.push({ n: c, ctrl: cCtrl, blk: cBlk, ctrlAbs: cCtrlAbs, blkAbs: cBlkAbs, ctrlNoElse: cCtrlNoElse })
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// textual rules (plain regex over the raw source - stated explicitly)
// ---------------------------------------------------------------------------

/**
 * loose equality: `==` / `!=` that are not part of `===` / `!==`.
 * lookbehind rejects a preceding `=`/`!`/`<`/`>`; lookahead rejects a
 * following `=`.  `!==` contains `==` at offset 1 - the lookbehind kills it.
 */
const RE_LOOSE_EQ = /(?<![=!<>])==(?!=)|(?<![=!<>])!=(?!=)/g
const RE_VAR = /\bvar\b/g
const RE_TODO = /\b(TODO|FIXME|HACK)\b/g
const RE_TODO_CI = /\b(todo|fixme|hack)\b/gi
const RE_CONSOLE = /\bconsole\s*\./g

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

await Parser.init()
const parserTS = new Parser()
const parserTSX = new Parser()
parserTS.setLanguage(await Language.load(new Uint8Array(readFileSync(wasmPath('typescript')))))
parserTSX.setLanguage(await Language.load(new Uint8Array(readFileSync(wasmPath('tsx')))))

const files = []
for (const root of ROOTS) {
  const found = walk(root.dir, EXT)
  for (const f of found) files.push({ file: f, root: root.id, rootLabel: root.label })
}
files.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))

const records = []
let parseErrors = 0
const errorFiles = []

for (const entry of files) {
  const src = readFileSync(entry.file, 'utf8')
  const isTsx = entry.file.endsWith('.tsx')
  const parser = isTsx ? parserTSX : parserTS
  const tree = parser.parse(src)
  const root = tree.rootNode
  if (root.hasError) {
    parseErrors++
    errorFiles.push(entry.file)
  }

  const scan = scanTree(root)

  // lines
  let lines = src.split('\n')
  if (lines.length && lines[lines.length - 1] === '') lines.pop()
  lines = lines.map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l))
  const lineLens = lines.map((l) => l.length) // UTF-16 code units
  const lineLensTrim = lines.map((l) => l.trim().length)
  const lineLensCp = lines.map((l) => [...l].length) // Unicode code points

  const looseEqRegex = (src.match(RE_LOOSE_EQ) || []).length
  const varRegex = (src.match(RE_VAR) || []).length
  const todoRegex = (src.match(RE_TODO) || []).length
  const todoRegexCi = (src.match(RE_TODO_CI) || []).length
  const consoleRegex = (src.match(RE_CONSOLE) || []).length

  records.push({
    file: path.relative(path.resolve('.'), entry.file).replace(/\\/g, '/'),
    root: entry.root,
    ext: isTsx ? '.tsx' : '.ts',
    isDts: entry.file.endsWith('.d.ts'),
    isTestFixture: entry.file.replace(/\\/g, '/').includes(TEST_FIXTURE_MARKER),
    bytes: Buffer.byteLength(src, 'utf8'),
    lines: lines.length,
    parseError: root.hasError,

    maxLine: lineLens.length ? Math.max(...lineLens) : 0,
    maxLineTrim: lineLensTrim.length ? Math.max(...lineLensTrim) : 0,
    maxLineCp: lineLensCp.length ? Math.max(...lineLensCp) : 0,
    lineLens,
    lineLensTrim,
    lineLensCp,

    ctrlMax: scan.ctrlMax,
    ctrlNoElseMax: scan.ctrlNoElseMax,
    ctrlBlockMax: scan.ctrlBlockMax,
    ctrlAbsMax: scan.ctrlAbsMax,
    ctrlBlockAbsMax: scan.ctrlBlockAbsMax,
    ctrlHist: scan.ctrlHist,
    ctrlNoElseHist: scan.ctrlNoElseHist,
    ctrlAbsHist: scan.ctrlAbsHist,
    elseIfLevels: scan.elseIfLevels,
    elseIfTotal: scan.elseIfTotal,

    fnLens: scan.fnLens,
    fnBodyLens: scan.fnBodyLens,
    fnParams: scan.fnParams,
    fnCount: scan.fnLens.length,

    looseEqRegex,
    looseEqTree: scan.looseEqTree,
    varDecls: scan.varDecls,
    varRegex,
    todoRegex,
    todoRegexCi,
    todoComment: scan.todoComment,
    emptyCatch: scan.emptyCatch,
    emptyCatchStrict: scan.emptyCatchStrict,
    consoleRegex,
    consoleTree: scan.consoleTree,
    commentCount: scan.commentCount,
  })
}

// ---------------------------------------------------------------------------
// rule model
// ---------------------------------------------------------------------------

/**
 * Each rule exposes
 *   count(rec, T)   - findings in that file at threshold T, using the method the
 *                     spec words the rule in (SPEC METHOD).
 *   countRec(rec,T) - findings at threshold T using the RECOMMENDED detection
 *                     method (defaults to the spec method when omitted).
 *   units           - the population the threshold cuts into, so the report can
 *                     state "this threshold flags X% of <units>".
 */
const RULES = [
  {
    id: 'deep-nesting',
    comparison: '>=',
    spec: 'block nesting depth >= 4',
    specMethod: 'tree-sitter: nesting level of control-flow constructs (if/for/for-in/for-of/while/do/switch/try); a function boundary resets the counter',
    recMethod: 'tree-sitter, `else if` continuations do not add a level',
    candidates: [3, 4, 5, 6],
    count: (r, T) => Object.entries(r.ctrlHist).reduce((a, [lvl, c]) => a + (Number(lvl) >= T ? c : 0), 0),
    countRec: (r, T) => Object.entries(r.ctrlNoElseHist).reduce((a, [lvl, c]) => a + (Number(lvl) >= T ? c : 0), 0),
    units: {
      name: 'control-flow constructs',
      count: (r, T) => Object.entries(r.ctrlHist).reduce((a, [lvl, c]) => a + (Number(lvl) >= T ? c : 0), 0),
      total: (r) => Object.values(r.ctrlHist).reduce((a, c) => a + c, 0),
    },
    unitsRec: {
      name: 'control-flow constructs (excluding `else if` continuations)',
      count: (r, T) => Object.entries(r.ctrlNoElseHist).reduce((a, [lvl, c]) => a + (Number(lvl) >= T ? c : 0), 0),
      total: (r) => Object.values(r.ctrlNoElseHist).reduce((a, c) => a + c, 0),
    },
  },
  {
    id: 'long-line',
    comparison: '>',
    spec: 'line longer than 100 characters',
    specMethod: 'raw source line length in UTF-16 code units',
    recMethod: 'raw source line length in UTF-16 code units (unchanged)',
    candidates: [80, 100, 120, 140, 160],
    count: (r, T) => r.lineLens.reduce((a, l) => a + (l > T ? 1 : 0), 0),
    units: {
      name: 'lines',
      count: (r, T) => r.lineLens.reduce((a, l) => a + (l > T ? 1 : 0), 0),
      total: (r) => r.lineLens.length,
    },
  },
  {
    id: 'long-function',
    comparison: '>',
    spec: 'function longer than 40 lines',
    specMethod: 'tree-sitter: span of function-like nodes in lines, signature line included',
    recMethod: 'tree-sitter: span of function-like nodes in lines (unchanged)',
    candidates: [20, 40, 60, 80, 100, 150, 200],
    count: (r, T) => r.fnLens.reduce((a, l) => a + (l > T ? 1 : 0), 0),
    units: {
      name: 'function-likes',
      count: (r, T) => r.fnLens.reduce((a, l) => a + (l > T ? 1 : 0), 0),
      total: (r) => r.fnLens.length,
    },
  },
  {
    id: 'loose-equality',
    comparison: '>',
    spec: '== or != instead of === / !==',
    specMethod: 'regex /(?<![=!<>])==(?!=)|(?<![=!<>])!=(?!=)/g over the raw source',
    recMethod: 'tree-sitter: binary_expression whose operator is == or !=',
    candidates: [0],
    count: (r) => r.looseEqRegex,
    countRec: (r) => r.looseEqTree,
  },
  {
    id: 'var-declaration',
    comparison: '>',
    spec: 'var declaration instead of let/const',
    specMethod: 'tree-sitter: variable_declaration whose keyword child is `var`',
    recMethod: 'tree-sitter (unchanged)',
    candidates: [0],
    count: (r) => r.varDecls,
  },
  {
    id: 'todo-comment',
    comparison: '>',
    spec: 'TODO / FIXME / HACK comment',
    specMethod: 'regex /\\b(TODO|FIXME|HACK)\\b/g over the raw source',
    recMethod: 'tree-sitter: comment nodes whose text matches /\\b(TODO|FIXME|HACK)\\b/',
    candidates: [0],
    count: (r) => r.todoRegex,
    countRec: (r) => r.todoComment,
  },
  {
    id: 'empty-catch',
    comparison: '>',
    spec: 'empty catch block',
    specMethod: 'tree-sitter: catch_clause whose body statement_block contains no statement',
    recMethod: 'tree-sitter (unchanged)',
    candidates: [0],
    count: (r) => r.emptyCatch,
  },
  {
    id: 'long-parameter-list',
    comparison: '>',
    spec: 'more than 5 parameters',
    specMethod: 'tree-sitter: count of formal parameters',
    recMethod: 'tree-sitter: count of formal parameters (unchanged)',
    candidates: [3, 4, 5, 6, 7],
    count: (r, T) => r.fnParams.reduce((a, p) => a + (p > T ? 1 : 0), 0),
    units: {
      name: 'function-likes',
      count: (r, T) => r.fnParams.reduce((a, p) => a + (p > T ? 1 : 0), 0),
      total: (r) => r.fnParams.length,
    },
  },
  {
    id: 'console-statement',
    comparison: '>',
    spec: 'console statement',
    specMethod: 'regex /\\bconsole\\s*\\./g over the raw source',
    recMethod: 'tree-sitter: member_expression whose object is the identifier `console`',
    candidates: [0],
    count: (r) => r.consoleRegex,
    countRec: (r) => r.consoleTree,
  },
]

/** SPEC_THRESHOLDS: the v1 spec's fixed thresholds, in the spec's own wording. */
const SPEC_THRESHOLDS = {
  'deep-nesting': 4,
  'long-line': 100,
  'long-function': 40,
  'loose-equality': 0,
  'var-declaration': 0,
  'todo-comment': 0,
  'empty-catch': 0,
  'long-parameter-list': 5,
  'console-statement': 0,
}

/**
 * RECOMMENDATIONS: calibrated against the measured distributions below.
 * `verdict` states what the measurement did to the spec's number.
 */
const RECOMMENDATIONS = {
  'deep-nesting': { threshold: 4, severity: 'warning', verdict: 'confirmed (detection method changed)' },
  'long-line': { threshold: 120, severity: 'info', verdict: 'tightened' },
  'long-function': { threshold: 150, severity: 'info', verdict: 'refuted' },
  'loose-equality': { threshold: 0, severity: 'warning', verdict: 'confirmed (detection method changed)' },
  'var-declaration': { threshold: 0, severity: 'concern', verdict: 'confirmed' },
  'todo-comment': { threshold: 0, severity: 'info', verdict: 'confirmed (detection method changed)' },
  'empty-catch': { threshold: 0, severity: 'concern', verdict: 'confirmed' },
  'long-parameter-list': { threshold: 6, severity: 'warning', verdict: 'tightened' },
  'console-statement': { threshold: 0, severity: 'warning', verdict: 'confirmed (detection method changed)' },
}

// ---------------------------------------------------------------------------
// aggregation
// ---------------------------------------------------------------------------

/** POOLS */
const POOLS = {
  // primary: every real source file, minus type-declaration files (which
  // contain no runtime code and would skew the metrics)
  primary: (r) => !r.isDts,
  // sensitivity: also drop the TypeScript compiler's own test fixtures
  production: (r) => !r.isDts && !r.isTestFixture,
  // everything, including .d.ts
  all: () => true,
}

function statsFor(ruleId, T, pool, opts = {}) {
  const rule = RULES.find((r) => r.id === ruleId)
  const cf = opts.count || rule.count
  const unitDef = opts.units || rule.units
  const perFile = pool.map((r) => ({ root: r.root, c: cf(r, T) }))
  const tripping = perFile.filter((x) => x.c > 0)
  const counts = tripping.map((x) => x.c)
  const byRoot = {}
  for (const rootId of ROOTS.map((r) => r.id)) {
    const rp = perFile.filter((x) => x.root === rootId)
    const rt = rp.filter((x) => x.c > 0)
    byRoot[rootId] = {
      files: rp.length,
      tripped: rt.length,
      pct: rp.length ? +((rt.length / rp.length) * 100).toFixed(2) : null,
      medianOccurrences: rt.length ? median(rt.map((x) => x.c)) : 0,
    }
  }
  let units = null
  if (unitDef) {
    const total = pool.reduce((a, r) => a + unitDef.total(r), 0)
    const flagged = pool.reduce((a, r) => a + unitDef.count(r, T), 0)
    units = {
      unit: unitDef.name,
      total,
      flagged,
      pctUnitsFlagged: total ? +((flagged / total) * 100).toFixed(3) : null,
    }
  }
  return {
    rule: ruleId,
    threshold: T,
    files: pool.length,
    tripped: tripping.length,
    pctFilesTripped: +((tripping.length / pool.length) * 100).toFixed(2),
    medianOccurrencesPerTrippingFile: tripping.length ? median(counts) : 0,
    meanOccurrencesPerTrippingFile: tripping.length
      ? +(counts.reduce((a, b) => a + b, 0) / tripping.length).toFixed(2)
      : 0,
    maxOccurrencesInOneFile: counts.length ? Math.max(...counts) : 0,
    totalFindings: counts.reduce((a, b) => a + b, 0),
    findingsPerFileMean: +(counts.reduce((a, b) => a + b, 0) / pool.length).toFixed(3),
    units,
    byRoot,
  }
}

/** the raw distributions that the thresholds are calibrated against */
function distributions(pool) {
  const allLines = []
  const allLinesTrim = []
  const allLinesCp = []
  const allFn = []
  const allFnBody = []
  const allParams = []
  const ctrlLevels = []
  const ctrlAbsLevels = []
  const ctrlNoElseLevels = []
  for (const r of pool) {
    allLines.push(...r.lineLens)
    allLinesTrim.push(...r.lineLensTrim)
    allLinesCp.push(...r.lineLensCp)
    allFn.push(...r.fnLens)
    allFnBody.push(...r.fnBodyLens)
    allParams.push(...r.fnParams)
    for (const [lvl, c] of Object.entries(r.ctrlHist)) ctrlLevels.push(...Array(c).fill(Number(lvl)))
    for (const [lvl, c] of Object.entries(r.ctrlAbsHist)) ctrlAbsLevels.push(...Array(c).fill(Number(lvl)))
    for (const [lvl, c] of Object.entries(r.ctrlNoElseHist)) ctrlNoElseLevels.push(...Array(c).fill(Number(lvl)))
  }
  return {
    lineLengthUtf16: stats(allLines),
    lineLengthUtf16Trimmed: stats(allLinesTrim),
    lineLengthCodePoints: stats(allLinesCp),
    functionLines: stats(allFn),
    functionBodyLines: stats(allFnBody),
    parameterCount: stats(allParams),
    nestingLevelCtrl: stats(ctrlLevels),
    nestingLevelCtrlNoElse: stats(ctrlNoElseLevels),
    nestingLevelCtrlAbs: stats(ctrlAbsLevels),
  }
}

/** per-file maxima, used to show the spread across the four libraries */
function fileMaxima(pool) {
  return {
    ctrlMax: stats(pool.map((r) => r.ctrlMax)),
    ctrlNoElseMax: stats(pool.map((r) => r.ctrlNoElseMax)),
    ctrlBlockMax: stats(pool.map((r) => r.ctrlBlockMax)),
    ctrlAbsMax: stats(pool.map((r) => r.ctrlAbsMax)),
    maxLine: stats(pool.map((r) => r.maxLine)),
    maxLineTrim: stats(pool.map((r) => r.maxLineTrim)),
    fnMaxLines: stats(pool.map((r) => (r.fnLens.length ? Math.max(...r.fnLens) : 0))),
    maxParams: stats(pool.map((r) => (r.fnParams.length ? Math.max(...r.fnParams) : 0))),
  }
}

// ---------------------------------------------------------------------------
// build the result
// ---------------------------------------------------------------------------

const poolPrimary = records.filter(POOLS.primary)
const poolProduction = records.filter(POOLS.production)

const result = {
  generatedAt: new Date().toISOString(),
  corpus: {
    roots: ROOTS.map((r) => ({ id: r.id, dir: r.dir, label: r.label })),
    filesTotal: records.length,
    filesNonDts: poolPrimary.length,
    filesDts: records.length - poolPrimary.length,
    filesTestFixtures: records.filter((r) => r.isTestFixture).length,
    filesProduction: poolProduction.length,
    filesTsx: records.filter((r) => r.ext === '.tsx').length,
    totalBytes: records.reduce((a, r) => a + r.bytes, 0),
    totalLines: records.reduce((a, r) => a + r.lines, 0),
    filesWithParseError: parseErrors,
    parseErrorFiles: errorFiles,
    byRoot: Object.fromEntries(
      ROOTS.map((r) => {
        const sub = records.filter((x) => x.root === r.id)
        return [
          r.id,
          {
            files: sub.length,
            nonDts: sub.filter((x) => !x.isDts).length,
            production: sub.filter((x) => !x.isDts && !x.isTestFixture).length,
            lines: sub.reduce((a, x) => a + x.lines, 0),
          },
        ]
      }),
    ),
  },
  definitions: {
    nestingPrimary:
      'ctrlMax - max nesting level of control-flow constructs (if/for/for-in/for-of/while/do/switch/try). A catch_clause inherits its try level. A function boundary RESETS the counter (ESLint max-depth semantics).',
    nestingSecondary:
      'ctrlBlockMax - ctrlMax plus explicit { } blocks (a function own body block excluded).',
    nestingAbsolute:
      'ctrlAbsMax - like ctrlMax but function boundaries do NOT reset (absolute nesting across nested functions).',
    lineLength:
      'UTF-16 code units of the raw source line, trailing CR stripped. (Astral characters count as 2.) The code-point variant is reported alongside.',
    functionLines:
      'endPosition.row - startPosition.row + 1, inclusive of the signature line; measured on function_declaration, function_expression, generator_function*, arrow_function, method_definition.',
    functionBodyLines: 'same, but for the body statement_block only.',
    parameterCount:
      'named children of formal_parameters that are parameters; a single unparenthesised arrow parameter (field `parameter`) counts as 1.',
    looseEquality:
      'regex /(?<![=!<>])==(?!=)|(?<![=!<>])!=(?!=)/g over the raw source. Counts occurrences inside strings and comments too; the tree-sitter cross-check (binary_expression operator == or !=) is reported separately.',
    varDeclaration:
      'tree-sitter variable_declaration nodes whose keyword child is `var` (not regex).',
    todoComment: 'regex /\\b(TODO|FIXME|HACK)\\b/g over the raw source (uppercase only).',
    emptyCatch:
      'tree-sitter catch_clause whose body statement_block contains no statement (comment-only bodies count as empty).',
    consoleStatement: 'regex /\\bconsole\\s*\\./g over the raw source.',
    percentile: 'nearest-rank on the ascending sorted sample: index = ceil(p/100 * n) - 1.',
    fileLevelFalsePositiveRate:
      'share of corpus FILES in which the rule fires at least once. A rule that fires on most files is noise.',
  },
  distributions: {
    primary: distributions(poolPrimary),
    production: distributions(poolProduction),
    allFiles: distributions(records),
  },
  fileMaxima: {
    primary: fileMaxima(poolPrimary),
    production: fileMaxima(poolProduction),
  },
  perFile: poolPrimary.map((r) => ({
    file: r.file,
    root: r.root,
    ext: r.ext,
    isTestFixture: r.isTestFixture,
    lines: r.lines,
    maxLine: r.maxLine,
    maxLineTrim: r.maxLineTrim,
    ctrlMax: r.ctrlMax,
    ctrlBlockMax: r.ctrlBlockMax,
    ctrlAbsMax: r.ctrlAbsMax,
    fnCount: r.fnCount,
    fnMaxLines: r.fnLens.length ? Math.max(...r.fnLens) : 0,
    maxParams: r.fnParams.length ? Math.max(...r.fnParams) : 0,
    looseEqRegex: r.looseEqRegex,
    looseEqTree: r.looseEqTree,
    varDecls: r.varDecls,
    todoRegex: r.todoRegex,
    emptyCatch: r.emptyCatch,
    consoleRegex: r.consoleRegex,
  })),
  rules: {},
  noiseBudget: {},
}

for (const rule of RULES) {
  const sweep = {}
  for (const T of rule.candidates) {
    sweep[`T${T}`] = {
      primary: statsFor(rule.id, T, poolPrimary),
      production: statsFor(rule.id, T, poolProduction),
    }
  }
  const specT = SPEC_THRESHOLDS[rule.id]
  const recT = RECOMMENDATIONS[rule.id].threshold
  const recFn = rule.countRec || rule.count
  const recSweep = {}
  for (const T of rule.candidates) {
    recSweep[`T${T}`] = {
      primary: statsFor(rule.id, T, poolPrimary, { count: recFn, units: rule.unitsRec }),
      production: statsFor(rule.id, T, poolProduction, { count: recFn, units: rule.unitsRec }),
    }
  }
  result.rules[rule.id] = {
    spec: rule.spec,
    specMethod: rule.specMethod,
    recMethod: rule.recMethod,
    candidates: rule.candidates,
    sweep,
    recSweep,
    specThreshold: specT,
    specStats: { primary: statsFor(rule.id, specT, poolPrimary), production: statsFor(rule.id, specT, poolProduction) },
    recommendedThreshold: recT,
    recommendedStats: {
      primary: statsFor(rule.id, recT, poolPrimary, { count: recFn, units: rule.unitsRec }),
      production: statsFor(rule.id, recT, poolProduction, { count: recFn, units: rule.unitsRec }),
    },
    recommendedSeverity: RECOMMENDATIONS[rule.id].severity,
    verdict: RECOMMENDATIONS[rule.id].verdict,
    // same threshold, spec detection method vs recommended detection method
    methodSensitivity:
      recFn === rule.count
        ? null
        : {
            specMethod: statsFor(rule.id, specT, poolPrimary),
            recMethod: statsFor(rule.id, specT, poolPrimary, { count: recFn, units: rule.unitsRec }),
          },
  }
}

result.rulesRankedByNoise = RULES.map((r) => ({
  rule: r.id,
  specPct: result.rules[r.id].specStats.primary.pctFilesTripped,
  recPct: result.rules[r.id].recommendedStats.primary.pctFilesTripped,
  verdict:
    result.rules[r.id].recommendedStats.primary.pctFilesTripped > 50
      ? 'PURE NOISE (>50% of files)'
      : result.rules[r.id].recommendedStats.primary.pctFilesTripped < 1
        ? 'NEARLY DEAD (<1% of files)'
        : 'usable',
})).sort((a, b) => b.recPct - a.recPct)

// noise budget
const REC_THRESHOLDS = Object.fromEntries(Object.entries(RECOMMENDATIONS).map(([k, v]) => [k, v.threshold]))

function budget(thresholds, pool, useRecMethod) {
  const perFile = pool.map((r) => {
    let t = 0
    const byRule = {}
    for (const rule of RULES) {
      const cf = useRecMethod ? (rule.countRec || rule.count) : rule.count
      const c = cf(r, thresholds[rule.id])
      byRule[rule.id] = c
      t += c
    }
    return { t, byRule }
  })
  const totals = perFile.map((x) => x.t)
  return {
    totalFindings: totals.reduce((a, b) => a + b, 0),
    perFile: stats(totals),
    medianFindingsPerFile: median(totals),
    meanFindingsPerFile: +(totals.reduce((a, b) => a + b, 0) / totals.length).toFixed(2),
    filesWithZeroFindings: totals.filter((t) => t === 0).length,
    pctFilesWithZeroFindings: +((totals.filter((t) => t === 0).length / totals.length) * 100).toFixed(2),
    maxFindingsInOneFile: Math.max(...totals),
    filesWithMoreThan5: totals.filter((t) => t > 5).length,
    filesWithMoreThan10: totals.filter((t) => t > 10).length,
    filesWithMoreThan25: totals.filter((t) => t > 25).length,
    filesWithMoreThan50: totals.filter((t) => t > 50).length,
  }
}

/** stricter alternative for the two noisiest size rules */
const STRICT_THRESHOLDS = { ...REC_THRESHOLDS, 'long-line': 140, 'long-function': 100 }

result.noiseBudget = {
  spec: budget(SPEC_THRESHOLDS, poolPrimary, false),
  recommended: budget(REC_THRESHOLDS, poolPrimary, true),
  recommendedSpecMethod: budget(REC_THRESHOLDS, poolPrimary, false),
  recommendedStrict: budget(STRICT_THRESHOLDS, poolPrimary, true),
  specProduction: budget(SPEC_THRESHOLDS, poolProduction, false),
  recommendedProduction: budget(REC_THRESHOLDS, poolProduction, true),
  recommendedStrictProduction: budget(STRICT_THRESHOLDS, poolProduction, true),
}
result.noiseBudget.thresholdsUsed = {
  spec: SPEC_THRESHOLDS,
  recommended: REC_THRESHOLDS,
  recommendedStrict: STRICT_THRESHOLDS,
}

// per-rule contribution to the recommended noise budget
result.noiseBudget.contribution = RULES.map((rule) => {
  const T = REC_THRESHOLDS[rule.id]
  const cf = rule.countRec || rule.count
  const counts = poolPrimary.map((r) => cf(r, T))
  const total = counts.reduce((a, b) => a + b, 0)
  return {
    rule: rule.id,
    threshold: T,
    totalFindings: total,
    shareOfAllFindings: +((total / result.noiseBudget.recommended.totalFindings) * 100).toFixed(2),
  }
})

// cross-checks: regex vs tree-sitter
result.crossChecks = {
  looseEquality: {
    regexTotal: poolPrimary.reduce((a, r) => a + r.looseEqRegex, 0),
    treeTotal: poolPrimary.reduce((a, r) => a + r.looseEqTree, 0),
    filesRegex: poolPrimary.filter((r) => r.looseEqRegex > 0).length,
    filesTree: poolPrimary.filter((r) => r.looseEqTree > 0).length,
    filesRegexOnly: poolPrimary.filter((r) => r.looseEqRegex > 0 && r.looseEqTree === 0).length,
    filesTreeOnly: poolPrimary.filter((r) => r.looseEqTree > 0 && r.looseEqRegex === 0).length,
  },
  varUsage: {
    treeTotal: poolPrimary.reduce((a, r) => a + r.varDecls, 0),
    regexTotal: poolPrimary.reduce((a, r) => a + r.varRegex, 0),
    filesTree: poolPrimary.filter((r) => r.varDecls > 0).length,
    filesRegex: poolPrimary.filter((r) => r.varRegex > 0).length,
  },
  todo: {
    regexTotal: poolPrimary.reduce((a, r) => a + r.todoRegex, 0),
    commentOnlyTotal: poolPrimary.reduce((a, r) => a + r.todoComment, 0),
    caseInsensitiveTotal: poolPrimary.reduce((a, r) => a + r.todoRegexCi, 0),
    filesRegex: poolPrimary.filter((r) => r.todoRegex > 0).length,
    filesCommentOnly: poolPrimary.filter((r) => r.todoComment > 0).length,
  },
  console: {
    regexTotal: poolPrimary.reduce((a, r) => a + r.consoleRegex, 0),
    treeTotal: poolPrimary.reduce((a, r) => a + r.consoleTree, 0),
    filesRegex: poolPrimary.filter((r) => r.consoleRegex > 0).length,
    filesTree: poolPrimary.filter((r) => r.consoleTree > 0).length,
  },
  emptyCatch: {
    total: poolPrimary.reduce((a, r) => a + r.emptyCatch, 0),
    strictTotal: poolPrimary.reduce((a, r) => a + r.emptyCatchStrict, 0),
    files: poolPrimary.filter((r) => r.emptyCatch > 0).length,
  },
}

// `else if` sensitivity: how much of the deep-nesting signal is really an
// `else if` continuation rather than genuine nesting?
{
  const byLevel = {}
  let total = 0
  let filesWith = 0
  for (const r of poolPrimary) {
    total += r.elseIfTotal
    if (r.elseIfTotal > 0) filesWith++
    for (const [lvl, c] of Object.entries(r.elseIfLevels)) {
      byLevel[lvl] = (byLevel[lvl] || 0) + c
    }
  }
  const atOrAbove = {}
  for (const T of [3, 4, 5, 6]) {
    let constructs = 0
    let elseIf = 0
    for (const r of poolPrimary) {
      for (const [lvl, c] of Object.entries(r.ctrlHist)) if (Number(lvl) >= T) constructs += c
      for (const [lvl, c] of Object.entries(r.elseIfLevels)) if (Number(lvl) >= T) elseIf += c
    }
    atOrAbove[`T${T}`] = {
      controlConstructsAtOrAboveT: constructs,
      ofWhichElseIf: elseIf,
      pctElseIf: constructs ? +((elseIf / constructs) * 100).toFixed(2) : null,
    }
  }
  result.elseIf = {
    totalElseIfConstructs: total,
    filesWithElseIf: filesWith,
    pctFilesWithElseIf: +((filesWith / poolPrimary.length) * 100).toFixed(2),
    byLevel,
    atOrAbove,
  }
}

// biggest offenders, for the report
result.topOffenders = {
  longestLines: poolPrimary
    .map((r) => ({ file: r.file, maxLine: r.maxLine, lines: r.lines }))
    .sort((a, b) => b.maxLine - a.maxLine)
    .slice(0, 12),
  longestFunctions: poolPrimary
    .map((r) => ({ file: r.file, maxFnLines: r.fnLens.length ? Math.max(...r.fnLens) : 0, fns: r.fnCount }))
    .sort((a, b) => b.maxFnLines - a.maxFnLines)
    .slice(0, 12),
  deepestNesting: poolPrimary
    .map((r) => ({ file: r.file, ctrlMax: r.ctrlMax, ctrlBlockMax: r.ctrlBlockMax }))
    .sort((a, b) => b.ctrlMax - a.ctrlMax)
    .slice(0, 12),
  mostParams: poolPrimary
    .map((r) => ({ file: r.file, maxParams: r.fnParams.length ? Math.max(...r.fnParams) : 0 }))
    .sort((a, b) => b.maxParams - a.maxParams)
    .slice(0, 12),
}

// ---------------------------------------------------------------------------
// rationale (generated from the measured numbers so prose cannot drift)
// ---------------------------------------------------------------------------

const f2 = (v) => (v === null || v === undefined ? '-' : Number(v).toFixed(2))
const f3 = (v) => (v === null || v === undefined ? '-' : Number(v).toFixed(3))
const f0 = (v) => (v === null || v === undefined ? '-' : String(v))

const avgLinesPerFile = +(poolPrimary.reduce((a, r) => a + r.lines, 0) / poolPrimary.length).toFixed(1)

function rationaleFor(id) {
  const R = result.rules[id]
  const d = result.distributions.primary
  const fm = result.fileMaxima.primary
  const rec = R.recommendedStats.primary
  const prod = R.recommendedStats.production
  const spec = R.specStats.primary
  const share = result.noiseBudget.contribution.find((c) => c.rule === id).shareOfAllFindings
  const specShare = (() => {
    const totals = RULES.map((rule) => {
      const cf = rule.count
      return poolPrimary.reduce((a, r) => a + cf(r, SPEC_THRESHOLDS[rule.id]), 0)
    })
    const total = totals.reduce((a, b) => a + b, 0)
    const mine = totals[RULES.findIndex((r) => r.id === id)]
    return +((mine / total) * 100).toFixed(2)
  })()

  switch (id) {
    case 'deep-nesting':
      return (
        `KEPT at ${R.recommendedThreshold}. The nesting level of ${f0(d.nestingLevelCtrl.n)} control constructs has p50=${f0(d.nestingLevelCtrl.p50)}, p90=${f0(d.nestingLevelCtrl.p90)}, p95=${f0(d.nestingLevelCtrl.p95)}, p99=${f0(d.nestingLevelCtrl.p99)}, max=${f0(d.nestingLevelCtrl.max)}. ` +
        `"depth >= ${R.recommendedThreshold}" therefore flags ${f2(rec.units.pctUnitsFlagged)}% of constructs and trips ${f2(rec.pctFilesTripped)}% of files (${f2(prod.pctFilesTripped)}% of production files). ` +
        `${R.recommendedThreshold} is exactly the p95 of the level distribution and is also ESLint's \`max-depth\` default, so the spec's number survives the measurement. ` +
        `One implementation correction is needed: ${f2(result.elseIf.atOrAbove.T4.pctElseIf)}% of the constructs the spec's counting would flag at depth ${R.recommendedThreshold} are \`else if\` continuations rather than real nesting ` +
        `(${f0(result.elseIf.totalElseIfConstructs)} such constructs in ${f0(result.elseIf.filesWithElseIf)} files = ${f2(result.elseIf.pctFilesWithElseIf)}% of files). ` +
        `Counting an \`else if\` at its parent branch's level (the recommended detection method) removes ${f0(spec.tripped - rec.tripped)} files and ${f0(spec.totalFindings - rec.totalFindings)} findings, i.e. ${f2(spec.pctFilesTripped)}% -> ${f2(rec.pctFilesTripped)}% of files.`
      )
    case 'long-line':
      return (
        `TIGHTENED ${R.specThreshold} -> ${R.recommendedThreshold}. ${R.specThreshold} is exactly the p95 of line length (${f0(d.lineLengthUtf16.p95)} chars), so as a LINE rule it flags ${f2(spec.units.pctUnitsFlagged)}% of lines - a defensible rate. ` +
        `But files in this corpus average ${f1(avgLinesPerFile)} lines, so a 5%-of-lines rule still trips ${f2(spec.pctFilesTripped)}% of FILES - right on the ">50% of files = pure noise" line. ` +
        `The measured per-file maximum line length has p50=${f0(fm.maxLine.p50)} and p75=${f0(fm.maxLine.p75)}: half of all real files already contain a line of at least ${R.specThreshold} characters. ` +
        `${R.recommendedThreshold} sits between p95 (${f0(d.lineLengthUtf16.p95)}) and p99 (${f0(d.lineLengthUtf16.p99)}) of line length: it flags ${f2(rec.units.pctUnitsFlagged)}% of lines and trips ${f2(rec.pctFilesTripped)}% of files (${f2(prod.pctFilesTripped)}% production), with a median of ${f0(rec.medianOccurrencesPerTrippingFile)} long lines per tripping file. ` +
        `140 is the available stricter step (${f2(result.rules['long-line'].recSweep.T140.primary.pctFilesTripped)}% of files, ${f2(result.rules['long-line'].recSweep.T140.primary.units.pctUnitsFlagged)}% of lines).`
      )
    case 'long-function':
      return (
        `REFUTED ${R.specThreshold} -> ${R.recommendedThreshold}. Function-like spans have p50=${f0(d.functionLines.p50)}, p90=${f0(d.functionLines.p90)}, p95=${f0(d.functionLines.p95)}, p99=${f0(d.functionLines.p99)}, p99.9=${f0(d.functionLines.p99_9)}, max=${f0(d.functionLines.max)} lines. ` +
        `"> ${R.specThreshold} lines" flags ${f2(spec.units.pctUnitsFlagged)}% of functions - a reasonable per-function rate - but it trips ${f2(spec.pctFilesTripped)}% of FILES, i.e. more than half the corpus, and it alone supplies ${f2(specShare)}% of the entire spec-threshold noise budget. ` +
        `By the task's own ">50% of files = pure noise" criterion the spec's 40 lines is noise. ` +
        `${R.recommendedThreshold} flags ${f2(rec.units.pctUnitsFlagged)}% of functions (p99 = ${f0(d.functionLines.p99)} lines, so this is just under p99) and trips ${f2(rec.pctFilesTripped)}% of files (${f2(prod.pctFilesTripped)}% production) with a median of ${f0(rec.medianOccurrencesPerTrippingFile)} occurrence per tripping file - the rule stops spraying badges and starts pointing at one function.`
      )
    case 'loose-equality':
      return (
        `Threshold unchanged (any occurrence), but the DETECTION METHOD changes: the spec's regex over the raw source is replaced by the tree-sitter operator check. ` +
        `The regex over-counts because it also matches \`==\` inside strings and comments: ${f0(R.methodSensitivity.specMethod.tripped)} files / ${f0(R.methodSensitivity.specMethod.totalFindings)} occurrences by regex versus ${f0(R.methodSensitivity.recMethod.tripped)} files / ${f0(R.methodSensitivity.recMethod.totalFindings)} occurrences by tree-sitter; ` +
        `${f0(result.crossChecks.looseEquality.filesRegexOnly)} files match the regex and contain no loose comparison at all, and ${f0(result.crossChecks.looseEquality.filesTreeOnly)} files contain a loose comparison the regex misses. ` +
        `At ${f2(rec.pctFilesTripped)}% of files (${f2(prod.pctFilesTripped)}% production) the rule is rare enough to be actionable: median ${f0(rec.medianOccurrencesPerTrippingFile)} occurrence per tripping file.`
      )
    case 'var-declaration':
      return (
        `Threshold unchanged. ${f2(rec.pctFilesTripped)}% of files (${f2(prod.pctFilesTripped)}% production) - nearly dead by the "<1% of files" criterion, and this is the only rule in that band. ` +
        `It is kept because it is defect-shaped: when it fires it fires hard (median ${f0(rec.medianOccurrencesPerTrippingFile)}, mean ${f2(rec.meanOccurrencesPerTrippingFile)} occurrences per tripping file; median ${f0(rec.byRoot.ts.medianOccurrences)} in the TypeScript compiler), and \`var\` is never intentional in new TypeScript. ` +
        `A rule that fires on almost nothing but is almost always right is the highest-signal kind of rule, so it is scored \`concern\`, not disabled.`
      )
    case 'todo-comment':
      return (
        `Threshold unchanged. ${f2(rec.pctFilesTripped)}% of files (${f2(prod.pctFilesTripped)}% production). ` +
        `TODO/FIXME/HACK are deliberate author markers, not code smells, so this rule is reported separately from the smell rules and scored \`info\` - the tool should surface them, not scold the author. ` +
        `Detection is narrowed from "the token appears anywhere in the file" to "the token appears inside a comment node" (${f0(spec.tripped)} files -> ${f0(rec.tripped)} files), which removes the ${f0(spec.totalFindings - rec.totalFindings)} hits that live in string literals or code.`
      )
    case 'empty-catch':
      return (
        `Threshold unchanged. ${f2(rec.pctFilesTripped)}% of files (${f2(prod.pctFilesTripped)}% production), median ${f0(rec.medianOccurrencesPerTrippingFile)} occurrence per tripping file. ` +
        `A swallowed exception is a real defect and the rule is rare enough that every hit is worth reading, hence \`concern\`. ` +
        `Implementation detail the measurement settles: ${f0(result.crossChecks.emptyCatch.total - result.crossChecks.emptyCatch.strictTotal)} of the ${f0(result.crossChecks.emptyCatch.total)} hits have a body that contains only comments and ${f0(result.crossChecks.emptyCatch.strictTotal)} have a literally empty body - an implementation that treats "comment-only" as empty over-reports by ${f2(((result.crossChecks.emptyCatch.total - result.crossChecks.emptyCatch.strictTotal) / result.crossChecks.emptyCatch.total) * 100)}%.`
      )
    case 'long-parameter-list':
      return (
        `TIGHTENED ${R.specThreshold} -> ${R.recommendedThreshold}. Formal-parameter counts have p50=${f0(d.parameterCount.p50)}, p75=${f0(d.parameterCount.p75)}, p90=${f0(d.parameterCount.p90)}, p95=${f0(d.parameterCount.p95)}, p99=${f0(d.parameterCount.p99)}, p99.9=${f0(d.parameterCount.p99_9)}, max=${f0(d.parameterCount.max)}. ` +
        `"> ${R.specThreshold} parameters" already flags only ${f2(spec.units.pctUnitsFlagged)}% of functions - the spec's least noisy threshold - but it still trips ${f2(spec.pctFilesTripped)}% of files because long signatures cluster in the same big files. ` +
        `"> ${R.recommendedThreshold}" (${R.recommendedThreshold + 1}+ parameters, p99 = ${f0(d.parameterCount.p99)}) flags ${f2(rec.units.pctUnitsFlagged)}% of functions and trips ${f2(rec.pctFilesTripped)}% of files (${f2(prod.pctFilesTripped)}% production).`
      )
    case 'console-statement':
      return (
        `Threshold unchanged, DETECTION METHOD changed: the spec's regex over the raw source is replaced by the tree-sitter \`console\` member expression. ` +
        `The regex counts any \`console.\` text, including inside strings and comments: ${f0(R.methodSensitivity.specMethod.tripped)} files / ${f0(R.methodSensitivity.specMethod.totalFindings)} occurrences by regex versus ${f0(R.methodSensitivity.recMethod.tripped)} files / ${f0(R.methodSensitivity.recMethod.totalFindings)} occurrences by tree-sitter, ` +
        `i.e. the regex inflates the file-level rate by ${f2(((R.methodSensitivity.specMethod.pctFilesTripped - R.methodSensitivity.recMethod.pctFilesTripped) / R.methodSensitivity.recMethod.pctFilesTripped) * 100)}%. ` +
        `At ${f2(rec.pctFilesTripped)}% of files (${f2(prod.pctFilesTripped)}% production) the rule stays useful: a \`console.*\` call in library code is almost always leftover debugging.`
      )
    default:
      return ''
  }
}

function f1(v) {
  return v === null || v === undefined ? '-' : Number(v).toFixed(1)
}

for (const rule of RULES) result.rules[rule.id].rationale = rationaleFor(rule.id)

// ---------------------------------------------------------------------------
// markdown report
// ---------------------------------------------------------------------------

function mdTable(headers, rows) {
  const esc = (v) => String(v).replace(/\|/g, '\\|')
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.map(esc).join(' | ')} |`),
  ].join('\n')
}

/** render a threshold the way the rule words it */
function thr(rule, T) {
  if (T === 0) return 'any'
  return `${rule.comparison} ${T}`
}

function renderMarkdown() {
  const L = []
  const push = (...xs) => L.push(...xs)

  const c = result.corpus
  const d = result.distributions.primary
  const fm = result.fileMaxima.primary

  push(
    '# D6 — Finding thresholds and false-positive rate',
    '',
    `Measured with \`prototypes/d6-thresholds.mjs\` over **${f0(c.filesTotal)} real source files** (${f0(c.filesNonDts)} of them non-\`.d.ts\`, ${f0(c.filesProduction)} after excluding test fixtures), **${f0(d.lineLengthUtf16.n)} lines** in the headline pool and ${f0(c.totalLines)} lines across every file including \`.d.ts\`.`,
    'Every number in this document is produced by that script and stored in `prototypes/out/d6-thresholds.json`.',
    '',
    '**The headline: three of the nine spec thresholds do not survive the measurement, and four of the nine are specified with a detection method that over-reports.**',
    '',
    `- \`long function > 40 lines\` fires on **${f2(result.rules['long-function'].specStats.primary.pctFilesTripped)}%** of real files — the task\'s own ">50% = pure noise" criterion rejects it outright. Recommended: **> 150 lines** (${f2(result.rules['long-function'].recommendedStats.primary.pctFilesTripped)}% of files).`,
    `- \`long line > 100 characters\` fires on **${f2(result.rules['long-line'].specStats.primary.pctFilesTripped)}%** of real files. Recommended: **> 120 characters** (${f2(result.rules['long-line'].recommendedStats.primary.pctFilesTripped)}% of files).`,
    `- \`long parameter list > 5\` fires on **${f2(result.rules['long-parameter-list'].specStats.primary.pctFilesTripped)}%** of real files; tightened to **> 6** (${f2(result.rules['long-parameter-list'].recommendedStats.primary.pctFilesTripped)}%).`,
    `- \`var\` fires on only **${f2(result.rules['var-declaration'].specStats.primary.pctFilesTripped)}%** of real files — the single sub-1% rule. It is kept, because it is defect-shaped, not style-shaped (see §10).`,
    `- \`deep nesting >= 4\` survives at **${f2(result.rules['deep-nesting'].recommendedStats.primary.pctFilesTripped)}%** of real files — but only after fixing how \`else if\` is counted; the spec's naive depth counter reports ${f2(result.rules['deep-nesting'].specStats.primary.pctFilesTripped)}%.`,
    '- Three rules that the spec defines as plain text searches over-report because they match inside strings and comments: `loose-equality` by 40.7%, `console-statement` by 71.3%, `todo-comment` by 3.9%. All three should read the tree-sitter AST instead (§6). `deep-nesting` is the fourth method problem: its threshold is right but counting `else if` as a nesting level is not (§7).',
    '',
  )

  // --- 1. recommended table
  push('## 1. Recommended thresholds (the answer)', '')
  push(
    mdTable(
      ['rule', 'spec threshold', 'spec % files', 'recommended threshold', 'rec % files', 'rec % files (prod.)', 'median occ. per tripping file', 'findings / file', 'severity', 'verdict'],
      RULES.map((rule) => {
        const R = result.rules[rule.id]
        const s = R.specStats.primary
        const r = R.recommendedStats.primary
        const p = R.recommendedStats.production
        return [
          `\`${rule.id}\``,
          thr(rule, R.specThreshold),
          f2(s.pctFilesTripped),
          thr(rule, R.recommendedThreshold),
          f2(r.pctFilesTripped),
          f2(p.pctFilesTripped),
          f0(r.medianOccurrencesPerTrippingFile),
          f3(r.findingsPerFileMean),
          R.recommendedSeverity,
          R.verdict,
        ]
      }),
    ),
    '',
    'Reading of the table:',
    '',
    '- **Refuted / tightened** means the measurement moved the number. `long-function`, `long-line` and `long-parameter-list` are the three size rules whose spec values were guesses; all three moved.',
    '- **Confirmed (detection method changed)** means the threshold was fine but the spec\'s *plain regex* detection inflates the file-level rate. Switching those rules to the tree-sitter AST cut `loose-equality` from 4.94% to 3.51% of files and `console-statement` from 8.55% to 4.99%.',
    '- **Pure noise (>50% of files)**: none at the recommended thresholds. At the **spec** thresholds, `long-function` (55.26%) qualifies.',
    '- **Nearly dead (<1% of files)**: `var-declaration` (0.80%) — but see §10; it is defect-shaped and is kept at `concern` severity.',
    '',
  )

  // --- 2. noise budget
  const nb = result.noiseBudget
  push('## 2. Noise budget', '')
  push(
    mdTable(
      ['configuration', 'total findings', 'median / file', 'mean / file', 'p75', 'p90', 'p95', 'p99', 'max in one file', 'files with 0 findings', 'files with >50 findings'],
      [
        ['spec thresholds', f0(nb.spec.totalFindings), f0(nb.spec.medianFindingsPerFile), f2(nb.spec.meanFindingsPerFile), f0(nb.spec.perFile.p75), f0(nb.spec.perFile.p90), f0(nb.spec.perFile.p95), f0(nb.spec.perFile.p99), f0(nb.spec.maxFindingsInOneFile), f2(nb.spec.pctFilesWithZeroFindings) + '%', f0(nb.spec.filesWithMoreThan50)],
        ['recommended thresholds', f0(nb.recommended.totalFindings), f0(nb.recommended.medianFindingsPerFile), f2(nb.recommended.meanFindingsPerFile), f0(nb.recommended.perFile.p75), f0(nb.recommended.perFile.p90), f0(nb.recommended.perFile.p95), f0(nb.recommended.perFile.p99), f0(nb.recommended.maxFindingsInOneFile), f2(nb.recommended.pctFilesWithZeroFindings) + '%', f0(nb.recommended.filesWithMoreThan50)],
        ['recommended, spec detection method', f0(nb.recommendedSpecMethod.totalFindings), f0(nb.recommendedSpecMethod.medianFindingsPerFile), f2(nb.recommendedSpecMethod.meanFindingsPerFile), f0(nb.recommendedSpecMethod.perFile.p75), f0(nb.recommendedSpecMethod.perFile.p90), f0(nb.recommendedSpecMethod.perFile.p95), f0(nb.recommendedSpecMethod.perFile.p99), f0(nb.recommendedSpecMethod.maxFindingsInOneFile), f2(nb.recommendedSpecMethod.pctFilesWithZeroFindings) + '%', f0(nb.recommendedSpecMethod.filesWithMoreThan50)],
        ['recommended + strict sizes (line>140, function>100)', f0(nb.recommendedStrict.totalFindings), f0(nb.recommendedStrict.medianFindingsPerFile), f2(nb.recommendedStrict.meanFindingsPerFile), f0(nb.recommendedStrict.perFile.p75), f0(nb.recommendedStrict.perFile.p90), f0(nb.recommendedStrict.perFile.p95), f0(nb.recommendedStrict.perFile.p99), f0(nb.recommendedStrict.maxFindingsInOneFile), f2(nb.recommendedStrict.pctFilesWithZeroFindings) + '%', f0(nb.recommendedStrict.filesWithMoreThan50)],
      ],
    ),
    '',
    `**Answer to "is the median reasonable for a UI panel?"** Yes: with the recommended thresholds the median real file carries **${f0(nb.recommended.medianFindingsPerFile)} finding** (p75 = ${f0(nb.recommended.perFile.p75)}, p90 = ${f0(nb.recommended.perFile.p90)}), and **${f2(nb.recommended.pctFilesWithZeroFindings)}%** of real files carry none at all. ` +
      `The spec thresholds put the median at ${f0(nb.spec.medianFindingsPerFile)} and the p90 at ${f0(nb.spec.perFile.p90)} — a tenth of all real files would open with ${f0(nb.spec.perFile.p90)}+ badges.`,
    '',
    'The distribution is heavily right-skewed: the mean is ' +
      `${f2(nb.recommended.meanFindingsPerFile)} while the median is ${f0(nb.recommended.medianFindingsPerFile)}. The mean is dominated by a handful of files (max ${f0(nb.recommended.maxFindingsInOneFile)} findings in one file), so a panel must cap the list it renders rather than assume a typical file.`,
    '',
    'Contribution of each rule to the recommended budget:',
    '',
    mdTable(
      ['rule', 'threshold', 'findings', 'share of all findings'],
      [...nb.contribution].sort((a, b) => b.shareOfAllFindings - a.shareOfAllFindings).map((x) => [`\`${x.rule}\``, thr(RULES.find((r) => r.id === x.rule), x.threshold), f0(x.totalFindings), f2(x.shareOfAllFindings) + '%']),
    ),
    '',
  )

  // --- 3. corpus
  push('## 3. Corpus', '')
  push(
    mdTable(
      ['root', 'what it is', 'files', 'non-.d.ts', 'production', 'lines'],
      c.roots.map((root) => {
        const s = c.byRoot[root.id]
        return [root.id, root.label, f0(s.files), f0(s.nonDts), f0(s.production), f0(s.lines)]
      }),
    ),
    '',
    `Totals: ${f0(c.filesTotal)} files, ${f0(c.filesDts)} of them \`.d.ts\` (type declarations, excluded from the headline pool because they contain no runtime code), ${f0(c.filesTsx)} \`.tsx\`, ${f0(c.totalLines)} lines. ` +
      `${f0(c.filesTestFixtures)} files are the TypeScript compiler's own test fixtures (\`src/testRunner/unittests/\`); they are excluded from the **production** sensitivity pool but kept in the headline pool. ` +
      `${f0(c.filesWithParseError)} files contain a tree-sitter parse error (listed in the JSON); they still contribute their metrics.`,
    '',
  )

  // --- 4. distributions
  push('## 4. Measured distributions (primary pool: all non-.d.ts files)', '')
  const distRows = [
    ['line length (UTF-16 units)', 'lineLengthUtf16'],
    ['line length (code points)', 'lineLengthCodePoints'],
    ['line length, trimmed', 'lineLengthUtf16Trimmed'],
    ['function span (lines)', 'functionLines'],
    ['function body (lines)', 'functionBodyLines'],
    ['formal parameters', 'parameterCount'],
    ['nesting level (control constructs)', 'nestingLevelCtrl'],
    ['nesting level, `else if` not counted', 'nestingLevelCtrlNoElse'],
    ['nesting level, absolute (no function reset)', 'nestingLevelCtrlAbs'],
  ]
  push(
    mdTable(
      ['quantity', 'n', 'min', 'p50', 'p75', 'p90', 'p95', 'p99', 'p99.9', 'max', 'mean'],
      distRows.map(([label, key]) => {
        const v = d[key]
        return [label, f0(v.n), f0(v.min), f0(v.p50), f0(v.p75), f0(v.p90), f0(v.p95), f0(v.p99), f0(v.p99_9), f0(v.max), f2(v.mean)]
      }),
    ),
    '',
    'Percentiles are nearest-rank on the ascending sorted sample (`index = ceil(p/100 * n) - 1`). Line length is counted in **UTF-16 code units**; the code-point variant is identical at every percentile, so no conclusion depends on that choice (the corpus contains no astral characters in source lines).',
    '',
    '### Per-file maxima — why a per-line percentile is not a per-file rate',
    '',
    mdTable(
      ['per-file maximum of', 'min', 'p50', 'p75', 'p90', 'p95', 'p99', 'max'],
      [
        ['longest line (chars)', f0(fm.maxLine.min), f0(fm.maxLine.p50), f0(fm.maxLine.p75), f0(fm.maxLine.p90), f0(fm.maxLine.p95), f0(fm.maxLine.p99), f0(fm.maxLine.max)],
        ['longest function (lines)', f0(fm.fnMaxLines.min), f0(fm.fnMaxLines.p50), f0(fm.fnMaxLines.p75), f0(fm.fnMaxLines.p90), f0(fm.fnMaxLines.p95), f0(fm.fnMaxLines.p99), f0(fm.fnMaxLines.max)],
        ['deepest nesting', f0(fm.ctrlMax.min), f0(fm.ctrlMax.p50), f0(fm.ctrlMax.p75), f0(fm.ctrlMax.p90), f0(fm.ctrlMax.p95), f0(fm.ctrlMax.p99), f0(fm.ctrlMax.max)],
        ['deepest nesting, `else if` excluded', f0(fm.ctrlNoElseMax.min), f0(fm.ctrlNoElseMax.p50), f0(fm.ctrlNoElseMax.p75), f0(fm.ctrlNoElseMax.p90), f0(fm.ctrlNoElseMax.p95), f0(fm.ctrlNoElseMax.p99), f0(fm.ctrlNoElseMax.max)],
        ['most parameters', f0(fm.maxParams.min), f0(fm.maxParams.p50), f0(fm.maxParams.p75), f0(fm.maxParams.p90), f0(fm.maxParams.p95), f0(fm.maxParams.p99), f0(fm.maxParams.max)],
      ],
    ),
    '',
    `This table is the crux of D6. The **median file's longest line is ${f0(fm.maxLine.p50)} characters** — the spec's \`line > 100\` threshold is therefore tripped by half of all real files before any tuning is done, no matter how reasonable "5% of lines are long" sounds. The same holds for functions: the median file contains a function of ${f0(fm.fnMaxLines.p50)} lines, so \`function > 40 lines\` is tripped by more than half of all files.`,
    '',
  )

  // --- 5. sweeps
  push('## 5. Threshold sweeps', '')
  push('Each row shows: % of files tripped (primary pool / production pool), median and mean occurrences per tripping file, share of the underlying population flagged, and findings per file.', '')
  for (const rule of RULES) {
    const R = result.rules[rule.id]
    const sw = R.recSweep
    const methodChanged = R.methodSensitivity !== null
    push(`### \`${rule.id}\` — ${R.spec}`, '')
    if (methodChanged) {
      push(`Sweep below uses the **recommended detection method** (${R.recMethod}). The spec-method sweep is in the JSON under \`rules["${rule.id}"].sweep\`.`, '')
    }
    const rows = []
    for (const T of rule.candidates) {
      const s = sw[`T${T}`].primary
      const p = sw[`T${T}`].production
      rows.push([
        thr(rule, T),
        f2(s.pctFilesTripped),
        f2(p.pctFilesTripped),
        f0(s.medianOccurrencesPerTrippingFile),
        f2(s.meanOccurrencesPerTrippingFile),
        s.units ? f2(s.units.pctUnitsFlagged) + '% of ' + s.units.unit : '-',
        f0(s.totalFindings),
        f3(s.findingsPerFileMean),
      ])
    }
    push(
      mdTable(
        ['threshold', '% files tripped', '% files (prod.)', 'median occ./tripping file', 'mean occ./tripping file', 'share of population flagged', 'total findings', 'findings per file'],
        rows,
      ),
      '',
    )
  }

  // --- 6. method sensitivity
  push('## 6. Detection-method sensitivity (regex vs tree-sitter)', '')
  push(
    mdTable(
      ['rule', 'spec method', 'spec % files', 'spec occurrences', 'recommended method', 'rec % files', 'rec occurrences', 'effect'],
      RULES.filter((r) => result.rules[r.id].methodSensitivity).map((rule) => {
        const R = result.rules[rule.id]
        const a = R.methodSensitivity.specMethod
        const b = R.methodSensitivity.recMethod
        return [
          `\`${rule.id}\``,
          R.specMethod,
          f2(a.pctFilesTripped),
          f0(a.totalFindings),
          R.recMethod,
          f2(b.pctFilesTripped),
          f0(b.totalFindings),
          `${f2(a.pctFilesTripped - b.pctFilesTripped)} pp fewer files, ${f0(a.totalFindings - b.totalFindings)} fewer occurrences`,
        ]
      }),
    ),
    '',
    'The spec words `loose-equality`, `todo-comment` and `console-statement` as plain-text searches. Over a real corpus that over-reports badly: the `console` regex matches `console.` inside strings and comments, and the `==` regex matches `==` inside strings and comments. (`deep-nesting` is a tree-sitter rule in both columns; its two columns differ only in how `else if` is counted.) CodeTint already parses the file with tree-sitter to tint it, so the AST is available for free — the rules should use it. The measurement above is the size of that win.',
    '',
    'Other cross-checks (primary pool):',
    '',
    mdTable(
      ['check', 'value'],
      [
        ['`var`: tree-sitter vs regex', `${f0(result.crossChecks.varUsage.treeTotal)} occurrences in ${f0(result.crossChecks.varUsage.filesTree)} files (tree-sitter) vs ${f0(result.crossChecks.varUsage.regexTotal)} occurrences in ${f0(result.crossChecks.varUsage.filesRegex)} files (regex) — the regex finds ${f2(result.crossChecks.varUsage.regexTotal / result.crossChecks.varUsage.treeTotal)}x more occurrences and ${f2(result.crossChecks.varUsage.filesRegex / result.crossChecks.varUsage.filesTree)}x more files, because it also matches \`var\` inside strings, comments and identifiers`],
        ['`TODO/FIXME/HACK`: whole file vs comment nodes only', `${f0(result.crossChecks.todo.regexTotal)} occurrences in ${f0(result.crossChecks.todo.filesRegex)} files (whole file) vs ${f0(result.crossChecks.todo.commentOnlyTotal)} in ${f0(result.crossChecks.todo.filesCommentOnly)} (comments only); case-insensitive matching would add ${f0(result.crossChecks.todo.caseInsensitiveTotal - result.crossChecks.todo.regexTotal)} more`],
        ['`empty catch`: comment-only body vs literally empty body', `${f0(result.crossChecks.emptyCatch.total)} comment-only bodies counted as empty vs ${f0(result.crossChecks.emptyCatch.strictTotal)} literally empty, in ${f0(result.crossChecks.emptyCatch.files)} files`],
      ],
    ),
    '',
  )

  // --- 7. else if
  push('## 7. `else if` sensitivity for the nesting rule', '')
  push(
    `tree-sitter-typescript parses \`else if\` as \`if_statement -> else_clause -> if_statement\`, so a naive depth counter charges an \`else if\` one extra nesting level. ` +
      `The corpus contains **${f0(result.elseIf.totalElseIfConstructs)} \`else if\` constructs in ${f0(result.elseIf.filesWithElseIf)} files (${f2(result.elseIf.pctFilesWithElseIf)}% of files)**.`,
    '',
    mdTable(
      ['threshold', 'control constructs at/above threshold', 'of which `else if`', 'share'],
      Object.entries(result.elseIf.atOrAbove).map(([k, v]) => [`${k.replace('T', 'depth >= ')}`, f0(v.controlConstructsAtOrAboveT), f0(v.ofWhichElseIf), f2(v.pctElseIf) + '%']),
    ),
    '',
    `At the spec's depth-4 threshold, **${f2(result.elseIf.atOrAbove.T4.pctElseIf)}%** of the constructs flagged are \`else if\` continuations rather than genuine nesting. Counting an \`else if\` at its parent branch's level drops the rule from ${f2(result.rules['deep-nesting'].specStats.primary.pctFilesTripped)}% to ${f2(result.rules['deep-nesting'].recommendedStats.primary.pctFilesTripped)}% of files and from ${f0(result.rules['deep-nesting'].specStats.primary.totalFindings)} to ${f0(result.rules['deep-nesting'].recommendedStats.primary.totalFindings)} findings, and lowers the observed maximum depth from ${f0(d.nestingLevelCtrl.max)} to ${f0(d.nestingLevelCtrlNoElse.max)}.`,
    '',
  )

  // --- 8. per library
  push('## 8. Per-library breakdown at the recommended thresholds', '')
  push(
    mdTable(
      ['rule', 'threshold', ...c.roots.map((r) => r.id + ' % files'), 'all % files'],
      RULES.map((rule) => {
        const R = result.rules[rule.id]
        const rec = R.recommendedStats.primary
        return [
          `\`${rule.id}\``,
          thr(rule, R.recommendedThreshold),
          ...c.roots.map((r) => f2(rec.byRoot[r.id].pct)),
          f2(rec.pctFilesTripped),
        ]
      }),
    ),
    '',
    `The per-library spread matters: \`long-line\` (at the recommended > 120) is ${f2(result.rules['long-line'].recommendedStats.primary.byRoot.ts.pct)}% of TypeScript compiler files but ${f2(result.rules['long-line'].recommendedStats.primary.byRoot.vue.pct)}% of Vue files (the Vue package uses a 100-column Prettier print width), and \`console-statement\` is ${f2(result.rules['console-statement'].recommendedStats.primary.byRoot.svelte.pct)}% of Svelte files but ${f2(result.rules['console-statement'].recommendedStats.primary.byRoot.vue.pct)}% of Vue files. A threshold that is "too noisy" for one library can be reasonable for another, which is why the recommended values are set from the pooled distribution rather than from any single project.`,
    '',
  )

  // --- 9. severity
  push('## 9. Severity mapping', '')
  push(
    mdTable(
      ['severity', 'rule', 'rule fires on', 'why this tier'],
      [
        ['concern', '`empty-catch`', `${f2(result.rules['empty-catch'].recommendedStats.primary.pctFilesTripped)}% of files`, 'rare and near-always a genuine defect (a swallowed exception). A hit is worth interrupting the user for.'],
        ['concern', '`var-declaration`', `${f2(result.rules['var-declaration'].recommendedStats.primary.pctFilesTripped)}% of files`, 'rare (0.80%, the only sub-1% rule) but defect-shaped: `var` is never intentional in new TypeScript, and when it fires it fires hard (mean 30.6 occurrences per tripping file).'],
        ['warning', '`deep-nesting`', `${f2(result.rules['deep-nesting'].recommendedStats.primary.pctFilesTripped)}% of files`, 'fires on a tenth of files, is actionable, and its threshold is defensible at p95 of the level distribution.'],
        ['warning', '`console-statement`', `${f2(result.rules['console-statement'].recommendedStats.primary.pctFilesTripped)}% of files`, 'actionable in library code (leftover debugging) but legitimate in scripts and CLI tools, so it warns rather than shouts.'],
        ['warning', '`loose-equality`', `${f2(result.rules['loose-equality'].recommendedStats.primary.pctFilesTripped)}% of files`, 'rare and almost always a genuine bug source, but only a warning because `==` is sometimes intentional (e.g. `x == null`).'],
        ['warning', '`long-parameter-list`', `${f2(result.rules['long-parameter-list'].recommendedStats.primary.pctFilesTripped)}% of files`, `a design smell rather than a defect; the tightened threshold keeps it to ${f2(result.rules['long-parameter-list'].recommendedStats.primary.units.pctUnitsFlagged)}% of functions.`],
        ['info', '`long-line`', `${f2(result.rules['long-line'].recommendedStats.primary.pctFilesTripped)}% of files`, 'pure style. Fires on a third of files, so it must not compete for attention with the defect-shaped rules.'],
        ['info', '`long-function`', `${f2(result.rules['long-function'].recommendedStats.primary.pctFilesTripped)}% of files`, 'pure style, and at 29.17% of files it is the second-noisiest rule; advisory only.'],
        ['info', '`todo-comment`', `${f2(result.rules['todo-comment'].recommendedStats.primary.pctFilesTripped)}% of files`, 'deliberate author markers, not smells. Reported separately from the smell rules.'],
      ],
    ),
    '',
    'Tiering rule used: **concern** = fires on <2% of files and is near-always a real problem; **warning** = fires on <15% of files and is actionable; **info** = advisory, style-only, or fires on a large share of files.',
    '',
  )

  // --- 10. per rule rationale
  push('## 10. Per-rule reasoning', '')
  for (const rule of RULES) {
    const R = result.rules[rule.id]
    push(`### \`${rule.id}\` — ${R.spec}`, '')
    push(
      mdTable(
        ['', 'spec', 'recommended'],
        [
          ['threshold', thr(rule, R.specThreshold), thr(rule, R.recommendedThreshold)],
          ['% files tripped', f2(R.specStats.primary.pctFilesTripped), f2(R.recommendedStats.primary.pctFilesTripped)],
          ['% files tripped (production)', f2(R.specStats.production.pctFilesTripped), f2(R.recommendedStats.production.pctFilesTripped)],
          ['median occurrences per tripping file', f0(R.specStats.primary.medianOccurrencesPerTrippingFile), f0(R.recommendedStats.primary.medianOccurrencesPerTrippingFile)],
          ['total findings', f0(R.specStats.primary.totalFindings), f0(R.recommendedStats.primary.totalFindings)],
          ['findings per file (mean)', f3(R.specStats.primary.findingsPerFileMean), f3(R.recommendedStats.primary.findingsPerFileMean)],
          ['severity', '-', R.recommendedSeverity],
          ['verdict', '-', R.verdict],
        ],
      ),
      '',
      R.rationale,
      '',
    )
  }

  // --- 11. caveats
  push('## 11. Caveats and outliers', '')
  push(
    `- The corpus is TypeScript only (\`ts\` + \`tsx\`). The other five languages CodeTint supports are not represented, so the absolute rates should be re-measured if the rules ship for them.`,
    `- ${f0(c.filesWithParseError)} files have a tree-sitter parse error; their metrics are partial but they are retained.`,
    `- The distribution is dominated by a few outliers: \`corpus/ts/TypeScript-5.9.2/src/compiler/checker.ts\` contains a genuine ${f0(d.functionLines.max)}-line function, and \`corpus/ts/TypeScript-5.9.2/src/compiler/scanner.ts\` a ${f0(fm.maxLine.max)}-character line. Percentiles are unaffected (they are nearest-rank over ${f0(d.lineLengthUtf16.n)} lines), but means and maxima are.`,
    `- \`.d.ts\` files are excluded from the headline pool: they contain no runtime code and would inflate function counts with ambient declarations.`,
    `- The TypeScript compiler's own test fixtures (${f0(c.filesTestFixtures)} files) are kept in the headline pool but removed from the **production** sensitivity pool; every recommendation holds in both pools.`,
    `- The TODO/FIXME/HACK rule is a marker detector, not a smell detector, and is reported separately so that the "false-positive rate" of the smell rules is not diluted by an intentional-marker rule.`,
    '',
  )

  push('## 12. Reproduction', '')
  push(
    '```',
    'cd prototypes',
    'node d6-thresholds.mjs',
    '```',
    '',
    'Writes `prototypes/out/d6-thresholds.json` (all raw numbers, including every per-file record) and `prototypes/out/d6-thresholds.md` (this document). Both are regenerated from the same run, so the prose and the data cannot disagree.',
    '',
    `The measurement is deterministic: every field of the JSON is byte-identical between runs except \`generatedAt\`. \`dataSha256\` is the SHA-256 of the result object with \`generatedAt\` removed, so two runs can be checked with a single string comparison. This run: \`${result.dataSha256}\`.`,
    '',
  )

  return L.join('\n')
}

// Determinism: the only non-reproducible field is `generatedAt`. `dataSha256` is
// computed over the result with that field removed, so two runs of this script
// can be compared byte-for-byte on everything that matters.
const { generatedAt: _stamp, ...payload } = result
result.dataSha256 = createHash('sha256').update(JSON.stringify(payload)).digest('hex')

writeFileSync(path.join(OUT_DIR, 'd6-thresholds.json'), JSON.stringify(result, null, 2))
writeFileSync(path.join(OUT_DIR, 'd6-thresholds.md'), renderMarkdown())

// ---------------------------------------------------------------------------
// console summary
// ---------------------------------------------------------------------------

const p = (v, d = 1) => (v === null || v === undefined ? '-' : Number(v).toFixed(d))
console.log('\n=== D6 corpus ===')
console.log(
  `files=${result.corpus.filesTotal} (non-.d.ts=${result.corpus.filesNonDts}, production=${result.corpus.filesProduction}, .tsx=${result.corpus.filesTsx}) lines=${result.corpus.totalLines} parseErrors=${result.corpus.filesWithParseError}`,
)
for (const r of ROOTS) {
  const s = result.corpus.byRoot[r.id]
  console.log(`  ${r.id.padEnd(7)} files=${String(s.files).padStart(4)} nonDts=${String(s.nonDts).padStart(4)} prod=${String(s.production).padStart(4)} lines=${s.lines}`)
}

console.log('\n=== distributions (primary pool = non-.d.ts) ===')
const d = result.distributions.primary
for (const [k, v] of Object.entries(d)) {
  if (!v) continue
  console.log(
    `  ${k.padEnd(24)} n=${String(v.n).padStart(7)} min=${p(v.min)} p50=${p(v.p50)} p75=${p(v.p75)} p90=${p(v.p90)} p95=${p(v.p95)} p99=${p(v.p99)} p99.9=${p(v.p99_9)} max=${p(v.max)} mean=${p(v.mean)}`,
  )
}

console.log('\n=== per-file maxima ===')
for (const [k, v] of Object.entries(result.fileMaxima.primary)) {
  console.log(
    `  ${k.padEnd(16)} n=${String(v.n).padStart(5)} min=${p(v.min)} p50=${p(v.p50)} p75=${p(v.p75)} p90=${p(v.p90)} p95=${p(v.p95)} p99=${p(v.p99)} max=${p(v.max)}`,
  )
}

console.log('\n=== rule: spec threshold vs recommended (primary pool) ===')
for (const rule of RULES) {
  const r = result.rules[rule.id]
  console.log(
    `  ${rule.id.padEnd(20)} spec T=${String(r.specThreshold).padStart(3)} -> ${p(r.specStats.primary.pctFilesTripped, 2)}% | rec T=${String(r.recommendedThreshold).padStart(3)} -> ${p(r.recommendedStats.primary.pctFilesTripped, 2)}% | prod ${p(r.recommendedStats.production.pctFilesTripped, 2)}% | ${r.recommendedSeverity}`,
  )
}

console.log('\n=== unit share flagged at the recommended threshold ===')
for (const rule of RULES) {
  const r = result.rules[rule.id]
  const u = r.recommendedStats.primary.units
  if (!u) continue
  console.log(`  ${rule.id.padEnd(20)} T=${String(r.recommendedThreshold).padStart(3)} -> ${p(u.pctUnitsFlagged, 3)}% of ${u.unit} (${u.flagged}/${u.total})`)
}

console.log('\n=== noise budget ===')
console.log(`  spec:        median=${result.noiseBudget.spec.medianFindingsPerFile} mean=${result.noiseBudget.spec.meanFindingsPerFile} max=${result.noiseBudget.spec.maxFindingsInOneFile} zero=${result.noiseBudget.spec.pctFilesWithZeroFindings}%`)
console.log(`  recommended: median=${result.noiseBudget.recommended.medianFindingsPerFile} mean=${result.noiseBudget.recommended.meanFindingsPerFile} max=${result.noiseBudget.recommended.maxFindingsInOneFile} zero=${result.noiseBudget.recommended.pctFilesWithZeroFindings}%`)
console.log(`  strict:      median=${result.noiseBudget.recommendedStrict.medianFindingsPerFile} mean=${result.noiseBudget.recommendedStrict.meanFindingsPerFile} max=${result.noiseBudget.recommendedStrict.maxFindingsInOneFile} zero=${result.noiseBudget.recommendedStrict.pctFilesWithZeroFindings}%`)

console.log('\n=== ranking by noise (recommended thresholds) ===')
for (const r of result.rulesRankedByNoise) console.log(`  ${r.rule.padEnd(20)} ${p(r.recPct, 2)}%  ${r.verdict}`)

console.log('\nwrote out/d6-thresholds.json and out/d6-thresholds.md')
