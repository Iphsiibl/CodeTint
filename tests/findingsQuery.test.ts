import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FINDING_CAPTURES, findingCaptureFor } from '../src/core/findings'
import { captureNames } from './helpers/queryCaptures'

const AUTHORED_QUERIES = [
  join(__dirname, '..', 'src', 'core', 'queries', 'authored', 'typescript-findings.scm'),
  join(__dirname, '..', 'src', 'core', 'queries', 'authored', 'javascript-findings.scm'),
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
