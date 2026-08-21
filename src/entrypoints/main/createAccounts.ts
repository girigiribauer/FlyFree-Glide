import { Agent } from '@atproto/api'
import type { OAuthSession } from '@atproto/oauth-client-browser'
import { createSignal, onCleanup } from 'solid-js'

import type { AccountInfo } from '../../lib/accounts'
import { addStoredDid, clearCurrentDid, getCurrentDid, removeStoredDid, setCurrentDid, setLastHandle } from '../../lib/accounts'
import { getOAuthClient, onSessionDeleted } from '../../lib/client'
import { checkOAuthCallback, needsTokenRefresh, restoreSession, restoreSessionByDid } from '../../lib/session'

// 更新を待つのは期限切れ起動のときだけだが、回線が遅いとスプラッシュのまま止まって見える。
// 上限を超えたら待つのをやめて投稿画面へ進み、更新は裏で続ける（従来の挙動に戻る）。
const STARTUP_REFRESH_TIMEOUT_MS = 3000

function withTimeout(task: Promise<unknown>, ms: number): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms)
    void task.catch(() => {}).finally(() => { clearTimeout(timer); resolve() })
  })
}

export function createAccounts(onSessionExpired?: () => void) {
  const [session, setSession] = createSignal<OAuthSession | null>(null)
  const [storedDids, setStoredDids] = createSignal<string[]>([])
  const [currentUserInfo, setCurrentUserInfo] = createSignal<AccountInfo | null>(null)
  const [otherAccountInfos, setOtherAccountInfos] = createSignal<AccountInfo[]>([])

  async function refreshProfiles(s: OAuthSession, allDids: string[]) {
    const agent = new Agent(s)
    try {
      const res = await agent.getProfile({ actor: s.did })
      setCurrentUserInfo({ did: s.did, handle: res.data.handle, avatarUrl: res.data.avatar })
      void setLastHandle(res.data.handle).catch(() => {})
    } catch {
      setCurrentUserInfo({ did: s.did, handle: s.did })
    }
    const others = allDids.filter(d => d !== s.did)
    const results = await Promise.allSettled(
      others.map(async did => {
        const res = await agent.getProfile({ actor: did })
        return { did, handle: res.data.handle, avatarUrl: res.data.avatar } as AccountInfo
      })
    )
    setOtherAccountInfos(
      results.map((r, i) => r.status === 'fulfilled' ? r.value : { did: others[i], handle: others[i] })
    )
  }

  // 起動時のセッション復元。復元できたセッションを返す（null なら未ログイン）
  async function initialize(dids: string[]): Promise<OAuthSession | null> {
    setStoredDids(dids)
    const callbackSession = await checkOAuthCallback()
    if (callbackSession) {
      await addStoredDid(callbackSession.did)
      const newDids = [...new Set([...dids, callbackSession.did])]
      setStoredDids(newDids)
      setSession(callbackSession)
      setCurrentUserInfo({ did: callbackSession.did, handle: callbackSession.did })
      void setCurrentDid(callbackSession.did)
      void refreshProfiles(callbackSession, newDids)
      return callbackSession
    }
    let restored: OAuthSession | null = null
    if (dids.length > 0) {
      const current = await getCurrentDid()
      restored = await restoreSessionByDid(current && dids.includes(current) ? current : dids[0])
    }
    if (!restored) {
      restored = await restoreSession()
      if (restored) {
        await addStoredDid(restored.did)
        setStoredDids(prev => [...new Set([...prev, restored!.did])])
      }
    }
    if (restored) {
      setSession(restored)
      setCurrentUserInfo({ did: restored.did, handle: restored.did })
      void setCurrentDid(restored.did)
      // アクセストークンが切れているなら更新が要るのは確定なので、結果が出るまで待つ。先に投稿画面を
      // 出してから失効で引っ込めると、書きかけを持って行かれる。期限内なら従来どおり待たずに進む。
      if (await needsTokenRefresh(restored)) {
        await withTimeout(refreshProfiles(restored, storedDids()), STARTUP_REFRESH_TIMEOUT_MS)
      } else {
        void refreshProfiles(restored, storedDids())
      }
    }
    // 待っている間に失効していれば handleSessionDeleted がセッションを落としている
    return session()
  }

  async function loginWith(s: OAuthSession) {
    await addStoredDid(s.did)
    const newDids = [...new Set([...storedDids(), s.did])]
    setStoredDids(newDids)
    setSession(s)
    await setCurrentDid(s.did)
    await refreshProfiles(s, newDids)
  }

  async function switchTo(did: string) {
    const s = await restoreSessionByDid(did)
    if (s) {
      setCurrentUserInfo({ did, handle: did })
      setOtherAccountInfos([])
      setSession(s)
      await setCurrentDid(did)
      void refreshProfiles(s, storedDids())
    }
  }

  // ログアウト後にセッションが残っていれば別アカウントに切り替え済み、null なら全アカウント削除済み
  async function logout(): Promise<void> {
    const did = session()?.did
    if (!did) return
    try { await getOAuthClient().revoke(did) } catch {
      try { await getOAuthClient().revoke(did) } catch {}
    }
    await removeStoredDid(did)
    const remaining = storedDids().filter(d => d !== did)
    setStoredDids(remaining)
    if (remaining.length > 0) {
      const s = await restoreSessionByDid(remaining[0])
      if (s) {
        setCurrentUserInfo({ did: remaining[0], handle: remaining[0] })
        setOtherAccountInfos([])
        setSession(s)
        await setCurrentDid(remaining[0])
        void refreshProfiles(s, remaining)
        return
      }
    }
    await clearCurrentDid()
    setSession(null)
    setCurrentUserInfo(null)
    setOtherAccountInfos([])
  }

  // セッションが失効・取り消しでライブラリに破棄されたとき。使用中アカウントなら、投稿しようとして
  // 初めて失敗する前にログイン画面へ倒す。別アカウントなら一覧から取り除くだけ。
  async function handleSessionDeleted(did: string) {
    await removeStoredDid(did)
    setStoredDids(prev => prev.filter(d => d !== did))
    setOtherAccountInfos(prev => prev.filter(a => a.did !== did))
    if (session()?.did !== did) return
    await clearCurrentDid()
    setSession(null)
    setCurrentUserInfo(null)
    onSessionExpired?.()
  }

  onCleanup(onSessionDeleted(handleSessionDeleted))

  return {
    session,
    currentUserInfo,
    otherAccountInfos,
    initialize,
    loginWith,
    switchTo,
    logout,
  }
}
