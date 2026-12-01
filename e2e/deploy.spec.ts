import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { ASSETS } from '../config/assets'
import { SITE_BASE } from '../config/site'
import { openApp } from './helpers'

/**
 * The deployment, exercised the way GitHub Pages will serve it.
 *
 * The suite drives the built site at the repository's sub-path (see
 * playwright.config.ts), so these tests are the local proof that the page and
 * every file it asks for resolve from `/CodeTint/`, not from the origin root.
 * The unit test `tests/deploy.test.ts` checks the same artefact on disk; this
 * one checks it over HTTP, with the content types a browser receives.
 */

test.describe('the deployed path', () => {
  test('serves the page from the repository sub-path', async ({ page }) => {
    await openApp(page)

    expect(new URL(page.url()).pathname).toBe(SITE_BASE)
    expect(await page.evaluate(() => document.baseURI)).toBe(new URL(SITE_BASE, page.url()).href)

    // Every script and stylesheet the page loads is absolute and under the
    // base: nothing is resolved against the origin root, where Pages would
    // answer with another site.
    const loaded = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>(
          'script[src], link[href]',
        ),
      ].map((element) => (element instanceof HTMLScriptElement ? element.src : element.href)),
    )
    expect(loaded.length).toBeGreaterThan(0)
    for (const url of loaded) {
      expect(new URL(url).pathname.startsWith(SITE_BASE), url).toBe(true)
    }
  })

  test('serves every runtime asset the loader asks for', async ({ page }) => {
    await openApp(page)

    for (const [served, source] of Object.entries(ASSETS)) {
      const response = await page.request.get(new URL(served, page.url()).href)
      expect(response.status(), served).toBe(200)
      const body = await response.body()
      expect(body.equals(readFileSync(resolve(source))), served).toBe(true)
    }
  })

  test('serves the worker and its whole precache list under the base', async ({ page }) => {
    await openApp(page)

    const scope = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready
      return registration.scope
    })
    expect(new URL(scope).pathname).toBe(SITE_BASE)

    const response = await page.request.get(new URL('sw.js', page.url()).href)
    expect(response.status()).toBe(200)
    const worker = await response.text()
    const precache = JSON.parse(
      /const PRECACHE = (\[[\s\S]*?\])/.exec(worker)?.[1] ?? '[]',
    ) as string[]

    expect(precache).toContain('./index.html')
    for (const path of precache) {
      const url = new URL(path, scope)
      expect(url.pathname.startsWith(SITE_BASE), url.href).toBe(true)
      expect((await page.request.get(url.href)).status(), url.href).toBe(200)
    }
  })
})
