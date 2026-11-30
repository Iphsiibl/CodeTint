; CodeTint outline rules — CSS
; Convention: (declaration name: (id) @name) @outline.<kind>

(import_statement) @outline.import

(rule_set
  (selectors
    (class_selector
      (class_name) @name))) @outline.rule

(rule_set
  (selectors
    (id_selector
      (id_name) @name))) @outline.rule

(rule_set
  (selectors
    (tag_name) @name)) @outline.rule

(keyframes_statement
  (keyframes_name) @name) @outline.keyframes

(media_statement) @outline.at-rule
(supports_statement) @outline.at-rule
(charset_statement) @outline.at-rule
(namespace_statement) @outline.at-rule
(scope_statement) @outline.at-rule

(declaration
  (property_name) @name) @outline.property

