import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ruleFor } from '../src/core/roles'
import { captureNames } from './helpers/queryCaptures'

const AUTHORED_DIR = join(__dirname, '..', 'src', 'core', 'queries', 'authored')

/**
 * The authored TINT query files.
 *
 * The outline and finding files use their own capture vocabulary, and are
 * checked by the tests that read the outline and the findings.
 */
const AUTHORED_QUERIES = [
  'typescript.scm',
  'jsx.scm',
  'javascript.scm',
  'json.scm',
  'python.scm',
  'css.scm',
]

describe.each(AUTHORED_QUERIES)('the authored query file %s', (file) => {
  const path = join(AUTHORED_DIR, file)

  it('uses only capture names the role table knows', () => {
    // The query file chooses the capture name; the role table decides what
    // that name means. If a name in one file has no rule in the other, the
    // capture falls back to `unknown` and the two drift apart silently.
    const source = readFileSync(path, 'utf8')
    const names = captureNames(source)
    expect(names.length).toBeGreaterThan(0)

    const unmapped = names.filter((name) => ruleFor(name) === null)
    expect(unmapped).toEqual([])
  })

  it('does not use a capture name the role table ignores', () => {
    // A capture whose name starts with an underscore is a helper anchor: it
    // marks a region rather than colouring it.
    const source = readFileSync(path, 'utf8')
    const helpers = captureNames(source).filter((name) => name.startsWith('_'))
    expect(helpers).toEqual([])
  })
})
