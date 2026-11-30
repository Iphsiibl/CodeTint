; CodeTint outline rules — Markdown
; Convention: (declaration name: (id) @name) @outline.<kind>
;
; Notes on the vendored wasm (tree-sitter-markdown v0.5.4, the Rust rewrite):
;  - there is NO `heading_content` node; heading text is an `inline` node, and
;    inline content is opaque to the block grammar (D2h/D2i).
;  - `atx_heading` has the `inline` as a DIRECT child;
;  - `setext_heading` wraps its text in `paragraph > inline`.

(atx_heading
  (inline) @name) @outline.heading

(setext_heading
  (paragraph
    (inline) @name)) @outline.heading

(fenced_code_block
  (info_string
    (language) @name)) @outline.code-block

(indented_code_block) @outline.code-block

(link_reference_definition
  (link_label) @name) @outline.link-definition

(thematic_break) @outline.rule

