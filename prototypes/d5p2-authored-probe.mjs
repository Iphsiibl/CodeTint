/**
 * D5 improvement pass - probe 2.
 *
 * Answers the remaining questions the patched authored query files depend on:
 *   Q1  does web-tree-sitter support #match? (regex on the capture text)?
 *   Q2  what node type is `Object` in a TYPE position (TS)?
 *   Q3  does the TS grammar use function_signature for overloads and
 *       abstract_class_declaration for abstract classes?
 *   Q4  what node type + capture does a JSX element name have, in tsx?
 *   Q5  which capture names already exist in the community set that could
 *       collide with a namespaced authored capture?
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery } from './lib/rewrite.mjs'

const HERE = process.cwd()
const WASM = {
  typescript: 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm',
  tsx: 'node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm',
}
const PARTS = {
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
const QDIR = path.join(HERE, 'queries')

await Parser.init()
const parsers = {}
const languages = {}
for (const [lang, rel] of Object.entries(WASM)) {
  const p = new Parser()
  const language = await Language.load(new Uint8Array(readFileSync(path.join(HERE, rel))))
  p.setLanguage(language)
  parsers[lang] = p
  languages[lang] = language
}

function stackSource(lang) {
  return PARTS[lang]
    .map((p) => rewriteQuery(readFileSync(path.join(QDIR, p), 'utf8')))
    .join('\n')
}

function capsFor(lang, source) {
  const q = new Query(languages[lang], stackSource(lang))
  const tree = parsers[lang].parse(source)
  const byNode = new Map()
  for (const c of q.captures(tree.rootNode)) {
    if (!byNode.has(c.node.id)) byNode.set(c.node.id, [])
    byNode.get(c.node.id).push(c.name)
  }
  return { tree, byNode }
}

function leafInfo(tree, byNode) {
  const out = []
  const walk = (n) => {
    if (n.childCount === 0) {
      out.push({
        text: n.text,
        type: n.type,
        start: n.startPosition,
        captures: byNode.get(n.id) ?? [],
      })
      return
    }
    for (let i = 0; i < n.childCount; i++) walk(n.child(i))
  }
  walk(tree.rootNode)
  return out
}

console.log('=== Q1: does web-tree-sitter support #match? ===')
try {
  const q = new Query(languages.typescript, '((identifier) @caps (#match? @caps "^[A-Z]"))')
  const tree = parsers.typescript.parse('const Foo = 1; const bar = 2;')
  const caps = q.captures(tree.rootNode)
  console.log('compiled OK, captures:', caps.map((c) => `${c.name}=${c.node.text}`))
  console.log(
    '=> #match? works, case-sensitive regex on the capture text:',
    caps.length === 1 && caps[0].node.text === 'Foo',
  )
} catch (e) {
  console.log('#match? FAILED:', String(e))
}

console.log('\n=== Q2: `Object` in a type position ===')
{
  const src = 'let a: Object;\nlet b = Object.keys({});\n'
  const { tree, byNode } = capsFor('typescript', src)
  for (const l of leafInfo(tree, byNode)) {
    if (l.text === 'Object') {
      console.log(
        `  text=${l.text} type=${l.type} row=${l.start.row} captures=${JSON.stringify(l.captures)}`,
      )
    }
  }
}

console.log('\n=== Q3: overload signatures + abstract classes ===')
{
  const src = [
    'export function over(a: string): void;',
    'export function over(a: number): void;',
    'export function over(a: any): void { return; }',
    'export abstract class Abs { abstract m(): void; }',
    'declare module "mod" { export const x: number; }',
  ].join('\n')
  const { tree, byNode } = capsFor('typescript', src)
  const seen = new Set()
  const walk = (n, depth) => {
    if (seen.has(n.id)) return
    seen.add(n.id)
    if (n.type.includes('function') || n.type.includes('class') || n.type.includes('module')) {
      console.log(
        `  ${'  '.repeat(depth)}${n.type}  [${n.startPosition.row}:${n.startPosition.column}] name=${
          n.childForFieldName('name')?.text ?? '-'
        } nameType=${
          n.childForFieldName('name')?.type ?? '-'
        } captures=${JSON.stringify(byNode.get(n.id) ?? [])}`,
      )
    }
    for (let i = 0; i < n.childCount; i++) walk(n.child(i), depth + 1)
  }
  walk(tree.rootNode, 0)
}

console.log('\n=== Q4: JSX element names (tsx) ===')
{
  const src = [
    'const a = <div className="x">{y}</div>;',
    'const b = <Button onClick={handle} />;',
  ].join('\n')
  const { tree, byNode } = capsFor('tsx', src)
  const seen = new Set()
  const walk = (n, depth) => {
    if (seen.has(n.id)) return
    seen.add(n.id)
    if (n.type.startsWith('jsx_')) {
      console.log(
        `  ${'  '.repeat(depth)}${n.type}  [${n.startPosition.row}:${n.startPosition.column}] text=${
          n.text.length > 40 ? n.text.slice(0, 40) + '...' : n.text
        } name=${n.childForFieldName('name')?.text ?? '-'} nameType=${
          n.childForFieldName('name')?.type ?? '-'
        } captures=${JSON.stringify(byNode.get(n.id) ?? [])}`,
      )
    }
    for (let i = 0; i < n.childCount; i++) walk(n.child(i), depth + 1)
  }
  walk(tree.rootNode, 0)
}

console.log('\n=== Q5: capture names already in use (collision check) ===')
{
  const all = new Set()
  for (const lang of ['typescript', 'tsx']) {
    for (const p of PARTS[lang]) {
      const text = readFileSync(path.join(QDIR, p), 'utf8')
      for (const m of text.matchAll(/@([A-Za-z_][A-Za-z0-9_.-]*)/g)) all.add(m[1])
    }
  }
  const sorted = [...all].sort()
  console.log('total distinct capture names:', sorted.length)
  console.log(
    'collide with codetint.* namespace:',
    sorted.filter((n) => n.startsWith('codetint')),
  )
  console.log(
    'existing "undefined"/"codetint"-ish names:',
    sorted.filter((n) => /undefined|codetint/i.test(n)),
  )
  console.log('sample:', sorted.slice(0, 40).join(', '))
}
