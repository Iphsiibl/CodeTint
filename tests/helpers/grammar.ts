/**
 * Loading the grammars once for the whole test run.
 *
 * The grammars are fetched over HTTP, so this exercises the real load path.
 * The analyses that only need one language ask for it by id; both the v1
 * languages with a grammar are loaded, because a test file may use either.
 */
import { afterAll, beforeAll } from 'vitest'
import { createLoader, type LoadedGrammar } from '../../src/core/loader'
import type { LanguageId } from '../../src/core/types'
import { startAssetServer, type AssetServer } from './assets'

let server: AssetServer
let loader: ReturnType<typeof createLoader>
const grammars = new Map<LanguageId, LoadedGrammar>()

/** The loaded grammar. The analysis seam takes it as an input. */
export function getGrammar(id: LanguageId = 'typescript'): LoadedGrammar {
  const grammar = grammars.get(id)
  if (!grammar) throw new Error(`the ${id} grammar has not been loaded yet`)
  return grammar
}

export async function ensureGrammar(id: LanguageId = 'typescript'): Promise<void> {
  grammars.set(id, await loader.loadGrammar(id))
}

beforeAll(async () => {
  server = await startAssetServer()
  loader = createLoader({ assetBase: server.baseUrl })
  await Promise.all([
    ensureGrammar('typescript'),
    ensureGrammar('tsx'),
    ensureGrammar('javascript'),
    ensureGrammar('json'),
    ensureGrammar('python'),
    ensureGrammar('css'),
  ])
})

afterAll(async () => {
  await server?.close()
})
