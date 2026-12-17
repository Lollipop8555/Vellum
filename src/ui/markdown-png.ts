import { toBlob } from 'html-to-image'
import { katexEmbeddedFontCss } from './markdown-export'

/**
 * 浏览器画布的保守上限：不同内核的实际上限不一，按更严格的一档统一约束，
 * 宁可稍微降低清晰度，也不要生成空白图或在 Safari 上直接失败。
 */
const MAX_DIMENSION = 16_000
const MAX_AREA = 16_000_000
const TARGET_SCALE = 2
const MIN_SCALE = 0.01

export interface MarkdownPngResult {
  blob: Blob
  scale: number
  reduced: boolean
}

export async function renderMarkdownPng(
  node: HTMLElement,
  backgroundColor: string,
): Promise<MarkdownPngResult> {
  const width = Math.max(1, node.scrollWidth)
  const height = Math.max(1, node.scrollHeight)
  const fit = Math.min(
    TARGET_SCALE,
    MAX_DIMENSION / width,
    MAX_DIMENSION / height,
    Math.sqrt(MAX_AREA / (width * height)),
  )
  const scale = Math.max(MIN_SCALE, fit)
  const blob = await toBlob(node, {
    pixelRatio: scale,
    backgroundColor,
    cacheBust: true,
    fontEmbedCSS: katexEmbeddedFontCss(),
  })
  if (!blob) throw new Error('PNG export returned an empty image')
  return { blob, scale, reduced: scale < TARGET_SCALE - 0.01 }
}
