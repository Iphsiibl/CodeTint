import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyText } from '../src/share/clipboard'

type FakeArea = {
  value: string
  style: Record<string, string>
  setAttribute: (name: string, value: string) => void
  select: () => void
  remove: () => void
}

/**
 * The smallest document the fallback path touches: somewhere to append a
 * textarea, the textarea itself, and the copy command's verdict.
 */
function fakeDocument(execCommand: (command: string) => boolean) {
  const appended: FakeArea[] = []
  const area: FakeArea = {
    value: '',
    style: {},
    setAttribute: () => undefined,
    select: () => undefined,
    remove: () => {
      const index = appended.indexOf(area)
      if (index !== -1) appended.splice(index, 1)
    },
  }
  const document = {
    body: {
      appendChild: (node: FakeArea) => {
        appended.push(node)
      },
    },
    createElement: () => area,
    execCommand,
  }
  return { document, area, appended }
}

function stubDocument(execCommand: (command: string) => boolean) {
  const fake = fakeDocument(execCommand)
  vi.stubGlobal('document', fake.document)
  return fake
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('copying the code', () => {
  it('puts the text on the clipboard with the modern API when it is there', async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    const result = await copyText('const answer = 42')

    expect(result).toEqual({ ok: true, method: 'clipboard' })
    expect(writeText).toHaveBeenCalledWith('const answer = 42')
  })

  it('falls back to a hidden selection when the browser has no clipboard API', async () => {
    vi.stubGlobal('navigator', {})
    const fake = stubDocument((command) => command === 'copy')

    const result = await copyText('const answer = 42')

    expect(result).toEqual({ ok: true, method: 'fallback' })
    expect(fake.area.value).toBe('const answer = 42')
    // The textarea does not stay in the page to be seen or focused.
    expect(fake.appended).toHaveLength(0)
  })

  it('falls back when the clipboard API refuses write permission', async () => {
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: vi.fn(async () => {
          throw new Error('Write permission denied.')
        }),
      },
    })
    stubDocument(() => true)

    const result = await copyText('const answer = 42')

    expect(result).toEqual({ ok: true, method: 'fallback' })
  })

  it('reports failure instead of a false success when both paths are refused', async () => {
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: vi.fn(async () => {
          throw new Error('Write permission denied.')
        }),
      },
    })
    stubDocument(() => false)

    const result = await copyText('const answer = 42')

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.detail).toContain('denied')
    expect(result.detail).toContain('refused')
  })

  it('never throws when the clipboard API throws synchronously', async () => {
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: () => {
          throw new Error('clipboard is shut')
        },
      },
    })
    stubDocument(() => false)

    const result = await copyText('const answer = 42')

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.detail).toContain('clipboard is shut')
  })

  it('says so when the browser has neither a clipboard nor a document', async () => {
    vi.stubGlobal('navigator', {})

    const result = await copyText('const answer = 42')

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.detail).not.toBe('')
  })
})
