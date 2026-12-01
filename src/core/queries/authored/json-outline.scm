; CodeTint outline rules for JSON.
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
; of the member, which is what the entries are nested by, and the `@name`
; capture is the LABEL the reader sees. The kind is the capture's name with
; its `outline.` prefix taken off.
;
; JSON has no declarations, so the structure is the key structure: every
; member is an entry, named by its key. A member whose value is an object or
; an array holds the members inside that value, so the outline nests the way
; the document does. The label strips the quotes around the key.

; ---------------------------------------------------------------- members
(pair
  key: (string) @name) @outline.property
