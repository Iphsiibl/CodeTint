; CodeTint tint rules for CSS.
;
; This file is the app's own layer on top of the vendored community query set
; (nvim-treesitter's `css/highlights.scm`). That set is shared with other
; editors; this file carries the rules that CodeTint needs and that the
; community set does not provide.
;
; Capture-name -> role mapping lives in `src/core/roles.ts`:
;   import.source                 tier 92 -> import
;   definition                    tier 90 -> definition
;   function.call                 tier 85 -> call
;   property                      tier 70 -> property
;   number                        tier 50 -> number
;   string                        tier 50 -> string
;   keyword                       tier 50 -> keyword
;
; The community set's own captures are read as they are: a class name is a
; type, an id name is a constant and a tag name is a tag. Those readings are
; folded onto the seventeen roles by the role table, and none of them is a
; gap.

; ---------------------------------------------------------------- imports
; An `@import` brings in a file, and the file is what the import is: the
; same reading the other languages give the module an import names. The
; community set paints every string as a string, so the file an import brings
; in was an ordinary string.
(import_statement
  (string_value) @import.source)

; A URL an import brings in is written as a call: `@import url("theme.css")`.
(import_statement
  (call_expression
    (arguments (string_value) @import.source)))

; ---------------------------------------------------------------- calls
; A CSS function is called, not defined: `var(--brand)`, `calc(100% - 2px)`.
; The community set paints the name of the function as a function, which is
; the role a definition gets.
(call_expression
  (function_name) @function.call)

; ------------------------------------------------------------ definitions
; An `@keyframes` block defines an animation, and the animation has a name.
; The community set paints the name as a variable, which is what a name that
; is only read looks like.
(keyframes_statement
  (keyframes_name) @definition)

; ---------------------------------------------------------------- values
; A plain value is the value of a declaration: `red`, `flex`, `Arial`. The
; community set leaves it uncaptured, so every named value in a stylesheet
; was a gap in the tint.
(plain_value) @string

; A unit belongs to the number it follows: `12px` is one number, not a
; number and a string. The community set paints the unit as a string.
(unit) @number

; ---------------------------------------------------------------- queries
; A word in a query: the media type of an `@media`, the name of a layer. The
; community set captures the operators of a query - "and", "or", "not",
; "only" - but not the word beside them, so `screen` was a gap in the tint.
(keyword_query) @keyword

; The `@scope` at-rule is newer than the community query set, so its keyword
; was a gap in the tint as well.
(scope_statement "@scope" @keyword.directive)
