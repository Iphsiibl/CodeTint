/**
 * The formatting seam.
 *
 * The expected text is written out, character for character, so the test says
 * what the formatter produces rather than asking the tool. Prettier's own
 * build is the second opinion: the same text is formatted with it, and the
 * two have to agree.
 *
 * The file names the oracle is given are written out here as well, rather
 * than read from the seam, so a seam that picked the wrong parser would not
 * agree with its own oracle.
 */
import { describe, expect, it } from 'vitest'
import * as prettier from 'prettier'
import * as standalone from 'prettier/standalone'
import babelPlugin from 'prettier/plugins/babel'
import estreePlugin from 'prettier/plugins/estree'
import postcssPlugin from 'prettier/plugins/postcss'
import typescriptPlugin from 'prettier/plugins/typescript'
import { DEFAULT_FORMAT_OPTIONS, formatSource, type FormatterBundle } from '../src/core/format'
import type { LanguageId } from '../src/languages/language'
import { NO_FORMATTER } from './helpers/formatter'

/**
 * The browser bundle of Prettier, assembled from the files it is made of.
 * The seam takes the bundle as an input, so the test hands it one.
 */
const bundle: FormatterBundle = {
  formatter: {
    format: (source, options) =>
      standalone.format(source, {
        ...options,
        filepath: options.fileName,
        plugins: [estreePlugin, babelPlugin, typescriptPlugin, postcssPlugin],
      } as unknown as Parameters<typeof standalone.format>[1]),
  },
  missing: [],
}

type Sample = {
  language: LanguageId
  /** The file name the oracle infers the parser from. */
  filepath: string
  source: string
  /** What the formatted text is. */
  expected: string
}

/** One sample of every language the formatter formats. */
const SAMPLES: Sample[] = [
  {
    language: 'typescript',
    filepath: 'source.ts',
    source: 'const   x:number=1\nfunction  f(a:string){return a+a}',
    expected: 'const x: number = 1;\nfunction f(a: string) {\n  return a + a;\n}\n',
  },
  {
    language: 'tsx',
    filepath: 'source.tsx',
    source: 'export const C=()=><div className="a">hi {1}</div>',
    expected: 'export const C = () => <div className="a">hi {1}</div>;\n',
  },
  {
    language: 'javascript',
    filepath: 'source.js',
    source: 'const x=1\nfunction f(a){return a+a}',
    expected: 'const x = 1;\nfunction f(a) {\n  return a + a;\n}\n',
  },
  {
    language: 'json',
    filepath: 'source.json',
    source: '{"a":1,"b":[1,2]}',
    expected: '{ "a": 1, "b": [1, 2] }\n',
  },
  {
    language: 'css',
    filepath: 'source.css',
    source: '.a{color:red;padding:12px}',
    expected: '.a {\n  color: red;\n  padding: 12px;\n}\n',
  },
]

describe('the formatting seam', () => {
  it.each(SAMPLES)('formats $language exactly as Prettier does', async (sample) => {
    const result = await formatSource(
      sample.source,
      sample.language,
      DEFAULT_FORMAT_OPTIONS,
      bundle,
    )

    expect(result.text).toBe(sample.expected)
    expect(result.changed).toBe(true)
    expect(result.diagnostics).toEqual([])

    // The second opinion: Prettier's own build, given the same file name.
    const oracle = await prettier.format(sample.source, { filepath: sample.filepath })
    expect(result.text).toBe(oracle)
  })

  it('formats TSX with the TypeScript parser and JSX enabled', async () => {
    const source = 'const App = () => <div className="a">hi</div>\n'
    const result = await formatSource(source, 'tsx', DEFAULT_FORMAT_OPTIONS, bundle)

    expect(result.diagnostics).toEqual([])
    expect(result.text).toBe('const App = () => <div className="a">hi</div>;\n')

    // The same text read as plain TypeScript is not TypeScript at all: JSX is
    // off for a `.ts` file, so it fails rather than formatting the tags.
    const asTypeScript = await formatSource(source, 'typescript', DEFAULT_FORMAT_OPTIONS, bundle)
    expect(asTypeScript.diagnostics).toHaveLength(1)
    expect(asTypeScript.diagnostics[0]?.code).toBe('format.failed')
  })

  it('formats CSS with the CSS parser, and not with the JavaScript one', async () => {
    const source = '.a{color:red}\n'
    const result = await formatSource(source, 'css', DEFAULT_FORMAT_OPTIONS, bundle)

    expect(result.diagnostics).toEqual([])
    expect(result.text).toBe('.a {\n  color: red;\n}\n')

    // The same text read as JavaScript is not JavaScript at all: a rule set
    // is not a statement, so it fails rather than formatting the braces.
    const asJavaScript = await formatSource(source, 'javascript', DEFAULT_FORMAT_OPTIONS, bundle)
    expect(asJavaScript.diagnostics).toHaveLength(1)
    expect(asJavaScript.diagnostics[0]?.code).toBe('format.failed')
  })

  it('applies the options it is given', async () => {
    const options = {
      semi: false,
      singleQuote: true,
      tabWidth: 4,
      printWidth: 40,
      trailingComma: 'none',
      useTabs: true,
      bracketSpacing: false,
      arrowParens: 'avoid',
    } as const
    const source = 'const greeting = "hello"\nconst add = (a, b) => a + b\n'
    const result = await formatSource(source, 'typescript', options, bundle)

    expect(result.text).toBe(await prettier.format(source, { filepath: 'source.ts', ...options }))
  })

  it('reports code that is already formatted as needing no change', async () => {
    const source = 'const x = 1;\n'
    const result = await formatSource(source, 'typescript', DEFAULT_FORMAT_OPTIONS, bundle)

    expect(result.changed).toBe(false)
    expect(result.text).toBe(source)
    expect(result.diagnostics).toEqual([])
  })

  it('turns a formatting failure into a diagnostic, and keeps the text', async () => {
    const source = 'const x = {'
    const result = await formatSource(source, 'typescript', DEFAULT_FORMAT_OPTIONS, bundle)

    expect(result.diagnostics).toHaveLength(1)
    expect(result.diagnostics[0]?.code).toBe('format.failed')
    expect(result.changed).toBe(false)
    // The text the reader pasted is still there, so the analysis can run on it.
    expect(result.text).toBe(source)
  })

  it('names the part of the bundle that is missing', async () => {
    const broken: FormatterBundle = {
      formatter: null,
      missing: [{ part: 'typescript', reason: 'the file was not found' }],
    }
    const source = 'const x = 1\n'
    const result = await formatSource(source, 'typescript', DEFAULT_FORMAT_OPTIONS, broken)

    expect(result.diagnostics).toHaveLength(1)
    expect(result.diagnostics[0]?.code).toBe('format.partMissing')
    expect(result.diagnostics[0]?.detail).toContain('typescript')
    expect(result.changed).toBe(false)
    expect(result.text).toBe(source)
  })

  it('says a language that names no formatter has none, and formats nothing', async () => {
    // A language with no formatter is a state, not an error: the text comes
    // back untouched and the reader is told why.
    const source = 'const x = 1\n'
    const result = await formatSource(source, NO_FORMATTER, DEFAULT_FORMAT_OPTIONS, {
      formatter: null,
      missing: [],
    })

    expect(result.diagnostics).toHaveLength(1)
    expect(result.diagnostics[0]?.code).toBe('format.noFormatter')
    expect(result.changed).toBe(false)
    expect(result.text).toBe(source)
  })

  it('never throws, whatever the formatter does', async () => {
    const failing: FormatterBundle = {
      formatter: {
        format: async () => {
          throw new Error('the formatter gave up')
        },
      },
      missing: [],
    }
    const result = await formatSource(
      'const x = 1\n',
      'typescript',
      DEFAULT_FORMAT_OPTIONS,
      failing,
    )

    expect(result.diagnostics).toHaveLength(1)
    expect(result.diagnostics[0]?.code).toBe('format.failed')
    expect(result.diagnostics[0]?.detail).toContain('the formatter gave up')
    expect(result.text).toBe('const x = 1\n')
  })
})
