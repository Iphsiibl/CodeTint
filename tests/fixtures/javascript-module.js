/**
 * The JavaScript fixture.
 *
 * One realistic JavaScript module, written once and reused: every test in
 * `tests/javascript.test.ts` analyses the fixture rather than a snippet, so the
 * roles, the outline and the findings are all pinned against one piece of code.
 * The browser test pastes a smaller snippet of its own, because it only needs a
 * few roles to prove the page works.
 *
 * It is written in the style of the corpus the coverage figure was measured
 * on: two-space indentation, one blank line between declarations, a doc
 * comment above the exported function.
 *
 * `format` is both DEFINED and CALLED here, so a test can see the same name
 * carrying two different roles.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const DEFAULT_LIMIT = 1024

export function format(text, limit = DEFAULT_LIMIT) {
  const count = text.length
  if (count > limit) {
    throw new RangeError(`source is larger than ${limit} characters`)
  }
  return text.trim()
}

export function load(dir, name, limit = DEFAULT_LIMIT) {
  const path = join(dir, name)
  const text = readFileSync(path, 'utf8')
  return format(text, limit)
}

export class Cache {
  #entries = new Map()
  enabled = true

  get(key) {
    if (!this.#entries.has(key)) {
      this.#entries.set(key, null)
    }
    return this.#entries.get(key)
  }
}

export { DEFAULT_LIMIT }
