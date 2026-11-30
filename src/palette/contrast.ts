/**
 * WCAG 2 contrast, in the small.
 *
 * The palettes are the only place where colour is decided, so this is where
 * the rule that keeps them readable lives: every role colour has to reach a
 * contrast ratio of 4.5:1 against the surface it is drawn on.
 */

/** The relative luminance of a colour, as WCAG 2 defines it. */
export function relativeLuminance(hex: string): number {
  const value = hex.replace('#', '')
  const channel = (index: number): number => parseInt(value.slice(index, index + 2), 16) / 255
  const linear = (raw: number): number =>
    raw <= 0.03928 ? raw / 12.92 : ((raw + 0.055) / 1.055) ** 2.4
  const red = linear(channel(0))
  const green = linear(channel(2))
  const blue = linear(channel(4))
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/** The contrast ratio between two colours, as WCAG 2 defines it. */
export function contrastRatio(foreground: string, background: string): number {
  const one = relativeLuminance(foreground)
  const other = relativeLuminance(background)
  const light = Math.max(one, other)
  const dark = Math.min(one, other)
  return (light + 0.05) / (dark + 0.05)
}

/** The contrast ratio WCAG 2 AA asks of ordinary text. */
export const AA_CONTRAST_RATIO = 4.5

/** The contrast ratio WCAG 2 AAA asks of ordinary text. */
export const AAA_CONTRAST_RATIO = 7
