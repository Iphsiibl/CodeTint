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
})
