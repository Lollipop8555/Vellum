/**
 * Mermaid gitGraph 分支标签扩展。
 *
 * Mermaid 原生只支持提交级 tag，分支级只有名称与排序。这里读取 gitGraph
 * frontmatter 中的 `branchTags` 字典，在图表渲染完成后把 tag 绘制到对应
 * 分支名下方，并同步扩展 SVG 的 viewBox，保证缩放与全屏查看不裁切。
 */

const SVG_NS = 'http://www.w3.org/2000/svg'
const XHTML_NS = 'http://www.w3.org/1999/xhtml'
const GIT_GRAPH_HEADER_RE = /^gitGraph(?:\s+(?:LR|TB|BT))?\s*:?\s*$/i
const BRANCH_TAGS_KEY_RE = /^\s*branchTags\s*:\s*(?:#.*)?$/

const TAG_HEIGHT = 18
const TAG_PADDING_X = 7
const TAG_GAP = 4
const TAG_TOP_GAP = 4
const TAG_FONT_SIZE = 11
const TAG_MAX_ROW_WIDTH = 260
const VIEW_BOX_PADDING = 8
const DEFAULT_AVAILABLE_HEIGHT = 62

interface Bounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

interface ViewBox {
  x: number
  y: number
  width: number
  height: number
}

interface BranchLabelInfo {
  name: string
  bounds: Bounds
  color: string
}

interface TagLayout {
  group: SVGGElement
  width: number
}

interface TagRow {
  layouts: TagLayout[]
  width: number
}

/**
 * 解析 gitGraph frontmatter 中的 branchTags 字典。
 *
 * 支持的 YAML 子集：
 *   branchTags:
 *     feature: [新功能, 待评审]
 *     main: 主干
 *     topic:
 *       - 文档补充
 *       - 单元测试
 *
 * 非 gitGraph 图表返回 null；gitGraph 未声明 branchTags 时返回空 Map。
 */
export function parseGitGraphBranchTags(source: string): Map<string, string[]> | null {
  const lines = source.split(/\r?\n/)
  const frontMatter = readFrontMatter(lines)
  if (!frontMatter) return null

  const headerIndex = findGitGraphHeaderIndex(lines, frontMatter.bodyStart)
  if (headerIndex < 0) return null

  return parseBranchTags(frontMatter.lines)
}

/**
 * 将分支标签绘制到 Mermaid 生成的 gitGraph SVG 中。
 *
 * LR 布局把 tag 横向排列在分支名下方，不改变分支名和图表连线位置；
 * 分支竖直间距不足以容纳 tag、或 TB/BT 布局、或关闭分支名显示时，
 * 在图表下方绘制同样式的标签列表。
 * 字典中未出现在当前图表里的分支会被忽略。
 */
export function applyGitGraphBranchTags(
  svg: SVGSVGElement,
  tagsByBranch: Map<string, string[]>,
): void {
  if (tagsByBranch.size === 0) return

  const originalViewBox = readViewBox(svg)
  if (!originalViewBox) return

  // 标签排版依赖真实布局（文字宽度、可见区域）。导出 HTML / PNG 与幻灯片预渲染时
  // 宿主还没挂进文档，量出来全是 0，先临时挂到屏幕外再画，画完原样放回。
  const restore = ensureMeasurementLayout(svg)
  try {
    clearPreviousAnnotations(svg)

    const labels = findBranchLabels(svg)
    const labelsByName = new Map(labels.map((label) => [label.name, label]))
    const inlineLayout = isLeftToRightLayout(labels)
    const availableHeightByBranch = measureAvailableHeights(labels)
    const legendEntries: Array<{ name: string; tags: string[] }> = []
    const addedBounds: Bounds[] = []

    for (const [branchName, tags] of tagsByBranch) {
      if (tags.length === 0) continue

      const label = labelsByName.get(branchName)
      if (!label) {
        if (labels.length === 0) {
          legendEntries.push({ name: branchName, tags })
        }
        continue
      }

      if (inlineLayout) {
        const maxHeight =
          availableHeightByBranch.get(label.name) ?? DEFAULT_AVAILABLE_HEIGHT
        const bounds = renderInlineTags(svg, label, tags, maxHeight)
        if (bounds) {
          addedBounds.push(bounds)
          continue
        }
      }
      legendEntries.push({ name: branchName, tags })
    }

    if (legendEntries.length > 0) {
      const legendBounds = renderLegend(svg, legendEntries, labelsByName, originalViewBox)
      if (legendBounds) addedBounds.push(legendBounds)
    }

    extendViewBox(svg, originalViewBox, addedBounds)
  } finally {
    restore()
  }
}

// ===================== frontmatter 解析 =====================

interface FrontMatterBlock {
  lines: string[]
  bodyStart: number
}

function readFrontMatter(lines: string[]): FrontMatterBlock | null {
  let index = 0
  while (index < lines.length && !lines[index].trim()) index++
  if (lines[index]?.trim() !== '---') return null

  index++
  const start = index
  while (index < lines.length && lines[index].trim() !== '---') index++
  if (index >= lines.length) return null

  return { lines: lines.slice(start, index), bodyStart: index + 1 }
}

function findGitGraphHeaderIndex(lines: string[], start: number): number {
  let index = start
  while (index < lines.length) {
    const line = lines[index].trim()
    if (!line || line.startsWith('%%')) {
      index++
      continue
    }
    return GIT_GRAPH_HEADER_RE.test(line) ? index : -1
  }
  return -1
}

function parseBranchTags(lines: string[]): Map<string, string[]> {
  const result = new Map<string, string[]>()
  const start = lines.findIndex((line) => BRANCH_TAGS_KEY_RE.test(stripInlineComment(line)))
  if (start < 0) return result

  const headerIndent = countIndent(lines[start])
  let entryIndent: number | null = null
  let currentBranch: string | null = null

  for (let index = start + 1; index < lines.length; index++) {
    const rawLine = stripInlineComment(lines[index])
    if (!rawLine.trim()) continue

    const indent = countIndent(rawLine)
    if (indent <= headerIndent) break

    const content = rawLine.trim()
    if ((content === '-' || content.startsWith('- ')) && currentBranch !== null) {
      const item = parseYamlScalar(content.slice(1))
      addBranchTags(result, currentBranch, [item])
      continue
    }

    if (entryIndent !== null && indent > entryIndent) continue

    const separator = content.indexOf(':')
    if (separator <= 0) continue

    const branchName = parseYamlScalar(content.slice(0, separator))
    if (!branchName) continue

    entryIndent = indent
    currentBranch = branchName

    const rawValue = content.slice(separator + 1).trim()
    if (!rawValue) continue

    addBranchTags(result, branchName, parseYamlValue(rawValue))
    currentBranch = null
  }

  return result
}

function addBranchTags(result: Map<string, string[]>, branchName: string, tags: string[]): void {
  const name = branchName.trim()
  if (!name) return

  const existing = result.get(name) ?? []
  for (const tag of tags) {
    const normalized = tag.trim()
    if (normalized && !existing.includes(normalized)) {
      existing.push(normalized)
    }
  }
  if (existing.length > 0) result.set(name, existing)
}

function parseYamlValue(value: string): string[] {
  const trimmed = value.trim()
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return splitFlowSequence(trimmed.slice(1, -1))
      .map(parseYamlScalar)
      .filter(Boolean)
  }
  const scalar = parseYamlScalar(trimmed)
  return scalar ? [scalar] : []
}

function splitFlowSequence(input: string): string[] {
  const items: string[] = []
  let current = ''
  let quote: string | null = null
  let escaped = false

  for (const char of input) {
    if (quote) {
      current += char
      if (escaped) {
        escaped = false
      } else if (char === '\\' && quote === '"') {
        escaped = true
      } else if (char === quote) {
        quote = null
      }
      continue
    }

    if (char === '"' || char === "'") {
      quote = char
      current += char
      continue
    }
    if (char === ',') {
      items.push(current)
      current = ''
      continue
    }
    current += char
  }

  items.push(current)
  return items
}

function parseYamlScalar(input: string): string {
  const value = input.trim()
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value) as string
    } catch {
      return value.slice(1, -1)
    }
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'")
  }
  return value
}

function stripInlineComment(input: string): string {
  let quote: string | null = null
  let escaped = false

  for (let index = 0; index < input.length; index++) {
    const char = input[index]
    if (quote) {
      if (escaped) {
        escaped = false
      } else if (char === '\\' && quote === '"') {
        escaped = true
      } else if (char === quote) {
        quote = null
      }
      continue
    }

    if (char === '"' || char === "'") {
      quote = char
      continue
    }
    if (char === '#' && (index === 0 || /\s/.test(input[index - 1]))) {
      return input.slice(0, index)
    }
  }
  return input
}

function countIndent(line: string): number {
  const match = /^\s*/.exec(line)
  return match ? match[0].length : 0
}

// ===================== SVG 结构与坐标 =====================

function readViewBox(svg: SVGSVGElement): ViewBox | null {
  const box = svg.viewBox?.baseVal
  if (box && box.width > 0 && box.height > 0) {
    return { x: box.x, y: box.y, width: box.width, height: box.height }
  }

  const values = svg
    .getAttribute('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number)
  if (values?.length === 4 && values.every(Number.isFinite) && values[2] > 0 && values[3] > 0) {
    return { x: values[0], y: values[1], width: values[2], height: values[3] }
  }
  return null
}

function findBranchLabels(svg: SVGSVGElement): BranchLabelInfo[] {
  const labels: BranchLabelInfo[] = []
  const seen = new Set<string>()

  svg.querySelectorAll<SVGGElement>('.branchLabel').forEach((group) => {
    const text = group.querySelector<SVGTextElement>('text')
    const name = text?.textContent?.trim() ?? ''
    if (!name || seen.has(name)) return

    const label = group.querySelector<SVGGraphicsElement>('.label') ?? group
    const previous = group.previousElementSibling
    const background =
      previous && previous.classList.contains('branchLabelBkg')
        ? (previous as SVGGraphicsElement)
        : null
    const measured = background ?? label

    labels.push({
      name,
      bounds: elementBoundsInSvg(measured, svg),
      color: readBranchColor(svg, group, background),
    })
    seen.add(name)
  })

  return labels
}

function elementBoundsInSvg(element: SVGGraphicsElement, svg: SVGSVGElement): Bounds {
  const rect = element.getBoundingClientRect()
  const ctm = svg.getScreenCTM()
  if (!ctm) {
    const box = element.getBBox()
    return {
      minX: box.x,
      minY: box.y,
      maxX: box.x + box.width,
      maxY: box.y + box.height,
    }
  }

  const inverse = ctm.inverse()
  const corners = [
    new DOMPoint(rect.left, rect.top).matrixTransform(inverse),
    new DOMPoint(rect.right, rect.top).matrixTransform(inverse),
    new DOMPoint(rect.right, rect.bottom).matrixTransform(inverse),
    new DOMPoint(rect.left, rect.bottom).matrixTransform(inverse),
  ]

  return {
    minX: Math.min(...corners.map((point) => point.x)),
    minY: Math.min(...corners.map((point) => point.y)),
    maxX: Math.max(...corners.map((point) => point.x)),
    maxY: Math.max(...corners.map((point) => point.y)),
  }
}

function isLeftToRightLayout(labels: BranchLabelInfo[]): boolean {
  if (labels.length < 2) return true

  const centers = labels.map((label) => ({
    x: (label.bounds.minX + label.bounds.maxX) / 2,
    y: (label.bounds.minY + label.bounds.maxY) / 2,
  }))
  const xs = centers.map((center) => center.x)
  const ys = centers.map((center) => center.y)
  const xSpread = Math.max(...xs) - Math.min(...xs)
  const ySpread = Math.max(...ys) - Math.min(...ys)
  return ySpread >= xSpread
}

function measureAvailableHeights(labels: BranchLabelInfo[]): Map<string, number> {
  const sorted = [...labels].sort((first, second) => first.bounds.minY - second.bounds.minY)
  const result = new Map<string, number>()

  sorted.forEach((label, index) => {
    const next = sorted[index + 1]
    const available = next
      ? next.bounds.minY - label.bounds.maxY - TAG_TOP_GAP * 2
      : DEFAULT_AVAILABLE_HEIGHT
    result.set(label.name, Math.max(0, available))
  })

  return result
}

function readBranchColor(
  svg: SVGSVGElement,
  group: SVGGElement,
  background: SVGGraphicsElement | null,
): string {
  if (background) {
    const fill = getComputedStyle(background).fill
    if (isPaintValue(fill)) return fill
  }

  const labelClass =
    group.querySelector<SVGGraphicsElement>('.label')?.getAttribute('class') ?? ''
  const match = /\bbranch-label(\d+)\b/.exec(labelClass)
  if (!match) return ''

  const commit = svg.querySelector<SVGElement>(`.commit${match[1]}`)
  if (!commit) return ''

  const style = getComputedStyle(commit)
  if (isPaintValue(style.fill)) return style.fill
  if (isPaintValue(style.stroke)) return style.stroke
  return ''
}

function isPaintValue(value: string): boolean {
  return (
    !!value && value !== 'none' && value !== 'transparent' && value !== 'rgba(0, 0, 0, 0)'
  )
}

// ===================== 分支名下标签 =====================

function renderInlineTags(
  svg: SVGSVGElement,
  label: BranchLabelInfo,
  tags: string[],
  maxHeight: number,
): Bounds | null {
  const container = createSvgElement('g', {
    class: 'git-branch-tag-inline',
    'data-branch': label.name,
  })
  svg.appendChild(container)

  const layouts = tags.map((tag) => buildTagPill(container, tag, label.color))
  if (layouts.length === 0) {
    container.remove()
    return null
  }

  const rows = groupTagRows(layouts, TAG_MAX_ROW_WIDTH)
  const totalHeight = rows.length * TAG_HEIGHT + Math.max(rows.length - 1, 0) * TAG_GAP
  if (TAG_TOP_GAP + totalHeight > maxHeight) {
    container.remove()
    return null
  }

  const pillWidth = label.bounds.maxX - label.bounds.minX
  const maxRowWidth = Math.max(...rows.map((row) => row.width))
  const centerRows = maxRowWidth <= pillWidth
  const startY = label.bounds.maxY + TAG_TOP_GAP
  let rowY = startY
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY

  for (const row of rows) {
    const rowLeft = centerRows
      ? label.bounds.minX + (pillWidth - row.width) / 2
      : label.bounds.maxX - row.width
    let cursor = rowLeft
    for (const layout of row.layouts) {
      layout.group.setAttribute('transform', `translate(${cursor}, ${rowY})`)
      cursor += layout.width + TAG_GAP
    }
    minX = Math.min(minX, rowLeft)
    maxX = Math.max(maxX, rowLeft + row.width)
    rowY += TAG_HEIGHT + TAG_GAP
  }

  return { minX, minY: startY, maxX, maxY: startY + totalHeight }
}

function groupTagRows(layouts: TagLayout[], maxWidth: number): TagRow[] {
  const rows: TagRow[] = []
  let current: TagLayout[] = []
  let currentWidth = 0

  for (const layout of layouts) {
    const nextWidth =
      current.length > 0 ? currentWidth + TAG_GAP + layout.width : layout.width
    if (current.length > 0 && nextWidth > maxWidth) {
      rows.push({ layouts: current, width: currentWidth })
      current = [layout]
      currentWidth = layout.width
      continue
    }
    current.push(layout)
    currentWidth = nextWidth
  }

  if (current.length > 0) {
    rows.push({ layouts: current, width: currentWidth })
  }
  return rows
}

function buildTagPill(parent: SVGGElement, tag: string, color: string): TagLayout {
  const group = createSvgElement('g', { class: 'git-branch-tag' })
  const border = createSvgElement('rect', {
    class: 'git-branch-tag-border',
    x: '0',
    y: '0',
    width: '0',
    height: String(TAG_HEIGHT),
    rx: String(TAG_HEIGHT / 2),
    ry: String(TAG_HEIGHT / 2),
  })
  const text = createSvgElement('text', {
    class: 'git-branch-tag-text',
    x: String(TAG_PADDING_X),
    y: String(TAG_FONT_SIZE + 2.5),
    'font-size': String(TAG_FONT_SIZE),
  })

  border.style.fill = 'none'
  if (color) {
    border.style.stroke = color
    text.style.fill = color
  }
  text.textContent = tag

  group.append(border, text)
  parent.appendChild(group)

  const contentWidth = Math.max(text.getComputedTextLength(), 0)
  const width = contentWidth + TAG_PADDING_X * 2
  border.setAttribute('width', String(width))

  return { group, width }
}

function clearPreviousAnnotations(svg: SVGSVGElement): void {
  svg
    .querySelectorAll(
      '.git-branch-tag-inline, .git-branch-tag-legend-wrap, .git-branch-tag-legend',
    )
    .forEach((element) => element.remove())
}

// ===================== 非 LR 布局的图例 =====================

function renderLegend(
  svg: SVGSVGElement,
  entries: Array<{ name: string; tags: string[] }>,
  labelsByName: Map<string, BranchLabelInfo>,
  viewBox: ViewBox,
): Bounds | null {
  const width = Math.min(Math.max(viewBox.width - 16, 280), 560)
  const x = viewBox.x + 8
  const y = viewBox.y + viewBox.height + 10

  const foreignObject = createSvgElement('foreignObject', {
    class: 'git-branch-tag-legend-wrap',
    x: String(x),
    y: String(y),
    width: String(width),
    height: '1000',
  })
  const list = document.createElementNS(XHTML_NS, 'div')
  list.setAttribute('xmlns', XHTML_NS)
  list.className = 'git-branch-tag-legend'

  for (const entry of entries) {
    const row = document.createElementNS(XHTML_NS, 'div')
    row.className = 'git-branch-tag-legend-row'

    const name = document.createElementNS(XHTML_NS, 'span')
    name.className = 'git-branch-tag-legend-name'
    name.textContent = entry.name
    row.appendChild(name)

    const color = labelsByName.get(entry.name)?.color ?? ''
    for (const tag of entry.tags) {
      const pill = document.createElementNS(XHTML_NS, 'span')
      pill.className = 'git-branch-tag-legend-pill'
      pill.textContent = tag
      if (color) {
        pill.style.color = color
        pill.style.borderColor = color
      }
      row.appendChild(pill)
    }
    list.appendChild(row)
  }

  foreignObject.appendChild(list)
  svg.appendChild(foreignObject)

  const svgRect = svg.getBoundingClientRect()
  const scale = svgRect.width > 0 ? svgRect.width / viewBox.width : 1
  const measuredHeight = list.getBoundingClientRect().height / Math.max(scale, 0.0001)
  const height = Math.max(Math.ceil(measuredHeight), 24)
  foreignObject.setAttribute('height', String(height))

  return { minX: x, minY: y, maxX: x + width, maxY: y + height }
}

// ===================== 通用工具 =====================

function createSvgElement<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {},
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG_NS, tag)
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value)
  }
  return element
}

/**
 * 没有布局就没有文字宽度和可见区域：临时把 svg 挂到屏幕外的宿主里量，
 * 返回的函数负责把 svg 放回原来的位置并清掉宿主。
 */
function ensureMeasurementLayout(svg: SVGSVGElement): () => void {
  if (svg.isConnected) {
    const rect = svg.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) return () => {}
  }

  const parent = svg.parentNode
  const next = svg.nextSibling
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText =
    'position:fixed;left:-100000px;top:0;width:960px;visibility:hidden;pointer-events:none;'
  host.appendChild(svg)
  const root = document.body ?? document.documentElement
  root.appendChild(host)

  return () => {
    if (parent) parent.insertBefore(svg, next)
    host.remove()
  }
}

function extendViewBox(svg: SVGSVGElement, original: ViewBox, added: Bounds[]): void {
  const box: Bounds = {
    minX: original.x,
    minY: original.y,
    maxX: original.x + original.width,
    maxY: original.y + original.height,
  }

  for (const bounds of added) {
    if (bounds.minX < box.minX) box.minX = bounds.minX - VIEW_BOX_PADDING
    if (bounds.minY < box.minY) box.minY = bounds.minY - VIEW_BOX_PADDING
    if (bounds.maxX > box.maxX) box.maxX = bounds.maxX + VIEW_BOX_PADDING
    if (bounds.maxY > box.maxY) box.maxY = bounds.maxY + VIEW_BOX_PADDING
  }

  const width = box.maxX - box.minX
  const height = box.maxY - box.minY
  if (
    Math.abs(width - original.width) < 0.01 &&
    Math.abs(height - original.height) < 0.01 &&
    Math.abs(box.minX - original.x) < 0.01 &&
    Math.abs(box.minY - original.y) < 0.01
  ) {
    return
  }

  svg.setAttribute(
    'viewBox',
    `${formatNumber(box.minX)} ${formatNumber(box.minY)} ${formatNumber(width)} ${formatNumber(height)}`,
  )
  svg.style.maxWidth = `${formatNumber(width)}px`
}

function formatNumber(value: number): string {
  return String(Number(value.toFixed(2)))
}
