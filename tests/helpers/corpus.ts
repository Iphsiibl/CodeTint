/**
 * Finding real source files to measure against.
 *
 * The corpus is the TypeScript compiler's own source, a React codebase and
 * two Node projects, checked into the prototypes. It is not part of the
 * repository (it is large), so every check that uses it skips when it is
 * absent.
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
  /** The extension the file must end with. */
  extension?: '.ts' | '.tsx' | '.js'
  /** How many files to take, when there is a limit. */
  limit?: number
  /** The bounds a file's size must be within, when there are any. */
  bytes?: { min: number; max: number }
}

/** Walk a root and take the files the choice allows. */
function walk(root: string, choice: FileChoice): string[] {
  if (!existsSync(root)) return []
  const extension = choice.extension ?? '.ts'
  const found: string[] = []
  const walkDirectory = (directory: string): void => {
    for (const entry of readdirSync(directory)) {
      if (choice.limit !== undefined && found.length >= choice.limit) return
      const path = join(directory, entry)
      if (statSync(path).isDirectory()) {
        walkDirectory(path)
        continue
      }
      if (!path.endsWith(extension)) continue
      // A declaration file is not a file to analyse: its `declare` blocks
      // would add only types to a corpus that measures behaviour.
      if (extension === '.ts' && path.endsWith('.d.ts')) continue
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
 * The root of the TSX corpus: TanStack Query's packages, in the prototypes.
 *
 * The folder is named after the project rather than the language; what it
 * holds is React components and their tests, which is the JSX this language
 * has to read.
 */
export const TSX_CORPUS_ROOT = resolve('prototypes/corpus/tsx/query-main/packages')

/** A representative sample of real TSX files. */
export function findTsxFiles(root: string, limit: number): string[] {
  return walk(root, { extension: '.tsx', limit, bytes: { min: MIN_BYTES, max: MAX_BYTES } })
}

/**
 * The root of the JavaScript corpus: real Node projects, in the prototypes.
 *
 * They are named after the project rather than the language, for the same
 * reason the TSX corpus is: what matters is that they are real JavaScript
 * with real modules, classes and mixins in them.
 */
export const JS_CORPUS_ROOT = resolve('prototypes/corpus/js')

/** A representative sample of real JavaScript files. */
export function findJavaScriptFiles(root: string, limit: number): string[] {
  return walk(root, { extension: '.js', limit, bytes: { min: MIN_BYTES, max: MAX_BYTES } })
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
