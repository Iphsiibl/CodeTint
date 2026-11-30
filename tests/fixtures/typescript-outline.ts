/**
 * The outline fixture.
 *
 * A module written to exercise every branch of the outline: imports, an
 * exported constant, an exported type, an exported interface with a member, an
 * exported enum, an exported class with a field, a constructor and a method,
 * a function nested in that method, an exported function, and a local
 * function holding a local variable. Then the cases that are not obvious: a
 * namespace, whose function belongs to no entry of its own; a class with a
 * private field and a static one; and an export clause, which names what it
 * exports.
 *
 * The expected outline is pinned in `typescript-outline.expected.json`, next
 * to this file. The two are written once and read together, so the shape of
 * the outline cannot drift without the fixture showing it.
 *
 * The lines are numbered from 1, counting the first line of the module as
 * line 1.
 */
export const OUTLINE_MODULE = `import { readFile } from 'node:fs/promises'
import type { Stats } from 'node:fs'

export const DEFAULT_LIMIT = 1024

export type Entry = {
  path: string
  size: number
}

export interface Reader {
  read(path: string): Promise<string>
}

export enum Mode {
  Fast = 'fast',
  Slow = 'slow',
}

export class FileReader implements Reader {
  private readonly limit = DEFAULT_LIMIT

  constructor(private readonly mode: Mode) {}

  async read(path: string): Promise<string> {
    const inner = async (): Promise<string> => {
      return readFile(path, 'utf8')
    }
    return inner()
  }
}

export function summarize(entry: Entry): string {
  const label = entry.path
  return \`\${label}: \${entry.size}\`
}

const helper = () => {
  function nested(): number {
    return 1
  }
  return nested()
}

export namespace Registry {
  export function register(name: string): void {
    names.push(name)
  }
}

export class Counter {
  #secret = 0
  static instances = 0

  bump(): number {
    return this.#secret
  }
}

export { DEFAULT_LIMIT }
`
