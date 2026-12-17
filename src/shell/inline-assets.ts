/**
 * 把 Markdown 中指向工作区资产的相对图片路径转成 data URL。
 *
 * 工作区是扁平节点表，`img/a.png` 没有真实目录可依，因此按文件名匹配资产；
 * 同名取第一个。外链、data URL、blob URL 保持原样，放在离线和单文件场景里
 * 由调用方决定是否提示。
 */
import { t } from '../i18n'
import type { NodeRecord } from '../types'
import * as store from './store'

const DEFAULT_MAX = 512 * 1024

export function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(blob)
  })
}

export async function inlineWorkspaceImages(
  root: HTMLElement,
  files: readonly NodeRecord[],
  options: {
    maxBytes?: number
    noteClass?: string
    tooBigMessage?: (name: string) => string
  } = {},
): Promise<void> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX
  const noteClass = options.noteClass ?? 'inline-image-note'
  const images = Array.from(root.querySelectorAll('img[src]'))

  for (const img of images) {
    const src = img.getAttribute('src') ?? ''
    if (!src || /^(data:|https?:|blob:|\/\/)/i.test(src)) continue

    let name = src.split(/[?#]/)[0]
    try {
      name = decodeURIComponent(name)
    } catch {
      /* 编码坏了就按原样比 */
    }
    name = name.split('/').pop() ?? ''

    const node = files.find(
      (item) =>
        item.kind === 'file' && item.asset && item.deletedAt === null && item.name === name,
    )
    if (!node || node.kind !== 'file') continue

    const content = await store.getContent(node.id)
    const blob = content?.blob ?? content?.originalBytes
    if (!blob) continue
    if (blob.size > maxBytes) {
      const note = document.createElement('span')
      note.className = noteClass
      note.textContent =
        options.tooBigMessage?.(name) ?? t('deck.imageTooBig', { name })
      img.replaceWith(note)
      continue
    }
    const dataUrl = await blobToDataUrl(blob)
    if (dataUrl) img.setAttribute('src', dataUrl)
  }
}
