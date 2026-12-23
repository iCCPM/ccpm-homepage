import { useEffect, useMemo, useState } from 'react'
import { client, type CatalogInfo, type SessionUser } from '../api/client'
import { modelShape } from '../lib/reactorSymbols'
import { navigate } from '../lib/router'

type CostMetaState = { userId: string | null; authorized: boolean; message: string }
type CostData = {
  userId: string | null
  items: Array<Record<string, unknown>>
  axes: Record<string, string>
  watermark: string
  auditHint: string
  accessedAt: string
  exampleBanner: string
  catalog?: CatalogInfo
}

function catalogBanner(catalog: CatalogInfo | null | undefined, fallback: string) {
  if (!catalog) return fallback
  return `${catalog.isExample ? '示例数据，非生产数据' : '已发布批次数据'} · 批次 ${catalog.batch || '待接入'} · 数据日 ${catalog.dataAsOf || '待接入'}`
}

function formatBeijing(iso?: string) {
  if (!iso) return '—'
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso))
}

function ScatterMarker({
  model,
  cx,
  cy,
  fill,
  isAnomaly,
  isSelected,
}: {
  model: string
  cx: number
  cy: number
  fill: string
  isAnomaly: boolean
  isSelected: boolean
}) {
  const shape = modelShape(model)
  const stroke = isAnomaly ? '#b42318' : '#ffffff'
  const sw = isAnomaly ? 2.6 : 1.7

  return (
    <>
      {isSelected && (
        <circle
          cx={cx}
          cy={cy}
          r={13}
          fill="none"
          stroke="#1f5fbf"
          strokeWidth={1.8}
          strokeDasharray="3 2"
        />
      )}
      {shape === 'circle' ? (
        <circle cx={cx} cy={cy} r={7} fill={fill} stroke={stroke} strokeWidth={sw} />
      ) : shape === 'triangle' ? (
        <polygon
          points={`${cx},${cy - 8} ${cx + 7.5},${cy + 6} ${cx - 7.5},${cy + 6}`}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
        />
      ) : shape === 'square' ? (
        <rect x={cx - 6.5} y={cy - 6.5} width={13} height={13} rx={2} fill={fill} stroke={stroke} strokeWidth={sw} />
      ) : shape === 'diamond' ? (
        <polygon
          points={`${cx},${cy - 8.5} ${cx + 8.5},${cy} ${cx},${cy + 8.5} ${cx - 8.5},${cy}`}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
        />
      ) : shape === 'hex' ? (
        <polygon
          points={Array.from({ length: 6 }, (_, i) => {
            const a = (Math.PI / 3) * i - Math.PI / 6
            return `${(cx + 7.5 * Math.cos(a)).toFixed(1)},${(cy + 7.5 * Math.sin(a)).toFixed(1)}`
          }).join(' ')}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
        />
      ) : (
        <circle cx={cx} cy={cy} r={6.8} fill={fill} stroke={stroke} strokeWidth={sw} />
      )}
    </>
  )
}

export function CostModule({
  user,
  compact = false,
  action,
}: {
  user: SessionUser | null
  compact?: boolean
  action?: React.ReactNode
}) {
  const userId = user?.id ?? null
  const [rawMeta, setRawMeta] = useState<CostMetaState | null>(null)
  const [rawData, setRawData] = useState<CostData | null>(null)
  // 仅当状态属于当前身份时才对外可见，避免身份切换的首帧渲染出上一个身份的造价明细/水印
  const meta = rawMeta && rawMeta.userId === userId ? rawMeta : null
  const data = rawData && rawData.userId === userId ? rawData : null
  const [error, setError] = useState<string | null>(null)
  const [group, setGroup] = useState('all')
  const [reactor, setReactor] = useState('all')
  const [stage, setStage] = useState('all')
  const [series, setSeries] = useState<'all' | 'actual' | 'forecast'>('all')
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  // 身份变化：先清空状态，再按新身份重新读取授权
  useEffect(() => {
    let cancelled = false
    setRawMeta(null)
    setRawData(null)
    setSelectedId(null)
    setHoveredId(null)
    setError(null)
    client
      .costMeta()
      .then((m) => {
        if (!cancelled) setRawMeta({ userId, ...m })
      })
      .catch((e: Error) => {
        if (!cancelled) setRawMeta({ userId, authorized: false, message: e.message })
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  useEffect(() => {
    let cancelled = false
    if (!meta?.authorized) {
      setRawData(null)
      setSelectedId(null)
      setHoveredId(null)
      setError(null)
      return
    }
    setError(null)
    client
      .costPoints()
      .then((r) => {
        if (!cancelled) {
          setRawData({ userId, ...r })
          if (r.items?.[0]?.id) setSelectedId(String(r.items[0].id))
        }
      })
      .catch((e: Error) => {
        if (!cancelled) {
          setRawData(null)
          setError(e.message)
        }
      })
    return () => {
      cancelled = true
    }
  }, [userId, meta?.authorized])

  const items = useMemo(() => {
    let list = data?.items ?? []
    if (group !== 'all') list = list.filter((x) => x.group === group)
    if (reactor !== 'all') list = list.filter((x) => String(x.modelLabel || x.model) === reactor)
    if (stage !== 'all') list = list.filter((x) => x.stage === stage)
    if (series !== 'all') list = list.filter((x) => x.series === series)
    return list
  }, [data, group, reactor, stage, series])

  const groups = useMemo(() => [...new Set((data?.items || []).map((x) => String(x.group)))], [data])
  const reactors = useMemo(
    () => [...new Set((data?.items || []).map((x) => String(x.modelLabel || x.model)))],
    [data],
  )
  const stages = useMemo(() => [...new Set((data?.items || []).map((x) => String(x.stage)))], [data])

  const activePoint = useMemo(() => {
    if (selectedId) {
      const m = items.find((p) => String(p.id) === selectedId)
      if (m) return m
    }
    return items[0] || null
  }, [items, selectedId])

  const hoveredPoint = useMemo(() => {
    if (!hoveredId) return null
    return items.find((p) => String(p.id) === hoveredId) || null
  }, [items, hoveredId])

  // Quadrant statistics (standard Cartesian: X = overrunPct, Y = overcostPct)
  // Bottom-Left (x < 0 && y < 0): 双优区（提前节支）
  // Top-Left    (x < 0 && y >= 0): 工期提前 · 超概
  // Bottom-Right(x >= 0 && y < 0): 工期超期 · 节支
  // Top-Right   (x >= 0 && y >= 0): 双超异常关注
  const quadStats = useMemo(() => {
    const total = Math.max(1, items.length)
    const qGood = items.filter((p) => Number(p.overrunPct) < 0 && Number(p.overcostPct) < 0).length
    const qBlue = items.filter((p) => Number(p.overrunPct) < 0 && Number(p.overcostPct) >= 0).length
    const qAmber = items.filter((p) => Number(p.overrunPct) >= 0 && Number(p.overcostPct) < 0).length
    const qRed = items.filter((p) => Number(p.overrunPct) >= 0 && Number(p.overcostPct) >= 0).length
    return [
      { label: '★ 双优区（提前节支）', count: qGood, pct: items.length ? Math.round((qGood / total) * 100) : 0, bg: 'rgba(31, 122, 77, 0.08)', border: 'rgba(31, 122, 77, 0.24)', col: '#1f7a4d' },
      { label: '工期提前 · 超概', count: qBlue, pct: items.length ? Math.round((qBlue / total) * 100) : 0, bg: 'rgba(37, 99, 166, 0.07)', border: 'rgba(37, 99, 166, 0.22)', col: '#2563a6' },
      { label: '工期超期 · 节支', count: qAmber, pct: items.length ? Math.round((qAmber / total) * 100) : 0, bg: 'rgba(184, 118, 20, 0.08)', border: 'rgba(184, 118, 20, 0.24)', col: '#b87614' },
      { label: '⚠ 双超异常关注', count: qRed, pct: items.length ? Math.round((qRed / total) * 100) : 0, bg: 'rgba(180, 35, 24, 0.08)', border: 'rgba(180, 35, 24, 0.25)', col: '#b42318' },
    ]
  }, [items])

  // Scatter plot SVG coordinates
  const W = 780
  const H = compact ? 370 : 450
  const PAD = { t: 34, r: 28, b: 48, l: 58 }
  const abs = Math.max(
    25,
    ...items.map((p) => Math.abs(Number(p.overrunPct))),
    ...items.map((p) => Math.abs(Number(p.overcostPct))),
    1,
  )
  const ticks = [-abs, -Math.round(abs / 2), 0, Math.round(abs / 2), abs]
  const sx = (v: number) => PAD.l + ((v + abs) / (2 * abs)) * (W - PAD.l - PAD.r)
  const sy = (v: number) => H - PAD.b - ((v + abs) / (2 * abs)) * (H - PAD.t - PAD.b)
  const x0 = sx(0)
  const y0 = sy(0)

  const ax1 = sx(-15)
  const ax2 = sx(15)
  const ay1 = sy(15)
  const ay2 = sy(-15)

  return (
    <section className="module workspace-module" id="cost">
      <div className="module-head">
        <div>
          <h2>造价分析</h2>
          {!compact && (
            <p className="module-desc">
              横轴：超期天数%（向左提前、向右超期） · 纵轴：超造价概算%（向下节支、向上超概）。未授权时服务端不下发明细。
            </p>
          )}
        </div>
        <div className="module-head-side module-head-side-row">
          <span className="module-helper">超期天数百分比与超造价概算百分比</span>
          {!compact && (
            <a
              className="rb-jump-btn"
              href="/projects/reactor-benchmark"
              onClick={(e) => {
                e.preventDefault()
                client.recentVisit('/projects/reactor-benchmark').catch(() => undefined)
                navigate('/projects/reactor-benchmark')
              }}
            >
              查看堆型工程量对标 →
            </a>
          )}
          {action}
          <div className="example-banner">
            {catalogBanner(data?.catalog, '数据口径以服务端授权返回为准')}
          </div>
        </div>
      </div>

      {!meta?.authorized ? (
        /* STRICT LOCKED STATE: Zero cost data fetched or rendered */
        <div
          className="cost-public-view viz-split-73"
          style={{
            display: 'grid',
            gridTemplateColumns: compact ? '1fr' : 'minmax(0, 7fr) minmax(280px, 3fr)',
            gap: 16,
            alignItems: 'stretch',
          }}
        >
          {/* Left 70%: Hatched Lock Stage + 3-Step Server Auth Workflow SVG */}
          <div
            className="locked-panel cost-lock-card"
            style={{
              background: 'repeating-linear-gradient(-45deg, #f7f9fb, #f7f9fb 10px, #eef2f6 10px, #eef2f6 20px)',
              border: '1px solid rgba(11, 37, 69, 0.16)',
              borderRadius: 12,
              padding: compact ? '20px 18px' : '26px 22px',
              display: 'grid',
              gap: 18,
              alignContent: 'center',
            }}
          >
            <div style={{ textAlign: 'center', display: 'grid', justifyItems: 'center', gap: 9, maxWidth: 560, margin: '0 auto' }}>
              <span
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: 14,
                  background: '#ffffff',
                  border: '1px solid rgba(11, 37, 69, 0.14)',
                  boxShadow: '0 8px 20px rgba(11, 37, 69, 0.08)',
                  display: 'inline-grid',
                  placeItems: 'center',
                }}
                aria-hidden="true"
              >
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M12 2.5L19.5 5.5V11C19.5 15.8 16.3 19.6 12 21C7.7 19.6 4.5 15.8 4.5 11V5.5L12 2.5Z"
                    stroke="#0b2545"
                    strokeWidth="1.8"
                  />
                  <rect x="8.8" y="10.8" width="6.4" height="5" rx="1.2" fill="#0b2545" />
                  <path
                    d="M10.1 10.8V9.2C10.1 8.1 11 7.3 12 7.3C13 7.3 13.9 8.1 13.9 9.2V10.8"
                    stroke="#0b2545"
                    strokeWidth="1.6"
                  />
                </svg>
              </span>
              <span
                style={{
                  display: 'inline-flex',
                  padding: '2px 10px',
                  borderRadius: 999,
                  background: '#fff6df',
                  border: '1px solid #f0d7a2',
                  color: '#7a5410',
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                当前锁定 · 服务端拦截造价明细
              </span>
              <h3 style={{ margin: 0, fontSize: 19, color: '#0b2545' }}>
                造价数据已锁定 · 当前身份无查看权限
              </h3>
              <p style={{ margin: 0, fontSize: 12.5, color: '#3d4754', lineHeight: 1.55 }}>
                {meta?.message ||
                  '请先以造价授权用户身份登录；造价数据由服务端按权限名单与项目范围严格裁剪，未授权时不向前端下发散点、金额或可还原字段。'}
              </p>
            </div>

            {/* 3-Step Server Authorization Workflow SVG Diagram */}
            <div
              style={{
                background: '#ffffff',
                border: '1px solid rgba(11, 37, 69, 0.1)',
                borderRadius: 10,
                padding: '12px 14px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ fontSize: 12.5, color: '#0b2545' }}>服务端 3 步造价鉴权与审计链路</strong>
                <span style={{ fontSize: 11, color: '#5a6570' }}>零前端绕过 · 全量留痕</span>
              </div>
              <svg viewBox="0 0 780 110" width="100%" style={{ display: 'block', height: 'auto' }} role="img" aria-label="3 步服务端造价授权流程图">
                {/* Step 1 */}
                <rect x="6" y="10" width="224" height="90" rx="10" fill="#f7f9fb" stroke="rgba(11,37,69,0.16)" />
                <rect x="18" y="21" width="52" height="20" rx="10" fill="#0b2545" />
                <text x="44" y="34.5" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#ffffff">步骤 1</text>
                <text x="18" y="61" fontSize="13" fontWeight="700" fill="#0b2545">身份校验</text>
                <text x="18" y="81" fontSize="11" fill="#5a6570">会话态识别与角色校验</text>

                {/* Arrow 1 */}
                <line x1="236" y1="55" x2="270" y2="55" stroke="#2563a6" strokeWidth="2" />
                <polygon points="268,50 277,55 268,60" fill="#2563a6" />

                {/* Step 2 */}
                <rect x="280" y="10" width="224" height="90" rx="10" fill="#fff6df" stroke="#f0d7a2" />
                <rect x="292" y="21" width="52" height="20" rx="10" fill="#7a5410" />
                <text x="318" y="34.5" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#ffffff">步骤 2</text>
                <text x="292" y="61" fontSize="13" fontWeight="700" fill="#7a5410">造价授权名单核验</text>
                <text x="292" y="81" fontSize="11" fill="#7a5410">按项目范围裁剪（当前拦截）</text>

                {/* Arrow 2 */}
                <line x1="510" y1="55" x2="544" y2="55" stroke="#8a96a3" strokeWidth="2" strokeDasharray="4 3" />
                <polygon points="542,50 551,55 542,60" fill="#8a96a3" />

                {/* Step 3 */}
                <rect x="554" y="10" width="220" height="90" rx="10" fill="#f7f9fb" stroke="rgba(11,37,69,0.14)" strokeDasharray="4 3" />
                <rect x="566" y="21" width="52" height="20" rx="10" fill="#5a6570" />
                <text x="592" y="34.5" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#ffffff">步骤 3</text>
                <text x="566" y="61" fontSize="13" fontWeight="700" fill="#3d4754">脱敏下发并叠加水印</text>
                <text x="566" y="81" fontSize="11" fill="#5a6570">全量写入审计日志</text>
              </svg>
            </div>
          </div>

          {/* Right 30%: Visual Role-Permission Matrix Card */}
          <aside className="panel pad cost-rule-card" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 15.5, color: '#0b2545' }}>角色权限可视化矩阵</h3>
              <p className="hint" style={{ margin: '2px 0 0' }}>造价模块实行独立白名单授权</p>
            </div>

            <div style={{ display: 'grid', gap: 8 }}>
              {[
                { role: '未登录 / 普通用户', ok: false, badge: '锁定' },
                { role: '造价授权用户', ok: true, badge: '✓ 可查看（含水印审计）' },
                { role: '内容管理员', ok: false, badge: '锁定' },
                { role: '系统管理员', ok: false, badge: '锁定（需单独授权）' },
              ].map((row) => (
                <div
                  key={row.role}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '9px 11px',
                    borderRadius: 9,
                    background: row.ok ? '#e3f3eb' : '#f7f9fb',
                    border: row.ok ? '1px solid rgba(31, 122, 77, 0.25)' : '1px solid rgba(11, 37, 69, 0.08)',
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: '#0b2545' }}>{row.role}</span>
                  <span
                    style={{
                      padding: '2px 9px',
                      borderRadius: 999,
                      fontSize: 11,
                      fontWeight: 700,
                      background: row.ok ? '#1f7a4d' : '#e4eaf0',
                      color: row.ok ? '#ffffff' : '#3d4754',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {row.badge}
                  </span>
                </div>
              ))}
            </div>

            <div
              style={{
                marginTop: 'auto',
                background: '#f7f9fb',
                border: '1px solid rgba(11, 37, 69, 0.08)',
                borderRadius: 8,
                padding: '10px 12px',
                fontSize: 11.5,
                color: '#3d4754',
                lineHeight: 1.55,
              }}
            >
              <strong style={{ display: 'block', color: '#0b2545', marginBottom: 4 }}>合规与审计声明</strong>
              授权后所有散点访问均在服务端实时记录操作人、访问时间与水印标识，供后台审计核查。
            </div>
          </aside>
        </div>
      ) : error ? (
        <div className="locked-panel">{error}</div>
      ) : !data ? (
        <div className="locked-panel">正在读取造价数据…</div>
      ) : (
        /* AUTHORIZED STATE */
        <>
          {/* Diagonal Subtle Watermark & Audit Bar */}
          <div
            className="watermark-bar"
            data-testid="cost-watermark"
            style={{
              background: 'repeating-linear-gradient(-45deg, #f7f9fb, #f7f9fb 8px, #eef2f6 8px, #eef2f6 16px)',
              border: '1px solid rgba(11, 37, 69, 0.14)',
              borderRadius: 10,
              padding: '8px 14px',
              marginBottom: 14,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
              color: '#0b2545',
              fontSize: 12,
              fontWeight: 650,
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M8 1.5L13.5 3.8V7.8C13.5 11.2 11.1 13.8 8 14.7C4.9 13.8 2.5 11.2 2.5 7.8V3.8L8 1.5Z"
                  stroke="#0b2545"
                  strokeWidth="1.4"
                  fill="#ffffff"
                />
                <rect x="6" y="7.2" width="4" height="3.5" rx="0.8" fill="#0b2545" />
              </svg>
              {data.watermark} · 访问时间 {formatBeijing(data.accessedAt)} · {data.auditHint}
            </span>
            <span
              style={{
                padding: '2px 9px',
                borderRadius: 999,
                background: '#ffffff',
                border: '1px solid rgba(31, 122, 77, 0.25)',
                color: '#1f7a4d',
                fontSize: 11,
                fontWeight: 700,
              }}
            >
              审计链已记录
            </span>
          </div>

          {/* 4-Dimension Filter Bar (Full Page) */}
          {!compact && (
            <div
              className="panel"
              style={{
                padding: '11px 14px',
                marginBottom: 14,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <select className="input" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="项目群筛选">
                  <option value="all">全部项目群</option>
                  {groups.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <select className="input" value={reactor} onChange={(e) => setReactor(e.target.value)} aria-label="型号筛选">
                  <option value="all">全部型号</option>
                  {reactors.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <select className="input" value={stage} onChange={(e) => setStage(e.target.value)} aria-label="阶段筛选">
                  <option value="all">全部阶段</option>
                  {stages.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <div className="tabs" role="group" aria-label="序列筛选">
                  {(
                    [
                      ['all', '全部序列'],
                      ['actual', '实际'],
                      ['forecast', '预测'],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      className={series === k ? 'active' : ''}
                      onClick={() => setSeries(k)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, fontSize: 11.5, color: '#3d4754' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: '#0b2545', display: 'inline-block' }} />
                  实际
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: '#2563a6', display: 'inline-block' }} />
                  预测
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ width: 10, height: 10, borderRadius: '50%', border: '2px solid #b42318', background: '#ffffff', display: 'inline-block' }} />
                  |偏差|&gt;15%
                </span>
              </div>
            </div>
          )}

          {/* 7:3 Visual Workspace */}
          <div
            className="viz-split-73"
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 7fr) minmax(270px, 3fr)',
              gap: 14,
              alignItems: 'stretch',
            }}
          >
            {/* Left 70%: Ultra-Crisp 4-Quadrant Scatter Plot */}
            <div className="panel pad" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, color: '#0b2545' }}>
                    造价概算偏差 vs 工期偏差四象限散点图
                  </h3>
                  <p className="hint" style={{ margin: '2px 0 0' }}>
                    左下角绿色为「双优区」（工期提前且造价节约），虚线框为 ±15% 异常关注阈值
                  </p>
                </div>
                <span style={{ fontSize: 12, color: '#5a6570', fontWeight: 650 }}>
                  当前显示 {items.length} 个机组
                </span>
              </div>

              <div
                style={{
                  position: 'relative',
                  background: '#f7f9fb',
                  border: '1px solid rgba(11, 37, 69, 0.1)',
                  borderRadius: 10,
                  padding: 8,
                  flex: 1,
                }}
              >
                {/* Hover/Click Tooltip */}
                {hoveredPoint && (
                  <div
                    data-testid="cost-tip"
                    role="status"
                    style={{
                      position: 'absolute',
                      right: 14,
                      top: 10,
                      width: 248,
                      background: 'rgba(255, 255, 255, 0.98)',
                      border: '1px solid rgba(11, 37, 69, 0.2)',
                      borderRadius: 10,
                      boxShadow: '0 10px 24px rgba(11, 37, 69, 0.14)',
                      padding: '9px 11px',
                      zIndex: 12,
                      pointerEvents: 'none',
                      fontSize: 11.5,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        borderBottom: '1px solid rgba(11, 37, 69, 0.08)',
                        paddingBottom: 5,
                        marginBottom: 5,
                        fontWeight: 700,
                        color: '#0b2545',
                      }}
                    >
                      <span>{String(hoveredPoint.unitName)}</span>
                      <span
                        style={{
                          padding: '1px 7px',
                          borderRadius: 999,
                          fontSize: 10.5,
                          background: '#eef3f8',
                          color: '#1f5fbf',
                        }}
                      >
                        {String(hoveredPoint.modelLabel || hoveredPoint.model)} ·{' '}
                        {hoveredPoint.series === 'forecast' ? '预测' : '实际'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                      <span style={{ color: '#5a6570' }}>项目群 / 阶段</span>
                      <strong>
                        {String(hoveredPoint.group)} · {String(hoveredPoint.stage)}
                      </strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                      <span style={{ color: '#5a6570' }}>超期天数 %</span>
                      <strong>
                        {Number(hoveredPoint.overrunPct) > 0 ? '+' : ''}
                        {String(hoveredPoint.overrunPct)}%
                      </strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                      <span style={{ color: '#5a6570' }}>超造价概算 %</span>
                      <strong>
                        {Number(hoveredPoint.overcostPct) > 0 ? '+' : ''}
                        {String(hoveredPoint.overcostPct)}%
                      </strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                      <span style={{ color: '#5a6570' }}>批概 / 投资</span>
                      <strong>
                        {String(hoveredPoint.approvedBudget)} 亿 / {String(hoveredPoint.investment)} 亿
                      </strong>
                    </div>
                  </div>
                )}

                <svg
                  viewBox={`0 0 ${W} ${H}`}
                  className="scatter-svg"
                  width="100%"
                  style={{ display: 'block', height: 'auto' }}
                  role="img"
                  aria-label="造价偏差与工期偏差四象限散点图"
                  onMouseLeave={() => setHoveredId(null)}
                >
                  {/* 4 Semantic Quadrant Backgrounds */}
                  {/* Top-Left: x<0, y>=0 (提前 / 超概) */}
                  <rect x={PAD.l} y={PAD.t} width={x0 - PAD.l} height={y0 - PAD.t} fill="rgba(37, 99, 166, 0.05)" />
                  {/* Top-Right: x>=0, y>=0 (双超异常关注) */}
                  <rect x={x0} y={PAD.t} width={W - PAD.r - x0} height={y0 - PAD.t} fill="rgba(180, 35, 24, 0.07)" />
                  {/* Bottom-Left: x<0, y<0 (★ 双优区：工期提前且造价节约) */}
                  <rect x={PAD.l} y={y0} width={x0 - PAD.l} height={H - PAD.b - y0} fill="rgba(31, 122, 77, 0.09)" />
                  {/* Bottom-Right: x>=0, y<0 (超期 / 节支) */}
                  <rect x={x0} y={y0} width={W - PAD.r - x0} height={H - PAD.b - y0} fill="rgba(184, 118, 20, 0.06)" />

                  {/* Faint Diagonal Watermark Inside SVG */}
                  <g opacity="0.055" transform={`rotate(-18 ${x0} ${y0})`} pointerEvents="none">
                    <text x={PAD.l + 90} y={y0 - 45} fontSize="20" fontWeight="800" fill="#0b2545">
                      {data.watermark}
                    </text>
                    <text x={x0 - 40} y={y0 + 85} fontSize="20" fontWeight="800" fill="#0b2545">
                      {data.watermark}
                    </text>
                  </g>

                  {/* Gridlines & Ticks */}
                  {ticks.map((t) => (
                    <g key={`t-${t}`}>
                      {t !== 0 && (
                        <>
                          <line x1={sx(t)} y1={PAD.t} x2={sx(t)} y2={H - PAD.b} stroke="rgba(11,37,69,0.07)" strokeWidth={1} />
                          <line x1={PAD.l} y1={sy(t)} x2={W - PAD.r} y2={sy(t)} stroke="rgba(11,37,69,0.07)" strokeWidth={1} />
                        </>
                      )}
                      <text
                        x={sx(t)}
                        y={H - PAD.b + 17}
                        textAnchor="middle"
                        fontSize={10.5}
                        fontWeight={t === 0 ? 700 : 400}
                        fill={t === 0 ? '#0b2545' : '#5a6570'}
                      >
                        {t > 0 ? `+${t}` : t}%
                      </text>
                      <text
                        x={PAD.l - 9}
                        y={sy(t) + 3.5}
                        textAnchor="end"
                        fontSize={10.5}
                        fontWeight={t === 0 ? 700 : 400}
                        fill={t === 0 ? '#0b2545' : '#5a6570'}
                      >
                        {t > 0 ? `+${t}` : t}%
                      </text>
                    </g>
                  ))}

                  {/* ±15% Anomaly Threshold Dashed Box */}
                  <rect
                    x={ax1}
                    y={ay1}
                    width={ax2 - ax1}
                    height={ay2 - ay1}
                    fill="none"
                    stroke="#b42318"
                    strokeWidth={1.15}
                    strokeDasharray="5 4"
                    opacity={0.48}
                  />
                  <text x={ax1 + 7} y={ay1 + 14} fontSize={10} fontWeight={700} fill="#b42318" opacity={0.82}>
                    ±15% 异常关注阈值
                  </text>

                  {/* Origin Cross Axes (0%, 0%) */}
                  <line x1={x0} y1={PAD.t} x2={x0} y2={H - PAD.b} stroke="#0b2545" strokeWidth={1.5} />
                  <line x1={PAD.l} y1={y0} x2={W - PAD.r} y2={y0} stroke="#0b2545" strokeWidth={1.5} />
                  <rect
                    x={PAD.l}
                    y={PAD.t}
                    width={W - PAD.l - PAD.r}
                    height={H - PAD.t - PAD.b}
                    fill="none"
                    stroke="rgba(11, 37, 69, 0.18)"
                  />

                  {/* Axis Titles */}
                  <text x={PAD.l} y={20} fontSize={11} fontWeight={700} fill="#0b2545">
                    纵轴：超造价概算 %（向上超概 / 向下节支）
                  </text>
                  <text x={W - PAD.r} y={H - 8} textAnchor="end" fontSize={11} fontWeight={700} fill="#0b2545">
                    横轴：超期天数 %（向左提前 / 向右超期）
                  </text>

                  {/* Quadrant Badges */}
                  <rect x={PAD.l + 8} y={PAD.t + 8} width={122} height={21} rx={6} fill="rgba(255,255,255,0.88)" stroke="rgba(37,99,166,0.22)" />
                  <text x={PAD.l + 15} y={PAD.t + 22} fontSize={10.5} fontWeight={700} fill="#2563a6">
                    工期提前 · 超概关注
                  </text>

                  <rect x={W - PAD.r - 138} y={PAD.t + 8} width={130} height={21} rx={6} fill="#fdecea" stroke="rgba(180,35,24,0.3)" />
                  <text x={W - PAD.r - 131} y={PAD.t + 22} fontSize={10.5} fontWeight={700} fill="#b42318">
                    ⚠ 双超异常关注区
                  </text>

                  <rect x={PAD.l + 8} y={H - PAD.b - 29} width={166} height={21} rx={6} fill="#e3f3eb" stroke="rgba(31,122,77,0.28)" />
                  <text x={PAD.l + 15} y={H - PAD.b - 15} fontSize={10.5} fontWeight={700} fill="#1f7a4d">
                    ★ 双优区：提前且造价节约
                  </text>

                  <rect x={W - PAD.r - 132} y={H - PAD.b - 29} width={124} height={21} rx={6} fill="#fff6df" stroke="#f0d7a2" />
                  <text x={W - PAD.r - 125} y={H - PAD.b - 15} fontSize={10.5} fontWeight={700} fill="#7a5410">
                    工期超期 · 造价节支
                  </text>

                  {/* Scatter Data Points */}
                  {items.map((p, idx) => {
                    const pid = String(p.id)
                    const ox = Number(p.overrunPct)
                    const oy = Number(p.overcostPct)
                    const cx = sx(ox)
                    const cy = sy(oy)
                    const isAnomaly = Math.abs(ox) > 15 || Math.abs(oy) > 15
                    const isSel = activePoint ? String(activePoint.id) === pid : false
                    const fill = p.series === 'forecast' ? '#2563a6' : '#0b2545'
                    const anchor = ox > 10 ? 'end' : ox < -10 ? 'start' : idx % 2 === 0 ? 'start' : 'end'
                    const dx = anchor === 'end' ? -11 : 11
                    const dy = oy > 14 ? 15 : -10

                    return (
                      <g
                        key={pid}
                        style={{ cursor: 'pointer' }}
                        onMouseEnter={() => setHoveredId(pid)}
                        onClick={() => setSelectedId(pid)}
                      >
                        <ScatterMarker
                          model={String(p.model || 'HPR1000')}
                          cx={cx}
                          cy={cy}
                          fill={fill}
                          isAnomaly={isAnomaly}
                          isSelected={isSel}
                        />
                        <text
                          x={cx + dx}
                          y={cy + dy}
                          textAnchor={anchor}
                          fontSize={10.5}
                          fontWeight={700}
                          fill={isAnomaly ? '#b42318' : '#1f2933'}
                          stroke="#ffffff"
                          strokeWidth={3.5}
                          paintOrder="stroke"
                        >
                          {String(p.unitName)}
                        </text>
                      </g>
                    )
                  })}
                </svg>
              </div>
            </div>

            {/* Right 30%: 2x2 Quadrant Summary Cards + Selected Budget vs Investment SVG Bar */}
            <aside className="panel pad" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 16 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 15.5, color: '#0b2545' }}>四象限分布摘要</h3>
                <p className="hint" style={{ margin: '2px 0 0' }}>随筛选条件实时更新</p>
              </div>

              {/* 2x2 Dynamic Quadrant Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                {quadStats.map((q) => (
                  <div
                    key={q.label}
                    style={{
                      background: q.bg,
                      border: `1px solid ${q.border}`,
                      borderRadius: 9,
                      padding: '9px 10px',
                      display: 'grid',
                      gap: 5,
                    }}
                  >
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: '#3d4754' }}>{q.label}</span>
                    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', fontVariantNumeric: 'tabular-nums' }}>
                      <strong style={{ fontSize: 20, fontWeight: 800, color: '#071828' }}>{q.count}</strong>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#5a6570' }}>{q.pct}%</span>
                    </div>
                    <div style={{ height: 5, borderRadius: 999, background: 'rgba(11, 37, 69, 0.08)', overflow: 'hidden' }}>
                      <span style={{ display: 'block', width: `${q.pct}%`, height: '100%', background: q.col, borderRadius: 999 }} />
                    </div>
                  </div>
                ))}
              </div>

              {/* Selected Unit Budget vs Investment Comparison SVG Bar */}
              {activePoint && (
                <div
                  style={{
                    background: '#f7f9fb',
                    border: '1px solid rgba(11, 37, 69, 0.1)',
                    borderRadius: 10,
                    padding: '11px 12px',
                    display: 'grid',
                    gap: 8,
                  }}
                >
                  {(() => {
                    const budget = Number(activePoint.approvedBudget ?? 0)
                    const inv = Number(activePoint.investment ?? 0)
                    const maxVal = Math.max(budget, inv, 1)
                    const wB = Math.max(12, Math.round((budget / maxVal) * 168))
                    const wI = Math.max(12, Math.round((inv / maxVal) * 168))
                    const diffCol = inv <= budget ? '#1f7a4d' : '#b42318'
                    const seriesTxt = activePoint.series === 'forecast' ? '预测' : '实际'
                    const oy = Number(activePoint.overcostPct ?? 0)
                    const ox = Number(activePoint.overrunPct ?? 0)
                    return (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                          <strong style={{ fontSize: 13, color: '#0b2545' }}>{String(activePoint.unitName)}</strong>
                          <span
                            style={{
                              padding: '2px 7px',
                              borderRadius: 5,
                              background: '#ffffff',
                              border: '1px solid rgba(11, 37, 69, 0.1)',
                              fontSize: 11,
                              fontWeight: 700,
                              color: diffCol,
                            }}
                          >
                            超概 {oy > 0 ? `+${oy}` : oy}%
                          </span>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, fontSize: 10.5 }}>
                          <span style={{ padding: '2px 6px', borderRadius: 5, background: '#ffffff', border: '1px solid rgba(11,37,69,0.08)', color: '#3d4754' }}>
                            {String(activePoint.group)}
                          </span>
                          <span style={{ padding: '2px 6px', borderRadius: 5, background: '#ffffff', border: '1px solid rgba(11,37,69,0.08)', color: '#3d4754' }}>
                            {String(activePoint.modelLabel || activePoint.model)}
                          </span>
                          <span style={{ padding: '2px 6px', borderRadius: 5, background: '#ffffff', border: '1px solid rgba(11,37,69,0.08)', color: '#3d4754' }}>
                            超期 {ox > 0 ? `+${ox}` : ox}%
                          </span>
                        </div>
                        <svg viewBox="0 0 300 62" width="100%" height="62" role="img" aria-label="批准概算与投资对比">
                          <text x="0" y="17" fontSize="11" fill="#5a6570">批准概算</text>
                          <rect x="62" y="7" width={wB} height="13" rx="4" fill="#0b2545" />
                          <text x={68 + wB} y="18" fontSize="11" fontWeight="700" fill="#0b2545">
                            {budget} 亿
                          </text>

                          <text x="0" y="45" fontSize="11" fill="#5a6570">{seriesTxt}投资</text>
                          <rect x="62" y="35" width={wI} height="13" rx="4" fill={diffCol} />
                          <text x={68 + wI} y="46" fontSize="11" fontWeight="700" fill={diffCol}>
                            {inv} 亿
                          </text>
                        </svg>
                      </>
                    )
                  })()}
                </div>
              )}

              {/* Formula & Basis Micro Card */}
              <div
                style={{
                  marginTop: 'auto',
                  background: '#f7f9fb',
                  border: '1px solid rgba(11, 37, 69, 0.08)',
                  borderRadius: 8,
                  padding: '9px 11px',
                  display: 'grid',
                  gap: 4,
                  fontSize: 11,
                  color: '#5a6570',
                }}
              >
                <strong style={{ color: '#0b2545', fontSize: 11.5 }}>公式与概算基准</strong>
                <span>{data.axes?.formula}</span>
                <span>基准：{data.axes?.budgetBasis || '同范围批准概算'}</span>
              </div>
            </aside>
          </div>
        </>
      )}
    </section>
  )
}
