import mermaid from 'mermaid'
import { applyGitGraphBranchTags, parseGitGraphBranchTags } from './git-graph-branch-tags'
import { cssVar } from './theme'

let configuredTheme: 'dark' | 'light' | null = null
let seq = 0

/**
 * 图表配色跟随 CSS 变量，和编辑器、Markdown 正文保持同一套色。
 *
 * 用 `base` 而不是 `dark` / `neutral`：后两个是 mermaid 自带的整套配色，
 * 只会「参考」传进去的 themeVariables（浅色下节点被它自己刷成 #eee 的灰白），
 * 于是同一份文档在浅色主题里像没上色。`base` 只认我们给的变量。
 *
 * 所有图表类型统一走莫奈色板（styles.css 的 `--monet-*`）：节点、时序、类图、
 * 状态、ER、甘特、饼图、旅程、象限、XY 图、时间轴、思维导图共用一套柔和灰调；
 * gitGraph 用对比更强一档的 `--git-*`。
 */
function configure(theme: 'dark' | 'light') {
  if (configuredTheme === theme) return
  configuredTheme = theme
  const island = cssVar('--c-island')
  const island2 = cssVar('--c-island-2')
  const text = cssVar('--c-text')
  const border = cssVar('--c-border')
  const dim = cssVar('--c-dim')
  const accent = cssVar('--c-accent')
  const palette = Array.from({ length: 8 }, (_, index) => cssVar(`--monet-${index}`))
  const paletteBorder = Array.from({ length: 8 }, (_, index) =>
    cssVar(`--monet-border-${index}`),
  )
  const line = cssVar('--monet-line')
  const lineSoft = cssVar('--monet-line-soft')
  const ink = cssVar('--monet-ink')
  const noteBg = cssVar('--monet-note-bg')
  const noteBorder = cssVar('--monet-note-border')
  const noteText = cssVar('--monet-note-text')
  const surfaceSoft = cssVar('--monet-surface-soft')
  const surfaceSoft2 = cssVar('--monet-surface-soft-2')
  const actorLine = cssVar('--monet-actor-line')
  const gitPalette = Array.from({ length: 8 }, (_, index) => cssVar(`--git-${index}`))

  const themeVariables: Record<string, unknown> = {
    // base 主题自己不区分深浅，斑马纹等派生色会按浅色算，显式告知后才会跟着主题走
    darkMode: theme === 'dark',
    background: island,
    fontSize: '13px',

    // 节点与通用文本
    primaryColor: palette[0],
    primaryTextColor: text,
    primaryBorderColor: paletteBorder[0],
    secondaryColor: palette[1],
    secondaryTextColor: text,
    secondaryBorderColor: paletteBorder[1],
    tertiaryColor: palette[4],
    tertiaryTextColor: text,
    tertiaryBorderColor: paletteBorder[4],
    mainBkg: palette[0],
    nodeBkg: palette[0],
    nodeBorder: paletteBorder[0],
    nodeTextColor: text,
    textColor: text,
    titleColor: text,
    lineColor: line,
    defaultLinkColor: line,
    arrowheadColor: line,
    edgeLabelBackground: island,
    clusterBkg: surfaceSoft,
    clusterBorder: border,

    // 状态图
    stateBkg: palette[0],
    stateLabelColor: text,
    labelBackgroundColor: island,
    altBackground: surfaceSoft2,
    compositeBackground: island,
    compositeTitleBackground: palette[6],
    compositeBorder: paletteBorder[6],
    specialStateColor: line,

    // 时序图
    actorBkg: palette[0],
    actorBorder: paletteBorder[0],
    actorTextColor: text,
    actorLineColor: actorLine,
    signalColor: lineSoft,
    signalTextColor: text,
    labelBoxBkgColor: palette[4],
    labelBoxBorderColor: paletteBorder[4],
    labelTextColor: text,
    loopTextColor: text,
    noteBkgColor: noteBg,
    noteBorderColor: noteBorder,
    noteTextColor: noteText,
    activationBkgColor: palette[2],
    activationBorderColor: paletteBorder[2],
    sequenceNumberColor: dim,
    rectBkgColor: palette[6],

    // 类图 / ER 行底色
    rowOdd: surfaceSoft,
    rowEven: surfaceSoft2,
    attributeBackgroundColorOdd: surfaceSoft,
    attributeBackgroundColorEven: surfaceSoft2,

    // 饼图 / 象限图
    pieTitleTextColor: text,
    pieSectionTextColor: text,
    pieLegendTextColor: text,
    pieStrokeColor: island,
    pieStrokeWidth: '1px',
    pieOuterStrokeColor: line,
    pieOuterStrokeWidth: '1px',
    pieOpacity: '1',
    quadrant1Fill: palette[0],
    quadrant2Fill: palette[1],
    quadrant3Fill: palette[4],
    quadrant4Fill: palette[5],
    quadrant1TextFill: text,
    quadrant2TextFill: text,
    quadrant3TextFill: text,
    quadrant4TextFill: text,
    quadrantPointFill: text,
    quadrantPointTextFill: text,
    quadrantXAxisTextFill: text,
    quadrantYAxisTextFill: text,
    quadrantInternalBorderStrokeFill: line,
    quadrantExternalBorderStrokeFill: line,
    quadrantTitleFill: text,

    // 甘特图
    sectionBkgColor: palette[4],
    sectionBkgColor2: palette[5],
    altSectionBkgColor: palette[6],
    taskBkgColor: palette[0],
    taskBorderColor: paletteBorder[0],
    activeTaskBkgColor: palette[1],
    activeTaskBorderColor: paletteBorder[1],
    doneTaskBkgColor: palette[5],
    doneTaskBorderColor: paletteBorder[5],
    critBkgColor: palette[2],
    critBorderColor: paletteBorder[2],
    todayLineColor: paletteBorder[2],
    gridColor: border,
    excludeBkgColor: island2,
    taskTextColor: text,
    taskTextOutsideColor: text,
    taskTextLightColor: text,
    taskTextDarkColor: text,
    taskTextClickableColor: accent,
    vertLineColor: line,

    // 用户旅程：小圆点用分支色（中等明度，深浅主题都看得见）
    faceColor: noteBg,

    // 需求图
    requirementBackground: palette[0],
    requirementBorderColor: paletteBorder[0],
    requirementTextColor: text,
    relationColor: line,
    relationLabelBackground: palette[6],
    relationLabelColor: text,

    // XY 图与雷达图：默认色板是暖橙黄，换成莫奈色
    xyChart: {
      backgroundColor: island,
      titleColor: text,
      dataLabelColor: text,
      legendTextColor: text,
      xAxisTitleColor: text,
      xAxisLabelColor: text,
      xAxisTickColor: text,
      xAxisLineColor: line,
      yAxisTitleColor: text,
      yAxisLabelColor: text,
      yAxisTickColor: text,
      yAxisLineColor: line,
      plotColorPalette: gitPalette.join(','),
    },
    radar: {
      axisColor: line,
      graticuleColor: border,
    },
  }

  // 八类/十二类循环色：类型填充、饼图扇区、时间轴与思维导图分支配色统一取莫奈色板
  palette.forEach((color, index) => {
    themeVariables[`fillType${index}`] = color
    themeVariables[`pie${index + 1}`] = color
  })
  for (let index = 8; index < 12; index++) {
    themeVariables[`pie${index + 1}`] = palette[index % palette.length]
  }
  for (let index = 0; index < 12; index++) {
    const slot = index % palette.length
    themeVariables[`cScale${index}`] = palette[slot]
    themeVariables[`cScaleInv${index}`] = paletteBorder[slot]
    themeVariables[`cScaleLabel${index}`] = text
  }
  for (let index = 0; index < 6; index++) {
    const color = gitPalette[index]
    if (color) themeVariables[`actor${index}`] = color
  }
  // 维恩图默认色由 primaryColor 压暗推导，深色下会变成纯黑描边
  gitPalette.forEach((color, index) => {
    if (color) themeVariables[`venn${index + 1}`] = color
  })
  themeVariables.archEdgeColor = line
  themeVariables.archEdgeArrowColor = line
  themeVariables.archGroupBorderColor = border

  // gitGraph：分支线、分支名和分支标签共用一套莫奈分支色
  gitPalette.forEach((color, index) => {
    if (color) themeVariables[`git${index}`] = color
    if (ink) {
      themeVariables[`gitBranchLabel${index}`] = ink
      themeVariables[`gitInv${index}`] = ink
    }
  })
  if (ink) {
    themeVariables.gitCommitLabel = ink
    themeVariables.gitTagLabel = ink
  }
  themeVariables.commitLabelColor = text
  themeVariables.commitLabelBackground = island2
  themeVariables.tagLabelColor = text
  themeVariables.tagLabelBackground = island2
  themeVariables.tagLabelBorder = border
  themeVariables.gitSectionBkgColor = surfaceSoft
  themeVariables.gitSectionBkgColor2 = surfaceSoft2
  themeVariables.gitSectionLabelColor = text

  // C4 的图形底色和边框写在自己的 c4 配置里，不走 themeVariables
  const c4: Record<string, string> = {}
  const c4Shapes: Array<[string, string, string]> = [
    ['person', palette[0], paletteBorder[0]],
    ['external_person', palette[6], paletteBorder[6]],
    ['system', palette[1], paletteBorder[1]],
    ['external_system', palette[7], paletteBorder[7]],
    ['container', palette[4], paletteBorder[4]],
    ['external_container', palette[7], paletteBorder[7]],
    ['component', palette[5], paletteBorder[5]],
    ['external_component', palette[7], paletteBorder[7]],
  ]
  for (const [type, bg, stroke] of c4Shapes) {
    for (const suffix of ['', '_db', '_queue']) {
      c4[`${type}${suffix}_bg_color`] = bg
      c4[`${type}${suffix}_border_color`] = stroke
    }
  }

  // packet 的样式函数从 themeVariables.packet 取色（默认是黑色边框 + #efefef 底）
  themeVariables.packet = {
    startByteColor: dim,
    endByteColor: dim,
    labelColor: text,
    titleColor: text,
    blockFillColor: palette[0],
    blockStrokeColor: paletteBorder[0],
  }

  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    fontFamily: cssVar('--ui-font') || 'inherit',
    themeVariables,
    c4,
  })
}

/**
 * mermaid 的临时节点。
 *
 * 成功时它自己会删掉；**失败时会留在 body 里**——一张带炸弹图标、
 * 写着「Syntax error in text」的 500×500 报错图，直接串在 .workbench 后面，
 * 把整页撑长、顶栏被顶出视口。所以不论成败都要扫一遍。
 *
 * 只删挂在 body 上的：`render` 返回的 svg 也用同一个 id 命名，
 * 但它在我们自己插进块里，删了图就空白。
 */
function dropScratch(id: string) {
  for (const el of [document.getElementById(id), document.getElementById(`d${id}`)]) {
    if (el?.parentElement === document.body) el.remove()
  }
}

/**
 * 给 svg 一个明确的固有尺寸。
 *
 * mermaid 输出的是 `width="100%"` + 行内 `max-width:Npx`，即「没有固有宽度」。
 * 放进 `width: fit-content` 的容器（幻灯片页）时，百分比宽度在固有尺寸计算里会
 * 退化成 300×150 的默认替换元素尺寸 —— 量出来的块又扁又小，`--deck-fit` 按这个
 * 错误尺寸算，图在页面上就被缩成一小坨（纵向的图还会被拉得很宽）。
 * 用 viewBox 写回 width/height，让「量到的」和「看到的」是同一个比例；缩放交给
 * `.mermaid-block svg { max-width:100%; height:auto }`。
 */
function sizeSvg(node: SVGSVGElement) {
  const box = (node.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  if (box.length !== 4 || box.some((n) => !Number.isFinite(n))) return
  const [, , width, height] = box
  if (width <= 0 || height <= 0) return
  node.setAttribute('width', String(Math.round(width)))
  node.setAttribute('height', String(Math.round(height)))
  // 行内 max-width 会盖掉样式表里的 max-width:100%，去掉整条 style 更干净
  node.removeAttribute('style')
}

/**
 * C4 图形文字默认白色、关系线和边框默认 #444444、箭头默认黑色，都不跟主题走。
 * 这里只替换仍是这些默认值的节点：用户用 UpdateElementStyle / UpdateRelStyle
 * 自定义过的颜色保持不动。
 */
function recolorC4Svg(svg: SVGSVGElement): void {
  if (!svg.querySelector('.c4-shape')) return
  const text = cssVar('--c-text')
  const line = cssVar('--monet-line')

  svg.querySelectorAll<SVGGElement>('.c4-shape .label').forEach((label) => {
    const style = label.getAttribute('style') ?? ''
    if (/color:\s*(?:#fff(?:fff)?|white)\s*(?:!\s*important)?/i.test(style)) {
      label.style.setProperty('color', text, 'important')
    }
  })

  for (const group of Array.from(svg.children)) {
    if (!(group instanceof SVGGElement) || group.querySelector('.c4-shape')) continue
    group.querySelectorAll<SVGElement>(':scope > line, :scope > path').forEach((shape) => {
      if (shape.getAttribute('stroke') === '#444444') shape.setAttribute('stroke', line)
    })
    group.querySelectorAll<SVGElement>(':scope > rect').forEach((rect) => {
      if (rect.getAttribute('stroke') === '#444444') rect.setAttribute('stroke', line)
    })
    group.querySelectorAll<SVGElement>(':scope > text').forEach((label) => {
      const fill = label.getAttribute('fill')
      if (fill === '#444444' || fill === 'black' || fill === '#000000') {
        label.setAttribute('fill', text)
      }
    })
  }

  svg.querySelectorAll('marker path').forEach((path) => {
    const fill = path.getAttribute('fill')
    if (fill === null || fill === 'black' || fill === '#000000') path.setAttribute('fill', line)
    const stroke = path.getAttribute('stroke')
    if (stroke === null || stroke === 'black' || stroke === '#000000') {
      path.setAttribute('stroke', line)
    }
  })
}

// ===================== 图表专属配色适配 =====================

/**
 * Sankey 的节点色写死了 d3 的 Tableau 色板，不读 themeVariables。
 * 这里按 CSV 中首次出现的顺序收集节点，用 init 指令注入莫奈色，
 * 节点和按节点色生成的连线渐变会一起换色。
 */
function withSankeyPalette(source: string): string {
  const nodes = parseSankeyNodes(source)
  if (nodes.length === 0) return source
  const palette = Array.from({ length: 8 }, (_, index) => cssVar(`--monet-${index}`)).filter(
    Boolean,
  )
  if (palette.length === 0) return source

  const nodeColors: Record<string, string> = {}
  nodes.forEach((name, index) => {
    nodeColors[name] = palette[index % palette.length]
  })
  // mermaid 解析 init 指令前会把整段文本里的单引号统一换成双引号，JSON 里转义掉才不坏结构
  const init = JSON.stringify({ sankey: { nodeColors } }).replace(/'/g, '\\u0027')
  return `${source}\n%%{init: ${init}}%%\n`
}

function parseSankeyNodes(source: string): string[] {
  const lines = source.split(/\r?\n/)
  let index = 0
  while (index < lines.length && !lines[index].trim()) index++
  if (lines[index]?.trim() === '---') {
    index++
    while (index < lines.length && lines[index].trim() !== '---') index++
    index++
  }

  let headerFound = false
  const nodes: string[] = []
  const seen = new Set<string>()
  for (; index < lines.length; index++) {
    const line = lines[index]
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('%%')) continue
    if (!headerFound) {
      if (!/^sankey(?:-beta)?\b/i.test(trimmed)) return []
      headerFound = true
      continue
    }
    const fields = parseCsvLine(line)
    if (fields.length < 2) continue
    for (const name of fields.slice(0, 2)) {
      if (!name || seen.has(name)) continue
      seen.add(name)
      nodes.push(name)
    }
  }
  return nodes
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = []
  let current = ''
  let quoted = false
  for (let index = 0; index < line.length; index++) {
    const char = line[index]
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          current += '"'
          index++
        } else {
          quoted = false
        }
      } else {
        current += char
      }
    } else if (char === '"') {
      quoted = true
    } else if (char === ',') {
      fields.push(current)
      current = ''
    } else {
      current += char
    }
  }
  fields.push(current)
  return fields
}

/**
 * 把宿主里所有 .mermaid-block 画成图。
 * 渲染失败时保留源码并标红，不让整篇预览挂掉。
 *
 * 幂等：同一份源码 + 同一个主题只画一次。导图面板每 350ms 就整棵重排，
 * 但 markmap 复用节点 DOM，不判断的话图会被反复擦掉重画（闪，而且很慢）。
 */
export async function renderMermaidBlocks(host: HTMLElement, theme: 'dark' | 'light') {
  const blocks = [...host.querySelectorAll<HTMLElement>('.mermaid-block')]
  if (blocks.length === 0) return
  configure(theme)

  for (const block of blocks) {
    const source = decodeURIComponent(block.dataset.mermaid ?? '')
    if (!source.trim()) continue
    if (block.dataset.mermaidTheme === theme && block.querySelector('svg')) continue
    const id = `mermaid-${++seq}`
    const branchTags = parseGitGraphBranchTags(source)
    const renderSource = withSankeyPalette(source)
    try {
      // 先 parse 再 render：render 失败会往 body 里塞报错图，而 parse 不会。
      // 语法错误是我们预料之中的输入（用户正在打字），不该让预览布局跟着抖。
      await mermaid.parse(renderSource)
      const { svg } = await mermaid.render(id, renderSource)
      block.innerHTML = svg
      block.classList.add('is-rendered')
      block.classList.remove('is-error')
      const node = block.querySelector('svg') as SVGSVGElement | null
      if (node) {
        recolorC4Svg(node)
        if (branchTags && branchTags.size > 0) {
          try {
            applyGitGraphBranchTags(node, branchTags)
          } catch {
            // 分支标签只是附加说明，量不出来时宁可少标签，也别把整张图降级成报错
          }
        }
        // 分支标签可能扩展了 viewBox，尺寸要按扩展后的重新算
        sizeSvg(node)
      }
    } catch (error) {
      block.classList.add('is-error')
      block.classList.remove('is-rendered')
      // 报错文本里可能带着图表源码片段，用 textContent 拼，别走 innerHTML
      const pre = document.createElement('pre')
      pre.className = 'mermaid-source is-error'
      pre.textContent = (error as Error).message
      block.replaceChildren(pre)
    } finally {
      block.dataset.mermaidTheme = theme
      dropScratch(id)
    }
  }
}
