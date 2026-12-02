/**
 * Ruff's formatter, as the browser bundle carries it.
 *
 * Prettier does not read Python, so Python's formatter is Ruff's: the
 * formatter-only build of Ruff's formatter, which is Black-compatible and
 * carries no linter. The bundle is two files: the wasm itself and the
 * glue that binds it to JavaScript.
 *
 * The glue is a plain module - it imports nothing - and the wasm is injected
 * into it, so the two are put together here rather than by a module
 * importer. That matters offline: the glue is read through the cache and
 * imported from a blob, and a blob cannot resolve a relative import.
 *
 * Ruff's own API is Ruff's: it takes the source, the name of the file the
 * source is in, and a configuration. The configuration is left out, so Ruff
 * formats with its own defaults (spec: "Python formats with Ruff's
 * defaults").
 */
import { reasonOf } from '../core/errors'
import type { Formatter, FormatterBundle, MissingFormatterPart } from '../core/format'
import type { BundleContext } from './formatters'

/**
 * Where the two files of Ruff's bundle live.
 *
 * The paths are the ones the site serves the files at. The map from those
 * paths to the files in the repository is the asset map's business
 * (`config/assets.ts`), and it reads these paths from here, so the two can
 * never disagree about what the site ships.
 */
export const RUFF_ASSETS = {
  glue: 'codetint/ruff/ruff_fmt_bg.js',
  wasm: 'codetint/ruff/ruff_fmt_bg.wasm',
} as const

/**
 * The part of the glue the formatter needs.
 *
 * The glue exports the functions the wasm calls (`__wbg_*`) and the ones the
 * wasm exports back (`__wbindgen_*`), and it exports two more: the function
 * that formats, and the one that hands the wasm's exports to the glue.
 */
type RuffGlue = {
  /** Format the whole source. */
  format(input: string, path?: string | null, config?: unknown): string
  /** Hand the wasm's exports to the glue. */
  __wbg_set_wasm(exports: WebAssembly.Exports): void
  [name: string]: unknown
}

/**
 * The formatter each glue module is bound to.
 *
 * The glue caches the view it reads the wasm's memory through, and it only
 * refreshes that view when the memory it holds is empty. So a glue module is
 * bound to **one** wasm: binding a second one to it would leave the glue
 * reading the first one's memory, and the text it produced would be
 * nonsense. The binding is therefore remembered, and a second load of the
 * same glue hands back the formatter it already made.
 *
 * The key is the module itself, so a fresh module - which is what the
 * browser's blob import gives every time - is bound afresh.
 */
const boundFormatters = new WeakMap<object, Formatter>()

/**
 * The imports the wasm asks for, taken from the glue.
 *
 * The wasm names the module it imports from, and the names it imports. The
 * glue provides all of them, so the import object is built from the wasm's
 * own list rather than from a name written down here: a name written down
 * would be a name that could drift from the artefact.
 */
function importsOf(module: WebAssembly.Module, glue: RuffGlue): WebAssembly.Imports {
  const imports: Record<string, Record<string, WebAssembly.ImportValue>> = {}
  for (const descriptor of WebAssembly.Module.imports(module)) {
    const provided = glue[descriptor.name]
    if (typeof provided !== 'function') {
      throw new Error(`the bundle does not provide ${descriptor.name}`)
    }
    const namespace = imports[descriptor.module] ?? {}
    namespace[descriptor.name] = provided
    imports[descriptor.module] = namespace
  }
  return imports
}

/**
 * The formatter the bundle makes.
 *
 * Ruff's formatter is synchronous, and the seam's is not: the seam awaits
 * every formatter, so the synchronous one is wrapped rather than the seam
 * knowing that one of them happens to be fast.
 */
function ruffFormatter(glue: RuffGlue): Formatter {
  return {
    format: async (source, options) => glue.format(source, options.fileName, undefined),
  }
}

/**
 * Load the bundle of Ruff's formatter.
 *
 * The two files are fetched separately and a failure in either is recorded
 * rather than thrown: a bundle that is missing a part is not a formatter, and
 * the reader is told which part is missing instead of being given a file that
 * was formatted by half of Ruff.
 */
export async function loadRuffBundle(context: BundleContext): Promise<FormatterBundle> {
  const missing: MissingFormatterPart[] = []
  let glue: RuffGlue | null = null
  let bytes: ArrayBuffer | null = null

  try {
    const url = new URL(RUFF_ASSETS.glue, context.assetBase).href
    const module = await context.importer(url)
    const candidate = (module as { default?: unknown }).default ?? module
    const build = candidate as RuffGlue
    if (typeof build.format !== 'function' || typeof build.__wbg_set_wasm !== 'function') {
      throw new Error('the bundle does not export a formatter')
    }
    glue = build
  } catch (error) {
    missing.push({ part: 'glue', reason: reasonOf(error) })
  }

  if (glue === null) {
    return { formatter: null, missing }
  }

  // A glue that is already bound to a wasm keeps that binding: the second
  // wasm would not be read, and the glue's cached view of the first one's
  // memory would be stale.
  const bound = boundFormatters.get(glue)
  if (bound !== undefined) {
    return { formatter: bound, missing }
  }

  try {
    const url = new URL(RUFF_ASSETS.wasm, context.assetBase).href
    const response = await context.readAsset(url)
    if (!response.ok) {
      throw new Error(
        `could not load ${RUFF_ASSETS.wasm}: ${response.status} ${response.statusText}`,
      )
    }
    bytes = await response.arrayBuffer()
  } catch (error) {
    missing.push({ part: 'wasm', reason: reasonOf(error) })
  }

  if (bytes === null) {
    return { formatter: null, missing }
  }

  try {
    const module = await WebAssembly.compile(bytes)
    const instance = await WebAssembly.instantiate(module, importsOf(module, glue))
    glue.__wbg_set_wasm(instance.exports)
    const formatter = ruffFormatter(glue)
    boundFormatters.set(glue, formatter)
    return { formatter, missing }
  } catch (error) {
    missing.push({ part: 'wasm', reason: reasonOf(error) })
    return { formatter: null, missing }
  }
}
