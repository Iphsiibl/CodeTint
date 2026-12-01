import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { ASSETS, contentTypeFor } from './config/assets'

function codetintAssets(): Plugin {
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
  }
}

export default defineConfig({
  // A relative base keeps the built site working from any sub-path, which is
  // what GitHub Pages project sites need.
  base: './',
  plugins: [react(), codetintAssets()],
  // The worker imports a module (web-tree-sitter), so it needs the module
  // output format; the default IIFE format cannot be code-split.
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
  },
})
