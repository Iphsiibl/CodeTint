import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { reasonOf } from './core/errors'
import { DEFAULT_FORMAT_OPTIONS, type FormatOptions } from './core/format'
import type { AnalysisResult, Diagnostic, OutlineNode } from './core/types'
import { browserLanguages, initialLocale, readStoredLocale, storeLocale } from './i18n/locale'
import {
  diagnosticExplanation,
  roleLabel,
  t,
  tWith,
  LOCALES,
  type Locale,
  type MessageKey,
} from './i18n/messages'
import type { LanguageDetection } from './languages/language'
import { formatterFor, LANGUAGE_IDS } from './languages/registry'
import { formatterTakesOptions } from './languages/formatters'
import { getPalette, PALETTES, type PaletteId } from './palette/palettes'
import { copyText } from './share/clipboard'
import { decodeShareFragment, encodeShareLink } from './share/link'
import { CodeView } from './ui/CodeView'
import { FindingsPanel, capFindings, type SeverityFilter } from './ui/FindingsPanel'
import { FormatOptionsPanel } from './ui/FormatOptionsPanel'
import { OutlinePanel } from './ui/OutlinePanel'
import { Wordmark } from './ui/Wordmark'
import { analyzeInWorker, formatInWorker } from './worker/client'
import type { AnalysisPhase, AnalysisTimings, RequestedLanguage } from './worker/protocol'

type Status = 'empty' | 'analysing' | 'ready' | 'error'

/** What the last format did. */
type FormatState = 'idle' | 'running' | 'changed' | 'unchanged' | 'failed'

/** What the last copy did, and why it failed when it did. */
type CopyState = { kind: 'idle' } | { kind: 'copied' } | { kind: 'failed'; detail: string }

/** What the last share did. */
type ShareState =
  | { kind: 'idle' }
  | { kind: 'building' }
  | { kind: 'ready'; url: string; copied: boolean; detail: string }
  | { kind: 'too-large'; length: number; limit: number }

/** What opening the page found in its fragment. */
type ShareNotice =
  { kind: 'restored' } | { kind: 'malformed' | 'too-large' | 'unsupported'; detail: string }

/** How the source is shown. Plain text is the fallback that always works. */
type View = 'tinted' | 'plain'

/** How far above the place an entry names the output stops. */
const SCROLL_MARGIN = 4

/**
 * Take the fragment out of the address bar.
 *
 * `replaceState` rather than assigning `location.hash`: the page the code was
 * shared with should not also add a history entry that holds the code.
 */
function stripFragment(): void {
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
}

export default function App() {
  // The page starts empty on purpose: the grammar is pulled by the first
  // paste, not by the page load (evidence report, section D7).
  const [source, setSource] = useState('')
  // Detection is the default, and an explicit choice is always kept: the
  // select says which, and nothing re-detects behind the reader's back.
  const [language, setLanguage] = useState<RequestedLanguage>('auto')
  const [paletteId, setPaletteId] = useState<PaletteId>(PALETTES[0]!.id)
  // The interface opens in the language the reader's browser asks for, unless
  // they have already chosen one here before.
  const [locale, setLocale] = useState<Locale>(() =>
    initialLocale(readStoredLocale(), browserLanguages()),
  )
  const [view, setView] = useState<View>('tinted')
  const [result, setResult] = useState<AnalysisResult | null>(null)
  const [status, setStatus] = useState<Status>('empty')
  const [phase, setPhase] = useState<AnalysisPhase | null>(null)
  const [timings, setTimings] = useState<AnalysisTimings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [severity, setSeverity] = useState<SeverityFilter>('all')
  const [formatOptions, setFormatOptions] = useState<FormatOptions>(DEFAULT_FORMAT_OPTIONS)
  const [formatState, setFormatState] = useState<FormatState>('idle')
  const [formatDiagnostics, setFormatDiagnostics] = useState<Diagnostic[]>([])
  const [copyState, setCopyState] = useState<CopyState>({ kind: 'idle' })
  const [shareState, setShareState] = useState<ShareState>({ kind: 'idle' })
  const [shareNotice, setShareNotice] = useState<ShareNotice | null>(null)
  const requestId = useRef(0)
  const formatRequestId = useRef(0)
  const codeViewRef = useRef<HTMLPreElement>(null)
  const restoredFragment = useRef(false)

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

  /**
   * Read the share payload the page was opened with.
   *
   * The fragment is the only place the payload lives, so the page reads it
   * once and then takes it out of the address bar: a reload is a fresh start,
   * and the code is not left in the history for the next reader of this tab.
   * A payload that cannot be read is a notice, never a page that fails to open.
   */
  useEffect(() => {
    if (restoredFragment.current) return
    restoredFragment.current = true

    const fragment = window.location.hash
    if (fragment === '' || fragment === '#') return

    void decodeShareFragment(fragment).then((outcome) => {
      if (outcome.ok) {
        setSource(outcome.input.source)
        setLanguage(outcome.input.language)
        setPaletteId(outcome.input.paletteId)
        setShareNotice({ kind: 'restored' })
        stripFragment()
        return
      }
      // A fragment that is not ours is left alone; one that claims to be a
      // share payload but cannot be read is reported and removed.
      if (outcome.reason === 'absent') return
      setShareNotice({ kind: outcome.reason, detail: outcome.detail })
      stripFragment()
    })
  }, [])

  // Copy and share describe the text they saw. Once the source, the language
  // or the palette changes, the old verdict and the old link are stale.
  useEffect(() => {
    setCopyState({ kind: 'idle' })
    setShareState({ kind: 'idle' })
  }, [source, language, paletteId])

  // What the last format did says nothing about another language. A reader
  // who formats TypeScript and then reads Python must not be told
  // "Formatted." about a language that has no formatter at all - the reason
  // belongs on the screen instead. A format that is still running is about
  // the language it started with, so it is let go of too.
  useEffect(() => {
    formatRequestId.current += 1
    setFormatState('idle')
    setFormatDiagnostics([])
  }, [result?.language])

  // The document's language is interface text too, and it tells a screen
  // reader which voice to use.
  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  // Choosing a language is a decision worth remembering: a reader who picked
  // English on a Chinese browser should not have to pick it again tomorrow.
  const chooseLocale = useCallback((next: Locale) => {
    setLocale(next)
    storeLocale(next)
  }, [])

  const run = useCallback((text: string, lang: RequestedLanguage) => {
    if (text.trim() === '') {
      setResult(null)
      setPhase(null)
      setTimings(null)
      setStatus('empty')
      return
    }
    const id = ++requestId.current
    setStatus('analysing')
    setPhase(null)
    setTimings(null)
    analyzeInWorker(text, lang, (next) => {
      if (id === requestId.current) setPhase(next)
    }).then(
      (reply) => {
        // A newer request has already started; its result is the one that counts.
        if (id !== requestId.current) return
        setResult(reply.result)
        setPhase(null)
        setTimings(reply.timings)
        setError(null)
        setStatus('ready')
      },
      (reason: unknown) => {
        if (id !== requestId.current) return
        setResult(null)
        setPhase(null)
        setTimings(null)
        setError(reasonOf(reason))
        setStatus('error')
      },
    )
  }, [])

  useEffect(() => {
    const handle = setTimeout(() => run(source, language), 200)
    return () => clearTimeout(handle)
  }, [run, source, language])

  // Formatting needs a known language and a source inside the budget. The
  // language is the one the analysis actually used, so a fallback to the
  // coarse tint disables formatting even when a grammar was chosen. A
  // language that names no formatter disables it too, and says so: the
  // worker refuses both; the interface says why before the click.
  const chosen = result?.language ?? null
  const formatLanguage = chosen === null || chosen === 'unknown' ? null : chosen
  const formatter = formatLanguage === null ? null : formatterFor(formatLanguage)
  // A formatter does not have to take the reader's style options. Prettier's
  // are a dozen knobs the reader chooses; Ruff's are a different set that the
  // product does not offer, so Python is formatted with Ruff's defaults and
  // the panel that would do nothing is not shown (ADR 0004).
  const takesOptions = formatter !== null && formatterTakesOptions(formatter)
  const oversized = result?.budget.over ?? false

  /**
   * Why the Format control is disabled, when it is.
   *
   * The reason is on screen rather than in a tooltip, the way the degradation
   * policy already reports why it degraded.
   */
  const formatReason =
    formatLanguage === null
      ? ('format.skippedUnknown' as const)
      : formatter === null
        ? ('format.skippedNoFormatter' as const)
        : null

  /**
   * Format the source.
   *
   * The formatted text goes back into the source, and the analysis runs again
   * against it: the offsets then refer to the text on screen, which is the
   * whole point of formatting being a separate step (spec, "The core seam").
   *
   * A failure is a diagnostic, not an exception. The source keeps the text it
   * had, so the analysis still runs on it.
   */
  const runFormat = useCallback(() => {
    if (source.trim() === '' || formatter === null || oversized) return
    const id = ++formatRequestId.current
    setFormatState('running')
    setFormatDiagnostics([])
    formatInWorker(source, formatLanguage, formatOptions).then(
      (outcome) => {
        if (id !== formatRequestId.current) return
        setFormatDiagnostics(outcome.diagnostics)
        if (outcome.diagnostics.length > 0) {
          setFormatState('failed')
          return
        }
        if (!outcome.changed) {
          setFormatState('unchanged')
          return
        }
        setFormatState('changed')
        setSource(outcome.text)
      },
      (reason: unknown) => {
        if (id !== formatRequestId.current) return
        setFormatState('failed')
        setFormatDiagnostics([{ code: 'format.failed', detail: reasonOf(reason) }])
      },
    )
  }, [source, formatLanguage, formatter, formatOptions, oversized])

  /** Put the analysed source on the clipboard, and say what happened. */
  const runCopy = useCallback(async () => {
    const outcome = await copyText(source)
    setCopyState(outcome.ok ? { kind: 'copied' } : { kind: 'failed', detail: outcome.detail })
  }, [source])

  /**
   * Build the share link and offer it to the clipboard.
   *
   * The link is shown even when copying it fails: the reader can still select
   * it. A snippet too large for a link is refused before anything is copied,
   * so the interface never hands out a URL that will not open.
   */
  const runShare = useCallback(async () => {
    if (source.trim() === '') return
    setShareState({ kind: 'building' })
    // Share the language the analysis actually used. With detection on, that
    // is the detected language; a share link that said "auto" would reopen on
    // a different guess.
    const sharedLanguage =
      language === 'auto'
        ? result !== null && result.language !== 'unknown'
          ? result.language
          : 'auto'
        : language
    const outcome = await encodeShareLink(
      { source, paletteId, language: sharedLanguage },
      window.location.href,
    )
    if (!outcome.ok) {
      setShareState({ kind: 'too-large', length: outcome.length, limit: outcome.limit })
      return
    }
    const copied = await copyText(outcome.link.url)
    setShareState({
      kind: 'ready',
      url: outcome.link.url,
      copied: copied.ok,
      detail: copied.ok ? '' : copied.detail,
    })
  }, [source, paletteId, language, result])

  const stats = result?.stats
  const detection: LanguageDetection | null = result?.detection ?? null
  const grammarTiming =
    timings === null
      ? null
      : timings.grammar === 'cached'
        ? t(locale, 'timing.grammarCached')
        : timings.grammar === 'skipped'
          ? t(locale, 'timing.grammarSkipped')
          : tWith(locale, 'timing.grammar', { ms: timings.grammarMs })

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
        <h1 className="app-title">
          <Wordmark />
        </h1>
        <p className="tagline">{t(locale, 'app.tagline')}</p>
        <div className="controls">
          <label>
            {t(locale, 'input.language')}
            <select
              value={language}
              onChange={(event) => {
                setLanguage(event.target.value as RequestedLanguage)
              }}
              data-testid="language-select"
            >
              <option value="auto">{t(locale, 'language.auto')}</option>
              {LANGUAGE_IDS.map((id) => (
                <option key={id} value={id}>
                  {t(locale, `language.${id}` as MessageKey)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t(locale, 'output.palette')}
            <select
              value={paletteId}
              onChange={(event) => setPaletteId(event.target.value as PaletteId)}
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
              onChange={(event) => chooseLocale(event.target.value as Locale)}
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
            onChange={(event) => {
              setSource(event.target.value)
              // What the last format did says nothing about the new text.
              setFormatState('idle')
              setFormatDiagnostics([])
            }}
            placeholder={t(locale, 'input.placeholder')}
            spellCheck={false}
            data-testid="source-input"
            aria-label={t(locale, 'input.label')}
          />

          <div className="format-bar">
            <button
              type="button"
              className="format-button"
              data-testid="format-button"
              onClick={runFormat}
              disabled={
                formatState === 'running' || source.trim() === '' || formatter === null || oversized
              }
            >
              {t(locale, 'format.label')}
            </button>
            <span className="format-status" data-testid="format-status" role="status">
              {formatState === 'running' && t(locale, 'format.running')}
              {formatState === 'changed' && t(locale, 'format.changed')}
              {formatState === 'unchanged' && t(locale, 'format.unchanged')}
              {formatState === 'idle' &&
                status === 'ready' &&
                oversized &&
                t(locale, 'format.skippedLarge')}
              {formatState === 'idle' &&
                status === 'ready' &&
                !oversized &&
                formatReason !== null &&
                t(locale, formatReason)}
              {formatState === 'failed' &&
                formatDiagnostics.map((diagnostic) => (
                  <span className="format-diagnostic" key={diagnostic.code}>
                    {diagnosticExplanation(locale, diagnostic)}
                  </span>
                ))}
            </span>
          </div>

          <div className="share-bar">
            <button
              type="button"
              className="format-button"
              data-testid="copy-button"
              onClick={runCopy}
              disabled={source.trim() === ''}
            >
              {t(locale, 'share.copy')}
            </button>
            <button
              type="button"
              className="format-button"
              data-testid="share-button"
              onClick={runShare}
              disabled={source.trim() === '' || shareState.kind === 'building'}
            >
              {t(locale, 'share.link')}
            </button>
            <span className="format-status" data-testid="copy-status" role="status">
              {copyState.kind === 'copied' && t(locale, 'share.copied')}
              {copyState.kind === 'failed' &&
                tWith(locale, 'share.copyFailed', { detail: copyState.detail })}
            </span>
            <span className="format-status" data-testid="share-status" role="status">
              {shareState.kind === 'building' && t(locale, 'share.building')}
              {shareState.kind === 'ready' &&
                (shareState.copied
                  ? t(locale, 'share.linkCopied')
                  : tWith(locale, 'share.linkReady', { detail: shareState.detail }))}
              {shareState.kind === 'too-large' &&
                tWith(locale, 'share.tooLarge', {
                  length: shareState.length,
                  limit: shareState.limit,
                })}
            </span>
          </div>

          {shareState.kind === 'ready' && (
            <div className="share-link">
              <label className="visually-hidden" htmlFor="share-url-input">
                {t(locale, 'share.url')}
              </label>
              <input
                id="share-url-input"
                className="share-url"
                data-testid="share-url"
                type="text"
                readOnly
                value={shareState.url}
                onFocus={(event) => event.currentTarget.select()}
              />
            </div>
          )}

          {shareNotice !== null && (
            <p
              className={
                shareNotice.kind === 'restored' ? 'share-notice' : 'share-notice share-notice-error'
              }
              data-testid="share-notice"
              role="status"
            >
              {shareNotice.kind === 'restored'
                ? t(locale, 'share.notice.restored')
                : tWith(locale, `share.notice.${shareNotice.kind}` as MessageKey, {
                    detail: shareNotice.detail,
                  })}
            </p>
          )}

          {takesOptions ? (
            <details className="format-options">
              <summary data-testid="format-options-summary">{t(locale, 'format.options')}</summary>
              <FormatOptionsPanel
                options={formatOptions}
                onChange={setFormatOptions}
                locale={locale}
              />
            </details>
          ) : (
            formatter !== null && (
              <p className="format-options-note" data-testid="format-options-note">
                {t(locale, 'format.noOptions')}
              </p>
            )
          )}
        </section>

        <section className="panel">
          <h2>{t(locale, view === 'tinted' ? 'output.label' : 'output.plain')}</h2>
          <div
            className="status"
            data-testid="status"
            role="status"
            aria-busy={status === 'analysing'}
          >
            {status === 'analysing' && (
              <>
                <span className="spinner" data-testid="spinner" aria-hidden="true" />
                {t(locale, phase === 'grammar' ? 'status.loadingGrammar' : 'status.analysing')}
              </>
            )}
            {status === 'error' && t(locale, 'status.error')}
            {status === 'empty' && t(locale, 'status.empty')}
            {status === 'ready' && !result?.rootHasError && t(locale, 'status.ready')}
            {status === 'ready' && result?.rootHasError && t(locale, 'status.parseError')}
            {status === 'ready' && timings !== null && (
              <>
                <span className="timing" data-testid="grammar-timing">
                  {grammarTiming}
                </span>
                <span className="timing" data-testid="analysis-timing">
                  {tWith(locale, 'timing.analysis', { ms: timings.analysisMs })}
                </span>
              </>
            )}
            {error !== null && status === 'error' && <span className="error-detail">{error}</span>}
          </div>
          {language === 'auto' && detection !== null && (
            <p className="detection" data-testid="detection">
              {detection.language === null
                ? t(locale, 'detection.none')
                : tWith(locale, 'detection.detected', {
                    language: t(locale, `language.${detection.language}` as MessageKey),
                    confidence: Math.round(detection.confidence * 100),
                  })}
            </p>
          )}
          {result !== null && result.diagnostics.length > 0 && (
            <ul
              className="diagnostics"
              data-testid="diagnostics"
              aria-label={t(locale, 'diagnostics.label')}
            >
              {result.diagnostics.map((diagnostic) => (
                <li key={`${diagnostic.code}:${diagnostic.detail}`} data-code={diagnostic.code}>
                  {diagnosticExplanation(locale, diagnostic)}
                </li>
              ))}
            </ul>
          )}
          {result && (
            <>
              {/* The tinted view is the product, but it is never the only
                  way to read the source: plain text is one button away. */}
              <div className="view-bar" role="group" aria-label={t(locale, 'output.view')}>
                <button
                  type="button"
                  className="view-button"
                  data-testid="view-tinted"
                  aria-pressed={view === 'tinted'}
                  onClick={() => setView('tinted')}
                >
                  {t(locale, 'output.tinted')}
                </button>
                <button
                  type="button"
                  className="view-button"
                  data-testid="view-plain"
                  aria-pressed={view === 'plain'}
                  onClick={() => setView('plain')}
                >
                  {t(locale, 'output.plain')}
                </button>
              </div>
              <div className="output-body">
                <OutlinePanel
                  outline={result.outline}
                  locale={locale}
                  onSelect={(node) => scrollToOffset(node.start)}
                />
                {view === 'tinted' ? (
                  <CodeView
                    source={result.text}
                    segments={result.segments}
                    anchors={anchors}
                    palette={palette}
                    locale={locale}
                    ref={codeViewRef}
                  />
                ) : (
                  <pre
                    className="plain-text"
                    data-testid="plain-text"
                    tabIndex={0}
                    aria-label={t(locale, 'output.plainText')}
                    ref={codeViewRef}
                  >
                    {result.text}
                  </pre>
                )}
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
