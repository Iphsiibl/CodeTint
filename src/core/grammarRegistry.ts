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
  /**
   * Asset paths of the TINT query files, concatenated in order.
   *
   * The tint rules paint leaf roles; the outline rules capture definition
   * sites; the finding rules capture the constructs the smell rules measure.
   * They are three query stacks, and they are never merged.
   */
  tintQueries: string[]
  /** Asset paths of the OUTLINE query files, concatenated in order. */
  outlineQueries: string[]
  /** Asset paths of the FINDING query files, concatenated in order. */
  findingQueries: string[]
  /**
   * capture name -> the node types the capture may apply to.
   *
   * An empty list suppresses the capture in that language, which is what a
   * capture from a shared community set needs when its meaning does not hold
   * there.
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

/**
 * The community query files TypeScript and TSX share.
 *
 * TSX is TypeScript with JSX, so its tint stack is these files with the JSX
 * rules between the highlights and the locals. Keeping the list in one place
 * means an edit to the TypeScript stack cannot leave the TSX one behind.
 */
const ECMA_TYPESCRIPT_HIGHLIGHTS = [
  'codetint/queries/nvim/ecma__highlights.scm',
  'codetint/queries/nvim/typescript__highlights.scm',
]

const ECMA_TYPESCRIPT_LOCALS = [
  'codetint/queries/nvim/ecma__locals.scm',
  'codetint/queries/nvim/typescript__locals.scm',
]

/**
 * Restrict the community captures that misfire on real TypeScript.
 *
 * The ECMA set's capitalised-identifier heuristic is a JavaScript-only
 * approximation; TypeScript has a real `type_identifier`, so the capture is
 * kept for that node and the real `predefined_type`.
 */
const TYPESCRIPT_RESTRICTIONS = {
  type: ['type_identifier', 'predefined_type'],
  'type.builtin': ['predefined_type'],
} as const

export const GRAMMARS: Record<LanguageId, GrammarSpec> = {
  typescript: {
    id: 'typescript',
    label: 'TypeScript',
    wasm: 'codetint/wasm/typescript.wasm',
    tintQueries: [
      ...ECMA_TYPESCRIPT_HIGHLIGHTS,
      ...ECMA_TYPESCRIPT_LOCALS,
      'codetint/queries/authored/typescript.scm',
    ],
    outlineQueries: ['codetint/queries/authored/typescript-outline.scm'],
    findingQueries: ['codetint/queries/authored/typescript-findings.scm'],
    restrictions: TYPESCRIPT_RESTRICTIONS,
  },
  tsx: {
    id: 'tsx',
    label: 'TSX / JSX',
    // TSX is the TypeScript grammar with JSX, and there is no separate JSX
    // grammar file. The community `tsx` query files only inherit from the
    // other three, so the queries are named directly.
    wasm: 'codetint/wasm/tsx.wasm',
    tintQueries: [
      ...ECMA_TYPESCRIPT_HIGHLIGHTS,
      'codetint/queries/nvim/jsx__highlights.scm',
      ...ECMA_TYPESCRIPT_LOCALS,
      'codetint/queries/authored/typescript.scm',
      'codetint/queries/authored/tsx.scm',
    ],
    // TSX shares TypeScript's declarations: a component is a function or a
    // class, and the outline captures those the same way.
    outlineQueries: ['codetint/queries/authored/typescript-outline.scm'],
    findingQueries: ['codetint/queries/authored/typescript-findings.scm'],
    restrictions: {
      ...TYPESCRIPT_RESTRICTIONS,
      // The JSX rules call every tag a `tag` or a `tag.builtin`, and those are
      // markup roles: in TSX a lower-case tag names an intrinsic element, not
      // a keyword, so the captures are allowed on no node at all. The
      // capitalised ones are repainted as class references by `tsx.scm`.
      tag: [],
      'tag.builtin': [],
    },
  },
}

export const LANGUAGE_IDS = Object.keys(GRAMMARS) as LanguageId[]

/**
 * The languages the formatter can format.
 *
 * The formatter knows the four languages of v1. The analysis knows the
 * languages that have a grammar, and each of those names the one it is
 * formatted with; a language without a grammar is never formatted, because
 * there is nothing to format it as.
 */
export type FormatLanguageId = 'typescript' | 'tsx' | 'javascript' | 'json'

export type FormatSpec = {
  /**
   * The file name Prettier infers the parser from.
   *
   * Prettier reads the extension of the file name and picks the parser that
   * goes with it. The name carries no path and no folder: `source.tsx` is a
   * TSX file wherever it sits, and a TSX file is parsed differently from a TS
   * one, so the extension is the whole of the decision.
   */
  filepath: string
}

export const FORMAT_SPECS: Record<FormatLanguageId, FormatSpec> = {
  typescript: { filepath: 'source.ts' },
  tsx: { filepath: 'source.tsx' },
  javascript: { filepath: 'source.js' },
  json: { filepath: 'source.json' },
}

/** Which of the formatter's languages each language with a grammar is formatted as. */
export const FORMAT_LANGUAGE_FOR: Record<LanguageId, FormatLanguageId> = {
  typescript: 'typescript',
  tsx: 'tsx',
}
