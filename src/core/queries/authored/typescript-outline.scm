; CodeTint outline rules for TypeScript.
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
; The grammar's own queries/tags.scm covers only the ambient and declaration
; subset, so the ordinary declarations that dominate real code are here.

; ---------------------------------------------------------------- imports
; An import is named by the module it comes from.
(import_statement
  source: (string) @name) @outline.import

; `import x = require('y')` binds through a require clause.
(import_require_clause
  source: (string) @name) @outline.import

; ---------------------------------------------------------------- exports
; A re-export is named by the module it comes from: `export * from 'x'`.
(export_statement
  source: (string) @name) @outline.export

; A local export clause is named by what it exports: `export { a, b }`. A
; clause WITH a source is a re-export, and is covered by the rule above.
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

; A binding that holds a function is a function, not a constant. The span is
; the declarator, so a `const` holding an arrow function and the constant
; rule below claim the same span, and the function kind wins it.
(variable_declarator
  name: (identifier) @name
  value: (arrow_function)) @outline.function

(variable_declarator
  name: (identifier) @name
  value: (function_expression)) @outline.function

(method_definition
  name: (property_identifier) @name) @outline.method

; ---------------------------------------------------------------- types
(class_declaration
  name: (type_identifier) @name) @outline.class

(abstract_class_declaration
  name: (type_identifier) @name) @outline.class

(interface_declaration
  name: (type_identifier) @name) @outline.interface

(type_alias_declaration
  name: (type_identifier) @name) @outline.type

(enum_declaration
  name: (identifier) @name) @outline.enum

; ---------------------------------------------------------------- members
; A class field, an interface member, a method in an interface. A private
; field is a field like any other, and says its name with a hash.
(public_field_definition
  name: [(property_identifier) (private_property_identifier)] @name) @outline.property

(method_signature
  name: (property_identifier) @name) @outline.method

(abstract_method_signature
  name: (property_identifier) @name) @outline.method

(property_signature
  name: (property_identifier) @name) @outline.property

; ---------------------------------------------------------------- constants
; A top-level constant. The `const` keyword is what makes it a constant: a
; `let` is a binding, and a binding inside a function is not part of the
; file's structure at all. Both rules are anchored at the program, so a
; constant inside a function or a namespace is not an entry.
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
