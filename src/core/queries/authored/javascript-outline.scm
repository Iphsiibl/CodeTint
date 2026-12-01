; CodeTint outline rules for JavaScript.
;
; The outline is a SECOND query stack, compiled separately from the tint
; rules: the tint paints leaf roles, the outline captures definition sites.
; The two are never merged.
;
; Every rule here has the shape
;
;   (declaration ... name: (identifier) @name) @outline.<kind>
;
; so that a match carries both halves at once: the outer capture is the SPAN
; of the definition, which is what the entries are nested by, and the `@name`
; capture is the LABEL the reader sees. The kind is the capture's name with
; its `outline.` prefix taken off.
;
; The JavaScript grammar names things differently from the TypeScript one, so
; these rules are the JavaScript ones: a class name is an `identifier`, a
; class field is a `field_definition` whose name sits under `property`, and
; a top-level constant is a `lexical_declaration` whose `kind` is `const`.

; ---------------------------------------------------------------- imports
; An import is named by the module it comes from.
(import_statement
  source: (string) @name) @outline.import

; ---------------------------------------------------------------- exports
; A re-export is named by the module it comes from: `export * from 'x'`.
(export_statement
  source: (string) @name) @outline.export

; A local export clause is named by what it exports: `export { a, b }`.
(export_statement
  (export_clause) @name
  !source) @outline.export

; ---------------------------------------------------------------- functions
(function_declaration
  name: (identifier) @name) @outline.function

(generator_function_declaration
  name: (identifier) @name) @outline.function

(function_expression
  name: (identifier) @name) @outline.function

; A binding that holds a function is a function, not a constant.
(variable_declarator
  name: (identifier) @name
  value: (arrow_function)) @outline.function

(variable_declarator
  name: (identifier) @name
  value: (function_expression)) @outline.function

(method_definition
  name: (property_identifier) @name) @outline.method

; ---------------------------------------------------------------- classes
(class_declaration
  name: (identifier) @name) @outline.class

; ---------------------------------------------------------------- members
; A class field is a member of the class.
(field_definition
  property: [
    (property_identifier)
    (private_property_identifier)
  ] @name) @outline.property

; ---------------------------------------------------------------- constants
; A top-level constant. The `const` keyword is what makes it a constant: a
; `let` is a binding, and a binding inside a function is not part of the
; file's structure at all. Both rules are anchored at the program, so a
; constant inside a function is not an entry.
(program
  (lexical_declaration
    "const"
    (variable_declarator
      name: (identifier) @name) @outline.constant))

; `export const x = 1` parses as an export statement wrapping the lexical
; declaration, so the exported constant needs its own rule.
(program
  (export_statement
    declaration: (lexical_declaration
      "const"
      (variable_declarator
        name: (identifier) @name) @outline.constant)))
