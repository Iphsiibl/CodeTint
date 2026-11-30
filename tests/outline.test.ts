/**
 * The outline.
 *
 * The outline is the file's structure, read from the syntax tree: what the
 * file defines, where it defines it, and what it contains. These tests state
 * that shape as a reader would see it — the entries, their nesting, their
 * lines — and never reach into the parser.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { analyze } from '../src/core/analyze'
import type { OutlineNode } from '../src/core/types'
import { OUTLINE_MODULE } from './fixtures/typescript-outline'
import { getGrammar } from './helpers/grammar'

type ExpectedNode = {
  kind: string
  name: string
  line: number
  lineCount: number
  children: ExpectedNode[]
}

const expected: ExpectedNode[] = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'typescript-outline.expected.json'), 'utf8'),
)

/** The shape a reader sees: everything but the offsets. */
function shape(nodes: readonly OutlineNode[]): ExpectedNode[] {
  return nodes.map((node) => ({
    kind: node.kind,
    name: node.name,
    line: node.line,
    lineCount: node.lineCount,
    children: shape(node.children),
  }))
}

function find(nodes: readonly OutlineNode[], name: string): OutlineNode | undefined {
  for (const node of nodes) {
    if (node.name === name) return node
    const found = find(node.children, name)
    if (found) return found
  }
  return undefined
}

describe('the outline', () => {
  it('lists what the file defines, where, and how much of it there is', () => {
    const result = analyze(OUTLINE_MODULE, 'typescript', getGrammar())
    expect(shape(result.outline)).toEqual(expected)
  })

  it('nests entries by real containment', () => {
    const result = analyze(OUTLINE_MODULE, 'typescript', getGrammar())

    const fileReader = find(result.outline, 'FileReader')
    expect(fileReader?.children.map((child) => child.name)).toEqual([
      'limit',
      'constructor',
      'read',
    ])

    // A function inside a method is inside the method.
    const read = fileReader?.children.find((child) => child.name === 'read')
    expect(read?.children.map((child) => child.name)).toEqual(['inner'])

    // A function inside a function is inside it.
    const helper = find(result.outline, 'helper')
    expect(helper?.children.map((child) => child.name)).toEqual(['nested'])
  })

  it('leaves the local bindings out', () => {
    const result = analyze(OUTLINE_MODULE, 'typescript', getGrammar())
    const names: string[] = []
    const collect = (nodes: readonly OutlineNode[]): void => {
      for (const node of nodes) {
        names.push(node.name)
        collect(node.children)
      }
    }
    collect(result.outline)

    // `label` is a local variable, not a definition.
    expect(names).not.toContain('label')
  })

  it('points every entry at the source it names', () => {
    const result = analyze(OUTLINE_MODULE, 'typescript', getGrammar())
    const collect = (nodes: readonly OutlineNode[]): void => {
      for (const node of nodes) {
        const span = OUTLINE_MODULE.slice(node.start, node.end)
        expect(span, node.name).toContain(node.name)
        expect(node.end).toBeGreaterThan(node.start)
        collect(node.children)
      }
    }
    collect(result.outline)
  })

  it('measures the line of an entry and the lines it spans', () => {
    const result = analyze(OUTLINE_MODULE, 'typescript', getGrammar())
    const lines = OUTLINE_MODULE.split('\n')

    const summarize = find(result.outline, 'summarize')
    expect(summarize?.line).toBe(33)
    expect(lines[summarize!.line - 1]).toContain('summarize')
    expect(summarize?.lineCount).toBe(4)
  })

  it('numbers the lines the way a reader counts them', () => {
    // The first line of the source is line 1, a line ends at a line feed,
    // and a blank line is a line.
    const source = 'function first() {\n  return 1\n}\n\nfunction last() {\n  return 2\n}\n'
    const result = analyze(source, 'typescript', getGrammar())

    const first = find(result.outline, 'first')
    expect(first?.line).toBe(1)
    expect(first?.lineCount).toBe(3)

    const last = find(result.outline, 'last')
    expect(last?.line).toBe(5)
    expect(last?.lineCount).toBe(3)
  })

  it('has nothing to say about an empty file', () => {
    const result = analyze('', 'typescript', getGrammar())
    expect(result.outline).toEqual([])
  })

  it('analyses a large file without becoming slow', () => {
    const unit = 'export function unit' + '() {\n  return 1\n}\n'
    const large = unit.repeat(20_000)

    const started = Date.now()
    const result = analyze(large, 'typescript', getGrammar())
    const elapsed = Date.now() - started

    // The outline of the large file still points at the right lines.
    expect(result.outline).toHaveLength(20_000)
    expect(result.outline[19_999]?.line).toBe(59_998)

    // A file of this size is a typing pause, not a wait. The line numbers
    // come from an index built once for the file: numbering them by slicing
    // the source at every site costs 17 s for this file on its own, so the
    // budget below cannot be met by the slow way.
    expect(elapsed).toBeLessThan(12_000)
  })
})
