/**
 * The Prettier bundle loader.
 *
 * The browser bundle of Prettier is four files of the site. The test loads
 * them the way the browser does — by their runtime path, out of the asset map
 * — and formats with what came back, so a bundle that loaded but cannot
 * format is a failure here.
 */
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ASSETS } from '../config/assets'
import { DEFAULT_FORMAT_OPTIONS, formatSource, type FormatBundle } from '../src/core/format'
import { PRETTIER_ASSETS, PRETTIER_PART_IDS } from '../src/languages/prettier'
import { loadPrettierBundle, type PrettierImporter } from '../src/core/loader'

const repoRoot = resolve(__dirname, '..')
const assetBase = 'https://assets.test/'

/**
 * Loads an asset of the site from the repository.
 *
 * Node cannot import a module over HTTP, so the test loads the file the
 * asset map points at. The path it is asked for is the path the browser
 * would ask for.
 */
const fromDisk: PrettierImporter = async (url) => {
  const requested = url.replace(assetBase, '')
  const file = ASSETS[requested]
  if (!file) throw new Error(`no asset named ${requested}`)
  return await import(pathToFileURL(resolve(repoRoot, file)).href)
}

/** A loader that cannot fetch one part of the bundle. */
function failingAt(part: string): PrettierImporter {
  return async (url) => {
    if (url.includes(PRETTIER_ASSETS[part as keyof typeof PRETTIER_ASSETS])) {
      throw new Error('the network is gone')
    }
    return await fromDisk(url)
  }
}

describe('the Prettier bundle', () => {
  it('asks for the four parts of the bundle, and each of them is an asset of the site', async () => {
    const asked: string[] = []
    await loadPrettierBundle(assetBase, {
      importer: async (url) => {
        asked.push(url)
        return await fromDisk(url)
      },
    })

    expect(asked).toHaveLength(4)
    for (const url of asked) {
      const requested = url.replace(assetBase, '')
      expect(ASSETS[requested], requested).toBeDefined()
    }
  })

  it('loads a bundle that formats TypeScript and JavaScript', async () => {
    const bundle: FormatBundle = await loadPrettierBundle(assetBase, { importer: fromDisk })

    const typescript = await formatSource(
      'const   x=1',
      'typescript',
      DEFAULT_FORMAT_OPTIONS,
      bundle,
    )
    expect(typescript.text).toBe('const x = 1;\n')
    expect(typescript.diagnostics).toEqual([])

    const javascript = await formatSource(
      'const   x=1',
      'javascript',
      DEFAULT_FORMAT_OPTIONS,
      bundle,
    )
    expect(javascript.text).toBe('const x = 1;\n')
    expect(javascript.diagnostics).toEqual([])
  })

  it.each(PRETTIER_PART_IDS)('names the %s part when it does not load', async (part) => {
    const bundle = await loadPrettierBundle(assetBase, { importer: failingAt(part) })
    const result = await formatSource(
      'const x = 1;\n',
      'typescript',
      DEFAULT_FORMAT_OPTIONS,
      bundle,
    )

    expect(result.diagnostics).toHaveLength(1)
    expect(result.diagnostics[0]?.code).toBe('format.partMissing')
    expect(result.diagnostics[0]?.detail).toContain(part)
    // The text is untouched, so the analysis still runs on it.
    expect(result.text).toBe('const x = 1;\n')
  })

  it('names a part that loads but is not a plugin', async () => {
    const bundle = await loadPrettierBundle(assetBase, {
      importer: async (url) => {
        if (url.includes(PRETTIER_ASSETS.estree)) return { somethingElse: true }
        return await fromDisk(url)
      },
    })

    expect(bundle.missing.map((entry) => entry.part)).toEqual(['estree'])
    expect(bundle.missing[0]?.reason).toContain('parsers')
  })
})
