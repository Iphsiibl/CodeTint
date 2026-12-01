import { expect, type Locator, type Page } from '@playwright/test'

/**
 * The parts of the browser suite that every test needs.
 *
 * The helpers live here because two of them know things that are easy to get
 * wrong and expensive to get wrong twice.
 */

/**
 * Put a large amount of text into the editor.
 *
 * `locator.fill()` cannot carry a value this large: it hangs on the
 * actionability check, on a plain textarea as much as on the editor. A paste
 * sets the value and fires one input event, so the test does the same thing
 * the browser does, through the native setter, and lets the app see an input
 * event.
 */
export async function paste(page: Page, text: string): Promise<void> {
  await page.evaluate((value) => {
    const textarea = document.querySelector<HTMLTextAreaElement>('[data-testid="source-input"]')
    if (textarea === null) throw new Error('the editor is not on the page')
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
    if (setter === undefined) throw new Error('the editor has no value setter')
    setter.call(textarea, value)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  }, text)
}

/**
 * The outline entry whose name contains `name`.
 *
 * `page.getByTestId(id, { hasText })` quietly ignores `hasText` and matches
 * every entry instead, so the filter is spelled out here once: the text is
 * part of the locator, not an option on a test id.
 */
export function outlineEntry(page: Page, name: string): Locator {
  return page.locator('[data-testid="outline-entry"]', { hasText: name }).first()
}

/**
 * The outline entry nested inside `parent`.
 *
 * A nested entry is a SIBLING of its parent's button, not a descendant of it:
 * the panel renders `<li><button>parent</button><ul><li><button>child</button>`
 * so that the child is a child of the list item rather than of the button.
 * Looking inside the button therefore finds nothing, and the walk has to go
 * up to the list item first.
 */
export function nestedOutlineEntry(parent: Locator, name: string): Locator {
  return parent.locator('xpath=..').locator('[data-testid="outline-entry"]', { hasText: name })
}

/**
 * Open the page and wait for the editor to be ready.
 */
export async function openApp(page: Page): Promise<void> {
  // Relative to the configured base: the suite drives the site at the same
  // sub-path GitHub Pages serves it from.
  await page.goto('./')
  await expect(page.getByTestId('source-input')).toBeVisible()
}
