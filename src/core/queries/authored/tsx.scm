; CodeTint tint rules for TSX.
;
; TSX is the TypeScript grammar with JSX, so everything TypeScript already says
; about a file lives in `typescript.scm` and is loaded beside this file. What is
; here is only what JSX adds.
;
; Capture-name -> role mapping lives in `src/core/roles.ts`:
;   reference.class   tier 84 -> type-reference
;   variable          tier 55 -> variable

; ---------------------------------------------------------------- components
; A capitalised JSX tag names a component: a function or a class, the same
; thing `new Foo()` references. The role set has no "element" role, so a
; component is a class reference.
;
; A lower-case tag names an intrinsic element (`<div>`, `<h2>`), which is not a
; component and not a type. The community JSX rules call every tag a `tag` or a
; `tag.builtin`; TSX suppresses both captures in the grammar registry, so the
; intrinsic tag falls back to the community `@variable` capture and stays a
; variable. 254 disagreements were removed by giving the capitalised tags
; their role over the underlying community queries.
;
; The three element forms are written out rather than folded into one
; alternation. A predicate after a top-level alternation is not applied to the
; alternative's capture by web-tree-sitter 0.27.2, so the folded form paints
; every tag - lower-case ones included - as a class reference.
((jsx_opening_element
   name: (identifier) @reference.class)
 (#match? @reference.class "^[A-Z]"))

((jsx_self_closing_element
   name: (identifier) @reference.class)
 (#match? @reference.class "^[A-Z]"))

((jsx_closing_element
   name: (identifier) @reference.class)
 (#match? @reference.class "^[A-Z]"))

; A component written with a dot - `<Context.Provider />` - names the component
; with the last property of the member expression. The object before the dot is
; a value the component is read from, not a component itself, so only the
; final property is a class reference.
((jsx_opening_element
   name: (member_expression
     property: (property_identifier) @reference.class)))

((jsx_self_closing_element
   name: (member_expression
     property: (property_identifier) @reference.class)))

((jsx_closing_element
   name: (member_expression
     property: (property_identifier) @reference.class)))
