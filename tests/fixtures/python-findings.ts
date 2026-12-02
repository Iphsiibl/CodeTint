/**
 * The fixtures the finding rules are tested against for Python.
 *
 * Each fixture is a small module built to trip one rule and nothing else, so
 * that a test can say which rule fired rather than only that something did.
 * The clean module trips nothing at all: a rule that fires on it is a rule
 * that over-reports.
 *
 * Python has five of the nine rules: `deep-nesting`, `long-line`,
 * `long-function`, `long-parameter-list` and `todo-comment`. The other four -
 * `var-declaration`, `empty-catch`, `console-statement` and `loose-equality` -
 * name constructs Python does not have, and a rule about a construct that is
 * not there can never fire.
 *
 * The expectations live beside this file, in `python-findings.expected.json`.
 */

/** Four levels of nested decisions: the rule fires on the fourth. */
export const DEEP_NESTING = `def nested(value):
    if value > 0:
        if value > 1:
            if value > 2:
                if value > 3:
                    return value
    return 0
`

/** One line of 124 characters: the rule fires on anything over 120. */
export const LONG_LINE = `long_line = "${'x'.repeat(110)}"`

/**
 * A function of 161 lines: the rule fires on anything over 150.
 *
 * The body is repeated rather than written out, because the length is what
 * the rule measures and the words in it are not. Python needs no closing
 * line, so the function is one line shorter than the TypeScript one.
 */
export const LONG_FUNCTION = `def long_function():
${Array.from({ length: 160 }, (_, index) => `    value${index} = ${index}`).join('\n')}
`

/** Seven parameters: the rule fires on more than six. */
export const LONG_PARAMETER_LIST = `def many_parameters(one, two, three, four, five, six, seven):
    return one + two + three + four + five + six + seven
`

/** A comment that leaves a marker behind. */
export const TODO_COMMENT = `# TODO: replace the placeholder
def placeholder():
    return 0
`

/** A module with nothing wrong with it. */
export const CLEAN_MODULE = `def add(left, right):
    return left + right


def double(value):
    return value * 2
`

/** Every fixture, with the rule it was built for. */
export const FINDING_FIXTURES = [
  { rule: 'deep-nesting', source: DEEP_NESTING },
  { rule: 'long-line', source: LONG_LINE },
  { rule: 'long-function', source: LONG_FUNCTION },
  { rule: 'long-parameter-list', source: LONG_PARAMETER_LIST },
  { rule: 'todo-comment', source: TODO_COMMENT },
] as const
