/**
 * Picking a language from the text itself.
 *
 * Detection is a pure scoring function: it looks at the candidates, scores the
 * evidence it can see, and returns the best match with a confidence and the
 * alternatives it considered. It never decides for the reader: the interface
 * always offers an explicit choice, and an explicit choice wins.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { analyze } from '../src/core/analyze'
import { detectLanguage } from '../src/core/detectLanguage'
import { TYPESCRIPT_MODULE } from './fixtures/typescript-module'
import { getGrammar } from './helpers/grammar'

const JAVASCRIPT_MODULE = readFileSync(join(__dirname, 'fixtures', 'javascript-module.js'), 'utf8')
const TSX_MODULE = readFileSync(join(__dirname, 'fixtures', 'tsx-module.tsx'), 'utf8')
const JSON_SOURCE = readFileSync(join(__dirname, 'fixtures', 'json-module.json'), 'utf8')

/** A log with a stack trace: what the tool explicitly does not analyse. */
const STACK_TRACE = `2026-01-01T09:00:00Z ERROR connect failed
Error: read ECONNREFUSED 127.0.0.1:5432
    at Socket.<anonymous> (/app/db.js:42:11)
    at processTicksAndRejections (node:internal/process/task_queues:95:5)
`

describe('detectLanguage', () => {
  it('detects TypeScript from type syntax', () => {
    const detection = detectLanguage(TYPESCRIPT_MODULE)
    expect(detection.language).toBe('typescript')
    expect(detection.confidence).toBeGreaterThan(0)
    expect(detection.confidence).toBeLessThanOrEqual(1)
  })

  it('detects TypeScript from a type annotation alone', () => {
    // A short snippet can carry no `interface`, no `type` and no other type
    // syntax: one `: string` is all the evidence there is, and it is decisive
    // because the JavaScript grammar does not accept it. Detecting JavaScript
    // here would parse the snippet badly and disable its formatting.
    const snippet = [
      'export function greet(name: string): string {',
      '  return `Hello, ${name}!`',
      '}',
    ].join('\n')
    const detection = detectLanguage(snippet)
    expect(detection.language).toBe('typescript')
    expect(detection.confidence).toBeGreaterThan(0.5)
    expect(detection.alternatives[1]?.language).toBe('javascript')
  })

  it('detects JSON from a parseable document', () => {
    const detection = detectLanguage(JSON_SOURCE)
    expect(detection.language).toBe('json')
    expect(detection.confidence).toBe(1)
  })

  it('detects JavaScript from declarations rather than types', () => {
    const detection = detectLanguage(JAVASCRIPT_MODULE)
    expect(detection.language).toBe('javascript')
  })

  it('detects TSX when JSX and type syntax are both present', () => {
    const detection = detectLanguage(TSX_MODULE)
    expect(detection.language).toBe('tsx')
  })

  it('reports no language for a stack trace', () => {
    const detection = detectLanguage(STACK_TRACE)
    expect(detection.language).toBeNull()
    expect(detection.confidence).toBe(0)
  })

  it('orders the candidates by confidence and lists the alternatives', () => {
    const typed = detectLanguage(TYPESCRIPT_MODULE)
    const script = detectLanguage(JAVASCRIPT_MODULE)
    const log = detectLanguage(STACK_TRACE)

    expect(typed.confidence).toBeGreaterThan(script.confidence)
    expect(script.confidence).toBeGreaterThan(log.confidence)

    const languages = typed.alternatives.map((candidate) => candidate.language)
    expect(languages).toContain('typescript')
    expect(languages).toContain('javascript')
    for (let index = 1; index < typed.alternatives.length; index += 1) {
      expect(typed.alternatives[index - 1]!.confidence).toBeGreaterThanOrEqual(
        typed.alternatives[index]!.confidence,
      )
    }
  })

  it('lets an explicit language win over what detection would say', () => {
    const detection = detectLanguage(TYPESCRIPT_MODULE)
    expect(detection.language).toBe('typescript')

    const result = analyze(TYPESCRIPT_MODULE, 'javascript', getGrammar('javascript'))
    expect(result.language).toBe('javascript')
    expect(result.diagnostics.some((diagnostic) => diagnostic.code === 'language.unknown')).toBe(
      false,
    )
  })
})
