import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react'
import {
  client,
  type MethodologyCase,
  type MethodologyDimension,
  type MethodologyFileMeta,
  type MethodologyGateId,
  type MethodologyPublicResponse,
  type MethodologyWordPreviewResponse,
  type MethodologyXlsxPreviewResponse,
  type SessionUser,
} from '../api/client'
import { ExampleBanner } from '../components/ProvenanceNote'
import { navigate } from '../lib/router'
import {
  METHODOLOGY_CASE_TYPE_LABELS,
  METHODOLOGY_GATE_LABELS,
  METHODOLOGY_VISIBILITY_LABELS,
  isSafeInternalHref,
  methodologyGroupOf,
  type MethodologyCaseType,
  type MethodologyGroupId,
} from '../../shared/three-principles'
import './three-principles.css'

/* ============================================================================
 * 三平三高三优 · 方法论与成果专题（独立路由 /methodology/three-principles）
 * - 图形优先：纯矢量 SVG 九维交互架构图（三高 × 三平 → 三优）
 * - 5 大门禁准备成熟度评估成果：制度文档 PDF/Word + 成熟度计算表 .xlsx 受控预览/下载
 * - 正面标杆 vs 反面警示双栏对照；维度联动筛选；分级可见由服务端强制拦截
 * - 完全离线：无外链字体 / 图片 / CDN / 第三方预览服务
 * ========================================================================== */

type GateFilter = 'all' | 'comprehensive' | 'other' | MethodologyGateId
type CaseTypeFilter = 'all' | MethodologyCaseType

interface GroupStyle {
  color: string
  soft: string
  border: string
  tag: string
}

const GROUP_STYLE: Record<MethodologyGroupId, GroupStyle> = {
  three_high: { color: '#1f5fbf', soft: '#eaf1fb', border: '#c7dbf5', tag: '三高' },
  three_flat: { color: '#0c7c86', soft: '#e6f4f4', border: '#bfe0e2', tag: '三平' },
  three_excellent: { color: '#1f7a4d', soft: '#e7f4ec', border: '#c2e2cf', tag: '三优' },
}

const GROUP_ORDER: MethodologyGroupId[] = ['three_high', 'three_flat', 'three_excellent']
const METHODOLOGY_GROUP_IDS: MethodologyGroupId[] = GROUP_ORDER

function styleOf(groupId: MethodologyGroupId): GroupStyle {
  return GROUP_STYLE[groupId] || GROUP_STYLE.three_high
}

function errorInfo(e: unknown): { status: number; code: string; message: string } {
  const err = e as { status?: number; code?: string; message?: string } | null
  return {
    status: Number(err?.status) || 0,
    code: String(err?.code || ''),
    message: String(err?.message || '请求失败，请稍后重试'),
  }
}

type PreviewState =
  | { kind: 'loading'; file: MethodologyFileMeta }
  | { kind: 'pdf'; file: MethodologyFileMeta; url: string }
  | { kind: 'xlsx'; file: MethodologyFileMeta; preview: MethodologyXlsxPreviewResponse }
  | { kind: 'word'; file: MethodologyFileMeta; preview: MethodologyWordPreviewResponse }
  | { kind: 'error'; file: MethodologyFileMeta; message: string; needLogin: boolean }

interface NoticeState {
  text: string
  tone: 'ok' | 'error'
  needLogin?: boolean
}

/* ------------------------------ 纯矢量九维架构图 ------------------------------ */

function ArchitectureDiagram({
  dimensions,
  selectedId,
  onSelect,
}: {
  dimensions: MethodologyDimension[]
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  const NODE_W = 260
  const NODE_H = 88
  const ROW_Y = [88, 196, 304]
  const ROW_CENTER = ROW_Y.map((y) => y + NODE_H / 2)
  const COLUMNS: Array<{ id: MethodologyGroupId; x: number; label: string; desc: string }> = [
    { id: 'three_high', x: 20, label: '三高', desc: '高质量 · 开工 / 建设 / 投产' },
    { id: 'three_flat', x: 430, label: '三平', desc: '三平施工 · 平衡 / 平顺 / 平稳' },
    { id: 'three_excellent', x: 840, label: '三优', desc: '三优成果 · 综合 / 系统 / 整体' },
  ]

  const grouped = useMemo(() => {
    const map: Record<MethodologyGroupId, MethodologyDimension[]> = {
      three_high: [],
      three_flat: [],
      three_excellent: [],
    }
    for (const dim of dimensions) {
      const gid = METHODOLOGY_GROUP_IDS.includes(dim.groupId)
        ? dim.groupId
        : methodologyGroupOf(dim.id)
      map[gid].push(dim)
    }
    return map
  }, [dimensions])

  const selectedDim = dimensions.find((d) => d.id === selectedId) || null
  const selectedGroup = selectedDim ? selectedDim.groupId : null
  const selectedRow = selectedDim
    ? grouped[selectedGroup as MethodologyGroupId].findIndex((d) => d.id === selectedDim.id)
    : -1

  const curve = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = (x2 - x1) * 0.42
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
  }

  const leftMidPaths: ReactElement[] = []
  const midRightPaths: ReactElement[] = []
  const leftX = 20 + NODE_W
  const midX = 430
  const midRightX = 430 + NODE_W
  const rightX = 840

  grouped.three_high.forEach((_, i) => {
    grouped.three_flat.forEach((__, j) => {
      const active =
        (selectedGroup === 'three_high' && selectedRow === i) ||
        (selectedGroup === 'three_flat' && selectedRow === j)
      const activeColor = selectedGroup === 'three_high' ? '#1f5fbf' : '#0c7c86'
      const marker = active
        ? selectedGroup === 'three_high'
          ? 'tp-arrow-blue'
          : 'tp-arrow-teal'
        : 'tp-arrow-muted'
      leftMidPaths.push(
        <path
          key={`lm-${i}-${j}`}
          d={curve(leftX, ROW_CENTER[i], midX, ROW_CENTER[j])}
          fill="none"
          stroke={active ? activeColor : '#b6c5d6'}
          strokeWidth={active ? 2 : 1.2}
          strokeOpacity={selectedId ? (active ? 0.95 : 0.26) : 0.6}
          markerEnd={`url(#${marker})`}
        />,
      )
    })
  })

  grouped.three_flat.forEach((_, j) => {
    grouped.three_excellent.forEach((__, k) => {
      const active =
        (selectedGroup === 'three_flat' && selectedRow === j) ||
        (selectedGroup === 'three_excellent' && selectedRow === k)
      const activeColor = selectedGroup === 'three_flat' ? '#0c7c86' : '#1f7a4d'
      const marker = active
        ? selectedGroup === 'three_flat'
          ? 'tp-arrow-teal'
          : 'tp-arrow-green'
        : 'tp-arrow-muted'
      midRightPaths.push(
        <path
          key={`mr-${j}-${k}`}
          d={curve(midRightX, ROW_CENTER[j], rightX, ROW_CENTER[k])}
          fill="none"
          stroke={active ? activeColor : '#b6c5d6'}
          strokeWidth={active ? 2 : 1.2}
          strokeOpacity={selectedId ? (active ? 0.95 : 0.26) : 0.6}
          markerEnd={`url(#${marker})`}
        />,
      )
    })
  })

  return (
    <svg
      className="tp-arch-svg"
      viewBox="0 0 1120 412"
      role="group"
      aria-label="三平三高三优九维交互架构图：左列三高、中列三平、右列三优，点击任意维度联动筛选下方成果与正反案例"
    >
      <defs>
        {(
          [
            ['tp-arrow-muted', '#b6c5d6'],
            ['tp-arrow-blue', '#1f5fbf'],
            ['tp-arrow-teal', '#0c7c86'],
            ['tp-arrow-green', '#1f7a4d'],
          ] as const
        ).map(([id, color]) => (
          <marker
            key={id}
            id={id}
            viewBox="0 0 10 10"
            refX="8.6"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.4 L 8.6 5 L 0 8.6 Z" fill={color} />
          </marker>
        ))}
      </defs>

      <text x="20" y="18" className="tp-svg-kicker" fill="#1f5fbf">
        三高 × 三平 → 三优 · 九维交互架构
      </text>
      <text x="1100" y="18" textAnchor="end" className="tp-svg-hint" fill="#6b7785">
        点击维度联动筛选 · 支持键盘 Enter / Space
      </text>

      <g aria-hidden="true">{leftMidPaths}</g>
      <g aria-hidden="true">{midRightPaths}</g>

      {COLUMNS.map((col) => {
        const items = grouped[col.id]
        const st = styleOf(col.id)
        return (
          <g key={col.id}>
            <text x={col.x} y="52" className="tp-svg-group" fill={st.color}>
              {col.label}
            </text>
            <text x={col.x + 40} y="52" className="tp-svg-group-desc" fill="#4b5a6b">
              {col.desc}
            </text>
            {items.map((dim, idx) => {
              const y = ROW_Y[idx] ?? ROW_Y[ROW_Y.length - 1]
              const isSel = selectedId === dim.id
              return (
                <g
                  key={dim.id}
                  className={`tp-node${isSel ? ' is-selected' : ''}`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSel}
                  aria-label={`${st.tag}维度 ${dim.name}：${dim.subtitle}；点击${isSel ? '取消联动筛选' : '联动筛选下方成果与正反案例'}`}
                  onClick={() => onSelect(dim.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelect(dim.id)
                    }
                  }}
                >
                  <rect
                    className="tp-node-box"
                    x={col.x}
                    y={y}
                    width={NODE_W}
                    height={NODE_H}
                    rx={13}
                    fill={isSel ? st.soft : '#ffffff'}
                    stroke={st.color}
                    strokeOpacity={isSel ? 1 : 0.32}
                    strokeWidth={isSel ? 2.4 : 1.3}
                  />
                  <rect
                    x={col.x + 4}
                    y={y + 15}
                    width={4}
                    height={NODE_H - 30}
                    rx={2}
                    fill={st.color}
                    opacity={isSel ? 1 : 0.62}
                    pointerEvents="none"
                  />
                  <text
                    x={col.x + 20}
                    y={y + 23}
                    className="tp-svg-code"
                    fill={st.color}
                    pointerEvents="none"
                  >
                    {st.tag} · 0{idx + 1}
                  </text>
                  <text
                    x={col.x + 20}
                    y={y + 49}
                    className="tp-svg-name"
                    fill="#0b2545"
                    pointerEvents="none"
                  >
                    {dim.name}
                  </text>
                  <text
                    x={col.x + 20}
                    y={y + 69}
                    className="tp-svg-sub"
                    fill="#556270"
                    pointerEvents="none"
                  >
                    {dim.subtitle}
                  </text>
                  {isSel ? (
                    <g
                      transform={`translate(${col.x + NODE_W - 32}, ${y + 14})`}
                      pointerEvents="none"
                    >
                      <circle cx="9" cy="9" r="9" fill={st.color} />
                      <path
                        d="M 5 9.2 L 8 12 L 13 6.4"
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  ) : (
                    <text
                      x={col.x + NODE_W - 16}
                      y={y + 23}
                      textAnchor="end"
                      className="tp-svg-tap"
                      fill={st.color}
                      pointerEvents="none"
                    >
                      筛选
                    </text>
                  )}
                </g>
              )
            })}
          </g>
        )
      })}
    </svg>
  )
}

/* ------------------------------ 页面组件 ------------------------------ */

export function ThreePrinciplesPage({
  user,
  onLogin,
}: {
  user: SessionUser | null
  onLogin?: () => void
}) {
  const [data, setData] = useState<MethodologyPublicResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadSeq, setReloadSeq] = useState(0)
  const [selectedDim, setSelectedDim] = useState<string | null>(null)
  const [gateFilter, setGateFilter] = useState<GateFilter>('all')
  const [caseType, setCaseType] = useState<CaseTypeFilter>('all')
  const [preview, setPreview] = useState<PreviewState | null>(null)
  const [notice, setNotice] = useState<NoticeState | null>(null)

  const previewUrlRef = useRef<string | null>(null)
  const previewSeqRef = useRef(0)

  const revokePreviewUrl = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current)
      previewUrlRef.current = null
    }
  }

  const closePreview = () => {
    previewSeqRef.current += 1
    revokePreviewUrl()
    setPreview(null)
  }

  // 退出登录 / 切换身份时清空旧数据，避免上一身份的受限内容残留在界面上
  useEffect(() => {
    let alive = true
    setData(null)
    setLoading(true)
    setError('')
    client
      .methodology()
      .then((res) => {
        if (!alive) return
        setData(res)
        setLoading(false)
      })
      .catch((e) => {
        if (!alive) return
        setError(errorInfo(e).message)
        setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [user?.id, reloadSeq])

  // 卸载时回收 blob URL
  useEffect(
    () => () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    },
    [],
  )

  // 从首页 / 其他页带锚点跳转（#sec-gates / #sec-cases 等）时，数据就绪后滚动定位
  useEffect(() => {
    if (!data) return
    const hash = window.location.hash
    if (!hash || hash.length < 2) return
    const id = hash.slice(1)
    if (id !== 'sec-architecture' && id !== 'sec-gates' && id !== 'sec-cases') return
    const timer = window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [data])

  // Escape 关闭预览弹层
  useEffect(() => {
    if (!preview) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        previewSeqRef.current += 1
        if (previewUrlRef.current) {
          URL.revokeObjectURL(previewUrlRef.current)
          previewUrlRef.current = null
        }
        setPreview(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [preview])

  const dimensions = data?.dimensions || []
  const achievementsAll = data?.achievements || []
  const casesAll = data?.cases || []
  const gates = data?.gates || []

  const dimById = useMemo(() => {
    const map = new Map<string, MethodologyDimension>()
    for (const d of dimensions) map.set(d.id, d)
    return map
  }, [dimensions])

  const gateLabelById = useMemo(() => {
    const map = new Map<string, string>()
    for (const g of gates) map.set(g.id, g.label)
    return map
  }, [gates])

  const activeDim = selectedDim ? dimById.get(selectedDim) || null : null
  const activeGroup = activeDim ? methodologyGroupOf(activeDim.id) : null
  const activeStyle = activeGroup ? styleOf(activeGroup) : null

  const dimName = (dimId: string): string => dimById.get(dimId)?.name || dimId

  /* ------------------------------ 维度联动筛选 ------------------------------ */

  const dimScopedAchievements = useMemo(
    () =>
      achievementsAll.filter(
        (a) => !selectedDim || (a.dimensionIds || []).includes(selectedDim),
      ),
    [achievementsAll, selectedDim],
  )

  const gateCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const a of dimScopedAchievements) counts[a.gate] = (counts[a.gate] || 0) + 1
    return counts
  }, [dimScopedAchievements])

  const achievements = useMemo(
    () =>
      dimScopedAchievements.filter((a) => {
        if (gateFilter === 'all') return true
        if (gateFilter === 'comprehensive') return a.gate === 'comprehensive'
        if (gateFilter === 'other') return a.gate !== 'comprehensive'
        return a.gate === gateFilter
      }),
    [dimScopedAchievements, gateFilter],
  )

  const comprehensiveCount = gateCounts.comprehensive || 0
  const otherCount = dimScopedAchievements.length - comprehensiveCount

  const dimScopedCases = useMemo(
    () => casesAll.filter((c) => !selectedDim || (c.dimensionIds || []).includes(selectedDim)),
    [casesAll, selectedDim],
  )
  const positiveAll = dimScopedCases.filter((c) => c.type === 'positive')
  const negativeAll = dimScopedCases.filter((c) => c.type === 'negative')
  const positiveCases = caseType === 'negative' ? [] : positiveAll
  const negativeCases = caseType === 'positive' ? [] : negativeAll

  /* ------------------------------ 交互动作 ------------------------------ */

  const toggleDimension = (id: string) => {
    setSelectedDim((prev) => (prev === id ? null : id))
  }

  const clearAllFilters = () => {
    setSelectedDim(null)
    setGateFilter('all')
  }

  const goInternal = (href: string) => {
    if (!isSafeInternalHref(href)) return
    const pathOnly = href.split('#')[0] || href
    client.recentVisit(pathOnly).catch(() => undefined)
    navigate(href)
  }

  const openPreview = async (file: MethodologyFileMeta) => {
    setNotice(null)
    previewSeqRef.current += 1
    const seq = previewSeqRef.current
    revokePreviewUrl()
    setPreview({ kind: 'loading', file })
    try {
      if (file.previewMode === 'pdf') {
        const { blob } = await client.methodologyFilePreviewBlob(file.id)
        if (seq !== previewSeqRef.current) return
        const url = URL.createObjectURL(blob)
        previewUrlRef.current = url
        setPreview({ kind: 'pdf', file, url })
      } else if (file.previewMode === 'xlsx') {
        const res = await client.methodologyFilePreviewJson(file.id)
        if (seq !== previewSeqRef.current) return
        if (res.previewMode === 'xlsx') {
          setPreview({ kind: 'xlsx', file, preview: res })
        } else {
          setPreview({
            kind: 'error',
            file,
            message: '服务端返回的表格预览格式异常，请下载原文查看',
            needLogin: false,
          })
        }
      } else {
        const res = await client.methodologyFilePreviewJson(file.id)
        if (seq !== previewSeqRef.current) return
        if (res.previewMode === 'word') {
          setPreview({ kind: 'word', file, preview: res })
        } else {
          setPreview({
            kind: 'error',
            file,
            message: '服务端返回的文档预览格式异常，请下载原文查看',
            needLogin: false,
          })
        }
      }
    } catch (e) {
      if (seq !== previewSeqRef.current) return
      const info = errorInfo(e)
      const needLogin = info.status === 403
      setPreview({
        kind: 'error',
        file,
        message: needLogin
          ? info.message || '该文件仅登录内部人员可见，请先登录。'
          : info.message,
        needLogin,
      })
    }
  }

  const handleDownload = async (file: MethodologyFileMeta) => {
    setNotice(null)
    try {
      const { blob, fileName } = await client.methodologyFileDownload(file.id)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName || file.fileName
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1200)
      setNotice({ text: `已开始本地下载：${fileName || file.fileName}`, tone: 'ok' })
    } catch (e) {
      const info = errorInfo(e)
      const needLogin = info.status === 403
      setNotice({
        text: needLogin
          ? `下载被拦截：${info.message || '仅登录内部人员可见'}`
          : `下载失败：${info.message}`,
        tone: 'error',
        needLogin,
      })
    }
  }

  /* ------------------------------ 渲染辅助 ------------------------------ */

  const renderDimChip = (dimId: string) => {
    const dim = dimById.get(dimId)
    const gid = dim ? methodologyGroupOf(dim.id) : methodologyGroupOf(dimId)
    const st = styleOf(gid)
    const active = selectedDim === dimId
    return (
      <button
        key={dimId}
        type="button"
        className={`tp-dim-chip${active ? ' is-active' : ''}`}
        style={{
          color: st.color,
          background: active ? st.color : st.soft,
          borderColor: st.border,
        }}
        aria-pressed={active}
        title={`按维度「${dim?.name || dimId}」联动筛选 / 取消`}
        onClick={() => toggleDimension(dimId)}
      >
        <span className="tp-dim-chip-group">{st.tag}</span>
        {dimName(dimId)}
      </button>
    )
  }

  const renderVisibilityTag = (visibility: string) => {
    const label = METHODOLOGY_VISIBILITY_LABELS[visibility as 'public' | 'internal'] || '公开'
    const internal = visibility === 'internal'
    return (
      <span className={`tp-vis-tag${internal ? ' is-internal' : ' is-public'}`}>
        {internal ? `内部 · ${label}可见` : '公开成果'}
      </span>
    )
  }

  const renderFileButton = (file: MethodologyFileMeta) => (
    <div key={file.id} className={`tp-file-row is-${file.kind}`}>
      <div className="tp-file-main">
        <span className={`tp-file-kind is-${file.kind}`}>{file.kindLabel}</span>
        <div className="tp-file-copy">
          <strong className="tp-file-name" title={file.fileName}>
            {file.fileName}
          </strong>
          <span className="tp-file-meta">
            {file.formatLabel} · {file.sizeLabel}
            {file.restricted ? ' · 内部受限' : ''}
          </span>
        </div>
      </div>
      <div className="tp-file-actions">
        <button
          type="button"
          className="tp-btn tp-btn-preview"
          onClick={() => openPreview(file)}
        >
          在线预览
        </button>
        <button
          type="button"
          className="tp-btn tp-btn-download"
          onClick={() => handleDownload(file)}
        >
          本地下载
        </button>
      </div>
    </div>
  )

  const renderAchievement = (item: MethodologyPublicResponse['achievements'][number]) => {
    const gateLabel = gateLabelById.get(item.gate) || METHODOLOGY_GATE_LABELS[item.gate] || item.gate
    const files = item.files || []
    const policyFiles = files.filter((f) => f.kind === 'policy')
    const calcFiles = files.filter((f) => f.kind === 'calc')
    const hasPolicy = policyFiles.length > 0
    const hasCalc = calcFiles.length > 0
    return (
      <article key={item.id} className="tp-ach-card">
        <div className="tp-ach-main">
          <div className="tp-ach-tags">
            <span className="tp-gate-tag">{gateLabel}</span>
            {renderVisibilityTag(item.visibility)}
          </div>
          <h4 className="tp-ach-title">{item.title}</h4>
          <div className="tp-ach-meta">
            <span className="tp-version-tag">版本 {item.versionLabel}</span>
            <span className="tp-year-tag">发布年份 {item.publishYear}</span>
            <span className="tp-dim-hint">关联维度</span>
            <span className="tp-dim-chips">{item.dimensionIds.map(renderDimChip)}</span>
          </div>
          <p className="tp-ach-summary">{item.summary}</p>
          <div className="tp-ach-grid">
            {item.points.length > 0 && (
              <div className="tp-ach-block">
                <div className="tp-ach-block-title">核心评估要点</div>
                <ul className="tp-point-list">
                  {item.points.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </div>
            )}
            {item.metrics.length > 0 && (
              <div className="tp-ach-block">
                <div className="tp-ach-block-title">成熟度要点简图</div>
                <div className="tp-metric-grid">
                  {item.metrics.map((m, i) => (
                    <div key={i} className="tp-metric-tile">
                      <span className="tp-metric-label">{m.label}</span>
                      <span className="tp-metric-value">
                        {m.value}
                        {m.unit && <em>{m.unit}</em>}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="tp-file-panel">
          <div className="tp-file-panel-head">
            <span>配套文件</span>
            <span className="tp-file-panel-kinds">
              {hasPolicy ? '制度文档' : ''}
              {hasPolicy && hasCalc ? ' + ' : ''}
              {hasCalc ? '计算表' : ''}
              {!hasPolicy && !hasCalc ? '待上传' : ''}
            </span>
          </div>
          {files.length > 0 ? (
            <div className="tp-file-list">{files.map(renderFileButton)}</div>
          ) : (
            <p className="tp-file-empty">
              暂未关联评估制度文档或成熟度计算表，可由管理员在管理后台补充上传。
            </p>
          )}
          <p className="tp-file-foot">
            制度文档为 PDF / Word，成熟度计算表为 Excel（.xlsx）；内部成果文件仅登录内部人员可预览与下载，并由服务端记录审计。
          </p>
        </div>
      </article>
    )
  }

  const renderMetricTiles = (items: MethodologyCase['outcomes']) =>
    items.length > 0 ? (
      <div className="tp-metric-grid">
        {items.map((m, i) => (
          <div key={i} className="tp-metric-tile">
            <span className="tp-metric-label">{m.label}</span>
            <span className="tp-metric-value">
              {m.value}
              {m.unit && <em>{m.unit}</em>}
            </span>
          </div>
        ))}
      </div>
    ) : null

  const renderCaseLink = (item: MethodologyCase) => {
    if (!isSafeInternalHref(item.linkHref)) return null
    return (
      <a
        className="tp-case-link"
        href={item.linkHref}
        onClick={(e) => {
          e.preventDefault()
          goInternal(item.linkHref)
        }}
      >
        {item.linkLabel || '查看站内关联专题'} →
      </a>
    )
  }

  const renderPositiveCard = (item: MethodologyCase) => {
    const metricsAll = [...(item.outcomes || []), ...(item.metrics || [])]
    return (
      <article key={item.id} className="tp-case-card is-pos">
        <div className="tp-case-tags">
          <span className="tp-case-type is-pos">{METHODOLOGY_CASE_TYPE_LABELS.positive}</span>
          {renderVisibilityTag(item.visibility)}
          {item.projectLabel && <span className="tp-case-project">{item.projectLabel}</span>}
        </div>
        <h4 className="tp-case-title">{item.title}</h4>
        <div className="tp-dim-chips">{item.dimensionIds.map(renderDimChip)}</div>
        <p className="tp-case-summary">{item.summary}</p>
        {item.approach && (
          <div className="tp-case-block is-pos">
            <div className="tp-case-block-title">核心做法</div>
            <p>{item.approach}</p>
          </div>
        )}
        {metricsAll.length > 0 && (
          <div className="tp-case-block">
            <div className="tp-case-block-title">成效指标</div>
            {renderMetricTiles(metricsAll)}
          </div>
        )}
        {renderCaseLink(item)}
      </article>
    )
  }

  const renderNegativeCard = (item: MethodologyCase) => (
    <article key={item.id} className="tp-case-card is-neg">
      <div className="tp-case-tags">
        <span className="tp-case-type is-neg">{METHODOLOGY_CASE_TYPE_LABELS.negative}</span>
        {renderVisibilityTag(item.visibility)}
        {item.projectLabel && <span className="tp-case-project">{item.projectLabel}</span>}
      </div>
      <h4 className="tp-case-title">{item.title}</h4>
      <div className="tp-dim-chips">{item.dimensionIds.map(renderDimChip)}</div>
      <p className="tp-case-summary">{item.summary}</p>
      {item.violatedRule && (
        <div className="tp-case-block is-neg">
          <div className="tp-case-block-title">违背要求</div>
          <p>{item.violatedRule}</p>
        </div>
      )}
      {item.consequenceChain.length > 0 && (
        <div className="tp-case-block">
          <div className="tp-case-block-title">连锁后果路径</div>
          <ol className="tp-consequence-chain" aria-label="连锁后果路径">
            {item.consequenceChain.map((step, i) => (
              <li key={i} className="tp-consequence-item">
                <span className="tp-consequence-step">
                  <span className="tp-consequence-num">{i + 1}</span>
                  {step}
                </span>
                {i < item.consequenceChain.length - 1 && (
                  <svg
                    className="tp-consequence-arrow"
                    width="16"
                    height="12"
                    viewBox="0 0 16 12"
                    aria-hidden="true"
                  >
                    <path
                      d="M 1 6 H 13 M 9 2 L 13 6 L 9 10"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
      {item.consequence && (
        <div className="tp-case-block is-neg">
          <div className="tp-case-block-title">后果表现</div>
          <p>{item.consequence}</p>
        </div>
      )}
      {item.prevention.length > 0 && (
        <div className="tp-case-block">
          <div className="tp-case-block-title">预防纠偏清单</div>
          <ul className="tp-prevention-list">
            {item.prevention.map((p, i) => (
              <li key={i}>
                <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
                  <path
                    d="M 2.5 7.4 L 5.6 10.4 L 11.5 3.8"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>{p}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {renderCaseLink(item)}
    </article>
  )

  const renderPreviewModal = () => {
    if (!preview) return null
    const { file } = preview
    return (
      <div
        className="tp-modal-backdrop"
        role="presentation"
        onClick={closePreview}
      >
        <div
          className="tp-modal"
          role="dialog"
          aria-modal="true"
          aria-label={`文件预览：${file.fileName}`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="tp-modal-head">
            <div className="tp-modal-title">
              <span className={`tp-file-kind is-${file.kind}`}>{file.kindLabel}</span>
              <strong title={file.fileName}>{file.fileName}</strong>
              <span className="tp-modal-file-meta">
                {file.formatLabel} · {file.sizeLabel}
                {file.restricted ? ' · 内部受限文件' : ''}
              </span>
            </div>
            <div className="tp-modal-actions">
              <button
                type="button"
                className="tp-btn tp-btn-download"
                onClick={() => handleDownload(file)}
              >
                本地下载
              </button>
              <button type="button" className="tp-btn tp-btn-close" onClick={closePreview}>
                关闭
              </button>
            </div>
          </div>
          <div className="tp-modal-body">
            {preview.kind === 'loading' && (
              <p className="tp-state">正在通过内网受控接口读取文件…</p>
            )}
            {preview.kind === 'pdf' && (
              <>
                <div className="tp-modal-note">
                  内网本地离线预览（PDF 原件直读）· 预览与下载由服务端按可见级别记录审计，不调用任何第三方服务。
                </div>
                <iframe
                  className="tp-pdf-frame"
                  src={preview.url}
                  title={`PDF 预览：${file.fileName}`}
                />
              </>
            )}
            {preview.kind === 'xlsx' && (
              <div className="tp-sheet-wrap">
                <div className="tp-modal-note">{preview.preview.notice}</div>
                {preview.preview.watermark && (
                  <div className="tp-watermark">受控水印：{preview.preview.watermark}</div>
                )}
                {preview.preview.sheets.length === 0 && (
                  <p className="tp-state">该计算表未包含可预览的工作表。</p>
                )}
                {preview.preview.sheets.map((sheet) => (
                  <div key={sheet.name} className="tp-sheet">
                    <div className="tp-sheet-head">
                      <span className="tp-sheet-name">{sheet.name}</span>
                      <span className="tp-sheet-count">
                        {sheet.rows.length > 0 ? `${Math.max(0, sheet.rows.length - 1)} 行预览数据` : '空白工作表'}
                      </span>
                    </div>
                    {sheet.rows.length > 0 ? (
                      <div className="tp-sheet-scroll">
                        <table className="tp-sheet-table">
                          <tbody>
                            {sheet.rows.map((row, ri) =>
                              ri === 0 ? (
                                <tr key={ri} className="tp-sheet-head-row">
                                  {row.map((cell, ci) => (
                                    <th key={ci} scope="col">
                                      {cell || '—'}
                                    </th>
                                  ))}
                                </tr>
                              ) : (
                                <tr key={ri}>
                                  {row.map((cell, ci) => (
                                    <td key={ci}>{cell}</td>
                                  ))}
                                </tr>
                              ),
                            )}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                  </div>
                ))}
                {preview.preview.truncated && (
                  <div className="tp-modal-note">
                    预览已截断：仅展示前 6 个工作表、每表前 60 行与前 16 列，完整数据请下载原文查看。
                  </div>
                )}
              </div>
            )}
            {preview.kind === 'word' && (
              <div className="tp-word-preview">
                <div className="tp-modal-note">{preview.preview.notice}</div>
                {preview.preview.watermark && (
                  <div className="tp-watermark">受控水印：{preview.preview.watermark}</div>
                )}
                <div className="tp-word-card">
                  <span className={`tp-file-kind is-${file.kind}`}>{file.kindLabel}</span>
                  <strong>{file.fileName}</strong>
                  <p>
                    格式：{file.formatLabel} · 大小：{file.sizeLabel} · 预览方式：内网离线结构化校验（Word 原文不在浏览器内解析，避免引入外部转换服务）
                  </p>
                  <button
                    type="button"
                    className="tp-btn tp-btn-download"
                    onClick={() => handleDownload(file)}
                  >
                    本地下载原文
                  </button>
                </div>
              </div>
            )}
            {preview.kind === 'error' && (
              <div className="tp-preview-error">
                <strong>文件读取被拦截或失败</strong>
                <p>{preview.message}</p>
                <div className="tp-preview-error-actions">
                  {preview.needLogin && onLogin && (
                    <button
                      type="button"
                      className="tp-btn tp-btn-login"
                      onClick={() => {
                        closePreview()
                        onLogin()
                      }}
                    >
                      登录后查看
                    </button>
                  )}
                  <button type="button" className="tp-btn" onClick={closePreview}>
                    关闭
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }

  /* ------------------------------ 主渲染 ------------------------------ */

  const chainGates = gates.filter((g) => g.chain !== false)
  const hasPublished = dimensions.length > 0

  return (
    <section className="module workspace-module tp-root" id="three-principles">
      <div className="module-head">
        <div>
          <p className="module-kicker">THREE PRINCIPLES · 三平三高三优方法论与成果</p>
          <h2>三平三高三优：从方法论到门禁成果</h2>
          <p className="module-desc">
            以「三高 × 三平 → 三优」九维架构统筹高质量开工、建设、投产，用平衡、平顺、平稳施工支撑综合、系统、整体创优；沉淀集团「准备成熟度评估」5 大门禁成果与正反案例，可在线预览、下载与对照。
          </p>
        </div>
        <div className="module-head-side module-head-side-row">
          <ExampleBanner text={data?.exampleBanner || '示例数据，非生产数据'} />
          {data?.catalog?.batch && (
            <span className="tp-meta-pill">
              批次 <b>{data.catalog.batch}</b>
            </span>
          )}
        </div>
      </div>

      <div className="tp-example-bar" role="note">
        <span className="tp-example-badge">示例数据，非生产数据</span>
        <span>
          本专题九维内涵、5 组成熟度评估成果（示例 PDF 制度 + 真实可解析 .xlsx 计算表）与正反案例均为脱敏演示数据，不代表真实项目口径。
        </span>
      </div>

      <nav className="tp-anchors" aria-label="专题页内导览">
        <a
          href="#sec-architecture"
          className="tp-anchor"
          onClick={(e) => {
            e.preventDefault()
            document
              .getElementById('sec-architecture')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }}
        >
          01 九维交互架构图
        </a>
        <a
          href="#sec-gates"
          className="tp-anchor"
          onClick={(e) => {
            e.preventDefault()
            document.getElementById('sec-gates')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }}
        >
          02 门禁成熟度成果
        </a>
        <a
          href="#sec-cases"
          className="tp-anchor"
          onClick={(e) => {
            e.preventDefault()
            document.getElementById('sec-cases')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }}
        >
          03 正面标杆 vs 反面警示
        </a>
        {selectedDim && (
          <span className="tp-anchor-chip">
            当前维度联动：{dimName(selectedDim)}
            <button type="button" onClick={() => setSelectedDim(null)} aria-label="清空维度联动筛选">
              ✕
            </button>
          </span>
        )}
      </nav>

      {loading && !data && <p className="tp-state">正在读取三平三高三优方法论与成果…</p>}

      {error && !data && (
        <div className="tp-state tp-state-error">
          <p>读取失败：{error}</p>
          <button type="button" className="btn btn-outline" onClick={() => setReloadSeq((n) => n + 1)}>
            重新加载
          </button>
        </div>
      )}

      {data && (
        <>
          <div className="tp-status-row">
            <span className={`tp-viewer-chip ${data.viewer.loggedIn ? 'is-in' : 'is-guest'}`}>
              {data.viewer.loggedIn ? `已登录 · ${data.viewer.role || '内部用户'}` : '未登录游客视角'}
            </span>
            {data.loginHint && <span className="tp-status-text">{data.loginHint}</span>}
            {data.hiddenInternalCount > 0 && (
              <span className="tp-hidden-chip">
                已有 {data.hiddenInternalCount} 项内部成果/案例由服务端过滤，仅登录可见
              </span>
            )}
            {!data.viewer.loggedIn && onLogin && (
              <button type="button" className="tp-login-link" onClick={onLogin}>
                登录查看内部内容 →
              </button>
            )}
          </div>

          {notice && (
            <div className={`tp-notice is-${notice.tone}`} role="status">
              <span>{notice.text}</span>
              {notice.needLogin && onLogin && (
                <button
                  type="button"
                  className="tp-btn tp-btn-login"
                  onClick={() => {
                    setNotice(null)
                    onLogin()
                  }}
                >
                  登录
                </button>
              )}
              <button
                type="button"
                className="tp-notice-close"
                aria-label="关闭提示"
                onClick={() => setNotice(null)}
              >
                ✕
              </button>
            </div>
          )}

          {!hasPublished ? (
            <div className="tp-empty">
              <strong>当前暂无已发布的三平三高三优方法论内容</strong>
              <p>
                请由具备内容审核 / 内容管理权限的管理员在「管理后台 → 三平三高三优」中维护九维内涵、成果资料与正反案例，保存草稿并发布生效后查看。
              </p>
            </div>
          ) : (
            <>
              {/* ===================== 01 九维交互架构图 ===================== */}
              <section
                className="tp-section"
                id="sec-architecture"
                aria-label="三平三高三优九维交互架构图"
              >
                <div className="tp-section-head">
                  <div>
                    <p className="module-kicker">01 · ARCHITECTURE</p>
                    <h3>「三高 × 三平 → 三优」九维交互架构图</h3>
                    <p className="tp-section-desc">
                      左列三高（高质量开工 / 建设 / 投产）× 中列三平（平衡 / 平顺 / 平稳施工）→ 右列三优（综合 / 系统 / 整体创优）。点击任意维度，联动筛选下方成熟度成果与正反案例，并提供一键直达的站内落地抓手。
                    </p>
                  </div>
                  <span className="tp-section-hint">纯矢量 SVG · 点击维度可筛选 / 清空</span>
                </div>

                <div className="tp-arch-card">
                  <ArchitectureDiagram
                    dimensions={dimensions}
                    selectedId={selectedDim}
                    onSelect={toggleDimension}
                  />
                </div>

                {activeDim && activeStyle ? (
                  <div className="tp-dim-bar" role="status">
                    <div className="tp-dim-bar-main">
                      <div className="tp-dim-bar-head">
                        <span
                          className="tp-dim-badge"
                          style={{
                            color: activeStyle.color,
                            background: activeStyle.soft,
                            borderColor: activeStyle.border,
                          }}
                        >
                          {activeStyle.tag} · {activeDim.name}
                        </span>
                        <span className="tp-dim-sub">{activeDim.subtitle}</span>
                        <span className="tp-dim-linked">
                          已联动筛选：成果 {dimScopedAchievements.length} 项 · 案例 {dimScopedCases.length} 条
                        </span>
                      </div>
                      {activeDim.summary && <p className="tp-dim-summary">{activeDim.summary}</p>}
                      {activeDim.points.length > 0 && (
                        <ul className="tp-dim-points">
                          {activeDim.points.map((p, i) => (
                            <li key={i}>{p}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="tp-dim-bar-side">
                      {isSafeInternalHref(activeDim.linkHref) ? (
                        <a
                          className="tp-grip-link"
                          href={activeDim.linkHref}
                          onClick={(e) => {
                            e.preventDefault()
                            goInternal(activeDim.linkHref)
                          }}
                        >
                          {activeDim.linkLabel || '查看站内落地抓手'} →
                        </a>
                      ) : (
                        <span className="tp-grip-missing">该维度暂未配置站内落地抓手</span>
                      )}
                      <button
                        type="button"
                        className="tp-clear-btn"
                        onClick={() => setSelectedDim(null)}
                      >
                        清空维度筛选
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="tp-arch-tip">
                    未选择维度：下方成果与正反案例展示全部已发布内容。点击架构图任意维度可查看释义要点、站内落地抓手并联动筛选。
                  </p>
                )}
              </section>

              {/* ===================== 02 门禁准备成熟度评估成果 ===================== */}
              <section className="tp-section" id="sec-gates" aria-label="5 大门禁准备成熟度评估成果">
                <div className="tp-section-head">
                  <div>
                    <p className="module-kicker">02 · READINESS MATURITY</p>
                    <h3>集团「准备成熟度评估」5 大门禁成果</h3>
                    <p className="tp-section-desc">
                      按「01 FCD（开工）→ 02 核岛安装 → 03 冷试 → 04 热试 → 05 装料」门禁链条沉淀评估成果：每组成果配套评估制度文档（PDF / Word）与成熟度计算表（Excel .xlsx），支持在线预览与本地下载。
                    </p>
                  </div>
                  {activeDim && activeStyle && (
                    <span className="tp-filter-note" style={{ borderColor: activeStyle.border }}>
                      已按维度「{activeDim.name}」联动筛选
                      <button type="button" onClick={() => setSelectedDim(null)}>
                        清除
                      </button>
                    </span>
                  )}
                </div>

                {data.loginHint && (
                  <div className="tp-inline-hint">
                    <span>{data.loginHint}</span>
                    {!data.viewer.loggedIn && onLogin && (
                      <button type="button" className="tp-login-link" onClick={onLogin}>
                        登录 →
                      </button>
                    )}
                  </div>
                )}

                <div className="tp-chain" role="group" aria-label="5 大门禁准备成熟度评估链条">
                  {chainGates.map((g, idx) => {
                    const active = gateFilter === g.id
                    const cnt = gateCounts[g.id] || 0
                    return (
                      <Fragment key={g.id}>
                        <button
                          type="button"
                          className={`tp-chain-node${active ? ' is-active' : ''}${cnt === 0 ? ' is-zero' : ''}`}
                          aria-pressed={active}
                          onClick={() => setGateFilter((prev) => (prev === g.id ? 'all' : g.id))}
                          title={`${g.label}：${cnt} 项成果（点击切换门禁筛选）`}
                        >
                          <span className="tp-chain-code">{g.code}</span>
                          <span className="tp-chain-label">{g.label}</span>
                          <span className="tp-chain-count">成果 {cnt}</span>
                        </button>
                        {idx < chainGates.length - 1 && (
                          <span className="tp-chain-arrow" aria-hidden="true">
                            <svg width="26" height="16" viewBox="0 0 26 16">
                              <path
                                d="M 2 8 H 21 M 15.5 3.5 L 21 8 L 15.5 12.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </span>
                        )}
                      </Fragment>
                    )
                  })}
                </div>

                <div className="tp-filter-row">
                  <div className="tp-seg" role="group" aria-label="成果类别筛选">
                    <button
                      type="button"
                      className={`tp-seg-btn${gateFilter === 'all' ? ' is-active' : ''}`}
                      aria-pressed={gateFilter === 'all'}
                      onClick={() => setGateFilter('all')}
                    >
                      全部 <em>{dimScopedAchievements.length}</em>
                    </button>
                    <button
                      type="button"
                      className={`tp-seg-btn${gateFilter === 'comprehensive' ? ' is-active' : ''}`}
                      aria-pressed={gateFilter === 'comprehensive'}
                      onClick={() => setGateFilter('comprehensive')}
                    >
                      综合 <em>{comprehensiveCount}</em>
                    </button>
                    <button
                      type="button"
                      className={`tp-seg-btn${gateFilter === 'other' ? ' is-active' : ''}`}
                      aria-pressed={gateFilter === 'other'}
                      onClick={() => setGateFilter('other')}
                    >
                      其他成果 <em>{otherCount}</em>
                    </button>
                  </div>
                  <span className="tp-filter-summary">
                    当前展示 {achievements.length} 项成果
                    {activeDim ? `（维度：${activeDim.name}）` : ''}
                    {gateFilter === 'comprehensive'
                      ? '（综合类成果）'
                      : gateFilter === 'other'
                        ? '（不含综合类成果）'
                        : gateFilter !== 'all'
                          ? `（门禁：${gateLabelById.get(gateFilter) || gateFilter}）`
                          : ''}
                  </span>
                </div>

                {achievements.length === 0 ? (
                  <div className="tp-empty">
                    <strong>
                      {gateFilter === 'comprehensive'
                        ? '暂未发布综合类成果'
                        : '当前筛选条件下暂无成果资料'}
                    </strong>
                    <p>
                      {gateFilter === 'comprehensive'
                        ? '综合类成果（门禁：综合成果）可在管理后台「三平三高三优 → 成果资料」中新增，保存草稿并发布生效后在此展示。'
                        : '可点击清空维度筛选或切换为「全部」查看其他门禁成果；如确需补充，请由管理员在管理后台维护并发布。'}
                    </p>
                    {(selectedDim || gateFilter !== 'all') && (
                      <button type="button" className="btn btn-outline" onClick={clearAllFilters}>
                        清空全部筛选
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="tp-maturity-list">{achievements.map(renderAchievement)}</div>
                )}
              </section>

              {/* ===================== 03 正面标杆 vs 反面警示 ===================== */}
              <section className="tp-section" id="sec-cases" aria-label="正面标杆与反面警示案例">
                <div className="tp-section-head">
                  <div>
                    <p className="module-kicker">03 · BENCHMARK &amp; WARNING</p>
                    <h3>正面标杆 vs 反面警示</h3>
                    <p className="tp-section-desc">
                      同一组九维架构下对照正反实践：正面标杆提炼核心做法与成效指标，并跳转站内技术专题 / 经验反馈；反面警示还原违背要求、连锁后果路径与预防纠偏清单。
                    </p>
                  </div>
                  {activeDim && activeStyle && (
                    <span className="tp-filter-note" style={{ borderColor: activeStyle.border }}>
                      已按维度「{activeDim.name}」联动筛选
                      <button type="button" onClick={() => setSelectedDim(null)}>
                        清除
                      </button>
                    </span>
                  )}
                </div>

                <div className="tp-filter-row">
                  <div className="tp-seg" role="group" aria-label="案例类型筛选">
                    {(
                      [
                        ['all', '全部', dimScopedCases.length],
                        ['positive', METHODOLOGY_CASE_TYPE_LABELS.positive, positiveAll.length],
                        ['negative', METHODOLOGY_CASE_TYPE_LABELS.negative, negativeAll.length],
                      ] as Array<[CaseTypeFilter, string, number]>
                    ).map(([val, label, count]) => (
                      <button
                        key={val}
                        type="button"
                        className={`tp-seg-btn${caseType === val ? ' is-active' : ''}`}
                        aria-pressed={caseType === val}
                        onClick={() => setCaseType(val)}
                      >
                        {label} <em>{count}</em>
                      </button>
                    ))}
                  </div>
                  <span className="tp-filter-summary">
                    正面标杆 {positiveCases.length} 条 · 反面警示 {negativeCases.length} 条
                    {!data.viewer.loggedIn && data.hiddenInternalCount > 0
                      ? ' · 另有内部警示仅登录可见'
                      : ''}
                  </span>
                </div>

                <div className="tp-cases-grid">
                  <div className="tp-case-col is-pos">
                    <div className="tp-case-col-head">
                      <span className="tp-case-col-dot" aria-hidden="true" />
                      <h4>正面标杆</h4>
                      <span className="tp-case-col-count">{positiveCases.length}</span>
                      <span className="tp-case-col-hint">核心做法 · 成效指标 · 站内延伸</span>
                    </div>
                    {positiveCases.length > 0 ? (
                      positiveCases.map(renderPositiveCard)
                    ) : (
                      <p className="tp-empty tp-empty-sm">
                        {caseType === 'negative'
                          ? '已切换为仅看反面警示案例。'
                          : '当前筛选条件下暂无正面标杆案例，可清空或切换维度。'}
                      </p>
                    )}
                  </div>
                  <div className="tp-case-col is-neg">
                    <div className="tp-case-col-head">
                      <span className="tp-case-col-dot" aria-hidden="true" />
                      <h4>反面警示</h4>
                      <span className="tp-case-col-count">{negativeCases.length}</span>
                      <span className="tp-case-col-hint">违背要求 · 连锁后果 · 预防纠偏</span>
                    </div>
                    {negativeCases.length > 0 ? (
                      negativeCases.map(renderNegativeCard)
                    ) : (
                      <p className="tp-empty tp-empty-sm">
                        {caseType === 'positive'
                          ? '已切换为仅看正面标杆案例。'
                          : '当前筛选条件下暂无公开反面警示案例；部分内部警示仅登录内部人员可见。'}
                      </p>
                    )}
                  </div>
                </div>
              </section>
            </>
          )}
        </>
      )}

      {renderPreviewModal()}
    </section>
  )
}
