/**
 * The CodeTint analysis pipeline, in prototype form.
 *
 * This is the seed of the product's pure seam:
 *
 *   analyze(source: string, language: LanguageId, options: AnalyzeOptions) => AnalysisResult
 *
 * It is deliberately split into two channels, because D1 proved they use
 * different query conventions:
 *
 *   TINT    - community highlights + locals + authored role rules
 *             -> per-leaf role -> flat Segment list (byte offsets)
 *   OUTLINE - authored outline rules (+ grammar tags.scm where it fits)
 *             -> definition sites -> nested OutlineNode tree
 *
 * Grammar loading is async and cached per language, so `analyze` is sync but
 * the caller must `await loadLanguage(lang)` first.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Parser, Language, Query } from 'web-tree-sitter'
import { rewriteQuery, predicateAudit } from './rewrite.mjs'
import { paintTree } from './roles.mjs'

const QDIR = path.resolve('queries')

/**
 * The language registry.
 *
 * `wasm`   - where the browser gets the grammar. markdown and yaml are NOT in
 *            any npm package; they are vendored from GitHub release assets.
 * `tint`   - query files for the tint channel.
 * `outline`- query files for the outline channel.
 * `restrictions` - capture name -> allowed node types. Needed because the
 *            community ECMA set carries a JS-only heuristic
 *            (`((identifier) @type (#lua-match? @type "^[A-Z]"))`) that would
 *            paint every capitalised identifier as a type in TypeScript.
 */
export const LANGUAGES = {
  typescript: {
    wasm: 'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm',
    label: 'TypeScript',
    tint: [
      'nvim/ecma__highlights.scm',
      'nvim/typescript__highlights.scm',
      'nvim/ecma__locals.scm',
      'nvim/typescript__locals.scm',
      'authored/typescript.scm',
    ],
    outline: ['authored/typescript-outline.scm'],
    restrictions: { type: ['type_identifier', 'predefined_type'] },
  },
  tsx: {
    wasm: 'node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm',
    label: 'TSX',
    tint: [
      'nvim/ecma__highlights.scm',
      'nvim/typescript__highlights.scm',
      'nvim/jsx__highlights.scm',
      'nvim/ecma__locals.scm',
      'nvim/typescript__locals.scm',
      'authored/typescript.scm',
    ],
    outline: ['authored/typescript-outline.scm'],
    restrictions: { type: ['type_identifier', 'predefined_type'] },
  },
  javascript: {
    wasm: 'node_modules/tree-sitter-javascript/tree-sitter-javascript.wasm',
    label: 'JavaScript',
    tint: [
      'nvim/ecma__highlights.scm',
      'nvim/javascript__highlights.scm',
      'nvim/javascript__locals.scm',
    ],
    outline: ['authored/javascript-outline.scm'],
    restrictions: {},
  },
  json: {
    wasm: 'node_modules/tree-sitter-json/tree-sitter-json.wasm',
    label: 'JSON',
    tint: ['nvim/json__highlights.scm'],
    outline: ['authored/json-outline.scm'],
    restrictions: {},
  },
  css: {
    wasm: 'node_modules/tree-sitter-css/tree-sitter-css.wasm',
    label: 'CSS',
    tint: ['nvim/css__highlights.scm'],
    outline: ['authored/css-outline.scm'],
    restrictions: {},
  },
  html: {
    wasm: 'node_modules/tree-sitter-html/tree-sitter-html.wasm',
    label: 'HTML',
    tint: ['nvim/html__highlights.scm', 'nvim/html_tags__highlights.scm'],
    outline: ['authored/html-outline.scm'],
    restrictions: {},
  },
  markdown: {
    wasm: 'vendor/tree-sitter-markdown.wasm',
    label: 'Markdown',
    tint: ['nvim/markdown__highlights.scm'],
    outline: ['authored/markdown-outline.scm'],
    restrictions: {},
  },
  yaml: {
    wasm: 'vendor/tree-sitter-yaml.wasm',
    label: 'YAML',
    tint: ['nvim/yaml__highlights.scm', 'nvim/yaml__locals.scm'],
    outline: ['authored/yaml-outline.scm'],
    restrictions: {},
  },
}

export const LANGUAGE_IDS = Object.keys(LANGUAGES)

/** the loaded grammars + compiled queries, cached per language */
const cache = new Map()

/**
 * web-tree-sitter must be initialised before a Parser can be constructed.
 * `Parser.init()` is idempotent, but we keep a single promise so concurrent
 * callers share one initialisation.
 */
let initPromise = null
export function ensureInit() {
  if (!initPromise) initPromise = Parser.init()
  return initPromise
}

/** load a grammar and compile its query stacks. Call once per language. */
export async function loadLanguage(id) {
  if (cache.has(id)) return cache.get(id)
  const cfg = LANGUAGES[id]
  if (!cfg) throw new Error(`unknown language: ${id}`)

  await ensureInit()
  const parser = new Parser()
  const language = await Language.load(new Uint8Array(readFileSync(path.resolve(cfg.wasm))))
  parser.setLanguage(language)

  const tintSource = cfg.tint.map((p) => rewriteQuery(readFileSync(path.join(QDIR, p), 'utf8'))).join('\n')
  const tintQuery = new Query(language, tintSource)

  const outlineSource = cfg.outline.length
    ? cfg.outline.map((p) => rewriteQuery(readFileSync(path.join(QDIR, p), 'utf8'))).join('\n')
    : null
  const outlineQuery = outlineSource ? new Query(language, outlineSource) : null

  const entry = {
    id,
    cfg,
    parser,
    language,
    tintQuery,
    outlineQuery,
    tintSourceBytes: tintSource.length,
    outlineSourceBytes: outlineSource ? outlineSource.length : 0,
    predicateAudit: predicateAudit(tintSource),
    wasmBytes: readFileSync(path.resolve(cfg.wasm)).length,
  }
  cache.set(id, entry)
  return entry
}

/** group query captures by the node they attach to */
function groupCaptures(query, root) {
  const byNode = new Map()
  for (const cap of query.captures(root)) {
    if (!byNode.has(cap.node.id)) byNode.set(cap.node.id, [])
    byNode.get(cap.node.id).push(cap.name)
  }
  return byNode
}

/**
 * The pure seam.
 *
 * @param {string} source
 * @param {string} language  a key of LANGUAGES
 * @returns {{language:string, segments:Array<{start:number,end:number,role:string}>, outline:Array<object>, stats:object}}
 */
export function analyze(source, language, options = {}) {
  const entry = cache.get(language)
  if (!entry) throw new Error(`language not loaded: ${language}`)
  const tree = entry.parser.parse(source)
  const capsByNode = groupCaptures(entry.tintQuery, tree.rootNode)
  const painted = paintTree(tree.rootNode, capsByNode, {
    restrictions: entry.cfg.restrictions ?? null,
    variant: options.variant ?? 'code',
  })

  // outline: definition sites, then nest by span
  const sites = []
  if (entry.outlineQuery) {
    // The outline convention is: the `outline.<kind>` capture marks the SITE
    // (the whole declaration), and a sibling `@name` capture inside the same
    // match marks the NAME. `Query.captures()` flattens matches, so we walk
    // `matches()` to keep the two together.
    for (const m of entry.outlineQuery.matches(tree.rootNode)) {
      let kind = null
      let site = null
      let nameNode = null
      for (const c of m.captures) {
        if (c.name.startsWith('outline.')) {
          kind = c.name.slice('outline.'.length)
          site = c.node
        } else if (c.name === 'name' && !nameNode) {
          nameNode = c.node
        }
      }
      if (!kind || !site) continue
      sites.push({
        kind,
        start: site.startIndex,
        end: site.endIndex,
        name: nameNode ? nameNode.text.slice(0, 80) : site.text.slice(0, 80),
        nameStart: nameNode ? nameNode.startIndex : site.startIndex,
      })
    }
  }
  sites.sort((a, b) => a.start - b.start || b.end - a.end)
  const outline = nestOutline(sites, source)

  return {
    language,
    segments: painted.segments,
    outline,
    stats: painted.stats,
    rootHasError: tree.rootNode.hasError,
    ...(options.debug ? { tree } : {}),
  }
}

/** nest definition sites by containment -> OutlineNode tree */
function nestOutline(sites, source) {
  const root = { children: [] }
  const stack = [{ end: Infinity, node: root }]
  for (const s of sites) {
    const label = s.name.split('\n')[0].trim()
    const node = {
      kind: s.kind,
      label,
      start: s.start,
      end: s.end,
      line: source.slice(0, s.start).split('\n').length,
      children: [],
    }
    while (stack.length && s.start >= stack[stack.length - 1].end) stack.pop()
    stack[stack.length - 1].node.children.push(node)
    stack.push({ end: s.end, node })
  }
  return root.children
}
