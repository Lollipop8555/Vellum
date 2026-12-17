import { t } from '../i18n'
import './chart-viewer-runtime'

const ICON_OUT =
  '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
  '<path d="M4 8h8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
const ICON_IN =
  '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
  '<path d="M4 8h8M8 4v8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
const ICON_FIT =
  '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
  '<path d="M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3" fill="none" stroke="currentColor" ' +
  'stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const ICON_FULL =
  '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
  '<path d="M6.2 3H3v3.2M9.8 3H13v3.2M6.2 13H3v-3.2M9.8 13H13v-3.2" fill="none" ' +
  'stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>'

/** 给已经 hydrate 的图表块加上统一的查看器外壳；幂等，可重复调用 */
export function enhanceChartBlocks(root: HTMLElement): void {
  const blocks = root.querySelectorAll<HTMLElement>(
    '.mermaid-block, .graphviz-block, .plantuml-block',
  )
  for (const block of blocks) {
    if (block.querySelector('.chart-viewer')) continue
    const chart = block.querySelector<HTMLElement>(':scope > svg, :scope > img')
    if (!chart) continue

    const viewer = document.createElement('div')
    viewer.className = 'chart-viewer'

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
    toolbar.append(out, scale, zoomIn, fit, full)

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
  }
}

type ChartViewerGlobal = {
  VellumChartViewer?: { init(root: HTMLElement): void }
}

export function initChartViewers(root: HTMLElement): void {
  ;(globalThis as ChartViewerGlobal).VellumChartViewer?.init(root)
}
