/**
 * Picking a language from the text itself.
 *
 * Detection is observed through the analysis seam, not through a detector
 * module: `analyze()` with the automatic language reports what it detected,
 * how confident it is and what it also considered. It never decides for the
 * reader: the interface always offers an explicit choice, and an explicit
 * choice wins and suppresses detection (CODING_STANDARDS, rule 1).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { analyze } from '../src/core/analyze'
import type { AnalysisResult } from '../src/core/types'
import { TYPESCRIPT_MODULE } from './fixtures/typescript-module'
import { PYTHON_MODULE } from './fixtures/python-module'
import { CSS_MODULE } from './fixtures/css-module'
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

/** The detection the automatic analysis reported. */
function detectionOf(result: AnalysisResult) {
  expect(result.detection).not.toBeNull()
  return result.detection!
}

describe('language detection through analyze', () => {
  it('detects TypeScript from type syntax', () => {
    const result = analyze(TYPESCRIPT_MODULE, 'auto', getGrammar('typescript'))
    const detection = detectionOf(result)

    expect(detection.language).toBe('typescript')
    expect(detection.confidence).toBeGreaterThan(0)
    expect(detection.confidence).toBeLessThanOrEqual(1)
    expect(result.language).toBe('typescript')
    expect(result.diagnostics.some((diagnostic) => diagnostic.code === 'language.unknown')).toBe(
      false,
    )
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
    const detection = detectionOf(analyze(snippet, 'auto', getGrammar('typescript')))

    expect(detection.language).toBe('typescript')
    expect(detection.confidence).toBeGreaterThan(0.5)
    expect(detection.alternatives[1]?.language).toBe('javascript')
  })

  it('detects JSON from a parseable document', () => {
    const detection = detectionOf(analyze(JSON_SOURCE, 'auto', getGrammar('json')))

    expect(detection.language).toBe('json')
    expect(detection.confidence).toBe(1)
  })

  it('detects JavaScript from declarations rather than types', () => {
    const detection = detectionOf(analyze(JAVASCRIPT_MODULE, 'auto', getGrammar('javascript')))

    expect(detection.language).toBe('javascript')
  })

  it('detects TSX when JSX and type syntax are both present', () => {
    const detection = detectionOf(analyze(TSX_MODULE, 'auto', getGrammar('tsx')))

    expect(detection.language).toBe('tsx')
  })

  it('reports no language for a stack trace', () => {
    const result = analyze(STACK_TRACE, 'auto')
    const detection = detectionOf(result)

    expect(detection.language).toBeNull()
    expect(detection.confidence).toBe(0)
    expect(result.language).toBe('unknown')
  })

  it('orders the candidates by confidence and lists the alternatives', () => {
    const typed = detectionOf(analyze(TYPESCRIPT_MODULE, 'auto', getGrammar('typescript')))
    const script = detectionOf(analyze(JAVASCRIPT_MODULE, 'auto', getGrammar('javascript')))
    const log = detectionOf(analyze(STACK_TRACE, 'auto'))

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
    // The fixture is unmistakably TypeScript; the reader asked for JavaScript,
    // so the analysis reads it as JavaScript and detects nothing.
    const result = analyze(TYPESCRIPT_MODULE, 'javascript', getGrammar('javascript'))

    expect(result.language).toBe('javascript')
    expect(result.detection).toBeNull()
    expect(result.diagnostics.some((diagnostic) => diagnostic.code === 'language.unknown')).toBe(
      false,
    )
  })
})

describe('Python and the languages it must not take', () => {
  it('detects Python from its own syntax', () => {
    const detection = detectionOf(analyze(PYTHON_MODULE, 'auto', getGrammar('python')))

    expect(detection.language).toBe('python')
    expect(detection.confidence).toBeGreaterThan(0.5)
  })

  it('does not take a file that belongs to another language', () => {
    // Detection is where a new language quietly steals another one's files.
    // Each of the other languages is detected as itself, and Python is
    // nowhere near it.
    const cases = [
      { source: TYPESCRIPT_MODULE, language: 'typescript' as const },
      { source: TSX_MODULE, language: 'tsx' as const },
      { source: JAVASCRIPT_MODULE, language: 'javascript' as const },
      { source: JSON_SOURCE, language: 'json' as const },
    ]

    for (const { source, language } of cases) {
      const detection = detectionOf(analyze(source, 'auto', getGrammar(language)))

      expect(detection.language, language).toBe(language)
      const python = detection.alternatives.find((candidate) => candidate.language === 'python')
      expect(python?.confidence ?? 0, language).toBeLessThan(detection.confidence)
    }
  })

  it('reports no language for a file that only mentions a Python word', () => {
    // `self` is a convention, not a syntax: a file that holds nothing else
    // Python has no language of its own.
    const detection = detectionOf(analyze('self.value = 1\n', 'auto'))

    expect(detection.language).toBeNull()
  })

  it('does not take a file that belongs to a language that has not landed', () => {
    // YAML and HTML have no profile of their own yet, so a file of either is
    // no language's - and certainly not Python's. The assertion is about
    // Python alone, so it stays true when those languages land.
    const sources = [
      'name: codetint\nitems:\n  - one\n  - two\n',
      '.a {\n  color: red;\n}\n',
      '<div class="card">\n  <p>hello</p>\n</div>\n',
    ]

    for (const source of sources) {
      const detection = detectionOf(analyze(source, 'auto'))

      expect(detection.language).not.toBe('python')
      const python = detection.alternatives.find((candidate) => candidate.language === 'python')
      expect(python?.confidence ?? 0, source).toBe(0)
    }
  })
})

describe('CSS and the languages it must not take', () => {
  it('detects CSS from its own syntax', () => {
    const detection = detectionOf(analyze(CSS_MODULE, 'auto', getGrammar('css')))

    expect(detection.language).toBe('css')
    expect(detection.confidence).toBeGreaterThan(0.5)
  })

  it('detects a stylesheet with no at-rule and no custom property', () => {
    // A rule set on its own is evidence enough: a class selector is CSS's
    // own, and nothing else writes one.
    const detection = detectionOf(analyze('.a {\n  color: red;\n}\n', 'auto'))

    expect(detection.language).toBe('css')
  })

  it('does not take a file that belongs to another language', () => {
    // Detection is where a new language quietly steals another one's files.
    // Each of the other languages is detected as itself, and CSS is nowhere
    // near it.
    const cases = [
      { source: TYPESCRIPT_MODULE, language: 'typescript' as const },
      { source: TSX_MODULE, language: 'tsx' as const },
      { source: JAVASCRIPT_MODULE, language: 'javascript' as const },
      { source: JSON_SOURCE, language: 'json' as const },
      { source: PYTHON_MODULE, language: 'python' as const },
    ]

    for (const { source, language } of cases) {
      const detection = detectionOf(analyze(source, 'auto', getGrammar(language)))

      expect(detection.language, language).toBe(language)
      const css = detection.alternatives.find((candidate) => candidate.language === 'css')
      expect(css?.confidence ?? 0, language).toBeLessThan(detection.confidence)
    }
  })

  it('does not take a file that belongs to a language that has not landed', () => {
    // YAML and HTML have no profile of their own yet, so a file of either is
    // no language's - and certainly not CSS's.
    const sources = [
      'name: codetint\nitems:\n  - one\n  - two\n',
      '<div class="card">\n  <p>hello</p>\n</div>\n',
    ]

    for (const source of sources) {
      const detection = detectionOf(analyze(source, 'auto'))

      expect(detection.language).not.toBe('css')
      const css = detection.alternatives.find((candidate) => candidate.language === 'css')
      expect(css?.confidence ?? 0, source).toBe(0)
    }
  })
})
