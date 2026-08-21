import type { OAuthSession } from '@atproto/oauth-client-browser'
import { createSignal, onCleanup, onMount, Show } from 'solid-js'

import AuthModal from '../../components/AuthModal'
import CompleteScreen from '../../components/CompleteScreen'
import ComposeScreen from '../../components/ComposeScreen'
import LoadingScreen from '../../components/LoadingScreen'
import OfflineScreen from '../../components/OfflineScreen'
import { getLastHandle, getStoredDids } from '../../lib/accounts'
import { setLang } from '../../lib/i18n'
import { composeInitialText } from '../../lib/initialText'
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from '../../lib/settings'
import type { XDraft } from '../../lib/xpost'
import { createAccounts } from './createAccounts'

const MIN_LOADING_MS = import.meta.env.MODE === 'test' ? 0 : 500

type ModalState =
  | { kind: 'none' }
  | { kind: 'auth'; closeable: boolean }
  | { kind: 'complete'; url: string; countdown: boolean }

export default function App() {
  const [modal, setModal] = createSignal<ModalState>({ kind: 'none' })
  const [loading, setLoading] = createSignal(true)
  const [offline, setOffline] = createSignal(false)
  const [initialText, setInitialText] = createSignal('')
  // ツールバーからの新規シェア（pendingPage あり）か、リロード等の再マウントか。下書き復元の判定に使う。
  const [isNewShare, setIsNewShare] = createSignal(false)
  const [lastHandle, setLastHandle] = createSignal('')

  // 失効でログイン画面へ倒すとき。投稿完了画面の表示中は、その結果を隠さないよう割り込ませない。
  // 再ログイン後の ComposeScreen は再マウントなので、新規シェア扱いのままだと下書きを捨ててしまう。
  const accounts = createAccounts(() => {
    // 起動中の失効はまだ投稿画面を出していないので、ツールバーからの新規シェア扱いを保つ。
    if (!loading()) setIsNewShare(false)
    setModal(m => m.kind === 'complete' ? m : { kind: 'auth', closeable: false })
  })

  const [settings, setSettings] = createSignal<Settings>(DEFAULT_SETTINGS)
  const [pendingXDraft, setPendingXDraft] = createSignal<XDraft | null>(null)

  onMount(async () => {
    const startedAt = Date.now()
    let dids: string[] = []
    // オフライン時はセッション復元が失敗して null になるが、それを未ログインと区別する。
    // navigator.onLine === false（＝確実にオフライン）のときだけオフライン画面にし、
    // それ以外の復元失敗（失効など）は従来どおりログイン画面へ倒す。
    function fallback() {
      if (dids.length > 0 && navigator.onLine === false) setOffline(true)
      else setModal({ kind: 'auth', closeable: false })
    }

    try {
      const [stored, storedDids] = await Promise.all([
        browser.storage.session.get('pendingPage'),
        getStoredDids(),
        loadSettings().then(s => { setLang(s.uiLang); setSettings(s) }),
        getLastHandle().then(setLastHandle),
      ])
      dids = storedDids
      const page = stored.pendingPage as { url?: string; title?: string } | undefined
      setIsNewShare(!!page)
      if (page && !settings().startBlank) setInitialText(composeInitialText(page))
      if (page) await browser.storage.session.remove('pendingPage')

      const s = await accounts.initialize(dids)
      if (!s) fallback()
    } catch {
      fallback()
    } finally {
      const remaining = MIN_LOADING_MS - (Date.now() - startedAt)
      if (remaining > 0) await new Promise(r => setTimeout(r, remaining))
      setLoading(false)
    }
  })

  // オプション画面での設定変更（別ページからの storage.sync 書き込み）を、開いている此処へ追従させる。
  onMount(() => {
    const onChanged = (changes: Record<string, unknown>, area: string) => {
      if (area !== 'sync' || !changes.settings) return
      void loadSettings().then(s => { setLang(s.uiLang); setSettings(s) })
    }
    browser.storage.onChanged.addListener(onChanged)
    onCleanup(() => browser.storage.onChanged.removeListener(onChanged))
  })

  async function handleAuthSuccess(s: OAuthSession) {
    await accounts.loginWith(s)
    setModal({ kind: 'none' })
  }

  async function handleLogout() {
    await accounts.logout()
    if (!accounts.session()) setModal({ kind: 'auth', closeable: false })
  }

  function handlePost(url: string, xDraft: XDraft) {
    setPendingXDraft(xDraft)
    if ((!settings().xHidden && settings().xAutoOpen) || import.meta.env.VITE_FIXTURE_UPDATE === '1') {
      void browser.runtime.sendMessage({ type: 'openXCompose', xDraft, imageUrls: [] })
    }
    if (settings().autoClose === 'immediate') {
      window.close()
    } else {
      setModal({ kind: 'complete', url, countdown: settings().autoClose === 'countdown' })
    }
  }

  function handleOpenSettings() {
    void browser.runtime.openOptionsPage()
  }

  function handleOpenX() {
    const draft = pendingXDraft()
    if (draft) void browser.runtime.sendMessage({ type: 'openXCompose', xDraft: draft, imageUrls: [] })
  }

  const authModal = () => { const m = modal(); return m.kind === 'auth' ? m : undefined }
  const completeScreen = () => { const m = modal(); return m.kind === 'complete' ? m : undefined }

  return (
    <Show when={!loading()} fallback={<LoadingScreen />}>
      <Show when={offline()}>
        <OfflineScreen />
      </Show>
      <Show when={!offline()}>
        <Show when={completeScreen()}>
          {m => (
            <CompleteScreen
              url={m().url}
              countdown={m().countdown}
              xEnabled={!settings().xHidden}
              onOpenX={handleOpenX}
              onClose={() => window.close()}
            />
          )}
        </Show>
        <Show when={!completeScreen()}>
          <Show when={accounts.session() && accounts.currentUserInfo() && !authModal()}>
            <ComposeScreen
              session={accounts.session()!}
              currentUser={accounts.currentUserInfo()!}
              initialText={initialText()}
              isNewShare={isNewShare()}
              accounts={accounts.otherAccountInfos()}
              settings={settings()}
              onSettingsChange={patch => { setSettings(s => ({ ...s, ...patch })); void saveSettings(patch) }}
              onOpenSettings={handleOpenSettings}
              onPost={handlePost}
              onSwitchAccount={accounts.switchTo}
              onAddAccount={() => setModal({ kind: 'auth', closeable: true })}
              onLogout={handleLogout}
            />
          </Show>
          <Show when={authModal()}>
            {m => (
              <AuthModal
                closeable={m().closeable}
                initialHandle={lastHandle()}
                onSuccess={handleAuthSuccess}
                onClose={() => setModal({ kind: 'none' })}
              />
            )}
          </Show>
        </Show>
      </Show>
    </Show>
  )
}
