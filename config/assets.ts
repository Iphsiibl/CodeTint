/**
 * The static assets the site needs at runtime, and where they come from.
 *
 * Every grammar and every query file is served as a SEPARATE static file so
 * that the first page load carries no grammar payload: the loader fetches a
 * grammar only when a language is chosen. The evidence report's D7 section
 * measured that GitHub Pages serves `.wasm` as `application/wasm`, but the
 * loader hands the binding a `Uint8Array` anyway, so a wrong MIME type could
 * never break the grammar load.
 *
 * The community query sets are the vendored nvim-treesitter files that live in
 * `prototypes/queries/nvim/` (see `prototypes/README.md` for provenance and
 * licensing). CodeTint's own rules live in `src/core/queries/authored/`.
 *
 * The build (`vite.config.ts`) and the tests (`tests/helpers/assets.ts`) both
 * read this map, so they can never disagree about what the site ships.
 */
export const ASSETS: Record<string, string> = {
  'codetint/wasm/web-tree-sitter.wasm': 'node_modules/web-tree-sitter/web-tree-sitter.wasm',
  'codetint/wasm/typescript.wasm':
    'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm',
  'codetint/queries/nvim/ecma__highlights.scm': 'prototypes/queries/nvim/ecma__highlights.scm',
  'codetint/queries/nvim/typescript__highlights.scm':
    'prototypes/queries/nvim/typescript__highlights.scm',
  'codetint/queries/nvim/ecma__locals.scm': 'prototypes/queries/nvim/ecma__locals.scm',
  'codetint/queries/nvim/typescript__locals.scm': 'prototypes/queries/nvim/typescript__locals.scm',
  'codetint/queries/authored/typescript.scm': 'src/core/queries/authored/typescript.scm',
  'codetint/queries/authored/typescript-outline.scm':
    'src/core/queries/authored/typescript-outline.scm',
  'codetint/queries/authored/typescript-findings.scm':
    'src/core/queries/authored/typescript-findings.scm',
}
