/**
 * Finding real TypeScript files to measure against.
 *
 * The corpus is the TypeScript compiler's own source, checked into the
 * prototypes. It is not part of the repository (it is large), so every check
 * that uses it skips when it is absent.
 */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const CORPUS_ROOT = resolve('prototypes/corpus/ts/TypeScript-5.9.2/src')

/**
 * How many real files a check reads, and how big they may be.
 *
 * The prototypes read 93 files. A unit test reads a smaller slice so it
 * finishes in seconds, but it must read REAL files - a fixture written by the
 * same author as the mapping cannot catch a mapping that is wrong in general.
 */
export const FILE_LIMIT = 40
export const MIN_BYTES = 4_000
export const MAX_BYTES = 60_000

export function findTypeScriptFiles(root: string, limit: number): string[] {
  if (!existsSync(root)) return []
  const found: string[] = []
  const walk = (directory: string): void => {
    if (found.length >= limit) return
    for (const entry of readdirSync(directory)) {
      if (found.length >= limit) return
      const path = join(directory, entry)
      if (statSync(path).isDirectory()) {
        walk(path)
        continue
      }
      if (!path.endsWith('.ts') || path.endsWith('.d.ts')) continue
      const { size } = statSync(path)
      if (size < MIN_BYTES || size > MAX_BYTES) continue
      found.push(path)
    }
  }
  walk(root)
  return found.sort()
}
