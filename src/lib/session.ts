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

export async function restoreSessionByDid(did: string): Promise<OAuthSession | null> {
  try {
    // refresh=false で保存済みトークンを即返す。失効チェーン（DID/メタデータ再解決＋トークン更新の
    // 直列7リクエスト, ~2.7s）をクリティカルパスから外し、更新は初回 API 呼び出し時に自動で走らせる。
    return await getOAuthClient().restore(did, false)
  } catch {
    return null
  }
}
