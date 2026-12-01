import type { FormatOptions, FormatResult } from '../core/format'
import type { FormatLanguageId } from '../core/grammarRegistry'
import type { AnalysisResult, LanguageId } from '../core/types'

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

export type FormatRequest = {
  type: 'format'
  requestId: number
  source: string
  language: FormatLanguageId
  options: FormatOptions
  /** The absolute base URL the runtime assets are served from. */
  assetBase: string
}

export type FormatResponse =
  | { type: 'format-result'; requestId: number; result: FormatResult }
  | { type: 'error'; requestId: number; message: string }

export type WorkerRequest = AnalyzeRequest | FormatRequest
export type WorkerResponse = AnalyzeResponse | FormatResponse
