import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { ASSETS, contentTypeFor } from './config/assets'
import { serviceWorkerSource } from './config/serviceWorker'

/**
 * This build's version, from the bytes of every runtime asset.
 *
 * A query file or a grammar changes, and the version changes with it, so the
 * page's cache and the worker's cache both start empty instead of serving a
 * file from a URL that stayed the same. The version is written into the app as
 * `__CODETINT_VERSION__` and into the worker's source.
 */
function assetVersion(): string {
  const hash = createHash('sha256')
  for (const path of Object.keys(ASSETS).sort()) {
    const file = ASSETS[path]
    if (!file) continue
    hash.update(path)
    hash.update(readFileSync(resolve(file)))
  }
  return hash.digest('hex').slice(0, 12)
}

function codetintAssets(version: string): Plugin {
  return {
    name: 'codetint-assets',
    configureServer(server) {
      server.middlewares.use('/codetint/', (req, res, next) => {
        // The mount path is stripped before the handler runs, so what is left
        // is the asset's own path: `/wasm/typescript.wasm`, say. The map is
        // keyed by the whole path the site serves the asset at.
        const own = decodeURIComponent((req.url ?? '').split('?')[0] ?? '').replace(/^\//, '')
        const requested = `codetint/${own}`
        const file = ASSETS[requested]
        if (!file) {
          next()
          return
        }
        res.setHeader('Content-Type', contentTypeFor(requested))
        res.setHeader('Cache-Control', 'no-cache')
        res.end(readFileSync(resolve(file)))
      })
    },
    generateBundle(_options, bundle) {
      for (const [fileName, file] of Object.entries(ASSETS)) {
        this.emitFile({
          type: 'asset',
          fileName,
          source: readFileSync(resolve(file)),
        })
      }
      // The binding's own wasm is shipped at codetint/wasm/web-tree-sitter.wasm
      // and is located there by `locateFile`, so the copy the bundler resolves
      // from `new URL('web-tree-sitter.wasm', import.meta.url)` is never
      // fetched. Drop it rather than pay for it twice.
      for (const fileName of Object.keys(bundle)) {
        if (/^assets\/web-tree-sitter-[^/]+\.wasm$/.test(fileName)) {
          delete bundle[fileName]
        }
      }
    },
    writeBundle(options, bundle) {
      // The app shell: the page, its scripts and its stylesheets. The worker
      // records their emitted names, which carry a content hash, so a
      // navigation can open the page after the network is gone.
      const shell = Object.keys(bundle)
        .filter((fileName) => /\.(?:js|css)$/.test(fileName))
        .map((fileName) => `./${fileName}`)

      const source = serviceWorkerSource({
        version,
        precache: ['./', './index.html', ...shell],
      })
      writeFileSync(resolve(options.dir ?? 'dist', 'sw.js'), source)
    },
  }
}

const version = assetVersion()

export default defineConfig({
  // A relative base keeps the built site working from any sub-path, which is
  // what GitHub Pages project sites need.
  base: './',
  define: {
    __CODETINT_VERSION__: JSON.stringify(version),
  },
  plugins: [react(), codetintAssets(version)],
  // The worker imports a module (web-tree-sitter), so it needs the module
  // output format; the default IIFE format cannot be code-split.
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
  },
})
