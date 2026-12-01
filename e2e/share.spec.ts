import { expect, test } from '@playwright/test'
import { openApp, outlineEntry, paste } from './helpers'

/**
 * The two ways a snippet leaves the page: the clipboard and a link.
 *
 * The clipboard is granted explicitly, because Chromium refuses a read
 * without the permission and a test that cannot read has not proved anything.
 */

const SOURCE = [
  'export function greet(name: string): string {',
  '  return `Héllo, ${name}! 世界 🎉`',
  '}',
].join('\n')

test.describe('copying the code', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

  test('puts the analysed source on the clipboard and says it did', async ({ page }) => {
    await openApp(page)

    // There is nothing to copy before there is anything to analyse.
    await expect(page.getByTestId('copy-button')).toBeDisabled()

    await paste(page, SOURCE)
    await expect(page.getByTestId('status')).toContainText('Ready')

    await page.getByTestId('copy-button').click()

    await expect(page.getByTestId('copy-status')).toHaveText('Copied to the clipboard.')
    // Windows keeps line breaks on the clipboard as CRLF, while the editor
    // holds LF; the code is the same, so the comparison normalises them.
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    expect(copied.replaceAll('\r\n', '\n')).toBe(SOURCE)
  })
})

test.describe('sharing by link', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

  test('carries the source and the palette in the fragment and restores them', async ({ page }) => {
    const requests: string[] = []
    page.context().on('request', (request) => requests.push(request.url()))

    await openApp(page)
    await paste(page, SOURCE)
    await page.getByTestId('palette-select').selectOption('light')
    await expect(page.getByTestId('status')).toContainText('Ready')

    await page.getByTestId('share-button').click()

    const shareUrl = page.getByTestId('share-url')
    await expect(shareUrl).toBeVisible()
    const link = await shareUrl.inputValue()
    const parsed = new URL(link)

    // The payload is in the fragment: no query string, no path, no network.
    expect(parsed.hash).toMatch(/^#s=[zu]/)
    expect(parsed.search).toBe('')
    expect(link).not.toContain('Héllo')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link)

    const opened = await page.context().newPage()
    await opened.goto(link)

    // The same code, read the same way, coloured the same way.
    await expect(opened.getByTestId('source-input')).toHaveValue(SOURCE)
    await expect(opened.getByTestId('language-select')).toHaveValue('typescript')
    await expect(opened.getByTestId('palette-select')).toHaveValue('light')
    await expect(opened.getByTestId('status')).toContainText('Ready')
    await expect(outlineEntry(opened, 'greet')).toBeVisible()
    await expect(opened.getByTestId('share-notice')).toContainText('Restored')
    expect(await opened.evaluate(() => document.documentElement.dataset.variant)).toBe('light')

    // The payload is read once and then taken out of the address bar.
    expect(new URL(opened.url()).hash).toBe('')
    await expect(opened.getByTestId('share-url')).toHaveCount(0)

    // No request from either page carried the payload.
    const fragment = parsed.hash
    expect(requests.filter((requestUrl) => requestUrl.includes(fragment))).toEqual([])

    await opened.close()
  })

  test('refuses a snippet too large for a link instead of making a broken one', async ({
    page,
  }) => {
    await openApp(page)
    // Bytes that compression cannot shrink: the encoded fragment must cross
    // the cap, so the only honest answer is to refuse.
    await paste(page, incompressible(60_000))
    // Garbage that no grammar reads still settles: it parses badly, so the
    // status is the partial-tint message rather than "Ready". The size of the
    // link is what this test is about, not whether the text made sense.
    await expect(page.getByTestId('status')).toContainText(/Ready|did not parse cleanly/)

    await page.getByTestId('share-button').click()

    await expect(page.getByTestId('share-status')).toContainText('too large for a link')
    await expect(page.getByTestId('share-url')).toHaveCount(0)
  })

  test('reports a link it cannot read instead of failing to open', async ({ page }) => {
    await page.goto('./#s=u!!!not-base64url')

    await expect(page.getByTestId('share-notice')).toContainText('could not be read')
    await expect(page.getByTestId('source-input')).toHaveValue('')
    await expect(page.getByTestId('status')).toContainText('Paste some code to begin.')
    // The broken payload does not stay in the address bar.
    expect(new URL(page.url()).hash).toBe('')
  })
})

/** Deterministic bytes that compression cannot shrink. */
function incompressible(length: number): string {
  let seed = 0x2f6e2b1
  let out = ''
  for (let index = 0; index < length; index += 1) {
    seed = (seed * 1664525 + 1013904223) >>> 0
    out += String.fromCharCode(33 + (seed % 94))
  }
  return out
}
