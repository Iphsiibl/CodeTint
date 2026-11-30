import type { Finding, FindingKind, FindingSeverity } from '../core/types'
import { FINDING_SEVERITIES } from '../core/types'
import {
  findingExplanation,
  findingRuleLabel,
  findingSeverityLabel,
  t,
  tWith,
  type Locale,
} from '../i18n/messages'

/** The severities the list can be filtered by, and the choice to see them all. */
export type SeverityFilter = FindingSeverity | 'all'

/**
 * How many findings the panel renders of each kind.
 *
 * The count says how many there are; the panel shows the first ones and says
 * that it did.
 */
export const FINDING_LIST_LIMIT = 100

/**
 * The findings the panel renders, and how many there are of each kind.
 *
 * Each kind is capped on its own: a file full of markers must not push the
 * smells out of the list, because the separate list is what keeps the markers
 * from diluting the smells.
 *
 * The code view writes an anchor for each of the findings that are shown, so
 * the panel and the anchors have to agree on what that is. Both ask here.
 */
export function capFindings(
  findings: readonly Finding[],
  limit = FINDING_LIST_LIMIT,
): { shown: Finding[]; counts: Record<FindingKind, number> } {
  const smells = findings.filter((one) => one.kind === 'smell')
  const markers = findings.filter((one) => one.kind === 'marker')
  return {
    shown: [...smells.slice(0, limit), ...markers.slice(0, limit)],
    counts: { smell: smells.length, marker: markers.length },
  }
}

export type FindingsPanelProps = {
  /** The findings to show: already filtered by severity and capped per kind. */
  findings: readonly Finding[]
  /** How many findings there are of each kind, before the cap. */
  counts: Record<FindingKind, number>
  /** The severity the list is filtered by. */
  severity: SeverityFilter
  locale: Locale
  onSeverityChange: (severity: SeverityFilter) => void
  onSelect: (finding: Finding) => void
}

/**
 * The problems the source shows, and how to get to them.
 *
 * The findings are advice rather than red squiggles: each one names the rule
 * that found it, how serious that rule is, and says what was found. Clicking
 * one takes the reader to the place in the source it points at.
 *
 * The markers - the TODO, FIXME and HACK notes - are listed apart from the
 * smells. They are not smells, and a list that mixed the two would say a file
 * is worse than it is.
 */
export function FindingsPanel({
  findings,
  counts,
  severity,
  locale,
  onSeverityChange,
  onSelect,
}: FindingsPanelProps) {
  const smells = findings.filter((finding) => finding.kind === 'smell')
  const markers = findings.filter((finding) => finding.kind === 'marker')

  return (
    <nav className="findings" aria-label={t(locale, 'findings.label')} data-testid="findings">
      <div className="findings-head">
        <h3 className="findings-heading">{t(locale, 'findings.label')}</h3>
        <div
          className="findings-filters"
          role="group"
          aria-label={t(locale, 'findings.filter.label')}
        >
          <button
            type="button"
            className="findings-filter"
            data-severity="all"
            aria-pressed={severity === 'all'}
            onClick={() => onSeverityChange('all')}
          >
            {t(locale, 'findings.filter.all')}
          </button>
          {FINDING_SEVERITIES.map((entry) => (
            <button
              key={entry}
              type="button"
              className="findings-filter"
              data-severity={entry}
              aria-pressed={severity === entry}
              onClick={() => onSeverityChange(entry)}
            >
              {findingSeverityLabel(locale, entry)}
            </button>
          ))}
        </div>
        <span className="findings-count" data-testid="findings-count">
          {tWith(locale, 'findings.count', { count: counts.smell + counts.marker })}
        </span>
      </div>

      {findings.length === 0 ? (
        <p className="findings-empty" data-testid="findings-empty">
          {t(locale, 'findings.empty')}
        </p>
      ) : (
        <>
          <FindingGroup
            kind="smell"
            title={t(locale, 'findings.smells')}
            findings={smells}
            total={counts.smell}
            locale={locale}
            onSelect={onSelect}
          />
          {markers.length > 0 && (
            <FindingGroup
              kind="marker"
              title={t(locale, 'findings.markers')}
              findings={markers}
              total={counts.marker}
              locale={locale}
              onSelect={onSelect}
            />
          )}
        </>
      )}
    </nav>
  )
}

type FindingGroupProps = {
  /** The kind of finding the group holds, which names the list it is. */
  kind: FindingKind
  title: string
  findings: readonly Finding[]
  /** How many findings of this kind there are, before the cap. */
  total: number
  locale: Locale
  onSelect: (finding: Finding) => void
}

/** One list of findings, under the name of what it holds. */
function FindingGroup({ kind, title, findings, total, locale, onSelect }: FindingGroupProps) {
  if (findings.length === 0) return null
  return (
    <section className="findings-group" aria-label={title}>
      <h4 className="findings-group-title">{title}</h4>
      <ul className="findings-list">
        {findings.map((finding) => (
          <li className="finding-item" key={`${finding.rule}:${finding.start}:${finding.end}`}>
            <button
              type="button"
              className="finding-entry"
              data-rule={finding.rule}
              data-severity={finding.severity}
              data-start={finding.start}
              data-testid="finding-entry"
              onClick={() => onSelect(finding)}
            >
              <span className="finding-head">
                <span className="finding-rule">{findingRuleLabel(locale, finding.rule)}</span>
                <span className="finding-severity">
                  {findingSeverityLabel(locale, finding.severity)}
                </span>
              </span>
              <span className="finding-explain">
                {findingExplanation(locale, finding.rule, finding.facts)}
              </span>
              <span className="finding-meta">
                {tWith(locale, 'line.label', { line: finding.line })}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {total > findings.length && (
        <p className="findings-more" data-testid={`findings-more-${kind}`}>
          {tWith(locale, 'findings.showing', { shown: findings.length, total })}
        </p>
      )}
    </section>
  )
}
