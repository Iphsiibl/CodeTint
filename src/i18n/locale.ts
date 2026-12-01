/**
 * Which locale the interface opens in, and where a choice is kept.
 *
 * The interface speaks the reader's browser language unless the reader has
 * said otherwise before: a stored choice wins, because it is the only
 * evidence of what the reader actually wants.
 */
import { LOCALES, type Locale } from './messages'

/** Where the reader's choice is kept between visits. */
export const LOCALE_STORAGE_KEY = 'codetint.locale'

function isLocale(value: string | null | undefined): value is Locale {
  return value !== null && value !== undefined && (LOCALES as readonly string[]).includes(value)
}

/**
 * The locale a list of language tags names.
 *
 * Only the language subtag matters: `zh`, `zh-CN`, `zh-Hant-TW` and `ZH` are
 * all Chinese. Tags are read in the order the browser lists them — its order
 * of preference — and the first supported one wins; a tag for a language the
 * interface does not speak is skipped. English is the fallback when none of
 * them is supported.
 */
export function localeFromLanguages(languages: readonly string[] | undefined): Locale {
  for (const language of languages ?? []) {
    const tag = language.trim().toLowerCase()
    if (tag.startsWith('zh')) return 'zh'
    if (tag.startsWith('en')) return 'en'
  }
  return 'en'
}

/** The locale to start in: the stored choice, else the browser's language. */
export function initialLocale(
  stored: string | null | undefined,
  languages: readonly string[] | undefined,
): Locale {
  return isLocale(stored) ? stored : localeFromLanguages(languages)
}

/** The language tags the browser offers, most preferred first. */
export function browserLanguages(): readonly string[] {
  const languages = globalThis.navigator?.languages
  if (languages !== undefined && languages.length > 0) return languages
  const language = globalThis.navigator?.language
  return language === undefined || language === '' ? [] : [language]
}

/** The locale the reader chose last time, if the browser kept it. */
export function readStoredLocale(): string | null {
  try {
    return globalThis.localStorage?.getItem(LOCALE_STORAGE_KEY) ?? null
  } catch {
    // Storage can be denied outright; the browser's language still works.
    return null
  }
}

/** Remember the locale for the next visit. */
export function storeLocale(locale: Locale): void {
  try {
    globalThis.localStorage?.setItem(LOCALE_STORAGE_KEY, locale)
  } catch {
    // A stored choice is a convenience, never a requirement.
  }
}
