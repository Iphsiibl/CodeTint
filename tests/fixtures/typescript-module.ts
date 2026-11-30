/**
 * The fixtures.
 *
 * One realistic TypeScript module, written once and reused: it is what the
 * unit tests analyse and what the end-to-end test pastes in. A fixture the
 * browser test and the unit tests share is one definition of what the tool is
 * expected to do.
 *
 * It is written in the style of the corpus the coverage figure was measured
 * on: two-space indentation, one blank line between declarations, a doc
 * comment above the exported type.
 *
 * `readSource` is both DEFINED and CALLED here, so a test can see the same
 * name carrying two different roles.
 */
export const TYPESCRIPT_MODULE = `import { readFile } from 'node:fs/promises'
import { parse } from 'acorn'

/** A source file that has been read into memory. */
export type SourceFile = {
  path: string
  text: string
  bytes: number
}

export type ParseResult = {
  ok: boolean
  error?: string
}

const DEFAULT_LIMIT = 1024

export async function readSource(path: string, limit = DEFAULT_LIMIT): Promise<SourceFile> {
  const text = await readFile(path, 'utf8')
  if (text.length > limit) {
    throw new RangeError(\`source is larger than \${limit} characters\`)
  }
  return { path, text, bytes: Buffer.byteLength(text, 'utf8') }
}

export function parseSource(file: SourceFile): ParseResult {
  try {
    parse(file.text, { ecmaVersion: 2022, sourceType: 'module' })
    return { ok: true }
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
}

export async function readAll(paths: string[]): Promise<SourceFile[]> {
  const files: SourceFile[] = []
  for (const path of paths) {
    files.push(await readSource(path))
  }
  return files
}
`

/**
 * A module with CJK text and an emoji, used to prove that the offsets are the
 * same coordinate system on both sides of the analysis.
 */
export const NON_ASCII_MODULE = `const 名前 = '你好' // 中文注释 😀
function greet(who: string) {
  return \`你好，\${who}！\`
}
`
