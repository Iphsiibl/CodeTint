/**
 * Working offline.
 *
 * The grammars, their query files and the formatter's parts are large, and a
 * reader who has used a language should not download them again. They are
 * kept in the Cache API, which the page can use without a service worker, and
 * the reader below is the one that puts them there and serves them from
 * there.
 *
 * These tests use a fake Cache Storage and a fetch double that counts its
 * calls, so "not downloaded again" is a counted fact rather than a hope. The
 * loader test below is the same claim one level up: a NEW loader — a fresh
 * visit, a restarted worker — analyses the fixture with a dead network,
 * from what the previous loader left in the cache.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ASSETS, contentTypeFor } from '../config/assets'
import { analyze } from '../src/core/analyze'
import { DEFAULT_FORMAT_OPTIONS, formatSource } from '../src/core/format'
import { PRETTIER_ASSETS, PRETTIER_PARTS_FOR } from '../src/languages/prettier'
import { createLoader, loadFormatterBundle } from '../src/core/loader'
import type { AssetReader } from '../src/core/loader'
import {
  ASSET_CACHE_NAME,
  createCachedAssetReader,
  createCachedImporter,
  type CacheStorageLike,
} from '../src/worker/assetCache'
import { TYPESCRIPT_MODULE } from './fixtures/typescript-module'
import { findOutline, roleAt } from './helpers/source'

const REPO_ROOT = resolve(__dirname, '..')
const BASE_URL = 'https://assets.test/'

/** The Cache API as the reader uses it: one named cache of responses by URL. */
class MemoryCache {
  readonly entries = new Map<string, Response>()

  async match(url: string): Promise<Response | undefined> {
    return this.entries.get(url)?.clone()
  }

  async put(url: string, response: Response): Promise<void> {
    this.entries.set(url, response.clone())
  }
}

/** The part of Cache Storage the reader opens. */
class MemoryCacheStorage implements CacheStorageLike {
  readonly named = new Map<string, MemoryCache>()
  readonly opened: string[] = []

  async open(name: string): Promise<MemoryCache> {
    this.opened.push(name)
    let cache = this.named.get(name)
    if (!cache) {
      cache = new MemoryCache()
      this.named.set(name, cache)
    }
    return cache
  }
}

/** A network that serves the assets from the repository and records every call. */
function diskNetwork(): { fetch: (url: string) => Promise<Response>; calls: string[] } {
  const calls: string[] = []
  return {
    calls,
    fetch: async (url: string) => {
      calls.push(url)
      const path = url.slice(BASE_URL.length)
      const file = ASSETS[path]
      if (!file) return new Response('not found', { status: 404 })
      return new Response(readFileSync(resolve(REPO_ROOT, file)), {
        headers: { 'Content-Type': contentTypeFor(path) },
      })
    },
  }
}

describe('the asset cache', () => {
  it('serves an asset on a later visit without fetching it again', async () => {
    const storage = new MemoryCacheStorage()
    const network = diskNetwork()
    const url = new URL('codetint/queries/authored/typescript.scm', BASE_URL).href

    const firstVisit = createCachedAssetReader({ storage, fetch: network.fetch })
    const first = await (await firstVisit(url)).text()

    expect(network.calls).toEqual([url])
    expect(first.length).toBeGreaterThan(0)
    expect(storage.opened).toEqual([ASSET_CACHE_NAME])
    expect(ASSET_CACHE_NAME).toMatch(/^codetint-assets-.+$/)

    // A new reader is a restarted worker or a later page load: it shares the
    // Cache Storage and nothing else.
    const laterVisit = createCachedAssetReader({ storage, fetch: network.fetch })
    const second = await (await laterVisit(url)).text()

    expect(second).toBe(first)
    expect(network.calls).toEqual([url])
  })

  it('analyses a used language with the network gone', async () => {
    const storage = new MemoryCacheStorage()
    const network = diskNetwork()
    const coreWasmUrl = new URL('codetint/wasm/web-tree-sitter.wasm', BASE_URL).href

    const firstVisit = createLoader({
      assetBase: BASE_URL,
      coreWasmUrl,
      readAsset: createCachedAssetReader({ storage, fetch: network.fetch }),
    })
    const warm = await firstVisit.loadGrammar('typescript')
    expect(analyze(TYPESCRIPT_MODULE, 'typescript', warm).segments.length).toBeGreaterThan(0)
    expect(network.calls.length).toBeGreaterThan(0)

    // A later visit: a new loader, so nothing is kept in memory, and a network
    // that answers nothing at all.
    const gone: AssetReader = async (url) => {
      throw new Error(`the network is gone: ${url}`)
    }
    const laterVisit = createLoader({
      assetBase: BASE_URL,
      coreWasmUrl,
      readAsset: createCachedAssetReader({ storage, fetch: gone }),
    })
    const grammar = await laterVisit.loadGrammar('typescript')
    const result = analyze(TYPESCRIPT_MODULE, 'typescript', grammar)

    expect(result.segments.length).toBeGreaterThan(0)
    expect(roleAt(result.segments, TYPESCRIPT_MODULE, 'readSource', 0)).toBe('definition')
    expect(findOutline(result.outline, 'readSource')).toBeDefined()
  })

  it('formats with the network gone, from the parts the first visit cached', async () => {
    const storage = new MemoryCacheStorage()
    const network = diskNetwork()
    // The bundle is fetched per language, so only the parts this language
    // formats with are cached.
    const parts = PRETTIER_PARTS_FOR['typescript'] ?? []

    const firstVisit = createCachedAssetReader({ storage, fetch: network.fetch })
    const warm = await loadFormatterBundle(BASE_URL, 'typescript', {
      importer: createCachedImporter(firstVisit, { loadModule: nodeModule }),
    })
    expect(warm.missing).toEqual([])
    expect(network.calls).toHaveLength(parts.length)
    expect(network.calls).toEqual(
      parts.map((part) => new URL(PRETTIER_ASSETS[part], BASE_URL).href),
    )

    // A later visit: a new reader, and a network that answers nothing.
    const gone: AssetReader = async (url) => {
      throw new Error(`the network is gone: ${url}`)
    }
    const laterVisit = createCachedAssetReader({ storage, fetch: gone })
    const offline = await loadFormatterBundle(BASE_URL, 'typescript', {
      importer: createCachedImporter(laterVisit, { loadModule: nodeModule }),
    })

    const formatted = await formatSource(
      'const   x=1',
      'typescript',
      DEFAULT_FORMAT_OPTIONS,
      offline,
    )
    expect(formatted.text).toBe('const x = 1;\n')
    expect(formatted.diagnostics).toEqual([])
    expect(network.calls).toHaveLength(parts.length)
  })
})

/**
 * Node cannot import a blob URL, which is what the browser importer uses, so
 * the test imports the same text from a data URL. The bytes are Prettier's,
 * exactly as the cache served them.
 */
async function nodeModule(source: string): Promise<unknown> {
  const url = `data:text/javascript;base64,${Buffer.from(source, 'utf8').toString('base64')}`
  return await import(/* @vite-ignore */ url)
}
