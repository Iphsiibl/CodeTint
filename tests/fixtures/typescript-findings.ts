/**
 * The fixtures the finding rules are tested against.
 *
 * Each fixture is a small module built to trip one rule and nothing else, so
 * that a test can say which rule fired rather than only that something did.
 * The clean module trips nothing at all: a rule that fires on it is a rule
 * that over-reports.
 *
 * The expectations live beside this file, in `typescript-findings.expected.json`.
 */

/** Four levels of nested decisions: the rule fires on the fourth. */
export const DEEP_NESTING = `export function nested(value: number): number {
  if (value > 0) {
    if (value > 1) {
      if (value > 2) {
        if (value > 3) {
          return value
        }
      }
    }
  }
  return 0
}
`

/** One line of 126 characters: the rule fires on anything over 120. */
export const LONG_LINE = `export const longLine = "${'x'.repeat(100)}"`

/**
 * A function of 162 lines: the rule fires on anything over 150.
 *
 * The body is repeated rather than written out, because the length is what
 * the rule measures and the words in it are not.
 */
export const LONG_FUNCTION = `export function longFunction(): void {
${Array.from({ length: 160 }, (_, index) => `  const value${index} = ${index};`).join('\n')}
}`

/** Seven parameters: the rule fires on more than six. */
export const LONG_PARAMETER_LIST = `export function manyParameters(
  one: number,
  two: number,
  three: number,
  four: number,
  five: number,
  six: number,
  seven: number,
): number {
  return one + two + three + four + five + six + seven
}
`

/** A loose comparison between two strings. */
export const LOOSE_EQUALITY = `export function looseEquality(left: string, right: string): boolean {
  return left == right
}
`

/** A statement written to the console. */
export const CONSOLE_STATEMENT = `export function usesConsole(): void {
  console.log('hello')
}
`

/** A comment that leaves a marker behind. */
export const TODO_COMMENT = `// TODO: replace the placeholder
export function placeholder(): number {
  return 0
}
`

/** A catch that handles nothing. */
export const EMPTY_CATCH = `export function swallowsErrors(): void {
  try {
    doWork()
  } catch (error) {
  }
}
`

/** A declaration with the `var` keyword in it. */
export const VAR_DECLARATION = `export function usesVar(): number {
  var total = 0
  return total
}
`

/** A module with nothing wrong with it. */
export const CLEAN_MODULE = `export function add(left: number, right: number): number {
  return left + right
}

export const double = (value: number): number => value * 2
`

/** Every fixture, with the rule it was built for. */
export const FINDING_FIXTURES = [
  { rule: 'deep-nesting', source: DEEP_NESTING },
  { rule: 'long-line', source: LONG_LINE },
  { rule: 'long-function', source: LONG_FUNCTION },
  { rule: 'long-parameter-list', source: LONG_PARAMETER_LIST },
  { rule: 'loose-equality', source: LOOSE_EQUALITY },
  { rule: 'console-statement', source: CONSOLE_STATEMENT },
  { rule: 'todo-comment', source: TODO_COMMENT },
  { rule: 'empty-catch', source: EMPTY_CATCH },
  { rule: 'var-declaration', source: VAR_DECLARATION },
] as const
