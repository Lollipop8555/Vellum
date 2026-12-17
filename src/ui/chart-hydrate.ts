/**
 * Markdown 预览与导出共用的图表渲染入口。
 * 渲染器按需加载：没有图表的文档不下载 mermaid / graphviz / plantuml。
 */
export const DIAGRAM_SELECTOR = '.mermaid-block, .graphviz-block, .plantuml-block'

export async function hydrateDiagrams(
  body: HTMLElement,
  theme: 'dark' | 'light',
  isAlive: () => boolean = () => true,
): Promise<void> {
  if (body.querySelector('.mermaid-block')) {
    const { renderMermaidBlocks } = await import('./mermaid')
    if (!isAlive()) return
    await renderMermaidBlocks(body, theme)
  }
  if (body.querySelector('.graphviz-block')) {
    const { renderGraphvizBlocks } = await import('./graphviz')
    if (!isAlive()) return
    await renderGraphvizBlocks(body, theme)
  }
  if (body.querySelector('.plantuml-block')) {
    const { renderPlantumlBlocks } = await import('./plantuml')
    if (!isAlive()) return
    await renderPlantumlBlocks(body, theme)
  }
}
