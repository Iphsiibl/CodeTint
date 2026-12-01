/**
 * The share link.
 *
 * A share link carries the Source, the Palette and the Language in the URL
 * fragment, so the browser never sends it to a server: the payload is private
 * and the tool needs no infrastructure to hand a snippet to someone else.
 *
 * The payload is JSON, compressed with the platform's own `CompressionStream`
 * and written as base64url. When the platform has no compression API the same
 * JSON goes in uncompressed, marked so that a reader knows which form it is.
 * The marker is the first character of the payload: `z` for deflated, `u` for
 * plain.
 *
 * The module is pure: it reads and writes strings and bytes, and it never
 * touches the document, the history or the clipboard. The app decides where a
 * link is shown and when the fragment is read.
 */

import type { RequestedLanguage } from '../languages/language'
import { LANGUAGE_IDS } from '../languages/registry'
import { isPaletteId, type PaletteId } from '../palette/palettes'

/** The fragment parameter that holds the payload. */
export const SHARE_FRAGMENT_KEY = 's'

/**
 * The longest fragment the tool will produce.
 *
 * Browsers themselves accept far more, but a link has to survive the places
 * people paste links: chat clients, issue trackers, mail. 32 KiB is a round
 * number below the 64 KiB that the narrowest of those handles, and above the
 * size of any snippet a reader would want to share. A longer payload is
 * refused rather than turned into a link that fails to open.
 */
export const MAX_FRAGMENT_LENGTH = 32_768

/** What a share link carries. */
export type ShareInput = {
  /** The analysed source text. */
  source: string
  /** The id of the palette the reader chose. */
  paletteId: PaletteId
  /** The concrete language the source was read as, or `auto` when none was. */
  language: RequestedLanguage
}

/** A link the encoder produced. */
export type ShareLink = {
  /** The fragment, including its leading `#`. */
  fragment: string
  /** The whole URL, ready to paste. */
  url: string
  /** Whether the payload was compressed or went in plain. */
  compressed: boolean
}

/** What happens when a payload is turned into a link. */
export type EncodeOutcome =
  { ok: true; link: ShareLink } | { ok: false; reason: 'too-large'; length: number; limit: number }

/** What happens when a fragment is read. */
export type DecodeOutcome =
  | { ok: true; input: ShareInput; compressed: boolean }
  | { ok: false; reason: 'absent' | 'too-large' | 'malformed' | 'unsupported'; detail: string }

/**
 * The payload as it travels.
 *
 * Short member names, because every byte counts in a URL: the source, the
 * palette, the language and the format version.
 */
type Payload = {
  v: 1
  s: string
  p: string
  l: string
}

const PAYLOAD_VERSION = 1 as const

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

const BASE64URL_VALUES = new Map<string, number>(
  [...BASE64URL_ALPHABET].map((character, index) => [character, index]),
)

/** Write bytes as base64url, without padding. */
function toBase64Url(bytes: Uint8Array): string {
  let out = ''
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0
    const second = bytes[index + 1]
    const third = bytes[index + 2]
    out += BASE64URL_ALPHABET[first >> 2]
    out += BASE64URL_ALPHABET[((first & 0b11) << 4) | ((second ?? 0) >> 4)]
    if (second !== undefined) {
      out += BASE64URL_ALPHABET[((second & 0b1111) << 2) | ((third ?? 0) >> 6)]
    }
    if (third !== undefined) {
      out += BASE64URL_ALPHABET[third & 0b111111]
    }
  }
  return out
}

/** Read base64url as bytes, or `null` when the text is not base64url. */
function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  const body = text.replace(/=+$/, '')
  if (!/^[A-Za-z0-9_-]*$/.test(body)) return null
  if (body.length % 4 === 1) return null

  const bytes: number[] = []
  let buffer = 0
  let bits = 0
  for (const character of body) {
    const value = BASE64URL_VALUES.get(character)
    if (value === undefined) return null
    buffer = ((buffer << 6) | value) & 0xffffff
    bits += 6
    if (bits >= 8) {
      bits -= 8
      bytes.push((buffer >> bits) & 0xff)
    }
  }
  return Uint8Array.from(bytes)
}

async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

function hasCompression(): boolean {
  return typeof CompressionStream === 'function'
}

function hasDecompression(): boolean {
  return typeof DecompressionStream === 'function'
}

/**
 * Turn a source, a palette and a language into a share link.
 *
 * The fragment is checked against the published cap before a link is returned,
 * so a caller never gets a URL it cannot honestly offer.
 */
export async function encodeShareLink(input: ShareInput, baseHref: string): Promise<EncodeOutcome> {
  const payload: Payload = {
    v: PAYLOAD_VERSION,
    s: input.source,
    p: input.paletteId,
    l: input.language,
  }
  const json = new TextEncoder().encode(JSON.stringify(payload))

  let encoded: string
  let compressed: boolean
  if (hasCompression()) {
    try {
      encoded = `z${toBase64Url(await deflate(json))}`
      compressed = true
    } catch {
      // A platform that advertises compression but fails at it still gets an
      // honest, readable link.
      encoded = `u${toBase64Url(json)}`
      compressed = false
    }
  } else {
    encoded = `u${toBase64Url(json)}`
    compressed = false
  }

  const fragment = `#${SHARE_FRAGMENT_KEY}=${encoded}`
  if (fragment.length > MAX_FRAGMENT_LENGTH) {
    return {
      ok: false,
      reason: 'too-large',
      length: fragment.length,
      limit: MAX_FRAGMENT_LENGTH,
    }
  }

  const url = new URL(baseHref)
  url.hash = fragment
  return { ok: true, link: { fragment, url: url.toString(), compressed } }
}

/**
 * Read a fragment back into the source, the palette and the language.
 *
 * Every failure is a value, not a throw: a malformed fragment is a diagnostic
 * the interface can show, never a page that fails to open.
 */
export async function decodeShareFragment(fragment: string): Promise<DecodeOutcome> {
  const text = fragment.startsWith('#') ? fragment.slice(1) : fragment
  if (text === '') return { ok: false, reason: 'absent', detail: 'the URL has no fragment' }

  const payload = new URLSearchParams(text).get(SHARE_FRAGMENT_KEY)
  if (payload === null) {
    return { ok: false, reason: 'absent', detail: 'the fragment carries no share payload' }
  }
  if (payload === '') {
    return { ok: false, reason: 'malformed', detail: 'the payload is empty' }
  }

  if (fragment.length > MAX_FRAGMENT_LENGTH) {
    return {
      ok: false,
      reason: 'too-large',
      detail: `the fragment is ${fragment.length} characters, over the limit of ${MAX_FRAGMENT_LENGTH}`,
    }
  }

  const mode = payload[0]
  const body = payload.slice(1)
  if (mode !== 'z' && mode !== 'u') {
    return { ok: false, reason: 'malformed', detail: 'the payload does not say how it is encoded' }
  }

  const bytes = fromBase64Url(body)
  if (bytes === null) {
    return { ok: false, reason: 'malformed', detail: 'the payload is not base64url' }
  }

  let json: Uint8Array<ArrayBuffer>
  if (mode === 'z') {
    if (!hasDecompression()) {
      return {
        ok: false,
        reason: 'unsupported',
        detail: 'this browser cannot decompress a share link',
      }
    }
    try {
      json = await inflate(bytes)
    } catch {
      return { ok: false, reason: 'malformed', detail: 'the compressed payload is unreadable' }
    }
  } else {
    json = bytes
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json))
  } catch {
    return { ok: false, reason: 'malformed', detail: 'the payload is not UTF-8 JSON' }
  }

  if (!isPayload(parsed)) {
    return {
      ok: false,
      reason: 'malformed',
      detail: 'the payload does not hold a source, a palette and a language',
    }
  }
  if (!isPaletteId(parsed.p)) {
    return { ok: false, reason: 'malformed', detail: `the payload names an unknown palette` }
  }
  if (!isRequestedLanguage(parsed.l)) {
    return { ok: false, reason: 'malformed', detail: 'the payload names an unknown language' }
  }

  return {
    ok: true,
    input: { source: parsed.s, paletteId: parsed.p, language: parsed.l },
    compressed: mode === 'z',
  }
}

/**
 * Whether a language is one the tool can name.
 *
 * The check lives here, once, so a fragment is either accepted whole or
 * refused whole: the app never has to guard a value that came out of the
 * codec.
 */
export function isRequestedLanguage(value: string): value is RequestedLanguage {
  return value === 'auto' || (LANGUAGE_IDS as readonly string[]).includes(value)
}

function isPayload(value: unknown): value is Payload {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return (
    record.v === PAYLOAD_VERSION &&
    typeof record.s === 'string' &&
    typeof record.p === 'string' &&
    typeof record.l === 'string'
  )
}
