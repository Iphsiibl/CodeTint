import { describe, expect, it } from 'vitest'
import { SEMANTIC_ROLES } from '../src/core/types'
import { AA_CONTRAST_RATIO, AAA_CONTRAST_RATIO, contrastRatio } from '../src/palette/contrast'
import { getPalette, PALETTES } from '../src/palette/palettes'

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
