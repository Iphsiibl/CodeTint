; D5 improvement pass - SPEC-AMBIGUITY RESOLUTIONS (TypeScript).
;
; These rules do NOT fix a bug: they resolve places where the v1 role
; definitions are ambiguous.  They are measured separately from the
; unambiguous bug fixes so the evidence report can tell the two apart.
;
; D5-S1  A type parameter introduces a named entity (`function f<T>(x: T)`).
;        The community TS set paints every `type_identifier` with `@type`,
;        so `T` came out as `type-reference`.  The v1 spec does not list
;        "type parameter" under `definition`, so this is a SPEC GAP rather
;        than a bug - but `definition` is the better reading ("the name of a
;        NAMED ENTITY"), and `type-reference` is defined as "a reference to a
;        type / class / constructor", which a binding is not.
;        MEASURED: 345 disagreements.
(type_parameter
  name: (type_identifier) @definition.type)
