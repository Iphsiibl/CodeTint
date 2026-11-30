import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LANGUAGE_IDS, type LanguageId } from './core/grammarRegistry'
import type { AnalysisResult, OutlineNode } from './core/types'
import { roleLabel, t, LOCALES, type Locale, type MessageKey } from './i18n/messages'
import { getPalette, PALETTES } from './palette/palettes'
import { CodeView } from './ui/CodeView'
import { capFindings, FindingsPanel, type SeverityFilter } from './ui/FindingsPanel'
import { OutlinePanel } from './ui/OutlinePanel'
import { analyzeInWorker } from './worker/client'

type Status = 'empty' | 'analysing' | 'ready' | 'error'

/** How far above the place an entry names the output stops. */
const SCROLL_MARGIN = 4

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
  const [severity, setSeverity] = useState<SeverityFilter>('all')
  const requestId = useRef(0)
  const codeViewRef = useRef<HTMLPreElement>(null)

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

  // The outline and the findings point at offsets in the source. The code view
  // writes an anchor at each of them, so picking an entry is a matter of
  // finding that anchor and scrolling to it.
  const findings = useMemo(() => {
    const all = result?.findings ?? []
    const matching = severity === 'all' ? all : all.filter((one) => one.severity === severity)
    return capFindings(matching)
  }, [result, severity])

  const anchors = useMemo(() => {
    const offsets = new Set<number>()
    const collect = (nodes: readonly OutlineNode[]): void => {
      for (const node of nodes) {
        offsets.add(node.start)
        collect(node.children)
      }
    }
    collect(result?.outline ?? [])
    // Only the findings the list shows need an anchor: the others cannot be
    // picked, and an anchor for each of them would be a lot of markup.
    for (const finding of findings.shown) {
      offsets.add(finding.start)
    }
    return [...offsets].sort((left, right) => left - right)
  }, [result, findings])

  const scrollToOffset = useCallback((offset: number) => {
    const view = codeViewRef.current
    if (view === null) return
    const anchor = view.querySelector<HTMLElement>(`.code-anchor[data-start="${offset}"]`)
    if (anchor === null) return
    // The anchor sits at the top of its line, so the distance between the two
    // boxes is where that line is in the output. The margin keeps the line
    // clear of the top edge, so it is not read as a heading of the output.
    view.scrollTop +=
      anchor.getBoundingClientRect().top - view.getBoundingClientRect().top - SCROLL_MARGIN
  }, [])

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
            <>
              <div className="output-body">
                <OutlinePanel
                  outline={result.outline}
                  locale={locale}
                  onSelect={(node) => scrollToOffset(node.start)}
                />
                <CodeView
                  source={source}
                  segments={result.segments}
                  anchors={anchors}
                  palette={palette}
                  locale={locale}
                  ref={codeViewRef}
                />
              </div>
              <FindingsPanel
                findings={findings.shown}
                counts={findings.counts}
                severity={severity}
                locale={locale}
                onSeverityChange={setSeverity}
                onSelect={(finding) => scrollToOffset(finding.start)}
              />
            </>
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
