; CodeTint outline rules — HTML
; Convention: (declaration name: (id) @name) @outline.<kind>

(element
  (start_tag
    (tag_name) @name)) @outline.element

(script_element
  (start_tag
    (tag_name) @name)) @outline.script

(style_element
  (start_tag
    (tag_name) @name)) @outline.style

(doctype) @outline.doctype

