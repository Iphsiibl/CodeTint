; CodeTint outline rules for TypeScript / TSX.
;
; The grammar's own queries/tags.scm only covers the ambient/declaration subset
; (function_signature, abstract_class_declaration, module, ...) and uses the
; tags convention where the OUTER capture is the kind and @name is the name
; node. It misses the ordinary declarations that dominate real code.
;
; Outline rules follow the same convention so one extractor can serve both:
;   (declaration ... name: (id) @name) @outline.<kind>
; The outer capture gives the span (used for nesting), @name gives the label.

; ---------------------------------------------------------------- functions
(function_declaration
  name: (identifier) @name) @outline.function

(function_expression
  name: (identifier) @name) @outline.function

(generator_function_declaration
  name: (identifier) @name) @outline.function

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
(public_field_definition
  name: (property_identifier) @name) @outline.property

(method_signature
  name: (property_identifier) @name) @outline.method

(property_signature
  name: (property_identifier) @name) @outline.property

; ---------------------------------------------------------------- modules
(import_statement
  source: (string) @source) @outline.import

(export_statement
  value: (string) @source) @outline.export
