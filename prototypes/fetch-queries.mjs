#!/usr/bin/env node
/**
 * Fetcher for candidate community query sets.
 * nvim-treesitter (MIT) and Helix (MPL-2.0) both use an `; inherits: a,b` directive,
 * so raw files are useless until inheritance is resolved. This pulls the whole
 * relevant subset into prototypes/queries/<set>/<lang>.<file>.scm and records
 * the inheritance edges we saw.
 */
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'

const OUT = path.resolve('queries')
mkdirSync(OUT, { recursive: true })

const SETS = {
  helix: {
    root: 'https://raw.githubusercontent.com/helix-editor/helix/master/runtime/queries',
    files: [
      'ecma/highlights.scm', 'ecma/locals.scm', 'ecma/tags.scm', 'ecma/_typescript.scm', 'ecma/_jsx.scm',
      'typescript/highlights.scm', 'typescript/locals.scm', 'typescript/tags.scm',
      'tsx/highlights.scm', 'tsx/locals.scm', 'tsx/tags.scm',
      'javascript/highlights.scm', 'javascript/locals.scm', 'javascript/tags.scm',
      'json/highlights.scm', 'json/locals.scm',
      'python/highlights.scm', 'python/locals.scm',
      'css/highlights.scm', 'css/locals.scm',
      'html/highlights.scm', 'html/injections.scm', 'html/locals.scm',
      'markdown/highlights.scm', 'markdown/injections.scm',
      'yaml/highlights.scm', 'yaml/locals.scm',
      '_typescript/highlights.scm', '_typescript/locals.scm',
      '_javascript/highlights.scm', '_javascript/locals.scm',
      '_jsx/highlights.scm', '_jsx/locals.scm',
      'ecma/_javascript.scm', 'ecma/_typescript.scm',
    ],
  },
  nvim: {
    root: 'https://raw.githubusercontent.com/nvim-treesitter/nvim-treesitter/master/queries',
    files: [
      'ecma/highlights.scm', 'ecma/locals.scm', 'ecma/injections.scm',
      'typescript/highlights.scm', 'typescript/locals.scm', 'typescript/injections.scm',
      'tsx/highlights.scm', 'tsx/locals.scm',
      'javascript/highlights.scm', 'javascript/locals.scm', 'javascript/injections.scm',
      'json/highlights.scm', 'json/locals.scm',
      'css/highlights.scm', 'css/locals.scm', 'css/injections.scm',
      'html/highlights.scm', 'html/injections.scm', 'html/locals.scm',
      'html_tags/highlights.scm', 'html_tags/injections.scm',
      'markdown/highlights.scm', 'markdown/injections.scm', 'markdown/locals.scm',
      'yaml/highlights.scm', 'yaml/locals.scm',
      'jsx/highlights.scm', 'jsx/locals.scm',
      'jsx/injections.scm',
    ],
  },
}

const manifest = {}
for (const [set, def] of Object.entries(SETS)) {
  manifest[set] = { root: def.root, files: {}, missing: [] }
  for (const f of def.files) {
    const url = `${def.root}/${f}`
    try {
      const res = await fetch(url)
      if (!res.ok) { manifest[set].missing.push(`${f} (${res.status})`); continue }
      const text = await res.text()
      const dest = path.join(OUT, set, f.replace(/[\\/]/g, '__'))
      mkdirSync(path.dirname(dest), { recursive: true })
      writeFileSync(dest, text)
      const inherits = [...text.matchAll(/^;\s*inherits:\s*(.+)$/gm)].map((m) => m[1].trim())
      manifest[set].files[f] = { bytes: Buffer.byteLength(text), inherits }
    } catch (e) {
      manifest[set].missing.push(`${f} (${e.message})`)
    }
  }
}
writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2))
for (const [set, m] of Object.entries(manifest)) {
  console.log(`== ${set}: ${Object.keys(m.files).length} fetched, ${m.missing.length} missing`)
  for (const [f, info] of Object.entries(m.files)) {
    console.log(`   ${f.padEnd(28)} ${String(info.bytes).padStart(6)} B  inherits=[${info.inherits.join(' ')}]`)
  }
  if (m.missing.length) console.log(`   missing: ${m.missing.join(', ')}`)
}
