import type { OutlineNode } from '../core/types'
import { outlineKindLabel, t, tWith, type Locale } from '../i18n/messages'

export type OutlinePanelProps = {
  outline: readonly OutlineNode[]
  locale: Locale
  /** Called with the entry the reader picked. */
  onSelect: (node: OutlineNode) => void
}

/**
 * The outline of the analysed file.
 *
 * The outline is a tree, because the file is: an entry that is inside another
 * entry is drawn inside it. Every entry is a button, so it can be reached with
 * the keyboard and picked with the enter key; what picking it does belongs to
 * the page, not to the panel.
 *
 * The panel shows what the tree says and nothing else. It does not know how
 * the code is laid out or how to scroll to it.
 */
export function OutlinePanel({ outline, locale, onSelect }: OutlinePanelProps) {
  return (
    <nav className="outline" aria-label={t(locale, 'outline.label')} data-testid="outline">
      <h3 className="outline-heading">{t(locale, 'outline.label')}</h3>
      {outline.length === 0 ? (
        <p className="outline-empty">{t(locale, 'outline.empty')}</p>
      ) : (
        <OutlineList nodes={outline} locale={locale} onSelect={onSelect} />
      )}
    </nav>
  )
}

function OutlineList({
  nodes,
  locale,
  onSelect,
}: {
  nodes: readonly OutlineNode[]
  locale: Locale
  onSelect: (node: OutlineNode) => void
}) {
  return (
    <ul className="outline-list">
      {nodes.map((node) => (
        <li className="outline-item" key={`${node.kind}:${node.start}:${node.name}`}>
          <button
            type="button"
            className="outline-entry"
            data-kind={node.kind}
            data-start={node.start}
            data-testid="outline-entry"
            onClick={() => onSelect(node)}
          >
            <span className="outline-head">
              <span className="outline-kind">{outlineKindLabel(locale, node.kind)}</span>
              <span className="outline-name">{node.name}</span>
            </span>
            <span className="outline-meta">
              {tWith(locale, 'outline.line', { line: node.line })}
              {' · '}
              {node.lineCount === 1
                ? t(locale, 'outline.oneLine')
                : tWith(locale, 'outline.lines', { count: node.lineCount })}
            </span>
          </button>
          {node.children.length > 0 && (
            <OutlineList nodes={node.children} locale={locale} onSelect={onSelect} />
          )}
        </li>
      ))}
    </ul>
  )
}
