/**
 * D2c - per-language tint coverage.
 *
 * D2b proved every grammar loads and every query stack compiles. The open
 * question was whether the ROLE MODEL works for all nine languages or only
 * for the ones the community set was written for. HTML was the red flag
 * (3 captures for a whole document).
 *
 * This measures, per language, over a real sample:
 *   - how many leaves get a role at all
 *   - which roles are reachable
 *   - which community capture names land on leaves with NO role (leaks)
 *
 * The role table in lib/roles.mjs is code-shaped. Markup, data and config
 * languages need their own capture names mapped onto the same 17 roles.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery } from './lib/rewrite.mjs'
import { paintTree, ruleFor, ROLES } from './lib/roles.mjs'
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

/** every capture name seen anywhere in the community set, per language */
const seenCaptures = new Map()

const results = {}
for (const [lang, cfg] of Object.entries(LANG_CONFIG)) {
  const parser = new Parser()
  const language = await Language.load(new Uint8Array(readFileSync(path.resolve(cfg.wasm))))
  parser.setLanguage(language)

  const sample = SAMPLES[lang]
  const source = sample.startsWith('corpus/') ? readFileSync(path.resolve(sample), 'utf8') : sample
  const tree = parser.parse(source)

  const tintSource = cfg.tint.map((p) => rewriteQuery(readFileSync(path.join('queries', p), 'utf8'))).join('\n')
  const query = new Query(language, tintSource)

  const capsByNode = new Map()
  const capNameCount = new Map()
  for (const cap of query.captures(tree.rootNode)) {
    if (!capsByNode.has(cap.node.id)) capsByNode.set(cap.node.id, [])
    capsByNode.get(cap.node.id).push(cap.name)
    capNameCount.set(cap.name, (capNameCount.get(cap.name) ?? 0) + 1)
  }
  seenCaptures.set(lang, [...capNameCount.entries()].sort((a, b) => b[1] - a[1]))

  const painted = paintTree(tree.rootNode, capsByNode, { restrictions: cfg.restrictions })

  results[lang] = {
    sample: SAMPLES[lang],
    bytes: source.length,
    leaves: painted.stats.leaves,
    segments: painted.segments.length,
    colouredPct: painted.stats.colouredPct,
    unknownPct: painted.stats.unknownPct,
    roleCounts: painted.stats.roleCounts,
    rolesPresent: ROLES.filter((r) => painted.stats.roleCounts[r]),
    rolesMissing: ROLES.filter((r) => !painted.stats.roleCounts[r]),
    topUnknownNodeTypes: painted.stats.topUnknownNodeTypes,
    unmappedCaptures: painted.stats.unmappedCaptures,
    captureNames: [...capNameCount.entries()].sort((a, b) => b[1] - a[1]),
  }

  console.log(`\n== ${lang} ==`)
  console.log(
    `   leaves ${painted.stats.leaves}  segments ${painted.segments.length}  coloured ${painted.stats.colouredPct}%  unknown ${painted.stats.unknownPct}%`,
  )
  console.log('   roles:', Object.entries(painted.stats.roleCounts).map(([r, c]) => `${r}:${c}`).join(' '))
  if (painted.stats.unmappedCaptures.length) {
    console.log('   unmapped:', painted.stats.unmappedCaptures.map((u) => `${u.capture}:${u.count}`).join(' '))
  }
  if (painted.stats.topUnknownNodeTypes.length) {
    console.log('   top unknown:', painted.stats.topUnknownNodeTypes.map((u) => `${u.type}:${u.count}`).join(' '))
  }
  console.log('   missing roles:', results[lang].rolesMissing.join(', ') || '(none)')
}

writeFileSync(path.resolve('out/d2c-tint-coverage.json'), JSON.stringify({ results, seenCaptures: Object.fromEntries(seenCaptures) }, null, 2))
console.log('\nwrote out/d2c-tint-coverage.json')
