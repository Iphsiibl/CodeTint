/**
 * The worker.
 *
 * Analysing a large paste takes hundreds of milliseconds, and so does
 * formatting one: the evidence report's D4 section measured 508 ms of tinting
 * and 491 ms of formatting for 10,000 lines. On the main thread that would
 * freeze the page, so both happen here.
 *
 * The worker owns the runtime assets: it fetches the wasm and the query files
 * the first time a language is analysed, and the four files of the Prettier
 * bundle the first time the source is formatted, and keeps them for later
 * requests.
 */
import { analyze } from '../core/analyze'
import { reasonOf } from '../core/errors'
import { formatSource, type FormatBundle } from '../core/format'
import { createLoader, loadPrettierBundle, type AssetReader, type Loader } from '../core/loader'
import { browserCacheStorage, createCachedAssetReader, createCachedImporter } from './assetCache'
import type {
  AnalyzeRequest,
  AnalyzeResponse,
  FormatRequest,
  FormatResponse,
  WorkerRequest,
} from './protocol'

type WorkerScope = {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
}

const scope = self as unknown as WorkerScope

/**
 * The reader the runtime assets come through.
 *
 * A production build reads through the Cache API, so a language used once is
 * served from disk on every later visit and still works offline. The dev
 * server reads from the network: editing a query file must take effect on the
 * next reload, and a cache would hide the edit.
 */
const readAsset: AssetReader | undefined = import.meta.env.PROD
  ? createCachedAssetReader({ storage: browserCacheStorage() })
  : undefined

/** The formatter's importer, cache-first when there is a cache reader. */
const importPrettier = readAsset === undefined ? undefined : createCachedImporter(readAsset)

/** The grammar loader for this worker's lifetime. */
let loader: Loader | null = null

function getLoader(assetBase: string, coreWasmUrl: string): Loader {
  loader ??= createLoader({
    assetBase,
    coreWasmUrl,
    ...(readAsset === undefined ? {} : { readAsset }),
  })
  return loader
}

/** The Prettier bundle, once it has been fetched whole. */
let bundle: FormatBundle | null = null

/**
 * The bundle, fetched if it is not here yet.
 *
 * An incomplete bundle is not kept: a part that failed to arrive may arrive
 * on the next try, and a failure that sticks for the whole session would turn
 * one bad request into a formatter that never works again.
 */
async function getBundle(assetBase: string): Promise<FormatBundle> {
  if (bundle !== null) return bundle
  const loaded = await loadPrettierBundle(
    assetBase,
    importPrettier === undefined ? {} : { importer: importPrettier },
  )
  if (loaded.format !== null && loaded.missing.length === 0) bundle = loaded
  return loaded
}

async function handleAnalyze(request: AnalyzeRequest): Promise<AnalyzeResponse> {
  const grammar = await getLoader(request.assetBase, request.coreWasmUrl).loadGrammar(
    request.language,
  )
  const result = analyze(request.source, request.language, grammar)
  return { type: 'result', requestId: request.requestId, result }
}

async function handleFormat(request: FormatRequest): Promise<FormatResponse> {
  const result = await formatSource(
    request.source,
    request.language,
    request.options,
    await getBundle(request.assetBase),
  )
  return { type: 'format-result', requestId: request.requestId, result }
}

scope.addEventListener('message', (event: MessageEvent) => {
  const request = event.data as WorkerRequest
  if (!request) return

  void (async () => {
    try {
      const response =
        request.type === 'analyze' ? await handleAnalyze(request) : await handleFormat(request)
      scope.postMessage(response)
    } catch (error) {
      scope.postMessage({ type: 'error', requestId: request.requestId, message: reasonOf(error) })
    }
  })()
})
