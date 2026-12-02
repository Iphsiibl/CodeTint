; CodeTint's finding rules for Python.
;
; The findings are a THIRD query stack, compiled apart from the tint rules and
; from the outline rules. The tint paints the leaves, the outline captures
; the definition sites, and these rules capture the constructs the smell rules
; look at. The three are never merged.
;
; Every capture here names a KIND OF CONSTRUCT, not a finding. The rules that
; measure the constructs live in the core, which knows what a control
; construct is and what a function is, but not what they are called here: that
; is what this file is for.
;
; Python has five of the nine rules. `var-declaration` and `empty-catch` name
; constructs Python does not have, `console-statement` names one it spells
; differently, and `loose-equality` names one it does not have at all: a
; Python `==` is what a JavaScript `===` is. So this file captures four of
; the constructs the rules read, and the fifth - the long line - reads the
; source rather than the tree, and needs no query of its own.

; ------------------------------------------------------------------ nesting

; A control construct holds other blocks, so each one of them is a level of
; nesting.
(if_statement) @finding.control
(for_statement) @finding.control
(while_statement) @finding.control
(try_statement) @finding.control
(with_statement) @finding.control
(match_statement) @finding.control

; A function is a fresh start: what is nested inside it is counted on its own.
(function_definition) @finding.function

; The branch of an `else` or an `elif` continues the level it was given
; rather than opening a deeper one, and a `case` of a `match` is the same
; kind of branch.
(else_clause) @finding.else-branch
(elif_clause) @finding.else-branch
(case_clause) @finding.else-branch

; ----------------------------------------------------------------- comments

; A comment is where a marker is left.
(comment) @finding.comment

; --------------------------------------------------------------- parameters

; A parameter of a parameter list, in every form Python writes one in. The
; name of a parameter is its `name` field: the value of a default is an
; expression, and an identifier in it is not a parameter.
(parameters (identifier) @finding.parameter)
(parameters (typed_parameter (identifier) @finding.parameter))
(parameters (default_parameter name: (identifier) @finding.parameter))
(parameters (typed_default_parameter name: (identifier) @finding.parameter))
(parameters (list_splat_pattern (identifier) @finding.parameter))
(parameters (dictionary_splat_pattern (identifier) @finding.parameter))

; The parameter list itself, so that a finding can point at it.
(parameters) @finding.parameters
