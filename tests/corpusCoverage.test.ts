import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { getGrammar } from './helpers/grammar'
import { CORPUS_ROOT, FILE_LIMIT, findTypeScriptFiles } from './helpers/corpus'
import { analyze } from '../src/core/analyze'

const files = findTypeScriptFiles(CORPUS_ROOT, FILE_LIMIT)

/**
 * The coverage floor over real files.
 *
 * The spec publishes 80.24 % - the coverage of the sample the prototypes
 * measured (a dense twenty-line snippet). Real source is mostly whitespace
 * and indentation, so the same model covers a smaller share of it: 75.4 %
 * across this sample and 72.3 % of the TypeScript compiler's `checker.ts`.
 * This test is a regression guard on the real-file figure; the end-to-end
 * test checks the 80.24 % sample figure.
 */
const MEASURED_COVERAGE = 73

describe.skipIf(files.length === 0)('the coverage over real files', () => {
  it('colours at least the measured share of the bytes', () => {
    let totalBytes = 0
    let colouredBytes = 0

    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      const result = analyze(source, 'typescript', getGrammar())
      totalBytes += result.stats.coverage.totalBytes
      colouredBytes += result.stats.coverage.colouredBytes
    }

    const pct = totalBytes === 0 ? 0 : (colouredBytes / totalBytes) * 100
    console.log(`coverage: ${files.length} files, ${pct.toFixed(2)} % of the bytes coloured`)

    expect(pct).toBeGreaterThanOrEqual(MEASURED_COVERAGE)
  }, 180_000)
})
