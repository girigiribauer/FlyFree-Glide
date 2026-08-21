import type { OAuthSession } from '@atproto/oauth-client-browser'

import { getOAuthClient, OAUTH_CALLBACK_URL } from './client'
import { extractCallbackParams } from './oauth'

const CALLBACK_URL_PATTERN = `${OAUTH_CALLBACK_URL}*`

export async function checkOAuthCallback(): Promise<OAuthSession | null> {
  const tabs = await browser.tabs.query({ url: CALLBACK_URL_PATTERN })
  for (const tab of tabs) {
    if (!tab.url) continue
    const url = new URL(tab.url)
    const p = extractCallbackParams(url)
    if (!p) continue
    const client = getOAuthClient()
    const { session } = await client.initCallback(p, OAUTH_CALLBACK_URL)
    const callbackTabs = await browser.tabs.query({ url: CALLBACK_URL_PATTERN })
    await Promise.all(callbackTabs.filter(t => t.id != null).map(t => browser.tabs.remove(t.id!)))
    return session
  }
  return null
}

export async function restoreSession(): Promise<OAuthSession | null> {
  try {
    // restoreSessionByDid と同じく stale 許容。既定の 'auto' だと失効チェーンが起動時に走る。
    const result = await getOAuthClient().initRestore(false)
    return result?.session ?? null
  } catch {
    return null
  }
}

// ライブラリは期限の 10 秒前＋最大 30 秒のゆらぎで更新に踏み切る（session-getter の isStale）。
// その最大値に合わせておかないと、「まだ切れていない」と判断した直後に更新が走る隙間ができる。
const REFRESH_LEEWAY_MS = 40_000

// 次の API 呼び出しでトークン更新が走るかどうか。期限は手元の tokenSet にあるので通信しない
// （refresh=false は保存値をそのまま読む指定）。
export async function needsTokenRefresh(session: OAuthSession): Promise<boolean> {
  try {
    const { expiresAt } = await session.getTokenInfo(false)
    if (!expiresAt) return false
    return expiresAt.getTime() < Date.now() + REFRESH_LEEWAY_MS
  } catch {
    return false
  }
}

export async function restoreSessionByDid(did: string): Promise<OAuthSession | null> {
  try {
    // refresh=false で保存済みトークンを即返す。失効チェーン（DID/メタデータ再解決＋トークン更新の
    // 直列7リクエスト, ~2.7s）をクリティカルパスから外し、更新は初回 API 呼び出し時に自動で走らせる。
    return await getOAuthClient().restore(did, false)
  } catch {
    return null
  }
}
