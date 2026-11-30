import { existsSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ASSETS } from '../config/assets'

/**
 * The asset map is the one place that says what the site ships.
 *
 * The build and the tests both read it, so they can never disagree about the
 * assets. But a query file that is not in the map is not shipped: the loader
 * asks for it, gets a 404, and the language simply has no rules. Nothing
 * fails, and the feature is quietly missing. This test is the guard against
 * that.
 */

const repoRoot = join(__dirname, '..')
const authoredDir = join(repoRoot, 'src', 'core', 'queries', 'authored')

/** The map's file paths, as the repo writes them: forward slashes. */
const mappedFiles = Object.values(ASSETS).map((file) => file.split(sep).join('/'))

describe('the asset map', () => {
  it('ships every authored query file', () => {
    const authored = readdirSync(authoredDir).filter((name) => name.endsWith('.scm'))
    expect(authored.length).toBeGreaterThan(0)

    for (const name of authored) {
      const path = `src/core/queries/authored/${name}`
      expect(mappedFiles, path).toContain(path)
    }
  })

  it('points at files that exist', () => {
    for (const [served, file] of Object.entries(ASSETS)) {
      expect(existsSync(join(repoRoot, file)), `${served} -> ${relative(repoRoot, file)}`).toBe(
        true,
      )
    }
  })
})
