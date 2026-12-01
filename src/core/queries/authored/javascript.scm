; CodeTint tint rules for JavaScript.
;
; This file is the app's own layer on top of the vendored community query sets
; (nvim-treesitter's `ecma` and `javascript` sets). Those sets are shared
; with other editors; this file carries the rules that CodeTint needs and
; that the community sets do not provide.
;
; The JavaScript grammar names things differently from the TypeScript one, so
; these rules are the JavaScript ones and cannot be shared with
; `typescript.scm`: a class name is an `identifier` and not a
; `type_identifier`, a class field is a `field_definition` whose name sits
; under `property` and not under `name`, and the super class is a
; `class_heritage` and not an `extends_clause`.
;
; Capture-name -> role mapping lives in `src/core/roles.ts`:
;   import.source                tier 92 -> import
;   import                       tier 92 -> import
;   export                       tier 92 -> export
;   definition.function          tier 90 -> definition
;   definition.class             tier 90 -> definition
;   definition.method            tier 90 -> definition
;   definition.property          tier 90 -> definition
;   reference.class              tier 84 -> type-reference
;   local.definition.var         tier 86 -> variable
;   property.key                 tier 76 -> property
;   constant                     tier 62 -> variable
;   null                         tier 50 -> null

; ---------------------------------------------------------------- imports
; The module a file imports from is an import, not a string.
(import_statement
  source: (string) @import.source)

; The name an import binds is an import.
(import_clause
  (identifier) @import)

(import_specifier
  name: (identifier) @import)

(namespace_import
  (identifier) @import)

; ---------------------------------------------------------------- exports
; The name an export passes on is an export. The alias is the name the
; module publishes it under, so it is an export too. An `export_specifier`
; only ever occurs inside an `export_clause`, so the clause is the anchor.
(export_clause
  (export_specifier
    name: (identifier) @export))

(export_clause
  (export_specifier
    alias: (identifier) @export))

(namespace_export
  (identifier) @export)

; ---------------------------------------------------------------- literals
; `undefined` is a global value, not the null literal. The community set
; captures `[ (null) (undefined) ] @constant.builtin`, which paints it as
; `null`.
(undefined) @constant

; ---------------------------------------------------------------- definitions
; `definition` marks the name of a NAMED ENTITY. Plain variable bindings are
; deliberately NOT here: they stay `variable`.
(function_declaration
  name: (identifier) @definition.function)

(generator_function_declaration
  name: (identifier) @definition.function)

(class_declaration
  name: (identifier) @definition.class)

; A class expression is a named entity too: `const A = class Inner {}`.
(class
  name: (identifier) @definition.class)

(method_definition
  name: (property_identifier) @definition.method)

; A class field is a property of the class, and a named entity.
(field_definition
  property: [
    (property_identifier)
    (private_property_identifier)
  ] @definition.property)

; An object literal's key is a property, whether its value is a literal, a
; name or a function. The community set calls a function-valued key a
; `function.method`, which would paint `{ handler: () => {} }` as a definition.
(pair
  key: (property_identifier) @property.key)

; ---------------------------------------------------------------- references
; The super class is a class reference: `class A extends B` names B.
(class_heritage
  (identifier) @reference.class)

(class_heritage
  (member_expression
    property: (property_identifier) @reference.class))

; `new ns.Foo()` names a constructor of another module.
(new_expression
  constructor: (member_expression
    property: (property_identifier) @reference.class))

; ---------------------------------------------------------------- variables
; The community set paints the name an assignment writes to as a function when
; the value it is given is one, because the value's shape leaks into the name.
; It is the variable being written, and the role table reads this definition
; capture as `variable`.
(assignment_expression
  left: (identifier) @local.definition.var)
