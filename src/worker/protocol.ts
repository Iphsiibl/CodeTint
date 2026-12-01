import type { FormatOptions, FormatResult } from '../core/format'
import type { AnalysisResult } from '../core/types'
import type { LanguageId, RequestedLanguage } from '../languages/language'

export type { RequestedLanguage } from '../languages/language'

/** What the worker is doing, in the order it does it. */
export type AnalysisPhase = 'grammar' | 'analysing'

/** How long each half of an analysis took, and whether the grammar was cached. */
export type AnalysisTimings = {
  /** Milliseconds spent loading and compiling the grammar. */
  grammarMs: number
  /** Milliseconds spent parsing, tinting, outlining and finding. */
  analysisMs: number
  /** `skipped` when no grammar was needed, such as for an unknown language. */
  grammar: 'loaded' | 'cached' | 'skipped'
}

export type AnalyzeRequest = {
  type: 'analyze'
  requestId: number
  source: string
  language: RequestedLanguage
  /** The absolute base URL the grammar assets are served from. */
  assetBase: string
  /** The absolute URL of the tree-sitter binding's own wasm. */
  coreWasmUrl: string
}

/** A phase report, so the interface can say what the wait is for. */
export type AnalyzeProgress = {
  type: 'progress'
  requestId: number
  phase: AnalysisPhase
}

export type AnalyzeResponse =
  | {
      type: 'result'
      requestId: number
      result: AnalysisResult
      timings: AnalysisTimings
    }
  | { type: 'error'; requestId: number; message: string }

export type FormatRequest = {
  type: 'format'
  requestId: number
  source: string
  /**
   * The language to format the Source as.
   *
   * Null when no grammar matched, in which case formatting is refused. A
   * language that names no formatter is refused too, with the reason.
   */
  language: LanguageId | null
  options: FormatOptions
  /** The absolute base URL the runtime assets are served from. */
  assetBase: string
}

export type FormatResponse =
  | { type: 'format-result'; requestId: number; result: FormatResult }
  | { type: 'error'; requestId: number; message: string }

export type WorkerRequest = AnalyzeRequest | FormatRequest
export type WorkerResponse = AnalyzeResponse | FormatResponse | AnalyzeProgress
