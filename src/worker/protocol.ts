import type { LanguageId } from '../core/grammarRegistry'
import type { AnalysisResult } from '../core/types'

export type AnalyzeRequest = {
  type: 'analyze'
  requestId: number
  source: string
  language: LanguageId
  /** The absolute base URL the grammar assets are served from. */
  assetBase: string
  /** The absolute URL of the tree-sitter binding's own wasm. */
  coreWasmUrl: string
}

export type AnalyzeResponse =
  | { type: 'result'; requestId: number; result: AnalysisResult }
  | { type: 'error'; requestId: number; message: string }

export type WorkerRequest = AnalyzeRequest
export type WorkerResponse = AnalyzeResponse
