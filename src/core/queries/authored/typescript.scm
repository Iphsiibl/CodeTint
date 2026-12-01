; CodeTint tint rules for TypeScript.
;
; This file is the app's own layer on top of the vendored community query sets
; (nvim-treesitter's `ecma`, `typescript` and locals sets). Those sets are
; shared with other editors; this file carries the rules that CodeTint needs
; and that the community sets do not provide.
;
; Every rule below was validated against the TypeScript compiler API over 93
; real-world files. The counts in the comments are the number of role
; disagreements the rule removed when the file was introduced.
;
; Capture-name -> role mapping lives in `src/core/roles.ts`:
;   import / export                tier 92 -> import / export
;   definition.*                   tier 90 -> definition
;   reference.class                tier 84 -> type-reference
;   local.definition.parameter     tier 87 -> parameter
;   local.definition.var           tier 86 -> variable
;   variable.parameter             tier 80 -> parameter
;   constant                       tier 62 -> variable
;   function / function.method      tier 74 -> definition
;   variable.member                tier 70 -> property
;   property.key                   tier 76 -> property
;   type                           tier 83 -> type-reference
;   type.builtin                   tier 82 -> type-reference
;   variable                       tier 55 -> variable

; ---------------------------------------------------------------- imports
(import_statement
  source: (string) @import.source)

(import_require_clause
  source: (string) @import.source)

(import_clause
  (identifier) @import)

(import_specifier
  name: (identifier) @import)

(namespace_import
  (identifier) @import)

; `import x = require('y')` binds an `identifier` child of the require clause,
; not an import specifier.
(import_require_clause
  (identifier) @import)

; ---------------------------------------------------------------- exports
; The name an export passes on is an export. An `export_specifier` only ever
; occurs inside an `export_clause`, so the clause is the anchor.
(export_clause
  (export_specifier
    name: (identifier) @export))

(namespace_export
  (identifier) @export)

; ---------------------------------------------------------------- literals
(null) @null

; `undefined` is a global value, not the null literal. The community set
; captures `[ (null) (undefined) ] @constant.builtin`, which would paint it as
; `null`. 1152 disagreements.
(undefined) @constant

; ---------------------------------------------------------------- definitions
; `definition` marks the name of a NAMED ENTITY. Plain variable bindings are
; deliberately NOT here: they stay `variable`.
(function_declaration
  name: (identifier) @definition.function)

(class_declaration
  name: (type_identifier) @definition.class)

(interface_declaration
  name: (type_identifier) @definition.interface)

(type_alias_declaration
  name: (type_identifier) @definition.type)

(enum_declaration
  name: (identifier) @definition.enum)

(method_definition
  name: (property_identifier) @definition.method)

(public_field_definition
  name: (property_identifier) @definition.property)

; Interface and type-literal members. The community set only paints a
; `property_signature` as a method when its type is a function type, so an
; ordinary member `q: string` fell through to `property`. 835 disagreements.
(property_signature
  name: (property_identifier) @definition.property)

; Enum members (`enum E { A = 1 }`). No community rule covered them.
; 167 disagreements.
(enum_assignment
  name: (property_identifier) @definition.property)

; An enum member WITHOUT a value (`enum E { A }`) is not an `enum_assignment`:
; the grammar puts the name straight into the `enum_body`.
(enum_body
  (property_identifier) @definition.property)

; An object literal's key is a property, whether its value is a literal, a
; name or a function. The community set calls a function-valued key a
; `function.method`, which would paint `{ handler: () => {} }` as a definition.
; 641 disagreements.
(pair
  key: (property_identifier) @property.key)

; A mapped type binds its key: `{ [K in keyof T]: T[K] }`. The binding
; introduces a named entity, like a type parameter. 4 disagreements.
(mapped_type_clause
  name: (type_identifier) @definition.type)

; The `this` parameter of a function type: `function f(this: Window) {}`.
; The community locals rule binds `identifier` parameters only, so `this` fell
; through to the builtin `this` value. 4 disagreements.
(required_parameter
  pattern: (this) @variable.parameter)

; TypeScript overload signatures (`function f(): void;`) parse as
; `function_signature`, not `function_declaration`. 60 disagreements.
(function_signature
  name: (identifier) @definition.function)

; `abstract class X {}` parses as `abstract_class_declaration`.
(abstract_class_declaration
  name: (type_identifier) @definition.class)

; `namespace X {}` parses as `internal_module`.
(internal_module
  name: (identifier) @definition.module)

; A type parameter introduces a named entity, so it is a `definition`.
; 345 disagreements.
(type_parameter
  name: (type_identifier) @definition.type)

; ---------------------------------------------------------------- references
; The grammar types a super class as an EXPRESSION, so `class A extends B`
; yields an `identifier`, which the community `type` capture (restricted to
; `type_identifier`) never applied to. 3 disagreements.
(extends_clause
  value: (identifier) @reference.class)

(extends_clause
  value: (member_expression
    property: (property_identifier) @reference.class))

; `new ns.Foo()` - the constructor is a member expression, not an identifier.
; 8 disagreements.
(new_expression
  constructor: (member_expression
    property: (property_identifier) @reference.class))

; ---------------------------------------------------------------- variables
; The community locals rule `(required_parameter (identifier) @local.definition)`
; is not anchored to the `pattern` field, so a default parameter VALUE
; (`function f(a = bind)`) was painted `definition`. 23 disagreements.
(required_parameter
  value: (identifier) @local.definition.var)

(optional_parameter
  value: (identifier) @local.definition.var)

; `tick = () => {}` - the community rule
; `(assignment_expression left: (identifier) @function right: (arrow_function))`
; paints the assigned name `definition`. It is a variable reference.
; 6 disagreements.
(assignment_expression
  left: (identifier) @local.definition.var)

; ---------------------------------------------------------------- parameters
; An index-signature parameter: `interface M { [index: string]: T }`.
; 2 disagreements.
(index_signature
  name: (identifier) @variable.parameter)

; Optional parameters with a destructuring pattern. The community locals file
; covers only `required_parameter`. 2 disagreements.
(optional_parameter
  (object_pattern
    (shorthand_property_identifier_pattern) @local.definition.parameter))

(optional_parameter
  (object_pattern
    (pair_pattern
      value: (identifier) @local.definition.parameter)))

(optional_parameter
  (array_pattern
    (identifier) @local.definition.parameter))

(optional_parameter
  (rest_pattern
    (identifier) @local.definition.parameter))
