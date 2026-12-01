/**
 * The main thread's side of the worker.
 *
 * One worker is created lazily and reused. Every request carries an id, and
 * the reply is matched to it, so a slow request cannot deliver its result
 * over a newer one. Phase reports arrive on the same id while the work runs.
 */
import type { FormatOptions, FormatResult } from '../core/format'
import type { AnalysisResult } from '../core/types'
import type { LanguageDetection } from '../languages/language'
import type { FormatLanguageId } from '../languages/registry'
import { CORE_WASM_PATH } from '../languages/registry'
import type { AnalysisPhase, AnalysisTimings } from './protocol'
import type { AnalyzeRequest, FormatRequest, RequestedLanguage, WorkerResponse } from './protocol'

/** The analysis and what detection saw, when the reader asked for detection. */
export type AnalysisReply = {
  result: AnalysisResult
  detection: LanguageDetection | null
  timings: AnalysisTimings
}

type Pending = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  onPhase?: (phase: AnalysisPhase) => void
}

let worker: Worker | null = null
let nextRequestId = 1
const pending = new Map<number, Pending>()

function assetBase(): string {
  return new URL('./', globalThis.location?.href ?? 'http://localhost/').href
}

function ensureWorker(): Worker {
  if (worker) return worker
  const created = new Worker(new URL('./codetint.worker.ts', import.meta.url), {
    type: 'module',
  })
  created.addEventListener('message', (event: MessageEvent) => {
    const response = event.data as WorkerResponse
    const entry = pending.get(response.requestId)
    if (!entry) return
    if (response.type === 'progress') {
      entry.onPhase?.(response.phase)
      return
    }
    pending.delete(response.requestId)
    if (response.type === 'result') {
      entry.resolve({
        result: response.result,
        detection: response.result.detection,
        timings: response.timings,
      })
    } else if (response.type === 'format-result') {
      entry.resolve(response.result)
    } else {
      entry.reject(new Error(response.message))
    }
  })
  created.addEventListener('error', (event) => {
    for (const [, entry] of pending) entry.reject(new Error(event.message || 'worker failed'))
    pending.clear()
  })
  worker = created
  return created
}

/** Analyse a Source in the worker. `'auto'` asks detection to choose. */
export function analyzeInWorker(
  source: string,
  language: RequestedLanguage,
  onPhase?: (phase: AnalysisPhase) => void,
): Promise<AnalysisReply> {
  const instance = ensureWorker()
  const requestId = nextRequestId++
  const request: AnalyzeRequest = {
    type: 'analyze',
    requestId,
    source,
    language,
    assetBase: assetBase(),
    coreWasmUrl: new URL(CORE_WASM_PATH, assetBase()).href,
  }
  return new Promise<AnalysisReply>((resolve, reject) => {
    pending.set(requestId, {
      resolve: (value) => resolve(value as AnalysisReply),
      reject,
      ...(onPhase === undefined ? {} : { onPhase }),
    })
    instance.postMessage(request)
  })
}

/**
 * Format a Source in the worker.
 *
 * The result carries the formatted text, whether the formatting changed
 * anything, and what went wrong: a failure is a diagnostic, not an exception,
 * so the reply always arrives.
 */
export function formatInWorker(
  source: string,
  language: FormatLanguageId | null,
  options: FormatOptions,
): Promise<FormatResult> {
  const instance = ensureWorker()
  const requestId = nextRequestId++
  const request: FormatRequest = {
    type: 'format',
    requestId,
    source,
    language,
    options,
    assetBase: assetBase(),
  }
  return new Promise<FormatResult>((resolve, reject) => {
    pending.set(requestId, {
      resolve: (value) => resolve(value as FormatResult),
      reject,
    })
    instance.postMessage(request)
  })
}
