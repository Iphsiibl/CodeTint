; CodeTint tint rules for Python.
;
; This file is the app's own layer on top of the vendored community query set
; (Helix's Python `highlights` and `locals` files, MPL-2.0). That set is
; shared with other editors; this file carries the rules that CodeTint needs
; and that the community set does not provide.
;
; Capture-name -> role mapping lives in `src/core/roles.ts`:
;   import                        tier 92 -> import
;   definition.function/class     tier 90 -> definition
;   local.definition.var          tier 86 -> variable
;   function.call                 tier 85 -> call
;   function.method.call          tier 85 -> call
;   constructor                   tier 84 -> type-reference
;   type                          tier 83 -> type-reference
;   property.key / attribute      tier 76 -> property
;   variable.parameter            tier 80 -> parameter
;   constant                      tier 62 -> variable
;   variable                      tier 55 -> variable

; ---------------------------------------------------------------- imports
; An import is an import. The community set paints the name of an import as a
; namespace - a keyword - and it does not reach a `from ... import ...` at
; all, so the module a file imports from and the name it binds were both
; left as ordinary variables.
(import_statement
  name: (dotted_name (identifier) @import))

; `import numpy as np` binds a second name, and both belong to the import.
(import_statement
  name: (aliased_import
    name: (dotted_name (identifier) @import)
    alias: (identifier) @import))

; A `from ... import ...` names a module and brings names in from it.
(import_from_statement
  module_name: (dotted_name (identifier) @import))

; A relative import names its module after a dot.
(import_from_statement
  module_name: (relative_import
    (dotted_name (identifier) @import)))

(import_from_statement
  name: (dotted_name (identifier) @import))

; ------------------------------------------------------------- definitions
; A class is a definition, not a type reference: the community set paints the
; name of a class as a type, which is what a REFERENCE to a class looks like.
(class_definition
  name: (identifier) @definition.class)

; A function is a definition, whichever kind it is: a plain one, a method, or
; one a decorator is applied to.
(function_definition
  name: (identifier) @definition.function)

; ------------------------------------------------------------------ calls
; The community set paints the name a call names as a function, which is the
; role a definition gets. A call is a call.
;
; A capitalised name is left alone: in Python a capitalised name is a class,
; and `ValueError(...)` builds one. The community set already reads it that
; way, and this rule must not overrule it.
(call
  function: (identifier) @function.call
  (#not-match? @function.call "^[A-Z]"))

(call
  function: (attribute attribute: (identifier) @function.method.call)
  (#not-match? @function.method.call "^[A-Z]"))

; --------------------------------------------------------------- constants
; A name in CONSTANT_CASE is a constant, not a class. The community set reads
; every capitalised name as a type, which is right for a class and wrong for
; a constant - and Python's own convention spells the two differently.
((identifier) @local.definition.var
  (#match? @local.definition.var "^_*[A-Z][A-Z\\d_]*$"))

; -------------------------------------------------------------- decorators
; A decorator is an attribute, as it is in the other languages: it is applied
; to the definition that follows it. The community set reads one as a
; function, which is the name of the decorator rather than the thing it
; decorates.
(decorator "@" @attribute)

(decorator (identifier) @attribute)

; A decorator that names a member of an object - `app.route` - is never a
; property.
(decorator (attribute attribute: (identifier) @attribute))

; The object a decorator names is a plain binding - the same role the
; TypeScript stack gives it.
(decorator (attribute object: (identifier) @local.definition.var))

; --------------------------------------------------------------- variables
; The receiver of a member access is a variable, as `this` is in every other
; language - not a parameter. The community locals set says so, and the
; community highlights set says the opposite, and the highlights set is the
; one that wins.
(parameters
  (identifier) @local.definition.var
  (#any-of? @local.definition.var "self" "cls"))
