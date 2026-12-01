# Implementation plan — issue #10 "Ship three palettes and a Chinese/English interface"

## What the ticket asks for

- [x] Dark, light and high-contrast palettes are selectable, and choosing one
      changes data only: it re-colours the result without re-running the
      analysis or re-fetching the grammar
- [x] The high-contrast palette stays distinguishable under a simulation of
      common colour-vision deficiencies
- [x] The interface switches between Chinese and English at runtime, opening in
      the browser's language
- [x] Hovering a segment names its semantic role
- [x] Clicking a segment highlights every occurrence of that name, reversibly
- [x] A plain-text view of the source is always one control away
- [x] No information is carried by colour alone: every segment names its role
      in text, and the outline and the findings are text

## Measured facts that shape the work

- **The old high-contrast palette was not colour-vision safe.** Simulating
  full-severity protanopia, deuteranopia and tritanopia (Machado, Oliveira and
  Fernandes 2009, matrices applied in linear RGB) and measuring CIEDE2000
  between every pair of the 16 role colours gave minima of **2.44** (protan),
  **1.60** (deutan) and **2.51** (tritan). Values that low mean two roles look
  like the same colour to a reader with that deficiency. The worst deutan pair
  was `#5cc8ff` (definition) against `#d2a8ff` (parameter); the worst protan
  pair was `#ff9ff0` (property) against `#d2a8ff`.
- **Contrast and colour-vision safety pull against each other.** The palette is
  drawn on black, and the project promises every role at AAA (7:1) on its
  surface, which forces a relative luminance of at least 0.3 for every colour.
  At that luminance there is little room to move in the blue–yellow direction
  that protanopia and deuteranopia preserve, and less in the red–green one they
  collapse, so hue convention cannot carry the separation. The roles are told
  apart by lightness and by name; the palette is optimised for measured
  distance, not for the familiar hues.
- **The palette is data for the renderer, not an input to the analysis.**
  `AnalysisResult` carries roles, not colours; `CodeView` writes the colours as
  custom properties on the wrapper. A palette change is therefore a style
  change. Counting the worker's `analyze` messages is a direct test of that:
  the count must not move when the palette does.
- **The interface was English-only in one line.** `App` held
  `useState<Locale>('en')`; every other string already came from
  `src/i18n/messages.ts`, and both catalogues were already complete. The
  missing piece was choosing the locale, not translating it.
- **A segment's role was only a `title`.** That names the role to a pointer
  after the browser's delay and to a screen reader as a description, but there
  was no visible affordance, and a `title` alone cannot be tested for
  appearance or read on a touch screen. The role name needed to be shown, and
  the token text needed to be addressable, for the highlight to mean "every
  occurrence of this name".

## The work

1. `src/palette/colorVision.ts` — the colour-vision simulation and the colour
   distance: Machado's matrices in linear RGB, sRGB↔linear conversion, CIE Lab,
   and CIEDE2000. Pure functions, no DOM.
2. `src/palette/palettes.ts` — the high-contrast palette retuned against that
   simulation (16 colours, every pair at least ΔE 10 under normal vision and
   under each of the three deficiencies, every colour still AAA on black). The
   rationale is written beside the data.
3. `tests/palette.test.ts` — the simulation is checked against Sharma's
   published CIEDE2000 worked examples (2.0425 and 2.8615), white is checked to
   be invariant, red and green are checked to collapse under protanopia and
   deuteranopia, and the high-contrast palette is held to the ΔE 10 floor under
   each deficiency. The existing AA and AAA assertions stay.
4. `src/i18n/locale.ts` — which locale to open in and where a choice is kept:
   the first supported tag in `navigator.languages` wins (`zh*` → `zh`,
   `en*` → `en`, anything else skipped), a stored choice wins over the browser,
   and the choice is kept in `localStorage` under `codetint.locale`. Storage
   that is denied is a convenience lost, never an error.
5. `tests/i18n.test.ts` — the opening-locale rules, including the browser's
   order of preference, the fallback, a stored choice and an invalid stored
   value.
6. `src/App.tsx` — the locale starts from the browser and is remembered when
   chosen; `document.documentElement.lang` follows it; a view switch chooses
   between the tinted output and plain text, with plain text rendered as a
   selectable `<pre>`.
7. `src/ui/CodeView.tsx` — each segment carries its token text in `data-name`
   and its role name in `title`; hovering shows the role name and the token
   beside the pointer in a tooltip; clicking a token marks every segment with
   the same token text, a second click or Escape clears it. The mark is applied
   as a class after rendering, so highlighting never rebuilds the ~100 000
   spans of a large file and never loses the scroll position. The mark is a
   translucent grey with an outline in the segment's own colour, not a palette
   colour, so it survives a palette change.
8. `src/i18n/messages.ts` — the new controls in both catalogues:
   `output.view`, `output.tinted`, `output.plain`, `output.plainText` and the
   live-region `output.highlighted`.
9. `src/styles.css` — the view switch, the plain-text view, the highlight and
   the tooltip. The tooltip is positioned against the viewport and ignores the
   pointer, so it cannot flicker by being entered.
10. `e2e/codetint.spec.ts` — the browser path: the count of worker `analyze`
    messages does not move across a palette switch, the colours do; hovering
    names the role; clicking highlights both occurrences of `readSource` and a
    second click or Escape clears it; plain text shows the source exactly and
    the tint comes back; every segment has a role name; a `zh-CN` browser opens
    in Chinese; switching at runtime flips the strings and survives a reload.
11. `README.md` — the issue summary, and #10 removed from "Still to come".

## What it measured

The high-contrast palette's minimum CIEDE2000 distance between any two of its
16 role colours, measured by `tests/palette.test.ts`:

| Vision | Minimum ΔE between two role colours |
| --- | --- |
| Normal | 10.368 |
| Protanopia | 10.233 |
| Deuteranopia | 10.017 |
| Tritanopia | 10.019 |

Every colour still measures at least 7:1 against the black surface, so the AAA
promise and the colour-vision floor hold at the same time. The threshold is 10:
below it, two colours read as shades of one another rather than as two roles.

The opening locale is measured in `tests/i18n.test.ts`: `['zh-Hant-TW',
'en-US']` opens in Chinese, `['en-GB', 'zh-CN']` opens in English because the
browser prefers English, an empty list falls back to English, and a stored
`zh` wins over an English browser. The browser suite checks the same rule
through a real `zh-CN` context, and checks that the whole interface — not only
the tagline — changes.

The palette test counts worker messages rather than trusting the render: after
the initial analysis, switching dark → light → high contrast leaves the count
unchanged and the segment count unchanged while the computed colour of the
definition changes. That is the ticket's "changes data only", measured.
