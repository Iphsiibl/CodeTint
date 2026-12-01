/**
 * The formatting seam.
 *
 * Formatting is a separate, explicit step, never a precondition of the
 * analysis. The analysis seam analyses exactly the text it is given, so the
 * interface formats the text, puts the formatted text back, and lets the
 * analysis run again: the offsets always refer to the text on screen (spec,
 * "The core seam").
 *
 * `formatSource(source, language, options, bundle)` takes the text, the
 * language it is written in, the style to apply and the Prettier bundle, and
 * returns the formatted text, whether the formatting changed anything, and
 * what went wrong.
 *
 * It never throws. A file that does not parse, or a bundle that is missing a
 * part, produces a diagnostic, and the text that was given comes back
 * unchanged so that the analysis can still run on it (spec, "A formatting
 * failure is a diagnostic, not an exception").
 *
 * The bundle is an input, not something the seam looks up: `loadPrettierBundle`
 * fetches it and hands it over, exactly as `loadGrammar` hands the grammar to
 * `analyze`.
 */
import { FORMAT_SPECS, type FormatLanguageId } from './grammarRegistry'
import { reasonOf } from './errors'
import type { Diagnostic } from './types'

/** Whether a trailing comma is written after the last item of a list. */
export type TrailingComma = 'none' | 'es5' | 'all'

/** Whether an arrow function's single argument is wrapped in brackets. */
export type ArrowParens = 'always' | 'avoid'

/**
 * The style the formatter applies.
 *
 * Every option here is Prettier's own, and every one of them changes the
 * result. The defaults are Prettier's defaults, so a file that is already
 * formatted in the usual way is reported as needing no change.
 */
export type FormatOptions = {
  /** Whether statements end with a semicolon. */
  semi: boolean
  /** Whether strings are written in single quotes. */
  singleQuote: boolean
  /** How many spaces one level of indentation is wide. */
  tabWidth: number
  /** How wide a line may grow before it is broken up. */
  printWidth: number
  /** Whether a trailing comma is written after the last item of a list. */
  trailingComma: TrailingComma
  /** Whether indentation is written with tabs instead of spaces. */
  useTabs: boolean
  /** Whether an object literal keeps a space inside its brackets. */
  bracketSpacing: boolean
  /** Whether an arrow function's single argument is wrapped in brackets. */
  arrowParens: ArrowParens
}

export const DEFAULT_FORMAT_OPTIONS: FormatOptions = {
  semi: true,
  singleQuote: false,
  tabWidth: 2,
  printWidth: 80,
  trailingComma: 'all',
  useTabs: false,
  bracketSpacing: true,
  arrowParens: 'always',
}

/**
 * The options the formatter is called with.
 *
 * The seam's own options, plus the two things Prettier needs and the reader
 * never sees: the file name the parser is inferred from, and the plugins that
 * carry the parsers and the printers.
 */
export type PrettierFormatOptions = FormatOptions & {
  filepath: string
  plugins: unknown[]
}

/**
 * The part of the bundle that formats.
 *
 * This is Prettier's standalone build, described by what the seam needs of
 * it, so that the core does not depend on Prettier's own types.
 */
export type PrettierStandalone = {
  format(source: string, options: PrettierFormatOptions): Promise<string>
}

/**
 * The parts of the browser bundle of Prettier.
 *
 * The bundle is four files: the standalone formatter, and the three plugins
 * that carry the parsers and the printers. The `estree` plugin is required by
 * every language: it holds the printers, and it holds the language list the
 * parser is inferred from.
 */
export const PRETTIER_PART_IDS = ['standalone', 'estree', 'typescript', 'babel'] as const

export type PrettierPartId = (typeof PRETTIER_PART_IDS)[number]

/**
 * Where each part of the browser bundle of Prettier lives.
 *
 * The paths are the ones the site serves the files at. The map from those
 * paths to the files in the repository is the asset map's business
 * (`config/assets.ts`), and it reads these paths from here, so the two can
 * never disagree about what the site ships.
 */
export const PRETTIER_ASSETS: Record<PrettierPartId, string> = {
  standalone: 'codetint/prettier/standalone.mjs',
  estree: 'codetint/prettier/estree.mjs',
  typescript: 'codetint/prettier/typescript.mjs',
  babel: 'codetint/prettier/babel.mjs',
}

/** A part of the bundle that did not load, and why it did not. */
export type MissingPrettierPart = {
  part: PrettierPartId
  reason: string
}

/**
 * The Prettier bundle the formatter needs.
 *
 * A bundle that is missing a part is not used: the formatter reports which
 * part is missing rather than formatting the file with half a formatter.
 */
export type FormatBundle = {
  /** The standalone formatter, when it loaded. */
  format: PrettierStandalone | null
  /** The plugins that loaded. */
  plugins: unknown[]
  /** The parts that did not load, and why. */
  missing: MissingPrettierPart[]
}

/**
 * What one formatting produced.
 *
 * The text comes back unchanged when the formatting failed, so the caller
 * always has text to work with.
 */
export type FormatResult = {
  /** The formatted text. When the formatting failed, it is the text given. */
  text: string
  /** Whether the formatting changed the text. */
  changed: boolean
  /** What went wrong. Empty when the formatting worked. */
  diagnostics: Diagnostic[]
}

/**
 * Format a Source.
 *
 * The bundle is an input: load it with `loadPrettierBundle` and hand it over.
 * The seam is total: it returns a result for every input, and it throws for
 * none.
 */
export async function formatSource(
  source: string,
  language: FormatLanguageId,
  options: FormatOptions,
  bundle: FormatBundle,
): Promise<FormatResult> {
  if (bundle.format === null || bundle.missing.length > 0) {
    // The bundle is one thing: half of it is not a formatter, and using what
    // did load would format the file differently from the whole bundle. A
    // part that is missing is named, and the text comes back untouched (spec:
    // "with any one of them missing it reports the failure explicitly rather
    // than failing silently").
    const missing = bundle.missing.map((entry) => `${entry.part}: ${entry.reason}`)
    if (bundle.format === null) missing.push('standalone: the formatter did not load')
    return {
      text: source,
      changed: false,
      diagnostics: [{ code: 'format.partMissing', detail: missing.join('; ') }],
    }
  }

  try {
    const text = await bundle.format.format(source, {
      ...options,
      filepath: FORMAT_SPECS[language].filepath,
      plugins: bundle.plugins,
    })
    return { text, changed: text !== source, diagnostics: [] }
  } catch (error) {
    // The formatter could not format the text, usually because it does not
    // parse. It is reported, and the text the reader pasted is kept.
    return {
      text: source,
      changed: false,
      diagnostics: [{ code: 'format.failed', detail: reasonOf(error) }],
    }
  }
}
