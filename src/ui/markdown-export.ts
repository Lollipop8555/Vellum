import baseCss from './styles.css?inline'
import katexRawCss from '../../vendor/katex/dist/katex.min.css?raw'
import chartViewerScript from './chart-viewer-runtime.ts?raw'
import { getLang } from '../i18n'

const KATEX_FONT_MODULES = import.meta.glob(
  '../../vendor/katex/dist/fonts/*.woff2',
  { eager: true, query: '?inline', import: 'default' },
) as Record<string, string>

let embeddedFontsCache: string | null = null

/**
 * KaTeX 的 @font-face 数据 URL 版本。
 * 单文件 HTML 与 PNG 截图都需要不依赖外部字体的同一份声明。
 */
export function katexEmbeddedFontCss(): string {
  if (embeddedFontsCache !== null) return embeddedFontsCache
  if (!katexRawCss) return (embeddedFontsCache = '')
  const faces = katexRawCss.match(/@font-face\{[^}]*\}/g) ?? []
  embeddedFontsCache = faces
    .map((face) => {
      const file = /url\(fonts\/([^)]+\.woff2)\)/.exec(face)?.[1]
      if (!file) return ''
      const entry = Object.entries(KATEX_FONT_MODULES).find(([path]) => path.endsWith(`/${file}`))
      if (!entry) return ''
      return face.replace(/src:[^}]*/, `src:url("${entry[1]}") format("woff2")`)
    })
    .filter(Boolean)
    .join('')
  return embeddedFontsCache
}

function katexCss(): string {
  if (!katexRawCss) return ''
  const rest = katexRawCss.replace(/@font-face\{[^}]*\}/g, '')
  return `${katexEmbeddedFontCss()}${rest}`
}

const DOCUMENT_CSS = `
html,
body {
  height: auto;
  min-height: 100%;
  overflow: auto;
  display: block;
}

body {
  margin: 0;
  background: var(--c-canvas);
  color: var(--c-text);
  font-family: var(--ui-font);
  -webkit-font-smoothing: antialiased;
}

.md-export-shell {
  width: 100%;
  max-width: 920px;
  margin: 0 auto;
  padding: 48px 28px 72px;
}

.md-export-body.markdown-body {
  flex: none;
  height: auto;
  overflow: visible;
  padding: 0;
  font-size: 15px;
  line-height: 1.8;
  scrollbar-gutter: auto;
}

.inline-image-note {
  display: inline-block;
  padding: 2px 6px;
  border: 1px solid var(--c-border-soft);
  border-radius: 4px;
  color: var(--c-danger);
  font-size: 12px;
}

@media print {
  html,
  body {
    height: auto;
    overflow: visible;
    background: #fff;
    color: #111;
  }

  .md-export-shell {
    max-width: none;
    padding: 0;
  }

  .md-export-body.markdown-body {
    color: #111;
  }
}
`

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export interface MarkdownExportOptions {
  title: string
  /** 已由 renderMarkdown 生成、图表 hydrate 并内联资源后的正文 HTML */
  bodyHtml: string
  theme: 'dark' | 'light'
}

/** 生成一份可离线双击打开的自包含 HTML 文档 */
export function renderMarkdownHtml(opts: MarkdownExportOptions): string {
  const title = escapeHtml(opts.title)
  const lang = getLang() === 'en' ? 'en' : 'zh-CN'
  const css = `${baseCss}\n${katexCss()}\n${DOCUMENT_CSS}`

  return [
    '<!doctype html>',
    `<html lang="${lang}" data-theme="${opts.theme}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob: https: http:; style-src \'unsafe-inline\'; font-src data:; script-src \'unsafe-inline\'">',
    `<title>${title}</title>`,
    `<style>${css}</style>`,
    '</head>',
    '<body>',
    '<main class="md-export-shell">',
    `<article class="markdown-body md-export-body">${opts.bodyHtml}</article>`,
    '</main>',
    `<script>${chartViewerScript}</script>`,
    '<script>globalThis.VellumChartViewer && globalThis.VellumChartViewer.init(document)</script>',
    '</body>',
    '</html>',
  ].join('\n')
}
