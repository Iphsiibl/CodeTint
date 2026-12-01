# Implementation plan — issue #12 "Work offline"

## What the ticket asks for

- [x] Grammar files and the Prettier plugin modules are put into the Cache API
      directly and are not downloaded again on a later visit
- [x] A service worker lets the app shell load while offline, and serves asset
      fetches cache-first
- [x] The worker is registered in production builds only, so the dev server
      still serves every file fresh
- [x] With the network off, a language used before still analyses and colours
      correctly — grammar, binding wasm and query files all come from the cache
- [x] The analysis worker does not hard-fail offline
- [x] Tests prove the second load does no network request, and a browser test
      reloads the page offline and still gets tinted output

## Measured facts that shape the work

- A language is not one file. The TypeScript path is the binding's wasm
  (210.69 kB), the grammar's wasm (1,413.85 kB) and seven query files; TSX adds
  a 1,445.64 kB grammar, JavaScript a 411.77 kB one. The formatter is four files
  totalling 1.53 MB. Fetching any of them again on a later visit is the cost the
  ticket exists to remove.
- `new URL(path, assetBase)` is how every asset URL is built today, and
  `assetBase` is the directory of the page. The service worker has to keep that
  property: the app is built with `base: './'` and ticket #13 will move it to a
  sub-path, so the worker resolves its files against
  `self.registration.scope` rather than `/`.
- The binding fetches `web-tree-sitter.wasm` itself, relative to its module
  URL, unless it is handed the bytes as `wasmBinary`. Offline, that fetch would
  fail even though the bytes are in the cache, so the loader reads the binding's
  wasm through the same cache-first reader and passes `wasmBinary`.
- A dynamic `import()` of a Prettier part goes through the browser's HTTP cache,
  not the Cache API, and cannot be relied on when the network is gone. The part
  is read as text through the cache and imported from a blob URL instead.
- Static servers send `Vary: Origin` (Vite's preview does). `Cache.match` is
  Vary-aware, so a response stored with no `Origin` did not match the page's
  subresource requests and the offline reload failed with `ERR_FAILED` while
  the shell itself loaded. The service worker matches with `ignoreVary: true`;
  these URLs are its own files and do not vary by request header.
- Node cannot import a blob URL (`Only URLs with a scheme in: file, data, and
  node are supported`), so the importer takes a `loadModule` seam. The browser
  uses the blob; the Node test imports the same bytes from a data URL. This is
  a real environment difference, not a test-only reset.
- The Cache API works from a page and a worker without a service worker, which
  is why the grammar/Prettier caching is testable and useful on its own; the
  worker only adds the shell.

## The work

1. `src/worker/assetCache.ts` — new. `createCachedAssetReader` opens one
   versioned cache (`codetint-assets-<version>`), serves `cache.match` first,
   fetches on a miss and stores the response. A cache that cannot be read or
   written is not a load failure: the fetched response is still returned.
   `createCachedImporter` reads a Prettier part through that reader and imports
   its text from a blob. `ASSET_CACHE_NAME` is versioned by
   `__CODETINT_VERSION__`.
2. `src/core/loader.ts` — `AssetReader` is injected through `LoadOptions`;
   `initParser` accepts the reader, reads the binding's wasm once and passes
   `wasmBinary`. The module-global grammar maps became
   `createLoader(options): Loader`, so a restarted worker is visibly a new
   loader that must find its assets in the cache. `loadPrettierBundle` takes
   `{ importer }` instead of a positional importer.
3. `src/worker/codetint.worker.ts` — in a production build the worker reads
   through `createCachedAssetReader` and imports Prettier through
   `createCachedImporter`; in dev both are absent and every file is fetched
   fresh. One loader and one bundle live for the worker's lifetime.
4. `config/serviceWorker.ts` — the service worker source. Install precaches the
   shell (`./`, `./index.html`, emitted JS and CSS); activate deletes older
   `codetint-*` caches and claims clients; navigations are network-first with a
   cached-shell fallback; every other same-origin GET is cache-first. Runtime
   assets share `codetint-assets-<version>` with the page's reader.
5. `vite.config.ts` — computes a version from the bytes of every shipped asset,
   writes it as `__CODETINT_VERSION__`, and writes `sw.js` in `writeBundle` with
   the emitted script/style names in its precache list.
6. `src/main.tsx` — registers `new URL('sw.js', document.baseURI)` after load,
   only when `import.meta.env.PROD` and service workers exist.
7. `tests/offline.test.ts` — a fake `CacheStorage` and a fetch double that
   counts calls prove a later reader (a new worker, a later visit) serves from
   the cache with no network call, for a grammar path, a whole TypeScript
   analysis with a dead network, and the four Prettier parts loaded and used to
   format.
8. `tests/helpers/grammar.ts` — loads through `createLoader`, the new seam.
9. `tests/prettierBundle.test.ts` — the importer is passed as an option.
10. `e2e/codetint.spec.ts` — loads the app, pastes the fixture, waits for the
    worker to control the page, sets the context offline, reloads, pastes again
    and asserts the definition is tinted.
11. `README.md` — the offline bullet, and offline removed from "Still to come".

## What it measured

`tests/offline.test.ts` counts network calls, not cache state:

- "serves an asset on a later visit without fetching it again" — one fetch for
  two independent readers, and the cache name is `codetint-assets-<version>`.
- "analyses a used language with the network gone" — the second loader's
  network throws on every URL; the analysis still yields segments, roles and an
  outline.
- "formats with the network gone, from the parts the first visit cached" — the
  first visit fetches exactly the four `PRETTIER_ASSETS` URLs; the second, over
  a dead network, formats `const   x=1` to `const x = 1;` and fetches nothing.

The browser test "opens with the network gone and still tints a language used
before" proves the whole path. After the first paste the page's Cache Storage
held the shell (6 URLs) and the runtime assets (9 URLs: binding wasm, TypeScript
wasm and seven query files). Offline, the reload returned the cached
`index.html` with status 200, and the analysis produced a segment with role
`definition` on `readSource`.

`npm run build` writes a `sw.js` whose `VERSION` is the 12-character hash of the
shipped asset bytes (`a05ac1539df2` for this working tree) and whose precache
list is `./`, `./index.html`, `./assets/index-*.css`, `./assets/index-*.js`,
`./assets/__vite-browser-external-*.js` and the worker chunk.
