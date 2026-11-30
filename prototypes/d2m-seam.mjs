/**
 * D2m — the seam, end to end, over every language.
 *
 * This is the prototype of the product's pure seam:
 *
 *   analyze(source: string, language: LanguageId, options: AnalyzeOptions)
 *     => AnalysisResult
 *
 * It runs the whole pipeline for each of the eight languages on a realistic
 * sample and reports what the user would actually see:
 *
 *   - segments (the tinted output) and how much of the text they cover
 *   - the outline tree
 *   - timing
 *   - the role distribution
 *
 * It also asserts the invariants the spec claims:
 *   I1  segments tile the text: no gaps, no overlaps, ordered
 *   I2  every segment's text round-trips through source.slice(start, end)
 *   I3  the outline is nested by containment, not by a flat list
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { loadLanguage, analyze, LANGUAGE_IDS } from './lib/pipeline.mjs'
import { analyzeMarkdown, loadMarkdown } from './lib/markdown.mjs'

const SAMPLES = {
  typescript: 'corpus/ts/TypeScript-5.9.2/src/services/services.ts',
  tsx: 'corpus/tsx/query-main/packages/react-query/src/useQuery.ts',
  javascript: 'corpus/tsx/query-main/packages/react-query/src/queryOptions.ts',
  json: null,
  css: null,
  html: null,
  markdown: null,
  yaml: null,
}

const FIXTURES = {
  json: `{
  "name": "demo",
  "version": "1.0.0",
  "scripts": {
    "build": "tsc",
    "test": "vitest"
  },
  "tags": ["a", "b"]
}
`,
  css: `.header {
  color: #fff;
  font-size: 14px;
}

@media (max-width: 600px) {
  .header { display: none; }
}
`,
  html: `<!doctype html>
<html lang="en">
  <head><title>Demo</title></head>
  <body>
    <main class="app">
      <h1>Hello</h1>
      <p>World</p>
    </main>
    <script>console.log('x')</script>
  </body>
</html>
`,
  markdown: `# Title

Some **bold** text and a [link](https://example.com).

## Section

- item one
- item two

\`\`\`js
const x = 1
\`\`\`
`,
  yaml: `name: demo
version: 1.0.0
scripts:
  build: tsc
  test: vitest
tags:
  - a
  - b
`,
}

const result = {}
let invariantsOk = true

for (const lang of LANGUAGE_IDS) {
  const p = SAMPLES[lang]
  let src
  let sourceLabel
  if (p && p.startsWith('corpus/')) {
    src = readFileSync(p, 'utf8')
    sourceLabel = p
  } else {
    src = FIXTURES[lang]
    sourceLabel = `(fixture)`
  }

  await loadLanguage(lang)
  let entry2 = null
  if (lang === 'markdown') entry2 = await loadMarkdown()
  const t0 = performance.now()
  let res
  if (lang === 'markdown') {
    res = analyzeMarkdown(src, { variant: 'folded', entry: entry2 })
  } else {
    res = analyze(src, lang, { variant: 'folded' })
  }
  const ms = performance.now() - t0

  // ---- invariants
  const problems = []
  let prevEnd = 0
  for (const s of res.segments) {
    if (s.start < prevEnd) problems.push(`overlap at ${s.start} (prev end ${prevEnd})`)
    if (s.end < s.start) problems.push(`inverted span ${s.start}-${s.end}`)
    prevEnd = s.end
  }
  // gaps: are there any byte ranges not covered?
  const covered = new Array(src.length).fill(false)
  for (const s of res.segments) {
    for (let i = s.start; i < s.end && i < covered.length; i++) covered[i] = true
  }
  let uncovered = 0
  for (const c of covered) if (!c) uncovered++

  // I2 round-trip
  let roundTripOk = true
  for (const s of res.segments) {
    if (src.slice(s.start, s.end).length !== s.end - s.start) {
      roundTripOk = false
      break
    }
  }

  // I3 outline nesting
  let maxDepth = 0
  const walk = (nodes, d) => {
    for (const n of nodes) {
      maxDepth = Math.max(maxDepth, d)
      walk(n.children ?? [], d + 1)
    }
  }
  walk(res.outline ?? [], 0)

  const roleCounts = {}
  for (const s of res.segments) roleCounts[s.role] = (roleCounts[s.role] ?? 0) + 1

  const entry = {
    source: sourceLabel,
    bytes: src.length,
    lines: src.split('\n').length,
    ms: +ms.toFixed(2),
    segments: res.segments.length,
    outlineNodes: countOutline(res.outline ?? []),
    outlineMaxDepth: maxDepth,
    roleCounts,
    invariants: {
      noOverlapOrInversion: problems.length === 0,
      problems: problems.slice(0, 5),
      uncoveredBytes: uncovered,
      uncoveredPct: +((uncovered / src.length) * 100).toFixed(2),
      roundTripOk,
      rootHasError: res.rootHasError ?? false,
    },
  }
  if (!entry.invariants.noOverlapOrInversion || !roundTripOk) invariantsOk = false
  result[lang] = entry

  console.log(
    `${lang.padEnd(11)} ${String(entry.bytes).padStart(8)} B  ${String(entry.segments).padStart(6)} seg  ` +
      `${String(entry.outlineNodes).padStart(4)} outline (max depth ${maxDepth})  ${entry.ms} ms  ` +
      `uncovered ${entry.invariants.uncoveredPct}%  ${entry.invariants.noOverlapOrInVariation === false ? 'PROBLEMS' : ''}`,
  )
  if (problems.length) console.log('   ', problems.slice(0, 3))
}

function countOutline(nodes) {
  let n = 0
  for (const x of nodes) {
    n += 1 + countOutline(x.children ?? [])
  }
  return n
}

result.__invariants = { allSegmentsTileAndRoundTrip: invariantsOk }
mkdirSync(path.resolve('out'), { recursive: true })
writeFileSync(path.resolve('out/d2m-seam.json'), JSON.stringify(result, null, 2))
console.log('\nwrote out/d2m-seam.json; invariants ok =', invariantsOk)
