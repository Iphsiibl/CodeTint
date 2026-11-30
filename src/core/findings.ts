/**
 * The findings: the problems the syntax tree shows.
 *
 * A finding is one problem, found by one rule, over the syntax tree. The
 * rules are a THIRD query stack, compiled apart from the tint rules and from
 * the outline rules: the tint paints the leaves, the outline captures the
 * definition sites, and the findings capture the constructs the rules look
 * at. The three are never merged.
 *
 * This module knows what a control construct is, what a function is and what
 * a parameter is, because those are the things the rules are about. It does
 * NOT know what they are called: that is per language, and it lives in the
 * query file. The query says "this node is a control construct"; this module
 * says "a control construct is a level of nesting".
 *
 * The rules are measured over the tree, never over the text. A `var` is a
 * declaration with a `var` keyword in it, not the three letters in a row: the
 * prototype measured the difference over the corpus, where the text matched
 * 1,237 `var`s and the tree found 459. The one rule that reads text is the
 * marker rule, and it reads the text of a comment the tree has already found.
 */
import type { LineIndex } from './lineIndex'
import type { Finding, FindingFacts, FindingKind, FindingRule, FindingSeverity } from './types'

/** The prefix every capture of the findings stack carries. */
const FINDING_PREFIX = 'finding.'

/**
 * The capture names the finding rules understand.
 *
 * A query file may capture these and nothing else: a capture the rules do not
 * know is a capture no rule reads, which is a rule that does not do what it
 * says. The test that guards this list is the query file's own test.
 */
export const FINDING_CAPTURES = [
  'control',
  'function',
  'else-branch',
  'comment',
  'catch-body',
  'parameter',
  'parameters',
  'var',
  'console',
  'loose-equality',
] as const

export type FindingCapture = (typeof FINDING_CAPTURES)[number]

/**
 * The kind of construct a capture names, if the rules know it.
 *
 * A capture name that no rule reads is a rule that does not do what it says,
 * so the query file's own test asks this question of every capture it uses.
 */
export function findingCaptureFor(captureName: string): FindingCapture | null {
  if (!captureName.startsWith(FINDING_PREFIX)) return null
  const kind = captureName.slice(FINDING_PREFIX.length)
  return (FINDING_CAPTURES as readonly string[]).includes(kind) ? (kind as FindingCapture) : null
}

/** A tree-sitter node, as much of it as the findings need. */
export type FindingSite = {
  id: number
  startIndex: number
  endIndex: number
  /** The source text of the node. */
  text: string
  /** How many children the node has, named and anonymous alike. */
  childCount: number
  child(index: number): FindingSite | null
  /** How many named children the node has. */
  namedChildCount: number
  namedChild(index: number): FindingSite | null
}

/** One match of the findings query. */
export type FindingMatch = {
  captures: readonly { name: string; node: FindingSite }[]
}

/** A query that finds the constructs the rules look at. */
export type FindingQuery = {
  matches(node: FindingSite): readonly FindingMatch[]
}

/**
 * What each rule is.
 *
 * The severity follows the tiering the spec publishes: `concern` fires on
 * under 2 % of files and is near-always a real problem, `warning` fires on
 * under 15 % of files and is actionable, and `info` is advice, or style only,
 * or fires on a large share of files.
 *
 * The limit is the value the rule compares what it measured against. It is
 * here and not in the rule's code, because the threshold is the rule's
 * promise: a finding carries the limit it broke.
 */
type RuleSpec = {
  severity: FindingSeverity
  kind: FindingKind
  /** The value the rule compares what it measured against, when it has one. */
  limit?: number
}

const RULES: Record<FindingRule, RuleSpec> = {
  'deep-nesting': { severity: 'warning', kind: 'smell', limit: 4 },
  'long-line': { severity: 'info', kind: 'smell', limit: 120 },
  'long-function': { severity: 'info', kind: 'smell', limit: 150 },
  'long-parameter-list': { severity: 'warning', kind: 'smell', limit: 6 },
  'loose-equality': { severity: 'warning', kind: 'smell' },
  'console-statement': { severity: 'warning', kind: 'smell' },
  'todo-comment': { severity: 'info', kind: 'marker' },
  'empty-catch': { severity: 'concern', kind: 'smell' },
  'var-declaration': { severity: 'concern', kind: 'smell' },
}

/**
 * The markers a comment can carry.
 *
 * A marker is a note the author left for themselves. It is reported apart
 * from the smells, so that it cannot dilute their trip rate.
 *
 * The tree decides what a comment is: only a comment node is looked at, so
 * the word is never found in a string or in an identifier. The word itself is
 * text, because no grammar has a node for "TODO". The prototype measured it
 * the same way, which is why the counts agree.
 */
const MARKER = /\b(TODO|FIXME|HACK)\b/

/**
 * The places the captured nodes are kept.
 *
 * The names are the capture names the rules know, so a capture with no place
 * here does not compile. That is the point: a switch that could be forgotten
 * was one place the query file and the rules could drift apart.
 */
type CapturePlace =
  | 'control'
  | 'function'
  | 'elseBranch'
  | 'comment'
  | 'catchBody'
  | 'parameter'
  | 'parameters'
  | 'var'
  | 'console'
  | 'looseEquality'

/** Where the nodes of each capture are kept. */
const CAPTURE_PLACES: Record<FindingCapture, CapturePlace> = {
  control: 'control',
  function: 'function',
  'else-branch': 'elseBranch',
  comment: 'comment',
  'catch-body': 'catchBody',
  parameter: 'parameter',
  parameters: 'parameters',
  var: 'var',
  console: 'console',
  'loose-equality': 'looseEquality',
}

/**
 * The nodes the query captured, by the kind of construct they are.
 *
 * Every place holds a map from node id to node: the control constructs, the
 * functions, the branches of an `else`, the comments, the bodies of the
 * catches, the parameters, the parameter lists, the `var` keywords, the
 * `console` objects and the loose comparisons.
 */
type Captures = Record<CapturePlace, Map<number, FindingSite>>

/**
 * Find the problems in a syntax tree.
 *
 * The findings come back in the order they sit in the source, so that the
 * list reads the way the file does.
 */
export function buildFindings(root: FindingSite, query: FindingQuery, index: LineIndex): Finding[] {
  const captures = collectCaptures(query, root)
  const findings: Finding[] = []
  const functions = new Map<number, FunctionRecord>()

  // The long lines are a property of the source rather than of the tree, so
  // they are found by walking the lines - which the line index already knows.
  const lineLimit = RULES['long-line'].limit!
  for (let line = 1; line <= index.lineCount(); line += 1) {
    const length = index.lineLength(line)
    if (length <= lineLimit) continue
    const start = index.lineStart(line)
    findings.push(
      finding('long-line', start, start + length, line, { actual: length, limit: lineLimit }),
    )
  }

  // The rules over the tree.
  walk(root, captures, index, findings, functions)

  // The parameters of a function are counted while the tree is walked, so the
  // rule that uses the count runs after the walk.
  const parameterLimit = RULES['long-parameter-list'].limit!
  for (const record of functions.values()) {
    if (record.parameters <= parameterLimit) continue
    const node = record.parameterList ?? record.node
    findings.push(
      finding(
        'long-parameter-list',
        node.startIndex,
        node.endIndex,
        index.lineAt(node.startIndex),
        { actual: record.parameters, limit: parameterLimit },
      ),
    )
  }

  // The rules over the captured nodes.
  addFindings('loose-equality', captures.looseEquality.values(), index, findings)
  addFindings('console-statement', captures.console.values(), index, findings)
  addFindings('var-declaration', captures.var.values(), index, findings)
  addFindings('todo-comment', markerComments(captures.comment), index, findings)
  addFindings('empty-catch', emptyCatches(captures), index, findings)

  return findings.sort(
    (left, right) =>
      left.start - right.start || left.end - right.end || left.rule.localeCompare(right.rule),
  )
}

/** Group every capture by the kind of construct it names. */
function collectCaptures(query: FindingQuery, root: FindingSite): Captures {
  const captures: Captures = {
    control: new Map(),
    function: new Map(),
    elseBranch: new Map(),
    comment: new Map(),
    catchBody: new Map(),
    parameter: new Map(),
    parameters: new Map(),
    var: new Map(),
    console: new Map(),
    looseEquality: new Map(),
  }
  for (const match of query.matches(root)) {
    for (const capture of match.captures) {
      // A capture no rule reads is ignored here; the drift test is what says
      // so out loud.
      const kind = findingCaptureFor(capture.name)
      if (kind === null) continue
      captures[CAPTURE_PLACES[kind]].set(capture.node.id, capture.node)
    }
  }
  return captures
}

/**
 * Add a finding for each of the captured nodes.
 *
 * The rules that fire on a node all say the same thing about where it is, so
 * they share one walk of the captured nodes.
 */
function addFindings(
  rule: FindingRule,
  nodes: Iterable<FindingSite>,
  index: LineIndex,
  findings: Finding[],
): void {
  for (const node of nodes) {
    findings.push(finding(rule, node.startIndex, node.endIndex, index.lineAt(node.startIndex), {}))
  }
}

/** The comments that carry a marker. */
function markerComments(comments: ReadonlyMap<number, FindingSite>): FindingSite[] {
  const marked: FindingSite[] = []
  for (const node of comments.values()) {
    if (MARKER.test(node.text)) marked.push(node)
  }
  return marked
}

/** The catch bodies that hold nothing. */
function emptyCatches(captures: Captures): FindingSite[] {
  const empty: FindingSite[] = []
  for (const node of captures.catchBody.values()) {
    if (isEmptyBody(node, captures.comment)) empty.push(node)
  }
  return empty
}

/** What a walk learned about one function. */
type FunctionRecord = {
  node: FindingSite
  /** How many parameters the function takes. */
  parameters: number
  /** The parameter list, when the function has one. */
  parameterList: FindingSite | null
}

/**
 * Walk the tree, counting the nesting and measuring the functions.
 *
 * A control construct is one level of nesting, and a function is a fresh
 * start: what is nested inside it is counted from zero again. An `if` in the
 * branch of an `else` continues the level it was given rather than opening a
 * deeper one - an `else if` is one decision, not two.
 */
function walk(
  root: FindingSite,
  captures: Captures,
  index: LineIndex,
  findings: Finding[],
  functions: Map<number, FunctionRecord>,
): void {
  const nestingLimit = RULES['deep-nesting'].limit!
  const functionLimit = RULES['long-function'].limit!

  /** Visit a node. `level` is the nesting level the node's children inherit. */
  const visit = (node: FindingSite, level: number): void => {
    const isFunction = captures.function.has(node.id)
    // The children of a function start again from the top.
    const childLevel = isFunction ? 0 : level
    if (isFunction) {
      const record: FunctionRecord = { node, parameters: 0, parameterList: null }
      functions.set(node.id, record)
      measureParameters(node, captures, record)
      const lines = index.lineAt(node.endIndex - 1) - index.lineAt(node.startIndex) + 1
      if (lines > functionLimit) {
        findings.push(
          finding('long-function', node.startIndex, node.endIndex, index.lineAt(node.startIndex), {
            actual: lines,
            limit: functionLimit,
          }),
        )
      }
    }

    // The branch of an `else` does not open a level of its own.
    const inElse = captures.elseBranch.has(node.id)

    for (let position = 0; position < node.childCount; position += 1) {
      const child = node.child(position)
      if (child === null) continue

      if (captures.control.has(child.id)) {
        const nested = inElse ? level : childLevel + 1
        if (nested >= nestingLimit) {
          findings.push(
            finding(
              'deep-nesting',
              child.startIndex,
              child.endIndex,
              index.lineAt(child.startIndex),
              { actual: nested, limit: nestingLimit },
            ),
          )
        }
        visit(child, inElse ? level : nested)
        continue
      }
      visit(child, childLevel)
    }
  }

  visit(root, 0)
}

/**
 * How many parameters a function takes.
 *
 * The parameters are the ones in the function's OWN parameter list. A list
 * that belongs to a type annotation - the shape of a callback, say - is a
 * parameter list too, but it is not the function's: a function that takes a
 * callback takes one parameter, however many the callback takes.
 */
function measureParameters(node: FindingSite, captures: Captures, record: FunctionRecord): void {
  for (let position = 0; position < node.childCount; position += 1) {
    const child = node.child(position)
    if (child === null) continue

    // The parameter list of the function itself.
    if (captures.parameters.has(child.id)) {
      record.parameterList = child
      record.parameters = countParameters(child, captures)
      return
    }

    // A single parameter without brackets, the way an arrow function may be
    // written.
    if (captures.parameter.has(child.id)) {
      record.parameterList = child
      record.parameters = 1
      return
    }
  }
}

/** How many of a parameter list's children are parameters. */
function countParameters(list: FindingSite, captures: Captures): number {
  let count = 0
  for (let position = 0; position < list.childCount; position += 1) {
    const child = list.child(position)
    if (child === null) continue
    if (captures.parameter.has(child.id)) count += 1
  }
  return count
}

/**
 * Whether a catch holds nothing.
 *
 * A catch whose body is a comment is empty: the author meant to come back to
 * it, and nothing was handled. A catch whose body is an error node is not
 * empty, because the parser did not read it.
 */
function isEmptyBody(body: FindingSite, comments: ReadonlyMap<number, FindingSite>): boolean {
  for (let position = 0; position < body.namedChildCount; position += 1) {
    const child = body.namedChild(position)
    if (child === null) continue
    if (!comments.has(child.id)) return false
  }
  return true
}

/** Build a finding. The rule says how serious it is and how it is meant. */
function finding(
  rule: FindingRule,
  start: number,
  end: number,
  line: number,
  facts: FindingFacts,
): Finding {
  const spec = RULES[rule]
  return { rule, severity: spec.severity, kind: spec.kind, facts, start, end, line }
}
