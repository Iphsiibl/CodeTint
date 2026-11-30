/**
 * D2j - byte coverage vs leaf coverage, for every language.
 *
 * D2e reported LEAF coverage ("what fraction of tree leaves got a role").
 * That is the wrong metric for the user: what the user sees is BYTES. In
 * markdown especially, prose sits in gaps between leaves and is never
 * coloured - not because the model failed, but because prose is not code.
 *
 * This measures, per language:
 *   - leaf coverage      (leaves with a role / all leaves)
 *   - byte coverage      (bytes with a role / total bytes)
 *   - gap bytes          (bytes that belong to no leaf at all)
 *   - unknown bytes      (bytes inside a leaf whose role is 'unknown')
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { LANGUAGES, LANGUAGE_IDS, loadLanguage, analyze } from './lib/pipeline.mjs'
import { loadMarkdown, analyzeMarkdown } from './lib/markdown.mjs'

mkdirSync(path.resolve('out'), { recursive: true })
const out = { languages: {} }

/** the byte-level breakdown of a segment list */
function byteStats(source, segments) {
  const bytes = Buffer.byteLength(source, 'utf8')
  const role = new Uint8Array(bytes) // 0 = gap/unknown, 1 = coloured
  let coloured = 0
  let unknownBytes = 0
  for (const seg of segments) {
    const n = Math.max(0, Math.min(seg.end, bytes) - seg.start)
    if (seg.role === 'unknown') unknownBytes += n
    else coloured += n
  }
  // mark coloured bytes
  for (const seg of segments) {
    if (seg.role === 'unknown') continue
    for (let i = Math.max(0, seg.start); i < Math.min(seg.end, bytes); i++) role[i] = 1
  }
  let gapBytes = 0
  for (let i = 0; i < bytes; i++) if (!role[i]) gapBytes++
  return {
    bytes,
    colouredBytes: coloured,
    colouredBytePct: +((coloured / bytes) * 100).toFixed(2),
    unknownBytes,
    unknownBytePct: +((unknownBytes / bytes) * 100).toFixed(2),
    gapBytes,
    gapBytePct: +((gapBytes / bytes) * 100).toFixed(2),
  }
}

const SAMPLES = {
  typescript: `import { readFile } from 'node:fs/promises'

export interface Config {
  name: string
  retries: number
}

export class Runner {
  constructor(private readonly cfg: Config) {}

  async run(target: string): Promise<string> {
    const data = await readFile(target, 'utf8')
    if (data.length === 0) throw new Error('empty')
    return data.trim()
  }
}

const r = new Runner({ name: 'x', retries: 3 })
await r.run('./x.txt')
`,
  tsx: `import React, { useState } from 'react'

export function Counter({ start }: { start: number }) {
  const [n, setN] = useState(start)
  return (
    <button onClick={() => setN(n + 1)}>
      clicked {n} times
    </button>
  )
}
`,
  javascript: `const fs = require('fs')

function read(path) {
  try {
    return JSON.parse(fs.readFileSync(path, 'utf8'))
  } catch (e) {
    return null
  }
}

module.exports = { read }
`,
  json: `{
  "name": "codetint",
  "version": 1,
  "scripts": { "build": "vite build" },
  "keywords": ["format", "highlight"]
}
`,
  css: `:root {
  --bg: #fff;
  --fg: #111;
}

.card {
  background: var(--bg);
  color: var(--fg);
  padding: 1rem 2rem;
}

@media (min-width: 40rem) {
  .card { padding: 2rem 4rem; }
}
`,
  html: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>CodeTint</title>
    <link rel="stylesheet" href="/app.css" />
  </head>
  <body>
    <main class="app"><h1>Hello</h1><p>Text</p></main>
    <script type="module" src="/app.js"></script>
  </body>
</html>
`,
  yaml: `name: codetint
version: 1
on:
  push:
    branches: [main]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
`,
  markdown: `# Title

Some **bold** text, some *italic* text and \`inline code\`.

A [link](https://example.com) plus an ![image](./img.png).

- first item
- second item

\`\`\`js
const x = 1
\`\`\`

| a | b |
|---|---|
| 1 | 2 |
`,
}

for (const id of LANGUAGE_IDS) {
  await loadLanguage(id)
  const source = SAMPLES[id]
  for (const variant of ['code', 'folded']) {
    const result = analyze(source, id, { variant })
    const bs = byteStats(source, result.segments)
    out.languages[id] = out.languages[id] ?? {}
    out.languages[id][variant] = {
      label: LANGUAGES[id].label,
      segments: result.segments.length,
      leafColouredPct: result.stats.colouredPct,
      leafUnknownPct: result.stats.unknownPct,
      unknownExplicitLeaves: result.stats.unknownExplicit,
      unknownGapLeaves: result.stats.unknownGap,
      ...bs,
      roleCounts: result.stats.roleCounts,
    }
    console.log(
      `${(id + '/' + variant).padEnd(20)} leaf ${String(result.stats.colouredPct).padStart(6)}%  byte ${String(bs.colouredBytePct).padStart(6)}%  gap ${String(bs.gapBytePct).padStart(6)}%  unknown ${String(bs.unknownBytePct).padStart(6)}%`,
    )
  }
}

// ---- markdown with the two-pass pipeline ---------------------------------
{
  const entry = await loadMarkdown()
  const source = SAMPLES.markdown
  for (const variant of ['folded', 'extended']) {
    const r = analyzeMarkdown(source, { entry, variant })
    const bs = byteStats(source, r.segments)
    out.markdownTwoPass = out.markdownTwoPass ?? {}
    out.markdownTwoPass[variant] = {
      inlineFragments: r.inlineFragments,
      inlineCaptures: r.inlineCaptures,
      segments: r.segments.length,
      leafColouredPct: r.stats.colouredPct,
      unknownExplicitLeaves: r.stats.unknownExplicit,
      unknownGapLeaves: r.stats.unknownGap,
      ...bs,
      mergedOverlaps: r.stats.mergedOverlaps,
    }
    console.log(
      `markdown/${variant.padEnd(9)} leaf ${String(r.stats.colouredPct).padStart(6)}%  byte ${String(bs.colouredBytePct).padStart(6)}%  gap ${String(bs.gapBytePct).padStart(6)}%  unknown ${String(bs.unknownBytePct).padStart(6)}%`,
    )
  }
}

writeFileSync(path.resolve('out/d2j-byte-coverage.json'), JSON.stringify(out, null, 2))
console.log('\nwrote out/d2j-byte-coverage.json')
