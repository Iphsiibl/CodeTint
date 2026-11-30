import { describe, expect, it } from 'vitest'
import { rewriteQuery } from '../src/core/queryRewrite'

describe('rewriteQuery', () => {
  it('turns #lua-match? into #match?', () => {
    const rewritten = rewriteQuery('((identifier) @type (#lua-match? @type "^[A-Z]"))')
    expect(rewritten).not.toContain('#lua-match?')
    expect(rewritten).toContain('#match?')
  })

  it('rewrites the Lua constant pattern into a JavaScript regular expression', () => {
    const rewritten = rewriteQuery(
      '((identifier) @constant (#lua-match? @constant "^_*[A-Z][A-Z%d_]*$"))',
    )
    // The .scm file must carry `\\d`, because the query parser turns `\\` into
    // `\` and DROPS the backslash of any other escape.
    expect(rewritten).toContain('^_*[A-Z][A-Z\\\\d_]*$')
  })

  it('rewrites the Lua doc-comment pattern', () => {
    const rewritten = rewriteQuery('((comment) @doc (#lua-match? @doc "^/[*][*][^*].*[*]/$"))')
    expect(rewritten).toContain('^/\\\\*\\\\*[^\\\\*].*\\\\*/$')
  })

  it('drops a #set! directive', () => {
    const rewritten = rewriteQuery('((identifier) @x (#set! "priority" 105))')
    expect(rewritten).not.toContain('#set!')
  })

  it('drops a three-operand #set! directive', () => {
    const rewritten = rewriteQuery('((identifier) @x (#set! @x injection.language "html"))')
    expect(rewritten).not.toContain('#set!')
    expect(rewritten).not.toContain('()')
  })

  it('leaves an ordinary query alone', () => {
    const source = '((identifier) @variable (#any-of? @variable "a" "b"))'
    expect(rewriteQuery(source)).toBe(source)
  })
})
