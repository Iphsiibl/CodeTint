import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { TYPESCRIPT_MODULE } from '../tests/fixtures/typescript-module'
import { OUTLINE_MODULE } from '../tests/fixtures/typescript-outline'
import { nestedOutlineEntry, openApp, outlineEntry, paste } from './helpers'

/**
 * How many findings the panel renders.
 *
 * The number is written out here rather than imported, because the cap is a
 * promise the product makes to the reader: a test that reads the limit from
 * the code would pass whatever the code said.
 */
const FINDING_LIST_LIMIT = 100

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
 * A file with a great many findings, one of each kind of severity.
 *
 * The console statements are a warning, the empty catch is a concern and the
 * long line is advice, which is what the severity filter has to tell apart.
 */
function manyFindings(count: number): string {
  const out: string[] = []
  for (let index = 0; index < count; index += 1) {
    out.push(`export const value${index} = console.log('value ${index}')`)
  }
  return out.join('\n')
}

/** One finding of each severity. */
const MIXED_FINDINGS = [
  'export function reports(): void {',
  "  console.log('report')",
  '}',
  'export function swallows(): void {',
  '  try {',
  '    work()',
  '  } catch (error) {',
  '  }',
  '}',
  `export const long = "${'x'.repeat(100)}"`,
].join('\n')

/**
 * A file whose only finding is at the very end, so that clicking it has to
 * move the output.
 */
function findingAtTheEnd(): string {
  return [
    ...Array.from({ length: 400 }, (_, index) => `export const value${index} = ${index}`),
    'export function reports(): void {',
    "  console.log('report')",
    '}',
  ].join('\n')
}

/**
 * The code the formatter test pastes in, and what it should come out as.
 *
 * The expected text is written out here rather than produced by Prettier
 * inside the test: a test that asks the tool what it should say proves
 * nothing.
 */
const MESSY_SOURCE = 'const   answer=42\nfunction  twice(n){return n*2}\n'
const FORMATTED_SOURCE = 'const answer = 42;\nfunction twice(n) {\n  return n * 2;\n}\n'
const FORMATTED_WITHOUT_SEMICOLONS = 'const answer = 42\nfunction twice(n) {\n  return n * 2\n}\n'

test.describe('the tinted output', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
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

    await openApp(page)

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
    await openApp(page)
    // The outline fixture: the same one the unit tests analyse, so there is
    // one definition of what the outline is expected to contain.
    await page.getByTestId('source-input').fill(OUTLINE_MODULE)
    await expect(page.getByTestId('status')).toContainText('Ready')

    const outline = page.getByTestId('outline')
    await expect(outline).toBeVisible()

    // The declarations the fixture makes, each of them an entry of its own.
    for (const name of ['DEFAULT_LIMIT', 'FileReader', 'summarize', 'helper']) {
      await expect(outlineEntry(page, name), name).toBeVisible()
    }

    // A function inside a function is inside it: the nested entry sits in the
    // list that follows its parent's entry.
    const nested = nestedOutlineEntry(outlineEntry(page, 'helper'), 'nested')
    await expect(nested, 'the nested function is inside its parent').toBeVisible()

    // An entry names a place in the file, and clicking it takes the reader
    // there.
    const entry = outlineEntry(page, 'summarize')
    await expect(entry).toBeVisible()
    const start = await entry.getAttribute('data-start')

    const view = page.getByTestId('code-view')
    expect(await view.evaluate((node) => node.scrollTop), 'the output starts at the top').toBe(0)

    await entry.click()

    // The entry is near the end of the file, so the output has to move.
    expect(await view.evaluate((node) => node.scrollTop), 'the output scrolled').toBeGreaterThan(0)

    // The place the entry names is on screen, not merely scrolled past.
    const anchor = view.locator(`.code-anchor[data-start="${start}"]`)
    const anchorBox = await anchor.boundingBox()
    const viewBox = await view.boundingBox()
    expect(anchorBox, 'the entry has an anchor in the output').not.toBeNull()
    expect(anchorBox?.y).toBeGreaterThanOrEqual(viewBox?.y ?? 0)
    expect(anchorBox?.y).toBeLessThan((viewBox?.y ?? 0) + (viewBox?.height ?? 0))
  })
})

test.describe('the findings', () => {
  test('lists what the rules found, and caps the list', async ({ page }) => {
    await openApp(page)
    await paste(page, manyFindings(300))
    await expect(page.getByTestId('status')).toContainText('Ready')

    const panel = page.getByTestId('findings')
    await expect(panel).toBeVisible()

    // The list is capped: three hundred findings are too many to read.
    const entries = page.locator('[data-testid="finding-entry"]')
    await expect(entries).toHaveCount(FINDING_LIST_LIMIT)

    // And it says so, rather than quietly showing a part of the truth.
    const more = page.getByTestId('findings-more-smell')
    await expect(more).toBeVisible()
    await expect(more).toContainText('300')
    await expect(page.getByTestId('findings-count')).toContainText('300')
  })

  test('names the rule, the severity and what was found', async ({ page }) => {
    await openApp(page)
    await paste(page, MIXED_FINDINGS)
    await expect(page.getByTestId('status')).toContainText('Ready')

    // Every finding says what it is: the rule that found it, how serious that
    // rule is, and what was found.
    const entries = page.locator('[data-testid="finding-entry"]')
    await expect(entries).toHaveCount(3)
    for (const entry of await entries.all()) {
      await expect(entry.locator('.finding-rule')).not.toBeEmpty()
      await expect(entry.locator('.finding-severity')).not.toBeEmpty()
      await expect(entry.locator('.finding-explain')).not.toBeEmpty()
    }
  })

  test('filters the findings by severity', async ({ page }) => {
    await openApp(page)
    await paste(page, MIXED_FINDINGS)
    await expect(page.getByTestId('status')).toContainText('Ready')

    const entries = page.locator('[data-testid="finding-entry"]')
    await expect(entries).toHaveCount(3)

    // A concern, a warning and an advice: one of each.
    await page.locator('.findings-filter[data-severity="concern"]').click()
    await expect(entries).toHaveCount(1)
    await expect(entries.first()).toHaveAttribute('data-severity', 'concern')

    await page.locator('.findings-filter[data-severity="warning"]').click()
    await expect(entries).toHaveCount(1)
    await expect(entries.first()).toHaveAttribute('data-severity', 'warning')

    await page.locator('.findings-filter[data-severity="info"]').click()
    await expect(entries).toHaveCount(1)
    await expect(entries.first()).toHaveAttribute('data-severity', 'info')

    await page.locator('.findings-filter[data-severity="all"]').click()
    await expect(entries).toHaveCount(3)
  })

  test('scrolls to the place a finding names', async ({ page }) => {
    await openApp(page)
    await paste(page, findingAtTheEnd())
    await expect(page.getByTestId('status')).toContainText('Ready')

    const entry = page.locator('[data-testid="finding-entry"]').first()
    await expect(entry).toBeVisible()
    const start = await entry.getAttribute('data-start')

    const view = page.getByTestId('code-view')
    expect(await view.evaluate((node) => node.scrollTop), 'the output starts at the top').toBe(0)

    await entry.click()

    expect(await view.evaluate((node) => node.scrollTop), 'the output scrolled').toBeGreaterThan(0)

    // The place the finding names is on screen, not merely scrolled past.
    const anchor = view.locator(`.code-anchor[data-start="${start}"]`)
    const anchorBox = await anchor.boundingBox()
    const viewBox = await view.boundingBox()
    expect(anchorBox, 'the finding has an anchor in the output').not.toBeNull()
    expect(anchorBox?.y).toBeGreaterThanOrEqual(viewBox?.y ?? 0)
    expect(anchorBox?.y).toBeLessThan((viewBox?.y ?? 0) + (viewBox?.height ?? 0))
  })
})

test.describe('the formatter', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
  })

  test('formats the pasted code, and analyses the formatted text', async ({ page }) => {
    await page.getByTestId('source-input').fill(MESSY_SOURCE)
    await expect(page.getByTestId('status')).toContainText('Ready')

    await page.getByTestId('format-button').click()
    await expect(page.getByTestId('format-status')).toContainText('Formatted')

    // The source is the formatted text now.
    await expect(page.getByTestId('source-input')).toHaveValue(FORMATTED_SOURCE)

    // And the output shows it, character for character.
    await expect(async () => {
      const shown = await page.getByTestId('code-view').evaluate((node) => node.textContent)
      expect(shown).toBe(FORMATTED_SOURCE)
    }).toPass()

    // The offsets point at the text on screen: the outline names the
    // declaration site, and the declaration starts where the formatted text
    // says it does.
    const shown = await page.getByTestId('code-view').evaluate((node) => node.textContent)
    const start = Number(await outlineEntry(page, 'twice').getAttribute('data-start'))
    expect(shown.slice(start, start + 'function'.length)).toBe('function')
  })

  test('says so when there is nothing to change', async ({ page }) => {
    await page.getByTestId('source-input').fill(FORMATTED_SOURCE)
    await expect(page.getByTestId('status')).toContainText('Ready')

    await page.getByTestId('format-button').click()
    await expect(page.getByTestId('format-status')).toContainText('Already formatted')
  })

  test('reports a file it cannot format, and keeps analysing it', async ({ page }) => {
    await page.getByTestId('source-input').fill('const broken = {')
    await expect(page.getByTestId('status')).toContainText('did not parse')

    await page.getByTestId('format-button').click()
    await expect(page.getByTestId('format-status')).toContainText('The formatting failed')

    // The analysis still ran, on the text that was pasted.
    const shown = await page.getByTestId('code-view').evaluate((node) => node.textContent)
    expect(shown).toContain('const broken')
  })

  test('applies the options the reader chooses', async ({ page }) => {
    await page.getByTestId('source-input').fill(MESSY_SOURCE)
    await expect(page.getByTestId('status')).toContainText('Ready')

    await page.getByTestId('format-options-summary').click()
    await page.getByTestId('format-option-semi').uncheck()

    await page.getByTestId('format-button').click()
    await expect(page.getByTestId('format-status')).toContainText('Formatted')

    await expect(async () => {
      const shown = await page.getByTestId('code-view').evaluate((node) => node.textContent)
      expect(shown).toBe(FORMATTED_WITHOUT_SEMICOLONS)
    }).toPass()
  })
})

const TSX_SNIPPET = `import { useState } from 'react'

export function Counter() {
  const [count, setCount] = useState(0)
  return (
    <div className="counter">
      <Panel count={count} />
      <button onClick={() => setCount(count + 1)}>{count}</button>
    </div>
  )
}

function Panel({ count }: { count: number }) {
  return <p>{count}</p>
}
`

const MESSY_TSX = 'export const C=()=><div className="a">hi</div>'
const FORMATTED_TSX = 'export const C = () => <div className="a">hi</div>;\n'

test.describe('TSX', () => {
  test('colours a component tag and an intrinsic tag differently', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('language-select').selectOption('tsx')
    await page.getByTestId('source-input').fill(TSX_SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    // A capitalised tag names a component; a lower-case one names an
    // intrinsic element. The two are different roles, so the reader can tell
    // them apart without knowing the convention.
    const component = page
      .locator('.segment[data-role="type-reference"]', { hasText: 'Panel' })
      .first()
    const intrinsic = page.locator('.segment[data-role="variable"]', { hasText: 'div' }).first()
    await expect(component).toBeVisible()
    await expect(intrinsic).toBeVisible()

    // The rest of the TSX path is there too: the component is in the outline.
    await expect(outlineEntry(page, 'Counter')).toBeVisible()
  })

  test('formats a pasted TSX file', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('language-select').selectOption('tsx')
    await page.getByTestId('source-input').fill(MESSY_TSX)
    await expect(page.getByTestId('status')).toContainText('Ready')

    await page.getByTestId('format-button').click()
    await expect(page.getByTestId('format-status')).toContainText('Formatted')
    await expect(page.getByTestId('source-input')).toHaveValue(FORMATTED_TSX)
  })
})

const JS_SNIPPET = `import { readFileSync } from 'node:fs'

export class Cache {
  #entries = new Map()

  get(key) {
    return this.#entries.get(key)
  }
}

export function read(path) {
  return readFileSync(path, 'utf8')
}
`

const MESSY_JS = 'export const   answer=42\nfunction  twice(n){return n*2}\n'
const FORMATTED_JS = 'export const answer = 42;\nfunction twice(n) {\n  return n * 2;\n}\n'

test.describe('JavaScript', () => {
  test('colours a JavaScript file by role', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('language-select').selectOption('javascript')
    await page.getByTestId('source-input').fill(JS_SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    // The import, the definition and the call are three different roles, so
    // the reader can tell them apart.
    const imported = page.locator('.segment[data-role="import"]', { hasText: 'readFileSync' })
    await expect(imported.first()).toBeVisible()

    const definition = page.locator('.segment[data-role="definition"]', { hasText: 'read' }).first()
    await expect(definition).toBeVisible()

    const call = page.locator('.segment[data-role="call"]', { hasText: 'readFileSync' }).first()
    await expect(call).toBeVisible()

    // The outline, the findings and the formatter all work on a JavaScript
    // file too.
    await expect(outlineEntry(page, 'Cache')).toBeVisible()
    await expect(outlineEntry(page, 'read')).toBeVisible()
  })

  test('formats a pasted JavaScript file', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('language-select').selectOption('javascript')
    await page.getByTestId('source-input').fill(MESSY_JS)
    await expect(page.getByTestId('status')).toContainText('Ready')

    await page.getByTestId('format-button').click()
    await expect(page.getByTestId('format-status')).toContainText('Formatted')
    await expect(page.getByTestId('source-input')).toHaveValue(FORMATTED_JS)
  })
})

const JSON_SNIPPET = `{
  "name": "codetint",
  "version": 1,
  "private": true,
  "license": null,
  "keywords": ["json"],
  "dependencies": {
    "prettier": "^3.10.1"
  }
}
`

const MESSY_JSON = '{"name":"codetint","items":[1,2,3]}'
const FORMATTED_JSON = '{ "name": "codetint", "items": [1, 2, 3] }\n'

test.describe('JSON', () => {
  test('colours a key and its value differently', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('language-select').selectOption('json')
    await page.getByTestId('source-input').fill(JSON_SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    // A key is a property; its value is whatever the value is. The two never
    // share a role, so the reader can see where a member's name ends.
    const key = page.locator('.segment[data-role="property"]', { hasText: '"version"' })
    await expect(key.first()).toBeVisible()

    const stringValue = page.locator('.segment[data-role="string"]', { hasText: '"codetint"' })
    await expect(stringValue.first()).toBeVisible()
    await expect(
      page.locator('.segment[data-role="number"]', { hasText: '1' }).first(),
    ).toBeVisible()
    await expect(
      page.locator('.segment[data-role="boolean"]', { hasText: 'true' }).first(),
    ).toBeVisible()
    await expect(
      page.locator('.segment[data-role="null"]', { hasText: 'null' }).first(),
    ).toBeVisible()

    // The outline follows the key structure: a member of the nested object
    // sits under the key that holds it.
    await expect(outlineEntry(page, 'name')).toBeVisible()
    const dependencies = outlineEntry(page, 'dependencies')
    await expect(dependencies).toBeVisible()
    await expect(nestedOutlineEntry(dependencies, 'prettier')).toBeVisible()
  })

  test('formats a pasted JSON file', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('language-select').selectOption('json')
    await page.getByTestId('source-input').fill(MESSY_JSON)
    await expect(page.getByTestId('status')).toContainText('Ready')

    await page.getByTestId('format-button').click()
    await expect(page.getByTestId('format-status')).toContainText('Formatted')
    await expect(page.getByTestId('source-input')).toHaveValue(FORMATTED_JSON)
  })
})

test.describe('degradation', () => {
  const LOG = `2026-01-01T09:00:00Z ERROR connect failed
Error: read ECONNREFUSED 127.0.0.1:5432
    at Socket.<anonymous> (/app/db.js:42:11)
    at processTicksAndRejections (node:internal/process/task_queues:95:5)
`

  test('tints a log or stack trace coarsely and says why', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('source-input').fill(LOG)
    await expect(page.getByTestId('status')).toContainText('Ready')

    // Detection found no grammar, and the interface says so in words.
    await expect(page.getByTestId('detection')).toContainText('No language matched')
    const reason = page.locator('[data-testid="diagnostics"] [data-code="language.unknown"]')
    await expect(reason).toBeVisible()
    await expect(reason).toContainText('coarse tint')

    // The coarse tint still covers the text: numbers and punctuation are
    // visible, and the statistics were measured.
    await expect(page.locator('.segment[data-role="number"]').first()).toBeVisible()
    await expect(page.locator('.segment[data-role="punctuation"]').first()).toBeVisible()
    const coverage = Number((await page.getByTestId('coverage').innerText()).replace('%', ''))
    expect(coverage).toBeGreaterThan(0)

    // The outline and the findings are honest: nothing was guessed at.
    await expect(page.getByTestId('outline').locator('.outline-empty')).toBeVisible()
    await expect(page.locator('[data-testid="finding-entry"]')).toHaveCount(0)

    // Formatting is refused for a language that was not recognised.
    await expect(page.getByTestId('format-button')).toBeDisabled()
    await expect(page.getByTestId('format-status')).toContainText('no grammar matched')
  })

  test('lets the reader override the detected language', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('source-input').fill(LOG)
    await expect(page.locator('[data-code="language.unknown"]')).toBeVisible()

    await page.getByTestId('language-select').selectOption('typescript')
    await expect(page.getByTestId('status')).toContainText('did not parse')

    // The explicit choice wins, and is never silently re-detected: detection
    // is no longer consulted, and the analysis runs with the TS grammar.
    await expect(page.getByTestId('detection')).toHaveCount(0)
    await expect(page.locator('[data-code="language.unknown"]')).toHaveCount(0)
    await expect(
      page.locator('[data-testid="diagnostics"] [data-code="parse.failed"]'),
    ).toBeVisible()
    await expect(page.getByTestId('language-select')).toHaveValue('typescript')
  })

  test('skips formatting on a large input and says why', async ({ page }) => {
    await openApp(page)
    await paste(page, bigSource(10_050))
    await expect(page.getByTestId('status')).toContainText('Ready', { timeout: 60_000 })

    const reason = page.locator('[data-testid="diagnostics"] [data-code="input.tooLarge"]')
    await expect(reason).toBeVisible()
    await expect(reason).toContainText('size budget')

    // The analysis itself still ran, on a coarse budget.
    await expect(page.getByTestId('coverage')).toBeVisible()
    await expect(page.locator('.segment').first()).toBeVisible()

    // Formatting is refused, before the click, with the reason on screen.
    await expect(page.getByTestId('format-button')).toBeDisabled()
    await expect(page.getByTestId('format-status')).toContainText('over the size budget')
  })
})

test.describe('offline', () => {
  test('opens with the network gone and still tints a language used before', async ({
    page,
    context,
  }) => {
    await openApp(page)
    await page.getByTestId('source-input').fill(SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')
    await expect(
      page.locator('.segment[data-role="definition"]', { hasText: 'readSource' }).first(),
    ).toBeVisible()

    // The worker that serves the shell is active and in charge of this page.
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null)

    await context.setOffline(true)
    await page.reload()

    // The page itself came back from the worker's cache.
    await expect(page.getByTestId('source-input')).toBeVisible()

    // The language was used before, so its grammar, wasm and queries are in
    // the Cache API: the analysis runs with the network gone.
    await page.getByTestId('source-input').fill(SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')
    await expect(
      page.locator('.segment[data-role="definition"]', { hasText: 'readSource' }).first(),
    ).toBeVisible()

    await context.setOffline(false)
  })
})

test.describe('accessibility', () => {
  test('has no violations', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('source-input').fill(SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    const results = await new AxeBuilder({ page }).analyze()
    expect(results.violations).toEqual([])
  })
})
