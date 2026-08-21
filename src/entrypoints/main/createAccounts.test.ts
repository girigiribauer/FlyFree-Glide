import { Agent } from '@atproto/api'
import type { OAuthSession } from '@atproto/oauth-client-browser'
import { createRoot } from 'solid-js'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { addStoredDid, clearCurrentDid, getCurrentDid, removeStoredDid, setCurrentDid, setLastHandle } from '../../lib/accounts'
import { getOAuthClient, onSessionDeleted } from '../../lib/client'
import { checkOAuthCallback, needsTokenRefresh, restoreSession, restoreSessionByDid } from '../../lib/session'
import { createAccounts } from './createAccounts'

vi.mock('@atproto/api', () => ({ Agent: vi.fn() }))
vi.mock('../../lib/accounts', () => ({
  addStoredDid: vi.fn().mockResolvedValue(undefined),
  removeStoredDid: vi.fn().mockResolvedValue(undefined),
  getCurrentDid: vi.fn().mockResolvedValue(null),
  setCurrentDid: vi.fn().mockResolvedValue(undefined),
  clearCurrentDid: vi.fn().mockResolvedValue(undefined),
  getLastHandle: vi.fn().mockResolvedValue(''),
  setLastHandle: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../lib/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/client')>()
  return {
    ...actual,
    getOAuthClient: vi.fn().mockReturnValue({ revoke: vi.fn().mockResolvedValue(undefined) }),
    onSessionDeleted: vi.fn().mockReturnValue(() => {}),
  }
})
vi.mock('../../lib/session', () => ({
  checkOAuthCallback: vi.fn().mockResolvedValue(null),
  restoreSession: vi.fn().mockResolvedValue(null),
  restoreSessionByDid: vi.fn().mockResolvedValue(null),
  needsTokenRefresh: vi.fn().mockResolvedValue(false),
}))

const mockSession = (did: string) => ({ did }) as unknown as OAuthSession

function withAccounts<T>(
  fn: (accounts: ReturnType<typeof createAccounts>) => Promise<T>,
  onSessionExpired?: () => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    createRoot(async dispose => {
      try { resolve(await fn(createAccounts(onSessionExpired))) }
      catch (e) { reject(e) }
      finally { dispose() }
    })
  })
}

function capturedSessionDeletedListener(): (did: string) => void | Promise<void> {
  const listener = vi.mocked(onSessionDeleted).mock.calls[0]?.[0]
  if (!listener) throw new Error('onSessionDeleted was not subscribed')
  return listener
}

const defaultGetProfile = () =>
  Promise.resolve({ data: { handle: 'test.bsky.social', avatar: undefined } })

function makeAgentClass(getProfile: () => Promise<unknown> = defaultGetProfile) {
  return class { getProfile = vi.fn().mockImplementation(getProfile) } as unknown as typeof Agent
}

function mockAgentWith(getProfile: () => Promise<unknown>) {
  vi.mocked(Agent).mockImplementationOnce(makeAgentClass(getProfile))
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(Agent).mockImplementation(makeAgentClass())
  vi.mocked(checkOAuthCallback).mockResolvedValue(null)
  vi.mocked(restoreSession).mockResolvedValue(null)
  vi.mocked(restoreSessionByDid).mockResolvedValue(null)
  vi.mocked(needsTokenRefresh).mockResolvedValue(false)
  vi.mocked(addStoredDid).mockResolvedValue(undefined)
  vi.mocked(removeStoredDid).mockResolvedValue(undefined)
  vi.mocked(getCurrentDid).mockResolvedValue(null)
  vi.mocked(setCurrentDid).mockResolvedValue(undefined)
  vi.mocked(clearCurrentDid).mockResolvedValue(undefined)
  vi.mocked(setLastHandle).mockResolvedValue(undefined)
  vi.mocked(onSessionDeleted).mockReturnValue(() => {})
  vi.mocked(getOAuthClient).mockReturnValue({ revoke: vi.fn().mockResolvedValue(undefined) } as unknown as ReturnType<typeof getOAuthClient>)
})

describe('createAccounts — initialize', () => {
  test('OAuth コールバックにセッションがあれば返してシグナルに設定する', () =>
    withAccounts(async accounts => {
      const s = mockSession('did:plc:callback')
      vi.mocked(checkOAuthCallback).mockResolvedValue(s)
      const result = await accounts.initialize([])
      expect(result).toBe(s)
      expect(accounts.session()).toBe(s)
      expect(addStoredDid).toHaveBeenCalledWith('did:plc:callback')
    })
  )

  test('保存済み DID からセッションを復元する', () =>
    withAccounts(async accounts => {
      const s = mockSession('did:plc:stored')
      vi.mocked(restoreSessionByDid).mockResolvedValue(s)
      const result = await accounts.initialize(['did:plc:stored'])
      expect(result).toBe(s)
      expect(accounts.session()).toBe(s)
    })
  )

  test('DID 復元が失敗したとき restoreSession にフォールバックする', () =>
    withAccounts(async accounts => {
      const s = mockSession('did:plc:fallback')
      vi.mocked(restoreSessionByDid).mockResolvedValue(null)
      vi.mocked(restoreSession).mockResolvedValue(s)
      const result = await accounts.initialize(['did:plc:stored'])
      expect(result).toBe(s)
      expect(accounts.session()).toBe(s)
      expect(addStoredDid).toHaveBeenCalledWith('did:plc:fallback')
    })
  )

  test('セッションが見つからなければ null を返してシグナルは null のまま', () =>
    withAccounts(async accounts => {
      const result = await accounts.initialize([])
      expect(result).toBeNull()
      expect(accounts.session()).toBeNull()
    })
  )
})

describe('createAccounts — loginWith', () => {
  test('セッションを設定して DID を保存する', () =>
    withAccounts(async accounts => {
      const s = mockSession('did:plc:new')
      await accounts.loginWith(s)
      expect(accounts.session()).toBe(s)
      expect(addStoredDid).toHaveBeenCalledWith('did:plc:new')
    })
  )
})

describe('createAccounts — switchTo', () => {
  test('DID に対応するセッションが見つかればアクティブになる', () =>
    withAccounts(async accounts => {
      const s = mockSession('did:plc:other')
      vi.mocked(restoreSessionByDid).mockResolvedValue(s)
      await accounts.switchTo('did:plc:other')
      expect(accounts.session()).toBe(s)
    })
  )

  test('セッションが見つからなければ何も変わらない', () =>
    withAccounts(async accounts => {
      vi.mocked(restoreSessionByDid).mockResolvedValue(null)
      await accounts.switchTo('did:plc:ghost')
      expect(accounts.session()).toBeNull()
    })
  )
})

describe('createAccounts — logout', () => {
  test('セッションがなければ何もしない', () =>
    withAccounts(async accounts => {
      await accounts.logout()
      expect(removeStoredDid).not.toHaveBeenCalled()
    })
  )

  test('他にアカウントがあれば次のアカウントに切り替わる', () =>
    withAccounts(async accounts => {
      const s1 = mockSession('did:plc:first')
      const s2 = mockSession('did:plc:second')
      vi.mocked(checkOAuthCallback).mockResolvedValue(s1)
      await accounts.initialize(['did:plc:first', 'did:plc:second'])
      vi.mocked(restoreSessionByDid).mockResolvedValue(s2)
      await accounts.logout()
      expect(accounts.session()).toBe(s2)
      expect(removeStoredDid).toHaveBeenCalledWith('did:plc:first')
    })
  )

  test('残りアカウントの復元が失敗してもセッションがクリアされる', () =>
    withAccounts(async accounts => {
      const s = mockSession('did:plc:main')
      vi.mocked(checkOAuthCallback).mockResolvedValue(s)
      await accounts.initialize(['did:plc:main', 'did:plc:other'])
      vi.mocked(restoreSessionByDid).mockResolvedValue(null)
      await accounts.logout()
      expect(accounts.session()).toBeNull()
    })
  )

  test('他にアカウントがなければセッションが null になる', () =>
    withAccounts(async accounts => {
      const s = mockSession('did:plc:only')
      vi.mocked(checkOAuthCallback).mockResolvedValue(s)
      await accounts.initialize([])
      await accounts.logout()
      expect(accounts.session()).toBeNull()
      expect(removeStoredDid).toHaveBeenCalledWith('did:plc:only')
    })
  )

  test('revoke が失敗してもログアウトが完了する', () =>
    withAccounts(async accounts => {
      const s = mockSession('did:plc:only')
      vi.mocked(checkOAuthCallback).mockResolvedValue(s)
      await accounts.initialize([])
      vi.mocked(getOAuthClient).mockReturnValue({ revoke: vi.fn().mockRejectedValue(new Error('revoke failed')) } as unknown as ReturnType<typeof getOAuthClient>)
      await accounts.logout()
      expect(accounts.session()).toBeNull()
      expect(removeStoredDid).toHaveBeenCalledWith('did:plc:only')
    })
  )
})

describe('createAccounts — refreshProfiles', () => {
  test('currentUserInfo にプロフィール情報が設定される', () =>
    withAccounts(async accounts => {
      const s = mockSession('did:plc:test')
      vi.mocked(checkOAuthCallback).mockResolvedValue(s)
      await accounts.initialize([])
      await vi.waitFor(() => expect(accounts.currentUserInfo()).toEqual({ did: 'did:plc:test', handle: 'test.bsky.social', avatarUrl: undefined }))
    })
  )

  test('getProfile 失敗時は did を handle として設定する', () =>
    withAccounts(async accounts => {
      mockAgentWith(() => Promise.reject(new Error('network error')))
      const s = mockSession('did:plc:test')
      vi.mocked(checkOAuthCallback).mockResolvedValue(s)
      await accounts.initialize([])
      await vi.waitFor(() => expect(accounts.currentUserInfo()).not.toBeNull())
      expect(accounts.currentUserInfo()).toEqual({ did: 'did:plc:test', handle: 'did:plc:test' })
    })
  )

  test('otherAccountInfos に他アカウントのプロフィールが設定される', () =>
    withAccounts(async accounts => {
      const s = mockSession('did:plc:main')
      vi.mocked(checkOAuthCallback).mockResolvedValue(s)
      await accounts.initialize(['did:plc:main', 'did:plc:other'])
      await vi.waitFor(() => expect(accounts.otherAccountInfos().length).toBeGreaterThan(0))
      expect(accounts.otherAccountInfos()[0]).toMatchObject({ did: 'did:plc:other', handle: 'test.bsky.social' })
    })
  )
})

describe('createAccounts — 使用中アカウントの記憶', () => {
  test('保存された DID があれば先頭ではなくそれを復元する', () =>
    withAccounts(async accounts => {
      vi.mocked(getCurrentDid).mockResolvedValue('did:plc:second')
      vi.mocked(restoreSessionByDid).mockResolvedValue(mockSession('did:plc:second'))
      await accounts.initialize(['did:plc:first', 'did:plc:second'])
      expect(restoreSessionByDid).toHaveBeenCalledWith('did:plc:second')
    })
  )

  test('保存された DID が一覧になければ先頭の DID を復元する', () =>
    withAccounts(async accounts => {
      vi.mocked(getCurrentDid).mockResolvedValue('did:plc:removed')
      vi.mocked(restoreSessionByDid).mockResolvedValue(mockSession('did:plc:first'))
      await accounts.initialize(['did:plc:first', 'did:plc:second'])
      expect(restoreSessionByDid).toHaveBeenCalledWith('did:plc:first')
    })
  )

  test('保存された DID がなければ先頭の DID を復元する', () =>
    withAccounts(async accounts => {
      vi.mocked(getCurrentDid).mockResolvedValue(null)
      vi.mocked(restoreSessionByDid).mockResolvedValue(mockSession('did:plc:first'))
      await accounts.initialize(['did:plc:first', 'did:plc:second'])
      expect(restoreSessionByDid).toHaveBeenCalledWith('did:plc:first')
    })
  )

  test('プロフィール取得に成功したらハンドルを保存する', () =>
    withAccounts(async accounts => {
      vi.mocked(checkOAuthCallback).mockResolvedValue(mockSession('did:plc:test'))
      await accounts.initialize([])
      await vi.waitFor(() => expect(setLastHandle).toHaveBeenCalledWith('test.bsky.social'))
    })
  )

  test('プロフィール取得に失敗したらハンドルを保存しない', () =>
    withAccounts(async accounts => {
      mockAgentWith(() => Promise.reject(new Error('network error')))
      vi.mocked(checkOAuthCallback).mockResolvedValue(mockSession('did:plc:test'))
      await accounts.initialize([])
      await vi.waitFor(() => expect(accounts.currentUserInfo()).not.toBeNull())
      expect(setLastHandle).not.toHaveBeenCalled()
    })
  )

  test('アカウントを切り替えると使用中アカウントが保存される', () =>
    withAccounts(async accounts => {
      vi.mocked(restoreSessionByDid).mockResolvedValue(mockSession('did:plc:other'))
      await accounts.switchTo('did:plc:other')
      expect(setCurrentDid).toHaveBeenCalledWith('did:plc:other')
    })
  )

  test('ログインすると使用中アカウントが保存される', () =>
    withAccounts(async accounts => {
      await accounts.loginWith(mockSession('did:plc:new'))
      expect(setCurrentDid).toHaveBeenCalledWith('did:plc:new')
    })
  )

  test('ログアウトで次のアカウントに切り替わると保存が更新される', () =>
    withAccounts(async accounts => {
      vi.mocked(checkOAuthCallback).mockResolvedValue(mockSession('did:plc:first'))
      await accounts.initialize(['did:plc:first', 'did:plc:second'])
      vi.mocked(restoreSessionByDid).mockResolvedValue(mockSession('did:plc:second'))
      await accounts.logout()
      expect(setCurrentDid).toHaveBeenCalledWith('did:plc:second')
    })
  )

  test('最後のアカウントをログアウトすると保存が消える', () =>
    withAccounts(async accounts => {
      vi.mocked(checkOAuthCallback).mockResolvedValue(mockSession('did:plc:only'))
      await accounts.initialize([])
      await accounts.logout()
      expect(clearCurrentDid).toHaveBeenCalled()
    })
  )
})

describe('createAccounts — 期限切れトークンでの起動', () => {
  test('期限内ならプロフィール取得を待たずにセッションを返す', () =>
    withAccounts(async accounts => {
      vi.mocked(needsTokenRefresh).mockResolvedValue(false)
      mockAgentWith(() => new Promise(() => {}))
      const s = mockSession('did:plc:valid')
      vi.mocked(restoreSessionByDid).mockResolvedValue(s)
      expect(await accounts.initialize(['did:plc:valid'])).toBe(s)
    })
  )

  test('期限切れなら更新の結果を待ち、失効していれば null を返す', () =>
    withAccounts(async accounts => {
      vi.mocked(needsTokenRefresh).mockResolvedValue(true)
      mockAgentWith(async () => {
        await capturedSessionDeletedListener()('did:plc:dead')
        throw new Error('session deleted')
      })
      vi.mocked(restoreSessionByDid).mockResolvedValue(mockSession('did:plc:dead'))
      expect(await accounts.initialize(['did:plc:dead'])).toBeNull()
      expect(accounts.session()).toBeNull()
    })
  )

  test('期限切れの更新が返ってこなくても、一定時間で投稿画面へ進む', async () => {
    vi.useFakeTimers()
    try {
      await withAccounts(async accounts => {
        vi.mocked(needsTokenRefresh).mockResolvedValue(true)
        mockAgentWith(() => new Promise(() => {}))
        const s = mockSession('did:plc:slow')
        vi.mocked(restoreSessionByDid).mockResolvedValue(s)
        const pending = accounts.initialize(['did:plc:slow'])
        await vi.advanceTimersByTimeAsync(3000)
        expect(await pending).toBe(s)
      })
    } finally {
      vi.useRealTimers()
    }
  })

  test('期限切れでも更新に成功すればセッションを返す', () =>
    withAccounts(async accounts => {
      vi.mocked(needsTokenRefresh).mockResolvedValue(true)
      const s = mockSession('did:plc:refreshed')
      vi.mocked(restoreSessionByDid).mockResolvedValue(s)
      expect(await accounts.initialize(['did:plc:refreshed'])).toBe(s)
      expect(accounts.currentUserInfo()?.handle).toBe('test.bsky.social')
    })
  )
})

describe('createAccounts — セッション失効', () => {
  test('使用中セッションが破棄されたら再ログインを要求する', async () => {
    const onSessionExpired = vi.fn()
    await withAccounts(async accounts => {
      vi.mocked(checkOAuthCallback).mockResolvedValue(mockSession('did:plc:dead'))
      await accounts.initialize([])
      await capturedSessionDeletedListener()('did:plc:dead')
      expect(accounts.session()).toBeNull()
      expect(accounts.currentUserInfo()).toBeNull()
      expect(removeStoredDid).toHaveBeenCalledWith('did:plc:dead')
      expect(clearCurrentDid).toHaveBeenCalled()
      expect(onSessionExpired).toHaveBeenCalled()
    }, onSessionExpired)
  })

  test('別アカウントのセッション破棄では使用中セッションを保持する', async () => {
    const onSessionExpired = vi.fn()
    await withAccounts(async accounts => {
      const s = mockSession('did:plc:main')
      vi.mocked(checkOAuthCallback).mockResolvedValue(s)
      await accounts.initialize(['did:plc:main', 'did:plc:other'])
      await capturedSessionDeletedListener()('did:plc:other')
      expect(accounts.session()).toBe(s)
      expect(removeStoredDid).toHaveBeenCalledWith('did:plc:other')
      expect(onSessionExpired).not.toHaveBeenCalled()
    }, onSessionExpired)
  })
})
