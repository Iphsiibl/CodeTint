# Implementation plan — issue #7 "Support JavaScript"

## What the ticket asks for

- [x] JavaScript is parsed and coloured
- [x] The outline, the findings and the formatting are all available for JavaScript
- [x] The JavaScript role rules are the project's own and compile against the JavaScript grammar
- [x] The role mapping agrees with the TypeScript compiler API on at least 98 % of tokens over JavaScript files
- [x] A fixture suite pins the expected roles for JavaScript

## Measured facts that shape the work

- The TypeScript authored query files **do not compile** against the JavaScript
  grammar: `import_require_clause` (tint, outline) and `required_parameter`
  (findings) are TypeScript-only node names. So JavaScript needs its own
  authored rules: `javascript.scm`, `javascript-outline.scm`,
  `javascript-findings.scm`.
- The JavaScript grammar names things differently from the TypeScript one:
  - a class name is an `identifier`, not a `type_identifier`
  - a class field is a `field_definition` whose name is under `property`, not `name`
  - the super class is a `class_heritage`, not an `extends_clause`
  - `lexical_declaration` carries a `kind` field; the TypeScript file's
    `"const"` child form also compiles here, and that form is used so the two
    files read the same way
  - `export_specifier` / `import_specifier` carry `name` and `alias` fields
- The community ECMA set's capitalised-identifier heuristic
  (`((identifier) @type (#lua-match? @type "^[A-Z]"))`) reads the SPELLING of a
  name, not the tree around it. Measured: keeping it painted every capitalised
  builtin global as a type, and the compiler API calls those plain values. It
  is restricted away in JavaScript too, so that the rules that DO read the
  tree — a `new` expression is a constructor, a class heritage is a class
  reference — carry the signal.
- The JavaScript grammar has no `predefined_type`, so `type.builtin` cannot be
  restricted to it the way TypeScript does; it is restricted away entirely,
  for the same reason as the heuristic above.
- The community locals set also uses `local.definition.var` for a member an
  assignment writes to (`this.foo = 1`). That is a property, and the compiler
  API calls it one, so the capture is restricted to `identifier`.
- **A `.js` file can hold JSX, and the JavaScript grammar parses it.** The
  grammar has the `jsx_*` nodes, the community `javascript__highlights.scm`
  starts with `; inherits: ecma,jsx`, and the compiler API reads a `.js` file
  with JSX enabled (`ScriptKind.JS` maps to `LanguageVariant.JSX`). Without the
  JSX queries a `<div className="x">` in a `.js` file left its delimiters and
  text as unroled gaps and painted the tag as a variable. So the JavaScript
  stack takes `jsx__highlights.scm`, and the JSX role rules moved out of
  `tsx.scm` into `jsx.scm`, which both stacks load: JSX is a syntax, not a
  language, and the node names are the same in the two grammars — the same
  division the registry already draws for the ECMA files.

## The work

1. `src/core/types.ts` — add `javascript` to `LanguageId`.
2. `src/core/grammarRegistry.ts` — add the JavaScript grammar entry: wasm,
   tint/outline/finding query stacks, restrictions; map it to the `javascript`
   format language. The ECMA query-file lists become shared constants, so the
   TypeScript and JavaScript entries name the same files instead of repeating
   them.
3. `config/assets.ts` — ship the JavaScript wasm and the JavaScript query files.
4. `src/core/queries/authored/javascript.scm` — the project's own role rules.
5. `src/core/queries/authored/jsx.scm` — the JSX role rules, renamed from
   `tsx.scm` and now loaded by both the TSX and the JavaScript stack.
6. `src/core/queries/authored/javascript-outline.scm` — the outline rules.
7. `src/core/queries/authored/javascript-findings.scm` — the finding rules.
8. `src/i18n/messages.ts` — the language name in both locales.
9. `tests/javascript.test.ts` + `tests/fixtures/javascript-module.js` +
   `tests/fixtures/javascript-module.expected.json`, and the same pair for a
   file that holds JSX — the fixture suite.
10. `tests/oracle.test.ts` + `tests/helpers/oracle.ts` — the compiler-API
    agreement over JavaScript files, which now reads a `.js` file as JavaScript.
11. `tests/helpers/corpus.ts` — where the JavaScript corpus lives.
12. `tests/authoredQueries.test.ts`, `tests/findingsQuery.test.ts` — the new
    authored files are held to the same rules as the TypeScript ones.
13. `tests/helpers/source.ts` — the segment and outline lookups the three
    fixture suites had each written for themselves, extracted so the
    TypeScript, TSX and JavaScript suites share one copy.
14. `e2e/codetint.spec.ts` — the browser path.
15. `README.md` — what the ticket delivered, with the measured numbers.
16. `prototypes/d5p7-js-oracle.mjs` — the measurement over the whole corpus,
    which writes `prototypes/out/d5p7-js-oracle.json`. Two smaller probes back
    decisions the numbers do not show: `prototypes/dbg-js-stack.mjs` (the
    TypeScript authored files do not compile against the JavaScript grammar) and
    `prototypes/dbg-js-jsx.mjs` (the community JSX rules do).

## What it measured

The compiler-API agreement is measured by `tests/oracle.test.ts` over the first
forty files of the JavaScript corpus (`prototypes/corpus/js`, real Node
projects), and independently by `prototypes/d5p7-js-oracle.mjs` over every file
of that corpus. The wider run writes its numbers to
`prototypes/out/d5p7-js-oracle.json`, which is the file the README quotes:

| Run | Files | Tokens | Strict agreement | Hard disagreements |
| --- | --- | --- | --- | --- |
| `tests/oracle.test.ts` | 40 | 24 111 | 99.28 % | 72 (0.30 %) |
| `prototypes/d5p7-js-oracle.mjs` | 54 | 31 791 | 99.28 % | 70 (0.22 %) |

Neither run finds a boundary mismatch. The hard disagreements are the one
construct where the community set and the compiler API part company:
`session.request = function () {}` — the community set's `function.method`
capture outranks its `variable.member` capture, so the member is read as a
definition where the compiler API reads it as a property. The TypeScript stack
behaves the same way on the same construct, so the two languages agree with
each other.

Two tokens in the wider run are unmatched rather than disagreed: in
`import.meta` the grammar has `meta` as a keyword node, while the compiler API
has it as an identifier under `MetaProperty`. The TypeScript grammar has the
same node, so this too is consistent across the two languages. The forty files
the test measures happen not to contain that construct, so the test sees no
unmatched token at all — and in the test's own terms the same name would count
as a disagreement rather than an unmatched token, because a leaf with no role is
still a segment there.

The corpus is fetched, not committed, so — as for TypeScript and TSX — the
corpus check skips when it is absent. What CI always checks is the fixture
level: `tests/javascript.test.ts` pins the roles of both fixture files and
compares every name in each of them with the compiler API, so a `.js` file is
measured against the oracle on every run, corpus or no corpus.
