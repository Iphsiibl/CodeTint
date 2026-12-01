import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_FRAGMENT_LENGTH,
  decodeShareFragment,
  encodeShareLink,
  type ShareInput,
  type ShareLink,
} from '../src/share/link'

/**
 * The share codec.
 *
 * These tests sit at the module's public seam: a payload goes in, a URL comes
 * out, and the URL goes back in. Nothing here touches the browser's history or
 * the clipboard; the app's wiring does that.
 */

const BASE = 'https://example.test/codetint/'

const UNICODE_SOURCE = `// héllo 名前 👋🏽
export const greeting = "你好，世界 🌍"
const family = "👩🏽‍💻"
`

const INPUT: ShareInput = {
  source: UNICODE_SOURCE,
  paletteId: 'high-contrast',
  language: 'tsx',
}

/** Encode, and fail loudly when the encoder refuses an input that is not large. */
async function encode(input: ShareInput, base = BASE): Promise<ShareLink> {
  const outcome = await encodeShareLink(input, base)
  if (!outcome.ok) {
    throw new Error(`the encoder refused a small input: ${JSON.stringify(outcome)}`)
  }
  return outcome.link
}

describe('a share link', () => {
  it('round-trips a source with non-ASCII text and emoji, and the palette and language with it', async () => {
    const link = await encode(INPUT)
    const decoded = await decodeShareFragment(link.fragment)

    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.input).toEqual(INPUT)
  })

  it('puts the payload in the fragment, and nothing in the query or the path', async () => {
    const link = await encode(INPUT)

    expect(link.fragment.startsWith('#s=')).toBe(true)
    expect(link.url.startsWith(`${BASE}#s=`)).toBe(true)
    const url = new URL(link.url)
    expect(url.search).toBe('')
    expect(url.pathname).toBe('/codetint/')
    expect(url.hash).toBe(link.fragment)
    // The source is not readable outside the fragment, and the fragment is
    // what the browser never sends to a server.
    expect(link.url.slice(0, link.url.indexOf('#'))).not.toContain('greeting')
  })

  it('replaces a fragment the base URL already carries', async () => {
    const link = await encode(INPUT, `${BASE}#s=zOLD`)
    expect(new URL(link.url).hash).toBe(link.fragment)
  })
})

describe('the share format', () => {
  it('publishes the fragment length it refuses to exceed', () => {
    // The cap is a product promise, so it is written down as a number here
    // rather than read back from the code that uses it.
    expect(MAX_FRAGMENT_LENGTH).toBe(32_768)
  })

  it('accepts a fragment with or without its leading hash', async () => {
    const link = await encode(INPUT)
    const decoded = await decodeShareFragment(link.fragment.slice(1))
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.input.source).toBe(UNICODE_SOURCE)
  })
})

describe('the encoding', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('compresses with the platform API when it is available', async () => {
    const link = await encode(INPUT)
    expect(link.compressed).toBe(true)
    expect(link.fragment.startsWith('#s=z')).toBe(true)

    const decoded = await decodeShareFragment(link.fragment)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.compressed).toBe(true)
  })

  it('falls back to plain base64url when the platform has no compression', async () => {
    vi.stubGlobal('CompressionStream', undefined)
    const link = await encode(INPUT)
    expect(link.compressed).toBe(false)
    expect(link.fragment.startsWith('#s=u')).toBe(true)

    const decoded = await decodeShareFragment(link.fragment)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.compressed).toBe(false)
    expect(decoded.input).toEqual(INPUT)
    // The fallback is readable by a machine, not by a person: the source is
    // still not lying in the URL.
    expect(link.url).not.toContain('greeting')
  })

  it('falls back when the platform advertises compression and fails at it', async () => {
    class BrokenCompressionStream {
      constructor() {
        throw new Error('deflate-raw is not available')
      }
    }
    vi.stubGlobal('CompressionStream', BrokenCompressionStream)

    const link = await encode(INPUT)
    expect(link.compressed).toBe(false)
    expect(link.fragment.startsWith('#s=u')).toBe(true)
    const decoded = await decodeShareFragment(link.fragment)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.input).toEqual(INPUT)
  })

  it('says so when a compressed link meets a browser that cannot decompress it', async () => {
    const link = await encode(INPUT)
    vi.stubGlobal('DecompressionStream', undefined)

    const decoded = await decodeShareFragment(link.fragment)
    expect(decoded.ok).toBe(false)
    if (decoded.ok) return
    expect(decoded.reason).toBe('unsupported')
    expect(decoded.detail).not.toBe('')
  })
})

/** Deterministic bytes that compression cannot shrink: a payload that must be refused. */
function incompressible(length: number): string {
  let seed = 0x2f6e2b1
  let out = ''
  for (let index = 0; index < length; index += 1) {
    seed = (seed * 1664525 + 1013904223) >>> 0
    out += String.fromCharCode(33 + (seed % 94))
  }
  return out
}

describe('a snippet too large for a link', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is refused with the length it reached and the limit it crossed', async () => {
    const source = incompressible(60_000)
    const outcome = await encodeShareLink({ ...INPUT, source }, BASE)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('too-large')
    expect(outcome.length).toBeGreaterThan(MAX_FRAGMENT_LENGTH)
    expect(outcome.limit).toBe(MAX_FRAGMENT_LENGTH)
  })

  it('is refused on the uncompressed fallback too', async () => {
    vi.stubGlobal('CompressionStream', undefined)
    const outcome = await encodeShareLink({ ...INPUT, source: 'a'.repeat(25_000) }, BASE)

    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('too-large')
  })
})

describe('a fragment that cannot be read', () => {
  const plain = (text: string): string => Buffer.from(text, 'utf8').toString('base64url')

  it('is reported as absent when the URL carries no share payload', async () => {
    for (const fragment of ['', '#', '#theme=dark']) {
      const decoded = await decodeShareFragment(fragment)
      expect(decoded.ok).toBe(false)
      if (decoded.ok) return
      expect(decoded.reason, fragment).toBe('absent')
    }
  })

  it('is a diagnostic, never a throw, whatever the payload holds', async () => {
    const cases: Record<string, string> = {
      'an empty payload': '#s=',
      'an unknown encoding marker': `#s=x${plain('{"v":1,"s":"a","p":"dark","l":"typescript"}')}`,
      'text that is not base64url': '#s=u!!!not base64url',
      'base64url that is not UTF-8': `#s=u${Buffer.from([0xff, 0xfe, 0xfd]).toString('base64url')}`,
      'base64url that is not JSON': `#s=u${plain('not json at all')}`,
      'JSON with nothing in it': `#s=u${plain('{}')}`,
      'JSON from a version this build does not know': `#s=u${plain(
        '{"v":2,"s":"const x = 1","p":"dark","l":"typescript"}',
      )}`,
      'JSON that is not an object': `#s=u${plain('"const x = 1"')}`,
      'JSON naming a palette this build does not ship': `#s=u${plain(
        '{"v":1,"s":"a","p":"neon","l":"typescript"}',
      )}`,
      'JSON naming a language this build does not know': `#s=u${plain(
        '{"v":1,"s":"a","p":"dark","l":"cobol"}',
      )}`,
      'a compressed payload that is really garbage': `#s=z${plain('garbage')}`,
    }

    for (const [name, fragment] of Object.entries(cases)) {
      const decoded = await decodeShareFragment(fragment)
      expect(decoded.ok, name).toBe(false)
      if (decoded.ok) continue
      expect(decoded.reason, name).toBe('malformed')
      expect(decoded.detail, name).not.toBe('')
    }
  })

  it('is refused as too large rather than decoded when it exceeds the cap', async () => {
    const decoded = await decodeShareFragment(`#s=u${'A'.repeat(MAX_FRAGMENT_LENGTH)}`)
    expect(decoded.ok).toBe(false)
    if (decoded.ok) return
    expect(decoded.reason).toBe('too-large')
  })

  it('is still read when another parameter shares the fragment', async () => {
    const link = await encode(INPUT)
    const decoded = await decodeShareFragment(`${link.fragment}&theme=dark`)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.input).toEqual(INPUT)
  })
})
