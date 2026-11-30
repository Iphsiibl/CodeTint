/**
 * The line index.
 *
 * Every outline entry carries the line it sits on and the number of lines it
 * spans, so the outline needs a line number for every entry it holds. The
 * obvious way to get one - slice the source up to the offset and count the
 * line feeds - is a scan per lookup, and the outline holds one lookup per
 * entry. A file with a thousand entries pays a thousand scans over the whole
 * prefix of the source. That is the quadratic behaviour the prototype
 * measured: 65 ms for a thousand lines, 10.4 s for fifty-four thousand.
 *
 * The index is built once per file, in one pass over the source, and every
 * lookup after that is a binary search over the line starts. Building it
 * costs one pass over the source; a thousand lookups cost a thousand times
 * the log of the line count.
 *
 * The numbering is the one a reader would use: the first line of the source
 * is line 1, and a line ends at a line feed. A line feed is the end of the
 * line it terminates, so the last character of a line is on that line.
 */

/** The line starts of a source, and the lookups over them. */
export type LineIndex = {
  /** The 1-based number of the line an offset falls on. */
  lineAt(offset: number): number
  /** How many lines the source has. */
  lineCount(): number
  /** The offset a line starts at. */
  lineStart(line: number): number
  /**
   * How many characters a line holds.
   *
   * The line terminator is not part of the line, and a carriage return before
   * a line feed belongs to the terminator rather than to the line: a line
   * read from a file and a line read from a string are the same line.
   */
  lineLength(line: number): number
}

/** The character code of a line feed. */
const LINE_FEED = 10

/** The character code of a carriage return. */
const CARRIAGE_RETURN = 13

/**
 * Build the index for a source.
 *
 * One pass over the source, recording where each line starts and how long it
 * is. Every lookup after that is a binary search.
 */
export function buildLineIndex(source: string): LineIndex {
  const starts: number[] = [0]
  const lengths: number[] = []
  let start = 0
  for (let offset = 0; offset < source.length; offset += 1) {
    if (source.charCodeAt(offset) !== LINE_FEED) continue
    let end = offset
    if (end > start && source.charCodeAt(end - 1) === CARRIAGE_RETURN) end -= 1
    lengths.push(end - start)
    start = offset + 1
    starts.push(start)
  }
  lengths.push(source.length - start)
  const lineCount = starts.length

  /**
   * The last line that starts at or before the offset.
   *
   * Binary search: the line starts are sorted, so the answer is the last
   * start that does not pass the offset.
   */
  const indexOf = (offset: number): number => {
    let low = 0
    let high = lineCount - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (starts[middle]! <= offset) low = middle
      else high = middle - 1
    }
    return low
  }

  return {
    lineAt: (offset: number) => indexOf(offset) + 1,
    lineCount: () => lineCount,
    lineStart: (line: number) => starts[line - 1]!,
    lineLength: (line: number) => lengths[line - 1]!,
  }
}
