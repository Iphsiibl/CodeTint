/**
 * The formatter the tool knows, and the languages that name one.
 *
 * The map from language to formatter is optional, so a language that is not
 * in it names no formatter, and that is a state the tool reports rather than
 * an error.
 *
 * Every language the product ships names a formatter now - Python got Ruff's
 * with ticket #18 - so the state is reached with a language that is not one.
 * It is still a state the seam has to handle: a language whose formatter
 * could not be found must report it, not throw.
 */
import type { LanguageId } from '../../src/languages/language'

/** A language that names no formatter. */
export const NO_FORMATTER = 'cobol' as unknown as LanguageId
