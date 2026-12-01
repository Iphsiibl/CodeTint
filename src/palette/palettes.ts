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

/** The palette a reader chose. */
export type PaletteId = 'dark' | 'light' | 'high-contrast'

export const PALETTE_IDS: readonly PaletteId[] = ['dark', 'light', 'high-contrast']

/** Whether a string names a palette the tool ships. */
export function isPaletteId(value: string): value is PaletteId {
  return (PALETTE_IDS as readonly string[]).includes(value)
}

export type Palette = {
  id: PaletteId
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
 *
 * The high-contrast set is chosen for separation rather than convention. Two
 * constraints fight the familiar syntax hues: the AAA floor keeps every
 * colour brighter than a mid tone (relative luminance 0.3), and a red-green
 * deficiency collapses most of the warm hues onto one another. Sixteen
 * distinct roles above that floor therefore cannot keep the conventional
 * blue/green/red families; what they can do is stay at least a CIEDE2000
 * distance of 10 apart in normal vision and under protan, deutan and tritan
 * simulation alike. `tests/palette.test.ts` measures that distance, and the
 * role names — never the hue — carry the meaning.
 */
export const HIGH_CONTRAST_PALETTE: Palette = {
  id: 'high-contrast',
  variant: 'high-contrast',
  surface: '#000000',
  colors: {
    definition: '#b4b4fa',
    call: '#fafa00',
    'type-reference': '#d2c800',
    import: '#87c39b',
    export: '#82a06e',
    keyword: '#a082fa',
    operator: '#d2c8c8',
    punctuation: '#d2c8c8',
    property: '#fad2fa',
    variable: '#fafafa',
    parameter: '#aa8cbe',
    string: '#c8fa96',
    number: '#aa9600',
    boolean: '#d2aac8',
    null: '#aabe6e',
    comment: '#64a096',
    unknown: '#a0fac8',
  },
}

export const PALETTES: readonly Palette[] = [DARK_PALETTE, LIGHT_PALETTE, HIGH_CONTRAST_PALETTE]

export function getPalette(id: string): Palette {
  return PALETTES.find((palette) => palette.id === id) ?? DARK_PALETTE
}
