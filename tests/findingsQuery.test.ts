import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FINDING_CAPTURES, findingCaptureFor } from '../src/core/findings'
import { captureNames } from './helpers/queryCaptures'

const AUTHORED_QUERIES = [
  join(__dirname, '..', 'src', 'core', 'queries', 'authored', 'typescript-findings.scm'),
  join(__dirname, '..', 'src', 'core', 'queries', 'authored', 'javascript-findings.scm'),
]

/**
 * The findings stack of a language that has fewer rules.
 *
 * Python has five of the nine rules. Four of the others name a construct
 * Python does not have - a `var`, a `catch`, a `console` and a loose
 * equality - so their captures are not in the file at all: a rule about a
 * construct that is not there can never fire.
 *
 * CSS has two of them: the long line and the TODO marker. The other seven
 * name constructs a stylesheet does not have, so only the comment - where a
 * marker is left - is in the file.
 */
const SUBSET_QUERIES = [
  {
    path: join(__dirname, '..', 'src', 'core', 'queries', 'authored', 'python-findings.scm'),
    captures: ['control', 'function', 'else-branch', 'comment', 'parameter', 'parameters'],
  },
  {
    path: join(__dirname, '..', 'src', 'core', 'queries', 'authored', 'css-findings.scm'),
    captures: ['comment'],
  },
]

describe.each(AUTHORED_QUERIES)('the authored findings query file %s', (path) => {
  it('uses only capture names the finding rules know', () => {
    // The query file chooses the capture name; the rules decide what that name
    // means. A name in one file that the other does not know is a capture the
    // rules ignore, and the two drift apart silently.
    const source = readFileSync(path, 'utf8')
    const names = captureNames(source)
    expect(names.length).toBeGreaterThan(0)

    const unmapped = names.filter((name) => findingCaptureFor(name) === null)
    expect(unmapped).toEqual([])
  })

  it('captures every construct the rules read', () => {
    // A construct the rules read but the query file does not write is a rule
    // that never fires, and nothing else would say so.
    const source = readFileSync(path, 'utf8')
    const names = captureNames(source)
    const missing = FINDING_CAPTURES.filter((capture) => !names.includes(`finding.${capture}`))
    expect(missing).toEqual([])
  })

  it('does not borrow a capture name from another stack', () => {
    // The three stacks are compiled apart. A capture that belongs to the tint
    // or the outline rules would mean the stacks had been merged after all.
    const source = readFileSync(path, 'utf8')
    const others = captureNames(source).filter((name) => !name.startsWith('finding.'))
    expect(others).toEqual([])
  })
})

describe.each(SUBSET_QUERIES)('the authored findings query file %s', ({ path, captures }) => {
  it('uses only capture names the finding rules know', () => {
    const source = readFileSync(path, 'utf8')
    const names = captureNames(source)
    expect(names.length).toBeGreaterThan(0)

    const unmapped = names.filter((name) => findingCaptureFor(name) === null)
    expect(unmapped).toEqual([])
  })

  it('captures exactly the constructs the language has', () => {
    // A capture that is there but that no rule reads is a rule that does not
    // do what it says, and a rule that is missing is a rule that never fires.
    const source = readFileSync(path, 'utf8')
    const names = captureNames(source)
      .filter((name) => name.startsWith('finding.'))
      .map((name) => name.slice('finding.'.length))
      .sort()

    expect(names).toEqual([...captures].sort())
  })

  it('does not borrow a capture name from another stack', () => {
    const source = readFileSync(path, 'utf8')
    const others = captureNames(source).filter((name) => !name.startsWith('finding.'))
    expect(others).toEqual([])
  })
})
