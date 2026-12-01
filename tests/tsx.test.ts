/**
 * TSX.
 *
 * TSX is the TypeScript grammar with JSX, and there is no separate JSX
 * grammar. These tests state what JSX adds as a reader sees it: a component
 * tag and an intrinsic tag carry different roles, and the outline, the findings
 * and the formatting all work on a TSX file where they work on a TypeScript
 * one.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { analyze } from '../src/core/analyze'
import type { OutlineNode, Segment, SemanticRole } from '../src/core/types'
import { getGrammar } from './helpers/grammar'

const SOURCE = readFileSync(join(__dirname, 'fixtures', 'tsx-module.tsx'), 'utf8')

/** The roles the fixture pins, in the order a reader works through the file. */
type ExpectedRole = {
  text: string
  occurrence: number
  role: SemanticRole
  why: string
}

const EXPECTED_ROLES: ExpectedRole[] = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'tsx-module.expected.json'), 'utf8'),
) as ExpectedRole[]

describe('analysing TSX', () => {
  it('tiles the source exactly: no gap, no overlap, no inverted span', () => {
    const result = analyze(SOURCE, 'tsx', getGrammar('tsx'))
    expect(result.segments.length).toBeGreaterThan(0)

    let cursor = 0
    for (const segment of result.segments) {
      expect(segment.start).toBe(cursor)
      expect(segment.end).toBeGreaterThan(segment.start)
      cursor = segment.end
    }
    expect(cursor).toBe(SOURCE.length)
  })

  it('reproduces the source from every segment', () => {
    const result = analyze(SOURCE, 'tsx', getGrammar('tsx'))
    const rendered = result.segments
      .map((segment) => SOURCE.slice(segment.start, segment.end))
      .join('')
    expect(rendered).toBe(SOURCE)
  })

  it('parses the source without an error node', () => {
    const result = analyze(SOURCE, 'tsx', getGrammar('tsx'))
    expect(result.rootHasError).toBe(false)
  })

  for (const expected of EXPECTED_ROLES) {
    it(`paints ${expected.text} (${expected.occurrence}) as ${expected.role}: ${expected.why}`, () => {
      const result = analyze(SOURCE, 'tsx', getGrammar('tsx'))
      const start = occurrenceAt(SOURCE, expected.text, expected.occurrence)
      const segment = result.segments.find(
        (one) => one.start <= start && start + expected.text.length <= one.end,
      )
      expect(segment, `no segment covers ${expected.text}`).toBeDefined()
      expect(segment?.role).toBe(expected.role)
    })
  }

  it('gives a component tag and an intrinsic tag different roles', () => {
    const result = analyze(SOURCE, 'tsx', getGrammar('tsx'))
    const component = roleAt(result.segments, SOURCE, 'Heading', 0)
    const intrinsic = roleAt(result.segments, SOURCE, 'div', 0)
    const dotTag = roleAt(result.segments, SOURCE, 'Badge', 1)

    // A capitalised tag names a component; a lower-case one names an
    // intrinsic element. They are different things, so they are different
    // roles.
    expect(component).toBe('type-reference')
    expect(intrinsic).toBe('variable')
    expect(component).not.toBe(intrinsic)

    // A component read from an object is named by the last property of the
    // dot tag, so that property is the class reference.
    expect(dotTag).toBe('type-reference')
  })
})

describe('the outline of a TSX file', () => {
  it('lists the components, the type alias and the import', () => {
    const result = analyze(SOURCE, 'tsx', getGrammar('tsx'))

    expect(find(result.outline, 'react')?.kind).toBe('import')
    expect(find(result.outline, 'Props')?.kind).toBe('type')
    expect(find(result.outline, 'Counter')?.kind).toBe('function')
    expect(find(result.outline, 'Heading')?.kind).toBe('function')
  })

  it('nests the members of a type alias inside it', () => {
    const result = analyze(SOURCE, 'tsx', getGrammar('tsx'))
    const props = find(result.outline, 'Props')
    expect(props?.children.map((child) => child.name)).toEqual(['label'])
    expect(props?.children[0]?.kind).toBe('property')
  })

  it('points every entry at the source it names', () => {
    const result = analyze(SOURCE, 'tsx', getGrammar('tsx'))
    const collect = (nodes: readonly OutlineNode[]): void => {
      for (const node of nodes) {
        const span = SOURCE.slice(node.start, node.end)
        expect(span, node.name).toContain(node.name)
        expect(node.end).toBeGreaterThan(node.start)
        collect(node.children)
      }
    }
    collect(result.outline)
  })
})

describe('the findings of a TSX file', () => {
  it('reports the smells a TSX file can carry', () => {
    const source = `export function List() {
  console.log('render')
  // TODO: virtualise this
  return <ul>{[1].map((value) => <li key={value}>{value}</li>)}</ul>
}
`
    const result = analyze(source, 'tsx', getGrammar('tsx'))
    expect(result.findings.map((finding) => finding.rule)).toEqual([
      'console-statement',
      'todo-comment',
    ])
  })
})

/** The role of the nth whole-word occurrence of `text`. */
function roleAt(
  segments: readonly Segment[],
  source: string,
  text: string,
  occurrence: number,
): SemanticRole | undefined {
  const start = occurrenceAt(source, text, occurrence)
  return segments.find((one) => one.start <= start && start + text.length <= one.end)?.role
}

/**
 * The offset of the nth whole-word occurrence of `text`.
 *
 * A word boundary is a letter, a digit, `_` or `$` on either side; `-` is part
 * of a JSX attribute name, so it counts as one too.
 */
function occurrenceAt(source: string, text: string, occurrence: number): number {
  const pattern = new RegExp(`(?<![\\w$-])${escapeRegExp(text)}(?![\\w$-])`, 'g')
  let seen = -1
  for (const match of source.matchAll(pattern)) {
    seen += 1
    if (seen === occurrence) return match.index
  }
  throw new Error(`the source has no occurrence ${occurrence} of ${text}`)
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function find(nodes: readonly OutlineNode[], name: string): OutlineNode | undefined {
  for (const node of nodes) {
    if (node.name === name) return node
    const found = find(node.children, name)
    if (found) return found
  }
  return undefined
}
