# Tint, outline and findings read separate query stacks

Each language ships three compiled query stacks — one for tinting leaf roles, one
for capturing definition sites, one for capturing the constructs the smell rules
measure — and they are never merged into a single query.

**Why:** the grammar's own `tags.scm` captures the *parent* of a name
(`(function_signature name: (identifier) @name) @definition.function`), so merging
those captures into the tint stack would paint an entire function body with one
role. Keeping the stacks apart also lets each stack carry its own vocabulary:
the outline and the findings read constructs the tint never needs.

**Considered Options:** one merged query with per-stack prefixes (a single compile
of everything, with the risk that a capture meant for the outline leaks into the
tint); an AST walk written in TypeScript instead of queries (the analysis core
would have to learn each language's node names, breaking the rule that the core is
language-agnostic).

**Consequences:** adding a language means authoring three query files, and the
capture names they use must exist in the role table or the segment falls to
`unknown`.
