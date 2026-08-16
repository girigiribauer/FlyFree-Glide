import { createSignal, onCleanup } from 'solid-js'

import { MAX_POST_IMAGES } from '../lib/constants'

export interface ImageEntry {
  file: File
  previewUrl: string
  alt: string
}

export function useImageEntries() {
  const [imageEntries, setImageEntries] = createSignal<ImageEntry[]>([])

  onCleanup(() => imageEntries().forEach(e => URL.revokeObjectURL(e.previewUrl)))

  function addFiles(files: File[]) {
    const imageFiles = files.filter(f => f.type.startsWith('image/'))
    if (imageFiles.length === 0) return
    setImageEntries(prev => {
      const newEntries = imageFiles
        .slice(0, MAX_POST_IMAGES - prev.length)
        .map(f => ({ file: f, previewUrl: URL.createObjectURL(f), alt: '' }))
      return [...prev, ...newEntries]
    })
  }

  function removeImage(index: number) {
    URL.revokeObjectURL(imageEntries()[index].previewUrl)
    setImageEntries(prev => prev.filter((_, i) => i !== index))
  }

  function setAlt(index: number, alt: string) {
    setImageEntries(prev => prev.map((e, i) => (i === index ? { ...e, alt } : e)))
  }

  function clearEntries() {
    imageEntries().forEach(e => URL.revokeObjectURL(e.previewUrl))
    setImageEntries([])
  }

  // 永続化した下書きからの復元用。既存を破棄し、alt 付きで丸ごと差し替える。
  function hydrate(entries: { file: File; alt: string }[]) {
    setImageEntries(prev => {
      prev.forEach(e => URL.revokeObjectURL(e.previewUrl))
      return entries.map(e => ({ file: e.file, previewUrl: URL.createObjectURL(e.file), alt: e.alt }))
    })
  }

  return { imageEntries, addFiles, removeImage, setAlt, clearEntries, hydrate }
}
