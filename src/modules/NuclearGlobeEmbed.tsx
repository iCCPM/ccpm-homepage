import { useCallback, useEffect, useRef } from 'react'
import { syncGlobeFrameHeight } from '../lib/globeFrame'

const EMBED_SRC = '/global-nuclear-globe/index.html'
const STANDALONE_SRC = '/global-nuclear-globe/index.html?mode=standalone'

export function NuclearGlobeEmbed({
  action,
}: {
  action?: React.ReactNode
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const cleanupRef = useRef<(() => void) | null>(null)

  useEffect(
    () => () => {
      cleanupRef.current?.()
      cleanupRef.current = null
    },
    [],
  )

  const onLoad = useCallback(() => {
    const iframe = iframeRef.current
    const win = iframe?.contentWindow
    const doc = iframe?.contentDocument
    if (!iframe || !win || !doc) return

    try {
      const url = new URL(win.location.href)
      if (url.searchParams.get('mode') === 'standalone') {
        window.location.assign(STANDALONE_SRC)
        return
      }
    } catch {
      return
    }

    cleanupRef.current?.()
    cleanupRef.current = syncGlobeFrameHeight(iframe)

    doc.querySelectorAll('.js-go-standalone').forEach((btn) => {
      btn.addEventListener(
        'click',
        (ev) => {
          ev.preventDefault()
          ev.stopPropagation()
          window.location.assign(STANDALONE_SRC)
        },
        true,
      )
    })
  }, [])

  return (
    <section className="hero-global" id="global">
      <div className="hero-global-intro">
        <div>
          <h2>全球态势</h2>
        </div>
        <div className="module-head-side module-head-side-row">
          <span className="module-helper">嵌入全球核电机组 3D 球体 · 可拖动旋转</span>
          {action}
          <div className="example-banner">示例数据，非生产数据</div>
        </div>
      </div>
      <div className="nuclear-globe-embed">
        <iframe
          ref={iframeRef}
          className="nuclear-globe-frame"
          title="全球核电机组 3D 态势"
          src={EMBED_SRC}
          onLoad={onLoad}
        />
      </div>
      <p className="globe-source">
        球体机组台账来自本地 IAEA PRIS 公开导出快照，尚未核验为集团生产数据，按示例数据使用。口径：开工至首次并网。独立页：
        <a href={STANDALONE_SRC}>index.html?mode=standalone</a>
      </p>
    </section>
  )
}
