; D5 improvement pass - SPEC-AMBIGUITY RESOLUTIONS (TSX).
;
; See `d5-authored-spec-typescript.scm` for the rationale of D5-S1.

; D5-S1  type parameter -> definition.
(type_parameter
  name: (type_identifier) @definition.type)

; D5-S2  A capitalised JSX element name references a component, i.e. a class
;        or a function - the same thing `new Foo()` references.  The v1 role
;        set has no dedicated "tag/element" role, so `type-reference` is the
;        closest role; the spec is ambiguous here.
;        Lower-case JSX names are intrinsic elements (`<div>`), which are
;        NOT type references and stay `variable`.
;        MEASURED: 254 disagreements.
((jsx_opening_element
   name: (identifier) @reference.class)
 (#match? @reference.class "^[A-Z]"))

((jsx_self_closing_element
   name: (identifier) @reference.class)
 (#match? @reference.class "^[A-Z]"))

((jsx_closing_element
   name: (identifier) @reference.class)
 (#match? @reference.class "^[A-Z]"))
