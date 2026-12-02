/**
 * Ruff's formatter.
 *
 * Prettier does not read Python, so Python is formatted by Ruff: the
 * formatter-only build of Ruff's formatter, which is Black-compatible and
 * carries no linter.
 *
 * The bundle is two vendored files - the wasm and the glue that binds it to
 * JavaScript - and the test loads them the way the browser does, by their
 * runtime path out of the asset map, so a bundle that loaded but cannot
 * format is a failure here.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ASSETS } from '../config/assets'
import { DEFAULT_FORMAT_OPTIONS, formatSource } from '../src/core/format'
import { loadFormatterBundle, type AssetReader } from '../src/core/loader'
import { formatterTakesOptions } from '../src/languages/formatters'
import type { ModuleImporter } from '../src/languages/formatters'
import { RUFF_ASSETS } from '../src/languages/ruff'

const repoRoot = resolve(__dirname, '..')
const assetBase = 'https://assets.test/'

/**
 * The SHA-256 of the vendored wasm.
 *
 * The build is a community rebuild of Ruff's formatter, pinned by version
 * and by this hash: a different artefact is a different formatter, and the
 * output would not be the output this product measured.
 */
const RUFF_WASM_SHA256 = '675eaff953765b2b3a82b8c37f2de256ab718cd2e92e17674b5f2d570ad3f98e'

/** The file an asset path points at, in the repository. */
function fileOf(path: string): string {
  const file = ASSETS[path]
  if (!file) throw new Error(`no asset named ${path}`)
  return resolve(repoRoot, file)
}

/**
 * Loads an asset of the site from the repository.
 *
 * Node cannot import a module over HTTP, so the test loads the file the
 * asset map points at. The path it is asked for is the path the browser
 * would ask for.
 *
 * Every load asks for a **fresh** module, the way the browser's blob import
 * does: the glue binds itself to one wasm, and a module that has already
 * been bound must not be bound again.
 */
let loads = 0
const fromDisk: ModuleImporter = async (url) => {
  const requested = url.replace(assetBase, '')
  loads += 1
  return await import(`${pathToFileURL(fileOf(requested)).href}?load=${loads}`)
}

/** Reads an asset of the site from the repository, as bytes. */
const bytesFromDisk: AssetReader = async (url) => {
  const requested = url.replace(assetBase, '')
  const body = readFileSync(fileOf(requested))
  return new Response(body, { status: 200 })
}

/** The bundle of Ruff's formatter, as the browser would load it. */
async function ruffBundle() {
  return await loadFormatterBundle(assetBase, 'python', {
    importer: fromDisk,
    readAsset: bytesFromDisk,
  })
}

describe("Ruff's formatter", () => {
  it('asks for the two files of its bundle, and each of them is an asset of the site', async () => {
    const asked: string[] = []
    await loadFormatterBundle(assetBase, 'python', {
      importer: async (url) => {
        asked.push(url)
        return await fromDisk(url)
      },
      readAsset: async (url) => {
        asked.push(url)
        return await bytesFromDisk(url)
      },
    })

    expect(asked).toHaveLength(2)
    for (const url of asked) {
      const requested = url.replace(assetBase, '')
      expect(ASSETS[requested], requested).toBeDefined()
    }
  })

  it('formats Python the way Ruff formats it', async () => {
    const bundle = await ruffBundle()
    expect(bundle.missing).toEqual([])
    expect(bundle.formatter).not.toBeNull()

    const source = ['import os', '', '', 'def foo(a, b=2) -> int:', '    return a+b', ''].join('\n')
    const result = await formatSource(source, 'python', DEFAULT_FORMAT_OPTIONS, bundle)

    expect(result.diagnostics).toEqual([])
    expect(result.changed).toBe(true)
    // Ruff's formatter is Black-compatible: it puts the operator's spaces
    // around it, and it leaves the blank lines between the definitions.
    expect(result.text).toBe(
      ['import os', '', '', 'def foo(a, b=2) -> int:', '    return a + b', ''].join('\n'),
    )
  })

  it('formats the same text the same way twice', async () => {
    // Formatting is idempotent, so a second format changes nothing. The
    // reader is told so, and the text is not churned.
    const bundle = await ruffBundle()
    const source = 'x = {  "a":37 }\n'
    const once = await formatSource(source, 'python', DEFAULT_FORMAT_OPTIONS, bundle)
    const twice = await formatSource(once.text, 'python', DEFAULT_FORMAT_OPTIONS, bundle)

    expect(once.text).toBe('x = {"a": 37}\n')
    expect(twice.text).toBe(once.text)
    expect(twice.changed).toBe(false)
  })

  it('names the wasm when it does not load', async () => {
    const bundle = await loadFormatterBundle(assetBase, 'python', {
      importer: fromDisk,
      readAsset: async () => new Response('not a wasm', { status: 200 }),
    })

    expect(bundle.formatter).toBeNull()
    expect(bundle.missing.map((entry) => entry.part)).toContain('wasm')

    const result = await formatSource('x = 1\n', 'python', DEFAULT_FORMAT_OPTIONS, bundle)
    expect(result.diagnostics[0]?.code).toBe('format.partMissing')
    // The text is untouched, so the analysis still runs on it.
    expect(result.text).toBe('x = 1\n')
  })

  it('names the glue when it does not load', async () => {
    const bundle = await loadFormatterBundle(assetBase, 'python', {
      importer: async () => {
        throw new Error('the network is gone')
      },
      readAsset: bytesFromDisk,
    })

    expect(bundle.formatter).toBeNull()
    expect(bundle.missing.map((entry) => entry.part)).toContain('glue')
  })

  it('keeps the text when the source does not parse', async () => {
    const bundle = await ruffBundle()
    const source = 'def broken(:\n'
    const result = await formatSource(source, 'python', DEFAULT_FORMAT_OPTIONS, bundle)

    expect(result.diagnostics[0]?.code).toBe('format.failed')
    expect(result.text).toBe(source)
  })

  it('binds one wasm to one glue, and a second load reuses that binding', async () => {
    // The glue caches the view it reads the wasm's memory through, and it
    // only refreshes it when that memory is empty. A glue that was bound to
    // a second wasm would keep reading the first one's memory, and the text
    // it produced would be nonsense. So a second load of the same glue hands
    // back the formatter the first load made.
    const glue = await import(pathToFileURL(fileOf(RUFF_ASSETS.glue)).href)
    const sameModule: ModuleImporter = async () => glue

    const first = await loadFormatterBundle(assetBase, 'python', {
      importer: sameModule,
      readAsset: bytesFromDisk,
    })
    const second = await loadFormatterBundle(assetBase, 'python', {
      importer: sameModule,
      readAsset: bytesFromDisk,
    })

    expect(first.formatter).not.toBeNull()
    expect(second.formatter).toBe(first.formatter)

    const result = await formatSource('x = {  "a":37 }\n', 'python', DEFAULT_FORMAT_OPTIONS, second)
    expect(result.text).toBe('x = {"a": 37}\n')
  })

  it('takes no style options, because the product offers none for Python', () => {
    // Prettier's options are a dozen knobs the reader chooses. Ruff's are a
    // different set, and the product does not offer a second panel for them,
    // so Python is formatted with Ruff's defaults (spec: "Python has no
    // format options in v2").
    expect(formatterTakesOptions('ruff')).toBe(false)
    expect(formatterTakesOptions('prettier')).toBe(true)
  })

  it('ships the wasm the measurement was taken on', () => {
    // The build is pinned by version and by hash. A different artefact is a
    // different formatter, and the output would not be the output the
    // evidence report measured.
    const bytes = readFileSync(fileOf(RUFF_ASSETS.wasm))
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(RUFF_WASM_SHA256)
  })
})
