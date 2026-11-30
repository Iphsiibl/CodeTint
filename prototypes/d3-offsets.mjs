/**
 * D3 - THE OFFSET MODEL.
 *
 * Question: tree-sitter parse-tree spans are compared against JavaScript string
 * indices. Two coordinate systems are in play:
 *
 *   (a) UTF-8 BYTE offsets   - what tree-sitter's C API reports (`ts_node_start_byte`)
 *   (b) UTF-16 CODE UNIT     - what a JS string index is (`String.prototype.slice`)
 *
 * These diverge for any non-ASCII character. This script MEASURES which one
 * web-tree-sitter 0.27.2 actually hands us, how large the divergence is, what
 * a conversion would cost, and cross-checks the answer against the TypeScript
 * compiler API (an independent UTF-16 oracle).
 *
 * Run with cwd = prototypes/ :
 *   cd prototypes && node d3-offsets.mjs
 *
 * Writes out/d3-offsets.json (all raw numbers) and out/d3-offsets.md,
 * then prints a summary.
 */
import { Parser, Language } from 'web-tree-sitter'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { loadLanguage, analyze } from './lib/pipeline.mjs'
import { loadMarkdown, analyzeMarkdown } from './lib/markdown.mjs'

const require = createRequire(import.meta.url)
const ts = require('typescript')

const OUT_DIR = path.resolve('out')
const CHECKER = 'corpus/ts/TypeScript-5.9.2/src/compiler/checker.ts'
const PROGRAM = 'corpus/ts/TypeScript-5.9.2/src/compiler/program.ts'
const UNICODE_IDS = 'corpus/ts/TypeScript-5.9.2/tests/cases/compiler/extendedUnicodePlaneIdentifiers.ts'

/* ------------------------------------------------------------------ *
 * timing helpers
 * ------------------------------------------------------------------ */
const now = () => process.hrtime.bigint()
const msBetween = (a, b) => Number(b - a) / 1e6

function timeIt(fn, reps = 1, warmup = 1) {
  for (let i = 0; i < warmup; i++) fn()
  const times = []
  for (let i = 0; i < reps; i++) {
    const a = now()
    fn()
    times.push(msBetween(a, now()))
  }
  times.sort((x, y) => x - y)
  return {
    medianMs: +times[times.length >> 1].toFixed(4),
    minMs: +times[0].toFixed(4),
    maxMs: +times[times.length - 1].toFixed(4),
    reps,
  }
}

/* ------------------------------------------------------------------ *
 * UTF-8 helpers
 * ------------------------------------------------------------------ */
const utf8Len = (cp) => (cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4)

function codePoints(src) {
  const out = []
  for (let i = 0; i < src.length; ) {
    const cp = src.codePointAt(i)
    const u = cp > 0xffff ? 2 : 1
    out.push({ cp, hex: 'U+' + cp.toString(16).toUpperCase().padStart(4, '0'), utf8Bytes: utf8Len(cp), utf16Units: u, at: i })
    i += u
  }
  return out
}

/* ------------------------------------------------------------------ *
 * CONVERTERS  (all four approaches named in the D3 brief)
 * ------------------------------------------------------------------ */

/**
 * BULK TABLE - one O(n) pass, O(1) lookup.
 * u16ToByte[i] = UTF-8 byte offset of the character that starts at UTF-16 index i.
 *
 * CEIL convention for the low surrogate of an astral pair: the low surrogate
 * maps to the byte offset AFTER the 4-byte sequence, so a node whose last
 * character is astral gets the correct END byte offset. (Floor semantics would
 * report the START of the pair and be 4 bytes short.)
 * A full Int32Array of length n+1 costs 4*(n+1) bytes of RAM.
 */
function buildFullTable(src) {
  const n = src.length
  const u16ToByte = new Int32Array(n + 1)
  let b = 0
  for (let i = 0; i < n; ) {
    const cp = src.codePointAt(i)
    const u = cp > 0xffff ? 2 : 1
    u16ToByte[i] = b
    b += utf8Len(cp)
    if (u === 2) u16ToByte[i + 1] = b
    i += u
  }
  u16ToByte[n] = b
  return { u16ToByte, n, byteLen: b }
}

/** byte offset -> utf-16 index, binary search over the table (floor semantics) */
function tableByteToU16(table, byteOffset) {
  const a = table.u16ToByte
  let lo = 0
  let hi = a.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (a[mid] <= byteOffset) lo = mid
    else hi = mid - 1
  }
  return lo
}

/**
 * NAIVE - the trap. O(n) per conversion.
 *   byte -> utf16 : decode the byte prefix, count its UTF-16 units
 *   utf16 -> byte : encode the string prefix, count its bytes
 */
function makeNaiveByteToU16(src) {
  const bytes = new TextEncoder().encode(src)
  const dec = new TextDecoder('utf-8')
  return (byteOffset) => dec.decode(bytes.subarray(0, byteOffset)).length
}
function makeNaiveU16ToByte(src) {
  const enc = new TextEncoder()
  return (u16Index) => enc.encode(src.slice(0, u16Index)).length
}

/**
 * INCREMENTAL SCAN - O(1) amortised for MONOTONICALLY INCREASING offsets,
 * O(n) per call if used randomly.
 */
function makeIncrementalByteToU16(src) {
  let b = 0
  let i = 0
  return (byteOffset) => {
    while (b < byteOffset && i < src.length) {
      const cp = src.codePointAt(i)
      const u = cp > 0xffff ? 2 : 1
      b += utf8Len(cp)
      i += u
    }
    return i
  }
}
function makeIncrementalU16ToByte(src) {
  let b = 0
  let i = 0
  return (u16Index) => {
    while (i < u16Index && i < src.length) {
      const cp = src.codePointAt(i)
      const u = cp > 0xffff ? 2 : 1
      b += utf8Len(cp)
      i += u
    }
    return b
  }
}

/**
 * STREAMING MERGE - one pass over the source, no table at all, O(1) extra RAM.
 * `byteOffsets` must be sorted ascending.
 */
function streamByteToU16(src, byteOffsets) {
  const m = byteOffsets.length
  const out = new Int32Array(m)
  let i = 0
  let b = 0
  let k = 0
  while (k < m) {
    const target = byteOffsets[k]
    while (i < src.length) {
      const cp = src.codePointAt(i)
      const u = cp > 0xffff ? 2 : 1
      const nb = utf8Len(cp)
      if (b + nb > target) break
      b += nb
      i += u
    }
    out[k] = i
    k++
  }
  return out
}

/* ------------------------------------------------------------------ *
 * SECTION 1 - WHICH COORDINATE SYSTEM DOES web-tree-sitter USE?
 * ------------------------------------------------------------------ */
await Parser.init()
const tsLanguage = await Language.load(
  new Uint8Array(readFileSync('node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm')),
)
const parser = new Parser()
parser.setLanguage(tsLanguage)

function collectLeaves(root) {
  const out = []
  const stack = [root]
  while (stack.length) {
    const n = stack.pop()
    if (n.childCount === 0) out.push(n)
    else for (let i = 0; i < n.childCount; i++) stack.push(n.child(i))
  }
  return out
}

function findNode(root, predicate) {
  const stack = [root]
  while (stack.length) {
    const n = stack.pop()
    if (predicate(n)) return n
    for (let i = 0; i < n.childCount; i++) stack.push(n.child(i))
  }
  return null
}

const CONSTRUCTS = [
  { id: 'ascii', label: 'ASCII', text: 'hello' },
  { id: 'cjk', label: 'CJK han - 中文', text: '中文' },
  { id: 'japanese', label: 'Japanese kana/kanji - 日本語', text: '日本語' },
  { id: 'korean', label: 'Korean hangul - 한국어', text: '한국어' },
  { id: 'emoji', label: 'Emoji U+1F600 (astral, surrogate pair)', text: '\u{1F600}' },
  { id: 'astralLetter', label: 'Astral letter U+1D54F (surrogate pair, non-emoji)', text: '\u{1D54F}' },
  { id: 'combining', label: 'Combining sequence - e + U+0301', text: 'e\u0301' },
  { id: 'mixed', label: 'Mixed a/中文/emoji/combining', text: 'a中b\u{1F600}c e\u0301 d' },
  { id: 'loneSurrogate', label: 'Lone surrogate U+D800 (EDGE CASE)', text: '\uD800' },
]

const s1 = { constructs: [], bom: null, roundTrip: [], columns: [], apiSurfaces: {} }

// --- 1.1 per-construct offset comparison --------------------------------
for (const c of CONSTRUCTS) {
  const src = `const v = "${c.text}";`
  const tree = parser.parse(src)
  const node = findNode(tree.rootNode, (n) => n.type === 'string')
  const contentU16 = src.indexOf(c.text)
  const contentByte = Buffer.byteLength(src.slice(0, contentU16), 'utf8')
  const contentByteLen = Buffer.byteLength(c.text, 'utf8')

  // tree-sitter's reported span for the string node (includes the quotes)
  const tsSpan = [node.startIndex, node.endIndex]
  // independently computed UTF-16 span of the same node
  const trueU16Span = [contentU16 - 1, contentU16 + c.text.length + 1]
  // independently computed UTF-8 BYTE span of the same node
  const trueByteSpan = [contentByte - 1, contentByte + contentByteLen + 1]

  const srcU16 = src.slice(trueU16Span[0], trueU16Span[1])
  const srcByte = src.slice(trueByteSpan[0], trueByteSpan[1]) // naive byte-as-utf16

  s1.constructs.push({
    id: c.id,
    label: c.label,
    codePoints: codePoints(c.text).map((p) => ({
      hex: p.hex,
      utf8Bytes: p.utf8Bytes,
      utf16Units: p.utf16Units,
      byteMinusUtf16: p.utf8Bytes - p.utf16Units,
    })),
    textUtf16Len: c.text.length,
    textUtf8Len: contentByteLen,
    srcUtf16Len: src.length,
    srcUtf8Len: Buffer.byteLength(src, 'utf8'),
    treeSitterSpan: tsSpan,
    treeSitterSpanLen: tsSpan[1] - tsSpan[0],
    trueUtf16Span: trueU16Span,
    trueUtf8ByteSpan: trueByteSpan,
    treeSitterMatchesUtf16: tsSpan[0] === trueU16Span[0] && tsSpan[1] === trueU16Span[1],
    treeSitterMatchesUtf8Bytes: tsSpan[0] === trueByteSpan[0] && tsSpan[1] === trueByteSpan[1],
    treeSitterSpanLenEqualsUtf8ByteLen: tsSpan[1] - tsSpan[0] === trueByteSpan[1] - trueByteSpan[0],
    sliceByUtf16: srcU16,
    sliceByUtf8Bytes: srcByte,
    sliceByUtf16Correct: srcU16 === node.text,
    sliceByUtf8BytesCorrect: srcByte === node.text,
    nodeText: node.text,
  })
}

// --- 1.2 BOM ------------------------------------------------------------
{
  const withBom = '\uFEFFconst a = 1;'
  const withoutBom = 'const a = 1;'
  const tw = parser.parse(withBom)
  const tu = parser.parse(withoutBom)
  s1.bom = {
    srcUtf16Len: withBom.length,
    srcUtf8Len: Buffer.byteLength(withBom, 'utf8'),
    rootSpanWithBom: [tw.rootNode.startIndex, tw.rootNode.endIndex],
    rootSpanWithoutBom: [tu.rootNode.startIndex, tu.rootNode.endIndex],
    bomIsInsideTree: tw.rootNode.startIndex === 0,
    note:
      'the BOM is 1 UTF-16 unit / 3 UTF-8 bytes; tree-sitter treats U+FEFF as ' +
      'extraneous so the root node starts AFTER it, while the JS string starts with it',
  }
}

// --- 1.2b astral identifiers: is a surrogate pair ONE character to tree-sitter? ---
{
  const cases = [
    { label: 'astral identifier U+1D54F', src: 'const \u{1D54F} = 1;' },
    { label: 'emoji identifier U+1F600', src: 'const \u{1F600} = 1;' },
    { label: 'astral identifier + sibling', src: 'const \u{1D54F} = 1; const after = 2;' },
    { label: 'CJK identifier', src: 'const 变量 = 1; const after = 2;' },
  ]
  s1.astralIdentifiers = cases.map((c) => {
    const tree = parser.parse(c.src)
    const idents = []
    const stack = [tree.rootNode]
    while (stack.length) {
      const n = stack.pop()
      if (n.type === 'identifier') idents.push(n)
      for (let i = 0; i < n.childCount; i++) stack.push(n.child(i))
    }
    idents.sort((a, b) => a.startIndex - b.startIndex)
    const node = idents[0]
    const u16Start = c.src.indexOf(node.text)
    return {
      label: c.label,
      srcUtf16Len: c.src.length,
      srcUtf8Len: Buffer.byteLength(c.src, 'utf8'),
      identifierText: node.text,
      identifierCodePoints: codePoints(node.text).map((p) => p.hex),
      startIndex: node.startIndex,
      endIndex: node.endIndex,
      spanLenUtf16: node.endIndex - node.startIndex,
      spanLenUtf8Bytes: Buffer.byteLength(node.text, 'utf8'),
      expectedUtf16Start: u16Start,
      expectedUtf8ByteStart: Buffer.byteLength(c.src.slice(0, u16Start), 'utf8'),
      startIsUtf16: node.startIndex === u16Start,
      startIsUtf8Bytes: node.startIndex === Buffer.byteLength(c.src.slice(0, u16Start), 'utf8'),
      sliceMatchesText: c.src.slice(node.startIndex, node.endIndex) === node.text,
      pairTreatedAsOneCharacter: node.endIndex - node.startIndex === node.text.length,
    }
  })
}

// --- 1.3 round-trip census: src.slice(start,end) === node.text ----------
function roundTrip(src, label) {
  const tree = parser.parse(src)
  const leaves = collectLeaves(tree.rootNode)
  let exact = 0
  let mismatch = 0
  const examples = []
  for (const n of leaves) {
    const slice = src.slice(n.startIndex, n.endIndex)
    if (slice === n.text) exact++
    else {
      mismatch++
      if (examples.length < 5) {
        examples.push({ type: n.type, start: n.startIndex, end: n.endIndex, slice, text: n.text })
      }
    }
  }
  return {
    label,
    srcUtf16Len: src.length,
    srcUtf8Len: Buffer.byteLength(src, 'utf8'),
    leaves: leaves.length,
    sliceEqualsNodeText: exact,
    mismatches: mismatch,
    mismatchExamples: examples,
    rootSpan: [tree.rootNode.startIndex, tree.rootNode.endIndex],
    rootSpanLen: tree.rootNode.endIndex - tree.rootNode.startIndex,
  }
}

// Exactly `lineCount` lines (not 3x that).
const synthCJK = (lineCount) => {
  const L = []
  let i = 0
  while (L.length < lineCount) {
    L.push(`// 注释 ${i} — 日本語のコメント \u{1F600} emoji here`)
    L.push(`const 変数${i} = "値 ${i} \u{1F600}";`)
    L.push(`function 関数${i}(引数: string): void { console.log("こんにちは", 引数); }`)
    i++
  }
  return L.slice(0, lineCount).join('\n')
}
const synthAscii = (lineCount) => {
  const L = []
  let i = 0
  while (L.length < lineCount) {
    L.push(`// comment ${i} - plain ascii text`)
    L.push(`const variable${i} = "value ${i}";`)
    L.push(`function fn${i}(param: string): void { console.log("hello", param); }`)
    i++
  }
  return L.slice(0, lineCount).join('\n')
}

const checkerSrc = readFileSync(CHECKER, 'utf8')
s1.roundTrip.push(roundTrip(synthCJK(500), 'synthetic CJK/emoji/combining, 500 lines'))
s1.roundTrip.push(roundTrip(synthAscii(500), 'synthetic ASCII, 500 lines'))
s1.roundTrip.push(roundTrip(checkerSrc, 'corpus checker.ts (3.1 MB, 1 non-ASCII char)'))
s1.roundTrip.push(roundTrip(readFileSync(UNICODE_IDS, 'utf8'), 'corpus extendedUnicodePlaneIdentifiers.ts'))

// --- 1.4 column semantics ------------------------------------------------
{
  const cases = [
    { label: 'CJK before node, same line', src: 'const 中 = 1; const later = 2;' },
    { label: 'emoji (astral) before node, same line', src: 'const \u{1F600} = 1; const later = 2;' },
    { label: 'combining before node, same line', src: 'const é = 1; const later = 2;' },
    { label: 'ASCII only, same line', src: 'const a = 1; const later = 2;' },
  ]
  for (const c of cases) {
    const tree = parser.parse(c.src)
    const node = findNode(tree.rootNode, (n) => n.type === 'identifier' && n.text === 'later')
    const u16Idx = c.src.indexOf('later')
    const lineStart = c.src.lastIndexOf('\n', u16Idx - 1) + 1
    s1.columns.push({
      label: c.label,
      startIndex: node.startIndex,
      startPosition: node.startPosition,
      expectedUtf16Index: u16Idx,
      expectedUtf16Column: u16Idx - lineStart,
      expectedUtf8ByteColumn: Buffer.byteLength(c.src.slice(lineStart, u16Idx), 'utf8'),
      columnIsUtf16: node.startPosition.column === u16Idx - lineStart,
      columnIsUtf8Bytes: node.startPosition.column === Buffer.byteLength(c.src.slice(lineStart, u16Idx), 'utf8'),
    })
  }
}

// --- 1.5 adjacent API surfaces ------------------------------------------
{
  const src = 'const a = 1;\nconst 中文 = 2;\nconst b = 3;'
  const u16 = src.indexOf('const b')
  const u8 = Buffer.byteLength(src.slice(0, u16), 'utf8')

  const t = parser.parse(src)
  const d16 = t.rootNode.descendantForIndex(u16)
  const d8 = t.rootNode.descendantForIndex(u8)

  const incl = (s, e) => {
    const tr = parser.parse(src, null, {
      includedRanges: [{ startIndex: s, endIndex: e, startPosition: { row: 2, column: 0 }, endPosition: { row: 2, column: 9 } }],
    })
    return { rootSpan: [tr.rootNode.startIndex, tr.rootNode.endIndex], text: tr.rootNode.text }
  }

  // Tree.edit with utf-16 indices
  const t3 = parser.parse(src)
  const t4 = parser.parse(src)
  t4.edit({
    startIndex: 6,
    oldEndIndex: 7,
    newEndIndex: 10,
    startPosition: { row: 0, column: 6 },
    oldEndPosition: { row: 0, column: 7 },
    newEndPosition: { row: 0, column: 10 },
  })
  const newSrc = src.slice(0, 6) + 'zzzz' + src.slice(7)
  const t5 = parser.parse(newSrc, t4)

  // callback parse
  const seen = []
  const t6 = parser.parse((index) => {
    seen.push(index)
    return src.slice(index)
  })

  s1.apiSurfaces = {
    descendantForIndex: {
      queriedWithUtf16Index: u16,
      queriedWithUtf8ByteIndex: u8,
      resultForUtf16Query: { type: d16.type, start: d16.startIndex, end: d16.endIndex, text: d16.text },
      resultForUtf8Query: { type: d8.type, start: d8.startIndex, end: d8.endIndex, text: d8.text },
      note: 'both queries land inside the same node because the utf-8 byte index 31 is ALSO utf-16 index 31 (= char "t" of "const"); the reported span [27,32) proves the index space is utf-16 code units',
    },
    includedRanges: {
      withUtf16Range: incl(u16, u16 + 9),
      withUtf8Range: incl(u8, u8 + 9),
      note: 'the utf-16 range [27,36) yields exactly "const b ="; the utf-8 range [31,40) yields text starting at utf-16 index 31 ("t b = 3;") - i.e. the range is interpreted as utf-16 code units',
    },
    treeEdit: {
      editUsedUtf16Indices: true,
      expectedRootEnd: newSrc.length,
      actualRootEnd: t5.rootNode.endIndex,
      rootText: t5.rootNode.text,
      ok: t5.rootNode.endIndex === newSrc.length && t5.rootNode.text === newSrc,
    },
    callbackParse: {
      callbackIndicesSeen: seen,
      srcUtf16Len: src.length,
      rootEnd: t6.rootNode.endIndex,
      note: 'the read callback receives a utf-16 code-unit index; `src.slice(index)` is the correct way to supply the text',
    },
  }
}

/* ------------------------------------------------------------------ *
 * SECTION 2 - CONVERSION COST (contingency: IF a conversion were needed)
 * ------------------------------------------------------------------ */
await loadLanguage('typescript')

const SYNTH_10K = synthAscii(10000)
const SYNTH_CJK_1M = synthCJK(36000)

const FILES = [
  { id: 'checker', label: 'corpus checker.ts (3.1 MB)', path: CHECKER, src: checkerSrc },
  { id: 'program', label: 'corpus program.ts (268 KB)', path: PROGRAM, src: readFileSync(PROGRAM, 'utf8') },
  { id: 'synth10k', label: 'synthetic 10,000-line ASCII', path: null, src: SYNTH_10K },
  { id: 'synthCJK1M', label: 'synthetic 36,000-line heavy CJK/emoji (~1 MB UTF-16 / ~1.3 MB UTF-8)', path: null, src: SYNTH_CJK_1M },
]

const s2 = { files: [], models: {} }

// Ladder sizes (in lines) used for the measured naive-conversion ladder.
// The largest point is kept under ~25 GB of prefix decoding so the whole
// script stays in the low minutes.
const LADDER_LINE_COUNTS = {
  checker: [1000, 2000, 4000, 8000],
  program: [1000, 2000, 4000],
  synth10k: [1000, 2000, 4000],
  synthCJK1M: [1000, 2000, 3000],
}

for (const f of FILES) {
  const src = f.src
  const t0 = now()
  const analysis = analyze(src, 'typescript')
  const analyzeMs = msBetween(t0, now())

  const segments = analysis.segments
  const leaves = analysis.stats.leaves

  // The CONTINGENCY world: pretend the offsets we hold are UTF-8 BYTES.
  // Convert them with the bulk table so we have a realistic byte-offset list.
  const table = buildFullTable(src)
  const byteBoundaries = []
  for (const s of segments) {
    byteBoundaries.push(table.u16ToByte[s.start])
    byteBoundaries.push(table.u16ToByte[s.end])
  }
  byteBoundaries.sort((a, b) => a - b)

  const sumByteOffsets = byteBoundaries.reduce((a, b) => a + b, 0)

  // EXACT leaf boundaries (a byte-offset binding would have to convert every
  // leaf boundary too, not just the segment boundaries).
  const leafTree = parser.parse(src)
  const leafNodes = collectLeaves(leafTree.rootNode)
  const leafByteBoundaries = []
  for (const l of leafNodes) {
    leafByteBoundaries.push(table.u16ToByte[l.startIndex], table.u16ToByte[l.endIndex])
  }
  leafByteBoundaries.sort((a, b) => a - b)
  const leafSumByteOffsets = leafByteBoundaries.reduce((a, b) => a + b, 0)

  // --- build cost of the O(n) bulk table
  const buildTable = timeIt(() => buildFullTable(src), 5, 2)

  // --- streaming merge (one pass, no table)
  const stream = timeIt(() => streamByteToU16(src, byteBoundaries), 3, 1)

  // --- incremental scan
  const incr = timeIt(() => {
    const f2 = makeIncrementalByteToU16(src)
    let acc = 0
    for (const b of byteBoundaries) acc += f2(b)
    return acc
  }, 3, 1)

  // --- table lookups (binary search)
  const tableLookup = timeIt(() => {
    let acc = 0
    for (const b of byteBoundaries) acc += tableByteToU16(table, b)
    return acc
  }, 3, 1)

  // --- naive: the trap. O(n) per conversion.
  //
  // The total work of the naive approach is EXACTLY computable: every
  // conversion decodes the byte prefix [0, offset), so the naive run decodes
  // sum(offsets) bytes in total. Only the throughput has to be measured.
  // We measure it with an INSTRUMENTED run (per-call timing) over a stride
  // sample that is spread uniformly across the whole file, and we validate the
  // estimator on the files where the full naive run is cheap enough to also
  // execute end to end.
  const naiveFn = makeNaiveByteToU16(src)
  const totalPrefixBytes = sumByteOffsets
  const leafTotalPrefixBytes = leafSumByteOffsets

  // cost of the timing instrumentation itself
  const timerCostPerCallMs = (() => {
    const t = timeIt(() => {
      let x = 0
      for (let i = 0; i < 200000; i++) {
        const a = now()
        const b = now()
        x += Number(b - a)
      }
      return x
    }, 3, 1)
    return t.minMs / 200000
  })()

  function instrumentedNaiveRun(offsets) {
    let acc = 0
    let total = 0
    for (let i = 0; i < offsets.length; i++) {
      const a = now()
      acc += naiveFn(offsets[i])
      total += msBetween(a, now())
    }
    return { totalMs: total, acc }
  }

  // per-call cost profile (min-of-N): shows cost is proportional to prefix size
  const profile = []
  for (const frac of [0.05, 0.1, 0.25, 0.5, 0.75, 0.9]) {
    const p = Math.min(byteBoundaries.length - 1, Math.floor(byteBoundaries.length * frac))
    const off = byteBoundaries[p]
    const t = timeIt(() => naiveFn(off), 9, 3)
    profile.push({
      fraction: frac,
      byteOffset: off,
      msPerCall: t.minMs,
      medianMsPerCall: t.medianMs,
      impliedBytesPerMs: t.minMs === 0 ? null : off / t.minMs,
    })
  }

  // FULL naive run over every segment boundary of the whole file.
  //
  // The work is exactly known: every conversion decodes the byte prefix
  // [0, offset), so the run decodes sum(offsets) bytes in total. Whether the
  // run is affordable is decided from that exact work figure - NOT from a
  // timing model. (An earlier version estimated the cost from a stride sample
  // of the boundary list and was then wrong by 19% on program.ts and 181% on
  // the synthetic file: the sample ran cold, the full run hot, and the decode
  // throughput moves by more than 3x within a single process.)
  const FULL_NAIVE_WORK_BUDGET_BYTES = 60e9 // 60 GB of prefix decoding
  let naiveMeasuredTotal = null
  let naiveMeasuredWall = null
  let naiveFullExecuted = false
  let naiveMeasuredTotal2 = null
  if (totalPrefixBytes <= FULL_NAIVE_WORK_BUDGET_BYTES) {
    const t1 = now()
    const r = instrumentedNaiveRun(byteBoundaries)
    naiveMeasuredWall = msBetween(t1, now())
    naiveMeasuredTotal = r.totalMs - timerCostPerCallMs * byteBoundaries.length
    naiveFullExecuted = true
    // REPEAT the same full run once more, to measure the run-to-run spread of
    // the naive measurement itself (it is allocation/GC bound, not CPU bound).
    if (f.id === 'synth10k') {
      const r2 = instrumentedNaiveRun(byteBoundaries)
      naiveMeasuredTotal2 = r2.totalMs - timerCostPerCallMs * byteBoundaries.length
    }
  }

  // --- MEASURED LADDER: full naive runs over prefixes of this same file ----
  //
  // A ladder of prefixes of the SAME file yields measured points of
  // (exact work, measured time). Fitting time = k * work through the origin
  // gives k for this file; the full-file cost is then k * (exact full work).
  // For the files whose full run is affordable the ladder prediction is
  // compared against the MEASURED full run, which validates the method.
  const ladderPoints = []
  for (const lc of LADDER_LINE_COUNTS[f.id] || []) {
    const prefix = src.split('\n').slice(0, lc).join('\n')
    const pa = analyze(prefix, 'typescript')
    const ptbl = buildFullTable(prefix)
    const pb = []
    for (const s of pa.segments) {
      pb.push(ptbl.u16ToByte[s.start], ptbl.u16ToByte[s.end])
    }
    pb.sort((a, b) => a - b)
    const pW = pb.reduce((a, b) => a + b, 0)
    const pFn = makeNaiveByteToU16(prefix)
    const t0 = now()
    let acc = 0
    let tot = 0
    for (let i = 0; i < pb.length; i++) {
      const a = now()
      acc += pFn(pb[i])
      tot += msBetween(a, now())
    }
    const netMs = tot - timerCostPerCallMs * pb.length
    ladderPoints.push({
      lines: lc,
      utf16Len: prefix.length,
      utf8Len: Buffer.byteLength(prefix, 'utf8'),
      boundaries: pb.length,
      exactPrefixBytes: pW,
      measuredNaiveMs: +netMs.toFixed(2),
      measuredThroughputMBPerMs: +((pW / netMs) / 1e6).toFixed(3),
      checksum: acc,
    })
  }
  const ladderFit =
    ladderPoints.length >= 2
      ? (() => {
          let num = 0
          let den = 0
          for (const p of ladderPoints) {
            num += p.exactPrefixBytes * p.measuredNaiveMs
            den += p.exactPrefixBytes * p.exactPrefixBytes
          }
          const k = den ? num / den : null
          const meanT = ladderPoints.reduce((a, p) => a + p.measuredNaiveMs, 0) / ladderPoints.length
          let ssTot = 0
          let ssRes = 0
          for (const p of ladderPoints) {
            ssTot += (p.measuredNaiveMs - meanT) ** 2
            ssRes += (p.measuredNaiveMs - k * p.exactPrefixBytes) ** 2
          }
          const logFit = (xKey, yKey) => {
            const xs = ladderPoints.map((p) => Math.log(p[xKey]))
            const ys = ladderPoints.map((p) => Math.log(p[yKey]))
            const n = xs.length
            const mx = xs.reduce((a, b) => a + b, 0) / n
            const my = ys.reduce((a, b) => a + b, 0) / n
            let sxy = 0
            let sxx = 0
            for (let i = 0; i < n; i++) {
              sxy += (xs[i] - mx) * (ys[i] - my)
              sxx += (xs[i] - mx) ** 2
            }
            const slope = sxy / sxx
            return { slope, intercept: my - slope * mx }
          }
          const workLog = logFit('exactPrefixBytes', 'measuredNaiveMs')
          return {
            model: 'time = k * exactPrefixBytes  (least squares through the origin)',
            kMsPerPrefixByte: k,
            r2: ssTot ? +(1 - ssRes / ssTot).toFixed(4) : null,
            exponentTimeVsWork: +workLog.slope.toFixed(3),
            exponentTimeVsFileBytes: +logFit('utf8Len', 'measuredNaiveMs').slope.toFixed(3),
            powerLaw: {
              model: 'time = exp(intercept) * exactPrefixBytes ^ exponent  (least squares in log-log space, free intercept)',
              exponent: workLog.slope,
              intercept: workLog.intercept,
            },
            perPointKMsPerPrefixByte: ladderPoints.map((p) => +(p.measuredNaiveMs / p.exactPrefixBytes).toFixed(10)),
            perPointThroughputMBPerMs: ladderPoints.map((p) => p.measuredThroughputMBPerMs),
          }
        })()
      : null
  const ladderPredictedTotalMs = ladderFit ? ladderFit.kMsPerPrefixByte * totalPrefixBytes : null
  const powerLawPredictedTotalMs = ladderFit
    ? Math.exp(ladderFit.powerLaw.intercept + ladderFit.powerLaw.exponent * Math.log(totalPrefixBytes))
    : null

  s2.files.push({
    id: f.id,
    label: f.label,
    path: f.path,
    utf16Len: src.length,
    utf8Len: Buffer.byteLength(src, 'utf8'),
    lines: src.split('\n').length,
    nonAsciiCodeUnits: (() => {
      let n = 0
      for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) > 127) n++
      return n
    })(),
    analyzeMs: +analyzeMs.toFixed(2),
    leaves,
    segments: segments.length,
    segmentToLeafRatio: +(segments.length / leaves).toFixed(4),
    segmentReductionPct: +(((leaves - segments.length) / leaves) * 100).toFixed(2),
    boundariesToConvert: byteBoundaries.length,
    sumOfByteOffsets: sumByteOffsets,
    leafBoundariesToConvert: leafByteBoundaries.length,
    leafSumOfByteOffsets: leafSumByteOffsets,
    bulkTable: {
      buildMs: buildTable.medianMs,
      buildMsPerMb: +(buildTable.medianMs / (Buffer.byteLength(src, 'utf8') / 1e6)).toFixed(2),
      tableBytes: table.u16ToByte.byteLength,
      tableMb: +(table.u16ToByte.byteLength / 1e6).toFixed(2),
      lookupAllBoundariesMs: tableLookup.medianMs,
      lookupAllBoundariesUsPerCall: +((tableLookup.medianMs * 1000) / byteBoundaries.length).toFixed(4),
    },
    streamingMerge: { totalMs: stream.medianMs, usPerCall: +((stream.medianMs * 1000) / byteBoundaries.length).toFixed(4) },
    incrementalScan: { totalMs: incr.medianMs, usPerCall: +((incr.medianMs * 1000) / byteBoundaries.length).toFixed(4) },
    naive: {
      perCallProfile: profile,
      exactTotalPrefixBytes: totalPrefixBytes,
      exactTotalPrefixBytesLeafGranularity: leafTotalPrefixBytes,
      leafToSegmentWorkRatio: +(leafTotalPrefixBytes / totalPrefixBytes).toFixed(4),
      measuredTotalMs: naiveMeasuredTotal === null ? null : +naiveMeasuredTotal.toFixed(2),
      measuredTotalMsRepeat: naiveMeasuredTotal2 === null ? null : +naiveMeasuredTotal2.toFixed(2),
      repeatRunSpreadPct:
        naiveMeasuredTotal2 === null || naiveMeasuredTotal === null
          ? null
          : +(((naiveMeasuredTotal2 - naiveMeasuredTotal) / naiveMeasuredTotal) * 100).toFixed(2),
      measuredWallMsFullRun: naiveMeasuredWall === null ? null : +naiveMeasuredWall.toFixed(2),
      fullRunExecuted: naiveFullExecuted,
      measuredThroughputMBPerMs:
        naiveMeasuredTotal === null ? null : +((totalPrefixBytes / naiveMeasuredTotal) / 1e6).toFixed(3),
      // filled in from the ladder below
      ladder: ladderPoints.length ? { points: ladderPoints, fit: ladderFit } : null,
      ladderPredictedTotalMs: ladderPredictedTotalMs === null ? null : +ladderPredictedTotalMs.toFixed(2),
      ladderPredictionErrorPct:
        ladderPredictedTotalMs === null || naiveMeasuredTotal === null
          ? null
          : +(((ladderPredictedTotalMs - naiveMeasuredTotal) / naiveMeasuredTotal) * 100).toFixed(2),
      powerLawPredictedTotalMs: powerLawPredictedTotalMs === null ? null : +powerLawPredictedTotalMs.toFixed(2),
      powerLawPredictionErrorPct:
        powerLawPredictedTotalMs === null || naiveMeasuredTotal === null
          ? null
          : +(((powerLawPredictedTotalMs - naiveMeasuredTotal) / naiveMeasuredTotal) * 100).toFixed(2),
      // selectedModel / bestEstimateMs / overheads are filled in after the loop,
      // once the two extrapolation models have been validated against the MEASURED full runs.
      selectedModel: null,
      bestEstimateMs: null,
      bestEstimateIsMeasured: false,
      naiveOverheadVsStreaming: null,
      naiveOverheadVsBulkTablePlusLookups: null,
    },
  })
}

/* --- pick the extrapolation model that is validated against the MEASURED full runs --- */
{
  const validated = s2.files.filter((f) => f.naive.fullRunExecuted && f.naive.ladder)
  const meanAbs = (pick) => {
    const errs = validated.map(pick).filter((e) => e !== null && e !== undefined).map(Math.abs)
    return errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : null
  }
  const linearErr = meanAbs((f) => f.naive.ladderPredictionErrorPct)
  const powerErr = meanAbs((f) => f.naive.powerLawPredictionErrorPct)
  const selected = powerErr !== null && (linearErr === null || powerErr < linearErr) ? 'powerLaw' : 'linearThroughOrigin'

  for (const f of s2.files) {
    const n = f.naive
    if (n.measuredTotalMs !== null) {
      n.selectedModel = 'measuredFullRun'
      n.bestEstimateMs = n.measuredTotalMs
      n.bestEstimateIsMeasured = true
    } else {
      n.selectedModel = selected
      n.bestEstimateMs =
        selected === 'powerLaw' ? n.powerLawPredictedTotalMs : n.ladderPredictedTotalMs
      n.bestEstimateIsMeasured = false
    }
    n.naiveOverheadVsStreaming =
      n.bestEstimateMs === null ? null : +(n.bestEstimateMs / f.streamingMerge.totalMs).toFixed(1)
    n.naiveOverheadVsBulkTablePlusLookups =
      n.bestEstimateMs === null
        ? null
        : +(n.bestEstimateMs / (f.bulkTable.buildMs + f.bulkTable.lookupAllBoundariesMs)).toFixed(1)
  }

  s2.modelSelection = {
    note:
      'Two extrapolation models are fitted to the measured ladder: (a) time = k * work through the ' +
      'origin, (b) time = exp(intercept) * work ^ exponent fitted in log-log space with a free ' +
      'intercept. Both are validated against the MEASURED end-to-end full naive runs on the files ' +
      'where that run was affordable; the model with the lower mean absolute error is used for the ' +
      'files where no full run was affordable.',
    models: [
      { id: 'linearThroughOrigin', meanAbsErrorPctVsMeasured: linearErr === null ? null : +linearErr.toFixed(2) },
      { id: 'powerLaw', meanAbsErrorPctVsMeasured: powerErr === null ? null : +powerErr.toFixed(2) },
    ],
    selectedModel: selected,
    validationFiles: validated.map((f) => f.id),
  }
}

/* --- validation: does the ladder predict the MEASURED full run? --- */
{
  const program = s2.files.find((f) => f.id === 'program')
  const synth10k = s2.files.find((f) => f.id === 'synth10k')
  const checker = s2.files.find((f) => f.id === 'checker')
  const cjk = s2.files.find((f) => f.id === 'synthCJK1M')
  s2.models = {
    model:
      'The naive conversion decodes the byte prefix [0, offset) on every call, so the TOTAL WORK is ' +
      'exactly sum(offsets) bytes - that quantity is computed exactly from the file, never modelled. ' +
      'The cost is then measured directly: for each file a LADDER of prefixes is measured with a FULL ' +
      'naive run over every segment boundary of that prefix, and the ladder is fitted to that measured ' +
      'data (two models: time = k * work through the origin, and a power law fitted in log-log space). ' +
      'Where the full run of the whole file was affordable it was ALSO measured end to end, both models ' +
      'are validated against that measurement, and the better-validated model is used to extrapolate ' +
      'the files where no full run was affordable.',
    exactQuantities:
      'sumOfByteOffsets is exact: conversion i decodes [0, offset_i), so the run decodes ' +
      'sum(offsets) bytes in total. leafSumOfByteOffsets is the same quantity for the per-leaf variant. ' +
      'These are the O(n^2) quantities: 268 KB -> 7.4 GB, 462 KB -> 36.7 GB, 3.1 MB -> 1.01 TB.',
    fullRunBudgetBytes: 60e9,
    modelSelection: s2.modelSelection,
    ladderValidation: s2.files
      .filter((f) => f.naive.fullRunExecuted && f.naive.ladder)
      .map((f) => ({
        id: f.id,
        fullFileWorkBytes: f.naive.exactTotalPrefixBytes,
        measuredFullRunMs: f.naive.measuredTotalMs,
        ladderPredictedMs: f.naive.ladderPredictedTotalMs,
        ladderPredictionErrorPct: f.naive.ladderPredictionErrorPct,
        powerLawPredictedMs: f.naive.powerLawPredictedTotalMs,
        powerLawPredictionErrorPct: f.naive.powerLawPredictionErrorPct,
        ladderPoints: f.naive.ladder.points.length,
        ladderExponentTimeVsFileBytes: f.naive.ladder.fit.exponentTimeVsFileBytes,
        ladderExponentTimeVsWork: f.naive.ladder.fit.exponentTimeVsWork,
        ladderR2: f.naive.ladder.fit.r2,
      })),
    validationErrorPct: program ? program.naive.ladderPredictionErrorPct : null,
    validationErrorPctSynth10k: synth10k ? synth10k.naive.ladderPredictionErrorPct : null,
    validationErrorPctPowerLaw: program ? program.naive.powerLawPredictionErrorPct : null,
    validationErrorPctPowerLawSynth10k: synth10k ? synth10k.naive.powerLawPredictionErrorPct : null,
    worstCaseLadderErrorPct:
      s2.files
        .filter((f) => f.naive.ladderPredictionErrorPct !== null)
        .reduce((acc, f) => Math.max(acc, Math.abs(f.naive.ladderPredictionErrorPct)), 0) || null,
    worstCasePowerLawErrorPct:
      s2.files
        .filter((f) => f.naive.powerLawPredictionErrorPct !== null)
        .reduce((acc, f) => Math.max(acc, Math.abs(f.naive.powerLawPredictionErrorPct)), 0) || null,
    rejectedModel: {
      model: 'msPerCall = a + b*byteOffset (least squares over the per-call profile)',
      whyRejected:
        'Fitted on real data it produces NEGATIVE intercepts (checker.ts a = -0.22 ms, synth10k ' +
        'a = -0.0105 ms), i.e. negative predicted costs, and errors up to 7,000% against measured ' +
        'values. The per-call cost is not linear in prefix length: measured decode throughput swings ' +
        'between 1.4 and 6.1 GB/s across prefix sizes because every call allocates a fresh prefix ' +
        'string and GC interferes. The throughput is therefore measured, not fitted.',
      secondRejectedModel: {
        model:
          'total = sum(offsets) / throughput, with the throughput taken from an instrumented stride ' +
          'sample of ~20,000 boundaries of the same file',
        whyRejected:
          'the sample and the full run disagree by 19% (program.ts) and 181% (synthetic 10,000-line ' +
          'ASCII): the sample runs cold, the full run hot, and the decode throughput moves by more ' +
          'than 3x inside one process. Replaced by the measured ladder of full runs.',
      },
    },
    headlineNaive: s2.files.map((f) => ({
      id: f.id,
      label: f.label,
      utf16Len: f.utf16Len,
      utf8Len: f.utf8Len,
      exactWorkBytes: f.naive.exactTotalPrefixBytes,
      exactWorkBytesLeafGranularity: f.naive.exactTotalPrefixBytesLeafGranularity,
      bestEstimateMs: f.naive.bestEstimateMs,
      bestEstimateIsMeasured: f.naive.bestEstimateIsMeasured,
      overheadVsStreamingMerge: f.naive.naiveOverheadVsStreaming,
    })),
  }
}

/* ------------------------------------------------------------------ *
 * SECTION 3 - WHAT DOES THE PRODUCT ACTUALLY NEED?
 * ------------------------------------------------------------------ */
const s3 = {
  note:
    'Strategy A (slice the source into segments, then emit one <span> per segment) and ' +
    'Strategy B (single <pre>, wrap ranges) BOTH need UTF-16 offsets, because both ' +
    'slice/offset into a JavaScript string.',
  perFile: [],
}

// per-file leaf/segment counts on the REAL corpus, plus a CJK file
for (const f of FILES) {
  const src = f.src
  const t0 = now()
  const a = analyze(src, 'typescript')
  const ms = msBetween(t0, now())
  s3.perFile.push({
    id: f.id,
    label: f.label,
    leaves: a.stats.leaves,
    segments: a.segments.length,
    segmentToLeafRatio: +(a.segments.length / a.stats.leaves).toFixed(4),
    segmentReductionPct: +(((a.stats.leaves - a.segments.length) / a.stats.leaves) * 100).toFixed(2),
    avgSegmentUtf16Units: +(src.length / a.segments.length).toFixed(2),
    analyzeMs: +ms.toFixed(2),
  })
}
s3.historicalComparison = {
  source: 'out/d1g-architecture.json',
  file: 'corpus/ts/TypeScript-5.9.2/src/compiler/checker.ts',
  reportedLeaves: 353418,
  reportedSegments: 328407,
  reportedReductionPct: +(((353418 - 328407) / 353418) * 100).toFixed(2),
}

/* ------------------------------------------------------------------ *
 * SECTION 4 - ORACLE CROSS-CHECK (TypeScript compiler API)
 * ------------------------------------------------------------------ */
function tsIdentifiers(sf, limit, fromEnd = false) {
  const out = []
  const visit = (node) => {
    if (ts.isIdentifier(node)) {
      const start = node.getStart(sf)
      out.push({ start, end: start + node.getWidth(sf), text: node.text })
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return fromEnd ? out.slice(-limit) : out.slice(0, limit)
}

function oracleCheck(src, label, opts = {}) {
  const limit = opts.limit ?? 500
  const fromEnd = opts.fromEnd ?? false
  const sample = fromEnd ? `last ${limit}` : `first ${limit}`
  const sf = ts.createSourceFile('oracle.ts', src, ts.ScriptTarget.Latest, true)
  const tsIds = tsIdentifiers(sf, limit, fromEnd)

  const tree = parser.parse(src)
  const leaves = collectLeaves(tree.rootNode)
  // Index EVERY leaf by start offset (not only the ones whose type contains
  // "identifier"): TypeScript's isIdentifier() is true for the `undefined`
  // keyword, which tree-sitter-typescript gives its own node type.
  const tsMap = new Map()
  for (const n of leaves) {
    const arr = tsMap.get(n.startIndex)
    if (arr) arr.push({ end: n.endIndex, text: n.text, type: n.type })
    else tsMap.set(n.startIndex, [{ end: n.endIndex, text: n.text, type: n.type }])
  }

  let matched = 0
  let startOnly = 0
  const mismatches = []
  const matchedTypes = {}
  const byteHypothesisWrong = []
  const table = buildFullTable(src)

  for (const id of tsIds) {
    const candidates = tsMap.get(id.start)
    if (!candidates) {
      mismatches.push({ kind: 'no-tree-sitter-node-at-start', tsStart: id.start, tsEnd: id.end, tsText: id.text })
      continue
    }
    const hit = candidates.find((c) => c.end === id.end && c.text === id.text)
    if (hit) {
      matched++
      matchedTypes[hit.type] = (matchedTypes[hit.type] || 0) + 1
    } else {
      const anyStart = candidates.some((c) => c.text === id.text)
      if (anyStart) startOnly++
      mismatches.push({
        kind: anyStart ? 'end-differs' : 'text-differs',
        tsStart: id.start,
        tsEnd: id.end,
        tsText: id.text,
        treeSitterCandidates: candidates,
      })
    }
    // CONTRAST: what if the offset had been a UTF-8 byte offset used as a UTF-16 index?
    const bStart = table.u16ToByte[id.start]
    const bEnd = table.u16ToByte[id.end]
    const naiveSlice = src.slice(bStart, bEnd)
    if (naiveSlice !== id.text) byteHypothesisWrong.push({ tsStart: id.start, naiveSlice, expected: id.text })
  }

  return {
    label,
    sample,
    srcUtf16Len: src.length,
    srcUtf8Len: Buffer.byteLength(src, 'utf8'),
    tsIdentifiersChecked: tsIds.length,
    matchedExactly: matched,
    matchRatePct: +((matched / tsIds.length) * 100).toFixed(2),
    startMatchedButEndDiffers: startOnly,
    mismatches: mismatches.slice(0, 10),
    mismatchCount: mismatches.length,
    matchedNodeTypes: matchedTypes,
    byteHypothesis: {
      note: 'slice(src, utf8ByteStart, utf8ByteEnd) - what a byte-offset implementation would produce',
      wrongTextCount: byteHypothesisWrong.length,
      wrongTextPct: +((byteHypothesisWrong.length / tsIds.length) * 100).toFixed(2),
      examples: byteHypothesisWrong.slice(0, 5),
    },
  }
}

/**
 * WHOLE-FILE CENSUS of the byte-offset hypothesis.
 *
 * The "first 500 identifiers" sample is worthless for measuring the damage on
 * checker.ts, because its single non-ASCII character sits at 73% into the file:
 * every identifier in the first 500 is BEFORE the divergence point and would
 * render correctly even under the wrong hypothesis. This census walks EVERY
 * identifier in the file so the damage is measured over the whole population.
 */
function byteHypothesisCensus(src, label) {
  const sf = ts.createSourceFile('census.ts', src, ts.ScriptTarget.Latest, true)
  const starts = []
  const ends = []
  const texts = []
  const visit = (node) => {
    if (ts.isIdentifier(node)) {
      const start = node.getStart(sf)
      starts.push(start)
      ends.push(start + node.getWidth(sf))
      texts.push(node.text)
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)

  const table = buildFullTable(src)
  let identical = 0 // byte span == utf-16 span -> the naive slice is trivially right
  let shifted = 0 // byte span != utf-16 span
  let shiftedButSameText = 0
  let wrong = 0
  const examples = []
  let firstWrongIndex = null

  for (let i = 0; i < starts.length; i++) {
    const bStart = table.u16ToByte[starts[i]]
    const bEnd = table.u16ToByte[ends[i]]
    if (bStart === starts[i] && bEnd === ends[i]) {
      identical++
      continue
    }
    shifted++
    const naiveSlice = src.slice(bStart, bEnd)
    if (naiveSlice === texts[i]) shiftedButSameText++
    else {
      wrong++
      if (firstWrongIndex === null) firstWrongIndex = i
      if (examples.length < 5) examples.push({ tsStart: starts[i], expected: texts[i], got: naiveSlice })
    }
  }

  const total = starts.length
  return {
    label,
    srcUtf16Len: src.length,
    srcUtf8Len: Buffer.byteLength(src, 'utf8'),
    identifiersInFile: total,
    identicalSpanCount: identical,
    shiftedSpanCount: shifted,
    shiftedButSameTextCount: shiftedButSameText,
    wrongTextCount: wrong,
    wrongTextPct: total === 0 ? 0 : +((wrong / total) * 100).toFixed(2),
    firstWrongIdentifierIndex: firstWrongIndex,
    firstWrongIdentifierStart: firstWrongIndex === null ? null : starts[firstWrongIndex],
    firstWrongIdentifierText: firstWrongIndex === null ? null : texts[firstWrongIndex],
    examples,
  }
}

const s4 = {
  oracle: 'TypeScript compiler API ts.createSourceFile (UTF-16 code-unit positions)',
  methodNote:
    'Every leaf of the tree is indexed by its start offset, and a TypeScript identifier counts as a match ' +
    'when ANY leaf starting at the same offset has the same end offset AND the same text. The tree-sitter ' +
    'node type is NOT assumed to be "identifier": TypeScript\'s isIdentifier() is also true for the ' +
    '`undefined` keyword, which tree-sitter-typescript gives its own node type, so a strict type ' +
    'comparison produces 5 false mismatches on checker.ts. The matched node types are recorded per check.',
  checks: [],
  census: [],
}

for (const f of [
  { src: checkerSrc, label: 'corpus checker.ts (3.1 MB; 1 non-ASCII char at 73% in)' },
  { src: readFileSync(UNICODE_IDS, 'utf8'), label: 'corpus extendedUnicodePlaneIdentifiers.ts (astral identifiers)' },
  { src: synthCJK(500), label: 'synthetic CJK/emoji file (500 lines)' },
  { src: synthAscii(500), label: 'synthetic ASCII file (500 lines)' },
]) {
  s4.checks.push(oracleCheck(f.src, f.label, { limit: 500 }))
  s4.checks.push(oracleCheck(f.src, f.label, { limit: 500, fromEnd: true }))
}

for (const f of [
  { src: checkerSrc, label: 'corpus checker.ts (3.1 MB; 1 non-ASCII char at 73% in)' },
  { src: readFileSync(UNICODE_IDS, 'utf8'), label: 'corpus extendedUnicodePlaneIdentifiers.ts (astral identifiers)' },
  { src: synthCJK(500), label: 'synthetic CJK/emoji file (500 lines)' },
  { src: synthAscii(500), label: 'synthetic ASCII file (500 lines)' },
]) {
  s4.census.push(byteHypothesisCensus(f.src, f.label))
}

/* ------------------------------------------------------------------ *
 * SECTION 5 - RECOMMENDATION
 * ------------------------------------------------------------------ */
const checkerFile = s2.files.find((f) => f.id === 'checker')
const programFile = s2.files.find((f) => f.id === 'program')
const synth10kFile = s2.files.find((f) => f.id === 'synth10k')
const synth10k = s2.files.find((f) => f.id === 'synth10k')
const cjkFile = s2.files.find((f) => f.id === 'synthCJK1M')
const allRoundTripClean = s1.roundTrip.every((r) => r.mismatches === 0)
const allOracleClean = s4.checks.every((c) => c.matchRatePct === 100)
const checkerCensus = s4.census.find((c) => c.label.startsWith('corpus checker.ts'))

const s5 = {
  internalCurrency: 'UTF-16 code-unit offsets (JavaScript string indices)',
  rationale: [
    'web-tree-sitter 0.27.2 already reports UTF-16 code-unit offsets: 0 mismatches between src.slice(node.startIndex, node.endIndex) and node.text across every leaf of every file tested.',
    'UTF-16 code units are what the DOM needs: String.prototype.slice, Range.setStart, Text.splitText and Substring are all UTF-16 indexed.',
    'The TypeScript compiler API oracle agrees 100% with no conversion at all.',
    'Choosing UTF-8 bytes would mean converting EVERY segment boundary, and the naive conversion is O(n) per call = O(n^2) per file.',
  ],
  conversionHotPathCostMs: 0,
  whereConversionHappens: 'nowhere in the hot path; only at the (optional) boundary where byte-based tooling is mixed in',
  guard: 'add a unit test asserting src.slice(seg.start, seg.end) reproduces the source for a non-ASCII fixture - it fails loudly if a binding change re-introduces byte offsets',
  worstCase: {
    '1MB file (synthetic heavy CJK)': {
      utf16Len: cjkFile.utf16Len,
      utf8Len: cjkFile.utf8Len,
      bulkTableBuildMs: cjkFile.bulkTable.buildMs,
      bulkTableRamMb: cjkFile.bulkTable.tableMb,
      streamingMergeMs: cjkFile.streamingMerge.totalMs,
      naiveIfItWereNeededMs: cjkFile.naive.bestEstimateMs,
      naiveTotalIsEstimated: !cjkFile.naive.bestEstimateIsMeasured,
      actualCostWithUtf16OffsetsMs: 0,
    },
    '3MB file (corpus checker.ts)': {
      utf16Len: checkerFile.utf16Len,
      utf8Len: checkerFile.utf8Len,
      bulkTableBuildMs: checkerFile.bulkTable.buildMs,
      bulkTableRamMb: checkerFile.bulkTable.tableMb,
      streamingMergeMs: checkerFile.streamingMerge.totalMs,
      naiveIfItWereNeededMs: checkerFile.naive.bestEstimateMs,
      naiveTotalIsEstimated: !checkerFile.naive.bestEstimateIsMeasured,
      actualCostWithUtf16OffsetsMs: 0,
    },
    '10,000-line file (synthetic ASCII)': {
      utf16Len: synth10k.utf16Len,
      utf8Len: synth10k.utf8Len,
      bulkTableBuildMs: synth10k.bulkTable.buildMs,
      bulkTableRamMb: synth10k.bulkTable.tableMb,
      streamingMergeMs: synth10k.streamingMerge.totalMs,
      naiveIfItWereNeededMs: synth10k.naive.bestEstimateMs,
      naiveTotalIsEstimated: !synth10k.naive.bestEstimateIsMeasured,
      actualCostWithUtf16OffsetsMs: 0,
    },
  },
  failureModeIfByteOffsetsUsedAsStringIndices: {
    summary:
      'every span after the first non-ASCII character is shifted by (utf8Bytes - utf16Units) per character, ' +
      'so the renderer colours the WRONG characters and the text is silently corrupted.',
    concrete:
      'in corpus checker.ts the single non-ASCII character is U+09F9 (Bengali letter KHANDA TA, 3 UTF-8 bytes, ' +
      '1 UTF-16 unit) at UTF-16 index 2290232, so every span after it is shifted by +2 UTF-16 units; ' +
      'the whole-file oracle census measured ' +
      String(checkerCensus.wrongTextCount) +
      ' of ' +
      String(checkerCensus.identifiersInFile) +
      ' identifiers (' +
      String(checkerCensus.wrongTextPct) +
      '%) rendered with the WRONG text, the first of them at UTF-16 index ' +
      String(checkerCensus.firstWrongIdentifierStart) +
      ' ("' +
      String(checkerCensus.firstWrongIdentifierText) +
      '").',
    note:
      'the "first 500 identifiers" sample is NOT a valid measurement of this damage on checker.ts - all 500 ' +
      'sit before the divergence point, so the sample reports 0% wrong text while the file-wide census reports ' +
      String(checkerCensus.wrongTextPct) +
      '%',
  },
}

/* ------------------------------------------------------------------ *
 * SECTION 6 - CONSEQUENCE FOR THE SHARED LIB (measured, not asserted)
 *
 * lib/markdown.mjs:190-198 computes a "byte coverage" statistic:
 *   const bytes = Buffer.byteLength(source, 'utf8')
 *   const covered = new Uint8Array(bytes)
 *   for (const seg of merged) for (let i = seg.start; i < seg.end && i < bytes; i++) covered[i] = 1
 *   colouredBytePct = coveredBytes / bytes
 * The segment offsets are UTF-16 CODE UNITS (measured in section 1), so this
 * counts UTF-16 units and divides them by the UTF-8 byte length: two different
 * coordinate systems in one formula. On ASCII input they coincide; on any
 * non-ASCII input the metric is wrong. Measured below.
 * ------------------------------------------------------------------ */
const s6 = {
  note:
    'lib/markdown.mjs computes stats.colouredBytePct by counting UTF-16 code units covered ' +
    '(the segment offsets) and dividing by Buffer.byteLength(source, "utf8"). The two numbers ' +
    'are in different coordinate systems.',
  libFile: 'prototypes/lib/markdown.mjs:190-198',
  cases: [],
}
{
  const mdSrc = [
    '# 标题 (Title)',
    '',
    '这是一个**粗体**段落，包含 `代码` 和 [链接](https://example.com)。',
    '',
    '## Section 2 — 第二节',
    '',
    '- 列表项 one',
    '- 列表项 two with emoji \u{1F600}',
    '',
    '```ts',
    'const 変数 = "値";',
    '```',
    '',
    'Plain ASCII paragraph for contrast.',
  ].join('\n')
  const entry = await loadMarkdown()
  const res = analyzeMarkdown(mdSrc, { entry })
  const segs = res.segments.filter((s) => s.role !== 'unknown')

  // (a) the lib's own arithmetic, replicated: UTF-16 units covered
  const coveredU16 = new Uint8Array(mdSrc.length)
  for (const s of segs) for (let i = s.start; i < s.end; i++) coveredU16[i] = 1
  let u16Covered = 0
  for (let i = 0; i < mdSrc.length; i++) u16Covered += coveredU16[i]

  // (b) the correct UTF-8 byte coverage
  const table = buildFullTable(mdSrc)
  const utf8Len = Buffer.byteLength(mdSrc, 'utf8')
  const coveredBytes = new Uint8Array(utf8Len)
  for (const s of segs) {
    const b0 = table.u16ToByte[s.start]
    const b1 = table.u16ToByte[s.end]
    for (let i = b0; i < b1; i++) coveredBytes[i] = 1
  }
  let bytesCovered = 0
  for (let i = 0; i < utf8Len; i++) bytesCovered += coveredBytes[i]

  const libPct = res.stats.colouredBytePct
  const replicatedPct = +((u16Covered / utf8Len) * 100).toFixed(2)
  const correctBytePct = +((bytesCovered / utf8Len) * 100).toFixed(2)
  const correctUnitPct = +((u16Covered / mdSrc.length) * 100).toFixed(2)

  s6.cases.push({
    label: 'synthetic CJK/emoji markdown',
    srcUtf16Len: mdSrc.length,
    srcUtf8Len: utf8Len,
    segments: res.segments.length,
    colouredSegments: segs.length,
    utf16CodeUnitsCovered: u16Covered,
    utf8BytesCovered: bytesCovered,
    libColouredBytePct: libPct,
    replicatedArithmeticPct: replicatedPct,
    replicationMatchesLib: Math.abs(replicatedPct - libPct) < 0.011,
    correctColouredUtf8BytePct: correctBytePct,
    correctColouredUtf16UnitPct: correctUnitPct,
    errorPctPoints: +(libPct - correctBytePct).toFixed(2),
    relativeUnderreportPct: +(((correctBytePct - libPct) / correctBytePct) * 100).toFixed(2),
  })
}

/* ------------------------------------------------------------------ *
 * WRITE OUTPUT
 * ------------------------------------------------------------------ */
const meta = {
  question: 'D3 - the offset model: UTF-8 byte offsets vs UTF-16 code-unit offsets',
  node: process.version,
  webTreeSitter: JSON.parse(readFileSync('node_modules/web-tree-sitter/package.json', 'utf8')).version,
  treeSitterTypescript: JSON.parse(readFileSync('node_modules/tree-sitter-typescript/package.json', 'utf8')).version,
  typescript: ts.version,
  cwd: process.cwd(),
}

// crash-safe: the raw numbers are flushed as soon as the expensive sections are
// done, so a long run that dies still leaves its measurements on disk.
writeFileSync(
  path.join(OUT_DIR, 'd3-offsets.json'),
  JSON.stringify({ meta, partial: 'sections 1-2 only', section1_offsetSemantics: s1, section2_conversionCost: s2 }, null, 2),
)

const report = {
  meta,
  section1_offsetSemantics: s1,
  section2_conversionCost: s2,
  section3_whatTheProductNeeds: s3,
  section4_oracle: s4,
  section5_recommendation: s5,
  section6_sharedLibConsequence: s6,
  headline: {
    webTreeSitterOffsetsAreUtf16CodeUnits: allRoundTripClean,
    typescriptOracleMatchRatePct: s4.checks.map((c) => ({ label: c.label, sample: c.sample, pct: c.matchRatePct })),
    oracleAllPerfect: allOracleClean,
    byteHypothesisCensus: s4.census.map((c) => ({ label: c.label, wrongTextPct: c.wrongTextPct })),
    astralPairsTreatedAsOneCharacter: s1.astralIdentifiers.every((a) => a.pairTreatedAsOneCharacter),
  },
}

writeFileSync(path.join(OUT_DIR, 'd3-offsets.json'), JSON.stringify(report, null, 2))

/* ---------------- markdown ---------------- */
const md = []
md.push('# D3 - The Offset Model')
md.push('')
md.push(`*Measured by \`prototypes/d3-offsets.mjs\` (web-tree-sitter ${report.meta.webTreeSitter}, tree-sitter-typescript ${report.meta.treeSitterTypescript}, typescript ${report.meta.typescript}, node ${report.meta.node}). Raw numbers: \`out/d3-offsets.json\`.*`)
md.push('')
md.push('## Headline')
md.push('')
md.push('**web-tree-sitter 0.27.2 does NOT report UTF-8 byte offsets. It reports UTF-16 code-unit offsets - i.e. JavaScript string indices - directly.** The byte/UTF-16 conversion the D3 brief assumed was needed does not exist in this binding.')
md.push('')
md.push('### Evidence')
md.push('')
md.push('| # | check | result |')
md.push('|---|-------|--------|')
s1.roundTrip.forEach((r, i) => {
  md.push(`| R${i + 1} | \`src.slice(node.startIndex, node.endIndex) === node.text\` over ${r.leaves.toLocaleString('en-US')} leaves of ${r.label} | **${r.mismatches} mismatches** (src ${r.srcUtf16Len.toLocaleString('en-US')} UTF-16 units / ${r.srcUtf8Len.toLocaleString('en-US')} UTF-8 bytes) |`)
})
md.push('')
md.push('A single non-ASCII character is enough to make UTF-8 byte offsets diverge from UTF-16 indices; the corpus file `checker.ts` differs by only 2 bytes over 3.1 MB, the synthetic CJK file by 26,000 bytes.')
md.push('')
md.push('### Per-construct divergence')
md.push('')
md.push('| construct | UTF-8 bytes | UTF-16 units | delta | tree-sitter span matches UTF-16? | tree-sitter span matches UTF-8 bytes? |')
md.push('|---|---|---|---|---|---|')
for (const c of s1.constructs) {
  md.push(`| ${c.label} | ${c.textUtf8Len} | ${c.textUtf16Len} | ${c.textUtf8Len - c.textUtf16Len} | ${c.treeSitterMatchesUtf16 ? '**yes**' : 'no'} | ${c.treeSitterMatchesUtf8Bytes ? 'yes' : '**no**'} |`)
}
md.push('')
md.push('### What a byte-offset implementation would render')
md.push('')
md.push('| construct | slice(src, utf16Start, utf16End) | slice(src, utf8ByteStart, utf8ByteEnd) |')
md.push('|---|---|---|')
for (const c of s1.constructs) {
  md.push(`| ${c.label} | ${c.sliceByUtf16Correct ? 'correct' : 'WRONG'} | ${c.sliceByUtf8BytesCorrect ? 'correct' : '**WRONG**'} |`)
}
md.push('')
md.push('### Astral characters are ONE character, not two')
md.push('')
md.push('A surrogate pair is not split by the parser: the identifier node spans the whole pair and its `startIndex` is a UTF-16 index, not a UTF-8 byte offset.')
md.push('')
md.push('| case | identifier | code points | span (UTF-16 units) | span (UTF-8 bytes) | start is UTF-16? | start is UTF-8 byte? | slice == text? |')
md.push('|---|---|---|---|---|---|---|---|')
for (const a of s1.astralIdentifiers) {
  md.push(`| ${a.label} | \`${a.identifierText}\` | ${a.identifierCodePoints.join(' ')} | ${a.spanLenUtf16} | ${a.spanLenUtf8Bytes} | ${a.startIsUtf16 ? '**yes**' : 'no'} | ${a.startIsUtf8Bytes ? 'yes' : '**no**'} | ${a.sliceMatchesText ? '**yes**' : 'no'} |`)
}
md.push('')
md.push('### Column semantics')
md.push('')
md.push('`node.startPosition.column` is also a UTF-16 code-unit column, not a byte column:')
md.push('')
md.push('| case | reported column | UTF-16 column | UTF-8 byte column |')
md.push('|---|---|---|---|')
for (const c of s1.columns) {
  md.push(`| ${c.label} | ${c.startPosition.column} | ${c.expectedUtf16Column} | ${c.expectedUtf8ByteColumn} |`)
}
md.push('')
md.push('### Adjacent API surfaces')
md.push('')
md.push('Every offset-taking API in this binding uses the same UTF-16 code-unit space:')
md.push('')
md.push(`- \`descendantForIndex(i)\` - ${s1.apiSurfaces.descendantForIndex.note}`)
md.push(`- \`includedRanges\` - ${s1.apiSurfaces.includedRanges.note}`)
md.push(`- \`Tree.edit()\` - a UTF-16-indexed edit re-parses correctly (root end ${s1.apiSurfaces.treeEdit.actualRootEnd}, expected ${s1.apiSurfaces.treeEdit.expectedRootEnd}, ok=${s1.apiSurfaces.treeEdit.ok})`)
md.push(`- \`parser.parse(callback)\` - ${s1.apiSurfaces.callbackParse.note}`)
md.push('')
md.push('## Conversion cost (contingency: what a byte-offset binding WOULD cost)')
md.push('')
md.push('Even though the product does not need a conversion, these numbers size the trap that a byte-offset implementation would fall into.')
md.push('')
md.push('| file | UTF-16 len | UTF-8 bytes | leaves | segments | boundaries to convert | bulk table build | streaming merge (no table) | naive per-node | naive vs streaming |')
md.push('|---|---|---|---|---|---|---|---|---|---|')
for (const f of s2.files) {
  md.push(`| ${f.label} | ${f.utf16Len.toLocaleString('en-US')} | ${f.utf8Len.toLocaleString('en-US')} | ${f.leaves.toLocaleString('en-US')} | ${f.segments.toLocaleString('en-US')} | ${f.boundariesToConvert.toLocaleString('en-US')} | ${f.bulkTable.buildMs} ms (${f.bulkTable.tableMb} MB RAM) | ${f.streamingMerge.totalMs} ms | ${f.naive.bestEstimateMs === null ? 'n/a' : f.naive.bestEstimateMs.toLocaleString('en-US') + ' ms'}${f.naive.bestEstimateIsMeasured ? ' (measured)' : ' (' + f.naive.selectedModel + ' prediction)'} | ${f.naive.naiveOverheadVsStreaming === null ? 'n/a' : f.naive.naiveOverheadVsStreaming + 'x'} |`)
}
md.push('')
md.push('### The naive trap, and how its cost was measured')
md.push('')
md.push(s2.models.model)
md.push('')
md.push(s2.models.exactQuantities)
md.push('')
md.push('| file | boundaries | exact prefix bytes decoded | full naive run executed | measured total | linear ladder prediction | linear error | power-law prediction | power-law error | best estimate |')
md.push('|---|---|---|---|---|---|---|---|---|---|')
for (const f of s2.files) {
  md.push(
    `| ${f.id} | ${f.boundariesToConvert.toLocaleString('en-US')} | ${f.naive.exactTotalPrefixBytes.toLocaleString('en-US')} | ${f.naive.fullRunExecuted ? 'yes' : 'no (work over the ' + (s2.models.fullRunBudgetBytes / 1e9).toLocaleString('en-US') + ' GB budget)'} | ${f.naive.measuredTotalMs === null ? 'n/a' : f.naive.measuredTotalMs.toLocaleString('en-US') + ' ms'} | ${f.naive.ladderPredictedTotalMs === null ? 'n/a' : f.naive.ladderPredictedTotalMs.toLocaleString('en-US') + ' ms'} | ${f.naive.ladderPredictionErrorPct === null ? 'n/a' : f.naive.ladderPredictionErrorPct + '%'} | ${f.naive.powerLawPredictedTotalMs === null ? 'n/a' : f.naive.powerLawPredictedTotalMs.toLocaleString('en-US') + ' ms'} | ${f.naive.powerLawPredictionErrorPct === null ? 'n/a' : f.naive.powerLawPredictionErrorPct + '%'} | ${f.naive.bestEstimateMs === null ? 'n/a' : f.naive.bestEstimateMs.toLocaleString('en-US') + ' ms'}${f.naive.bestEstimateIsMeasured ? ' (measured)' : ' (' + f.naive.selectedModel + ' prediction)'} |`,
  )
}
md.push('')
md.push('The ladder itself - FULL naive runs over prefixes of the same file, each prefix parsed by tree-sitter so the boundary set is the real one:')
md.push('')
md.push('| file | ladder point (lines) | exact prefix bytes decoded | measured naive time | measured throughput |')
md.push('|---|---|---|---|---|')
for (const f of s2.files) {
  if (!f.naive.ladder) continue
  for (const p of f.naive.ladder.points) {
    md.push(`| ${f.id} | ${p.lines.toLocaleString('en-US')} | ${p.exactPrefixBytes.toLocaleString('en-US')} | ${p.measuredNaiveMs.toLocaleString('en-US')} ms | ${p.measuredThroughputMBPerMs} MB/ms |`)
  }
}
md.push('')
md.push('| file | ladder points | fitted k (ms per prefix byte) | R² | exponent (time vs file bytes) | exponent (time vs work) |')
md.push('|---|---|---|---|---|---|')
for (const f of s2.files) {
  if (!f.naive.ladder) continue
  const fit = f.naive.ladder.fit
  md.push(`| ${f.id} | ${f.naive.ladder.points.length} | ${fit.kMsPerPrefixByte.toExponential(3)} | ${fit.r2} | ${fit.exponentTimeVsFileBytes} | ${fit.exponentTimeVsWork} |`)
}
md.push('')
const fmtMs = (v) => (v === null || v === undefined ? 'n/a' : v.toLocaleString('en-US') + ' ms')
const validationLine = (label, f) => {
  if (!f || !f.naive.ladder || f.naive.measuredTotalMs === null) return null
  return (
    `\`${label}\` **${fmtMs(f.naive.measuredTotalMs)} measured** vs ` +
    `${fmtMs(f.naive.ladderPredictedTotalMs)} linear prediction (${f.naive.ladderPredictionErrorPct}% error) and ` +
    `${fmtMs(f.naive.powerLawPredictedTotalMs)} power-law prediction (${f.naive.powerLawPredictionErrorPct}% error)`
  )
}
const validations = [
  validationLine('program.ts', programFile),
  validationLine('synthetic 10,000-line ASCII', synth10kFile),
].filter(Boolean)
md.push(
  validations.length
    ? `The ladder method is validated on the files where the full naive run of the whole file was affordable: ${validations.join(', and ')}. The \`checker.ts\` and heavy-CJK totals are extrapolations (a full naive run of checker.ts would decode ${checkerFile.naive.exactTotalPrefixBytes.toLocaleString('en-US')} bytes), not measurements.`
    : 'No full naive run of a whole file was affordable within the work budget, so all naive totals are ladder predictions.',
)
md.push('')
md.push(s2.modelSelection.note)
md.push('')
md.push('| extrapolation model | mean abs. error vs the MEASURED full runs |')
md.push('|---|---|')
for (const m of s2.modelSelection.models) {
  md.push(`| ${m.id} | ${m.meanAbsErrorPctVsMeasured === null ? 'n/a' : m.meanAbsErrorPctVsMeasured + '%'} |`)
}
md.push('')
md.push(`Selected model for the files with no affordable full run: **${s2.modelSelection.selectedModel}** (validated on ${s2.modelSelection.validationFiles.join(', ')}).`)
md.push('')
{
  const withSpread = s2.files.filter((f) => f.naive.repeatRunSpreadPct !== null)
  if (withSpread.length) {
    md.push('The naive measurement is itself noisy, so the naive column is an order-of-magnitude figure, not a precise one: the same full run was executed twice on the same file in the same process and the two measurements differ.')
    md.push('')
    md.push('| file | full naive run #1 | full naive run #2 | spread |')
    md.push('|---|---|---|---|')
    for (const f of withSpread) {
      md.push(`| ${f.id} | ${f.naive.measuredTotalMs.toLocaleString('en-US')} ms | ${f.naive.measuredTotalMsRepeat.toLocaleString('en-US')} ms | ${f.naive.repeatRunSpreadPct}% |`)
    }
    md.push('')
  }
  const extrap = s2.files.filter((f) => f.naive.measuredTotalMs === null && f.naive.ladder)
  if (extrap.length) {
    md.push(
      `For the files with no affordable full run the two extrapolation models disagree, so quote the range, not a single number: ` +
        extrap
          .map(
            (f) =>
              `\`${f.id}\` ${Math.round(Math.min(f.naive.ladderPredictedTotalMs, f.naive.powerLawPredictedTotalMs)).toLocaleString('en-US')}-${Math.round(Math.max(f.naive.ladderPredictedTotalMs, f.naive.powerLawPredictedTotalMs)).toLocaleString('en-US')} ms`,
          )
          .join('; ') +
        '.',
    )
    md.push('')
  }
}
md.push(`A least-squares model (\`msPerCall = a + b*byteOffset\`) was tried first and REJECTED: ${s2.models.rejectedModel.whyRejected}`)
md.push('')
md.push(`A throughput-scaled estimate (\`total = sum(offsets) / throughput\`, throughput from an instrumented stride sample of the boundary list) was tried second and REJECTED too: ${s2.models.rejectedModel.secondRejectedModel.whyRejected}`)
md.push('')
md.push('Per-leaf vs per-segment granularity barely moves the number, because the O(n) prefix decode dominates:')
md.push('')
md.push('| file | segment boundaries | naive total | leaf boundaries | exact work ratio leaf/segment |')
md.push('|---|---|---|---|---|')
for (const f of s2.files) {
  md.push(`| ${f.id} | ${f.boundariesToConvert.toLocaleString('en-US')} | ${f.naive.bestEstimateMs === null ? 'n/a' : f.naive.bestEstimateMs.toLocaleString('en-US') + ' ms'} | ${f.leafBoundariesToConvert.toLocaleString('en-US')} | ${f.naive.leafToSegmentWorkRatio}x |`)
}
md.push('')
md.push(`The bulk table and the streaming merge are both O(n) in the file and both beat the naive approach by orders of magnitude. The streaming merge is the better of the two on checker.ts: ${checkerFile.streamingMerge.totalMs} ms with O(1) extra RAM, versus ${checkerFile.bulkTable.buildMs} ms plus ${checkerFile.bulkTable.tableMb} MB of RAM for the table (plus ${checkerFile.bulkTable.lookupAllBoundariesMs} ms of lookups).`)
md.push('')
md.push('## What the product needs')
md.push('')
md.push('Both rendering strategies need UTF-16 offsets:')
md.push('')
md.push('- **A** - slice the source into segments, one `<span>` per segment: `source.slice(start, end)`.')
md.push('- **B** - one `<pre>`, wrap ranges: `Range.setStart(textNode, offset)` / `Text.splitText(offset)`.')
md.push('')
md.push('Both are UTF-16 indexed, and UTF-16 is exactly what tree-sitter gives us, so **the conversion count is zero**.')
md.push('')
md.push('| file | leaves | segments | segment/leaf | reduction |')
md.push('|---|---|---|---|---|')
for (const f of s3.perFile) {
  md.push(`| ${f.label} | ${f.leaves.toLocaleString('en-US')} | ${f.segments.toLocaleString('en-US')} | ${f.segmentToLeafRatio} | ${f.segmentReductionPct}% |`)
}
md.push('')
md.push(`Historical comparison: \`out/d1g-architecture.json\` reported ${s3.historicalComparison.reportedLeaves.toLocaleString('en-US')} leaves -> ${s3.historicalComparison.reportedSegments.toLocaleString('en-US')} segments on checker.ts (${s3.historicalComparison.reportedReductionPct}% reduction). This run reproduces that.`)
md.push('')
md.push('The leaf-vs-segment gap is small, so converting per-leaf vs per-segment barely matters - but it does not matter AT ALL, because no conversion is needed. The granularity that matters is: **one index table per document, and only if a byte-based source of offsets ever appears.**')
md.push('')
md.push('## Oracle cross-check (TypeScript compiler API)')
md.push('')
md.push(`The oracle is \`${s4.oracle}\`. For each identifier: take the UTF-16 span from TypeScript, find the tree-sitter leaf at the same start offset, compare the end offset and the text.`)
md.push('')
md.push('| file | sample | identifiers checked | matched exactly | match rate | text mismatches |')
md.push('|---|---|---|---|---|---|')
for (const c of s4.checks) {
  md.push(`| ${c.label} | ${c.sample} | ${c.tsIdentifiersChecked} | ${c.matchedExactly} | **${c.matchRatePct}%** | ${c.mismatchCount} |`)
}
md.push('')
md.push('The `last 500` samples matter: they sit past the divergence point in `checker.ts`, so they prove that tree-sitter and TypeScript stay in agreement across a non-ASCII character.')
md.push('')
md.push(s4.methodNote)
md.push('')
md.push('### Whole-file census of the byte-offset hypothesis')
md.push('')
md.push('The "first 500 identifiers" sample is **not** a valid measurement of the damage on `checker.ts`: all 500 identifiers in the sample sit before the single non-ASCII character, so they would render correctly even under the wrong hypothesis. The census below walks **every** identifier in the file.')
md.push('')
md.push('| file | identifiers in file | span identical to UTF-16 | span shifted | rendered WRONG | wrong % | first wrong identifier |')
md.push('|---|---|---|---|---|---|---|')
for (const c of s4.census) {
  md.push(`| ${c.label} | ${c.identifiersInFile.toLocaleString('en-US')} | ${c.identicalSpanCount.toLocaleString('en-US')} | ${c.shiftedSpanCount.toLocaleString('en-US')} | ${c.wrongTextCount.toLocaleString('en-US')} | **${c.wrongTextPct}%** | ${c.firstWrongIdentifierText === null ? 'n/a' : `"${c.firstWrongIdentifierText}" @ UTF-16 index ${c.firstWrongIdentifierStart}`} |`)
}
md.push('')
md.push('## Recommendation')
md.push('')
md.push(`**Use UTF-16 code-unit offsets as the product's internal currency.** tree-sitter already speaks it, the DOM speaks it, and the TypeScript oracle agrees with it 100% with zero conversion.`)
md.push('')
md.push('- **Internal currency:** UTF-16 code-unit offsets, exactly as `node.startIndex` / `node.endIndex` report them.')
md.push('- **Conversion site:** nowhere in the hot path. Per-file overhead of the offset model is **0 ms**; the only cost is the one-time parse.')
md.push('- **If a byte-based binding ever appears** (e.g. native `tree-sitter`, which does report UTF-8 bytes): convert segment boundaries only, in ONE streaming pass over the source - not per node with `TextEncoder`/`TextDecoder`, which is O(n) per call.')
md.push(`- **Cost of that contingency:** bulk table build = ${checkerFile.bulkTable.buildMs} ms and ${checkerFile.bulkTable.tableMb} MB of RAM for the 3.1 MB checker.ts; streaming merge (one pass, no table, O(1) RAM) = ${checkerFile.streamingMerge.totalMs} ms for ${checkerFile.boundariesToConvert.toLocaleString('en-US')} boundary conversions. The naive approach would be ~${checkerFile.naive.naiveOverheadVsStreaming === null ? 'n/a' : checkerFile.naive.naiveOverheadVsStreaming + 'x'} that.`)
md.push('- **Guard:** a unit test that asserts `source.slice(seg.start, seg.end)` reproduces the source for a non-ASCII fixture. It fails loudly if a binding change re-introduces byte offsets.')
md.push('')
md.push('### Failure mode if byte offsets were used as string indices')
md.push('')
md.push(s5.failureModeIfByteOffsetsUsedAsStringIndices.concrete)
md.push('')
md.push('The renderer would not crash - it would silently paint the wrong characters, and any text extracted from a span would be corrupted. On ASCII-only input it would be perfectly correct, which is exactly why the bug survives to production.')
md.push('')
md.push('### Worst case with the recommended model')
md.push('')
md.push('| file | UTF-16 len | offset-model overhead | (contingency) table build | (contingency) streaming merge | (contingency) naive |')
md.push('|---|---|---|---|---|---|')
for (const [label, wc] of Object.entries(s5.worstCase)) {
  md.push(`| ${label} | ${wc.utf16Len.toLocaleString('en-US')} | **${wc.actualCostWithUtf16OffsetsMs} ms** | ${wc.bulkTableBuildMs} ms / ${wc.bulkTableRamMb} MB | ${wc.streamingMergeMs} ms | ${wc.naiveIfItWereNeededMs.toLocaleString('en-US')} ms${wc.naiveTotalIsEstimated ? ' (ladder prediction)' : ' (measured)'} |`)
}
md.push('')
md.push('## Consequence for the shared prototype library')
md.push('')
md.push(s6.note + ' (`' + s6.libFile + '`)')
md.push('')
for (const c of s6.cases) {
  md.push(`| source | UTF-16 len | UTF-8 bytes | lib \`colouredBytePct\` | replicated arithmetic | correct UTF-8 byte coverage | correct UTF-16 unit coverage | error |`)
  md.push('|---|---|---|---|---|---|---|---|')
  md.push(`| ${c.label} | ${c.srcUtf16Len} | ${c.srcUtf8Len} | **${c.libColouredBytePct}%** | ${c.replicatedArithmeticPct}% (matches lib: ${c.replicationMatchesLib}) | ${c.correctColouredUtf8BytePct}% | ${c.correctColouredUtf16UnitPct}% | **${c.errorPctPoints} percentage points** (${c.relativeUnderreportPct}% relative under-report) |`)
}
md.push('')
md.push('The library therefore already assumes a byte-offset coordinate system that this binding does not produce. The fix is to size the coverage array by `source.length` (UTF-16) or to convert the segment offsets to UTF-8 bytes first.')
md.push('')
writeFileSync(path.join(OUT_DIR, 'd3-offsets.md'), md.join('\n'))

/* ------------------------------------------------------------------ *
 * STDOUT SUMMARY
 * ------------------------------------------------------------------ */
const L = []
L.push('D3 - THE OFFSET MODEL  (web-tree-sitter ' + report.meta.webTreeSitter + ', ts ' + report.meta.typescript + ')')
L.push('')
L.push('HEADLINE: web-tree-sitter reports UTF-16 CODE-UNIT offsets, not UTF-8 byte offsets.')
L.push('  round-trip src.slice(node.startIndex,node.endIndex) === node.text:')
for (const r of s1.roundTrip) {
  L.push('    ' + String(r.leaves).padStart(7) + ' leaves  ' + String(r.mismatches).padStart(3) + ' mismatches  ' + r.label)
}
L.push('  construct check (tree-sitter span vs UTF-16 / vs UTF-8 bytes):')
for (const c of s1.constructs) {
  L.push('    ' + c.label.padEnd(48) + ' utf16=' + String(c.treeSitterMatchesUtf16).padEnd(5) + ' utf8bytes=' + c.treeSitterMatchesUtf8Bytes)
}
L.push('  column semantics: ' + s1.columns.map((c) => c.label.split(' ')[0] + '=' + (c.columnIsUtf16 ? 'utf16' : 'BYTES')).join(', '))
L.push('')
L.push('ORACLE (TypeScript compiler API, UTF-16 positions):')
for (const c of s4.checks) {
  L.push('    ' + String(c.matchRatePct).padStart(7) + '%  ' + c.sample.padEnd(11) + ' ' + c.label)
}
L.push('  byte-offset hypothesis, WHOLE-FILE census (every identifier):')
for (const c of s4.census) {
  L.push('    ' + String(c.wrongTextPct).padStart(7) + '%  ' + String(c.wrongTextCount).padStart(7) + '/' + String(c.identifiersInFile).padStart(7) + ' wrong  ' + c.label)
}
L.push('')
L.push('LEAVES vs SEGMENTS:')
for (const f of s3.perFile) {
  L.push('    ' + String(f.leaves).padStart(7) + ' leaves -> ' + String(f.segments).padStart(7) + ' segments  (-' + f.segmentReductionPct + '%)  ' + f.label)
}
L.push('    historical d1g: 353418 -> 328407 (-' + s3.historicalComparison.reportedReductionPct + '%)')
L.push('')
L.push('CONVERSION COST (contingency only - product needs ZERO conversions):')
for (const f of s2.files) {
  L.push('    ' + f.label.padEnd(38) + ' table=' + String(f.bulkTable.buildMs).padStart(8) + 'ms  stream=' + String(f.streamingMerge.totalMs).padStart(8) + 'ms  naive=' + String(f.naive.bestEstimateMs === null ? 'n/a' : Math.round(f.naive.bestEstimateMs)).padStart(10) + 'ms' + (f.naive.bestEstimateIsMeasured ? ' (measured)' : ' (' + f.naive.selectedModel + ' prediction)'))
}
L.push('')
L.push('RECOMMENDATION: UTF-16 code-unit offsets as internal currency.')
L.push('  - tree-sitter already reports them; DOM needs them; TS oracle agrees 100% with zero conversion.')
L.push('  - per-file offset overhead: 0 ms (no conversion at all).')
L.push('  - if a byte-offset binding ever appears: ONE streaming pass per document, convert segment boundaries only.')
L.push('    checker.ts: table build ' + checkerFile.bulkTable.buildMs + ' ms / ' + checkerFile.bulkTable.tableMb + ' MB; streaming merge ' + checkerFile.streamingMerge.totalMs + ' ms; naive ~' + Math.round(checkerFile.naive.bestEstimateMs) + ' ms (' + (checkerFile.naive.bestEstimateIsMeasured ? 'measured' : checkerFile.naive.selectedModel + ' prediction') + '; ladder validated against MEASURED full runs on program.ts (linear ' + (s2.models.validationErrorPct ?? 'n/a') + '% / power-law ' + (s2.models.validationErrorPctPowerLaw ?? 'n/a') + '% error) and the synthetic 10,000-line file (linear ' + (s2.models.validationErrorPctSynth10k ?? 'n/a') + '% / power-law ' + (s2.models.validationErrorPctPowerLawSynth10k ?? 'n/a') + '% error)).')
L.push('  - failure mode if byte offsets used as string indices: silent mis-colouring of every span after the')
L.push('    first non-ASCII char (' + checkerCensus.wrongTextPct + '% of identifiers wrong on checker.ts; the')
L.push('    "first 500 identifiers" sample hides this because all 500 sit before the divergence point).')
L.push('')
L.push('SHARED LIB CONSEQUENCE (lib/markdown.mjs byte-coverage metric):')
for (const c of s6.cases) {
  L.push('    lib colouredBytePct = ' + c.libColouredBytePct + '% vs correct UTF-8 byte coverage ' + c.correctColouredUtf8BytePct + '% (' + c.errorPctPoints + ' pp error; arithmetic replicated: ' + c.replicatedArithmeticPct + '%)')
}
L.push('')
L.push('Wrote out/d3-offsets.json and out/d3-offsets.md')
console.log(L.join('\n'))
