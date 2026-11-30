/**
 * D2k2 - reconcile two conflicting numbers.
 *
 * d2j reported tsx leaf coverage 95.31 % (code) / 96.88 % (folded), but d2k
 * found ZERO uncoloured leaves in the same tsx sample. One of the two is
 * wrong. This prints both numbers side by side from the SAME code path so the
 * disagreement is visible, and then locates the leaf where they diverge.
 */
import { loadLanguage, analyze } from './lib/pipeline.mjs'
import { groupCaptures } from './lib/markdown.mjs'
import { effectiveCapture, IGNORED_CAPTURES } from './lib/roles.mjs'

const source = `import React, { useState } from 'react'

export function Counter({ start }: { start: number }) {
  const [n, setN] = useState(start)
  return (
    <button onClick={() => setN(n + 1)}>
      clicked {n} times
    </button>
  )
}
`

const entry = await loadLanguage('tsx')

for (const variant of ['code', 'folded']) {
  const r = analyze(source, 'tsx', { variant })
  console.log(
    `pipeline analyze  variant=${variant.padEnd(7)} leaves=${r.stats.leaves} coloured=${r.stats.coloured} colouredPct=${r.stats.colouredPct}% unknownPct=${r.stats.unknownPct}%`,
  )
  console.log(`   roleCounts: ${JSON.stringify(r.stats.roleCounts)}`)
  console.log(`   topUnknownNodeTypes: ${JSON.stringify(r.stats.topUnknownNodeTypes)}`)

  // independent re-implementation with the same stack rule
  const tree = entry.parser.parse(source)
  const caps = groupCaptures(entry.tintQuery, tree.rootNode)
  let leaves = 0
  let coloured = 0
  const unknown = []
  const visit = (node, stack) => {
    const names = caps.get(node.id)
    const eff = names?.length
      ? effectiveCapture(names, node.type, entry.cfg.restrictions ?? null, variant)
      : null
    const next = eff ? [...stack, eff.role] : stack
    if (node.childCount === 0) {
      leaves++
      if (next.length) coloured++
      else unknown.push({ type: node.type, text: node.text.slice(0, 40), parent: node.parent?.type })
    } else {
      for (let i = 0; i < node.childCount; i++) visit(node.child(i), next)
    }
  }
  visit(tree.rootNode, [])
  console.log(`   independent: leaves=${leaves} coloured=${coloured} (${((coloured / leaves) * 100).toFixed(2)}%) unknown=${unknown.length}`)
  if (unknown.length) console.log('   unknown leaves:', JSON.stringify(unknown.slice(0, 12)))
  console.log()
}

// Which nodes carry an unmapped capture?
{
  const tree = entry.parser.parse(source)
  const caps = groupCaptures(entry.tintQuery, tree.rootNode)
  const seen = new Map()
  for (const [, names] of caps) {
    for (const n of names) {
      if (!IGNORED_CAPTURES.has(n)) seen.set(n, (seen.get(n) ?? 0) + 1)
    }
  }
  console.log('all capture names on tsx sample:', JSON.stringify([...seen.entries()].sort((a, b) => b[1] - a[1])))
}
