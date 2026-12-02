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
 * The browser bundle of Prettier is four files as well, and for the same
 * reason: the standalone formatter and the three plugins that carry the
 * parsers and the printers are fetched when the reader asks for a format, not
 * with the page. They are fetched per language too, so a language pulls only
 * the parts it formats with.
 *
 * The build (`vite.config.ts`) and the tests (`tests/helpers/assets.ts`) both
 * read this map, so they can never disagree about what the site ships.
 */
import { PRETTIER_ASSETS } from '../src/languages/prettier'
import { RUFF_ASSETS } from '../src/languages/ruff'

export const ASSETS: Record<string, string> = {
  'codetint/wasm/web-tree-sitter.wasm': 'node_modules/web-tree-sitter/web-tree-sitter.wasm',
  'codetint/wasm/typescript.wasm':
    'node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm',
  'codetint/wasm/tsx.wasm': 'node_modules/tree-sitter-typescript/tree-sitter-tsx.wasm',
  'codetint/wasm/javascript.wasm':
    'node_modules/tree-sitter-javascript/tree-sitter-javascript.wasm',
  'codetint/wasm/json.wasm': 'node_modules/tree-sitter-json/tree-sitter-json.wasm',
  'codetint/wasm/python.wasm': 'node_modules/tree-sitter-python/tree-sitter-python.wasm',
  'codetint/wasm/css.wasm': 'node_modules/tree-sitter-css/tree-sitter-css.wasm',
  [PRETTIER_ASSETS.standalone]: 'node_modules/prettier/standalone.mjs',
  [PRETTIER_ASSETS.estree]: 'node_modules/prettier/plugins/estree.mjs',
  [PRETTIER_ASSETS.typescript]: 'node_modules/prettier/plugins/typescript.mjs',
  [PRETTIER_ASSETS.babel]: 'node_modules/prettier/plugins/babel.mjs',
  [PRETTIER_ASSETS.postcss]: 'node_modules/prettier/plugins/postcss.mjs',
  [RUFF_ASSETS.glue]: 'vendor/ruff/ruff_fmt_bg.js',
  [RUFF_ASSETS.wasm]: 'vendor/ruff/ruff_fmt_bg.wasm',
  'codetint/queries/nvim/ecma__highlights.scm': 'prototypes/queries/nvim/ecma__highlights.scm',
  'codetint/queries/nvim/typescript__highlights.scm':
    'prototypes/queries/nvim/typescript__highlights.scm',
  'codetint/queries/nvim/ecma__locals.scm': 'prototypes/queries/nvim/ecma__locals.scm',
  'codetint/queries/nvim/typescript__locals.scm': 'prototypes/queries/nvim/typescript__locals.scm',
  'codetint/queries/nvim/jsx__highlights.scm': 'prototypes/queries/nvim/jsx__highlights.scm',
  'codetint/queries/nvim/javascript__highlights.scm':
    'prototypes/queries/nvim/javascript__highlights.scm',
  'codetint/queries/nvim/javascript__locals.scm': 'prototypes/queries/nvim/javascript__locals.scm',
  'codetint/queries/nvim/json__highlights.scm': 'prototypes/queries/nvim/json__highlights.scm',
  'codetint/queries/nvim/css__highlights.scm': 'prototypes/queries/nvim/css__highlights.scm',
  'codetint/queries/helix/python__highlights.scm':
    'prototypes/queries/helix/python__highlights.scm',
  'codetint/queries/helix/python__locals.scm': 'prototypes/queries/helix/python__locals.scm',
  'codetint/queries/authored/typescript.scm': 'src/core/queries/authored/typescript.scm',
  'codetint/queries/authored/jsx.scm': 'src/core/queries/authored/jsx.scm',
  'codetint/queries/authored/javascript.scm': 'src/core/queries/authored/javascript.scm',
  'codetint/queries/authored/typescript-outline.scm':
    'src/core/queries/authored/typescript-outline.scm',
  'codetint/queries/authored/typescript-findings.scm':
    'src/core/queries/authored/typescript-findings.scm',
  'codetint/queries/authored/javascript-outline.scm':
    'src/core/queries/authored/javascript-outline.scm',
  'codetint/queries/authored/javascript-findings.scm':
    'src/core/queries/authored/javascript-findings.scm',
  'codetint/queries/authored/json.scm': 'src/core/queries/authored/json.scm',
  'codetint/queries/authored/json-outline.scm': 'src/core/queries/authored/json-outline.scm',
  'codetint/queries/authored/python.scm': 'src/core/queries/authored/python.scm',
  'codetint/queries/authored/python-outline.scm': 'src/core/queries/authored/python-outline.scm',
  'codetint/queries/authored/python-findings.scm': 'src/core/queries/authored/python-findings.scm',
  'codetint/queries/authored/css.scm': 'src/core/queries/authored/css.scm',
  'codetint/queries/authored/css-outline.scm': 'src/core/queries/authored/css-outline.scm',
  'codetint/queries/authored/css-findings.scm': 'src/core/queries/authored/css-findings.scm',
}

/**
 * The MIME type an asset is served with.
 *
 * The wasm has to be `application/wasm` for the browser to accept it as
 * WebAssembly, and the files of the Prettier bundle have to be a JavaScript
 * type for the browser to accept them as modules. Everything else is text.
 */
export function contentTypeFor(path: string): string {
  if (path.endsWith('.wasm')) return 'application/wasm'
  if (path.endsWith('.mjs') || path.endsWith('.js')) return 'text/javascript; charset=utf-8'
  return 'text/plain; charset=utf-8'
}
