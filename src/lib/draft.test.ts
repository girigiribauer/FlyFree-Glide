import { beforeEach, describe, expect, test, vi } from 'vitest'

import { clearDraft, type DraftInput, draftToFiles, imagesFitBudget, isDraftEmpty, loadDraft, saveDraft } from './draft'

function makeFile(name: string, bytes: number[], type = 'image/png'): File {
  return new File([new Uint8Array(bytes)], name, { type })
}

function input(overrides: Partial<DraftInput> = {}): DraftInput {
  return { text: '', langId: '', reactionId: '', labelId: '', images: [], ...overrides }
}

describe('draft', () => {
  let store: Record<string, unknown>

  beforeEach(() => {
    store = {}
    ;(browser.storage.local.get as ReturnType<typeof vi.fn>).mockImplementation(
      async (k: string) => (k in store ? { [k]: store[k] } : {}),
    )
    ;(browser.storage.local.set as ReturnType<typeof vi.fn>).mockImplementation(
      async (obj: Record<string, unknown>) => { Object.assign(store, obj) },
    )
    ;(browser.storage.local.remove as ReturnType<typeof vi.fn>).mockImplementation(
      async (k: string) => { delete store[k] },
    )
  })

  test('保存→復元でテキスト・チップ・画像(alt/中身)が往復する', async () => {
    await saveDraft(input({
      text: 'hello',
      langId: 'l1',
      reactionId: 'r1',
      labelId: 'b1',
      images: [{ file: makeFile('a.png', [1, 2, 3]), alt: 'foo' }],
    }))

    const d = await loadDraft()
    expect(d).not.toBeNull()
    expect(d!.text).toBe('hello')
    expect(d!.langId).toBe('l1')
    expect(d!.reactionId).toBe('r1')
    expect(d!.labelId).toBe('b1')
    expect(d!.images).toHaveLength(1)
    expect(d!.images[0].alt).toBe('foo')

    const files = draftToFiles(d!)
    expect(files[0].file.name).toBe('a.png')
    expect(files[0].file.type).toBe('image/png')
    expect(files[0].alt).toBe('foo')
    expect(new Uint8Array(await files[0].file.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
  })

  test('予算超過の画像は保存されずテキストは残る', async () => {
    const big = { file: { size: 6_000_000, type: 'image/png', name: 'big.png' } as File, alt: '' }
    expect(imagesFitBudget([big])).toBe(false)

    await saveDraft(input({ text: 'keep', images: [big] }))
    const d = await loadDraft()
    expect(d!.text).toBe('keep')
    expect(d!.images).toHaveLength(0)
  })

  test('clearDraft で消える', async () => {
    await saveDraft(input({ text: 'x' }))
    await clearDraft()
    expect(await loadDraft()).toBeNull()
  })

  test('保存できたら true を返す', async () => {
    expect(await saveDraft(input({ text: 'ok' }))).toBe(true)
  })

  test('storage の書き込みが失敗したら例外にせず false を返す', async () => {
    ;(browser.storage.local.set as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('QUOTA_BYTES quota exceeded'),
    )
    expect(await saveDraft(input({ text: 'あふれる' }))).toBe(false)
  })

  test('storage の読み出しが失敗したら null を返す', async () => {
    ;(browser.storage.local.get as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('failed'))
    expect(await loadDraft()).toBeNull()
  })

  test('storage の削除が失敗しても例外にならない', async () => {
    ;(browser.storage.local.remove as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('failed'))
    await expect(clearDraft()).resolves.toBeUndefined()
  })

  test('isDraftEmpty はテキスト空白のみ・画像なしで true', () => {
    expect(isDraftEmpty(input({ text: '   ' }))).toBe(true)
    expect(isDraftEmpty(input({ text: 'hi' }))).toBe(false)
    expect(isDraftEmpty(input({ images: [{ file: makeFile('a.png', [1]), alt: '' }] }))).toBe(false)
  })
})
