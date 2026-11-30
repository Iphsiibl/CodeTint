/**
 * The language registry.
 *
 * Every entry says where the grammar's wasm and its query files live, so the
 * loader can fetch them on demand. Nothing here is bundled into the first
 * page load: the evidence report's D7 section measured that a cold TypeScript
 * grammar costs ~41 ms to fetch and compile, so paying it only when a
 * language is chosen is the right trade.
 */

import type { LanguageId } from './types'

export type { LanguageId }

/** The binding's own wasm. It must sit next to the JS module, or be located explicitly. */
export const CORE_WASM_PATH = 'codetint/wasm/web-tree-sitter.wasm'

export type GrammarSpec = {
  id: LanguageId
  /** The name shown to the user. */
  label: string
  /** Asset path of the grammar's wasm. */
  wasm: string
  /** Asset paths of the query files, concatenated in order. */
  queries: string[]
  /**
   * capture name -> the node types the capture may apply to.
   *
   * The community ECMA set carries a JavaScript-only heuristic that classifies
   * any capitalised identifier as a type. TypeScript has a real
   * `type_identifier` node, so the heuristic must not apply there, and the
   * community TS set paints the real `predefined_type` node with the same
   * capture - so restricting the capture to that node type removes the false
   * positives without losing the real ones.
   */
  restrictions: Record<string, readonly string[]>
}

export const GRAMMARS: Record<LanguageId, GrammarSpec> = {
  typescript: {
    id: 'typescript',
    label: 'TypeScript',
    wasm: 'codetint/wasm/typescript.wasm',
    queries: [
      'codetint/queries/nvim/ecma__highlights.scm',
      'codetint/queries/nvim/typescript__highlights.scm',
      'codetint/queries/nvim/ecma__locals.scm',
      'codetint/queries/nvim/typescript__locals.scm',
      'codetint/queries/authored/typescript.scm',
    ],
    restrictions: {
      type: ['type_identifier', 'predefined_type'],
      'type.builtin': ['predefined_type'],
    },
  },
}

export const LANGUAGE_IDS = Object.keys(GRAMMARS) as LanguageId[]
