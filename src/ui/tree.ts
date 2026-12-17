/**
 * 文件树渲染层。
 *
 * 只消费 NodeRecord + TreeIndex，不碰 IndexedDB、不碰内容（不变式 1）。
 * 重命名是受控的：是否处于编辑态由调用方的 renamingId 决定，
 * 这样全量重建也不会丢失交互状态。
 */
import { t } from '../i18n'
import { formatBytes } from '../shell/largefile'
import { canMoveInto, isFile, isFolder, nodePath, type TreeIndex } from '../shell/tree'
import { visibleHeight, visibleWidth } from './viewport'
import type { NodeRecord } from '../types'

export interface TreeHandlers {
  open(id: string): void
  toggle(folderId: string): void
  requestRename(id: string): void
  /** 返回 true 表示成功，落库与刷新由调用方负责 */
  rename(id: string, name: string): Promise<boolean>
  /** Esc 放弃编辑：由调用方清掉 renamingId，否则输入框会留在原地 */
  cancelRename(id: string): void
  /** Cmd/Ctrl+Click 切换单项，Shift+Click 选连续区间 */
  select(id: string, mode: 'toggle' | 'range'): void
  move(id: string): void
  /** 拖拽落点（P4）：把 id 移到 parentId 下，null = 根目录 */
  drop(id: string, parentId: string | null): void
  trash(id: string): void
  compare(id: string): void
  /** 文件夹批量导出为 zip；文件走单文件导出即可 */
  exportNode(id: string): void
  /** 在这个文件夹里新建（文件夹菜单里的「新建文件 / 新建文件夹」） */
  create(parentId: string, kind: 'file' | 'folder'): void
  /** 用浏览器新标签页打开；那个文件已在别处开着时切过去 */
  openTab(id: string): void
  /** 是否已有别的标签页开着它：菜单文案据此改写 */
  elsewhere(id: string): Promise<boolean>
  /** 刷新从 URL 导入的文件；下载、快照与覆盖保护由调用方负责 */
  refreshRemote(id: string): void
  /** 更改链接文件的来源地址（不立即下载） */
  changeRemoteSource(id: string): void
  /** AI 授权（S3）：授权给 AI / 取消授权；是否已授权决定菜单显示哪一项 */
  grantAi(id: string): void
  isGranted(id: string): boolean
  revokeAi(id: string): void
}

export interface TreeOptions {
  index: TreeIndex
  currentId: string | null
  expanded: Set<string>
  filter: string
  renamingId: string | null
  /** 当前文件是否未保存；其它节点没有会话态 */
  dirtyId: string | null
  /** 多选（§13.2）；只影响显示，真正的状态在 AppState 里 */
  selection: Set<string>
  /** 正在刷新远程内容的文件 id，行内刷新图标据此显示进度 */
  refreshingIds: ReadonlySet<string>
  /** 每个工作区各有几条会话（W-S4 徽标 tooltip）。拿不到时显示通用文案，不阻塞渲染 */
  workspaceSessions?: ReadonlyMap<string, number>
  handlers: TreeHandlers
}

export function renderTree(host: HTMLElement, opts: TreeOptions): void {
  host.innerHTML = ''

  if (opts.filter.trim()) {
    renderSearchHits(host, opts)
    return
  }
  if (!opts.index.roots.length) {
    host.appendChild(emptyNote(t('list.empty')))
    return
  }
  walk(host, opts.index.roots, 0, opts)
}

function walk(host: HTMLElement, nodes: NodeRecord[], depth: number, opts: TreeOptions): void {
  for (const node of nodes) {
    host.appendChild(renderRow(node, depth, opts))
    if (node.kind === 'folder' && opts.expanded.has(node.id)) {
      walk(host, opts.index.children.get(node.id) ?? [], depth + 1, opts)
    }
  }
}

/** 搜索命中时平铺展示，副标题给出完整路径，方便区分同名文件 */
function renderSearchHits(host: HTMLElement, opts: TreeOptions): void {
  const q = opts.filter.trim().toLowerCase()
  const hits = [...opts.index.byId.values()]
    .filter((n) => n.deletedAt === null)
    .filter((n) => n.name.toLowerCase().includes(q) || nodePath(opts.index, n.id).toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))

  if (!hits.length) {
    host.appendChild(emptyNote(t('list.empty')))
    return
  }
  for (const n of hits) host.appendChild(renderRow(n, 0, opts, nodePath(opts.index, n.id)))
}

function renderRow(
  node: NodeRecord,
  depth: number,
  opts: TreeOptions,
  pathHint = '',
): HTMLElement {
  const row = document.createElement('div')
  row.className = 'list-item tree-row'
  row.dataset.id = node.id
  row.dataset.kind = node.kind
  row.style.setProperty('--depth', String(depth))
  row.classList.toggle('is-current', node.id === opts.currentId)
  row.classList.toggle('is-selected', opts.selection.has(node.id))
  // 空文件淡化 + 空标记（§6），正在编辑的当前文件不算「空」，否则打字时会闪
  const empty = node.kind === 'file' && node.size === 0 && node.id !== opts.dirtyId
  row.classList.toggle('is-empty', empty)
  if (node.kind === 'folder') row.classList.toggle('is-open', opts.expanded.has(node.id))

  row.addEventListener('pointerdown', (e) => beginDrag(e, node, opts, row))

  // 右键弹出和 ⋯ 同一个菜单，落点在鼠标处：列表上直接右键是最顺手的路径
  row.addEventListener('contextmenu', (e) => {
    // 重命名输入框里右键要的是系统菜单（复制/粘贴）
    if ((e.target as HTMLElement).closest('input')) return
    e.preventDefault()
    showMenu(node, opts, { x: e.clientX, y: e.clientY, align: 'left' })
  })

  // 层级引导线：每层一条竖线，靠占位块撑出缩进，比单纯 padding 更容易看清从属
  for (let i = 0; i < depth; i += 1) {
    const guide = document.createElement('span')
    guide.className = 'tree-guide'
    guide.setAttribute('aria-hidden', 'true')
    row.appendChild(guide)
  }

  // 折叠箭头；文件留同宽占位，避免名称左右跳动
  const open = node.kind === 'folder' && opts.expanded.has(node.id)
  const twisty = document.createElement('button')
  twisty.type = 'button'
  twisty.className = 'tree-twisty'
  if (node.kind === 'folder') {
    // 用 SVG 折角而不是 ▸/▾：9px 的字形在暗色背景上基本看不见
    twisty.classList.toggle('is-open', open)
    twisty.setAttribute('aria-expanded', String(open))
    twisty.innerHTML =
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
      '<path d="M6.1 3.6 10.6 8l-4.5 4.4" fill="none" stroke="currentColor" stroke-width="1.9" ' +
      'stroke-linecap="round" stroke-linejoin="round"/></svg>'
  }
  twisty.tabIndex = node.kind === 'folder' ? 0 : -1
  twisty.addEventListener('click', (e) => {
    e.stopPropagation()
    if (node.kind === 'folder') opts.handlers.toggle(node.id)
    else opts.handlers.open(node.id)
  })
  row.appendChild(twisty)

  const main = document.createElement('div')
  main.className = 'item-main'
  main.addEventListener('click', (e) => {
    if (opts.renamingId) return
    // 带修饰键就是选，不带才是打开/展开（§13.2）
    if (e.metaKey || e.ctrlKey) {
      e.preventDefault()
      opts.handlers.select(node.id, 'toggle')
      return
    }
    if (e.shiftKey) {
      e.preventDefault()
      opts.handlers.select(node.id, 'range')
      return
    }
    if (node.kind === 'folder') opts.handlers.toggle(node.id)
    else opts.handlers.open(node.id)
  })
  main.addEventListener('dblclick', () => {
    if (opts.renamingId !== node.id) opts.handlers.requestRename(node.id)
  })

  const title = document.createElement('div')
  title.className = 'item-title'

  const icon = document.createElement('span')
  icon.className = 'tree-icon'
  icon.textContent = node.kind === 'folder' ? (opts.expanded.has(node.id) ? '📂' : '📁') : '📄'
  title.appendChild(icon)

  if (opts.renamingId === node.id) {
    title.appendChild(buildRenameInput(node, opts))
  } else {
    const name = document.createElement('span')
    name.className = 'tree-name'
    fillHits(name, node.name, opts.filter)
    title.appendChild(name)
    if (node.id === opts.dirtyId) {
      const dot = document.createElement('span')
      dot.className = 'item-dot'
      title.appendChild(dot)
    }
    if (isFile(node) && node.remote) {
      const remote = document.createElement('span')
      remote.className = 'tree-link'
      remote.title = t('tree.remoteSource', { url: node.remote.url })
      remote.setAttribute('aria-label', remote.title)
      remote.innerHTML =
        '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
        '<path d="M6.5 9.5a2.8 2.8 0 0 1 0-4l1.3-1.3a2.8 2.8 0 0 1 4 4l-.8.8' +
        'M9.5 6.5a2.8 2.8 0 0 1 0 4l-1.3 1.3a2.8 2.8 0 0 1-4-4l.8-.8" ' +
        'fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>'
      title.appendChild(remote)
    }
    if (empty) {
      const mark = document.createElement('span')
      mark.className = 'item-empty'
      mark.textContent = t('list.emptyMark')
      title.appendChild(mark)
    }
    // 工作区徽标（W-S4）：只认节点上的 aiWorkspace，不额外查询 —— 渲染层不碰库
    if (node.kind === 'folder' && node.aiWorkspace) {
      const badge = document.createElement('span')
      badge.className = 'tree-badge-ai'
      badge.textContent = 'AI'
      const count = opts.workspaceSessions?.get(node.aiWorkspace.id)
      badge.title =
        count === undefined ? t('ai.ws.badgeTip') : t('ai.ws.badgeTipCount', { n: count })
      title.appendChild(badge)
    }
  }
  main.appendChild(title)

  const sub = document.createElement('div')
  sub.className = 'list-sub'
  if (pathHint) fillHits(sub, pathHint, opts.filter)
  else sub.textContent = subtitleOf(node, opts)
  main.appendChild(sub)
  row.appendChild(main)

  if (isFile(node) && node.remote) {
    const refresh = document.createElement('button')
    refresh.type = 'button'
    refresh.className = `tree-refresh icon-only${opts.refreshingIds.has(node.id) ? ' is-spinning' : ''}`
    refresh.disabled = opts.refreshingIds.has(node.id)
    refresh.title = t('tree.remoteRefreshTip', { name: node.name })
    refresh.setAttribute('aria-label', refresh.title)
    refresh.innerHTML =
      '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
      '<path d="M13 8a5 5 0 1 1-1.45-3.54M13 3.4v3.1h-3.1" fill="none" stroke="currentColor" ' +
      'stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    refresh.addEventListener('click', (e) => {
      e.stopPropagation()
      opts.handlers.refreshRemote(node.id)
    })
    row.appendChild(refresh)
  }

  const more = document.createElement('button')
  more.type = 'button'
  more.className = 'tree-more icon-only'
  more.textContent = '⋯'
  more.title = t('action.more')
  more.addEventListener('click', (e) => {
    e.stopPropagation()
    const r = more.getBoundingClientRect()
    showMenu(node, opts, { x: r.right, y: r.bottom + 4, align: 'right' })
  })
  row.appendChild(more)

  return row
}

function subtitleOf(node: NodeRecord, opts: TreeOptions): string {
  if (isFile(node)) return `${formatBytes(node.size)} · ${formatTime(node.updatedAt)}`
  const kids = opts.index.children.get(node.id) ?? []
  return kids.length ? t('list.itemCount', { n: kids.length }) : t('list.folderEmpty')
}

function buildRenameInput(node: NodeRecord, opts: TreeOptions): HTMLInputElement {
  const input = document.createElement('input')
  input.className = 'tree-rename'
  input.value = node.name
  input.spellcheck = false
  input.title = t('rename.hint')

  // 全量重建后再拿焦点，否则会被 innerHTML='' 抹掉
  queueMicrotask(() => {
    input.focus()
    const dot = input.value.lastIndexOf('.')
    input.setSelectionRange(0, dot > 0 ? dot : input.value.length)
  })

  let settled = false
  /**
   * 收工：改过名就交给 `rename`（成功 / 非法 / 重名都由 `commitRename` 自己清 `renamingId`），
   * 没改动或按 Esc 放弃就本地退出编辑态 —— 只 blur 不退出的话，输入框会一直搭在树里，
   * 用户以为还得再按一次 Esc 才能关掉。
   */
  const finish = (save: boolean) => {
    if (settled) return
    settled = true
    const next = input.value
    if (save && next !== node.name) {
      void opts.handlers.rename(node.id, next)
      return
    }
    input.value = node.name
    opts.handlers.cancelRename(node.id)
  }

  input.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Enter') {
      e.preventDefault()
      finish(true)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      finish(false)
    }
  })
  // 失去焦点即收工：点空白、点别的文件、切面板都算，不必先按 Esc。
  // 但要躲开「列表重建把输入框换掉」的假失焦 —— 打开文件、刷新都会重画整棵树，
  // 旧输入框被移除时浏览器也会派发 blur；重建会紧接着画出新输入框并聚焦它。
  // 所以等一帧再问「现在焦点在谁身上」，落在新的重命名框上就当作没离开过。
  input.addEventListener('blur', () => {
    requestAnimationFrame(() => {
      const active = document.activeElement
      if (active instanceof HTMLInputElement && active.classList.contains('tree-rename')) return
      finish(true)
    })
  })
  input.addEventListener('click', (e) => e.stopPropagation())
  input.addEventListener('dblclick', (e) => e.stopPropagation())
  return input
}

/* ---------------------------------------------------------------- 回收站 */

export interface TrashHandlers {
  restore(id: string): void
  purge(id: string): void
}

export interface TrashMeta {
  /** 该节点下还挂着多少子项：软删除只标记顶层，子项仍在它名下 */
  childCount(id: string): number
  /** 删除前的完整路径，用于悬停提示 */
  pathOf(id: string): string
}

export function renderTrashList(
  host: HTMLElement,
  nodes: NodeRecord[],
  handlers: TrashHandlers,
  meta?: TrashMeta,
): void {
  host.innerHTML = ''
  if (!nodes.length) {
    host.appendChild(emptyNote(t('list.trashEmpty')))
    return
  }

  // §9.4：回收站要有条数与 sum(size)，否则用户不知道清空会丢多少
  const total = nodes.reduce((sum, n) => sum + (n.kind === 'file' ? n.size : 0), 0)
  const summary = document.createElement('div')
  summary.className = 'trash-summary'
  summary.textContent = t('list.trashSummary', { n: nodes.length, size: formatBytes(total) })
  host.appendChild(summary)

  for (const node of nodes) {
    const row = document.createElement('div')
    row.className = 'list-item tree-row is-trash'
    row.dataset.id = node.id
    row.dataset.kind = node.kind
    if (meta) row.title = meta.pathOf(node.id)

    const main = document.createElement('div')
    main.className = 'item-main'

    const title = document.createElement('div')
    title.className = 'item-title'
    const icon = document.createElement('span')
    icon.className = 'tree-icon'
    icon.textContent = node.kind === 'folder' ? '📁' : '📄'
    title.appendChild(icon)

    const name = document.createElement('span')
    name.className = 'tree-name'
    name.textContent = node.name
    title.appendChild(name)
    main.appendChild(title)

    const sub = document.createElement('div')
    sub.className = 'list-sub'
    if (node.kind === 'file') {
      sub.textContent = `${formatBytes(node.size)} · ${formatTime(node.deletedAt ?? node.updatedAt)}`
    } else {
      const kids = meta ? meta.childCount(node.id) : 0
      sub.textContent = kids ? t('list.itemCount', { n: kids }) : t('list.folderEmpty')
    }
    main.appendChild(sub)
    row.appendChild(main)

    const actions = document.createElement('div')
    actions.className = 'tree-actions'
    const restore = document.createElement('button')
    restore.type = 'button'
    restore.className = 'btn btn-ghost'
    restore.textContent = t('action.restore')
    restore.addEventListener('click', (e) => {
      e.stopPropagation()
      handlers.restore(node.id)
    })
    const purge = document.createElement('button')
    purge.type = 'button'
    purge.className = 'btn btn-ghost is-danger'
    purge.textContent = t('action.deleteForever')
    purge.addEventListener('click', (e) => {
      e.stopPropagation()
      handlers.purge(node.id)
    })
    actions.append(restore, purge)
    row.appendChild(actions)

    host.appendChild(row)
  }
}

/* ------------------------------------------------------------------ 菜单 */

interface MenuItem {
  /** 需要事后改文案的项（例如探测到别的标签页已打开） */
  key?: string
  label: string
  danger?: boolean
  run(): void
}

/** 菜单出现的位置：⋯ 按钮右对齐，右键则落在指针处 */
interface MenuPoint {
  x: number
  y: number
  align: 'left' | 'right'
}

let openMenu: HTMLElement | null = null
/** 挂在 document 上的外部点击监听，关菜单时要一起摘掉，否则会误伤下一次菜单 */
let menuAway: ((e: PointerEvent) => void) | null = null

export function closeTreeMenu(): void {
  if (menuAway) {
    document.removeEventListener('pointerdown', menuAway)
    menuAway = null
  }
  openMenu?.remove()
  openMenu = null
}

function placeMenu(menu: HTMLElement, at: MenuPoint): void {
  const left = at.align === 'right' ? at.x - menu.offsetWidth : at.x
  // 用可见宽高夹取：移动端 innerHeight 比眼睛看到的那块大，按它会算出屏幕外的位置
  menu.style.left = `${Math.max(8, Math.min(left, visibleWidth() - menu.offsetWidth - 8))}px`
  menu.style.top = `${Math.max(8, Math.min(at.y, visibleHeight() - menu.offsetHeight - 8))}px`
}

function showMenu(node: NodeRecord, opts: TreeOptions, at: MenuPoint): void {
  closeTreeMenu()

  const items: (MenuItem | { sep: true })[] = []
  // 文件夹菜单的第一组是「往里建」：对着文件夹点开菜单，多半就是想往这层塞东西
  if (isFolder(node)) {
    items.push(
      { label: t('action.newFile'), run: () => opts.handlers.create(node.id, 'file') },
      { label: t('action.newFolder'), run: () => opts.handlers.create(node.id, 'folder') },
      { sep: true },
    )
  }
  const workspace = node.kind === 'folder' ? node.aiWorkspace : undefined
  items.push(
    { label: t('action.rename'), run: () => opts.handlers.requestRename(node.id) },
    { label: t('action.move'), run: () => opts.handlers.move(node.id) },
  )
  // 工作区文件夹不提供「授权 / 取消授权」：授权该挂在工作区的 grants 上（由面板管理），
  // 也不提供「取消 AI 标记」—— 标记没了，它的会话就变成不可达的孤儿（W-09）
  if (!workspace) {
    items.push(
      opts.handlers.isGranted(node.id)
        ? { label: t('action.revokeAi'), run: () => opts.handlers.revokeAi(node.id) }
        : { label: t('action.grantAi'), run: () => opts.handlers.grantAi(node.id) },
    )
  }
  if (isFile(node)) {
    if (node.remote) {
      items.push({
        label: t('action.refreshRemote'),
        run: () => opts.handlers.refreshRemote(node.id),
      })
      items.push({
        label: t('action.changeRemoteSource'),
        run: () => opts.handlers.changeRemoteSource(node.id),
      })
    }
    items.push(
      { key: 'tab', label: t('action.openTab'), run: () => opts.handlers.openTab(node.id) },
      { label: t('action.compare'), run: () => opts.handlers.compare(node.id) },
    )
  } else {
    items.push({ label: t('action.exportFolder'), run: () => opts.handlers.exportNode(node.id) })
  }
  // 工作区的删除走同一套软删（进回收站、会话保留），只是名字得说清楚删的是什么
  items.push({
    label: workspace ? t('ai.ws.delete') : t('action.trash'),
    danger: true,
    run: () => opts.handlers.trash(node.id),
  })

  const menu = document.createElement('div')
  menu.className = 'tree-menu'
  const byKey = new Map<string, HTMLButtonElement>()
  for (const it of items) {
    if ('sep' in it) {
      const line = document.createElement('div')
      line.className = 'tree-menu-sep'
      menu.appendChild(line)
      continue
    }
    const b = document.createElement('button')
    b.type = 'button'
    b.className = `tree-menu-item${it.danger ? ' is-danger' : ''}`
    b.textContent = it.label
    if (it.key) byKey.set(it.key, b)
    b.addEventListener('click', (e) => {
      e.stopPropagation()
      closeTreeMenu()
      it.run()
    })
    menu.appendChild(b)
  }

  document.body.appendChild(menu)
  placeMenu(menu, at)
  openMenu = menu

  menuAway = (e: PointerEvent) => {
    if (menu.contains(e.target as Node)) return
    closeTreeMenu()
  }
  // 打开菜单的那次 pointerdown 已经过去了，挂到下一个 tick，否则立刻自关
  setTimeout(() => {
    if (openMenu === menu) document.addEventListener('pointerdown', menuAway!)
  })

  // 别的标签页已经开着这个文件：改说「切过去」，别让人以为要再开一个。
  // 探测有延迟，先按「新开」显示，回来了再改字并重新贴边。
  if (isFile(node)) {
    void opts.handlers.elsewhere(node.id).then((open) => {
      const b = byKey.get('tab')
      if (!open || !b || !b.isConnected) return
      b.textContent = t('action.focusTab')
      b.title = t('action.focusTabHint')
      placeMenu(menu, at)
    })
  }
}

/* ---------------------------------------------------------------- 搜索高亮 */

/**
 * 把命中片段包进 <mark>（O24）。
 * 只做大小写不敏感的子串匹配，与搜索过滤口径一致；路径里的 `api/readme` 也能命中。
 */
function fillHits(host: HTMLElement, text: string, filter: string): void {
  const q = filter.trim().toLowerCase()
  host.textContent = ''
  if (!q) {
    host.textContent = text
    return
  }
  const lower = text.toLowerCase()
  let at = 0
  for (;;) {
    const hit = lower.indexOf(q, at)
    if (hit < 0) {
      if (at < text.length) host.append(text.slice(at))
      return
    }
    if (hit > at) host.append(text.slice(at, hit))
    const mark = document.createElement('mark')
    mark.textContent = text.slice(hit, hit + q.length)
    host.append(mark)
    at = hit + q.length
  }
}

/* ------------------------------------------------------------ 拖拽移动（P4） */

// 用 Pointer Events 自绘而不是 HTML5 DnD：需要插入位置指示线，
// 且 DnD 在触屏上完全没有统一行为。落点判定仍走 canMoveInto，非法目标不画指示线。

type DropMode = 'into' | 'before' | 'after' | 'root' | 'invalid'

interface DropPlan {
  mode: DropMode
  parentId: string | null
  row: HTMLElement | null
}

interface DragState {
  id: string
  opts: TreeOptions
  source: HTMLElement
  startX: number
  startY: number
  active: boolean
  ghost: HTMLElement | null
  plan: DropPlan | null
}

let drag: DragState | null = null

function beginDrag(e: PointerEvent, node: NodeRecord, opts: TreeOptions, row: HTMLElement): void {
  if (e.button !== 0 || opts.renamingId) return
  if ((e.target as HTMLElement).closest('button, input')) return
  drag = {
    id: node.id,
    opts,
    source: row,
    startX: e.clientX,
    startY: e.clientY,
    active: false,
    ghost: null,
    plan: null,
  }
  document.addEventListener('pointermove', onDragMove)
  document.addEventListener('pointerup', onDragUp)
  document.addEventListener('pointercancel', onDragCancel)
}

function onDragMove(e: PointerEvent): void {
  const d = drag
  if (!d) return
  if (!d.active) {
    if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 5) return
    d.active = true
    d.source.classList.add('is-dragging')
    document.body.classList.add('is-tree-dragging')
    d.ghost = buildGhost(d.source)
    document.body.appendChild(d.ghost)
  }
  if (d.ghost) d.ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 8}px)`
  paintDrop(d, e.clientX, e.clientY)
}

function onDragUp(): void {
  const d = drag
  cleanupDrag()
  if (!d || !d.active) return
  // 拖完松手会补一个 click，不能让它顺手把文件打开
  swallowNextClick()
  const plan = d.plan
  if (!plan || plan.mode === 'invalid') return
  const current = d.opts.index.byId.get(d.id)?.parentId ?? null
  if (current === plan.parentId) return
  d.opts.handlers.drop(d.id, plan.parentId)
}

function onDragCancel(): void {
  cleanupDrag()
}

function cleanupDrag(): void {
  document.removeEventListener('pointermove', onDragMove)
  document.removeEventListener('pointerup', onDragUp)
  document.removeEventListener('pointercancel', onDragCancel)
  if (!drag) return
  drag.source.classList.remove('is-dragging')
  drag.ghost?.remove()
  document.body.classList.remove('is-tree-dragging')
  drag.source.closest('.drawer-list')?.classList.remove('is-drop-root')
  clearDropMarks()
  drag = null
}

function clearDropMarks(): void {
  document
    .querySelectorAll<HTMLElement>('.tree-row.is-drop-into, .tree-row.is-drop-before, .tree-row.is-drop-after')
    .forEach((r) => r.classList.remove('is-drop-into', 'is-drop-before', 'is-drop-after'))
}

function buildGhost(source: HTMLElement): HTMLElement {
  const ghost = source.cloneNode(true) as HTMLElement
  ghost.classList.remove('is-current', 'is-selected', 'is-dragging')
  ghost.classList.add('tree-drag-ghost')
  ghost.style.width = `${source.getBoundingClientRect().width}px`
  // 用 transform 跟随指针，避免每帧改 left/top 触发重排
  ghost.style.left = '0'
  ghost.style.top = '0'
  return ghost
}

function paintDrop(d: DragState, x: number, y: number): void {
  clearDropMarks()
  const listEl = d.source.closest('.drawer-list')
  listEl?.classList.remove('is-drop-root')

  const el = document.elementFromPoint(x, y) as HTMLElement | null
  const rowEl = el?.closest<HTMLElement>('.tree-row') ?? null
  const plan = resolveDrop(d, rowEl, Boolean(el?.closest('.drawer-list')), y)
  d.plan = plan

  if (plan.mode === 'root') listEl?.classList.add('is-drop-root')
  if (!plan.row) return
  if (plan.mode === 'into') plan.row.classList.add('is-drop-into')
  if (plan.mode === 'before') plan.row.classList.add('is-drop-before')
  if (plan.mode === 'after') plan.row.classList.add('is-drop-after')
}

function resolveDrop(d: DragState, rowEl: HTMLElement | null, inList: boolean, y: number): DropPlan {
  const index = d.opts.index
  const invalid: DropPlan = { mode: 'invalid', parentId: null, row: null }

  if (!rowEl) {
    if (!inList) return invalid
    return { mode: 'root', parentId: null, row: null }
  }
  const target = rowEl.dataset.id ? index.byId.get(rowEl.dataset.id) : undefined
  if (!target || target.id === d.id) return invalid

  // 文件夹：整行就是「移入这里」的靶点
  if (target.kind === 'folder') {
    if (!canMoveInto(index, d.id, target.id)) return invalid
    return { mode: 'into', parentId: target.id, row: rowEl }
  }

  // 文件：按行中线分「之前 / 之后」；排序仍按 name，落点只是同层归属
  const parentId = target.parentId
  if (!canMoveInto(index, d.id, parentId)) return invalid
  const rect = rowEl.getBoundingClientRect()
  const mode: DropMode = y < rect.top + rect.height / 2 ? 'before' : 'after'
  return { mode, parentId, row: rowEl }
}

/**
 * 只吞掉紧跟着松手的那一下 click。
 *
 * 早先是用 400ms 时间窗拦截 document 上的 click，结果拖完 0.4 秒内
 * 任何一次真实点击都被吞掉（点文件没反应），像是拖完就坏了。
 * 改成一次性标记：吞掉下一发 click 立刻复位，下一发一定来自新的按下。
 */
let swallowClick = false

document.addEventListener(
  'click',
  (e) => {
    if (!swallowClick) return
    swallowClick = false
    e.stopPropagation()
    e.preventDefault()
  },
  true,
)

// 新手势开始就一定不是那次拖拽的补发 click，立刻复位兜底
document.addEventListener('pointerdown', () => {
  swallowClick = false
}, true)

function swallowNextClick(): void {
  swallowClick = true
}

/* ------------------------------------------------------------------ 小工具 */

function emptyNote(text: string): HTMLElement {
  const p = document.createElement('div')
  p.className = 'list-empty'
  p.textContent = text
  return p
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
