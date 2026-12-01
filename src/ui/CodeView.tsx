import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
  type Ref,
} from 'react'
import { SEMANTIC_ROLES, type Segment, type SemanticRole } from '../core/types'
import { roleLabel, t, tWith, type Locale } from '../i18n/messages'
import type { Palette } from '../palette/palettes'

export type CodeViewProps = {
  source: string
  segments: readonly Segment[]
  /**
   * The offsets in the source that something else points at, such as the
   * entries of the outline and the findings. An anchor is written into the
   * markup at each of them, so the page can find the place in the output
   * without counting lines of its own.
   */
  anchors: readonly number[]
  palette: Palette
  locale: Locale
  ref?: Ref<HTMLPreElement>
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (character) => HTML_ESCAPES[character] ?? character)
}

/** A segment under the pointer: what it is called and where to show that. */
type HoveredSegment = {
  role: SemanticRole
  name: string
  left: number
  top: number
}

/** The name the reader picked, and how many pieces of it are on screen. */
type Highlight = { name: string; count: number }

/**
 * The tinted output.
 *
 * The segments tile the Source exactly, so rendering them one after another
 * reproduces the Source character for character. The colour comes from the
 * palette's data; nothing here knows what a role means.
 *
 * The markup is built as one string and handed to the DOM in one go. Ten
 * thousand lines of TypeScript produce about a hundred thousand segments, and
 * reconciling that many elements one by one blocks the page for far longer
 * than the analysis it is displaying. The text is escaped, so the only markup
 * in the output is the markup this file writes.
 *
 * The colours are set as custom properties on the wrapper rather than on each
 * element, so changing the palette re-colours the output without rebuilding
 * it.
 *
 * Each segment carries its role name in `title` as well as its token text in
 * `data-name`. Hovering shows the role beside the token, and clicking a token
 * marks every segment with the same token text. The mark is a class on the
 * existing elements, applied after rendering, so highlighting never rebuilds
 * the markup — and the mark is a border and a translucent grey, not a colour
 * of the palette, so it survives a palette change.
 */
export function CodeView({ source, segments, anchors, palette, locale, ref }: CodeViewProps) {
  const [hovered, setHovered] = useState<HoveredSegment | null>(null)
  const [highlight, setHighlight] = useState<Highlight | null>(null)
  const viewRef = useRef<HTMLPreElement | null>(null)

  // The parent keeps a ref to the scrolling element; the highlight effect
  // also needs one, so the two are served by the same callback.
  const setViewRef = useCallback(
    (node: HTMLPreElement | null) => {
      viewRef.current = node
      if (typeof ref === 'function') ref(node)
      else if (ref !== null && ref !== undefined) ref.current = node
    },
    [ref],
  )

  const markup = useMemo(() => {
    let html = ''
    let anchorIndex = 0
    for (const segment of segments) {
      let cursor = segment.start
      // An anchor may fall inside a segment, so the segment is written in the
      // pieces the anchor divides it into.
      while (anchorIndex < anchors.length && anchors[anchorIndex]! < segment.end) {
        const offset = anchors[anchorIndex]!
        if (offset > cursor) {
          html += renderSegment(
            source.slice(cursor, offset),
            source.slice(segment.start, segment.end),
            segment,
            locale,
          )
        }
        html += `<span class="code-anchor" data-start="${offset}"></span>`
        cursor = offset
        anchorIndex += 1
      }
      if (cursor < segment.end) {
        html += renderSegment(
          source.slice(cursor, segment.end),
          source.slice(segment.start, segment.end),
          segment,
          locale,
        )
      }
    }
    return html
  }, [source, segments, anchors, locale])

  // Apply the highlight to the rendered elements. It is separate from the
  // markup so that picking a name does not throw away and rebuild every
  // segment — which would also throw away the reader's scroll position.
  useEffect(() => {
    const view = viewRef.current
    if (view === null) return
    for (const marked of view.querySelectorAll('.segment-highlighted')) {
      marked.classList.remove('segment-highlighted')
    }
    if (highlight === null) {
      view.removeAttribute('data-highlighted')
      return
    }
    view.dataset.highlighted = highlight.name
    for (const segment of view.querySelectorAll<HTMLElement>('.segment')) {
      if (segment.dataset.name === highlight.name) segment.classList.add('segment-highlighted')
    }
  }, [markup, highlight])

  // Escape clears the highlight wherever the focus is: the reader who picked
  // a name with the pointer may not have focused the output.
  useEffect(() => {
    if (highlight === null) return
    const clear = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setHighlight(null)
    }
    window.addEventListener('keydown', clear)
    return () => window.removeEventListener('keydown', clear)
  }, [highlight])

  const paletteStyle = useMemo(() => {
    const style: Record<string, string> = {}
    for (const role of SEMANTIC_ROLES) {
      style[`--ct-role-${role}`] = palette.colors[role]
    }
    return style as CSSProperties
  }, [palette])

  const showRole = (event: ReactPointerEvent<HTMLPreElement>): void => {
    const target = event.target
    if (!(target instanceof Element)) return
    const segment = target.closest<HTMLElement>('.segment')
    if (segment === null) return
    const role = segment.dataset.role
    const name = segment.dataset.name
    if (role === undefined || name === undefined) return
    const box = segment.getBoundingClientRect()
    setHovered({
      role: role as SemanticRole,
      name,
      left: Math.max(8, Math.min(box.left, window.innerWidth - 320)),
      top: box.bottom + 8,
    })
  }

  const hideRole = (): void => setHovered(null)

  const pickName = (event: ReactMouseEvent<HTMLPreElement>): void => {
    const target = event.target
    if (!(target instanceof Element)) return
    const segment = target.closest<HTMLElement>('.segment')
    if (segment === null) return
    const name = segment.dataset.name
    if (name === undefined) return
    const count = segments.filter(
      (candidate) => source.slice(candidate.start, candidate.end) === name,
    ).length
    setHighlight((current) => (current?.name === name ? null : { name, count }))
  }

  return (
    <>
      <pre
        className="code-view"
        data-testid="code-view"
        style={paletteStyle}
        // The output scrolls, so it has to be reachable with the keyboard.
        tabIndex={0}
        aria-label={t(locale, 'output.codeView')}
        onPointerOver={showRole}
        onPointerLeave={hideRole}
        onClick={pickName}
        ref={setViewRef}
      >
        <code dangerouslySetInnerHTML={{ __html: markup }} />
      </pre>
      {hovered !== null && (
        <div
          className="role-tooltip"
          data-testid="role-tooltip"
          role="tooltip"
          style={{ left: hovered.left, top: hovered.top }}
        >
          <span className="role-tooltip-role">{roleLabel(locale, hovered.role)}</span>
          <span className="role-tooltip-name">{hovered.name}</span>
        </div>
      )}
      <p className="visually-hidden" aria-live="polite">
        {highlight === null ? '' : tWith(locale, 'output.highlighted', { count: highlight.count })}
      </p>
    </>
  )
}

/** One piece of the output, either tinted or plain whitespace. */
function renderSegment(text: string, name: string, segment: Segment, locale: Locale): string {
  if (segment.flags.includes('gap')) {
    // The gaps between the leaves are whitespace. They carry no role, so
    // they need no element.
    return escapeHtml(text)
  }
  const label = roleLabel(locale, segment.role)
  return `<span class="segment" data-role="${segment.role}" data-name="${escapeHtml(name)}" style="color:var(--ct-role-${segment.role})" title="${escapeHtml(label)}">${escapeHtml(text)}</span>`
}
