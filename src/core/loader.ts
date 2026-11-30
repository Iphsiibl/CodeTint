/**
 * Loading a grammar: fetch the wasm, fetch the query files, compile them.
 *
 * The loader is deliberately asynchronous and cached per language. `analyze()`
 * is synchronous; the caller loads the grammar first.
 *
 * The wasm is fetched by the loader and handed to the binding as a
 * `Uint8Array`. That skips the binding's own network fetch and its MIME-type
 * check entirely, which is why a wrong `Content-Type` can never break a
 * grammar load (evidence report, section D7).
 */
import { Language, Parser, Query } from 'web-tree-sitter'
import { GRAMMARS, type LanguageId } from './grammarRegistry'
import { auditPredicates, rewriteQuery, type PredicateAudit } from './queryRewrite'

type ParserInitOptions = Parameters<typeof Parser.init>[0]

export type LoadedGrammar = {
  id: LanguageId
  parser: Parser
  language: Language
  /** The tint rules: what paints the leaves. */
  tintQuery: Query
  /** The outline rules: what finds the definition sites. */
  outlineQuery: Query
  /** The finding rules: what finds the constructs the smell rules measure. */
  findingQuery: Query
  /** Which query predicates the compiled stacks use, and which they cannot honour. */
  predicateAudit: PredicateAudit
}

export type LoadOptions = {
  /** The absolute base URL the assets are served from. */
  assetBase: string
  /**
   * The absolute URL of the binding's own wasm.
   *
   * In the browser the binding resolves `web-tree-sitter.wasm` relative to its
   * own module URL, which a bundler rewrites; passing the URL explicitly is
   * how the asset stays reachable. In Node the default resolution works, so
   * this may be left out.
   */
  coreWasmUrl?: string
}

let initPromise: Promise<void> | null = null

/** Initialise the binding. Idempotent; concurrent callers share one promise. */
export function initParser(coreWasmUrl?: string): Promise<void> {
  initPromise ??= (
    coreWasmUrl
      ? Parser.init({ locateFile: () => coreWasmUrl } as ParserInitOptions)
      : Parser.init()
  ).then(() => undefined)
  return initPromise
}

const pending = new Map<LanguageId, Promise<LoadedGrammar>>()
const loaded = new Map<LanguageId, LoadedGrammar>()

async function fetchAsset(path: string, assetBase: string): Promise<Response> {
  const response = await fetch(new URL(path, assetBase))
  if (!response.ok) {
    throw new Error(`could not load ${path}: ${response.status} ${response.statusText}`)
  }
  return response
}

async function loadGrammarUncached(id: LanguageId, options: LoadOptions): Promise<LoadedGrammar> {
  const spec = GRAMMARS[id]
  if (!spec) throw new Error(`unknown language: ${id}`)

  await initParser(options.coreWasmUrl)

  const parser = new Parser()
  const wasm = await (await fetchAsset(spec.wasm, options.assetBase)).arrayBuffer()
  const language = await Language.load(new Uint8Array(wasm))
  parser.setLanguage(language)

  const sources = await Promise.all(
    spec.tintQueries.map(async (path) =>
      rewriteQuery(await (await fetchAsset(path, options.assetBase)).text()),
    ),
  )
  const tintQuery = new Query(language, sources.join('\n'))

  // The outline rules are a SECOND stack, compiled apart from the tint rules:
  // the tint paints leaf roles, the outline captures definition sites, and the
  // two are never merged.
  const outlineSources = await Promise.all(
    spec.outlineQueries.map(async (path) =>
      rewriteQuery(await (await fetchAsset(path, options.assetBase)).text()),
    ),
  )
  const outlineQuery = new Query(language, outlineSources.join('\n'))

  // The finding rules are a THIRD stack, compiled apart from the tint rules
  // and from the outline rules: the tint paints leaf roles, the outline
  // captures definition sites, and the findings capture the constructs the
  // smell rules measure. The three are never merged.
  const findingSources = await Promise.all(
    spec.findingQueries.map(async (path) =>
      rewriteQuery(await (await fetchAsset(path, options.assetBase)).text()),
    ),
  )
  const findingQuery = new Query(language, findingSources.join('\n'))

  // The audit says which predicates the compiled stacks use and which they
  // cannot honour. A predicate the binding ignores silently is a rule that
  // does not do what it says, so it is worth knowing about.
  const audit: PredicateAudit = { used: [], unsupported: [] }
  for (const source of [...sources, ...outlineSources, ...findingSources]) {
    const fileAudit = auditPredicates(source)
    audit.used.push(...fileAudit.used)
    audit.unsupported.push(...fileAudit.unsupported)
  }
  audit.used = [...new Set(audit.used)].sort()
  audit.unsupported = [...new Set(audit.unsupported)].sort()

  const grammar: LoadedGrammar = {
    id,
    parser,
    language,
    tintQuery,
    outlineQuery,
    findingQuery,
    predicateAudit: audit,
  }
  loaded.set(id, grammar)
  return grammar
}

/** Load a grammar and compile its query stack. Cached: the same call returns the same grammar. */
export function loadGrammar(id: LanguageId, options: LoadOptions): Promise<LoadedGrammar> {
  const existing = pending.get(id)
  if (existing) return existing
  const promise = loadGrammarUncached(id, options)
  pending.set(id, promise)
  return promise
}

/** The already-loaded grammar, if any. `analyze` needs one. */
export function getLoadedGrammar(id: LanguageId): LoadedGrammar | undefined {
  return loaded.get(id)
}
