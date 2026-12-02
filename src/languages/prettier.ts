/**
 * The parts of the browser bundle of Prettier, and the formatter they make.
 *
 * The bundle is the standalone formatter and the plugins that carry the
 * parsers and the printers. The `estree` plugin carries the printers and the
 * language list the parser is inferred from, and every JavaScript language
 * needs it. A language Prettier reads with a printer of its own - CSS, for
 * one - needs that printer instead, and does not need `estree` at all.
 *
 * The part names and their paths are language knowledge (the `typescript` and
 * `babel` plugins are named after the syntax they parse), so they live beside
 * the grammar registry rather than in the analysis core.
 *
 * The bundle is fetched per language: TypeScript needs the TypeScript plugin
 * and JavaScript needs the Babel one, and neither needs the other's. Reading
 * a stylesheet should not drag in the TypeScript printer.
 */
import { reasonOf } from '../core/errors'
import type { Formatter, FormatterBundle, MissingFormatterPart } from '../core/format'
import type { ModuleImporter } from './formatters'
import type { LanguageId } from './language'
import { FORMAT_SPECS } from './registry'

export const PRETTIER_PART_IDS = ['standalone', 'estree', 'typescript', 'babel', 'postcss'] as const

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
  postcss: 'codetint/prettier/postcss.mjs',
}

/**
 * The parts of the bundle each language needs.
 *
 * The bundle is fetched per language, so a language pulls only what it
 * formats with. A language Prettier does not format is absent, and a
 * language that names no formatter at all pulls nothing.
 */
export const PRETTIER_PARTS_FOR: Partial<Record<LanguageId, readonly PrettierPartId[]>> = {
  typescript: ['standalone', 'estree', 'typescript'],
  tsx: ['standalone', 'estree', 'typescript'],
  javascript: ['standalone', 'estree', 'babel'],
  json: ['standalone', 'estree', 'babel'],
  // CSS has a printer of its own: the `postcss` plugin carries the parser
  // and the printer for it, and the `estree` printer is not among them.
  css: ['standalone', 'postcss'],
}

/** The standalone build of Prettier, as the bundle carries it. */
type PrettierStandalone = {
  format(source: string, options: unknown): Promise<string>
}

/**
 * The formatter the browser bundle of Prettier makes.
 *
 * Prettier's own API is Prettier's: it infers its parser from the name of
 * the file, and it needs the plugins that carry the parsers and the
 * printers. The seam is handed a Formatter and never sees any of it.
 */
function prettierFormatter(
  standalone: PrettierStandalone,
  plugins: readonly unknown[],
  fileName: string,
): Formatter {
  return {
    format: (source, options) =>
      standalone.format(source, { ...options, filepath: fileName, plugins }),
  }
}

/**
 * Load the browser bundle of Prettier for one language.
 *
 * Prettier's standalone build cannot format anything on its own: it needs
 * the plugins that carry the parsers and the printers, and it says so when
 * one is missing ("Couldn't resolve parser "typescript". Plugins must be
 * explicitly added to the standalone bundle."). The bundle is therefore made
 * of several files, and they are fetched on demand and kept, exactly like
 * the grammars: the first page load carries no formatter payload (evidence
 * report, section D4).
 *
 * Every part is loaded on its own, and a part that fails is recorded rather
 * than thrown: a bundle that is missing one part is not a formatter, and the
 * reader is told which part is missing instead of being given a file that
 * was formatted by half of Prettier.
 */
export async function loadPrettierBundle(
  assetBase: string,
  language: LanguageId,
  importer: ModuleImporter,
): Promise<FormatterBundle> {
  const missing: MissingFormatterPart[] = []
  const plugins: unknown[] = []
  let standalone: PrettierStandalone | null = null

  for (const part of PRETTIER_PARTS_FOR[language] ?? []) {
    const url = new URL(PRETTIER_ASSETS[part], assetBase).href
    try {
      const module = await importer(url)
      const candidate = (module as { default?: unknown }).default ?? module
      if (part === 'standalone') {
        const build = candidate as { format?: unknown }
        if (typeof build.format !== 'function') {
          throw new Error('the standalone bundle does not export a formatter')
        }
        standalone = { format: build.format as PrettierStandalone['format'] }
      } else {
        // Each plugin is the default export of its own file: the parsers, the
        // printers and the language list the parser is inferred from. A module
        // that carries neither is not a plugin, and would leave Prettier with
        // half of what it needs.
        const plugin = candidate as { parsers?: unknown; printers?: unknown }
        if (!plugin.parsers && !plugin.printers) {
          throw new Error('the module carries no parsers and no printers')
        }
        plugins.push(plugin)
      }
    } catch (error) {
      missing.push({ part, reason: reasonOf(error) })
    }
  }

  const fileName = FORMAT_SPECS[language]?.fileName
  if (standalone === null || fileName === undefined) {
    return { formatter: null, missing }
  }
  return { formatter: prettierFormatter(standalone, plugins, fileName), missing }
}
