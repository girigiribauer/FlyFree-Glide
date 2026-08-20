import { uint8ToBase64 } from './xpost'

const KEY = 'draft'

// storage.local は Chrome で約10MB。base64 で約1.33倍に膨らむため、生バイト合計の上限を保守的に置く。
// 超えたら画像は永続化せず imagesTruncated を立てる（テキスト/チップは常に保存し、UI で注意喚起する）。
const IMAGE_BUDGET_BYTES = 5_000_000

export interface DraftImage {
  data: string // base64
  mimeType: string
  name: string
  alt: string
}

export interface StoredDraft {
  text: string
  langId: string
  reactionId: string
  labelId: string
  images: DraftImage[]
}

export interface DraftInput {
  text: string
  langId: string
  reactionId: string
  labelId: string
  images: { file: File; alt: string }[]
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

export function isDraftEmpty(input: DraftInput): boolean {
  return input.text.trim() === '' && input.images.length === 0
}

// 現在の画像が予算内に収まるか。UI が「再読み込みで消えることがある」注意を出す判断に使う。
export function imagesFitBudget(files: { file: File }[]): boolean {
  return files.reduce((sum, e) => sum + e.file.size, 0) <= IMAGE_BUDGET_BYTES
}

// storage への書き込みは容量超過などで失敗しうる（上限はブラウザによって異なる）。
// 保存できたかどうかを返し、失敗を UI 側で伝えられるようにする。
export async function saveDraft(input: DraftInput): Promise<boolean> {
  try {
    const withinBudget = imagesFitBudget(input.images)
    const images: DraftImage[] = withinBudget
      ? await Promise.all(
        input.images.map(async e => ({
          data: uint8ToBase64(new Uint8Array(await e.file.arrayBuffer())),
          mimeType: e.file.type,
          name: e.file.name,
          alt: e.alt,
        })),
      )
      : []
    const draft: StoredDraft = {
      text: input.text,
      langId: input.langId,
      reactionId: input.reactionId,
      labelId: input.labelId,
      images,
    }
    await browser.storage.local.set({ [KEY]: draft })
    return true
  } catch {
    return false
  }
}

export async function loadDraft(): Promise<StoredDraft | null> {
  try {
    const r = await browser.storage.local.get(KEY)
    return (r[KEY] as StoredDraft | undefined) ?? null
  } catch {
    return null
  }
}

export function draftToFiles(draft: StoredDraft): { file: File; alt: string }[] {
  return draft.images.map(img => ({
    file: new File([base64ToArrayBuffer(img.data)], img.name, { type: img.mimeType }),
    alt: img.alt,
  }))
}

export async function clearDraft(): Promise<void> {
  try {
    await browser.storage.local.remove(KEY)
  } catch {}
}
