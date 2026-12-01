/**
 * The formatter the tool knows, and the languages that name one.
 *
 * The map from language to formatter is optional, so a language that is not
 * in it names no formatter, and that is a state the tool reports rather than
 * an error. Python is the language that arrives next and has no formatter of
 * its own until one lands for it, so it stands for the state here.
 */
import type { LanguageId } from '../../src/languages/language'

/** A language that names no formatter. */
export const NO_FORMATTER = 'python' as unknown as LanguageId
