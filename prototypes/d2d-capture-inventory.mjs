/**
 * Capture-name inventory across every fetched community query file.
 *
 * The role table must cover the WHOLE capture vocabulary, not just the names
 * that happen to show up in one sample. This lists every `@capture` in every
 * fetched file, grouped by set and file, so the role table can be designed
 * against the real vocabulary instead of against one fixture.
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs'
import path from 'node:path'

mkdirSync(path.resolve('out'), { recursive: true })

const QDIR = path.resolve('queries')
const inventory = {}
const globalCounts = new Map()

for (const set of readdirSync(QDIR, { withFileTypes: true })) {
  if (!set.isDirectory()) continue
  const files = readdirSync(path.join(QDIR, set.name)).filter((f) => f.endsWith('.scm'))
  const perSet = {}
  for (const f of files) {
    const text = readFileSync(path.join(QDIR, set.name, f), 'utf8')
    const names = new Set()
    for (const m of text.matchAll(/@([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*)/g)) {
      names.add(m[1])
    }
    perSet[f] = [...names].sort()
    for (const n of perSet[f]) globalCounts.set(n, (globalCounts.get(n) ?? 0) + 1)
  }
  inventory[set.name] = perSet
}

const sorted = [...globalCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
writeFileSync(path.resolve('out/capture-inventory.json'), JSON.stringify({ inventory, counts: sorted }, null, 2))

console.log(`distinct capture names across the community sets: ${sorted.length}\n`)
for (const [name, count] of sorted) {
  const files = []
  for (const set of Object.keys(inventory)) {
    for (const f of Object.keys(inventory[set])) {
      if (inventory[set][f].includes(name)) files.push(`${set}/${f}`)
    }
  }
  console.log(`${name.padEnd(34)} ${String(count).padStart(2)}  ${files.join(' ')}`)
}
console.log('\nwrote out/capture-inventory.json')
