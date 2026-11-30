; CodeTint outline rules — JavaScript
; Convention: (declaration name: (id) @name) @outline.<kind>

(function_declaration
  name: (identifier) @name) @outline.function

(generator_function_declaration
  name: (identifier) @name) @outline.function

(function_expression
  name: (identifier) @name) @outline.function

(generator_function
  name: (identifier) @name) @outline.function

(variable_declarator
  name: (identifier) @name
  value: [(arrow_function) (function_expression)]) @outline.function

(class_declaration
  name: (identifier) @name) @outline.class

(class
  name: (identifier) @name) @outline.class

(method_definition
  name: (property_identifier) @name) @outline.method

(field_definition
  property: (property_identifier) @name) @outline.property

(import_statement
  source: (string) @name) @outline.import

(export_statement
  value: (identifier) @name) @outline.export

(export_statement
  declaration: (_) @name) @outline.export

