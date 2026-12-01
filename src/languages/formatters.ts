/**
 * The formatters the tool knows, and how their bundles are loaded.
 *
 * A Format is applied by a Formatter, and a Language names one (ADR 0004).
 * The seam talks to a Formatter and never names one, so the names of the
 * formatters, and the way each one's bundle is put together, live here and
 * not in the analysis core.
 */
import type { FormatterBundle } from '../core/format'
import { loadPrettierBundle } from './prettier'
import type { LanguageId } from './language'

/** A formatter the tool can apply a Format with. */
export type FormatterId = 'prettier'

/** How a module of a formatter's bundle is fetched. */
export type ModuleImporter = (url: string) => Promise<unknown>

/**
 * How one formatter's bundle for one language is fetched and put together.
 *
 * The loader that fetches the modules is injected, so the network is only
 * ever reached through the core's loader.
 */
export type BundleLoader = (
  assetBase: string,
  language: LanguageId,
  importer: ModuleImporter,
) => Promise<FormatterBundle>

/** The loader for each formatter's bundle. */
export const FORMATTER_LOADERS: Record<FormatterId, BundleLoader> = {
  prettier: loadPrettierBundle,
}
