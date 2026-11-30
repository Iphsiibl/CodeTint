import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LANGUAGE_IDS, type LanguageId } from './core/grammarRegistry'
import type { AnalysisResult } from './core/types'
import { roleLabel, t, LOCALES, type Locale, type MessageKey } from './i18n/messages'
import { getPalette, PALETTES } from './palette/palettes'
import { CodeView } from './ui/CodeView'
import { analyzeInWorker } from './worker/client'

type Status = 'empty' | 'analysing' | 'ready' | 'error'

export default function App() {
  // The page starts empty on purpose: the grammar is pulled by the first
  // paste, not by the page load (evidence report, section D7).
  const [source, setSource] = useState('')
  const [language, setLanguage] = useState<LanguageId>('typescript')
  const [paletteId, setPaletteId] = useState(PALETTES[0]!.id)
  const [locale, setLocale] = useState<Locale>('en')
  const [result, setResult] = useState<AnalysisResult | null>(null)
  const [status, setStatus] = useState<Status>('empty')
  const [error, setError] = useState<string | null>(null)
  const requestId = useRef(0)

  const palette = useMemo(() => getPalette(paletteId), [paletteId])

  // The palette carries the surface it is designed for, so the surface follows
  // the colours rather than the other way round.
  useEffect(() => {
    document.documentElement.dataset.variant = palette.variant
  }, [palette.variant])

  // The window title is interface text, so it comes from the catalogue.
  useEffect(() => {
    document.title = t(locale, 'app.title')
  }, [locale])

  const run = useCallback((text: string, lang: LanguageId) => {
    if (text.trim() === '') {
      setResult(null)
      setStatus('empty')
      return
    }
    const id = ++requestId.current
    setStatus('analysing')
    analyzeInWorker(text, lang).then(
      (analysis) => {
        // A newer request has already started; its result is the one that counts.
        if (id !== requestId.current) return
        setResult(analysis)
        setError(null)
        setStatus('ready')
      },
      (reason: unknown) => {
        if (id !== requestId.current) return
        setResult(null)
        setError(reason instanceof Error ? reason.message : String(reason))
        setStatus('error')
      },
    )
  }, [])

  useEffect(() => {
    const handle = setTimeout(() => run(source, language), 200)
    return () => clearTimeout(handle)
  }, [run, source, language])

  const stats = result?.stats

  return (
    <div className="app">
      <header className="app-header">
        <h1>{t(locale, 'app.title')}</h1>
        <p className="tagline">{t(locale, 'app.tagline')}</p>
        <div className="controls">
          <label>
            {t(locale, 'input.language')}
            <select
              value={language}
              onChange={(event) => setLanguage(event.target.value as LanguageId)}
              data-testid="language-select"
            >
              {LANGUAGE_IDS.map((id) => (
                <option key={id} value={id}>
                  {t(locale, `language.${id}` as 'language.typescript')}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t(locale, 'output.palette')}
            <select
              value={paletteId}
              onChange={(event) => setPaletteId(event.target.value)}
              data-testid="palette-select"
            >
              {PALETTES.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {t(locale, `palette.${entry.id}` as MessageKey)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t(locale, 'ui.language')}
            <select
              value={locale}
              onChange={(event) => setLocale(event.target.value as Locale)}
              data-testid="locale-select"
            >
              {LOCALES.map((id) => (
                <option key={id} value={id}>
                  {t(locale, `locale.${id}` as MessageKey)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>

      <main className="app-main">
        <section className="panel">
          <h2>{t(locale, 'input.label')}</h2>
          <textarea
            value={source}
            onChange={(event) => setSource(event.target.value)}
            placeholder={t(locale, 'input.placeholder')}
            spellCheck={false}
            data-testid="source-input"
            aria-label={t(locale, 'input.label')}
          />
        </section>

        <section className="panel">
          <h2>{t(locale, 'output.label')}</h2>
          <div className="status" data-testid="status">
            {status === 'analysing' && t(locale, 'status.analysing')}
            {status === 'error' && t(locale, 'status.error')}
            {status === 'empty' && t(locale, 'status.empty')}
            {status === 'ready' && !result?.rootHasError && t(locale, 'status.ready')}
            {status === 'ready' && result?.rootHasError && t(locale, 'status.parseError')}
            {error !== null && status === 'error' && <span className="error-detail">{error}</span>}
          </div>
          {result && (
            <CodeView
              source={source}
              segments={result.segments}
              palette={palette}
              locale={locale}
            />
          )}
        </section>
      </main>

      {stats && (
        <footer className="app-footer">
          <dl className="stats">
            <div>
              <dt>{t(locale, 'stats.coverage')}</dt>
              <dd data-testid="coverage">{stats.coverage.colouredBytePct.toFixed(2)}%</dd>
            </div>
            <div>
              <dt>{t(locale, 'stats.segments')}</dt>
              <dd data-testid="segments">{result?.segments.length ?? 0}</dd>
            </div>
            <div>
              <dt>{t(locale, 'stats.leaves')}</dt>
              <dd data-testid="leaves">{stats.leaves}</dd>
            </div>
          </dl>
          <ul className="legend" aria-label={t(locale, 'output.legend')}>
            {Object.entries(stats.roleCounts).map(([role, count]) => (
              <li key={role}>
                <span
                  className="swatch"
                  style={{
                    background: palette.colors[role as keyof typeof palette.colors],
                  }}
                />
                {roleLabel(locale, role as Parameters<typeof roleLabel>[1])} ({count})
              </li>
            ))}
          </ul>
        </footer>
      )}

      <p className="visually-hidden" aria-live="polite">
        {status === 'analysing' ? t(locale, 'status.analysing') : ''}
      </p>
    </div>
  )
}
