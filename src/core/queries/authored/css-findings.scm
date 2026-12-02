; CodeTint's finding rules for CSS.
;
; The findings are a THIRD query stack, compiled apart from the tint rules and
; from the outline rules. The tint paints the leaves, the outline captures
; the definition sites, and these rules capture the constructs the smell rules
; look at. The three are never merged.
;
; Every capture here names a KIND OF CONSTRUCT, not a finding. The rules that
; measure the constructs live in the core, which knows what a control
; construct is and what a function is, but not what they are called here:
; that is what this file is for.
;
; CSS has two of the nine rules: `long-line` and `todo-comment`. The other
; seven read the tree for constructs a stylesheet does not have - control
; flow, functions, parameter lists, `==`, `console`, `catch` and `var`. So
; this file captures the one construct the rules read, and the second - the
; long line - reads the source rather than the tree, and needs no query of
; its own.

; ---------------------------------------------------------------- comments

; A comment is where a marker is left.
(comment) @finding.comment
