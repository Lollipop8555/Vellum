import type { LangId } from './editors/lang-registry'
import { DEFAULT_CHECKS, type ChecksSettings } from './diagnostics/types'

export type EngineId = 'cm' | 'monaco'

export type EncodingId =
  | 'utf-8'
  | 'utf-16le'
  | 'utf-16be'
  | 'gb18030'
  | 'big5'
  | 'shift_jis'
  | 'windows-1252'

export type NodeKind = 'file' | 'folder'

/**
 * 文件与文件夹共享的元信息。内容不在这里——见 ContentRecord。
 * 设计依据：plans/resource-management.md §3
 */
export interface NodeBase {
  id: string
  kind: NodeKind
  /** 权威全名，含后缀。重命名只改这里 */
  name: string
  /** 派生冗余：小写、不含点、无后缀为 ''。由 splitName(name) 计算，禁止手写 */
  ext: string
  /** NFC + toLowerCase(name)，用于唯一性比较与搜索 */
  nameKey: string
  /** null = 根目录下 */
  parentId: string | null
  createdAt: number
  /** 仅内容变更时更新；重命名、移动、改属性一律不改 */
  updatedAt: number
  /** 软删除时间；null = 未删除。只有「删除动作的顶层节点」带值 */
  deletedAt: number | null
}

/** 文件导入时的远程来源；只在原始链接文件上保留，副本不继承 */
export interface RemoteSource {
  kind: 'url'
  /** 用户输入的 http(s) 地址；刷新始终回到这个地址 */
  url: string
  /** 最近一次成功同步的时间 */
  syncedAt: number
  /** 最近一次响应声明的 Content-Type，未知为 null */
  contentType: string | null
}

export interface FileNode extends NodeBase {
  kind: 'file'
  size: number
  /** 用户手动指定的语言；null = 自动 */
  langOverride: LangId | null
  /** 有效语言，落库定值。运行时直接使用，不嗅探 */
  lang: LangId
  /** 仅用于属性面板展示语言来源 */
  langSource: 'ext' | 'sniff' | 'manual'
  /** 当前存储编码。规范化导入后恒为 'utf-8' */
  encoding: EncodingId
  /** 导入时探测到的源编码，仅用于展示；首次内容变更后清空 */
  sourceEncoding?: EncodingId
  eol: 'lf' | 'crlf'
  engine: EngineId
  /** 用户主动锁定（跨标签页生效，落库） */
  readOnlyUser: boolean
  /** 非空表示这是某次 AI 会话的副本（plans/ai-assistant.md §5.4，不升版本） */
  /** `workspaceId`：副本归属工作区（v3 W-03），同一工作区的多个会话复用它 */
  aiCopy?: { workspaceId: string; sourceId: string; createdAt: number }
  /** 二进制资产（plans/ai-project-v2.md P-08）：编辑器不解析，只做预览与元信息 */
  asset?: { mime: string }
  /** 从 URL 导入时记录来源，供文件列表标识与手动刷新使用 */
  remote?: RemoteSource
}

export interface FolderNode extends NodeBase {
  kind: 'folder'
  /** 非空表示这是 AI 工作区（plans/ai-project-v2.md §8.3）。授权列表也记在这里 */
  aiWorkspace?: {
    /** 工作区 id，`ws_` + 8 位 base36；虚拟地址前缀、会话归属都用它（W-06） */
    id: string
    createdAt: number
    /** 授权引用的原始节点（文件或文件夹）；AI 不可修改 */
    grants: Array<{ refId: string; addedAt: number }>
  }
}

export type NodeRecord = FileNode | FolderNode

/** 文件内容，按需读取。缺失 = 空文件 */
export interface ContentRecord {
  /** === FileNode.id */
  id: string
  /** 规范形态字节（UTF-8，已应用 eol）；未编辑文件可能不存在 */
  blob?: Blob
  /** 原始字节，供「以其他编码重新解码」与逐字节保真导出 */
  originalBytes?: Blob
  /**
   * 这份内容只是自动写入的草稿，还没按保存键提交成版本。
   * 有了它，刷新/换标签页后状态栏才敢说「未保存 · 草稿」而不是「已保存」。
   */
  draft?: boolean
}

/**
 * 运行时打开视图：节点元信息 + 内容 + 会话态。
 * blob/dirty/readOnly 都是会话态，不落节点；dirty 由内容记录上的 draft 标记还原。
 */
export interface OpenFile extends FileNode {
  blob: Blob | null
  dirty: boolean
  /** 合成值：readOnlyUser || 他人持锁 || 大文件只读模式 */
  readOnly: boolean
}

export interface SnapshotRecord {
  id: string
  fileId: string
  blob: Blob
  createdAt: number
  note: string
}

export interface MetaRecord {
  key: string
  value: unknown
}

export type FileMode = 'full' | 'light' | 'readonly'

export interface OpenResult {
  text: string
  encoding: EncodingId
  eol: 'lf' | 'crlf'
  size: number
}

export interface Settings {
  theme: 'dark' | 'light'
  language: 'zh' | 'en' | 'auto'
  fontSize: number
  accentOn: boolean
  defaultEngine: EngineId
  wordWrap: boolean
  /** Markdown 预览面板宽度，单位 px */
  panelWidth: number
  /** 左侧抽屉宽度，单位 px；层级深的目录树靠它撑开 */
  drawerWidth: number
  /** 代码检查的勾选项，全局偏好，与文件无关 */
  checks: ChecksSettings
  /** 拼写检查的「忽略的单词」，小写存；只影响 spell / spellIdent */
  spellIgnore: string[]
  /**
   * Markdown 细则的逐条开关（MD009…MD047）。只存和默认值不同的那几条，
   * 缺省值仍由 MD_RULES 决定 —— 以后调默认值，没动过的规则会跟着走。
   */
  mdRules: Record<string, boolean>
  /** MD013 的行长阈值；只在 MD013 打开时生效 */
  mdLineLength: number
  /**
   * PlantUML 只能联网渲染（没有纯前端实现），图表源码会离开本机。
   * 所以默认关，且必须由用户自己打开；打开后也只在文档里真有 plantuml 围栏时才发请求。
   */
  plantumlRemote: boolean
  /**
   * AI 单次回复的 token 上限。**可选**：旧设置里没有这个键，
   * 读出来是 `undefined` 时由 `aiParams()` 补默认值，不需要任何迁移。
   */
  aiMaxTokens?: number
  /** AI 采样温度；同样可选，缺省 0.7。推理模型可能忽略它 */
  aiTemperature?: number
  /**
   * 是否向 provider 请求 `reasoning_content`（DeepSeek R1 一类）。
   * 默认关：多一段思维链会明显变慢，且不是所有端点都认。
   */
  aiReasoning?: boolean
  /**
   * 消息框里哪颗键是「发送」：
   * - `enter`：回车发送，Shift+Enter 换行；
   * - `mod`（缺省）：⌘/Ctrl+Enter 发送，回车换行。
   *
   * 可选键，旧设置里没有就按 `mod` 处理（不做迁移，见 `chat.ts` 的 `sendMode()`）。
   * 默认选 `mod` 是因为中文输入法选词也用回车，误发一句话的代价高于多点一次键。
   */
  aiSendKey?: 'enter' | 'mod'
  /**
   * AI 联网开关（默认开，缺省视为开）。管 fetch 类能力与搜索；关时相关工具不下发给模型。
   * plans/ai-project-v2.md P-11
   */
  aiNetwork?: boolean
  /**
   * AI 脚本运行开关（默认关，缺省视为关）。关时 run_js / run_py 不下发给模型，从根源断开。
   * plans/ai-project-v2.md P-14
   */
  aiScript?: boolean
  /**
   * AI 面板上次选中的工作区 id（`ws_xxxxxxxx`，W-10）。
   *
   * 只是「上次看的是哪个」，不是鉴权依据：目标不存在（被删 / 恢复前）时
   * 面板回落到工作区列表，不报错。
   */
  aiLastWorkspace?: string
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  language: 'auto',
  fontSize: 13,
  accentOn: true,
  defaultEngine: 'cm',
  wordWrap: false,
  panelWidth: 440,
  drawerWidth: 264,
  checks: { ...DEFAULT_CHECKS },
  spellIgnore: [],
  mdRules: {},
  // 与 providers/mdLint.ts 的 DEFAULT_MAX_LINE 保持一致；设置层不依赖检查实现
  mdLineLength: 120,
  plantumlRemote: false,
  aiLastWorkspace: '',
}
