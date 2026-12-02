/**
 * The formatters the tool knows, and how their bundles are loaded.
 *
 * A Format is applied by a Formatter, and a Language names one (ADR 0004).
 * The seam talks to a Formatter and never names one, so the names of the
 * formatters, and the way each one's bundle is put together, live here and
 * not in the analysis core.
 */
import type { AssetReader } from '../core/loader'
import type { FormatterBundle } from '../core/format'
import { loadPrettierBundle } from './prettier'
import { loadRuffBundle } from './ruff'
import type { LanguageId } from './language'

/** A formatter the tool can apply a Format with. */
export type FormatterId = 'prettier' | 'ruff'

/** How a module of a formatter's bundle is fetched. */
export type ModuleImporter = (url: string) => Promise<unknown>

/**
 * Everything a formatter's bundle is made of, in one place.
 *
 * A bundle is not always made of modules: Ruff's is a module and a wasm, and
 * the wasm is read as bytes rather than imported. So a loader gets both an
 * importer and a reader, and the network is only ever reached through them.
 */
export type BundleContext = {
  /** The absolute base URL the assets are served from. */
  assetBase: string
  /** The language the bundle is for. */
  language: LanguageId
  /** How a part's URL becomes a module. */
  importer: ModuleImporter
  /** How an asset is read, for the parts that are not modules. */
  readAsset: AssetReader
}

/**
 * How one formatter's bundle for one language is fetched and put together.
 */
export type BundleLoader = (context: BundleContext) => Promise<FormatterBundle>

/** The loader for each formatter's bundle. */
export const FORMATTER_LOADERS: Record<FormatterId, BundleLoader> = {
  prettier: loadPrettierBundle,
  ruff: loadRuffBundle,
}

/**
 * Whether a formatter takes the reader's style options.
 *
 * The options are the formatter's own, and a formatter does not have to have
 * any (ADR 0004): Prettier's are a dozen knobs the reader chooses, and Ruff's
 * are a different set that the product does not offer yet. A formatter that
 * takes none is applied with its defaults, and the interface says so instead
 * of showing a panel that would do nothing.
 */
export const FORMATTER_TAKES_OPTIONS: Record<FormatterId, boolean> = {
  prettier: true,
  ruff: false,
}

/** Whether the formatter takes the reader's style options. */
export function formatterTakesOptions(formatter: FormatterId): boolean {
  return FORMATTER_TAKES_OPTIONS[formatter]
}
