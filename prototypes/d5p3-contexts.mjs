/**
 * D5 improvement pass - diagnostic.
 *
 * For every hard-disagreement class in out/d5-oracle.json, print a few real
 * examples with:
 *   - the tree-sitter ancestor chain of the identifier
 *   - every capture attached to the node
 * so the authored query rules can be written against the real shapes.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery } from './lib/rewrite.mjs'

const HERE = process.cwd()
const QDIR = path.join(HERE, 'queries')
const WASM = {
  typescript: 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm',
  tsx: 'node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm',
}
const TINT_PARTS = {
  typescript: [
    'nvim/ecma__highlights.scm',
    'nvim/typescript__highlights.scm',
    'nvim/ecma__locals.scm',
    'nvim/typescript__locals.scm',
    'authored/typescript.scm',
  ],
  tsx: [
    'nvim/ecma__highlights.scm',
    'nvim/typescript__highlights.scm',
    'nvim/jsx__highlights.scm',
    'nvim/ecma__locals.scm',
    'nvim/typescript__locals.scm',
    'authored/typescript.scm',
  ],
}

await Parser.init()
const parsers = {}
for (const [lang, rel] of Object.entries(WASM)) {
  const p = new Parser()
  const language = await Language.load(new Uint8Array(readFileSync(path.join(HERE, rel))))
  p.setLanguage(language)
  parsers[lang] = p
  parsers[lang]._language = language
}

const queries = {}
for (const lang of Object.keys(WASM)) {
  const source = TINT_PARTS[lang]
    .map((p) => rewriteQuery(readFileSync(path.join(QDIR, p), 'utf8')))
    .join('\n')
  queries[lang] = new Query(parsers[lang]._language, source)
}

const j = JSON.parse(readFileSync(path.join(HERE, 'out/d5-oracle.json'), 'utf8'))
const hard = j.baseline.disagreements.filter((d) => !d.oracleAlt || d.oracleAlt !== d.ts)

// group by class
const byClass = new Map()
for (const d of hard) {
  const key = `${d.oracle}->${d.ts} [${d.tsCapture}] ${d.oracleWhy} / ${d.tsNodeType}`
  if (!byClass.has(key)) byClass.set(key, [])
  byClass.get(key).push(d)
}

const sorted = [...byClass.entries()].sort((a, b) => b[1].length - a[1].length)
console.log(`hard disagreements: ${hard.length} in ${sorted.length} classes\n`)

const treeCache = new Map()
function getTree(lang, file) {
  const key = `${lang}|${file}`
  if (!treeCache.has(key)) {
    const text = readFileSync(file, 'utf8')
    treeCache.set(key, { text, tree: parsers[lang].parse(text) })
  }
  return treeCache.get(key)
}

function langOf(d) {
  return d.file.endsWith('.tsx') ? 'tsx' : 'typescript'
}

for (const [cls, items] of sorted) {
  console.log('='.repeat(100))
  console.log(`${items.length}  ${cls}`)
  const shown = items.slice(0, 3)
  for (const d of shown) {
    const lang = langOf(d)
    const { text, tree } = getTree(lang, d.file)
    const q = queries[lang]
    const capsByNode = new Map()
    for (const cap of q.captures(tree.rootNode)) {
      if (!capsByNode.has(cap.node.id)) capsByNode.set(cap.node.id, [])
      capsByNode.get(cap.node.id).push(cap.name)
    }
    // find the node at d.start
    let node = tree.rootNode
    const target = d.start
    let found = null
    const walk = (n) => {
      if (found) return
      if (n.startIndex <= target && target < n.endIndex) {
        if (n.childCount === 0) {
          found = n
          return
        }
        for (let i = 0; i < n.childCount; i++) walk(n.child(i))
      }
    }
    walk(tree.rootNode)
    if (!found) {
      console.log('  (node not found)')
      continue
    }
    const chain = []
    let cur = found
    while (cur) {
      chain.push(cur.type)
      cur = cur.parent
    }
    console.log(`  file=${d.file}`)
    console.log(`  text=${JSON.stringify(d.text)} oracle=${d.oracle} ts=${d.ts} capture=${d.tsCapture}`)
    console.log(`  node.type=${found.type}  captures=${JSON.stringify(capsByNode.get(found.id) ?? [])}`)
    console.log(`  chain=${chain.join(' < ')}`)
    console.log(`  snippet=${d.snippet}`)
  }
  console.log()
}
