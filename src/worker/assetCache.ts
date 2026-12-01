/**
 * The Cache API reader for the runtime assets.
 *
 * The grammars, their query files and the formatter's parts are large enough
 * that fetching them again on every visit is the wrong trade. They are put
 * into a Cache Storage cache directly, which the page and the worker can do
 * without a service worker, and every later visit is served from there.
 *
 * The cache has one versioned name per build. The version is written into the
 * bundle by `vite.config.ts` from the content of the shipped assets, so a new
 * deployment gets a new cache rather than serving the previous build's files
 * from a URL that has not changed. In a plain Node run the constant is absent
 * and the reader falls back to the network; the tests always inject both the
 * storage and the fetch, so nothing here depends on a browser being present.
 *
 * The reader never turns a cache problem into a load failure. Storage can be
 * full, blocked or unavailable, and a grammar that has arrived is still a
 * grammar, so a failed read falls back to the network and a failed write is
 * ignored.
 */
import type { AssetReader } from '../core/loader'

/**
 * The build's version, written in by Vite's `define`.
 *
 * It is declared here rather than imported so that a Node run — where the
 * define has not happened — still type-checks; `typeof` on an undeclared
 * name is safe at runtime, and yields "undefined".
 */
declare const __CODETINT_VERSION__: string

const VERSION = typeof __CODETINT_VERSION__ === 'string' ? __CODETINT_VERSION__ : 'dev'

/** The name of the cache the runtime assets live in. One per build. */
export const ASSET_CACHE_NAME = `codetint-assets-${VERSION}`

/** The part of `fetch` the reader needs. */
export type FetchLike = (url: string) => Promise<Response>

/** The part of a `Cache` the reader uses. */
export type CacheLike = {
  match(url: string): Promise<Response | undefined>
  put(url: string, response: Response): Promise<void>
}

/** The part of `CacheStorage` the reader uses. */
export type CacheStorageLike = {
  open(name: string): Promise<CacheLike>
}

export type CachedAssetOptions = {
  /**
   * The Cache Storage to use.
   *
   * Omitted means the browser's own; `null` means there is none and every
   * asset comes from the network.
   */
  storage?: CacheStorageLike | null
  /** The network, when the cache does not have the asset. */
  fetch?: FetchLike
  /** The cache's name. Omitted means this build's name. */
  cacheName?: string
}

/** The browser's Cache Storage, when there is one. */
export function browserCacheStorage(): CacheStorageLike | null {
  const storage = (globalThis as { caches?: CacheStorageLike }).caches
  return storage ?? null
}

/**
 * A reader that serves an asset from the cache, and fetches it only when the
 * cache does not have it.
 *
 * The response that was fetched is put into the cache immediately, so the
 * next visit — and a restarted worker — finds it there.
 */
export function createCachedAssetReader(options: CachedAssetOptions = {}): AssetReader {
  const storage = options.storage === undefined ? browserCacheStorage() : options.storage
  const fetchAsset: FetchLike = options.fetch ?? ((url) => fetch(url))
  const cacheName = options.cacheName ?? ASSET_CACHE_NAME

  return async (url: string) => {
    if (storage === null) return fetchAsset(url)

    let cache: CacheLike
    try {
      cache = await storage.open(cacheName)
    } catch {
      return fetchAsset(url)
    }

    try {
      const cached = await cache.match(url)
      if (cached !== undefined) return cached
    } catch {
      // A cache that cannot be read is not a reason to fail a load.
    }

    const response = await fetchAsset(url)
    if (response.ok) {
      try {
        await cache.put(url, response.clone())
      } catch {
        // A cache that cannot be written is not a reason to fail a load
        // either: the response in hand is still the asset that was asked for.
      }
    }
    return response
  }
}

export type CachedImporterOptions = {
  /**
   * How a part's text becomes a module.
   *
   * The default imports a blob URL, which is what a browser supports; Node
   * cannot import blob URLs, so a Node test supplies a data-URL importer.
   */
  loadModule?: (source: string) => Promise<unknown>
}

/** Import a module's source from a blob, and let the blob go afterwards. */
async function importBlob(source: string): Promise<unknown> {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
  try {
    return await import(/* @vite-ignore */ url)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * An importer for the formatter's parts that goes through the cache.
 *
 * A dynamic `import()` of the asset URL would be served by the browser's HTTP
 * cache, not by the Cache API, and would fail offline. The part's text is
 * therefore read through the same cache-first reader and imported from a
 * blob, so the second visit never touches the network.
 */
export function createCachedImporter(
  readAsset: AssetReader,
  options: CachedImporterOptions = {},
): (url: string) => Promise<unknown> {
  const loadModule = options.loadModule ?? importBlob

  return async (url: string) => {
    const response = await readAsset(url)
    if (!response.ok) {
      throw new Error(`could not load ${url}: ${response.status} ${response.statusText}`)
    }
    return await loadModule(await response.text())
  }
}
