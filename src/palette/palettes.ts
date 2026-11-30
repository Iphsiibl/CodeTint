/**
 * Palettes.
 *
 * A palette is pure data: a colour per semantic role. Nothing in the
 * analysis knows that colours exist, so a palette can be replaced without
 * touching a line of analysis code.
 *
 * Seventeen roles share sixteen colours: `operator` and `punctuation` are
 * both structural tokens and read better as one colour. `unknown` keeps its
 * own dim colour, so a part of the source the analyser could not classify
 * still looks different from a comment.
 *
 * Every colour meets the WCAG 2 AA contrast ratio of 4.5:1 against the
 * palette's own surface, which is the surface the palette is rendered on.
 * `tests/palette.test.ts` measures this, and the end-to-end test checks the
 * rendered page with axe.
 */
import type { SemanticRole } from '../core/types'

/**
 * Which variant of a palette this is.
 *
 * Not the glossary's `Theme` - the Theme is the whole interface colour scheme,
 * paired with a Palette. This is the palette's own variant: a dark palette is
 * drawn on a dark surface, a light palette on a light one, the high-contrast
 * palette on black.
 */
export type PaletteVariant = 'dark' | 'light' | 'high-contrast'

export type Palette = {
  id: string
  /** The variant the palette is designed for. */
  variant: PaletteVariant
  /** The surface the palette's colours are measured against. */
  surface: string
  /** The colour of each role. */
  colors: Record<SemanticRole, string>
}

export const DARK_PALETTE: Palette = {
  id: 'dark',
  variant: 'dark',
  surface: '#161b22',
  colors: {
    definition: '#58a6ff',
    call: '#d2a8ff',
    'type-reference': '#ffa657',
    import: '#7ee787',
    export: '#56d364',
    keyword: '#ff7b72',
    operator: '#ffa198',
    punctuation: '#ffa198',
    property: '#f778ba',
    variable: '#c9d1d9',
    parameter: '#e3b341',
    string: '#a5d6ff',
    number: '#79c0ff',
    boolean: '#f97583',
    null: '#8b949e',
    comment: '#9da7b3',
    unknown: '#7d8590',
  },
}

export const LIGHT_PALETTE: Palette = {
  id: 'light',
  variant: 'light',
  surface: '#f6f8fa',
  colors: {
    definition: '#0550ae',
    call: '#8250df',
    'type-reference': '#953800',
    import: '#1a7f37',
    export: '#0f766e',
    keyword: '#cf222e',
    operator: '#24292f',
    punctuation: '#24292f',
    property: '#0a3069',
    variable: '#1f2328',
    parameter: '#9a6700',
    string: '#116329',
    number: '#0e7490',
    boolean: '#b45309',
    null: '#5d6673',
    comment: '#57606a',
    unknown: '#656e76',
  },
}

/**
 * The high-contrast palette.
 *
 * Every colour here clears the WCAG 2 AAA ratio of 7:1 against a black
 * surface, where the other two palettes clear the AA ratio of 4.5:1.
 */
export const HIGH_CONTRAST_PALETTE: Palette = {
  id: 'high-contrast',
  variant: 'high-contrast',
  surface: '#000000',
  colors: {
    definition: '#5cc8ff',
    call: '#ffd75f',
    'type-reference': '#ffab70',
    import: '#7ef29b',
    export: '#5ffbc7',
    keyword: '#ff6b8a',
    operator: '#f0f6fc',
    punctuation: '#f0f6fc',
    property: '#ff9ff0',
    variable: '#ffffff',
    parameter: '#d2a8ff',
    string: '#c8ff4d',
    number: '#ff8c42',
    boolean: '#ff7a7a',
    null: '#8fa1b3',
    comment: '#b8c4d0',
    unknown: '#9aa7b4',
  },
}

export const PALETTES: readonly Palette[] = [DARK_PALETTE, LIGHT_PALETTE, HIGH_CONTRAST_PALETTE]

export function getPalette(id: string): Palette {
  return PALETTES.find((palette) => palette.id === id) ?? DARK_PALETTE
}
