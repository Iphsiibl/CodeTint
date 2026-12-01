; CodeTint tint rules for JSON.
;
; This file is the app's own layer on top of the vendored community query set
; (nvim-treesitter's `json` highlights). That set is shared with other
; editors; this file carries the rules that CodeTint needs and that the
; community set does not provide.
;
; Capture-name -> role mapping lives in `src/core/roles.ts`:
;   property.key                 tier 76 -> property
;   string                        tier 50 -> string
;
; The community set paints a key with `@property` and a string value with
; `@string`, but it only reaches the strings that sit directly in a pair or
; directly in an array. A string in a nested array (`[["a"]]`) is left without
; a role, so the whole `string` node is captured here: the key rule outranks
; this one, and every other string is a value.

; ---------------------------------------------------------------- keys
; A member's key is a property, not a string. The role table's key capture
; outranks the plain string capture below, so the quotes and the content of a
; key carry one role together.
(pair
  key: (string) @property.key)

; ---------------------------------------------------------------- values
; Every string is a string until the key rule says otherwise.
(string) @string
