/**
 * 同源嵌入 global-nuclear-globe/index.html 后的外壳收敛与 iframe 自适应高度。
 * 只通过 iframe contentDocument 调整外壳显示与样式，不修改内嵌页面源码文件。
 */
const MIN_FRAME_HEIGHT = 480
const MAX_FRAME_HEIGHT = 2600
const FRAME_BOTTOM_GAP = 4

/**
 * 隐藏嵌入页自带的门户头部，并把页面外壳收紧到仅保留全球态势主体与底部来源条。
 * 返回主内容容器（.portal-main）便于后续测高。
 */
export function hideGlobePortalShell(doc: Document): HTMLElement | null {
  const selectors = ['.portal-utility', '.portal-header', '.overview-strip', '.section-head']
  selectors.forEach((sel) => {
    doc.querySelectorAll(sel).forEach((el) => {
      ;(el as HTMLElement).style.display = 'none'
    })
  })
  const main = doc.querySelector('.portal-main') as HTMLElement | null
  if (main) {
    main.style.padding = '0'
    main.style.margin = '0'
  }
  const shell = doc.getElementById('portal-shell')
  if (shell) {
    shell.style.minHeight = '0'
    shell.style.background = 'transparent'
  }
  doc.body.style.background = 'transparent'
  // 由外层页面承接滚动：内嵌页面自身不再出现纵向/横向滚动条
  doc.body.style.overflowX = 'hidden'
  doc.body.style.overflowY = 'hidden'
  if (doc.documentElement) doc.documentElement.style.overflow = 'hidden'
  return main
}

/**
 * 按同源内容实际高度同步 iframe 高度（含底部来源条），使用 rAF 合并测量、
 * ResizeObserver 监听内容区/页脚变化，并只设置整数像素高度避免测量-设高循环。
 * 返回清理函数，在 iframe 卸载或组件卸载时调用。
 */
export function syncGlobeFrameHeight(iframe: HTMLIFrameElement): () => void {
  const win = iframe.contentWindow
  const doc = iframe.contentDocument
  if (!win || !doc) return () => {}

  const initialMain = hideGlobePortalShell(doc)
  if (!initialMain) return () => {}

  let disposed = false
  let rafId = 0
  let lastHeight = 0

  const measure = () => {
    if (disposed) return
    const main = doc.querySelector('.portal-main') as HTMLElement | null
    if (!main) return
    const rect = main.getBoundingClientRect()
    const contentHeight = Math.max(rect.height, main.offsetHeight, main.scrollHeight)
    if (!Number.isFinite(contentHeight) || contentHeight <= 0) return
    const nextHeight = Math.max(
      MIN_FRAME_HEIGHT,
      Math.min(MAX_FRAME_HEIGHT, Math.ceil(contentHeight) + FRAME_BOTTOM_GAP),
    )
    if (Math.abs(nextHeight - lastHeight) >= 1) {
      lastHeight = nextHeight
      iframe.style.height = `${nextHeight}px`
    }
  }

  const schedule = () => {
    if (disposed) return
    if (typeof win.requestAnimationFrame !== 'function') {
      measure()
      return
    }
    if (rafId) return
    rafId = win.requestAnimationFrame(() => {
      rafId = 0
      measure()
    })
  }

  schedule()

  // ResizeObserver 仅观察内容节点（不观察 html/body，避免 iframe 高度变化导致回环）
  const IframeResizeObserver = (
    win as unknown as { ResizeObserver?: typeof ResizeObserver }
  ).ResizeObserver
  let resizeObserver: ResizeObserver | null = null
  if (IframeResizeObserver) {
    resizeObserver = new IframeResizeObserver(() => schedule())
    const targets = doc.querySelectorAll(
      '.portal-main, .embedded-grid, .embedded-footer, .side-panels, .globe-viewport',
    )
    targets.forEach((el) => resizeObserver?.observe(el))
  }

  win.addEventListener('resize', schedule)
  window.addEventListener('resize', schedule)

  // 字体/首屏异步渲染完成后补测几次；均在清理时取消
  const timers: number[] = [120, 450, 1200].map((ms) => window.setTimeout(schedule, ms))
  try {
    if (doc.fonts && typeof doc.fonts.ready?.then === 'function') {
      doc.fonts.ready.then(() => schedule()).catch(() => undefined)
    }
  } catch {
    /* 忽略字体加载监听失败 */
  }

  return () => {
    disposed = true
    if (rafId) {
      try {
        win.cancelAnimationFrame(rafId)
      } catch {
        /* iframe 可能已销毁 */
      }
      rafId = 0
    }
    timers.forEach((t) => window.clearTimeout(t))
    resizeObserver?.disconnect()
    try {
      win.removeEventListener('resize', schedule)
    } catch {
      /* 忽略 */
    }
    window.removeEventListener('resize', schedule)
  }
}
