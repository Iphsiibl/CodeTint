/**
 * A local HTTP server that serves the site's runtime assets.
 *
 * The tests load a grammar over the real fetch path rather than a mock, so
 * the loader, the query rewriting and the wasm hand-over are all exercised
 * the way the browser exercises them.
 */
import { createServer, type Server } from 'node:http'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ASSETS } from '../../config/assets'

export type AssetServer = {
  /** The base URL the assets are served from, with a trailing slash. */
  baseUrl: string
  /** The absolute URL of one asset. */
  url(path: string): string
  close(): Promise<void>
}

export async function startAssetServer(): Promise<AssetServer> {
  const server: Server = createServer((request, response) => {
    const requested = decodeURIComponent((request.url ?? '').split('?')[0] ?? '').replace(/^\//, '')
    const file = ASSETS[requested]
    if (!file) {
      response.statusCode = 404
      response.end('not found')
      return
    }
    response.setHeader(
      'Content-Type',
      requested.endsWith('.wasm') ? 'application/wasm' : 'text/plain; charset=utf-8',
    )
    response.end(readFileSync(resolve(file)))
  })

  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const address = server.address()
  if (address === null || typeof address === 'string')
    throw new Error('the asset server did not bind')

  const baseUrl = `http://127.0.0.1:${address.port}/`
  return {
    baseUrl,
    url: (path: string) => new URL(path, baseUrl).href,
    close: () =>
      new Promise<void>((done, fail) => {
        server.close((error) => (error ? fail(error) : done()))
      }),
  }
}
