import type { Root } from 'hast'
import type { Schema } from 'hast-util-sanitize'
import { defaultSchema } from 'rehype-sanitize'
import { visit } from 'unist-util-visit'

/**
 * 预览的白名单。
 *
 * 取代原来的黑名单（`src/ui/markdown.ts` 的 BLOCKED 集合）：
 * 黑名单每漏一个标签就是一次 XSS，白名单默认全拒。
 * 基底用 GitHub schema，再按「语料里真实出现的东西」逐项放开。
 */

/** KaTeX 的 MathML 输出；删掉也能显示，但无障碍与复制体验会退步 */
const MATH_TAGS = [
  'math',
  'semantics',
  'annotation',
  'mrow',
  'mi',
  'mo',
  'mn',
  'ms',
  'mtext',
  'mspace',
  'mfrac',
  'msqrt',
  'mroot',
  'mstyle',
  'munder',
  'mover',
  'mtable',
  'mtr',
  'mtd',
  'menclose',
  'mpadded',
  'mphantom',
  'msub',
  'msup',
  'msubsup',
  'munderover',
  'mmultiscripts',
  'none',
  'mprescripts',
  'merror',
]

/**
 * 允许的静态 SVG 元素。
 *
 * 图表/架构图常以内联 SVG 放进 Markdown；这里只放行图形、文本、定义和引用能力，
 * 明确排除 script、foreignObject、image、a 与动画元素，避免把文档变成脚本入口。
 */
const SVG_TAGS = [
  'svg',
  'g',
  'defs',
  'title',
  'desc',
  'symbol',
  'use',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'linearGradient',
  'radialGradient',
  'stop',
  'pattern',
  'clipPath',
  'mask',
  'marker',
  'filter',
  'feBlend',
  'feColorMatrix',
  'feComponentTransfer',
  'feComposite',
  'feDropShadow',
  'feFlood',
  'feGaussianBlur',
  'feMerge',
  'feMergeNode',
  'feMorphology',
  'feOffset',
] as const

/**
 * SVG 属性在 HAST 中已被 property-information 归一成 camelCase，
 * 因此这里写的是 viewBox / strokeWidth / xLinkHref 这类属性名，而不是原始连字符写法。
 */
const SVG_ATTRS = [
  'role',
  'ariaLabel',
  'ariaHidden',
  'tabIndex',
  'focusable',
  'xmlns',
  'xmlnsXLink',
  'id',
  'className',
  'style',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'fx',
  'fy',
  'fr',
  'dx',
  'dy',
  'width',
  'height',
  'd',
  'points',
  'pathLength',
  'viewBox',
  'preserveAspectRatio',
  'transform',
  'transformOrigin',
  'gradientTransform',
  'patternTransform',
  'fill',
  'fillOpacity',
  'fillRule',
  'stroke',
  'strokeWidth',
  'strokeOpacity',
  'strokeLinecap',
  'strokeLinejoin',
  'strokeMiterlimit',
  'strokeDasharray',
  'strokeDashoffset',
  'color',
  'opacity',
  'stopColor',
  'stopOpacity',
  'floodColor',
  'floodOpacity',
  'lightingColor',
  'vectorEffect',
  'paintOrder',
  'shapeRendering',
  'colorInterpolation',
  'colorInterpolationFilters',
  'colorRendering',
  'imageRendering',
  'textRendering',
  'fontFamily',
  'fontSize',
  'fontSizeAdjust',
  'fontStretch',
  'fontStyle',
  'fontVariant',
  'fontWeight',
  'letterSpacing',
  'wordSpacing',
  'textAnchor',
  'textDecoration',
  'dominantBaseline',
  'alignmentBaseline',
  'baselineShift',
  'direction',
  'unicodeBidi',
  'writingMode',
  'textLength',
  'lengthAdjust',
  'rotate',
  'startOffset',
  'markerStart',
  'markerMid',
  'markerEnd',
  'markerWidth',
  'markerHeight',
  'markerUnits',
  'refX',
  'refY',
  'orient',
  'offset',
  'spreadMethod',
  'gradientUnits',
  'patternUnits',
  'patternContentUnits',
  'clipPathUnits',
  'maskUnits',
  'maskContentUnits',
  'clipPath',
  'clipRule',
  'mask',
  'filter',
  'filterUnits',
  'primitiveUnits',
  'in',
  'in2',
  'result',
  'mode',
  'type',
  'values',
  'tableValues',
  'slope',
  'intercept',
  'amplitude',
  'exponent',
  'operator',
  'k1',
  'k2',
  'k3',
  'k4',
  'scale',
  'xChannelSelector',
  'yChannelSelector',
  'edgeMode',
  'preserveAlpha',
  'surfaceScale',
  'specularConstant',
  'specularExponent',
  'diffuseConstant',
  'azimuth',
  'elevation',
  'limitingConeAngle',
  'pointsAtX',
  'pointsAtY',
  'pointsAtZ',
  'stdDeviation',
  'baseFrequency',
  'numOctaves',
  'seed',
  'stitchTiles',
  'targetX',
  'targetY',
  'kernelMatrix',
  'order',
  'divisor',
  'bias',
  'visibility',
  'display',
  'overflow',
  'clip',
  'cursor',
  'pointerEvents',
] as const

type AttrList = NonNullable<Schema['attributes']>
type AttrValue = AttrList[string]

const base = defaultSchema

/**
 * 放行某个标签上的全部 className。
 *
 * 光把 'className' 追加进白名单不够：GitHub schema 里 `code` 是
 * `[['className', /^language-./]]` 这种带正则的收紧项，只要它还留在数组里，
 * 不匹配的类名照样被丢掉——`hljs` 就是这么消失的（高亮 token 类在 span 上，不受影响）。
 */
function withClass(list: AttrValue | undefined, extra: string[] = []): AttrValue {
  const entries = Array.isArray(list) ? list : []
  const kept = entries.filter((entry) =>
    Array.isArray(entry) ? entry[0] !== 'className' : entry !== 'className',
  )
  return [...new Set(['className', ...kept, ...extra.filter((name) => name !== 'className')])] as AttrValue
}

const attributes: AttrList = {
  ...base.attributes,
  // className 是高亮与 KaTeX 的唯一凭据；style 是 KaTeX 排版上下标的唯一手段
  '*': withClass(base.attributes?.['*'], ['style']),
  // dataMermaid / dataDot / dataPlantuml 是图表占位的源码载体：图表在浏览器侧异步绘制，
  // 换主题重画、打印前 hydrate 都靠它，被白名单丢掉就只剩一张画不出来的空块
  div: withClass(base.attributes?.div, ['style', 'dataMermaid', 'dataDot', 'dataPlantuml']),
  span: withClass(base.attributes?.span, ['style']),
  pre: withClass(base.attributes?.pre),
  code: withClass(base.attributes?.code),
  a: withClass(base.attributes?.a, ['href', 'title']),
  img: withClass(base.attributes?.img, ['src', 'alt', 'title', 'width', 'height']),
  details: withClass(base.attributes?.details, ['open']),
  summary: withClass(base.attributes?.summary),
  // `???` 备注在文档视图里渲染成 aside.md-notes（见 pipeline.ts 的 remarkNotes）
  aside: withClass(base.attributes?.aside),
  math: ['xmlns', 'display', 'className', 'style'],
  annotation: ['encoding'],
}

for (const tag of SVG_TAGS) {
  attributes[tag] = [...SVG_ATTRS]
}
// <use> 允许引用文档内定义；外部引用由 harden 额外拦截，避免变成出站请求入口
attributes.use = [...SVG_ATTRS, 'href', 'xLinkHref']

export const schema: Schema = {
  ...base,
  // details/summary 是语料里真实在用的折叠块（各 15 处）；aside 承载 `???` 备注
  tagNames: [
    ...new Set([...(base.tagNames ?? []), 'details', 'summary', 'aside', ...MATH_TAGS, ...SVG_TAGS]),
  ],
  attributes,
  protocols: {
    ...base.protocols,
    href: ['http', 'https', 'mailto'],
    src: ['http', 'https'],
  },
}

/** `style` 是白名单里唯一的活口：放行排版，但拦掉能外联或执行的值 */
const RISKY_STYLE = /url\s*\(|expression\s*\(|javascript:|behaviour\s*:|@import/i

/** SVG 的绘图属性里允许出现 url(#id)，但绝不允许外部资源 */
const SVG_URL_ATTRS = new Set([
  'fill',
  'stroke',
  'filter',
  'clipPath',
  'mask',
  'markerStart',
  'markerMid',
  'markerEnd',
  'cursor',
])
const LOCAL_PAINT_URL = /^\s*url\(\s*(['"]?)#[\w:.-]+\1\s*\)\s*$/i
const LOCAL_FRAGMENT_REF = /^#[\w:.-]+$/

/** 在 sanitize 之后跑：白名单管「留不留」，这里管「值干不干净」 */
export function harden() {
  return (tree: Root) => {
    visit(tree, 'element', (node) => {
      const properties = node.properties
      if (!properties) return
      if (typeof properties.style === 'string' && RISKY_STYLE.test(properties.style)) {
        delete properties.style
      }
      for (const key of Object.keys(properties)) {
        if (key.startsWith('on')) {
          delete properties[key]
          continue
        }
        const value = properties[key]
        if (
          SVG_URL_ATTRS.has(key) &&
          typeof value === 'string' &&
          /url\s*\(/i.test(value) &&
          !LOCAL_PAINT_URL.test(value)
        ) {
          delete properties[key]
        }
      }
      if (node.tagName === 'use') {
        for (const key of ['href', 'xLinkHref']) {
          const value = properties[key]
          if (value !== undefined && (typeof value !== 'string' || !LOCAL_FRAGMENT_REF.test(value))) {
            delete properties[key]
          }
        }
      }
    })
  }
}
