; CodeTint outline rules for CSS.
;
; The outline is a SECOND query stack, compiled separately from the tint
; rules: the tint paints leaf roles, the outline captures definition sites.
; The two are never merged.
;
; Every rule here has the shape
;
;   (declaration ... @name) @outline.<kind>
;
; so that a match carries both halves at once: the outer capture is the SPAN
; of the definition, which is what the entries are nested by, and the `@name`
; capture is the LABEL the reader sees. The kind is the capture's name with
; its `outline.` prefix taken off.
;
; CSS brings the `rule` kind: a rule set is a rule, an at-rule is a rule,
; and a keyframes block is a rule. A declaration is a property and an import
; is an import, and both kinds were already in the vocabulary.

; ---------------------------------------------------------------- imports
; An import is named by the file it comes from, as it is in every other
; language.
(import_statement
  (string_value) @name) @outline.import

; A URL an import comes from is written as a call.
(import_statement
  (call_expression
    (arguments (string_value) @name))) @outline.import

; ----------------------------------------------------------------- rules
; A rule set is named by its selector. The selector is the whole list of
; selectors the rule set carries, because a rule set may carry several, and
; because a compound selector - `#main .x > p` - is one name and not three.
(rule_set
  (selectors) @name) @outline.rule

; A keyframes block is a rule, named by the animation it defines.
(keyframes_statement
  (keyframes_name) @name) @outline.rule

; An at-rule is a rule, named by the keyword that introduces it.
(media_statement "@media" @name) @outline.rule
(supports_statement "@supports" @name) @outline.rule
(charset_statement "@charset" @name) @outline.rule
(namespace_statement "@namespace" @name) @outline.rule
(scope_statement "@scope" @name) @outline.rule

; An at-rule the grammar does not know by name is still a rule.
(at_rule
  (at_keyword) @name) @outline.rule

; ------------------------------------------------------------- properties
; A declaration is a property, named by the property it sets.
(declaration
  (property_name) @name) @outline.property
