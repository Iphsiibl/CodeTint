/**
 * D2k - what is still uncoloured, and WHY?
 *
 * D2j found residual `unknown` leaves in TSX. This classifies every unknown
 * leaf into one of two causes:
 *
 *   EXPLICIT - the community query attached `@none` to the node. nvim uses
 *              `@none` to mean "do not colour this region" (e.g. JSX text).
 *              For CodeTint this is a deliberate upstream choice, not a gap.
 *   GAP      - no capture resolved to the node or any ancestor, so the leaf
 *              is genuinely unclassified.
 *
 * Both are reported separately, because they need different fixes.
 *
 * BUG NOTE (learned the hard way): a leaf is coloured if its effective role
 * stack is non-empty. But a pushed role of 'unknown' (from `@none`) still
 * counts as "no colour" - so the test is `role === 'unknown'`, NOT
 * `stack.length === 0`. The first version of this script got that wrong and
 * reported 0 uncoloured leaves for TSX when the pipeline reported 3.
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { loadLanguage } from './lib/pipeline.mjs'
import { groupCaptures } from './lib/markdown.mjs'
import { effectiveCapture, ruleFor, IGNORED_CAPTURES } from './lib/roles.mjs'

mkdirSync(path.resolve('out'), { recursive: true })
const out = {}

const SAMPLES = {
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
`,
  css: `:root {
  --bg: #fff;
}

.card {
  background: var(--bg);
  padding: 1rem;
}
`,
  html: `<!doctype html>
<html lang="en">
  <head><title>CodeTint</title></head>
  <body><main class="app"><h1>Hello</h1><p>Text</p></main></body>
</html>
`,
}

for (const [id, source] of Object.entries(SAMPLES)) {
  const entry = await loadLanguage(id)
  const tree = entry.parser.parse(source)
  const caps = groupCaptures(entry.tintQuery, tree.rootNode)

  const unknown = []
  const unmapped = new Map()

  const visit = (node, stack) => {
    const names = caps.get(node.id)
    const eff = names?.length
      ? effectiveCapture(names, node.type, entry.cfg.restrictions ?? null, 'folded')
      : null
    if (names) {
      for (const n of names) {
        if (!IGNORED_CAPTURES.has(n) && !ruleFor(n, 'folded')) {
          unmapped.set(n, (unmapped.get(n) ?? 0) + 1)
        }
      }
    }
    const next = eff ? [...stack, { role: eff.role, from: node.type }] : stack
    if (node.childCount === 0) {
      const role = next.length ? next[next.length - 1].role : 'unknown'
      if (role === 'unknown') {
        unknown.push({
          cause: next.length ? 'EXPLICIT-none' : 'GAP',
          type: node.type,
          text: node.text.slice(0, 60),
          parentType: node.parent?.type ?? null,
          parentCaptures: caps.get(node.parent?.id) ?? [],
          capturesHere: names ?? [],
          ancestorChain: next.map((s) => `${s.from}:${s.role}`),
        })
      }
    } else {
      for (let i = 0; i < node.childCount; i++) visit(node.child(i), next)
    }
  }
  visit(tree.rootNode, [])

  const byCause = unknown.reduce((acc, u) => {
    acc[u.cause] = (acc[u.cause] ?? 0) + 1
    return acc
  }, {})
  out[id] = {
    unknownCount: unknown.length,
    byCause,
    unknownByType: Object.fromEntries(
      [...new Set(unknown.map((u) => u.type))].map((t) => [t, unknown.filter((u) => u.type === t).length]),
    ),
    unmappedCaptures: [...unmapped.entries()].map(([capture, count]) => ({ capture, count })),
    samples: unknown.slice(0, 20),
  }
  console.log(`\n=== ${id}: ${unknown.length} uncoloured leaves (${JSON.stringify(byCause)}) ===`)
  console.log('by type:', JSON.stringify(out[id].unknownByType))
  console.log('unmapped captures:', JSON.stringify(out[id].unmappedCaptures))
  for (const u of unknown.slice(0, 8)) {
    console.log(`   [${u.cause}] ${u.type.padEnd(18)} ${JSON.stringify(u.text)}  parent=${u.parentType} chain=${JSON.stringify(u.ancestorChain)}`)
  }
}

writeFileSync(path.resolve('out/d2k-unknown.json'), JSON.stringify(out, null, 2))
console.log('\nwrote out/d2k-unknown.json')
