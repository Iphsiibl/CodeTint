import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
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

/**
 * Loading feedback is observable: a delayed grammar keeps the spinner up, and
 * both phases report a figure once the result is ready.
 */
test.describe('the loading feedback', () => {
  // Service workers are not routed by Playwright; the page under test works
  // without one, and blocking it lets the grammar request be held.
  test.use({ serviceWorkers: 'block' })

  test('spins while the grammar loads and reports both timings when ready', async ({ page }) => {
    let releaseGrammar = () => {}
    const grammarGate = new Promise<void>((resolve) => {
      releaseGrammar = resolve
    })
    await page.route('**/codetint/wasm/typescript.wasm', async (route) => {
      await grammarGate
      await route.continue()
    })

    await openApp(page)
    await paste(page, SNIPPET)

    await expect(page.getByTestId('spinner')).toBeVisible()
    await expect(page.getByTestId('status')).toHaveAttribute('aria-busy', 'true')
    await expect(page.getByTestId('status')).toContainText('Loading grammar')

    releaseGrammar()

    await expect(page.getByTestId('status')).toContainText('Ready')
    await expect(page.getByTestId('status')).toHaveAttribute('aria-busy', 'false')
    await expect(page.getByTestId('spinner')).toHaveCount(0)
    await expect(page.getByTestId('grammar-timing')).toContainText(/Grammar \d+ ms/)
    await expect(page.getByTestId('analysis-timing')).toContainText(/Analysis \d+ ms/)

    // A grammar already in memory is reported as cached, not as a made-up
    // number of milliseconds.
    await page.getByTestId('source-input').fill(`${SNIPPET}\nconst extra = 1`)
    await expect(page.getByTestId('grammar-timing')).toHaveText('Grammar cached')
    await expect(page.getByTestId('analysis-timing')).toContainText(/Analysis \d+ ms/)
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

const PYTHON_SNIPPET = `import os
from pathlib import Path

DEFAULT_LIMIT = 1024


def read_source(path: str, limit: int = DEFAULT_LIMIT) -> str:
    """Read a source file into memory."""
    return Path(path).read_text(encoding="utf8")


class Cache:
    """A small cache of source files."""

    def __init__(self) -> None:
        self._entries: dict[str, str] = {}

    def get(self, key: str) -> str:
        return self._entries[key]

    @property
    def size(self) -> int:
        return len(self._entries)
`

const MESSY_PYTHON = `import os
from pathlib import Path
def read_source(path: str) -> str:
    return Path(path).read_text(encoding="utf8")
`

const FORMATTED_PYTHON = `import os
from pathlib import Path


def read_source(path: str) -> str:
    return Path(path).read_text(encoding="utf8")
`

test.describe('Python', () => {
  test('colours a Python file by role', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('language-select').selectOption('python')
    await page.getByTestId('source-input').fill(PYTHON_SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    // The import, the definition and the call are three different roles, so
    // the reader can tell them apart.
    const imported = page.locator('.segment[data-role="import"]', { hasText: 'pathlib' })
    await expect(imported.first()).toBeVisible()

    const definition = page.locator('.segment[data-role="definition"]', { hasText: 'read_source' })
    await expect(definition.first()).toBeVisible()

    const call = page.locator('.segment[data-role="call"]', { hasText: 'read_text' })
    await expect(call.first()).toBeVisible()

    // The outline lists what the file defines: a function, a class, a method
    // and a property.
    await expect(outlineEntry(page, 'read_source')).toBeVisible()
    await expect(outlineEntry(page, 'Cache')).toBeVisible()
    await expect(outlineEntry(page, 'get')).toBeVisible()
    await expect(outlineEntry(page, 'size')).toBeVisible()
  })

  test('pulls the Python grammar only when Python is read', async ({ page }) => {
    const requests: string[] = []
    page.on('request', (request) => requests.push(request.url()))

    await openApp(page)

    // The page itself carries no grammar: nothing has been pasted yet.
    expect(
      requests.find((url) => url.includes('/codetint/wasm/python.wasm')),
      'the page load does not pull the grammar',
    ).toBeUndefined()

    await page.getByTestId('source-input').fill(PYTHON_SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    expect(
      requests.find((url) => url.includes('/codetint/wasm/python.wasm')),
      'the grammar is fetched as a file of its own',
    ).toBeDefined()
  })

  test('formats a pasted Python file with Ruff', async ({ page }) => {
    // Prettier does not read Python, so Python is formatted by Ruff. Ruff's
    // formatter is Black-compatible: it puts the spaces around the operator
    // and leaves the blank lines between the definitions.
    await openApp(page)
    await page.getByTestId('language-select').selectOption('python')
    await page.getByTestId('source-input').fill(MESSY_PYTHON)
    await expect(page.getByTestId('status')).toContainText('Ready')

    await page.getByTestId('format-button').click()
    await expect(page.getByTestId('format-status')).toContainText('Formatted')
    await expect(page.getByTestId('source-input')).toHaveValue(FORMATTED_PYTHON)
  })

  test('offers no style options for Python, and says why', async ({ page }) => {
    // The options are the formatter's own, and Ruff's are a different set
    // that the product does not offer. A panel that would do nothing is not
    // shown; the reason is shown instead.
    await openApp(page)
    await page.getByTestId('language-select').selectOption('python')
    await page.getByTestId('source-input').fill(PYTHON_SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    await expect(page.getByTestId('format-options-summary')).toHaveCount(0)
    await expect(page.getByTestId('format-options-note')).toContainText('No style options')
  })

  test('offers the style options for a language whose formatter has them', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('language-select').selectOption('typescript')
    await page.getByTestId('source-input').fill(MESSY_SOURCE)
    await expect(page.getByTestId('status')).toContainText('Ready')

    await expect(page.getByTestId('format-options-summary')).toBeVisible()
    await expect(page.getByTestId('format-options-note')).toHaveCount(0)
  })

  test('does not say "Formatted." about another language', async ({ page }) => {
    // The verdict of the last format is about the language it was applied to.
    // A reader who formats TypeScript and then reads Python must not be
    // told that something was formatted, when what was formatted was the
    // TypeScript.
    await openApp(page)
    await page.getByTestId('source-input').fill(MESSY_SOURCE)
    await expect(page.getByTestId('status')).toContainText('Ready')

    await page.getByTestId('format-button').click()
    await expect(page.getByTestId('format-status')).toContainText('Formatted')

    await page.getByTestId('language-select').selectOption('python')

    await expect(page.getByTestId('format-status')).not.toContainText('Formatted')
  })
})

const CSS_SNIPPET = `@import 'base.css';

.card {
  color: var(--brand);
  padding: 12px 16px;
}

@media (min-width: 40rem) {
  .card {
    color: blue;
  }
}
`

const MESSY_CSS = '.a{color:red;padding:12px}'
const FORMATTED_CSS = '.a {\n  color: red;\n  padding: 12px;\n}\n'

test.describe('CSS', () => {
  test('colours a stylesheet by role', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('language-select').selectOption('css')
    await page.getByTestId('source-input').fill(CSS_SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    // The import, the property and the call are three different roles, so
    // the reader can tell them apart.
    const imported = page.locator('.segment[data-role="import"]', { hasText: 'base.css' })
    await expect(imported.first()).toBeVisible()

    const property = page.locator('.segment[data-role="property"]', { hasText: 'padding' })
    await expect(property.first()).toBeVisible()

    const call = page.locator('.segment[data-role="call"]', { hasText: 'var' })
    await expect(call.first()).toBeVisible()

    // The outline lists what the sheet defines, and says what kind each
    // entry is: a rule set and an at-rule are rules, a declaration is a
    // property.
    const rule = outlineEntry(page, '.card')
    await expect(rule).toBeVisible()
    await expect(rule).toHaveAttribute('data-kind', 'rule')
    await expect(outlineEntry(page, '@media')).toHaveAttribute('data-kind', 'rule')
    await expect(outlineEntry(page, 'padding')).toHaveAttribute('data-kind', 'property')
  })

  test('pulls the CSS grammar only when CSS is read', async ({ page }) => {
    const requests: string[] = []
    page.on('request', (request) => requests.push(request.url()))

    await openApp(page)

    // The page itself carries no grammar: nothing has been pasted yet.
    expect(
      requests.find((url) => url.includes('/codetint/wasm/css.wasm')),
      'the page load does not pull the grammar',
    ).toBeUndefined()

    await page.getByTestId('source-input').fill(CSS_SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    expect(
      requests.find((url) => url.includes('/codetint/wasm/css.wasm')),
      'the grammar is fetched as a file of its own',
    ).toBeDefined()
  })

  test('formats a pasted stylesheet', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('language-select').selectOption('css')
    await page.getByTestId('source-input').fill(MESSY_CSS)
    await expect(page.getByTestId('status')).toContainText('Ready')

    await page.getByTestId('format-button').click()
    await expect(page.getByTestId('format-status')).toContainText('Formatted')
    await expect(page.getByTestId('source-input')).toHaveValue(FORMATTED_CSS)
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

/**
 * Count the analysis requests the page sends to its worker.
 *
 * Every request to the worker is a message, so patching `postMessage` before
 * the page's own scripts run counts one kind of message without reaching into
 * the application's state. The count is the promise a palette makes: a palette
 * is data for the renderer, never an input to the analysis.
 */
async function countAnalyses(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const scope = window as Window & { __analyzeCount?: number }
    const original = Worker.prototype.postMessage as unknown as (
      this: Worker,
      message: unknown,
      ...rest: unknown[]
    ) => void
    Worker.prototype.postMessage = function (
      this: Worker,
      message: unknown,
      ...rest: unknown[]
    ): void {
      if (
        typeof message === 'object' &&
        message !== null &&
        (message as { type?: unknown }).type === 'analyze'
      ) {
        scope.__analyzeCount = (scope.__analyzeCount ?? 0) + 1
      }
      original.call(this, message, ...rest)
    } as unknown as typeof Worker.prototype.postMessage
  })
}

/** How many analysis requests the page has sent so far. */
function analyseCount(page: Page): Promise<number> {
  return page.evaluate(() => (window as Window & { __analyzeCount?: number }).__analyzeCount ?? 0)
}

test.describe('the palettes', () => {
  test('re-colours the output without analysing it again', async ({ page }) => {
    await countAnalyses(page)
    await openApp(page)
    await page.getByTestId('source-input').fill(SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    const definition = page
      .locator('.segment[data-role="definition"]', { hasText: 'readSource' })
      .first()
    await expect(definition).toBeVisible()
    const darkColour = await definition.evaluate((node) => getComputedStyle(node).color)
    const analysesBefore = await analyseCount(page)
    const segmentsBefore = await page.getByTestId('segments').innerText()

    // A palette is a different set of colours for the same result. The
    // analysis has already run, and the palette has no say in it.
    await page.getByTestId('palette-select').selectOption('light')
    await expect(page.locator('html')).toHaveAttribute('data-variant', 'light')
    const lightColour = await definition.evaluate((node) => getComputedStyle(node).color)
    expect(lightColour).not.toBe(darkColour)

    await page.getByTestId('palette-select').selectOption('high-contrast')
    await expect(page.locator('html')).toHaveAttribute('data-variant', 'high-contrast')
    const highContrastColour = await definition.evaluate((node) => getComputedStyle(node).color)
    expect(highContrastColour).not.toBe(lightColour)

    // Same analysis, same result: the count of analyze messages has not moved
    // and the output still describes the same segments.
    expect(analysesBefore).toBeGreaterThan(0)
    expect(await analyseCount(page)).toBe(analysesBefore)
    await expect(page.getByTestId('segments')).toHaveText(segmentsBefore)
    await expect(page.getByTestId('status')).toContainText('Ready')
  })
})

test.describe('reading the output', () => {
  test('names the role of the segment under the pointer', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('source-input').fill(SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    const definition = page
      .locator('.segment[data-role="definition"]', { hasText: 'readSource' })
      .first()
    // The role is in the markup, so it survives with colour switched off.
    await expect(definition).toHaveAttribute('title', 'Definition')

    await definition.hover()
    const tooltip = page.getByTestId('role-tooltip')
    await expect(tooltip).toBeVisible()
    await expect(tooltip).toContainText('Definition')
    await expect(tooltip).toContainText('readSource')

    // Moving away from the output puts the name away again.
    await page.getByTestId('source-input').hover()
    await expect(tooltip).toHaveCount(0)
  })

  test('highlights every occurrence of the name that was clicked', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('source-input').fill(SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    const occurrences = page.locator('.segment[data-name="readSource"]')
    await expect(occurrences).toHaveCount(2)
    const call = page.locator('.segment[data-role="call"][data-name="readSource"]').first()

    await call.click()
    await expect(page.locator('.segment-highlighted')).toHaveCount(2)
    for (const occurrence of await occurrences.all()) {
      await expect(occurrence).toHaveClass(/segment-highlighted/)
    }
    await expect(page.getByTestId('code-view')).toHaveAttribute('data-highlighted', 'readSource')

    // The same click clears it, and Escape clears it from anywhere.
    await call.click()
    await expect(page.locator('.segment-highlighted')).toHaveCount(0)
    await call.click()
    await expect(page.locator('.segment-highlighted')).toHaveCount(2)
    await page.keyboard.press('Escape')
    await expect(page.locator('.segment-highlighted')).toHaveCount(0)

    // The mark belongs to the selection, not to a palette, so a palette
    // change leaves it where it was.
    await call.click()
    await page.getByTestId('palette-select').selectOption('high-contrast')
    await expect(page.locator('.segment-highlighted')).toHaveCount(2)
  })

  test('offers the source as plain text and comes back to the tint', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('source-input').fill(SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')
    const tintedSegments = await page.locator('.segment').count()

    await page.getByTestId('view-plain').click()
    const plain = page.getByTestId('plain-text')
    await expect(plain).toBeVisible()
    await expect(plain).toHaveAttribute('aria-label', 'Plain source text')
    expect(await plain.evaluate((node) => node.textContent)).toBe(SNIPPET)
    // Plain means plain: no tinted spans to read around.
    await expect(page.locator('.segment')).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 2, name: 'Plain text' })).toBeVisible()

    // The tint is one button away, with the same analysis still in place.
    await page.getByTestId('view-tinted').click()
    await expect(page.getByTestId('code-view')).toBeVisible()
    await expect(page.locator('.segment')).toHaveCount(tintedSegments)
  })

  test('names every role in text, not only in colour', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('source-input').fill(SNIPPET)
    await expect(page.getByTestId('status')).toContainText('Ready')

    const unnamed = await page.locator('.segment').evaluateAll(
      (nodes) =>
        nodes.filter((node) => {
          const role = node.getAttribute('data-role')
          const title = node.getAttribute('title')
          return role === null || title === null || title === ''
        }).length,
    )
    expect(unnamed).toBe(0)

    // The legend spells every role out as a word beside its swatch.
    const legend = page.locator('.legend')
    await expect(legend).toBeVisible()
    await expect(legend).toContainText('Definition')
    await expect(legend).toContainText('Call')
  })
})

test.describe('the interface language', () => {
  test.describe('a browser that asks for Chinese', () => {
    test.use({ locale: 'zh-CN' })

    test('opens the interface in Chinese', async ({ page }) => {
      await openApp(page)
      await expect(page.getByTestId('locale-select')).toHaveValue('zh')
      await expect(page.locator('html')).toHaveAttribute('lang', 'zh')
      await expect(page.locator('.tagline')).toHaveText('粘贴代码，用颜色标出它的结构。')
      await expect(page.getByTestId('status')).toContainText('粘贴代码开始。')
      await expect(page.getByTestId('source-input')).toHaveAttribute('aria-label', '源代码')
    })
  })

  test('switches every string at runtime and remembers the choice', async ({ page }) => {
    await openApp(page)
    await expect(page.getByTestId('locale-select')).toHaveValue('en')

    await page.getByTestId('locale-select').selectOption('zh')
    await expect(page.locator('.tagline')).toHaveText('粘贴代码，用颜色标出它的结构。')
    await expect(page.getByTestId('status')).toContainText('粘贴代码开始。')
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh')

    await page.getByTestId('source-input').fill(SNIPPET)
    await expect(page.getByTestId('status')).toContainText('就绪')
    // The controls added for this ticket speak Chinese too.
    await expect(page.getByTestId('view-plain')).toHaveText('纯文本')
    await expect(page.getByTestId('view-tinted')).toHaveText('着色')
    await expect(page.getByTestId('palette-select')).toContainText('高对比度')

    // The choice is a decision, so a reload keeps it.
    await page.reload()
    await expect(page.getByTestId('locale-select')).toHaveValue('zh')
    await expect(page.locator('.tagline')).toHaveText('粘贴代码，用颜色标出它的结构。')

    // And English is still there to switch back to.
    await page.getByTestId('locale-select').selectOption('en')
    await expect(page.locator('.tagline')).toHaveText('Paste code, see it coloured by what it is.')
  })
})

test.describe('the brand mark', () => {
  test('draws the wordmark in the header and links the icons', async ({ page }) => {
    await openApp(page)

    const heading = page.getByRole('heading', { level: 1, name: 'CodeTint' })
    await expect(heading).toBeVisible()
    const mark = heading.locator('svg')
    await expect(mark).toHaveAttribute('aria-label', 'CodeTint')
    // The mark is outlined, not live text: eight paths, no <text>.
    await expect(mark.locator('path')).toHaveCount(8)
    await expect(mark.locator('text')).toHaveCount(0)

    // The fade follows the palette rather than being baked into the file.
    const fade = mark.locator('.wordmark-fade')
    const stopOpacity = () => fade.evaluate((node) => getComputedStyle(node).stopOpacity)
    expect(await stopOpacity()).toBe('0.32')
    await page.getByTestId('palette-select').selectOption('light')
    expect(await stopOpacity()).toBe('0.55')

    // Every icon the head points at is part of the deployed site.
    for (const href of [
      await page.locator('link[rel="icon"][type="image/svg+xml"]').getAttribute('href'),
      await page.locator('link[rel="icon"][href$=".ico"]').getAttribute('href'),
      await page.locator('link[rel="apple-touch-icon"]').getAttribute('href'),
      await page.locator('link[rel="manifest"]').getAttribute('href'),
    ]) {
      expect(href).not.toBeNull()
      const response = await page.request.get(new URL(href as string, page.url()).href)
      expect(response.status(), href as string).toBe(200)
    }
  })
})
