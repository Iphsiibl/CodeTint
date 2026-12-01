/**
 * The coarse lexer.
 *
 * One deterministic pass over the Source, and every code unit belongs to
 * exactly one token. It knows how to find the things a language-agnostic
 * reader can see without a grammar: words, numbers, quoted strings, comments,
 * operators, punctuation and whitespace. It does not try to understand them,
 * and it never throws: an unterminated string is a string that runs to the end
 * of its line, an unterminated comment is a comment that runs to the end of the
 * file.
 *
 * This is what the fallback tint and language detection both read, so the two
 * agree on what a token is.
 */

export type CoarseTokenKind =
  'word' | 'number' | 'string' | 'comment' | 'operator' | 'punctuation' | 'whitespace' | 'other'

export type CoarseToken = {
  kind: CoarseTokenKind
  /** Start offset in UTF-16 code units. */
  start: number
  /** End offset in UTF-16 code units, exclusive. */
  end: number
}

/** Every token in the Source, in order, covering it exactly. */
export function scanTokens(source: string): CoarseToken[] {
  const tokens: CoarseToken[] = []
  const length = source.length
  let index = 0

  while (index < length) {
    const code = source.charCodeAt(index)
    const next = index + 1 < length ? source.charCodeAt(index + 1) : -1

    if (isWhitespace(code)) {
      const start = index
      index += 1
      while (index < length && isWhitespace(source.charCodeAt(index))) index += 1
      tokens.push({ kind: 'whitespace', start, end: index })
      continue
    }

    if (code === SLASH && next === SLASH) {
      const start = index
      index += 2
      while (index < length && !isLineBreak(source.charCodeAt(index))) index += 1
      tokens.push({ kind: 'comment', start, end: index })
      continue
    }

    if (code === SLASH && next === STAR) {
      const start = index
      index += 2
      while (index < length) {
        if (source.charCodeAt(index) === STAR && index + 1 < length) {
          if (source.charCodeAt(index + 1) === SLASH) {
            index += 2
            break
          }
        }
        index += 1
      }
      tokens.push({ kind: 'comment', start, end: index })
      continue
    }

    if (code === SINGLE_QUOTE || code === DOUBLE_QUOTE) {
      const start = index
      index = scanQuoted(source, index, code, false)
      tokens.push({ kind: 'string', start, end: index })
      continue
    }

    if (code === BACKTICK) {
      const start = index
      index = scanQuoted(source, index, code, true)
      tokens.push({ kind: 'string', start, end: index })
      continue
    }

    if (isDigit(code)) {
      const start = index
      index = scanNumber(source, index)
      tokens.push({ kind: 'number', start, end: index })
      continue
    }

    if (isWordStart(code)) {
      const start = index
      index += 1
      while (index < length && isWordPart(source.charCodeAt(index))) index += 1
      tokens.push({ kind: 'word', start, end: index })
      continue
    }

    if (isOperatorChar(code)) {
      const start = index
      index += 1
      while (index < length && isOperatorChar(source.charCodeAt(index))) index += 1
      tokens.push({ kind: 'operator', start, end: index })
      continue
    }

    if (isPunctuation(code)) {
      tokens.push({ kind: 'punctuation', start: index, end: index + 1 })
      index += 1
      continue
    }

    // Anything else - a control character, a non-ASCII symbol - is one token
    // so that the scan always advances and the tokens always tile.
    tokens.push({ kind: 'other', start: index, end: index + 1 })
    index += 1
  }

  return tokens
}

const SLASH = 0x2f
const STAR = 0x2a
const SINGLE_QUOTE = 0x27
const DOUBLE_QUOTE = 0x22
const BACKTICK = 0x60
const BACKSLASH = 0x5c
const LINE_FEED = 0x0a
const CARRIAGE_RETURN = 0x0d

function isLineBreak(code: number): boolean {
  return code === LINE_FEED || code === CARRIAGE_RETURN
}

function isWhitespace(code: number): boolean {
  return (
    code === 0x20 ||
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0b ||
    code === 0x0c ||
    code === 0x0d ||
    code === 0xa0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000 ||
    code === 0xfeff
  )
}

function isDigit(code: number): boolean {
  return code >= 0x30 && code <= 0x39
}

function isWordStart(code: number): boolean {
  return (
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    code === 0x5f ||
    code === 0x24 ||
    code >= 0x80
  )
}

function isWordPart(code: number): boolean {
  return isWordStart(code) || isDigit(code)
}

function isOperatorChar(code: number): boolean {
  return (
    code === 0x2b || // +
    code === 0x2d || // -
    code === 0x2a || // *
    code === 0x2f || // /
    code === 0x25 || // %
    code === 0x3d || // =
    code === 0x21 || // !
    code === 0x3c || // <
    code === 0x3e || // >
    code === 0x26 || // &
    code === 0x7c || // |
    code === 0x5e || // ^
    code === 0x7e || // ~
    code === 0x3f // ?
  )
}

function isPunctuation(code: number): boolean {
  return (
    code === 0x7b || // {
    code === 0x7d || // }
    code === 0x5b || // [
    code === 0x5d || // ]
    code === 0x28 || // (
    code === 0x29 || // )
    code === 0x3b || // ;
    code === 0x2c || // ,
    code === 0x2e || // .
    code === 0x3a || // :
    code === 0x40 || // @
    code === 0x23 // #
  )
}

/**
 * Scan a quoted string starting at the opening quote.
 *
 * An escaped character is two code units. A single- or double-quoted string
 * ends at its quote or, when it has no closing quote, at the end of its line;
 * a template literal may run across lines and ends at its backtick or at the
 * end of the file.
 */
function scanQuoted(source: string, start: number, quote: number, multiline: boolean): number {
  const length = source.length
  let index = start + 1
  while (index < length) {
    const code = source.charCodeAt(index)
    if (code === BACKSLASH) {
      index = Math.min(length, index + 2)
      continue
    }
    if (code === quote) return index + 1
    if (!multiline && isLineBreak(code)) return index
    index += 1
  }
  return length
}

/** Scan a number: digits, a fraction, an exponent and a base prefix or suffix. */
function scanNumber(source: string, start: number): number {
  const length = source.length
  let index = start + 1
  while (index < length) {
    const code = source.charCodeAt(index)
    const previous = source.charCodeAt(index - 1)
    if (isDigit(code) || isWordPart(code) || code === 0x2e || code === 0x5f) {
      index += 1
      continue
    }
    if ((code === 0x2b || code === 0x2d) && (previous === 0x65 || previous === 0x45)) {
      index += 1
      continue
    }
    break
  }
  return index
}
