/**
 * The formatter's bundle.
 *
 * The browser bundle of Prettier is a set of files of the site. The test
 * loads them the way the browser does — by their runtime path, out of the
 * asset map — and formats with what came back, so a bundle that loaded but
 * cannot format is a failure here.
 *
 * The bundle is fetched per language: a language pulls the parts it formats
 * with, and a language that names no formatter pulls nothing at all.
 */
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ASSETS } from '../config/assets'
import { DEFAULT_FORMAT_OPTIONS, formatSource } from '../src/core/format'
import { loadFormatterBundle } from '../src/core/loader'
import type { ModuleImporter } from '../src/languages/formatters'
import { PRETTIER_ASSETS, PRETTIER_PARTS_FOR } from '../src/languages/prettier'
import { NO_FORMATTER } from './helpers/formatter'

const repoRoot = resolve(__dirname, '..')
const assetBase = 'https://assets.test/'

/**
 * Loads an asset of the site from the repository.
 *
 * Node cannot import a module over HTTP, so the test loads the file the
 * asset map points at. The path it is asked for is the path the browser
 * would ask for.
 */
const fromDisk: ModuleImporter = async (url) => {
  const requested = url.replace(assetBase, '')
  const file = ASSETS[requested]
  if (!file) throw new Error(`no asset named ${requested}`)
  return await import(pathToFileURL(resolve(repoRoot, file)).href)
}

/** A loader that cannot fetch one part of the bundle. */
function failingAt(part: string): ModuleImporter {
  return async (url) => {
    if (url.includes(PRETTIER_ASSETS[part as keyof typeof PRETTIER_ASSETS])) {
      throw new Error('the network is gone')
    }
    return await fromDisk(url)
  }
}

/** The parts the TypeScript bundle is made of. */
const TYPESCRIPT_PARTS = PRETTIER_PARTS_FOR['typescript'] ?? []

describe('the formatter bundle', () => {
  it('asks for the parts the language needs, and each of them is an asset of the site', async () => {
    const asked: string[] = []
    await loadFormatterBundle(assetBase, 'typescript', {
      importer: async (url) => {
        asked.push(url)
        return await fromDisk(url)
      },
    })

    expect(asked).toHaveLength(3)
    for (const url of asked) {
      const requested = url.replace(assetBase, '')
      expect(ASSETS[requested], requested).toBeDefined()
    }
  })

  it('fetches a strict subset of the whole bundle for a language that needs less', async () => {
    // The bundle as a whole is four parts. JavaScript formats with three of
    // them, and never with the TypeScript printer.
    const asked: string[] = []
    await loadFormatterBundle(assetBase, 'javascript', {
      importer: async (url) => {
        asked.push(url)
        return await fromDisk(url)
      },
    })

    expect(asked).toHaveLength(3)
    expect(asked.some((url) => url.includes(PRETTIER_ASSETS.typescript))).toBe(false)
  })

  it('fetches the CSS printer, and not the JavaScript one', async () => {
    // CSS has a printer of its own. The bundle it pulls is the standalone
    // build and the CSS printer, and never the JavaScript one.
    const asked: string[] = []
    await loadFormatterBundle(assetBase, 'css', {
      importer: async (url) => {
        asked.push(url)
        return await fromDisk(url)
      },
    })

    expect(asked).toHaveLength(2)
    expect(asked.some((url) => url.includes(PRETTIER_ASSETS.postcss))).toBe(true)
    expect(asked.some((url) => url.includes(PRETTIER_ASSETS.estree))).toBe(false)
  })

  it('pulls nothing at all for a language that names no formatter', async () => {
    const asked: string[] = []
    const bundle = await loadFormatterBundle(assetBase, NO_FORMATTER, {
      importer: async (url) => {
        asked.push(url)
        return await fromDisk(url)
      },
    })

    expect(asked).toEqual([])
    expect(bundle.formatter).toBeNull()
    expect(bundle.missing).toEqual([])
  })

  it('loads a bundle that formats TypeScript, JavaScript and CSS', async () => {
    const typescript = await loadFormatterBundle(assetBase, 'typescript', { importer: fromDisk })
    const formatted = await formatSource(
      'const   x=1',
      'typescript',
      DEFAULT_FORMAT_OPTIONS,
      typescript,
    )
    expect(formatted.text).toBe('const x = 1;\n')
    expect(formatted.diagnostics).toEqual([])

    const javascript = await loadFormatterBundle(assetBase, 'javascript', { importer: fromDisk })
    const formattedJs = await formatSource(
      'const   x=1',
      'javascript',
      DEFAULT_FORMAT_OPTIONS,
      javascript,
    )
    expect(formattedJs.text).toBe('const x = 1;\n')
    expect(formattedJs.diagnostics).toEqual([])

    const css = await loadFormatterBundle(assetBase, 'css', { importer: fromDisk })
    const formattedCss = await formatSource('.a{color:red}', 'css', DEFAULT_FORMAT_OPTIONS, css)
    expect(formattedCss.text).toBe('.a {\n  color: red;\n}\n')
    expect(formattedCss.diagnostics).toEqual([])
  })

  it.each(TYPESCRIPT_PARTS)('names the %s part when it does not load', async (part) => {
    const bundle = await loadFormatterBundle(assetBase, 'typescript', {
      importer: failingAt(part),
    })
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
    const bundle = await loadFormatterBundle(assetBase, 'typescript', {
      importer: async (url) => {
        if (url.includes(PRETTIER_ASSETS.estree)) return { somethingElse: true }
        return await fromDisk(url)
      },
    })

    expect(bundle.missing.map((entry) => entry.part)).toEqual(['estree'])
    expect(bundle.missing[0]?.reason).toContain('parsers')
  })
})
