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

/** Which files to take. */
type FileChoice = {
  /** How many files to take, when there is a limit. */
  limit?: number
  /** The bounds a file's size must be within, when there are any. */
  bytes?: { min: number; max: number }
}

/** Walk a root and take the files the choice allows. */
function walk(root: string, choice: FileChoice): string[] {
  if (!existsSync(root)) return []
  const found: string[] = []
  const walkDirectory = (directory: string): void => {
    for (const entry of readdirSync(directory)) {
      if (choice.limit !== undefined && found.length >= choice.limit) return
      const path = join(directory, entry)
      if (statSync(path).isDirectory()) {
        walkDirectory(path)
        continue
      }
      if (!path.endsWith('.ts') || path.endsWith('.d.ts')) continue
      if (choice.bytes !== undefined) {
        const { size } = statSync(path)
        if (size < choice.bytes.min || size > choice.bytes.max) continue
      }
      found.push(path)
    }
  }
  walkDirectory(root)
  return found.sort()
}

/**
 * A representative sample of real files.
 *
 * The size bounds keep the sample representative: a corpus of files that are
 * all enormous would not be the corpus.
 */
export function findTypeScriptFiles(root: string, limit: number): string[] {
  return walk(root, { limit, bytes: { min: MIN_BYTES, max: MAX_BYTES } })
}

/**
 * Every real TypeScript file under a root, with no limit and no size bounds.
 *
 * A check that measures a RATE needs the whole corpus: a sample says how the
 * sample is made up, not how the corpus is. The size bounds would bias a rate.
 */
export function findAllTypeScriptFiles(root: string): string[] {
  return walk(root, {})
}
