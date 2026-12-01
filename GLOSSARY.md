# Glossary

CodeTint's domain vocabulary. Terms are resolved here; use them verbatim in specs, issues, code and tests. Do not substitute synonyms.

## Source & pipeline

| Term                   | Meaning                                                                                                                                       |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **Source**             | The raw text the user pastes into the input area. Unformatted.                                                                                |
| **Language**           | The programming language or data format a Source is written in, uniquely identified by a `LanguageId`.                                        |
| **Language detection** | Inferring the `LanguageId` of a Source. Detection is always overridable by the user.                                                          |
| **Pipeline**           | The fixed processing order: Source → Parse → Annotate → AnalysisResult. Format is a separate, optional step.                                  |
| **Format**             | Re-laying-out whitespace and indentation with Prettier. A separate step, never a precondition of the pipeline.                                |
| **Format options**     | The style a Format applies: semicolons, quote style, indent width, print width, trailing commas, tabs, bracket spacing and arrow parentheses. |
| **Parse**              | Turning Source into a syntax tree with tree-sitter, for tinting and structure extraction.                                                     |
| **Annotate**           | Layering semantic roles, structure outline and findings onto the syntax tree.                                                                 |

## Result

| Term               | Meaning                                                                                                              |
| ------------------ | -------------------------------------------------------------------------------------------------------------------- |
| **AnalysisResult** | The complete output of one analysis: formatted text, segments, outline, findings and diagnostics.                    |
| **Segment**        | A contiguous span of output text carrying one `SemanticRole`. Segments tile the output exactly: no gaps, no overlap. |
| **SemanticRole**   | The functional category of a segment — definition, call, type, literal, import and so on. The atom of tinting.       |
| **Outline**        | The skeleton of the Source: imports, exports, functions, classes, types, top-level constants.                        |
| **OutlineNode**    | One entry of the Outline, pointing at a span of source.                                                              |
| **Finding**        | One detected problem, carrying a rule, a severity and an explanation.                                                |
| **Rule**           | A specific check that detects one class of smell.                                                                    |
| **Severity**       | How important a Finding is: `info`, `warning` or `concern`.                                                          |
| **Marker**         | A Finding that names something left for a reader to see — a TODO, FIXME or HACK — rather than a fault in the code.   |
| **Smell**          | A Finding that names a fault in the code, as opposed to a Marker.                                                    |
| **Diagnostic**     | A non-fatal problem with the processing itself — ambiguous language detection, parse failure, oversized input.       |

## Rendering

| Term           | Meaning                                                                           |
| -------------- | --------------------------------------------------------------------------------- |
| **Tint**       | Rendering a Segment's colour from its SemanticRole.                               |
| **Palette**    | A mapping of SemanticRole to colour. Ships as dark, light and high-contrast sets. |
| **Theme**      | The whole interface colour scheme, paired with a Palette.                         |
| **Highlight**  | Temporary emphasis on the current Segment or OutlineNode. Independent of Palette. |
| **Share link** | A URL carrying the Source (and optionally the Palette) encoded in the fragment.   |

## Boundaries

- **Client-only** — all processing happens in the browser. Source never leaves the user's device.
- **Out of scope by default** — anything not listed under a spec's _Solution_ section.
