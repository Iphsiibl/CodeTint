import { describe, expect, it } from 'vitest'
import { measureCoverage, utf8ByteOffsets } from '../src/core/coverage'
import type { Segment } from '../src/core/types'

describe('utf8ByteOffsets', () => {
  it('is the identity for ASCII', () => {
    const source = 'const a = 1\n'
    const offsets = utf8ByteOffsets(source)
    for (let index = 0; index <= source.length; index += 1) {
      expect(offsets[index]).toBe(index)
    }
  })

  it('counts a CJK character as three bytes', () => {
    const source = '中'
    const offsets = utf8ByteOffsets(source)
    expect(offsets[0]).toBe(0)
    expect(offsets[1]).toBe(3)
  })

  it('counts an emoji as four bytes and one code unit', () => {
    const source = '😀'
    const offsets = utf8ByteOffsets(source)
    expect(source.length).toBe(2)
    expect(offsets[0]).toBe(0)
    expect(offsets[1]).toBe(4)
    expect(offsets[2]).toBe(4)
  })

  it('counts a combining mark as two bytes on top of its base', () => {
    const source = 'e\u0301'
    expect(source.length).toBe(2)
    expect(utf8ByteOffsets(source)[1]).toBe(1)
    expect(utf8ByteOffsets(source)[2]).toBe(3)
  })
  it('agrees with Buffer.byteLength for a mixed source', () => {
    const source = "const 名字 = '你好' // 😀\n"
    const offsets = utf8ByteOffsets(source)
    expect(offsets[source.length]).toBe(Buffer.byteLength(source, 'utf8'))
  })
})

describe('measureCoverage', () => {
  it('counts a segment as the bytes it covers', () => {
    const source = 'const 名字 = 1\n'
    const segments: Segment[] = [{ start: 0, end: 5, role: 'keyword', flags: [] }]
    const coverage = measureCoverage(source, segments)
    expect(coverage.colouredBytes).toBe(5)
    expect(coverage.totalBytes).toBe(Buffer.byteLength(source, 'utf8'))
  })

  it('does not count the unknown segments', () => {
    const source = 'const a = 1\n'
    const segments: Segment[] = [
      { start: 0, end: 5, role: 'keyword', flags: [] },
      { start: 5, end: source.length, role: 'unknown', flags: ['gap'] },
    ]
    const coverage = measureCoverage(source, segments)
    expect(coverage.colouredBytes).toBe(5)
    expect(coverage.colouredBytePct).toBeLessThan(100)
  })

  it('is 100 % for an empty source', () => {
    const coverage = measureCoverage('', [])
    expect(coverage.colouredBytePct).toBe(100)
  })
})
