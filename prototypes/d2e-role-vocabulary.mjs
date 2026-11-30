/**
 * D2e - the role vocabulary question, measured.
 *
 * D2c showed the 17 code roles cannot paint markup and data languages:
 * HTML reached 23.5% coloured leaves, Markdown 13.8%. Three options:
 *
 *   code     - keep the 17 code roles as they are; markup languages stay
 *              largely uncoloured
 *   folded   - keep the 17 roles, FOLD the markup captures onto them
 *              (tag -> keyword, tag.attribute -> property, ...)
 *   extended - keep the 17 roles AND add 8 markup roles, so headings, tags,
 *              links and code blocks get their own colours
 *
 * This measures all three over every language and reports the palette cost,
 * because the palette size is a product constraint, not an engineering one.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery } from './lib/rewrite.mjs'
import { paintTree, RULE_SETS } from './lib/roles.mjs'
import path from 'node:path'

await Parser.init()
mkdirSync(path.resolve('out'), { recursive: true })

const SAMPLES = {
  typescript: 'corpus/ts/TypeScript-5.9.2/src/compiler/program.ts',
  tsx: 'corpus/tsx/query-main/packages/react-query/src/useQuery.ts',
  javascript: `export function greet(name) {
  const msg = \`hello \${name}\`;
  console.log(msg);
  return msg;
}
class Box { constructor(v) { this.v = v; } get value() { return this.v; } }
const r = new Box(1);
const o = { a: 1, b: [2, 3], c: null, d: true };
`,
  json: `{
  "name": "codetint",
  "version": 1,
  "nested": { "ok": true, "list": [1, 2, 3], "nil": null }
}
`,
  css: `:root { --brand: #2f6f4f; }
.card { color: var(--brand); padding: 12px 16px; }
.card:hover { text-decoration: underline; }
@media (max-width: 600px) { .card { padding: 8px; } }
`,
  html: `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>CodeTint</title></head>
  <body><main class="wrap"><h1>Hello</h1><p>Text &amp; more</p></main></body>
</html>
`,
  markdown: `# Title

Some **bold** text with \`code\` and a [link](https://example.com).

- item one
- item two

\`\`\`js
const x = 1;
\`\`\`
`,
  yaml: `name: codetint
version: 1
nested:
  ok: true
  list:
    - 1
    - 2
  nil: null
`,
}

const LANG_CONFIG = {
  typescript: {
    wasm: 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm',
    tint: ['nvim/ecma__highlights.scm', 'nvim/typescript__highlights.scm', 'nvim/ecma__locals.scm', 'nvim/typescript__locals.scm', 'authored/typescript.scm'],
    restrictions: { type: ['type_identifier', 'predefined_type'] },
  },
  tsx: {
    wasm: 'node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm',
    tint: ['nvim/ecma__highlights.scm', 'nvim/typescript__highlights.scm', 'nvim/jsx__highlights.scm', 'nvim/ecma__locals.scm', 'nvim/typescript__locals.scm', 'authored/typescript.scm'],
    restrictions: { type: ['type_identifier', 'predefined_type'] },
  },
  javascript: {
    wasm: 'node_modules/tree-sitter-javascript/tree-sitter-javascript.wasm',
    tint: ['nvim/ecma__highlights.scm', 'nvim/javascript__highlights.scm', 'nvim/javascript__locals.scm'],
    restrictions: {},
  },
  json: {
    wasm: 'node_modules/tree-sitter-json/tree-sitter-json.wasm',
    tint: ['nvim/json__highlights.scm'],
    restrictions: {},
  },
  css: {
    wasm: 'node_modules/tree-sitter-css/tree-sitter-css.wasm',
    tint: ['nvim/css__highlights.scm'],
    restrictions: {},
  },
  html: {
    wasm: 'node_modules/tree-sitter-html/tree-sitter-html.wasm',
    tint: ['nvim/html__highlights.scm', 'nvim/html_tags__highlights.scm'],
    restrictions: {},
  },
  markdown: {
    wasm: 'vendor/tree-sitter-markdown.wasm',
    tint: ['nvim/markdown__highlights.scm'],
    restrictions: {},
  },
  yaml: {
    wasm: 'vendor/tree-sitter-yaml.wasm',
    tint: ['nvim/yaml__highlights.scm', 'nvim/yaml__locals.scm'],
    restrictions: {},
  },
}

const VARIANTS = ['code', 'folded', 'extended']

/** compiled query per language, so the three variants share it */
const compiled = {}
for (const [lang, cfg] of Object.entries(LANG_CONFIG)) {
  const parser = new Parser()
  const language = await Language.load(new Uint8Array(readFileSync(path.resolve(cfg.wasm))))
  parser.setLanguage(language)
  const source = cfg.tint.map((p) => rewriteQuery(readFileSync(path.join('queries', p), 'utf8'))).join('\n')
  const query = new Query(language, source)
  const sample = SAMPLES[lang]
  const text = sample.startsWith('corpus/') ? readFileSync(path.resolve(sample), 'utf8') : sample
  const tree = parser.parse(text)
  const capsByNode = new Map()
  for (const cap of query.captures(tree.rootNode)) {
    if (!capsByNode.has(cap.node.id)) capsByNode.set(cap.node.id, [])
    capsByNode.get(cap.node.id).push(cap.name)
  }
  compiled[lang] = { tree, capsByNode, restrictions: cfg.restrictions ?? null }
}

const results = {}
for (const variant of VARIANTS) {
  const perLang = {}
  const allRoles = new Set()
  let totalLeaves = 0
  let totalColoured = 0
  for (const [lang, c] of Object.entries(compiled)) {
    const painted = paintTree(c.tree.rootNode, c.capsByNode, {
      restrictions: c.restrictions,
      variant,
    })
    const s = painted.stats
    for (const r of Object.keys(s.roleCounts)) allRoles.add(r)
    totalLeaves += s.leaves
    totalColoured += s.leaves - (s.roleCounts.unknown ?? 0)
    perLang[lang] = {
      leaves: s.leaves,
      colouredPct: s.colouredPct,
      unknownPct: s.unknownPct,
      roleCounts: s.roleCounts,
      unmappedCaptures: s.unmappedCaptures,
      topUnknownNodeTypes: s.topUnknownNodeTypes,
    }
  }
  results[variant] = {
    perLang,
    aggregate: {
      leaves: totalLeaves,
      colouredPct: +((totalColoured / totalLeaves) * 100).toFixed(2),
      paletteSize: allRoles.size,
      palette: [...allRoles].sort(),
      ruleCount: RULE_SETS[variant].length,
    },
  }
  console.log(`\n== variant: ${variant} ==`)
  console.log(`   aggregate coloured ${results[variant].aggregate.colouredPct}%   palette ${results[variant].aggregate.paletteSize} roles   rules ${results[variant].aggregate.ruleCount}`)
  for (const [lang, v] of Object.entries(perLang)) {
    console.log(`   ${lang.padEnd(11)} coloured ${String(v.colouredPct).padStart(6)}%   ${Object.entries(v.roleCounts).map(([r, c]) => `${r}:${c}`).join(' ')}`)
  }
}

writeFileSync(path.resolve('out/d2e-role-vocabulary.json'), JSON.stringify(results, null, 2))
console.log('\nwrote out/d2e-role-vocabulary.json')
