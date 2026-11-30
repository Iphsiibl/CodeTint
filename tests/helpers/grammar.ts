/**
 * Loading the TypeScript grammar once for the whole test run.
 *
 * The grammar is fetched over HTTP, so this exercises the real load path.
 */
import { afterAll, beforeAll } from 'vitest'
import { loadGrammar, type LoadedGrammar } from '../../src/core/loader'
import { startAssetServer, type AssetServer } from './assets'

let server: AssetServer
let grammar: LoadedGrammar

/** The loaded grammar. The analysis seam takes it as an input. */
export function getGrammar(): LoadedGrammar {
  if (!grammar) throw new Error('the grammar has not been loaded yet')
  return grammar
}

export async function ensureGrammar(): Promise<void> {
  grammar = await loadGrammar('typescript', { assetBase: server.baseUrl })
}

beforeAll(async () => {
  server = await startAssetServer()
  await ensureGrammar()
})

afterAll(async () => {
  await server?.close()
})
