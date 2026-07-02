import { X_SEL } from '../../lib/xDom'
import type { XDraft } from '../../lib/xpost'
import { startRecordingSession } from './recording'

function waitForElement(selector: string, timeout = 5000): Promise<Element> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(selector)
    if (existing) { resolve(existing); return }
    const observer = new MutationObserver(() => {
      const el = document.querySelector(selector)
      if (el) { observer.disconnect(); clearTimeout(timer); resolve(el) }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    const timer = setTimeout(() => { observer.disconnect(); reject(new Error(`Timeout: ${selector}`)) }, timeout)
  })
}

// 同じセレクタの要素が別ノードに差し替わる（再マウントされる）まで待つ。
// ALT カルーセルのスライド切替で altTextInput が unmount→remount するのを掴むため。
function waitForReplaced(selector: string, oldNode: Element | null, timeout = 5000): Promise<Element> {
  return new Promise((resolve, reject) => {
    const pick = () => document.querySelector(selector)
    const current = pick()
    if (current && current !== oldNode) { resolve(current); return }
    const observer = new MutationObserver(() => {
      const el = pick()
      if (el && el !== oldNode) { observer.disconnect(); clearTimeout(timer); resolve(el) }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    const timer = setTimeout(() => { observer.disconnect(); reject(new Error(`Timeout(replace): ${selector}`)) }, timeout)
  })
}

// 素の textarea（X の alt 欄）は synthetic paste を受け付けない。React 制御下の
// textarea に値を入れる定番手法：ネイティブ setter で value を入れて input を発火させる。
function setReactValue(el: HTMLTextAreaElement, value: string): void {
  el.focus()
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  setter?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

function dispatchPaste(el: HTMLElement, text: string): void {
  el.focus()
  const dt = new DataTransfer()
  dt.setData('text/plain', text)
  const event = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
  try {
    // Firefox ignores clipboardData in the ClipboardEvent constructor; defining it
    // as an own property makes our DataTransfer visible to React in both browsers.
    Object.defineProperty(event, 'clipboardData', { get: () => dt })
  } catch {
    // defineProperty succeeds in both browsers in practice
  }
  el.dispatchEvent(event)
}

function showBanner(message: string): void {
  const banner = document.createElement('div')
  banner.textContent = message
  Object.assign(banner.style, {
    position: 'fixed', top: '16px', left: '50%', transform: 'translateX(-50%)',
    background: '#1d1d1d', color: '#fff', padding: '12px 20px',
    borderRadius: '8px', fontSize: '14px', zIndex: '99999',
    boxShadow: '0 4px 12px rgba(0,0,0,0.3)', maxWidth: '400px', textAlign: 'center',
  })
  document.body.appendChild(banner)
  setTimeout(() => banner.remove(), 6000)
}

function isLoginPage(): boolean {
  return location.pathname.includes('/login') ||
    location.pathname.includes('/onboarding') ||
    location.search.includes('redirect_after_login')
}

async function injectText(text: string): Promise<void> {
  await waitForElement(X_SEL.tweetTextarea, 10000)
  const textarea = (
    document.querySelector(`${X_SEL.modal} ${X_SEL.tweetTextarea}`) ??
    document.querySelector(X_SEL.tweetTextarea)
  ) as HTMLElement
  dispatchPaste(textarea, text)
}

async function injectImages(images: XDraft['images']): Promise<void> {
  await waitForElement(X_SEL.fileInput, 10000).catch(
    () => waitForElement(X_SEL.fileInputFallback, 10000),
  )
  const input = (
    document.querySelector(`${X_SEL.modal} ${X_SEL.fileInput}`) ??
    document.querySelector(`${X_SEL.modal} ${X_SEL.fileInputFallback}`) ??
    document.querySelector(X_SEL.fileInput) ??
    document.querySelector(X_SEL.fileInputFallback)
  ) as HTMLInputElement

  const files = images.map(({ data, mimeType, name }) => {
    const binary = atob(data)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return new File([bytes.buffer as ArrayBuffer], name, { type: mimeType })
  })

  const dt = new DataTransfer()
  files.forEach(f => dt.items.add(f))
  Object.defineProperty(input, 'files', { value: dt.files, writable: true, configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

// ALT 編集画面のルート。compose のカルーセルにも ScrollSnap-next があり、編集中も
// compose が DOM に残るため、editor 内に限定して要素を探す必要がある。
// altTextInput から上にたどり endEditingButton を含む祖先＝editor とみなす。
function altEditorRoot(): ParentNode {
  const input = document.querySelector(X_SEL.altTextInput)
  if (!input) return document
  let el: Element = input
  for (let i = 0; i < 15; i++) {
    const p = el.parentElement
    if (!p) break
    el = p
    if (el.querySelector(X_SEL.endEditingButton)) return el
  }
  return document
}

// editor ヘッダーは [app-bar-back, Previous image, Next image, Save] の順。Next image には
// testid が無く aria-label は言語依存なので、testid を持つ Save(endEditingButton) の直前の
// ボタン＝Next image として言語非依存に特定する。X がこの並びを変えたらここを直す。
function altNextImageButton(): HTMLElement | null {
  const root = altEditorRoot()
  const save = root.querySelector(X_SEL.endEditingButton)
  const back = root.querySelector(X_SEL.appBarBack)
  if (!save || !back) return null
  let header: Element | null = save.parentElement
  while (header && !header.contains(back)) header = header.parentElement
  if (!header) return null
  const buttons: Element[] = [...header.querySelectorAll('button')]
  const i = buttons.indexOf(save)
  const candidate = i > 0 ? buttons[i - 1] : null
  return candidate && candidate !== back ? (candidate as HTMLElement) : null
}

async function injectAlts(images: XDraft['images']): Promise<void> {
  if (!images.some(img => (img.alt ?? '').trim() !== '')) return

  // ALT 編集画面を開く（altTextWrapper は SPA ルート遷移で ALT タブに直行）
  const opener = await waitForElement(X_SEL.altTextWrapper, 10000) as HTMLElement
  opener.click()
  await waitForElement(X_SEL.altTextInput, 10000)

  for (let i = 0; i < images.length; i++) {
    if (i > 0) {
      // カルーセルを次の画像へ。altTextInput が再マウントされるのを待ってから入力
      const prev = document.querySelector(X_SEL.altTextInput)
      const next = altNextImageButton()
      if (!next) break
      next.click()
      await waitForReplaced(X_SEL.altTextInput, prev, 5000)
    }
    const alt = images[i].alt ?? ''
    if (alt.trim() !== '') {
      const input = document.querySelector(X_SEL.altTextInput) as HTMLTextAreaElement | null
      if (input) setReactValue(input, alt)
    }
  }

  // 保存（1回で全画像コミット）→ compose へ戻る
  ;(altEditorRoot().querySelector(X_SEL.endEditingButton) as HTMLElement | null)?.click()
  const back = await waitForElement(X_SEL.appBarBack, 5000).catch(() => null)
  ;(back as HTMLElement | null)?.click()
}

export default defineContentScript({
  matches: ['https://x.com/*', 'https://twitter.com/*'],
  world: 'MAIN',
  main() {
    window.addEventListener('message', async (e) => {
      if (e.source !== window || e.data?.type !== 'flyfree:inject') return
      const draft = e.data.draft as XDraft

      if (isLoginPage()) {
        showBanner('X にログインしていないため、自動入力できませんでした。ログイン後に再度お試しください。')
        return
      }

      const session = await startRecordingSession(showBanner)

      let textFailed = false
      try {
        await injectText(draft.text)
      } catch {
        textFailed = true
      }

      session?.checkpoint()

      let imagesFailed = false
      try {
        if (draft.images.length > 0) await injectImages(draft.images)
      } catch {
        imagesFailed = true
      }

      // 本番（記録モード以外）では alt も自動注入する
      let altFailed = false
      if (!session && !imagesFailed && draft.images.length > 0) {
        try {
          await injectAlts(draft.images)
        } catch {
          altFailed = true
        }
      }

      await session?.finish({ captureAlt: draft.images.length > 0 })

      if (textFailed && imagesFailed) {
        showBanner('X へのテキスト・画像の自動入力に失敗しました。手動で入力してください。')
      } else if (textFailed) {
        showBanner('X へのテキストの自動入力に失敗しました。手動で入力してください。')
      } else if (imagesFailed) {
        showBanner('X への画像の自動入力に失敗しました。手動でアップロードしてください。')
      } else if (altFailed) {
        showBanner('X への代替テキストの自動入力に失敗しました。手動で入力してください。')
      }
    })
    document.documentElement.setAttribute('data-flyfree-ready', '1')
  },
})
