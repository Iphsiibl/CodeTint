; CodeTint outline rules for Python.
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
; Python needs no kind the outline does not already speak in: a function is a
; function, a method is a method, a class is a class, a module-level name in
; CONSTANT_CASE is a constant, an `@property` is a property, and an import is
; an import.

; ---------------------------------------------------------------- imports
; An import is named by the module it comes from, as it is in every other
; language.
(import_statement
  name: (dotted_name) @name) @outline.import

; `import numpy as np` imports the module and binds another name to it.
(import_statement
  name: (aliased_import
    name: (dotted_name) @name)) @outline.import

; A `from ... import ...` comes from a module, which may be a relative one.
(import_from_statement
  module_name: (dotted_name) @name) @outline.import

(import_from_statement
  module_name: (relative_import) @name) @outline.import

; ---------------------------------------------------------------- classes
(class_definition
  name: (identifier) @name) @outline.class

; --------------------------------------------------------------- functions
; A function at the top of the module.
(module
  [(function_definition name: (identifier) @name) @outline.function
   (decorated_definition
     definition: (function_definition name: (identifier) @name) @outline.function)])

; A function inside another function.
(function_definition
  body: (block
    [(function_definition name: (identifier) @name) @outline.function
     (decorated_definition
       definition: (function_definition name: (identifier) @name) @outline.function)]))

; ---------------------------------------------------------------- methods
; A method is a function inside a class.
(class_definition
  body: (block
    (function_definition name: (identifier) @name) @outline.method))

; A decorated method is a method too - unless the decorator is `@property`,
; which makes it a property. The two rules below are the same shape with
; opposite answers, so that exactly one of them claims the entry.
(class_definition
  body: (block
    (decorated_definition
      (decorator (identifier) @decorator)
      definition: (function_definition name: (identifier) @name) @outline.method))
  (#not-eq? @decorator "property"))

; A decorator that names a member of an object - `@app.route` - is never a
; property.
(class_definition
  body: (block
    (decorated_definition
      (decorator (attribute attribute: (identifier) @decorator))
      definition: (function_definition name: (identifier) @name) @outline.method))
  (#not-eq? @decorator "property"))

; ------------------------------------------------------------- properties
; `@property` turns a method into a property.
(class_definition
  body: (block
    (decorated_definition
      (decorator (identifier) @decorator)
      definition: (function_definition name: (identifier) @name) @outline.property))
  (#eq? @decorator "property"))

; -------------------------------------------------------------- constants
; A constant at the top of the module. Python spells a constant in
; CONSTANT_CASE, and the spelling is what says so: a lower-case name at the
; top of a module is a binding, not a constant.
(module
  (expression_statement
    (assignment left: (identifier) @name)) @outline.constant
  (#match? @name "^_*[A-Z][A-Z\\d_]*$"))
