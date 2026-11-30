; CodeTint tint rules for TypeScript - D5 IMPROVEMENT PASS (COPY).
;
; This file is a COPY of `queries/authored/typescript.scm` with the fixes that
; the D5 oracle comparison measured.  The original file is shared with other
; parallel work and is deliberately left untouched.
;
; Every rule below is annotated with the measured disagreement class it
; removes (counts are from the D5 baseline run over 93 real files).
; See `out/d5-oracle.md` for the full evidence.
;
; Capture-name -> role mapping lives in `lib/roles.mjs`:
;   definition.*        tier 90 -> definition
;   import / export     tier 92 -> import / export
;   reference.class     tier 84 -> type-reference
;   local.definition.var tier 86 -> variable
;   local.definition.parameter tier 87 -> parameter
;   variable.parameter  tier 80 -> parameter
;   constant            tier 62 -> variable
;   function / function.method / local.definition tier 74 -> definition
;   variable.member     tier 70 -> property
;   type                tier 83 -> type-reference
;   type.builtin        tier 82 -> type-reference
;   variable            tier 55 -> variable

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

; ---------------------------------------------------------------- exports
(export_clause
  (export_specifier
    name: (identifier) @export))

(export_specifier
  name: (identifier) @export)

(namespace_export
  (identifier) @export)

; ---------------------------------------------------------------- literals
(null) @null

; ---------------------------------------------------------------- definitions
; `definition` marks the name of a NAMED ENTITY. Plain variable bindings are
; deliberately NOT here: they stay `variable` (see local.definition.var).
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

; ---------------------------------------------------------------- D5 fixes
; D5-F1  interface / type-literal members.
;        The community TS set only paints a `property_signature` as a method
;        when its type is a function type
;        (`(property_signature name: (property_identifier) @function.method
;          type: (type_annotation [...(function_type)]))`), so an ordinary
;        member `q: string` fell through to `variable.member` -> role
;        `property`.  The v1 spec lists `property` among the named entities
;        that a `definition` introduces.
;        MEASURED: 835 disagreements.
(property_signature
  name: (property_identifier) @definition.property)

; D5-F2  enum members (`enum E { A = 1 }`).  No rule existed for them.
;        MEASURED: 167 disagreements.
(enum_assignment
  name: (property_identifier) @definition.property)

; D5-F2b An enum member WITHOUT a value (`enum E { A }`) is not an
;         `enum_assignment`: the grammar puts the name straight into the
;         `enum_body`, so the rule above never fired for it.
(enum_body
  (property_identifier) @definition.property)

; D5-F3  TypeScript overload signatures (`function f(): void;`) parse as
;        `function_signature`, not `function_declaration`, so the authored
;        rule above never fired and the name fell back to `variable`.
;        MEASURED: 60 disagreements.
(function_signature
  name: (identifier) @definition.function)

; D5-F4  `abstract class X {}` parses as `abstract_class_declaration`, so the
;        `class_declaration` rule never fired and the name fell through to
;        `@type` -> role `type-reference`.
;        MEASURED: 2 disagreements in this sample.
(abstract_class_declaration
  name: (type_identifier) @definition.class)

; D5-F5  `namespace X {}` parses as `internal_module`; its name is an
;        `identifier`, so it fell through to `variable`.
;        MEASURED: 1 disagreement in this sample.
(internal_module
  name: (identifier) @definition.module)

; D5-F6  `import x = require('y')` - the bound name is an `identifier` child
;        of `import_require_clause`, not an `import_specifier`.
(import_require_clause
  (identifier) @import)

; D5-F7  heritage clause.  The grammar types the super class as an
;        *expression*, so `class A extends B` yields an `identifier`; the
;        community `type` capture is restricted to `type_identifier` and never
;        applied.  `implements` uses `type_identifier` and already worked.
;        MEASURED: 3 disagreements.
(extends_clause
  value: (identifier) @reference.class)

(extends_clause
  value: (member_expression
    property: (property_identifier) @reference.class))

; D5-F8  `new ns.Foo()` - the constructor is a member expression, not an
;        identifier, so the authored `new_expression` rule did not fire.
;        MEASURED: 8 disagreements.
(new_expression
  constructor: (member_expression
    property: (property_identifier) @reference.class))

; D5-F9  the community locals rule
;        `(required_parameter (identifier) @local.definition)` is NOT anchored
;        to the `pattern` field, so a default parameter VALUE
;        (`function f(a = bind)`) was painted `definition`.
;        MEASURED: 23 disagreements.
(required_parameter
  value: (identifier) @local.definition.var)

(optional_parameter
  value: (identifier) @local.definition.var)

; D5-F10 `tick = () => {}` - the community rule
;        `(assignment_expression left: (identifier) @function
;          right: (arrow_function))` paints the assigned name `definition`.
;        The name is a variable REFERENCE, not an entity being introduced.
;        MEASURED: 6 disagreements.
(assignment_expression
  left: (identifier) @local.definition.var)

; D5-F11 index-signature parameter: `interface M { [index: string]: T }`.
;        The grammar uses `index_signature name: (identifier)`, which no
;        community rule covers.
;        MEASURED: 2 disagreements.
(index_signature
  name: (identifier) @variable.parameter)

; D5-F12 optional parameters with a destructuring pattern.  The community
;        locals file covers only `required_parameter`.
;        MEASURED: 2 disagreements.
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

; D5-F13 `undefined` is captured by the community rule
;        `[(null) (undefined)] @constant.builtin`, and `constant.builtin`
;        maps to role `null` in `lib/roles.mjs`.  `undefined` is not the null
;        literal - it is a global value.
;        MEASURED: 1152 disagreements (the single largest class).
(undefined) @constant
