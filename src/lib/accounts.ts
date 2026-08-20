export interface AccountInfo {
  did: string
  handle: string
  avatarUrl?: string
}

export async function getStoredDids(): Promise<string[]> {
  const result = await browser.storage.sync.get('accounts')
  return (result.accounts as string[] | undefined) ?? []
}

export async function addStoredDid(did: string): Promise<void> {
  const dids = await getStoredDids()
  if (dids.includes(did)) return
  await browser.storage.sync.set({ accounts: [...dids, did] })
}

export async function removeStoredDid(did: string): Promise<void> {
  const dids = await getStoredDids()
  await browser.storage.sync.set({ accounts: dids.filter(d => d !== did) })
}

// 使用中アカウントは端末ごとの状態なので、アカウント一覧（sync）と違い local に置く。
const CURRENT_DID_KEY = 'currentDid'

export async function getCurrentDid(): Promise<string | null> {
  const result = await browser.storage.local.get(CURRENT_DID_KEY)
  return (result[CURRENT_DID_KEY] as string | undefined) ?? null
}

export async function setCurrentDid(did: string): Promise<void> {
  await browser.storage.local.set({ [CURRENT_DID_KEY]: did })
}

export async function clearCurrentDid(): Promise<void> {
  await browser.storage.local.remove(CURRENT_DID_KEY)
}
