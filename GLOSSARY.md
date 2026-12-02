# Glossary

CodeTint's domain vocabulary. Terms are resolved here; use them verbatim in specs, issues, code and tests. Do not substitute synonyms.

## Source & pipeline

| Term                   | Meaning                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Source**             | The text the tool works on: what the reader pasted, and later what a Format produced.                                                                                          |
| **Language**           | The programming language or data format a Source is written in, uniquely identified by a `LanguageId`.                                                                         |
| **Language profile**   | The per-language data the analysis reads instead of knowing a language's name: how to detect it, how to fold its captures onto roles, and the vocabulary its coarse tint uses. |
| **Language detection** | Inferring the `LanguageId` of a Source. Detection is always overridable by the user.                                                                                           |
| **Pipeline**           | The fixed processing order: Source → Parse → Annotate → AnalysisResult. Format is a separate, optional step.                                                                   |
| **Grammar**            | A tree-sitter grammar for one language, loaded as a WebAssembly module. The Grammar owns the tree the analysis reads.                                                          |
| **Query**              | One compiled set of tree-sitter capture patterns. Each language has three — one for tinting, one for the outline, one for findings — and they are never merged.                |
| **Format**             | Re-laying-out a Source's whitespace and indentation. A separate step, never a precondition of the pipeline; it produces a new Source.                                          |
| **Formatter**          | The tool that applies a Format. Prettier formats the languages Prettier supports; Ruff formats Python. A Language names its formatter, or names none.                          |
| **Format options**     | The style a Format applies, as defined by that Language's formatter.                                                                                                           |
| **Parse**              | Turning Source into a syntax tree with tree-sitter, for tinting and structure extraction.                                                                                      |
| **Annotate**           | Layering semantic roles, structure outline and findings onto the syntax tree.                                                                                                  |

## Result

| Term               | Meaning                                                                                                                                                                                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **AnalysisResult** | The complete output of one analysis: the analysed text, its segments, outline, findings, diagnostics and measurements. It carries no formatted text — a Format produces a new Source.                                                                                                      |
| **Segment**        | A contiguous span of output text carrying one `SemanticRole`. Segments tile the output exactly: no gaps, no overlap.                                                                                                                                                                       |
| **SemanticRole**   | The functional category of a segment. The atom of tinting: definition, call, type-reference, import, export, keyword, operator, punctuation, property, variable, parameter, string, number, boolean, null, comment, unknown. There is no literal role — a literal is coloured by its kind. |
| **Outline**        | The skeleton of a Source: what it defines and what that contains. A function in code, a rule in a stylesheet, a heading in a document.                                                                                                                                                     |
| **OutlineNode**    | One entry of the Outline, pointing at a span of source.                                                                                                                                                                                                                                    |
| **Outline kind**   | What kind of thing an OutlineNode names. Eleven today: import, export, function, method, class, interface, type, enum, constant, property, rule. An HTML element joins the set when that language lands.                                                                                   |
| **Finding**        | One detected problem, carrying a rule, a severity and an explanation.                                                                                                                                                                                                                      |
| **Rule**           | A specific check that detects one class of smell.                                                                                                                                                                                                                                          |
| **Severity**       | How important a Finding is: `info`, `warning` or `concern`.                                                                                                                                                                                                                                |
| **Marker**         | A Finding that names something left for a reader to see — a TODO, FIXME or HACK — rather than a fault in the code.                                                                                                                                                                         |
| **Smell**          | A Finding that names a fault in the code, as opposed to a Marker.                                                                                                                                                                                                                          |
| **Diagnostic**     | A non-fatal problem with the processing itself — ambiguous language detection, parse failure, oversized input.                                                                                                                                                                             |
| **Size budget**    | The limits one analysis runs inside: bytes, lines and findings. Past them the analysis still runs, but formatting is skipped and findings are capped.                                                                                                                                      |
| **Coarse tint**    | The fallback tint for a Source no Grammar matches: a lexical pass that paints comments, strings, numbers, words and punctuation, with no outline and no findings behind it.                                                                                                                |

## Rendering

| Term           | Meaning                                                                                                                                                                                                                                              |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tint**       | Rendering a Segment's colour from its SemanticRole.                                                                                                                                                                                                  |
| **Palette**    | A mapping of SemanticRole to colour, drawn on a surface. Ships as three sets — dark, light and high-contrast. Each Palette carries its own variant, and the interface chrome follows it. _Avoid_: theme, when you mean one of the three colour sets. |
| **Theme**      | The interface chrome around the code: surfaces, text, borders, controls. It always follows the active Palette's variant; there is no independent Theme to choose. _Avoid_: dark, light or high-contrast, which name Palettes.                        |
| **Highlight**  | Temporary emphasis on the current Segment or OutlineNode. Independent of Palette.                                                                                                                                                                    |
| **Share link** | A URL carrying the Source, the Palette and the Language encoded in the fragment.                                                                                                                                                                     |

## Boundaries

- **Client-only** — all processing happens in the browser. Source never leaves the user's device.
- **Out of scope by default** — anything not listed under a spec's _Solution_ section.
