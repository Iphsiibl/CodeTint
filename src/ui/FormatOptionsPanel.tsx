import type { FormatOptions } from '../core/format'
import { t, type Locale } from '../i18n/messages'

export type FormatOptionsPanelProps = {
  options: FormatOptions
  onChange(options: FormatOptions): void
  locale: Locale
}

/**
 * The style options the formatter applies.
 *
 * Every option here is one of the formatter's own, and every one of them
 * changes the result, so the panel shows them all: semicolons, the quote
 * style, the width of an indent, the width of a line, trailing commas, tabs
 * against spaces, the space inside brackets and the brackets around an arrow
 * function's argument.
 */
export function FormatOptionsPanel({ options, onChange, locale }: FormatOptionsPanelProps) {
  const set = <K extends keyof FormatOptions>(key: K, value: FormatOptions[K]) => {
    onChange({ ...options, [key]: value })
  }

  return (
    <div className="format-options-grid">
      <label className="format-option format-option-toggle">
        <input
          type="checkbox"
          data-testid="format-option-semi"
          checked={options.semi}
          onChange={(event) => set('semi', event.target.checked)}
        />
        {t(locale, 'format.option.semi')}
      </label>

      <label className="format-option">
        {t(locale, 'format.option.quote')}
        <select
          data-testid="format-option-quote"
          value={options.singleQuote ? 'single' : 'double'}
          onChange={(event) => set('singleQuote', event.target.value === 'single')}
        >
          <option value="single">{t(locale, 'format.quote.single')}</option>
          <option value="double">{t(locale, 'format.quote.double')}</option>
        </select>
      </label>

      <label className="format-option">
        {t(locale, 'format.option.tabWidth')}
        <input
          type="number"
          data-testid="format-option-tab-width"
          min={1}
          max={10}
          value={options.tabWidth}
          onChange={(event) => set('tabWidth', numberOr(event.target.value, options.tabWidth))}
        />
      </label>

      <label className="format-option">
        {t(locale, 'format.option.printWidth')}
        <input
          type="number"
          data-testid="format-option-print-width"
          min={20}
          max={200}
          value={options.printWidth}
          onChange={(event) => set('printWidth', numberOr(event.target.value, options.printWidth))}
        />
      </label>

      <label className="format-option">
        {t(locale, 'format.option.trailingComma')}
        <select
          data-testid="format-option-trailing-comma"
          value={options.trailingComma}
          onChange={(event) =>
            set('trailingComma', event.target.value as FormatOptions['trailingComma'])
          }
        >
          <option value="none">{t(locale, 'format.trailingComma.none')}</option>
          <option value="es5">{t(locale, 'format.trailingComma.es5')}</option>
          <option value="all">{t(locale, 'format.trailingComma.all')}</option>
        </select>
      </label>

      <label className="format-option format-option-toggle">
        <input
          type="checkbox"
          data-testid="format-option-use-tabs"
          checked={options.useTabs}
          onChange={(event) => set('useTabs', event.target.checked)}
        />
        {t(locale, 'format.option.useTabs')}
      </label>

      <label className="format-option format-option-toggle">
        <input
          type="checkbox"
          data-testid="format-option-bracket-spacing"
          checked={options.bracketSpacing}
          onChange={(event) => set('bracketSpacing', event.target.checked)}
        />
        {t(locale, 'format.option.bracketSpacing')}
      </label>

      <label className="format-option">
        {t(locale, 'format.option.arrowParens')}
        <select
          data-testid="format-option-arrow-parens"
          value={options.arrowParens}
          onChange={(event) =>
            set('arrowParens', event.target.value as FormatOptions['arrowParens'])
          }
        >
          <option value="always">{t(locale, 'format.arrowParens.always')}</option>
          <option value="avoid">{t(locale, 'format.arrowParens.avoid')}</option>
        </select>
      </label>
    </div>
  )
}

/** A number the reader typed, or the one that was there before. */
function numberOr(text: string, fallback: number): number {
  const value = Number(text)
  return Number.isFinite(value) ? value : fallback
}
