import { describe, expect, it } from 'vitest'
import { SEMANTIC_ROLES } from '../src/core/types'
import { AA_CONTRAST_RATIO, AAA_CONTRAST_RATIO, contrastRatio } from '../src/palette/contrast'
import { CVD_TYPES, deltaE2000, labFromHex, simulateCvd } from '../src/palette/colorVision'
import { getPalette, HIGH_CONTRAST_PALETTE, PALETTES } from '../src/palette/palettes'

describe('the palettes', () => {
  it('gives every role a colour', () => {
    for (const palette of PALETTES) {
      for (const role of SEMANTIC_ROLES) {
        expect(palette.colors[role], `${palette.id}.${role}`).toMatch(/^#[0-9a-f]{6}$/i)
      }
    }
  })

  it('uses sixteen colours for the seventeen roles', () => {
    for (const palette of PALETTES) {
      const distinct = new Set(Object.values(palette.colors))
      expect(distinct.size, palette.id).toBe(16)
    }
  })

  it('shares one colour between the operator and the punctuation', () => {
    for (const palette of PALETTES) {
      expect(palette.colors.operator).toBe(palette.colors.punctuation)
    }
  })

  it('gives the unclassified role its own colour', () => {
    for (const palette of PALETTES) {
      const distinct = new Set(Object.values(palette.colors))
      expect(distinct.has(palette.colors.unknown), palette.id).toBe(true)
    }
  })

  it('falls back to the dark palette for an unknown id', () => {
    expect(getPalette('nope').id).toBe('dark')
    expect(getPalette('light').id).toBe('light')
  })
})

describe('the palettes against WCAG 2 AA', () => {
  it('gives every role a colour that reaches 4.5:1 on its own surface', () => {
    for (const palette of PALETTES) {
      for (const role of SEMANTIC_ROLES) {
        const ratio = contrastRatio(palette.colors[role], palette.surface)
        expect(ratio, `${palette.id}.${role} on ${palette.surface}`).toBeGreaterThanOrEqual(
          AA_CONTRAST_RATIO,
        )
      }
    }
  })
})

describe('the high-contrast palette', () => {
  it('reaches 7:1 on black, the AAA ratio', () => {
    const palette = PALETTES.find((candidate) => candidate.id === 'high-contrast')
    expect(palette).toBeDefined()
    for (const role of SEMANTIC_ROLES) {
      const ratio = contrastRatio(palette?.colors[role] as string, palette?.surface as string)
      expect(ratio, `high-contrast.${role}`).toBeGreaterThanOrEqual(AAA_CONTRAST_RATIO)
    }
  })
})

/**
 * How far apart two role colours have to stay once the colour-vision
 * simulation has been applied.
 *
 * CIEDE2000's just-noticeable-difference is about 2.3, so 10 is a difference a
 * reader does not have to hunt for. The number is a choice, not a measurement:
 * it is the smallest threshold at which the high-contrast palette's closest
 * pair still reads as two colours, and the test reports the pair it measured.
 */
const MINIMUM_CVD_DELTA_E = 10

describe('the colour-vision-deficiency simulation', () => {
  it('reproduces the published CIEDE2000 worked examples', () => {
    // Sharma, Wu and Dalal's worked examples, which are independent of this
    // implementation: the formula is wrong if these disagree.
    expect(deltaE2000({ l: 50, a: 2.6772, b: -79.7751 }, { l: 50, a: 0, b: -82.7485 })).toBeCloseTo(
      2.0425,
      3,
    )
    expect(deltaE2000({ l: 50, a: 3.1571, b: -77.2803 }, { l: 50, a: 0, b: -82.7485 })).toBeCloseTo(
      2.8615,
      3,
    )
  })

  it('converts a colour to the Lab it is known to have', () => {
    // sRGB white is Lab(100, 0, 0) and sRGB black is Lab(0, 0, 0).
    const white = labFromHex('#ffffff')
    expect(white.l).toBeCloseTo(100, 1)
    expect(white.a).toBeCloseTo(0, 2)
    expect(white.b).toBeCloseTo(0, 2)
    const black = labFromHex('#000000')
    expect(black.l).toBeCloseTo(0, 4)
  })

  it('leaves white white under every simulation', () => {
    // A deficiency simulation is a colour transform, not a tint: the neutral
    // axis stays where it is.
    for (const deficiency of CVD_TYPES) {
      const simulated = simulateCvd('#ffffff', deficiency)
      expect(deltaE2000(labFromHex(simulated), labFromHex('#ffffff')), deficiency).toBeLessThan(1)
    }
  })

  it('collapses red and green under protanopia and deuteranopia', () => {
    // The defining loss of the red-green deficiencies: two colours that are
    // 86 apart to a reader with normal vision come much closer.
    const normal = deltaE2000(labFromHex('#ff0000'), labFromHex('#00ff00'))
    expect(normal).toBeGreaterThan(80)
    for (const deficiency of ['protanopia', 'deuteranopia'] as const) {
      const simulated = deltaE2000(
        labFromHex(simulateCvd('#ff0000', deficiency)),
        labFromHex(simulateCvd('#00ff00', deficiency)),
      )
      expect(simulated, deficiency).toBeLessThan(normal / 2)
    }
  })
})

describe('the high-contrast palette under colour vision deficiency', () => {
  const colours = [...new Set(Object.values(HIGH_CONTRAST_PALETTE.colors))]

  it('has the sixteen colours the palette uses', () => {
    expect(colours.length).toBe(16)
  })

  for (const deficiency of CVD_TYPES) {
    it(`keeps every pair apart under ${deficiency}`, () => {
      const simulated = colours.map((colour) => simulateCvd(colour, deficiency))
      let closest = Number.POSITIVE_INFINITY
      let closestPair = ''
      for (let left = 0; left < simulated.length; left += 1) {
        for (let right = left + 1; right < simulated.length; right += 1) {
          const distance = deltaE2000(
            labFromHex(simulated[left] as string),
            labFromHex(simulated[right] as string),
          )
          if (distance < closest) {
            closest = distance
            closestPair = `${colours[left]} vs ${colours[right]}`
          }
        }
      }
      expect(closest, `closest pair ${closestPair} under ${deficiency}`).toBeGreaterThanOrEqual(
        MINIMUM_CVD_DELTA_E,
      )
    })
  }
})
