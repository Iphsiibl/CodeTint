import { describe, expect, it } from 'vitest'
import { OUTLINE_KINDS, SEMANTIC_ROLES } from '../src/core/types'
import { LOCALES, MESSAGES, outlineKindLabel, roleLabel, t } from '../src/i18n/messages'

describe('the message catalogue', () => {
  it('has the same keys in every locale', () => {
    const reference = Object.keys(MESSAGES.en ?? {}).sort()
    for (const locale of LOCALES) {
      expect(Object.keys(MESSAGES[locale] ?? {}).sort(), locale).toEqual(reference)
    }
  })

  it('has a non-empty string for every key', () => {
    for (const locale of LOCALES) {
      for (const [key, value] of Object.entries(MESSAGES[locale] ?? {})) {
        expect(typeof value, `${locale}.${key}`).toBe('string')
        expect(value.trim().length, `${locale}.${key}`).toBeGreaterThan(0)
      }
    }
  })

  it('labels every semantic role in every locale', () => {
    for (const locale of LOCALES) {
      for (const role of SEMANTIC_ROLES) {
        expect(roleLabel(locale, role).trim().length, `${locale}.${role}`).toBeGreaterThan(0)
      }
    }
  })

  it('labels every outline kind in every locale', () => {
    for (const locale of LOCALES) {
      for (const kind of OUTLINE_KINDS) {
        expect(outlineKindLabel(locale, kind).trim().length, `${locale}.${kind}`).toBeGreaterThan(0)
      }
    }
  })

  it('gives every locale a distinct translation of the tagline', () => {
    expect(t('en', 'app.tagline')).not.toBe(t('zh', 'app.tagline'))
  })

  it('keeps the product name untranslated', () => {
    expect(t('en', 'app.title')).toBe('CodeTint')
    expect(t('zh', 'app.title')).toBe('CodeTint')
  })

  it('returns the catalogue entry for a key', () => {
    expect(t('en', 'app.title')).toBe(MESSAGES.en['app.title'])
    expect(t('zh', 'app.title')).toBe(MESSAGES.zh['app.title'])
  })
})
