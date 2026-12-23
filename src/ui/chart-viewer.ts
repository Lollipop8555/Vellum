import { t } from '../i18n'
import './chart-viewer-runtime'

const ICON_OUT =
  '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
  '<path d="M4 8h8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
const ICON_IN =
  '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
  '<path d="M4 8h8M8 4v8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
// 适应宽度：两侧边界线 + 水平双向箭头；和全屏的四个角区分开
const ICON_FIT =
  '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
  '<path d="M2.5 4.5v7M13.5 4.5v7M4.8 8h6.4M6.6 6 4.6 8l2 2M9.4 6l2 2-2 2" fill="none" ' +
  'stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const ICON_FULL =
  '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
  '<path d="M6.2 3H3v3.2M9.8 3H13v3.2M6.2 13H3v-3.2M9.8 13H13v-3.2" fill="none" ' +
  'stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const ICON_DOWNLOAD =
  '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
  '<path d="M8 2.5V10.2M5 7.4 8 10.4l3-3M3 13h10" fill="none" stroke="currentColor" ' +
  'stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>'

/**
 * 给已经 hydrate 的图表块加上统一的查看器外壳；幂等，可重复调用。
 * baseName 是当前文档名，用来给下载按钮的 SVG 起文件名。
 */
export function enhanceChartBlocks(root: HTMLElement, baseName?: string): void {
  const blocks = [
    ...root.querySelectorAll<HTMLElement>('.mermaid-block, .graphviz-block, .plantuml-block'),
  ]
  const pending = blocks.filter(
    (block) =>
      !block.querySelector('.chart-viewer') &&
      !!block.querySelector(':scope > svg, :scope > img'),
  )
  const stem = (baseName ?? '').replace(/\.[^./\\]+$/, '') || 'chart'
  pending.forEach((block, index) => {
    const chart = block.querySelector<HTMLElement>(':scope > svg, :scope > img')
    if (!chart) return

    const viewer = document.createElement('div')
    viewer.className = 'chart-viewer'
    viewer.dataset.chartFile = pending.length > 1 ? `${stem}-${index + 1}` : stem

    const toolbar = document.createElement('div')
    toolbar.className = 'chart-toolbar'

    const button = (action: string, title: string, icon: string): HTMLButtonElement => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'chart-btn'
      btn.dataset.chartAction = action
      btn.title = title
      btn.setAttribute('aria-label', title)
      btn.innerHTML = icon
      return btn
    }

    const out = button('out', t('chart.zoomOut'), ICON_OUT)
    const scale = document.createElement('span')
    scale.className = 'chart-scale'
    scale.dataset.chartScale = ''
    scale.textContent = '100%'
    const zoomIn = button('in', t('chart.zoomIn'), ICON_IN)
    const fit = button('fit', t('chart.fit'), ICON_FIT)
    const full = button('fullscreen', t('chart.fullscreen'), ICON_FULL)
    full.setAttribute('aria-pressed', 'false')
    const sep = document.createElement('span')
    sep.className = 'chart-tool-sep'
    const download = button('download', t('chart.downloadSvg'), ICON_DOWNLOAD)
    toolbar.append(out, scale, zoomIn, fit, full, sep, download)

    const viewport = document.createElement('div')
    viewport.className = 'chart-viewport'
    const canvas = document.createElement('div')
    canvas.className = 'chart-canvas'
    const stage = document.createElement('div')
    stage.className = 'chart-stage'
    stage.appendChild(chart)
    canvas.appendChild(stage)
    viewport.appendChild(canvas)
    viewer.append(toolbar, viewport)
    block.replaceChildren(viewer)
    block.classList.add('has-chart-viewer')
  })
}

type ChartViewerGlobal = {
  VellumChartViewer?: { init(root: HTMLElement): void }
}

export function initChartViewers(root: HTMLElement): void {
  ;(globalThis as ChartViewerGlobal).VellumChartViewer?.init(root)
}
