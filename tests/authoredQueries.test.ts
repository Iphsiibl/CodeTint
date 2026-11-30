import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ruleFor } from '../src/core/roles'

const AUTHORED_QUERY = join(__dirname, '..', 'src', 'core', 'queries', 'authored', 'typescript.scm')

/** Every capture name the authored query file uses. */
function captureNames(source: string): string[] {
  const names = new Set<string>()
  for (const match of source.matchAll(/@([A-Za-z_][\w.]*)/g)) {
    const name = match[1]
    if (name) names.add(name)
  }
  return [...names].sort()
}

describe('the authored query file', () => {
  it('uses only capture names the role table knows', () => {
    // The query file chooses the capture name; the role table decides what
    // that name means. If a name in one file has no rule in the other, the
    // capture falls back to `unknown` and the two drift apart silently.
    const source = readFileSync(AUTHORED_QUERY, 'utf8')
    const names = captureNames(source)
    expect(names.length).toBeGreaterThan(0)

    const unmapped = names.filter((name) => ruleFor(name) === null)
    expect(unmapped).toEqual([])
  })

  it('does not use a capture name the role table ignores', () => {
    // A capture whose name starts with an underscore is a helper anchor: it
    // marks a region rather than colouring it.
    const source = readFileSync(AUTHORED_QUERY, 'utf8')
    const helpers = captureNames(source).filter((name) => name.startsWith('_'))
    expect(helpers).toEqual([])
  })
})
