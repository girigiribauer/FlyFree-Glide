import { beforeEach, describe, expect, test, vi } from 'vitest'

import { addStoredDid, clearCurrentDid, getCurrentDid, getLastHandle, getStoredDids, removeStoredDid, setCurrentDid, setLastHandle } from './accounts'

beforeEach(() => {
  vi.clearAllMocks()
  ;(browser.storage.sync.get as ReturnType<typeof vi.fn>).mockResolvedValue({})
  ;(browser.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({})
})

describe('getStoredDids', () => {
  test('保存がなければ空配列を返す', async () => {
    expect(await getStoredDids()).toEqual([])
  })

  test('保存済みの DID 配列を返す', async () => {
    ;(browser.storage.sync.get as ReturnType<typeof vi.fn>).mockResolvedValue({
      accounts: ['did:plc:a', 'did:plc:b'],
    })
    expect(await getStoredDids()).toEqual(['did:plc:a', 'did:plc:b'])
  })
})

describe('addStoredDid', () => {
  test('新しい DID を追加する', async () => {
    ;(browser.storage.sync.get as ReturnType<typeof vi.fn>).mockResolvedValue({
      accounts: ['did:plc:a'],
    })
    await addStoredDid('did:plc:b')
    expect(browser.storage.sync.set).toHaveBeenCalledWith({
      accounts: ['did:plc:a', 'did:plc:b'],
    })
  })

  test('すでに存在する DID は追加しない', async () => {
    ;(browser.storage.sync.get as ReturnType<typeof vi.fn>).mockResolvedValue({
      accounts: ['did:plc:a'],
    })
    await addStoredDid('did:plc:a')
    expect(browser.storage.sync.set).not.toHaveBeenCalled()
  })

  test('空のリストに最初の DID を追加する', async () => {
    await addStoredDid('did:plc:a')
    expect(browser.storage.sync.set).toHaveBeenCalledWith({
      accounts: ['did:plc:a'],
    })
  })
})

describe('removeStoredDid', () => {
  test('指定した DID を削除する', async () => {
    ;(browser.storage.sync.get as ReturnType<typeof vi.fn>).mockResolvedValue({
      accounts: ['did:plc:a', 'did:plc:b'],
    })
    await removeStoredDid('did:plc:a')
    expect(browser.storage.sync.set).toHaveBeenCalledWith({
      accounts: ['did:plc:b'],
    })
  })

  test('存在しない DID を削除しても問題ない', async () => {
    ;(browser.storage.sync.get as ReturnType<typeof vi.fn>).mockResolvedValue({
      accounts: ['did:plc:a'],
    })
    await removeStoredDid('did:plc:x')
    expect(browser.storage.sync.set).toHaveBeenCalledWith({
      accounts: ['did:plc:a'],
    })
  })
})

describe('使用中アカウント', () => {
  test('保存がなければ null を返す', async () => {
    expect(await getCurrentDid()).toBeNull()
  })

  test('保存済みの DID を返す', async () => {
    ;(browser.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({
      currentDid: 'did:plc:a',
    })
    expect(await getCurrentDid()).toBe('did:plc:a')
  })

  test('アカウント一覧とは別に local へ保存する', async () => {
    await setCurrentDid('did:plc:a')
    expect(browser.storage.local.set).toHaveBeenCalledWith({ currentDid: 'did:plc:a' })
    expect(browser.storage.sync.set).not.toHaveBeenCalled()
  })

  test('保存を削除する', async () => {
    await clearCurrentDid()
    expect(browser.storage.local.remove).toHaveBeenCalledWith('currentDid')
  })
})

describe('直近のハンドル', () => {
  test('保存がなければ空文字を返す', async () => {
    expect(await getLastHandle()).toBe('')
  })

  test('保存済みのハンドルを返す', async () => {
    ;(browser.storage.local.get as ReturnType<typeof vi.fn>).mockResolvedValue({
      lastHandle: 'alice.bsky.social',
    })
    expect(await getLastHandle()).toBe('alice.bsky.social')
  })

  test('ハンドルを保存する', async () => {
    await setLastHandle('alice.bsky.social')
    expect(browser.storage.local.set).toHaveBeenCalledWith({ lastHandle: 'alice.bsky.social' })
  })
})
