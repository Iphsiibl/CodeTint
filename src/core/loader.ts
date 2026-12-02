/**
 * Loading the runtime assets: the grammars and the formatter.
 *
 * The loader is deliberately asynchronous and cached. `analyze()` is
 * synchronous; the caller loads the grammar first. The formatter is
 * asynchronous in the same way, and the bundle it needs is loaded once per
 * language.
 *
 * The wasm is fetched by the loader and handed to the binding as a
 * `Uint8Array`. That skips the binding's own network fetch and its MIME-type
 * check entirely, which is why a wrong `Content-Type` can never break a
 * grammar load (evidence report, section D7).
 */
import { Language, Parser, Query } from 'web-tree-sitter'
import { GRAMMARS, formatterFor } from '../languages/registry'
import { FORMATTER_LOADERS } from '../languages/formatters'
import type { ModuleImporter } from '../languages/formatters'
import type { LanguageId } from '../languages/language'
import { auditPredicates, rewriteQuery, type PredicateAudit } from './queryRewrite'
import type { FormatterBundle } from './format'

type ParserInitOptions = Parameters<typeof Parser.init>[0]

/**
 * How the loader gets an asset.
 *
 * In the browser the worker passes a reader backed by the Cache API, so an
 * asset fetched once is served from the cache on every later visit. In a
 * plain Node test the default reader is the network, which is what the
 * grammar tests want.
 */
export type AssetReader = (url: string) => Promise<Response>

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
  /**
   * How the assets are read. Default: the network.
   *
   * The worker passes a cache-first reader, so a language used once loads
   * without the network on every later visit.
   */
  readAsset?: AssetReader
}

let initPromise: Promise<void> | null = null

/**
 * Initialise the binding. Idempotent; concurrent callers share one promise.
 *
 * When a reader is supplied, the binding's own wasm is read through it — and
 * therefore cached — and handed over as bytes, so the binding never fetches
 * it. That is what lets a restarted worker analyse offline.
 */
export function initParser(coreWasmUrl?: string, readAsset?: AssetReader): Promise<void> {
  initPromise ??= (async () => {
    if (!coreWasmUrl) {
      await Parser.init()
      return
    }
    if (!readAsset) {
      await Parser.init({ locateFile: () => coreWasmUrl } as ParserInitOptions)
      return
    }
    const response = await readAsset(coreWasmUrl)
    if (!response.ok) {
      throw new Error(
        `could not load web-tree-sitter.wasm: ${response.status} ${response.statusText}`,
      )
    }
    const binary = new Uint8Array(await response.arrayBuffer())
    await Parser.init({ wasmBinary: binary } as ParserInitOptions)
  })()
  return initPromise
}

/** A loader's own view of a language: the grammar and the query stacks it compiled. */
export type Loader = {
  /** Load a grammar and compile its query stack. Cached: the same call returns the same grammar. */
  loadGrammar(id: LanguageId): Promise<LoadedGrammar>
  /** The already-loaded grammar, if any. `analyze` needs one. */
  getLoadedGrammar(id: LanguageId): LoadedGrammar | undefined
}

/**
 * A loader for one visit.
 *
 * The grammars it loads are kept for its own lifetime, so a second request
 * for the same language compiles nothing twice. A restarted worker is a new
 * loader, and it starts from the Cache API: that is the difference between
 * being cached for the session and being cached across visits.
 */
export function createLoader(options: LoadOptions): Loader {
  const readAsset = options.readAsset ?? ((url: string) => fetch(url))
  const pending = new Map<LanguageId, Promise<LoadedGrammar>>()
  const loaded = new Map<LanguageId, LoadedGrammar>()

  async function fetchAsset(path: string): Promise<Response> {
    const response = await readAsset(new URL(path, options.assetBase).href)
    if (!response.ok) {
      throw new Error(`could not load ${path}: ${response.status} ${response.statusText}`)
    }
    return response
  }

  async function loadGrammarUncached(id: LanguageId): Promise<LoadedGrammar> {
    const spec = GRAMMARS[id]
    if (!spec) throw new Error(`unknown language: ${id}`)

    await initParser(options.coreWasmUrl, options.readAsset)

    const parser = new Parser()
    const wasm = await (await fetchAsset(spec.wasm)).arrayBuffer()
    const language = await Language.load(new Uint8Array(wasm))
    parser.setLanguage(language)

    const sources = await Promise.all(
      spec.tintQueries.map(async (path) => rewriteQuery(await (await fetchAsset(path)).text())),
    )
    const tintQuery = new Query(language, sources.join('\n'))

    // The outline rules are a SECOND stack, compiled apart from the tint rules:
    // the tint paints leaf roles, the outline captures definition sites, and the
    // two are never merged.
    const outlineSources = await Promise.all(
      spec.outlineQueries.map(async (path) => rewriteQuery(await (await fetchAsset(path)).text())),
    )
    const outlineQuery = new Query(language, outlineSources.join('\n'))

    // The finding rules are a THIRD stack, compiled apart from the tint rules
    // and from the outline rules: the tint paints leaf roles, the outline
    // captures definition sites, and the findings capture the constructs the
    // smell rules measure. The three are never merged.
    const findingSources = await Promise.all(
      spec.findingQueries.map(async (path) => rewriteQuery(await (await fetchAsset(path)).text())),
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

  return {
    loadGrammar(id: LanguageId): Promise<LoadedGrammar> {
      const existing = pending.get(id)
      if (existing) return existing
      const promise = loadGrammarUncached(id)
      pending.set(id, promise)
      return promise
    },
    getLoadedGrammar(id: LanguageId): LoadedGrammar | undefined {
      return loaded.get(id)
    },
  }
}

/**
 * The bundle a language's formatter is made of.
 *
 * The bundle is fetched per language, so a language pulls only the parts it
 * formats with: reading a stylesheet does not drag in the TypeScript printer.
 * A language that names no formatter at all pulls nothing.
 */
export type FormatterBundleOptions = {
  /**
   * How a part's URL becomes a module.
   *
   * The worker passes an importer that reads the part through the cache and
   * imports it from a blob, so the formatter works offline. The default
   * imports the URL directly, which is what a Node test wants.
   */
  importer?: ModuleImporter
  /**
   * How an asset is read, for the parts of a bundle that are not modules.
   *
   * A formatter whose bundle is a wasm as well as a module needs the wasm's
   * bytes, and a wasm is read rather than imported. The default reads the
   * URL over the network, which is what a Node test wants.
   */
  readAsset?: AssetReader
}

/** Import a module from a URL. */
async function importModule(url: string): Promise<unknown> {
  return await import(/* @vite-ignore */ url)
}

/** Read an asset over the network. */
async function fetchAsset(url: string): Promise<Response> {
  return await fetch(url)
}

/**
 * Load the bundle of the formatter a language names.
 *
 * The language decides which formatter it gets, and the formatter decides
 * what its bundle is made of: this loader only fetches what it is told to.
 * A language that names no formatter has no bundle, and nothing is fetched
 * for it at all.
 */
export async function loadFormatterBundle(
  assetBase: string,
  language: LanguageId,
  options: FormatterBundleOptions = {},
): Promise<FormatterBundle> {
  const formatter = formatterFor(language)
  if (formatter === null) {
    // A language that names no formatter pulls nothing: there is nothing to
    // fetch and nothing to format with.
    return { formatter: null, missing: [] }
  }
  const importer = options.importer ?? importModule
  const readAsset = options.readAsset ?? fetchAsset
  return await FORMATTER_LOADERS[formatter]({ assetBase, language, importer, readAsset })
}
