import { useMemo, type CSSProperties, type Ref } from 'react'
import { SEMANTIC_ROLES, type Segment } from '../core/types'
import { roleLabel, t, type Locale } from '../i18n/messages'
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
 */
export function CodeView({ source, segments, anchors, palette, locale, ref }: CodeViewProps) {
  const markup = useMemo(() => {
    let html = ''
    let anchorIndex = 0
    for (const segment of segments) {
      let cursor = segment.start
      // An anchor may fall inside a segment, so the segment is written in the
      // pieces the anchor divides it into.
      while (anchorIndex < anchors.length && anchors[anchorIndex]! < segment.end) {
        const offset = anchors[anchorIndex]!
        if (offset > cursor) html += renderSegment(source.slice(cursor, offset), segment, locale)
        html += `<span class="code-anchor" data-start="${offset}"></span>`
        cursor = offset
        anchorIndex += 1
      }
      if (cursor < segment.end) {
        html += renderSegment(source.slice(cursor, segment.end), segment, locale)
      }
    }
    return html
  }, [source, segments, anchors, locale])

  const paletteStyle = useMemo(() => {
    const style: Record<string, string> = {}
    for (const role of SEMANTIC_ROLES) {
      style[`--ct-role-${role}`] = palette.colors[role]
    }
    return style as CSSProperties
  }, [palette])

  return (
    <pre
      className="code-view"
      data-testid="code-view"
      style={paletteStyle}
      // The output scrolls, so it has to be reachable with the keyboard.
      tabIndex={0}
      aria-label={t(locale, 'output.codeView')}
      ref={ref}
    >
      <code dangerouslySetInnerHTML={{ __html: markup }} />
    </pre>
  )
}

/** One piece of the output, either tinted or plain whitespace. */
function renderSegment(text: string, segment: Segment, locale: Locale): string {
  if (segment.flags.includes('gap')) {
    // The gaps between the leaves are whitespace. They carry no role, so
    // they need no element.
    return escapeHtml(text)
  }
  const label = roleLabel(locale, segment.role)
  return `<span class="segment" data-role="${segment.role}" style="color:var(--ct-role-${segment.role})" title="${escapeHtml(label)}">${escapeHtml(text)}</span>`
}
