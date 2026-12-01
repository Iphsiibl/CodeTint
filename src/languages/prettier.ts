/**
 * The parts of the browser bundle of Prettier.
 *
 * The bundle is four files: the standalone formatter, and the three plugins
 * that carry the parsers and the printers. The `estree` plugin is required by
 * every language: it holds the printers, and it holds the language list the
 * parser is inferred from.
 *
 * The part names and their paths are language knowledge (the `typescript` and
 * `babel` plugins are named after the syntax they parse), so they live beside
 * the grammar registry rather than in the analysis core.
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
