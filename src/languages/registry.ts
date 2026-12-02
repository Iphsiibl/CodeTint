/**
 * The language registry.
 *
 * Every entry says where the grammar's wasm and its query files live, so the
 * loader can fetch them on demand. Nothing here is bundled into the first
 * page load: the evidence report's D7 section measured that a cold TypeScript
 * grammar costs ~41 ms to fetch and compile, so paying it only when a
 * language is chosen is the right trade.
 */

import type { FormatterId } from './formatters'
import type { LanguageId } from './language'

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
 * The community query files the ECMA languages share.
 *
 * Both TypeScript and JavaScript build their tint stack on the ECMA
 * highlights, and their locals stack on the ECMA locals. The two lists live
 * here so that an edit to the shared base cannot leave one language behind.
 */
const ECMA_HIGHLIGHTS = ['codetint/queries/nvim/ecma__highlights.scm']

const ECMA_LOCALS = ['codetint/queries/nvim/ecma__locals.scm']

/**
 * The community query files TypeScript and TSX share.
 *
 * TSX is TypeScript with JSX, so its tint stack is these files with the JSX
 * rules between the highlights and the locals. Keeping the list in one place
 * means an edit to the TypeScript stack cannot leave the TSX one behind.
 */
const ECMA_TYPESCRIPT_HIGHLIGHTS = [
  ...ECMA_HIGHLIGHTS,
  'codetint/queries/nvim/typescript__highlights.scm',
]

const ECMA_TYPESCRIPT_LOCALS = [...ECMA_LOCALS, 'codetint/queries/nvim/typescript__locals.scm']

/**
 * The JSX tag captures, allowed on no node at all.
 *
 * The community JSX rules call every tag a `tag` or a `tag.builtin`, and those
 * are markup roles. In a source file a lower-case tag names an intrinsic
 * element, not a keyword, so the captures are suppressed and the tag falls back
 * to the community `@variable` capture. The capitalised ones — the ones that
 * name a component — are repainted as class references by `jsx.scm`, which both
 * the TSX and the JavaScript stack load.
 */
const JSX_TAG_RESTRICTIONS = { tag: [], 'tag.builtin': [] } as const

/**
 * Restrict the community captures that misfire on real TypeScript.
 *
 * The ECMA set's capitalised-identifier heuristic is an approximation that
 * reads the SPELLING of a name. TypeScript has a real `type_identifier` to
 * carry the signal instead, so the capture is kept for that node and for the
 * real `predefined_type`.
 */
const TYPESCRIPT_RESTRICTIONS = {
  type: ['type_identifier', 'predefined_type'],
  'type.builtin': ['predefined_type'],
} as const

/**
 * Restrict the community captures that misfire on real JavaScript.
 *
 * The ECMA set's capitalised-identifier heuristic
 * (`((identifier) @type (#lua-match? @type "^[A-Z]"))`) is the one capture
 * that reads the SPELLING of a name rather than the tree around it. In
 * TypeScript it is restricted away, because TypeScript has a real
 * `type_identifier` node to carry the signal instead. JavaScript has no type
 * syntax at all, so restricting the capture to node types that do not exist
 * there leaves the signal to the rules that DO read the tree: a `new`
 * expression is a constructor, and a class heritage is a class reference.
 *
 * `type.builtin` is restricted for the same reason TypeScript restricts it:
 * it would paint every builtin global (`Object`, `Array`, `Promise`, ...)
 * as a type wherever it is written, and the TypeScript compiler API calls
 * those plain values.
 *
 * `local.definition.var` is restricted to `identifier` because the
 * JavaScript community locals set also uses it for a member an assignment
 * writes to (`this.foo = 1`). That is a member access, and the compiler API
 * calls it a property; TypeScript paints the same construct the same way.
 *
 * `tag` and `tag.builtin` are restricted for the same reason TSX restricts
 * them: the JSX rules call every tag a `tag` or a `tag.builtin`, and those are
 * markup roles.
 */
const JAVASCRIPT_RESTRICTIONS = {
  type: [],
  'type.builtin': [],
  'local.definition.var': ['identifier'],
  ...JSX_TAG_RESTRICTIONS,
} as const

/**
 * Suppress the community JSON set's conceal capture.
 *
 * The community rule hides a string's quote characters in an editor
 * (`("\"" @conceal (#set! conceal ""))`). CodeTint never conceals anything,
 * and the rewrite drops the directive but keeps the capture - which would
 * paint every quote as punctuation while the string it delimits keeps its own
 * role. A quote is part of the string, so the capture is suppressed and the
 * quote takes the role of the string around it.
 */
const JSON_RESTRICTIONS = { conceal: [] } as const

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
      'codetint/queries/authored/jsx.scm',
    ],
    // TSX shares TypeScript's declarations: a component is a function or a
    // class, and the outline captures those the same way.
    outlineQueries: ['codetint/queries/authored/typescript-outline.scm'],
    findingQueries: ['codetint/queries/authored/typescript-findings.scm'],
    restrictions: {
      ...TYPESCRIPT_RESTRICTIONS,
      ...JSX_TAG_RESTRICTIONS,
    },
  },
  javascript: {
    id: 'javascript',
    label: 'JavaScript',
    wasm: 'codetint/wasm/javascript.wasm',
    // JavaScript has its own community set: the ECMA queries the TypeScript
    // one shares, plus the JavaScript-specific ones.
    //
    // The JSX queries are in it, because a `.js` file can hold JSX: the
    // JavaScript grammar has the JSX nodes, the community JavaScript query set
    // says `; inherits: ecma,jsx`, and the TypeScript compiler reads a `.js`
    // file with JSX enabled. Without them a JSX element in a `.js` file is
    // left with gaps where its delimiters and its text are.
    tintQueries: [
      ...ECMA_HIGHLIGHTS,
      'codetint/queries/nvim/javascript__highlights.scm',
      'codetint/queries/nvim/jsx__highlights.scm',
      ...ECMA_LOCALS,
      'codetint/queries/nvim/javascript__locals.scm',
      'codetint/queries/authored/javascript.scm',
      // JSX is a syntax, not a language: the role rules are the same ones the
      // TSX stack loads, so both name the same file rather than keeping a copy.
      'codetint/queries/authored/jsx.scm',
    ],
    outlineQueries: ['codetint/queries/authored/javascript-outline.scm'],
    findingQueries: ['codetint/queries/authored/javascript-findings.scm'],
    restrictions: JAVASCRIPT_RESTRICTIONS,
  },
  json: {
    id: 'json',
    label: 'JSON',
    wasm: 'codetint/wasm/json.wasm',
    // JSON has its own community set. The authored file adds the two rules the
    // community set leaves out: the key capture that outranks the string one,
    // and a string capture that reaches a string in a nested array.
    tintQueries: [
      'codetint/queries/nvim/json__highlights.scm',
      'codetint/queries/authored/json.scm',
    ],
    outlineQueries: ['codetint/queries/authored/json-outline.scm'],
    // JSON has no functions, parameters or console; the smell rules that read
    // the tree find nothing to measure. The long-line rule reads the source
    // and runs for every language, so it needs no query of its own.
    findingQueries: [],
    restrictions: JSON_RESTRICTIONS,
  },
  python: {
    id: 'python',
    label: 'Python',
    wasm: 'codetint/wasm/python.wasm',
    // The community set is Helix's, not nvim-treesitter's: nvim's Python
    // `highlights.scm` does not compile against tree-sitter-python 0.25.0, and
    // its nine `#lua-match?` predicates use six Lua patterns that the rewrite
    // table does not know. Helix's set compiles clean and uses no Lua
    // predicate at all (evidence report, section 2).
    tintQueries: [
      'codetint/queries/helix/python__highlights.scm',
      'codetint/queries/helix/python__locals.scm',
      'codetint/queries/authored/python.scm',
    ],
    outlineQueries: ['codetint/queries/authored/python-outline.scm'],
    findingQueries: ['codetint/queries/authored/python-findings.scm'],
    restrictions: {},
  },
  css: {
    id: 'css',
    label: 'CSS',
    wasm: 'codetint/wasm/css.wasm',
    // The community set is nvim-treesitter's CSS set. It compiles clean
    // against tree-sitter-css 0.25.0, and its one `#lua-match?` predicate
    // uses a pattern the rewrite table already knows (`^[-][-]`, for the
    // custom properties), so no new entry is needed (evidence report,
    // section 5).
    tintQueries: ['codetint/queries/nvim/css__highlights.scm', 'codetint/queries/authored/css.scm'],
    outlineQueries: ['codetint/queries/authored/css-outline.scm'],
    findingQueries: ['codetint/queries/authored/css-findings.scm'],
    restrictions: {},
  },
}

export const LANGUAGE_IDS = Object.keys(GRAMMARS) as LanguageId[]

/**
 * What a language needs to be formatted.
 *
 * The formatter is the one the language names, and the file name is the name
 * of the file the source is in. A formatter that infers its parser from the
 * name — as Prettier does — needs it: the name carries no path and no
 * folder, so `source.tsx` is a TSX file wherever it sits.
 */
export type FormatSpec = {
  /** The formatter this language names. */
  formatter: FormatterId
  /** The name of the file the source is in, without a path. */
  fileName: string
}

/**
 * The formatter each language names.
 *
 * The map is optional: a language that is not in it names no formatter, and
 * that is a state the tool reports on screen rather than an error (ADR
 * 0004). A language without a formatter is never formatted, because there is
 * nothing to format it with.
 */
export const FORMAT_SPECS: Partial<Record<LanguageId, FormatSpec>> = {
  typescript: { formatter: 'prettier', fileName: 'source.ts' },
  tsx: { formatter: 'prettier', fileName: 'source.tsx' },
  javascript: { formatter: 'prettier', fileName: 'source.js' },
  json: { formatter: 'prettier', fileName: 'source.json' },
  css: { formatter: 'prettier', fileName: 'source.css' },
  // Prettier does not read Python, so Python is formatted by Ruff.
  python: { formatter: 'ruff', fileName: 'source.py' },
}

/** The formatter a language names, or null when it names none. */
export function formatterFor(language: LanguageId): FormatterId | null {
  return FORMAT_SPECS[language]?.formatter ?? null
}
