/**
 * The formatting seam.
 *
 * Formatting is a separate, explicit step, never a precondition of the
 * analysis. The analysis seam analyses exactly the text it is given, so the
 * interface formats the text, puts the formatted text back, and lets the
 * analysis run again: the offsets always refer to the text on screen (spec,
 * "The core seam").
 *
 * The seam talks to a Formatter and never names one. A Format is applied by
 * whichever Formatter the Language names, and a Language may name none at
 * all (ADR 0004). The formatter is an input, not something the seam looks
 * up: `loadFormatterBundle` fetches it and hands it over, exactly as
 * `loadGrammar` hands the grammar to `analyze`.
 *
 * It never throws. A file that does not parse, a bundle that is missing a
 * part, or a Language that names no formatter, produces a diagnostic, and the
 * text that was given comes back unchanged so that the analysis can still
 * run on it (spec, "A formatting failure is a diagnostic, not an exception").
 */
import { FORMAT_SPECS } from '../languages/registry'
import type { LanguageId } from '../languages/language'
import { reasonOf } from './errors'
import type { Diagnostic } from './types'

/** Whether a trailing comma is written after the last item of a list. */
export type TrailingComma = 'none' | 'es5' | 'all'

/** Whether an arrow function's single argument is wrapped in brackets. */
export type ArrowParens = 'always' | 'avoid'

/**
 * The style the formatter applies.
 *
 * Every option here is the formatter's own, and every one of them changes
 * the result. The defaults are the formatter's defaults, so a file that is
 * already formatted in the usual way is reported as needing no change.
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
 * The tool that applies a Format.
 *
 * The seam calls this and never names one: which formatter a Language gets
 * is the Language's business, and the seam only knows that some formatter
 * applies the Format.
 */
export type Formatter = {
  /**
   * Apply the Format to the Source.
   *
   * The options carry the style the reader asked for, and the name of the
   * file the Source is in: a formatter that infers its parser from the name
   * needs it, and the seam is the one that knows the Language.
   */
  format(source: string, options: FormatterOptions): Promise<string>
}

/**
 * The options a formatter is called with.
 *
 * The seam's own options, plus the name of the file the Source is in. The
 * name carries no path and no folder: `source.tsx` is a TSX file wherever it
 * sits.
 */
export type FormatterOptions = FormatOptions & {
  /** The name of the file the Source is in, without a path. */
  fileName: string
}

/** A part of a formatter's bundle that did not load, and why it did not. */
export type MissingFormatterPart = {
  /** The part's name, as the bundle calls it. */
  part: string
  /** Why it did not load. */
  reason: string
}

/**
 * The formatter a Language's bundle produced.
 *
 * A bundle that is missing a part is not used: the seam reports which part
 * is missing rather than formatting the file with half a formatter.
 */
export type FormatterBundle = {
  /** The formatter, when the Language names one and its parts loaded. */
  formatter: Formatter | null
  /** The parts that did not load, and why. */
  missing: MissingFormatterPart[]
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
 * The bundle is an input: load it with `loadFormatterBundle` and hand it
 * over. The seam is total: it returns a result for every input, and it
 * throws for none.
 */
export async function formatSource(
  source: string,
  language: LanguageId,
  options: FormatOptions,
  bundle: FormatterBundle,
): Promise<FormatResult> {
  const spec = FORMAT_SPECS[language]
  if (spec === undefined) {
    // The Language names no formatter. That is a state, not an error: the
    // text comes back untouched and the reader is told why (spec: "a
    // language with no formatter is a first-class state, not an error").
    return {
      text: source,
      changed: false,
      diagnostics: [{ code: 'format.noFormatter', detail: `no formatter for ${language}` }],
    }
  }

  if (bundle.formatter === null || bundle.missing.length > 0) {
    // The bundle is one thing: half of it is not a formatter, and using what
    // did load would format the file differently from the whole bundle. A
    // part that is missing is named, and the text comes back untouched (spec:
    // "with any one of them missing it reports the failure explicitly rather
    // than failing silently").
    const missing = bundle.missing.map((entry) => `${entry.part}: ${entry.reason}`)
    if (bundle.formatter === null) missing.push('the formatter did not load')
    return {
      text: source,
      changed: false,
      diagnostics: [{ code: 'format.partMissing', detail: missing.join('; ') }],
    }
  }

  try {
    const text = await bundle.formatter.format(source, { ...options, fileName: spec.fileName })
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
