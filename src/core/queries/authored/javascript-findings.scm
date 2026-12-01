; CodeTint's finding rules for JavaScript.
;
; The findings are a THIRD query stack, compiled apart from the tint rules and
; from the outline rules. The tint paints the leaves, the outline captures the
; definition sites, and these rules capture the constructs the smell rules
; measure. The three are never merged.
;
; Every capture here names a KIND OF CONSTRUCT, not a finding. The rules that
; measure the constructs live in the core, which knows what a control
; construct is and what a function is, but not what they are called here: that
; is what this file is for.
;
; The JavaScript grammar has no `required_parameter` and no
; `optional_parameter`: a parameter sits directly under `formal_parameters`,
; as an `identifier`, an `assignment_pattern` (a parameter with a default), a
; `rest_pattern` or a destructuring pattern. Each of them is one parameter,
; so each is captured.

; ------------------------------------------------------------------ nesting

; A control construct holds other blocks, so each one of them is a level of
; nesting.
(if_statement) @finding.control
(for_statement) @finding.control
(for_in_statement) @finding.control
(while_statement) @finding.control
(do_statement) @finding.control
(switch_statement) @finding.control
(try_statement) @finding.control

; A function is a fresh start: what is nested inside it is counted on its own.
(function_declaration) @finding.function
(function_expression) @finding.function
(generator_function_declaration) @finding.function
(generator_function) @finding.function
(arrow_function) @finding.function
(method_definition) @finding.function

; The branch of an `else`. An `if` inside it continues the branch instead of
; opening a deeper one.
(else_clause) @finding.else-branch

; ----------------------------------------------------------------- comments

; A comment is where a marker is left.
(comment) @finding.comment

; -------------------------------------------------------------------- catch

; The body of a catch. What it holds decides whether the catch is empty.
(catch_clause body: (statement_block) @finding.catch-body)

; --------------------------------------------------------------- parameters

; A parameter of a parameter list, and the one parameter an arrow function may
; take without parentheses.
(formal_parameters (identifier) @finding.parameter)
(formal_parameters (assignment_pattern) @finding.parameter)
(formal_parameters (rest_pattern) @finding.parameter)
(formal_parameters (object_pattern) @finding.parameter)
(formal_parameters (array_pattern) @finding.parameter)
(arrow_function parameter: (identifier) @finding.parameter)

; The parameter list itself, so that a finding can point at it.
(formal_parameters) @finding.parameters

; --------------------------------------------------------------------- var

; The `var` keyword of a declaration that says `var`.
((variable_declaration "var" @finding.var))

; ----------------------------------------------------------------- console

; A member of the `console` object. The predicate is what tells the console
; apart from any other object with the same shape.
((member_expression object: (identifier) @finding.console)
 (#eq? @finding.console "console"))

; The same console, written with brackets: `console['log']`. The tree calls
; that a subscript rather than a member, so it takes a pattern of its own.
((subscript_expression object: (identifier) @finding.console)
 (#eq? @finding.console "console"))

; ----------------------------------------------------------- loose equality

; A comparison with `==` or `!=`.
((binary_expression operator: ["==" "!="] @finding.loose-equality))
