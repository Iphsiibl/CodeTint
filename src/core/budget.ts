/**
 * The size budget.
 *
 * The evidence report measured what a large paste costs: 508 ms of tinting
 * and 491 ms of formatting at 10,000 lines, plus a second parse after the
 * formatting. The budget below is the point where the tool stops doing the
 * second half of that work rather than making the reader wait for it.
 *
 * A byte limit sits beside the line limit because a minified file can be a
 * megabyte on one line. Both are documented in `docs/plans/0011-degradation.md`.
 */
import { buildLineIndex } from './lineIndex'

/** The size past which formatting is skipped and findings are limited. */
export type SizeBudget = {
  /** The Source's size in UTF-8 bytes. */
  maxBytes: number
  /** The number of lines in the Source. */
  maxLines: number
  /** The number of findings the analysis returns. */
  maxFindings: number
}

/**
 * The documented budget.
 *
 * 10,000 lines is where the measured tint reaches half a second and the
 * measured format reaches half a second again. 1,000,000 bytes is about 2.3×
 * the bytes of the measured 10,000-line sample, so a minified paste meets a
 * limit before its line count can hide its size. 500 findings is 39× the
 * measured mean of 12.84 per file and bounds the list without touching the
 * median file, which has one.
 */
export const DEFAULT_SIZE_BUDGET: SizeBudget = {
  maxBytes: 1_000_000,
  maxLines: 10_000,
  maxFindings: 500,
}

/**
 * The Source's size in UTF-8 bytes.
 *
 * One pass over the UTF-16 code units, using the same width rules as
 * `utf8ByteOffsets`, but without allocating the offset table: the budget only
 * needs the total.
 */
export function utf8Size(source: string): number {
  let bytes = 0
  for (let index = 0; index < source.length; index += 1) {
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
      bytes += 4
      index += 1
    } else {
      bytes += 3
    }
  }
  return bytes
}

/** The decision the budget made, and the words that explain it. */
export type BudgetVerdict = {
  /** True when either limit is passed. */
  over: boolean
  /** The source's size in UTF-8 bytes. */
  bytes: number
  /** The source's line count. */
  lines: number
  maxBytes: number
  maxLines: number
  /** The diagnostic detail: the measured size and the limits it met. */
  detail: string
}

/**
 * Decide whether a measured source is over budget.
 *
 * This is the single place the size decision is made: the analysis, the
 * formatter and the interface all read this verdict instead of recomputing
 * bytes, lines or a threshold of their own.
 */
export function budgetVerdict(
  bytes: number,
  lines: number,
  budget: SizeBudget = DEFAULT_SIZE_BUDGET,
): BudgetVerdict {
  return {
    over: bytes > budget.maxBytes || lines > budget.maxLines,
    bytes,
    lines,
    maxBytes: budget.maxBytes,
    maxLines: budget.maxLines,
    detail: `${lines} lines, ${bytes} bytes`,
  }
}

/** Measure a source and decide whether it is over budget. */
export function evaluateBudget(
  source: string,
  budget: SizeBudget = DEFAULT_SIZE_BUDGET,
): BudgetVerdict {
  return budgetVerdict(utf8Size(source), buildLineIndex(source).lineCount(), budget)
}
