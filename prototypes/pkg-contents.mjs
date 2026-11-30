#!/usr/bin/env node
/**
 * D2 helper: does an npm grammar package ship a usable prebuilt .wasm (+ queries)?
 * Downloads the tarball and lists what is inside. Answers the markdown/yaml question.
 */
import { execSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const PACKAGES = process.argv.slice(2)
for (const p of PACKAGES) {
  let tarball = null, version = null
  try {
    const out = execSync(`npm view "${p}" version dist.tarball --json`, { encoding: 'utf8', shell: 'cmd.exe' })
    const j = JSON.parse(out)
    version = j.version ?? j
    tarball = j['dist.tarball'] ?? j.dist?.tarball
  } catch (e) {
    console.log(`${p}  -> npm view failed`)
    continue
  }
  if (!tarball) { console.log(`${p}@${version} -> no tarball`); continue }
  const dir = mkdtempSync(path.join(tmpdir(), 'tspkg-'))
  try {
    execSync(`curl -sL -o "${dir}\\pkg.tgz" "${tarball}"`, { shell: 'cmd.exe' })
    const list = execSync(`tar -tzf "${dir}\\pkg.tgz"`, { encoding: 'utf8', shell: 'cmd.exe' })
    const files = list.split('\n').filter(Boolean).map((f) => f.replace(/^package\//, ''))
    const wasm = files.filter((f) => f.endsWith('.wasm'))
    const scm = files.filter((f) => f.endsWith('.scm'))
    const cSrc = files.filter((f) => f.endsWith('.c') || f.endsWith('.cc'))
    console.log(`${p}@${version}`)
    console.log(`   wasm : ${wasm.length ? wasm.join(', ') : '(none)'}`)
    console.log(`   scm  : ${scm.length ? scm.join(', ') : '(none)'}`)
    console.log(`   csrc : ${cSrc.length ? cSrc.slice(0, 6).join(', ') : '(none)'}  (${cSrc.length} total)`)
  } catch (e) {
    console.log(`${p}@${version} -> download/inspect failed: ${e.message}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
