; CodeTint tint rules for TypeScript / TSX.
;
; The community highlight/locals sets give lexical colour and local scopes.
; They do NOT model import/export explicitly, so those roles are authored here.
;
; Scope note (D1): the grammar's own queries/tags.scm is a DIFFERENT
; convention - it captures the PARENT (`(function_signature name: (identifier)
; @name) @definition.function`), so the outer capture spans a whole body.
; Tags therefore belong to the OUTLINE channel, not the tint channel.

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

; ---------------------------------------------------------------- calls
(call_expression
  function: (identifier) @reference.call)

(call_expression
  function: (member_expression
    property: (property_identifier) @reference.call))

(new_expression
  constructor: (identifier) @reference.class)
