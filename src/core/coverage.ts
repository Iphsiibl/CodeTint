/**
 * How much of the Source the tint covers.
 *
 * The Source's offsets are UTF-16 code units, because that is what the
 * tree-sitter binding reports (evidence report, section D3). Byte coverage is
 * reported in UTF-8 bytes, because that is what "byte coverage" means - and
 * mixing the two coordinate systems is a bug the prototypes had in one place
 * already.
 */
import type { Coverage, Segment } from './types'

/**
 * The UTF-8 byte offset of every UTF-16 code unit boundary in the Source.
 *
 * `offsets[i]` is the number of UTF-8 bytes in `source.slice(0, i)`, and
 * `offsets[source.length]` is the Source's total size in bytes.
 */
export function utf8ByteOffsets(source: string): Int32Array {
  const offsets = new Int32Array(source.length + 1)
  let bytes = 0
  for (let index = 0; index < source.length; index += 1) {
    offsets[index] = bytes
    const code = source.charCodeAt(index)
    if (code < 0x80) {
      bytes += 1
    } else if (code < 0x800) {
      bytes += 2
    } else if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      index + 1 < source.length &&
      source.charCodeAt(index + 1) >= 0xdc00 &&
      source.charCodeAt(index + 1) <= 0xdfff
    ) {
      // A surrogate pair is one character and four UTF-8 bytes.
      bytes += 4
      offsets[index + 1] = bytes
      index += 1
    } else {
      bytes += 3
    }
  }
  offsets[source.length] = bytes
  return offsets
}

/** The share of the Source's bytes that carries a role other than `unknown`. */
export function measureCoverage(source: string, segments: readonly Segment[]): Coverage {
  const offsets = utf8ByteOffsets(source)
  let colouredBytes = 0
  for (const segment of segments) {
    if (segment.role === 'unknown') continue
    colouredBytes += offsets[segment.end]! - offsets[segment.start]!
  }
  const totalBytes = offsets[source.length]!
  return {
    totalBytes,
    colouredBytes,
    colouredBytePct: totalBytes === 0 ? 100 : +((colouredBytes / totalBytes) * 100).toFixed(2),
  }
}
