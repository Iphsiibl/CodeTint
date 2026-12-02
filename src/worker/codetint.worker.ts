/**
 * The worker.
 *
 * Analysing a large paste takes hundreds of milliseconds, and so does
 * formatting one: the evidence report's D4 section measured 508 ms of tinting
 * and 491 ms of formatting for 10,000 lines. On the main thread that would
 * freeze the page, so both happen here.
 *
 * The worker owns the runtime assets: it fetches the wasm and the query files
 * the first time a language is analysed, and the parts of the formatter's
 * bundle the first time the language is formatted, and keeps them for later
 * requests.
 */
import { analyze } from '../core/analyze'
import { evaluateBudget } from '../core/budget'
import { reasonOf } from '../core/errors'
import { formatSource, type FormatterBundle, type FormatResult } from '../core/format'
import {
  createLoader,
  loadFormatterBundle,
  type AssetReader,
  type LoadedGrammar,
  type Loader,
} from '../core/loader'
import type { AnalysisLanguage, Diagnostic } from '../core/types'
import { detectLanguage } from '../languages/detect'
import type { LanguageDetection, LanguageId } from '../languages/language'
import { browserCacheStorage, createCachedAssetReader, createCachedImporter } from './assetCache'
import type {
  AnalysisPhase,
  AnalysisTimings,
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
const importBundle = readAsset === undefined ? undefined : createCachedImporter(readAsset)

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

/** The formatter's bundle for each language, once it has been fetched whole. */
const bundles = new Map<LanguageId, FormatterBundle>()

/**
 * The bundle for a language, fetched if it is not here yet.
 *
 * An incomplete bundle is not kept: a part that failed to arrive may arrive
 * on the next try, and a failure that sticks for the whole session would turn
 * one bad request into a formatter that never works again.
 */
async function getBundle(assetBase: string, language: LanguageId): Promise<FormatterBundle> {
  const existing = bundles.get(language)
  if (existing !== undefined) return existing
  const loaded = await loadFormatterBundle(
    assetBase,
    language,
    importBundle === undefined
      ? {}
      : { importer: importBundle, ...(readAsset === undefined ? {} : { readAsset }) },
  )
  if (loaded.formatter !== null && loaded.missing.length === 0) bundles.set(language, loaded)
  return loaded
}

/** Tell the interface which half of the analysis it is waiting for. */
function report(requestId: number, phase: AnalysisPhase): void {
  scope.postMessage({ type: 'progress', requestId, phase })
}

async function handleAnalyze(request: AnalyzeRequest): Promise<AnalyzeResponse> {
  let language: AnalysisLanguage
  let detection: LanguageDetection | null = null
  if (request.language === 'auto') {
    detection = detectLanguage(request.source)
    language = detection.language ?? 'unknown'
  } else {
    language = request.language
  }

  let grammar: LoadedGrammar | null = null
  let grammarMs = 0
  let grammarState: AnalysisTimings['grammar'] = 'skipped'
  if (language !== 'unknown') {
    const instance = getLoader(request.assetBase, request.coreWasmUrl)
    // A grammar already in the cache costs no load; say so instead of timing
    // the cache hit as if it were work.
    const cached = instance.getLoadedGrammar(language) !== undefined
    report(request.requestId, 'grammar')
    const started = performance.now()
    // A grammar that cannot be loaded is a runtime failure, not a reason to
    // fail the analysis: the coarse tint still has something to say.
    grammar = await instance.loadGrammar(language).catch(() => null)
    grammarMs = Math.round(performance.now() - started)
    grammarState = cached ? 'cached' : 'loaded'
  }

  report(request.requestId, 'analysing')
  const started = performance.now()
  const result = analyze(request.source, request.language, grammar, { detection })
  const analysisMs = Math.round(performance.now() - started)
  return {
    type: 'result',
    requestId: request.requestId,
    result,
    timings: { grammarMs, analysisMs, grammar: grammarState },
  }
}

async function handleFormat(request: FormatRequest): Promise<FormatResponse> {
  if (request.language === null) {
    return refused(request, 'language.unknown', 'no candidate grammar was available')
  }

  const verdict = evaluateBudget(request.source)
  if (verdict.over) {
    return refused(request, 'input.tooLarge', verdict.detail)
  }

  const result = await formatSource(
    request.source,
    request.language,
    request.options,
    await getBundle(request.assetBase, request.language),
  )
  return { type: 'format-result', requestId: request.requestId, result }
}

/** A formatting refusal: the text is unchanged and a diagnostic says why. */
function refused(request: FormatRequest, code: Diagnostic['code'], detail: string): FormatResponse {
  const result: FormatResult = {
    text: request.source,
    changed: false,
    diagnostics: [{ code, detail }],
  }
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
