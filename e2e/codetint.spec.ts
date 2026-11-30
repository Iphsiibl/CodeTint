import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { TYPESCRIPT_MODULE } from '../tests/fixtures/typescript-module'
import { OUTLINE_MODULE } from '../tests/fixtures/typescript-outline'

/**
 * The module the tests paste in. It is the same one the unit tests analyse,
 * so there is one definition of what the tool is expected to do.
 */
const SNIPPET = TYPESCRIPT_MODULE

/**
 * Ten thousand lines of ordinary TypeScript. The lines are dense enough that
 * the analysis takes long enough for the page to be observed while it runs.
 */
function bigSource(lines: number): string {
  const out: string[] = []
  for (let index = 0; index < lines; index += 1) {
    out.push(`export const value${index} = compute(${index}, factor${index}) + offset${index}`)
  }
  return out.join('\n')
}

/**
 * Put a large amount of text into the editor.
 *
 * `locator.fill()` cannot carry a value this large: it hangs on the
 * actionability check, on a plain textarea as much as on the editor. A paste
 * sets the value and fires one input event, so the test does the same thing
 * the browser does, through the native setter, and lets the app see an input
 * event.
 */
async function paste(page: Page, text: string): Promise<void> {
  await page.evaluate((value) => {
    const textarea = document.querySelector<HTMLTextAreaElement>('[data-testid="source-input"]')
    if (textarea === null) throw new Error('the editor is not on the page')
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
    if (setter === undefined) throw new Error('the editor has no value setter')
    setter.call(textarea, value)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  }, text)
}

test.describe('the tinted output', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await expect(page.getByTestId('source-input')).toBeVisible()
  })

  test('colours a pasted snippet by role', async ({ page }) => {
    await page.getByTestId('source-input').fill(SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    const segments = page.locator('.segment')
    await expect(segments.first()).toBeVisible()

    // The SAME name, defined once and called once, carries two roles and two
    // colours.
    const definition = page
      .locator('.segment[data-role="definition"]', { hasText: 'readSource' })
      .first()
    await expect(definition).toBeVisible()
    const call = page.locator('.segment[data-role="call"]', { hasText: 'readSource' }).first()
    await expect(call).toBeVisible()

    const definitionColour = await definition.evaluate((node) => getComputedStyle(node).color)
    const callColour = await call.evaluate((node) => getComputedStyle(node).color)
    expect(definitionColour).not.toBe(callColour)
  })

  test('reports the byte coverage it measured', async ({ page }) => {
    await page.getByTestId('source-input').fill(SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')
    const coverage = Number((await page.getByTestId('coverage').innerText()).replace('%', ''))
    expect(coverage).toBeGreaterThanOrEqual(80.24)
  })

  test('pulls the grammar with the first paste, not with the page', async ({ page }) => {
    const requests: string[] = []
    page.on('request', (request) => requests.push(request.url()))

    await page.goto('/')
    await expect(page.getByTestId('source-input')).toBeVisible()

    // The page itself carries no grammar: nothing has been pasted yet.
    expect(
      requests.find((url) => url.includes('/codetint/wasm/typescript.wasm')),
      'the page load does not pull the grammar',
    ).toBeUndefined()

    await page.getByTestId('source-input').fill(SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    const grammar = requests.find((url) => url.includes('/codetint/wasm/typescript.wasm'))
    expect(grammar, 'the grammar is fetched as a file of its own').toBeDefined()

    // The grammar is not part of the page's payload: the script bundle is
    // smaller than the grammar, and does not contain the grammar's bytes.
    const script = requests.find((url) => url.endsWith('.js'))
    expect(script, 'the page loads a script').toBeDefined()
    const scriptBody = await (await page.request.get(script as string)).body()
    const grammarBody = await (await page.request.get(grammar as string)).body()
    expect(scriptBody.length).toBeLessThan(grammarBody.length)
    expect(scriptBody.includes(grammarBody.subarray(0, 64))).toBe(false)
  })

  test('keeps the page interactive while ten thousand lines are analysed', async ({ page }) => {
    await paste(page, bigSource(10_000))

    // The analysis runs in the worker, so the main thread is free and the page
    // keeps answering while the result is on its way.
    await expect(page.getByTestId('status')).toContainText('Analysing')
    const started = Date.now()
    await page.getByTestId('palette-select').selectOption('light')
    await expect(page.getByTestId('palette-select')).toHaveValue('light')
    expect(Date.now() - started).toBeLessThan(250)

    await expect(page.getByTestId('segments')).toHaveCount(1, {
      timeout: 60_000,
    })
  })
})

test.describe('the outline', () => {
  test('lists what the file defines, and scrolls to the place an entry names', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByTestId('source-input')).toBeVisible()
    // The outline fixture: the same one the unit tests analyse, so there is
    // one definition of what the outline is expected to contain.
    await page.getByTestId('source-input').fill(OUTLINE_MODULE)
    await expect(page.getByTestId('status')).toContainText('Ready')

    const outline = page.getByTestId('outline')
    await expect(outline).toBeVisible()

    // The declarations the fixture makes, each of them an entry of its own.
    for (const name of ['DEFAULT_LIMIT', 'FileReader', 'summarize', 'helper']) {
      await expect(
        outline.locator('[data-testid="outline-entry"]', { hasText: name }).first(),
        name,
      ).toBeVisible()
    }

    // A function inside a function is inside it: the nested entry sits in the
    // list that follows its parent's entry.
    const helperEntry = outline
      .locator('[data-testid="outline-entry"]', { hasText: 'helper' })
      .first()
    const nested = helperEntry
      .locator('xpath=..')
      .locator('[data-testid="outline-entry"]', { hasText: 'nested' })
    await expect(nested, 'the nested function is inside its parent').toBeVisible()

    // An entry names a place in the file, and clicking it takes the reader
    // there.
    const entry = page.locator('[data-testid="outline-entry"]', { hasText: 'summarize' }).first()
    await expect(entry).toBeVisible()
    const start = await entry.getAttribute('data-start')

    const view = page.getByTestId('code-view')
    expect(await view.evaluate((node) => node.scrollTop), 'the output starts at the top').toBe(0)

    await entry.click()

    // The entry is near the end of the file, so the output has to move.
    expect(await view.evaluate((node) => node.scrollTop), 'the output scrolled').toBeGreaterThan(0)

    // The place the entry names is on screen, not merely scrolled past.
    const anchor = view.locator(`.outline-anchor[data-start="${start}"]`)
    const anchorBox = await anchor.boundingBox()
    const viewBox = await view.boundingBox()
    expect(anchorBox, 'the entry has an anchor in the output').not.toBeNull()
    expect(anchorBox?.y).toBeGreaterThanOrEqual(viewBox?.y ?? 0)
    expect(anchorBox?.y).toBeLessThan((viewBox?.y ?? 0) + (viewBox?.height ?? 0))
  })
})

test.describe('accessibility', () => {
  test('has no violations', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByTestId('source-input')).toBeVisible()
    await page.getByTestId('source-input').fill(SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    const results = await new AxeBuilder({ page }).analyze()
    expect(results.violations).toEqual([])
  })
})
