/**
 * D2l — outline coverage per language.
 *
 * The tint channel is measured for all eight languages. The OUTLINE channel is
 * not: the prototype only has authored outline rules for TypeScript. This
 * script measures what outline each language can actually produce today, so
 * the spec states the real coverage instead of an aspiration.
 *
 * Sources tried per language:
 *   - the grammar's own queries/tags.scm (GitHub's code-nav convention)
 *   - the authored outline rules, where they exist
 *
 * Note on tags.scm compatibility: it uses predicates web-tree-sitter does not
 * implement (#not-eq?, #strip!, #select-adjacent!). Unknown predicates are
 * silently ignored, so the query compiles but the filters do not apply.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { Parser, Language } from 'web-tree-sitter'
import { rewriteQuery, predicateAudit } from './lib/rewrite.mjs'

await Parser.init()

const TAGS_FILES = {
  typescript: 'node_modules/tree-sitter-typescript/queries/tags.scm',
  javascript: 'node_modules/tree-sitter-javascript/queries/tags.scm',
}

const WASM = {
  typescript: 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm',
  tsx: 'node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm',
  javascript: 'node_modules/tree-sitter-javascript/tree-sitter-javascript.wasm',
  json: 'node_modules/tree-sitter-json/tree-sitter-json.wasm',
  css: 'node_modules/tree-sitter-css/tree-sitter-css.wasm',
  html: 'node_modules/tree-sitter-html/tree-sitter-html.wasm',
  markdown: 'vendor/tree-sitter-markdown.wasm',
  yaml: 'vendor/tree-sitter-yaml.wasm',
}

const AUTHORED = {
  typescript: ['queries/authored/typescript-outline.scm'],
  tsx: ['queries/authored/typescript-outline.scm'],
  javascript: ['queries/authored/javascript-outline.scm'],
  json: ['queries/authored/json-outline.scm'],
  css: ['queries/authored/css-outline.scm'],
  html: ['queries/authored/html-outline.scm'],
  markdown: ['queries/authored/markdown-outline.scm'],
  yaml: ['queries/authored/yaml-outline.scm'],
}

const SAMPLE = {
  typescript: 'corpus/ts/TypeScript-5.9.2/src/services/services.ts',
  tsx: 'corpus/tsx/query-main/packages/react-query/src/useQuery.ts',
  javascript: 'corpus/tsx/query-main/packages/react-query/src/queryOptions.ts',
  json: 'samples/sample.json',
  css: 'samples/sample.css',
  html: 'samples/sample.html',
  markdown: 'samples/sample.md',
  yaml: 'samples/sample.yaml',
}

const FIXTURES = {
  json: '{\n  "name": "x",\n  "list": [1, 2, 3],\n  "nested": { "a": true }\n}\n',
  css: '.a { color: red; }\n@media screen { .b { margin: 0; } }\n',
  html: '<!doctype html>\n<html>\n  <head><title>t</title></head>\n  <body><div class="x">hi</div></body>\n</html>\n',
  markdown: '# Title\n\n## Sub\n\n- a\n- b\n\n```js\nconst x = 1;\n```\n',
  yaml: 'name: x\nitems:\n  - a\n  - b\nnested:\n  key: value\n',
}

function loadSample(lang) {
  const p = SAMPLE[lang]
  if (p && p.startsWith('corpus/')) {
    try {
      return readFileSync(p, 'utf8')
    } catch {
      /* fall through to fixture */
    }
  }
  return FIXTURES[lang] ?? ''
}

const out = {}
for (const [lang, wasm] of Object.entries(WASM)) {
  const parser = new Parser()
  const language = await Language.load(new Uint8Array(readFileSync(wasm)))
  parser.setLanguage(language)
  const src = loadSample(lang)
  const tree = parser.parse(src)

  const sources = []
  if (TAGS_FILES[lang]) sources.push({ name: 'grammar/tags.scm', file: TAGS_FILES[lang] })
  for (const a of AUTHORED[lang] ?? []) sources.push({ name: `authored/${path.basename(a)}`, file: a })

  const entry = { sample: SAMPLE[lang] ?? '(fixture)', bytes: src.length, sources: [], captures: 0, kinds: {} }
  for (const s of sources) {
    const raw = readFileSync(s.file, 'utf8')
    const rewritten = rewriteQuery(raw)
    let captures = []
    let error = null
    try {
      const q = new (await import('web-tree-sitter')).Query(language, rewritten)
      captures = q.captures(tree.rootNode)
    } catch (e) {
      error = String(e.message).slice(0, 300)
    }
    const kinds = {}
    for (const c of captures) {
      const kind = c.name.startsWith('outline.') ? c.name.slice('outline.'.length) : c.name
      kinds[kind] = (kinds[kind] ?? 0) + 1
    }
    entry.sources.push({
      name: s.name,
      bytes: raw.length,
      rewrittenBytes: rewritten.length,
      predicateAudit: predicateAudit(rewritten),
      error,
      captures: captures.length,
      kinds,
    })
    entry.captures += captures.length
    for (const [k, v] of Object.entries(kinds)) entry.kinds[k] = (entry.kinds[k] ?? 0) + v
  }
  entry.outlineAvailable = entry.captures > 0
  out[lang] = entry
  console.log(
    `${lang}: ${entry.captures} outline captures ${entry.outlineAvailable ? '' : '(NONE)'} ${JSON.stringify(entry.kinds)}`,
  )
  for (const s of entry.sources) {
    console.log(`   ${s.name}: ${s.captures} captures ${s.error ? 'ERROR ' + s.error : ''} ${JSON.stringify(s.kinds)}`)
  }
}

mkdirSync(path.resolve('out'), { recursive: true })
writeFileSync(path.resolve('out/d2l-outline-coverage.json'), JSON.stringify(out, null, 2))
console.log('\nwrote out/d2l-outline-coverage.json')
