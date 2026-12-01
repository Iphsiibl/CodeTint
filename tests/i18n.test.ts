import { describe, expect, it } from 'vitest'
import {
  DIAGNOSTIC_CODES,
  FINDING_RULES,
  FINDING_SEVERITIES,
  OUTLINE_KINDS,
  SEMANTIC_ROLES,
} from '../src/core/types'
import { initialLocale, localeFromLanguages } from '../src/i18n/locale'
import {
  LOCALES,
  MESSAGES,
  diagnosticExplanation,
  findingExplanation,
  findingRuleLabel,
  findingSeverityLabel,
  outlineKindLabel,
  roleLabel,
  t,
} from '../src/i18n/messages'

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

  it('labels every finding rule in every locale', () => {
    for (const locale of LOCALES) {
      for (const rule of FINDING_RULES) {
        expect(findingRuleLabel(locale, rule).trim().length, `${locale}.${rule}`).toBeGreaterThan(0)
      }
    }
  })

  it('labels every finding severity in every locale', () => {
    for (const locale of LOCALES) {
      for (const severity of FINDING_SEVERITIES) {
        expect(
          findingSeverityLabel(locale, severity).trim().length,
          `${locale}.${severity}`,
        ).toBeGreaterThan(0)
      }
    }
  })

  it('explains every finding rule in every locale', () => {
    // A finding without an explanation is a rule name and a line number, and
    // says nothing about what is wrong.
    for (const locale of LOCALES) {
      for (const rule of FINDING_RULES) {
        const explanation = findingExplanation(locale, rule, { actual: 4, limit: 4 })
        expect(explanation.trim().length, `${locale}.${rule}`).toBeGreaterThan(0)
        expect(explanation, `${locale}.${rule}`).not.toContain('{')
      }
    }
  })

  it('reports every diagnostic in every locale', () => {
    // A diagnostic the reader cannot read is a diagnostic the reader does not
    // have.
    for (const locale of LOCALES) {
      for (const code of DIAGNOSTIC_CODES) {
        const explanation = diagnosticExplanation(locale, { code, detail: 'the detail' })
        expect(explanation.trim().length, `${locale}.${code}`).toBeGreaterThan(0)
        expect(explanation, `${locale}.${code}`).not.toContain('{')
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

describe('the locale the interface opens in', () => {
  it('follows the browser language, Chinese first by prefix', () => {
    expect(localeFromLanguages(['zh-CN', 'en-US'])).toBe('zh')
    expect(localeFromLanguages(['zh-Hant-TW'])).toBe('zh')
    expect(localeFromLanguages(['ZH'])).toBe('zh')
    expect(localeFromLanguages(['en-GB', 'zh-CN'])).toBe('en')
    expect(localeFromLanguages(['fr-FR', 'en-US'])).toBe('en')
  })

  it('falls back to English when the browser names no language', () => {
    expect(localeFromLanguages([])).toBe('en')
    expect(localeFromLanguages(undefined)).toBe('en')
    expect(localeFromLanguages([''])).toBe('en')
  })

  it('prefers a stored choice over the browser language', () => {
    expect(initialLocale('zh', ['en-US'])).toBe('zh')
    expect(initialLocale('en', ['zh-CN'])).toBe('en')
  })

  it('ignores a stored value that names no locale', () => {
    expect(initialLocale('klingon', ['zh-CN'])).toBe('zh')
    expect(initialLocale(null, ['en-US'])).toBe('en')
    expect(initialLocale(undefined, [])).toBe('en')
  })
})
