/**
 * The main thread's side of the analysis worker.
 *
 * One worker is created lazily and reused. Every request carries an id, and
 * the reply is matched to it, so a slow request cannot deliver its result
 * over a newer one.
 */
import type { LanguageId } from '../core/grammarRegistry'
import { CORE_WASM_PATH } from '../core/grammarRegistry'
import type { AnalysisResult } from '../core/types'
import type { AnalyzeRequest, AnalyzeResponse } from './protocol'

type Pending = {
  resolve: (result: AnalysisResult) => void
  reject: (error: Error) => void
}

let worker: Worker | null = null
let nextRequestId = 1
const pending = new Map<number, Pending>()

function assetBase(): string {
  return new URL('./', globalThis.location?.href ?? 'http://localhost/').href
}

function ensureWorker(): Worker {
  if (worker) return worker
  const created = new Worker(new URL('./analyze.worker.ts', import.meta.url), {
    type: 'module',
  })
  created.addEventListener('message', (event: MessageEvent) => {
    const response = event.data as AnalyzeResponse
    const entry = pending.get(response.requestId)
    if (!entry) return
    pending.delete(response.requestId)
    if (response.type === 'result') entry.resolve(response.result)
    else entry.reject(new Error(response.message))
  })
  created.addEventListener('error', (event) => {
    for (const [, entry] of pending) entry.reject(new Error(event.message || 'worker failed'))
    pending.clear()
  })
  worker = created
  return created
}

/** Analyse a Source in the worker. */
export function analyzeInWorker(source: string, language: LanguageId): Promise<AnalysisResult> {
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
  return new Promise<AnalysisResult>((resolve, reject) => {
    pending.set(requestId, { resolve, reject })
    instance.postMessage(request)
  })
}
