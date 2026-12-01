/**
 * Putting text on the clipboard.
 *
 * Browsers only expose `navigator.clipboard` in a secure context, and even
 * there a write can be refused. The module tries the modern API first, then
 * the old selection-and-command trick, and reports what happened: a reader who
 * presses Copy must be told whether the code is on the clipboard, not shown a
 * tick that means nothing.
 */

import { reasonOf } from '../core/errors'

/** What happened when some text was copied. */
export type CopyResult =
  { ok: true; method: 'clipboard' | 'fallback' } | { ok: false; detail: string }

/**
 * Copy `text`, falling back to a hidden selection where the clipboard API is
 * missing or refuses. Never throws.
 */
export async function copyText(text: string): Promise<CopyResult> {
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard

  if (clipboard && typeof clipboard.writeText === 'function') {
    try {
      await clipboard.writeText(text)
      return { ok: true, method: 'clipboard' }
    } catch (error) {
      return fallbackCopy(text, reasonOf(error))
    }
  }

  return fallbackCopy(text)
}

/**
 * The pre-clipboard-API path: select a hidden textarea and ask the document to
 * copy it. `cause` carries the clipboard API's refusal so a total failure can
 * say both why the modern path failed and why the old one did.
 */
function fallbackCopy(text: string, cause?: string): CopyResult {
  if (typeof document === 'undefined' || typeof document.body === 'undefined') {
    return { ok: false, detail: cause ? `clipboard: ${cause}` : 'this browser has no clipboard' }
  }

  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '-1000px'
  area.style.opacity = '0'
  document.body.appendChild(area)

  const reason = (fallbackDetail: string): string =>
    cause ? `clipboard: ${cause}; selection: ${fallbackDetail}` : fallbackDetail

  try {
    area.select()
    const copied =
      typeof document.execCommand === 'function' && document.execCommand('copy') === true
    if (!copied) return { ok: false, detail: reason('the browser refused the copy command') }
    return { ok: true, method: 'fallback' }
  } catch (error) {
    return { ok: false, detail: reason(reasonOf(error)) }
  } finally {
    area.remove()
  }
}
