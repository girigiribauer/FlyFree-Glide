import { beforeEach, describe, expect, test, vi } from 'vitest'

type ContentScript = { main: () => Promise<void> }

async function loadContentScript(): Promise<ContentScript> {
  vi.stubGlobal('defineContentScript', (config: ContentScript) => config)
  vi.resetModules()
  const mod = await import('./index')
  return mod.default as unknown as ContentScript
}

const sendMessage = () => browser.runtime.sendMessage as ReturnType<typeof vi.fn>

describe('content script', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    document.documentElement.removeAttribute('data-flyfree-ready')
  })

  test('draft が取れたら injector へ flyfree:inject を postMessage する', async () => {
    document.documentElement.setAttribute('data-flyfree-ready', '1')
    const draft = { text: 'hello', images: [] }
    sendMessage().mockResolvedValueOnce({ draft })
    const postMessage = vi.spyOn(window, 'postMessage').mockImplementation(() => {})

    const cs = await loadContentScript()
    await cs.main()

    expect(postMessage).toHaveBeenCalledWith({ type: 'flyfree:inject', draft }, 'https://x.com')
  })

  test('draft がないときは postMessage しない', async () => {
    document.documentElement.setAttribute('data-flyfree-ready', '1')
    sendMessage().mockResolvedValueOnce({ draft: null })
    const postMessage = vi.spyOn(window, 'postMessage').mockImplementation(() => {})

    const cs = await loadContentScript()
    await cs.main()

    expect(postMessage).not.toHaveBeenCalled()
  })

  test('injector が ready になるまで postMessage を待つ', async () => {
    const draft = { text: 'hello', images: [] }
    sendMessage().mockResolvedValueOnce({ draft })
    const postMessage = vi.spyOn(window, 'postMessage').mockImplementation(() => {})

    const cs = await loadContentScript()
    const running = cs.main()

    await vi.waitFor(() => expect(sendMessage()).toHaveBeenCalledWith({ type: 'getXDraft' }))
    expect(postMessage).not.toHaveBeenCalled()

    document.documentElement.setAttribute('data-flyfree-ready', '1')
    await running

    expect(postMessage).toHaveBeenCalledWith({ type: 'flyfree:inject', draft }, 'https://x.com')
  })
})
