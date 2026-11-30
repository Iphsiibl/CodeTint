import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = join(__dirname, '..')
const coreDir = join(repoRoot, 'src', 'core')

function filesIn(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      found.push(...filesIn(full))
    } else if (entry.endsWith('.ts')) {
      found.push(full)
    }
  }
  return found
}

const coreFiles = filesIn(coreDir)

describe('the analysis core', () => {
  it('has files to check', () => {
    expect(coreFiles.length).toBeGreaterThan(0)
  })

  it('does not import the palette or the message catalogue', () => {
    for (const file of coreFiles) {
      const source = readFileSync(file, 'utf8')
      expect(source, relative(repoRoot, file)).not.toMatch(/from ['"]\.\.\/palette/)
      expect(source, relative(repoRoot, file)).not.toMatch(/from ['"]\.\.\/i18n/)
    }
  })

  it('does not touch the browser', () => {
    for (const file of coreFiles) {
      const source = readFileSync(file, 'utf8')
      expect(source, relative(repoRoot, file)).not.toMatch(/\bdocument\b/)
      expect(source, relative(repoRoot, file)).not.toMatch(/\bwindow\b/)
      expect(source, relative(repoRoot, file)).not.toMatch(/\blocation\b/)
    }
  })

  it('reaches the network only from the loader', () => {
    // The loader is the one part of the core that fetches: it pulls the
    // grammar's wasm and its query files. Everything else works on text that
    // has already arrived.
    for (const file of coreFiles) {
      if (file.endsWith(join('core', 'loader.ts'))) continue
      const source = readFileSync(file, 'utf8')
      expect(source, relative(repoRoot, file)).not.toMatch(/\bfetch\s*\(/)
      expect(source, relative(repoRoot, file)).not.toMatch(/\bXMLHttpRequest\b/)
    }
  })

  it('numbers lines in the line index, and nowhere else', () => {
    // Splitting a source into lines is the index's job. Splitting it
    // anywhere else means a scan of the source per lookup, which is the
    // quadratic behaviour the outline must not have.
    for (const file of coreFiles) {
      if (file.endsWith(join('core', 'lineIndex.ts'))) continue
      const source = readFileSync(file, 'utf8')
      const name = relative(repoRoot, file)
      expect(source, name).not.toMatch(/split\(\s*['"`]\\n['"`]/)
      expect(source, name).not.toMatch(/split\(\s*['"`]\\r\\n['"`]/)
    }
  })

  it('scans the source once when it indexes the lines', () => {
    // The index walks the source once, and answers every later question by
    // looking in what it kept. Slicing the source from its start, or scanning
    // back from an offset for the line break before it, is the per-lookup
    // scan of the prefix that the index exists to avoid.
    const source = readFileSync(join(coreDir, 'lineIndex.ts'), 'utf8')
    expect(source).not.toMatch(/slice\(\s*0\s*,/)
    expect(source).not.toMatch(/lastIndexOf\(/)
  })
})
