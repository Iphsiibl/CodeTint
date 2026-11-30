import { describe, expect, it } from 'vitest'
import { getGrammar } from './helpers/grammar'
import { analyze } from '../src/core/analyze'
import type { SemanticRole } from '../src/core/types'

/**
 * The role taxonomy, pinned.
 *
 * Each case names the tokens it cares about, so a token that appears twice in
 * the same source is unambiguous: `occurrence` says which one is under test.
 * Every expectation here is a decision the taxonomy makes, not an observation
 * of what the analyser happens to do.
 */
type RoleCase = {
  name: string
  source: string
  expected: ReadonlyArray<{
    token: string
    role: SemanticRole
    occurrence?: number
  }>
}

const CASES: readonly RoleCase[] = [
  {
    name: 'a function declaration introduces a definition',
    source: 'function alpha() {}\n',
    expected: [{ token: 'alpha', role: 'definition' }],
  },
  {
    name: 'calling it is a call',
    source: 'function alpha() {}\nalpha()\n',
    expected: [{ token: 'alpha', role: 'call', occurrence: 2 }],
  },
  {
    name: 'a plain binding is a variable, not a definition',
    source: 'const beta = 1\n',
    expected: [{ token: 'beta', role: 'variable' }],
  },
  {
    name: 'a parameter is a parameter',
    source: 'function gamma(delta: string) {}\n',
    expected: [{ token: 'delta', role: 'parameter' }],
  },
  {
    name: 'an imported name is an import',
    source: "import { epsilon } from 'mod'\n",
    expected: [{ token: 'epsilon', role: 'import' }],
  },
  {
    name: 'a re-exported name is an export',
    source: 'const zeta = 1\nexport { zeta }\n',
    expected: [{ token: 'zeta', role: 'export', occurrence: 2 }],
  },
  {
    name: 'an exported binding keeps the role of what it is',
    // The taxonomy gives one role to a token. `export const zeta = 1` names a
    // binding, and a binding is a `variable`; the `export` role marks a name
    // that an export statement passes on (`export { zeta }`). The outline
    // channel is where the set of exports is listed.
    source: 'export const zeta = 1\n',
    expected: [{ token: 'zeta', role: 'variable' }],
  },
  {
    name: 'a class is a definition',
    source: 'class Eta {}\n',
    expected: [{ token: 'Eta', role: 'definition' }],
  },
  {
    name: 'a type annotation is a type reference',
    source: 'const theta: Eta = null as never\n',
    expected: [{ token: 'Eta', role: 'type-reference' }],
  },
  {
    name: 'a member access is a property',
    source: 'iota.value\n',
    expected: [{ token: 'value', role: 'property' }],
  },
  {
    name: 'a constructor is a type reference',
    source: 'new Kappa()\n',
    expected: [{ token: 'Kappa', role: 'type-reference' }],
  },
  {
    name: 'a type alias is a definition',
    source: 'type Lambda = string\n',
    expected: [{ token: 'Lambda', role: 'definition' }],
  },
  {
    name: 'an interface member is a definition',
    source: 'interface Mu { nu: string }\n',
    expected: [{ token: 'nu', role: 'definition' }],
  },
  {
    name: 'an enum member is a definition',
    source: 'enum Xi { Omicron }\n',
    expected: [{ token: 'Omicron', role: 'definition' }],
  },
  {
    name: 'an enum member with a value is a definition',
    source: 'enum Pi { Rho = 1 }\n',
    expected: [{ token: 'Rho', role: 'definition' }],
  },
  {
    name: 'literals carry their own roles',
    source: "const sigma = 'text'\nconst tau = 42\nconst upsilon = true\nconst phi = null\n",
    expected: [
      { token: 'text', role: 'string' },
      { token: '42', role: 'number' },
      { token: 'true', role: 'boolean' },
      { token: 'null', role: 'null' },
    ],
  },
  {
    name: 'a comment is a comment',
    source: '// chi\n',
    expected: [{ token: 'chi', role: 'comment' }],
  },
  {
    name: 'a type parameter is a definition',
    source: 'function psi<Omega>(value: Omega): Omega { return value }\n',
    expected: [{ token: 'Omega', role: 'definition' }],
  },
  {
    name: 'undefined is a variable, not a null',
    source: 'const digamma = undefined\n',
    expected: [{ token: 'undefined', role: 'variable' }],
  },
]

describe('the role taxonomy', () => {
  for (const testCase of CASES) {
    it(testCase.name, () => {
      const result = analyze(testCase.source, 'typescript', getGrammar())
      for (const expectation of testCase.expected) {
        const matches = result.segments.filter((candidate) =>
          testCase.source.slice(candidate.start, candidate.end).includes(expectation.token),
        )
        const segment = matches[(expectation.occurrence ?? 1) - 1]
        expect(segment, `no segment for ${expectation.token}`).toBeDefined()
        expect(segment?.role, expectation.token).toBe(expectation.role)
      }
    })
  }
})
