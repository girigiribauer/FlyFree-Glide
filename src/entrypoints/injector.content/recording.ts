import { X_SEL } from '../../lib/xDom'

// Recording mode: npm run test:e2e:record でビルドしたときのみ有効

function isRecording(): boolean {
  return import.meta.env.VITE_FIXTURE_UPDATE === '1'
}

function findContainer(): Element | null {
  const textarea = document.querySelector(`${X_SEL.modal} ${X_SEL.tweetTextarea}`) ??
    document.querySelector(X_SEL.tweetTextarea)
  if (!textarea) return null
  let el: Element = textarea
  while (el.parentElement && el.parentElement !== document.body) {
    el = el.parentElement
    if (el.querySelector(`${X_SEL.fileInput}, ${X_SEL.fileInputFallback}`)) return el
  }
  return el
}

function captureHtml(container: Element): string {
  const clone = container.cloneNode(true) as Element
  clone.querySelectorAll('style, script, link[rel=stylesheet]').forEach(n => n.remove())
  clone.querySelectorAll('[style]').forEach(n => n.removeAttribute('style'))
  return clone.outerHTML
}

// ALT 編集画面は aria-modal でも sheetDialog でもなく、固定セレクタに当たらない場所に
// ルート遷移で出る。altTextInput（textarea）本体を起点に親をたどり、保存ボタン
// (endEditingButton) を含む塊＝編集画面のルートを掴んで採取する。
function captureAltEditorFrom(input: Element): string {
  let el: Element = input
  for (let i = 0; i < 12; i++) {
    const p = el.parentElement
    if (!p || p === document.body) break
    el = p
    if (el.querySelector('[data-testid="endEditingButton"]')) break
  }
  return captureHtml(el)
}

// 記録モードで「ALT を手で入力・保存」する余地を残すための待機 UI。
// ボタンが押される（または 5 分でタイムアウト）まで解決しない。
function waitForManualAltDone(showBanner: (msg: string) => void): Promise<void> {
  return new Promise(resolve => {
    const panel = document.createElement('div')
    Object.assign(panel.style, {
      position: 'fixed', bottom: '16px', left: '50%', transform: 'translateX(-50%)',
      background: 'rgba(29,29,29,0.6)', color: '#fff', padding: '12px 16px',
      borderRadius: '8px', fontSize: '14px', zIndex: '99999',
      boxShadow: '0 4px 12px rgba(0,0,0,0.3)', display: 'flex',
      gap: '12px', alignItems: 'center', maxWidth: '480px',
      backdropFilter: 'blur(2px)',
    })
    const label = document.createElement('span')
    label.textContent = '記録モード: ALT を入力したら「記録を保存」（編集画面は自動で撮ります）→'
    const btn = document.createElement('button')
    btn.textContent = '記録を保存'
    Object.assign(btn.style, {
      background: '#1d9bf0', color: '#fff', border: 'none',
      borderRadius: '9999px', padding: '8px 16px', cursor: 'pointer',
      fontSize: '14px', fontWeight: 'bold', whiteSpace: 'nowrap',
    })
    let done = false
    const finishUp = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      panel.remove()
      resolve()
    }
    btn.addEventListener('click', finishUp)
    panel.append(label, btn)
    document.body.appendChild(panel)
    const timer = setTimeout(() => {
      showBanner('ALT 操作の待機がタイムアウトしました。現時点の状態で記録します。')
      finishUp()
    }, 5 * 60_000)
  })
}

type MutationEntry = {
  type: string
  target: string
  oldValue?: string
  newValue?: string
  attributeName?: string
  addedCount: number
  removedCount: number
}

function startObserver(container: Element): { stop: () => MutationEntry[] } {
  const entries: MutationEntry[] = []
  const obs = new MutationObserver(records => {
    for (const r of records) {
      const testid = (r.target as HTMLElement).dataset?.testid
      entries.push({
        type: r.type,
        target: testid ? `[data-testid="${testid}"]` : r.target.nodeName,
        oldValue: r.oldValue?.slice(0, 300),
        newValue:
          r.type === 'characterData'
            ? r.target.textContent?.slice(0, 300)
            : r.type === 'attributes'
            ? (r.target as Element).getAttribute(r.attributeName!) ?? undefined
            : undefined,
        attributeName: r.attributeName ?? undefined,
        addedCount: r.addedNodes.length,
        removedCount: r.removedNodes.length,
      })
    }
  })
  obs.observe(container, {
    childList: true, subtree: true,
    characterData: true, characterDataOldValue: true,
    attributes: true, attributeOldValue: true,
  })
  return { stop: () => { obs.disconnect(); return entries } }
}

function waitForTextarea(timeout = 10000): Promise<Element | null> {
  const pick = () =>
    document.querySelector(`${X_SEL.modal} ${X_SEL.tweetTextarea}`) ??
    document.querySelector(X_SEL.tweetTextarea)
  const existing = pick()
  if (existing) return Promise.resolve(existing)
  return new Promise(resolve => {
    const obs = new MutationObserver(() => {
      const el = pick()
      if (el) { obs.disconnect(); clearTimeout(timer); resolve(el) }
    })
    obs.observe(document.body, { childList: true, subtree: true })
    const timer = setTimeout(() => { obs.disconnect(); resolve(null) }, timeout)
  })
}

function save(data: object, showBanner: (msg: string) => void): Promise<void> {
  // Fetch must run in ISOLATED world to bypass x.com CSP.
  // Post to recording-relay.content.ts and wait for the result.
  window.postMessage({ type: 'flyfree:save-recording', data }, '*')
  return new Promise(resolve => {
    const handler = (e: MessageEvent) => {
      if (e.data?.type !== 'flyfree:recording-result') return
      window.removeEventListener('message', handler)
      clearTimeout(timer)
      if (e.data.ok) showBanner('✓ x-composer.recording.json を保存しました')
      else showBanner('記録サーバーへの保存に失敗しました。npm run test:e2e:record が起動していますか？')
      resolve()
    }
    window.addEventListener('message', handler)
    const timer = setTimeout(() => {
      window.removeEventListener('message', handler)
      showBanner('記録サーバーへの保存がタイムアウトしました')
      resolve()
    }, 10_000)
  })
}

export interface RecordingSession {
  checkpoint(): void
  finish(opts?: { captureAlt?: boolean }): Promise<void>
}

export async function startRecordingSession(
  showBanner: (message: string) => void,
): Promise<RecordingSession | null> {
  if (!isRecording()) return null

  await waitForTextarea()
  const container = findContainer()
  if (!container) return null

  const initial = captureHtml(container)
  const obs = startObserver(container)
  let afterText: string | null = null
  let textMutations: MutationEntry[] | null = null
  let obs2: ReturnType<typeof startObserver> | null = null

  return {
    checkpoint() {
      afterText = captureHtml(container)
      textMutations = obs.stop()
      obs2 = startObserver(container)
    },
    async finish(opts) {
      const afterImage = captureHtml(container)
      const imageMutations = obs2?.stop() ?? null

      // ALT フェーズ：body 全体を観測し、ユーザーが手で ALT を開く→入力→保存する
      // 一連の DOM 変化を採取する。専用 UI かインライン入力かはここで判明する。
      let afterAlt: string | null = null
      let altMutations: MutationEntry[] | null = null
      if (opts?.captureAlt) {
        const altObs = startObserver(document.body)
        // 「記録を保存」を押す瞬間に編集画面に居るとは限らない（戻ってから押す等）。
        // 押すタイミングに依存せず、altTextInput が出ている間は撮り続けて最新（=入力済み）
        // の編集画面スナップショットを保持する。
        const poll = setInterval(() => {
          const input = document.querySelector('[data-testid="altTextInput"]')
          if (input) afterAlt = captureAltEditorFrom(input)
        }, 500)
        await waitForManualAltDone(showBanner)
        clearInterval(poll)
        altMutations = altObs.stop()
        // 一度も編集画面を捕まえられなかった場合の保険として body 全体を残す。
        if (!afterAlt) afterAlt = '<!-- editor never captured -->\n' + captureHtml(document.body)
      }

      // ALT を開くボタンはサムネ描画後に出るため、compose ボックスを後追いで再採取する。
      // ダイアログを開いたまま保存すれば、背後に残るこのボックスに開閉ボタンが含まれる。
      const afterAltCompose = captureHtml(container)

      await save(
        {
          recorded_at: new Date().toISOString(),
          initial,
          after_text_injection: afterText,
          after_image_injection: afterImage,
          after_alt_injection: afterAlt,
          after_alt_compose: afterAltCompose,
          text_mutations: textMutations,
          image_mutations: imageMutations,
          alt_mutations: altMutations,
        },
        showBanner,
      )
    },
  }
}
