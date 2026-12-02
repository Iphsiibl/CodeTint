/**
 * The fixtures the finding rules are tested against for CSS.
 *
 * Each fixture is a small stylesheet built to trip one rule and nothing
 * else, so that a test can say which rule fired rather than only that
 * something did. The clean stylesheet trips nothing at all: a rule that
 * fires on it is a rule that over-reports.
 *
 * CSS has two of the nine rules: `long-line` and `todo-comment`. The other
 * seven name constructs a stylesheet does not have - control flow,
 * functions, parameter lists, `==`, `console`, `catch` and `var` - and a
 * rule about a construct that is not there can never fire.
 *
 * The expectations live beside this file, in `css-findings.expected.json`.
 */

/** One line of 122 characters: the rule fires on anything over 120. */
export const LONG_LINE = `.a {
  color: "${'x'.repeat(110)}";
}
`

/** A comment that leaves a marker behind. */
export const TODO_COMMENT = `/* TODO: replace the placeholder */
.a {
  color: red;
}
`

/** A stylesheet with nothing wrong with it. */
export const CLEAN_STYLESHEET = `.a {
  color: red;
}
`

/** Every fixture, with the rule it was built for. */
export const FINDING_FIXTURES = [
  { rule: 'long-line', source: LONG_LINE },
  { rule: 'todo-comment', source: TODO_COMMENT },
] as const
