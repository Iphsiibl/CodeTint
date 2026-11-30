/**
 * The analysis worker.
 *
 * Analysis of a large paste takes hundreds of milliseconds; on the main
 * thread that would freeze the page. The evidence report's D4 section
 * measured 508 ms of tinting alone for 10,000 lines, so the work happens
 * here.
 *
 * The worker owns the grammar: it fetches the wasm and the query files the
 * first time a language is analysed, and keeps them for later requests.
 */
import { analyze } from '../core/analyze'
import { loadGrammar } from '../core/loader'
import type { AnalyzeRequest, AnalyzeResponse } from './protocol'

type WorkerScope = {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
}

const scope = self as unknown as WorkerScope

scope.addEventListener('message', (event: MessageEvent) => {
  const request = event.data as AnalyzeRequest
  if (!request || request.type !== 'analyze') return

  void (async () => {
    try {
      const grammar = await loadGrammar(request.language, {
        assetBase: request.assetBase,
        coreWasmUrl: request.coreWasmUrl,
      })
      const result = analyze(request.source, request.language, grammar)
      const response: AnalyzeResponse = {
        type: 'result',
        requestId: request.requestId,
        result,
      }
      scope.postMessage(response)
    } catch (error) {
      const response: AnalyzeResponse = {
        type: 'error',
        requestId: request.requestId,
        message: error instanceof Error ? error.message : String(error),
      }
      scope.postMessage(response)
    }
  })()
})
