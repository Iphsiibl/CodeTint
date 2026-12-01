/**
 * Loading the runtime assets: the grammars and the formatter.
 *
 * The loader is deliberately asynchronous and cached. `analyze()` is
 * synchronous; the caller loads the grammar first. The formatter is
 * asynchronous in the same way, and the bundle it needs is loaded once.
 *
 * The wasm is fetched by the loader and handed to the binding as a
 * `Uint8Array`. That skips the binding's own network fetch and its MIME-type
 * check entirely, which is why a wrong `Content-Type` can never break a
 * grammar load (evidence report, section D7).
 */
import { Language, Parser, Query } from 'web-tree-sitter'
import { GRAMMARS, type LanguageId } from './grammarRegistry'
import {
  PRETTIER_ASSETS,
  PRETTIER_PART_IDS,
  type FormatBundle,
  type MissingPrettierPart,
  type PrettierStandalone,
} from './format'
import { reasonOf } from './errors'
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

/**
 * The browser bundle of Prettier.
 *
 * Prettier's standalone build cannot format anything on its own: it needs the
 * plugins that carry the parsers and the printers, and it says so when one is
 * missing ("Couldn't resolve parser "typescript". Plugins must be explicitly
 * added to the standalone bundle."). The bundle is therefore four files, and
 * they are fetched on demand and kept, exactly like the grammars: the first
 * page load carries no formatter payload (evidence report, section D4).
 */
export type PrettierImporter = (url: string) => Promise<unknown>

async function importModule(url: string): Promise<unknown> {
  return await import(/* @vite-ignore */ url)
}

/**
 * Load the browser bundle of Prettier.
 *
 * Every part is loaded on its own, and a part that fails is recorded rather
 * than thrown: a bundle that is missing one part is not a formatter, and the
 * reader is told which part is missing instead of being given a file that was
 * formatted by half of Prettier.
 */
export async function loadPrettierBundle(
  assetBase: string,
  importer: PrettierImporter = importModule,
): Promise<FormatBundle> {
  const missing: MissingPrettierPart[] = []
  const plugins: unknown[] = []
  let format: PrettierStandalone | null = null

  for (const part of PRETTIER_PART_IDS) {
    const url = new URL(PRETTIER_ASSETS[part], assetBase).href
    try {
      const module = (await importer(url)) as { default?: unknown; format?: unknown }
      if (part === 'standalone') {
        const candidate = (module.default ?? module) as { format?: unknown }
        if (typeof candidate.format !== 'function') {
          throw new Error('the standalone bundle does not export a formatter')
        }
        format = { format: candidate.format as PrettierStandalone['format'] }
      } else {
        // Each plugin is the default export of its own file: the parsers, the
        // printers and the language list the parser is inferred from. A module
        // that carries neither is not a plugin, and would leave Prettier with
        // half of what it needs.
        const plugin = (module.default ?? module) as { parsers?: unknown; printers?: unknown }
        if (!plugin.parsers && !plugin.printers) {
          throw new Error('the module carries no parsers and no printers')
        }
        plugins.push(plugin)
      }
    } catch (error) {
      missing.push({ part, reason: reasonOf(error) })
    }
  }

  return { format, plugins, missing }
}
