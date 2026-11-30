/**
 * Rewrites the vendored community query files so they compile and behave
 * correctly under web-tree-sitter 0.27.2.
 *
 * Measured facts (evidence report, section D1):
 *
 *  1. web-tree-sitter evaluates `#eq?`, `#not-eq?`, `#any-eq?`, `#any-not-eq?`,
 *     `#match?`, `#not-match?`, `#any-match?`, `#any-of?`, `#not-any-of?`,
 *     `#is?`, `#is-not?` and `#set!`.
 *  2. Any OTHER operator compiles without error and is then IGNORED - it never
 *     filters a match. That is a silent behaviour change, not an error.
 *  3. `#lua-match?` is such an ignored operator. The community sets use it for
 *     case-based colouring, so it MUST be rewritten to `#match?` or those
 *     captures fire unconditionally.
 *  4. `#set!` in the community form is `(#set! @capture key "value")` (three
 *     operands). web-tree-sitter's parseSetDirective accepts only one or two
 *     operands and REJECTS the capture form at Query construction time:
 *     "Wrong number of arguments to `#set!` predicate. Expected 1 or 2. Got 3."
 *  5. Query string literals decode `\\` to `\` but silently DROP the backslash
 *     of any other escape (`\*` becomes `*`). A regex that needs a literal
 *     backslash must therefore be written `\\*` in the .scm file.
 */

/**
 * The four Lua patterns the community sets use, and their JavaScript
 * equivalents.
 *
 * The replacement is written as it must appear in the .scm file, so the
 * backslashes are doubled: the query parser turns `\\` into `\` and drops the
 * backslash of any other escape.
 */
const LUA_PATTERNS: ReadonlyArray<{ lua: string; re: string }> = [
  // constant / type heuristics
  { lua: '^_*[A-Z][A-Z%d_]*$', re: '^_*[A-Z][A-Z\\\\d_]*$' },
  { lua: '^[A-Z]', re: '^[A-Z]' },
  // doc comment
  { lua: '^/[*][*][^*].*[*]/$', re: '^/\\\\*\\\\*[^\\\\*].*\\\\*/$' },
  // css custom properties
  { lua: '^[-][-]', re: '^--' },
]

function rewriteLuaPatterns(source: string): string {
  let out = source
  for (const { lua, re } of LUA_PATTERNS) {
    out = out.split(`"${lua}"`).join(`"${re}"`)
  }
  return out
}

/**
 * Drop every `#set!` directive.
 *
 * The community sets use `#set!` to attach metadata to a match: `priority`,
 * `conceal`, `injection.language`, `definition.var.scope`. None of it changes
 * WHICH nodes a query matches, and web-tree-sitter rejects most of the forms
 * outright. The role model resolves capture priority itself (see the tier
 * table in `roles.ts`), so the metadata is redundant.
 */
function rewriteSetDirectives(source: string): string {
  return (
    source
      .replace(/\(\s*#set![^()]*\)/g, '')
      // a group that lost its only child is now `()` - remove it too
      .replace(/\(\s*\)/g, '')
  )
}

/** Rewrite one community query file for web-tree-sitter. */
export function rewriteQuery(source: string): string {
  return rewriteSetDirectives(rewriteLuaPatterns(source.replace(/#lua-match\?/g, '#match?')))
}

/**
 * The query predicates web-tree-sitter evaluates.
 *
 * Anything else compiles and is then ignored, which is why the audit below
 * exists: a rule that uses one of these does not do what it says.
 */
export const SUPPORTED_PREDICATES: ReadonlySet<string> = new Set([
  'eq?',
  'not-eq?',
  'any-eq?',
  'any-not-eq?',
  'match?',
  'not-match?',
  'any-match?',
  'any-of?',
  'not-any-of?',
  'is?',
  'is-not?',
  'set!',
])

export type PredicateAudit = {
  /** Every predicate the query uses, by name. */
  used: string[]
  /** The predicates web-tree-sitter would ignore. */
  unsupported: string[]
}

/**
 * Report which predicates a query uses, and which of them the binding would
 * silently ignore.
 *
 * The audit runs on the REWRITTEN source, because that is what the binding
 * compiles: a `#lua-match?` that the rewrite turned into `#match?` is
 * supported, and a `#set!` the rewrite deleted is not used at all.
 */
export function auditPredicates(source: string): PredicateAudit {
  const used = new Set<string>()
  const unsupported = new Set<string>()
  for (const match of source.matchAll(/#([A-Za-z][\w-]*[?!])/g)) {
    const name = match[1]
    if (!name) continue
    used.add(name)
    if (!SUPPORTED_PREDICATES.has(name)) unsupported.add(name)
  }
  return { used: [...used].sort(), unsupported: [...unsupported].sort() }
}
