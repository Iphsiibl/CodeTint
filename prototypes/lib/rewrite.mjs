/**
 * Rewrites community query files (nvim-treesitter / Helix) so they compile and
 * behave correctly under web-tree-sitter 0.27.2.
 *
 * Measured facts (prototypes/d1c-predicate-support.mjs, prototypes/d1e-directive-compat.mjs):
 *
 *  1. web-tree-sitter implements #eq?, #not-eq?, #any-eq?, #any-not-eq?, #match?,
 *     #not-match?, #any-match?, #any-of?, #not-any-of?, #is?, #is-not?, #set!.
 *  2. Any OTHER operator compiles without error and is then IGNORED (it never
 *     filters a match). That is a silent behaviour change, not an error.
 *  3. #lua-match? is such an ignored operator. nvim/helix use it for
 *     case-based colouring, so it MUST be rewritten to #match? or those
 *     captures fire unconditionally.
 *  4. #set! in nvim form is `(#set! @capture key "value")` (3 operands).
 *     web-tree-sitter's parseSetDirective accepts only 1-2 operands and REJECTS
 *     the capture form at Query construction time.
 *  5. Query string literals decode `\\` to `\` but silently DROP the backslash
 *     of any other escape (`\*` becomes `*`). Regexes that need a literal
 *     backslash must therefore be written `\\*` in the .scm file.
 */
const LUA_PATTERNS = [
  // constant / type heuristics
  { lua: '^_*[A-Z][A-Z%d_]*$', re: '^_*[A-Z][A-Z\\\\d_]*$' },
  { lua: '^[A-Z]', re: '^[A-Z]' },
  // doc comment
  { lua: '^/[*][*][^*].*[*]/$', re: '^/\\\\*\\\\*[^\\\\*].*\\\\*/$' },
  // css custom properties
  { lua: '^[-][-]', re: '^--' },
]

export function rewriteLuaPatterns(source) {
  let out = source
  for (const { lua, re } of LUA_PATTERNS) {
    out = out.split(`"${lua}"`).join(`"${re}"`)
  }
  return out
}

/**
 * Drop every `#set!` directive.
 *
 * nvim/helix use `#set!` to attach metadata to a match: `priority`,
 * `conceal`, `injection.language`, `definition.var.scope`. None of it
 * changes WHICH nodes a query matches, and web-tree-sitter rejects most of
 * the forms outright:
 *
 *   `(#set! @capture key "value")`  -> "Wrong number of arguments to `#set!`.
 *                                       Expected 1 or 2. Got 3."
 *   `(#set! url @capture)`           -> "Arguments to `#set!` predicate must
 *                                       be strings."
 *
 * The role model resolves capture priority itself (see lib/roles.mjs tier
 * table), so the metadata is redundant. Nested-language injection (a
 * `<script>` block parsed as JavaScript) is a separate feature and is not
 * part of the v1 tint channel.
 */
export function rewriteSetDirectives(source) {
  return source
    .replace(/\(\s*#set![^()]*\)/g, '')
    // a group that lost its only child is now `()` - remove it too
    .replace(/\(\s*\)/g, '')
}

/** rewrite a community query file for web-tree-sitter */
export function rewriteQuery(source) {
  return rewriteSetDirectives(rewriteLuaPatterns(source.replace(/#lua-match\?/g, '#match?')))
}

/** predicates web-tree-sitter actually evaluates */
export const SUPPORTED = new Set([
  'eq?', 'not-eq?', 'any-eq?', 'any-not-eq?', 'match?', 'not-match?', 'any-match?',
  'any-of?', 'not-any-of?', 'is?', 'is-not?', 'set!',
])

/**
 * Predicates that compile but are silently ignored - they change the RESULT of
 * a query, so every one of them must be rewritten away or the colouring is wrong.
 */
export const SILENTLY_IGNORED = new Set(['lua-match?', 'offset!', 'set-lang-from-info-string!'])

export function predicateAudit(source) {
  const used = [...new Set([...source.matchAll(/#([\w!?-]+)/g)].map((m) => m[1]))]
  return {
    used,
    unsupported: used.filter((p) => !SUPPORTED.has(p)),
    silentlyIgnored: used.filter((p) => SILENTLY_IGNORED.has(p)),
  }
}
