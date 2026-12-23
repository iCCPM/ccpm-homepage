import { useEffect, useMemo, useState } from 'react'
import { client, type CatalogInfo } from '../api/client'
import { ProvenanceNote } from '../components/ProvenanceNote'

function catalogBanner(catalog: CatalogInfo | null | undefined, fallback: string) {
  if (!catalog) return fallback
  return `${catalog.isExample ? '示例数据，非生产数据' : '已发布批次数据'} · 批次 ${catalog.batch || '待接入'} · 数据日 ${catalog.dataAsOf || '待接入'}`
}

const STATUS: Record<string, string> = {
  operating: '在运',
  under_construction: '在建',
  built_not_operating: '已建成未商运',
  decommissioned: '退役',
}

function statusLabel(status: string) {
  return STATUS[status] || status
}

function monthsBetweenDates(from: string, to: string): number | null {
  if (!/^\d{4}-\d{2}/.test(from) || !/^\d{4}-\d{2}/.test(to)) return null
  const fy = Number(from.slice(0, 4))
  const fm = Number(from.slice(5, 7))
  const ty = Number(to.slice(0, 4))
  const tm = Number(to.slice(5, 7))
  const diff = (ty - fy) * 12 + (tm - fm)
  return diff >= 0 ? diff : null
}

type DomesticCategory = 'redboard' | 'building' | 'built' | 'missing'

interface NormalizedUnit {
  id: string
  name: string
  modelLabel: string
  status: string
  statusText: string
  category: DomesticCategory
  fcdDate: string | null
  commercialDate: string | null
  fcdCodMonths: number | null
  startGridMonths: number | null
  planMonths: number | null
  forecastMonths: number | null
  barMonths: number
  note: string
  raw: Record<string, unknown>
}

export function DomesticModule({
  compact = false,
  action,
}: {
  compact?: boolean
  action?: React.ReactNode
}) {
  const [items, setItems] = useState<Array<Record<string, unknown>>>([])
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([])
  const [meta, setMeta] = useState({ note: '', nodeRule: '', exampleBanner: '', tableNote: '' })
  const [catalog, setCatalog] = useState<CatalogInfo | null>(null)
  const [error, setError] = useState('')
  const [order, setOrder] = useState<'asc' | 'desc'>('asc')
  const [statusFilter, setStatusFilter] = useState<'all' | DomesticCategory>('all')
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [hoveredId, setHoveredId] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    client
      .domesticRed()
      .then((r) => {
        if (cancelled) return
        setItems(r.items)
        setMeta((m) => ({ ...m, note: r.note, nodeRule: r.nodeRule, exampleBanner: r.exampleBanner }))
        setCatalog((c) => r.catalog || c)
        setError('')
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    client
      .domesticUnits()
      .then((r) => {
        if (cancelled) return
        setRows(r.items)
        setMeta((m) => ({ ...m, tableNote: r.note }))
        setCatalog((c) => r.catalog || c)
        setError('')
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [compact])

  const refDate = catalog?.dataAsOf || '2026-12-18'

  const normalizedUnits = useMemo<NormalizedUnit[]>(() => {
    return rows.map((u) => {
      const status = String(u.status || '')
      const fcdDate = u.fcdDate ? String(u.fcdDate) : null
      const commercialDate = u.commercialDate ? String(u.commercialDate) : null
      const fcdCodMonths = u.fcdCodMonths != null ? Number(u.fcdCodMonths) : null
      const startGridMonths = u.startGridMonths != null ? Number(u.startGridMonths) : null
      const planMonths = u.planMonths != null ? Number(u.planMonths) : null
      const forecastMonths = u.forecastMonths != null ? Number(u.forecastMonths) : null

      let category: DomesticCategory = 'missing'
      let barMonths = 26
      let note = [u.fcdCodMissingReason, u.startGridMissingReason].filter(Boolean).join('；') || '—'
      let statusText = statusLabel(status)

      if (status === 'operating' && fcdCodMonths != null) {
        category = 'redboard'
        barMonths = fcdCodMonths
        note = '入选红榜 · FCD→COD 完整'
      } else if (status === 'under_construction') {
        category = 'building'
        const elapsed = fcdDate ? monthsBetweenDates(fcdDate, refDate) : null
        barMonths = elapsed != null ? Math.max(12, Math.min(92, elapsed)) : 48
        note = `在建已持续 ${barMonths} 月（非最终工期，不入红榜）`
      } else if (status === 'built_not_operating') {
        category = 'built'
        barMonths = startGridMonths ?? 64
        note =
          startGridMonths != null
            ? `已建成未商运，不入红榜（开工至并网 ${startGridMonths} 月）`
            : '未商运不入红榜'
      } else {
        category = 'missing'
        barMonths = 24
        if (status === 'operating' && !fcdDate) {
          statusText = '在运（缺 FCD）'
          note = '缺少 FCD，不纳入红榜'
        }
      }

      return {
        id: String(u.id),
        name: String(u.name),
        modelLabel: String(u.modelLabel || u.model || '—'),
        status,
        statusText,
        category,
        fcdDate,
        commercialDate,
        fcdCodMonths,
        startGridMonths,
        planMonths,
        forecastMonths,
        barMonths,
        note,
        raw: u,
      }
    })
  }, [rows, refDate])

  const counts = useMemo(() => {
    const c = { all: normalizedUnits.length, redboard: 0, building: 0, built: 0, missing: 0 }
    normalizedUnits.forEach((u) => {
      c[u.category] += 1
    })
    return c
  }, [normalizedUnits])

  const filteredUnits = useMemo(() => {
    const list = normalizedUnits.filter((u) => statusFilter === 'all' || u.category === statusFilter)
    list.sort((a, b) => (order === 'asc' ? a.barMonths - b.barMonths : b.barMonths - a.barMonths))
    return compact ? list.slice(0, 7) : list
  }, [normalizedUnits, statusFilter, order, compact])

  const sortedRed = useMemo(() => {
    return [...items].sort((a, b) => {
      const av = Number(a.actualMonths ?? 9999)
      const bv = Number(b.actualMonths ?? 9999)
      return order === 'asc' ? av - bv : bv - av
    })
  }, [items, order])

  const shownRed = compact ? sortedRed.slice(0, 4) : sortedRed

  const redStats = useMemo(() => {
    if (!items.length) return { min: null as number | null, avg: null as number | null, bestName: '' }
    const nums = items.map((x) => Number(x.actualMonths ?? 0)).filter((v) => v > 0)
    const minVal = nums.length ? Math.min(...nums) : null
    const avgVal = nums.length ? Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1)) : null
    const best = items.find((x) => Number(x.actualMonths) === minVal)
    return { min: minVal, avg: avgVal, bestName: best ? String(best.name) : '' }
  }, [items])

  const hoveredUnit = useMemo(() => {
    const targetId = hoveredId || null
    if (!targetId) return null
    return normalizedUnits.find((u) => u.id === targetId) || null
  }, [hoveredId, normalizedUnits])

  // SVG Horizontal Benchmark Bar Chart geometry
  const W = 820
  const rowH = 35
  const topPad = 40
  const bottomPad = 34
  const totalH = Math.max(210, topPad + filteredUnits.length * rowH + bottomPad)
  const leftX = 166
  const rightX = 780
  const plotW = rightX - leftX
  const maxMonths = Math.max(96, ...filteredUnits.map((u) => u.barMonths + 12))
  const xOf = (m: number) => leftX + (Math.min(maxMonths, Math.max(0, m)) / maxMonths) * plotW
  const refX = xOf(60)
  const tickStep = maxMonths > 108 ? 24 : 12
  const ticks: number[] = []
  for (let m = 0; m <= maxMonths; m += tickStep) ticks.push(m)

  return (
    <section className="module workspace-module" id="domestic">
      <div className="module-head">
        <div>
          <h2>国内核电机组工期</h2>
          {!compact && (
            <p className="module-desc">
              红榜口径：{meta.nodeRule || 'FCD（浇筑第一罐混凝土）到 COD（投入商业运行）'}
              。仅纳入已商运机组，按实际工期排序；在建已持续时间与未商运机组以斜纹/虚线严格区分。
            </p>
          )}
        </div>
        <div className="module-head-side module-head-side-row">
          <span className="module-helper">红榜只列已商运机组，口径为 FCD 到 COD</span>
          {action}
          <div className="example-banner">
            {catalogBanner(catalog, meta.exampleBanner || '示例数据，非生产数据')}
          </div>
        </div>
      </div>

      {error && <p className="hint">{error}</p>}
      {!error && rows.length === 0 && items.length === 0 && <p className="hint">暂无内容</p>}

      {/* Top Interactive Toolbar: Sort + Status Filter Pills + View Mode Toggle */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          marginBottom: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div className="tabs" role="tablist" aria-label="工期排序方式">
            <button
              type="button"
              role="tab"
              aria-selected={order === 'asc'}
              className={order === 'asc' ? 'active' : ''}
              onClick={() => setOrder('asc')}
            >
              从短到长
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={order === 'desc'}
              className={order === 'desc' ? 'active' : ''}
              onClick={() => setOrder('desc')}
            >
              从长到短
            </button>
          </div>

          {!compact && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }} role="group" aria-label="机组状态筛选">
              {(
                [
                  ['all', `全部国内机组 (${counts.all})`, ''],
                  ['redboard', `已商运红榜 (${counts.redboard})`, '#b42318'],
                  ['building', `在建 (${counts.building})`, '#2b8399'],
                  ['built', `已建成未商运 (${counts.built})`, '#5a6570'],
                  ['missing', `数据待补 (${counts.missing})`, '#b87614'],
                ] as const
              ).map(([k, label, dotCol]) => {
                const active = statusFilter === k
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setStatusFilter(k)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '5px 10px',
                      borderRadius: 999,
                      border: active ? '1px solid #0b2545' : '1px solid rgba(11, 37, 69, 0.14)',
                      background: active ? '#0b2545' : '#ffffff',
                      color: active ? '#ffffff' : '#3d4754',
                      fontSize: 11.5,
                      fontWeight: 650,
                      cursor: 'pointer',
                    }}
                  >
                    {dotCol && (
                      <i
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: '50%',
                          background: dotCol,
                          display: 'inline-block',
                        }}
                      />
                    )}
                    {label}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="tabs" role="tablist" aria-label="国内工期视图切换">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'chart'}
            className={viewMode === 'chart' ? 'active' : ''}
            onClick={() => setViewMode('chart')}
          >
            基准图形视图
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'table'}
            className={viewMode === 'table' ? 'active' : ''}
            onClick={() => setViewMode('table')}
          >
            明细对照表
          </button>
        </div>
      </div>

      {/* 4 Concise KPI Strip on Full Page */}
      {!compact && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: 12,
            marginBottom: 16,
          }}
        >
          <article className="panel" style={{ padding: '12px 14px', borderTop: '3px solid #1f7a4d' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#3d4754', fontWeight: 700 }}>
              <span>已商运红榜机组</span>
              <span style={{ color: '#1f7a4d' }}>FCD + COD 完整</span>
            </div>
            <div style={{ fontSize: 26, fontWeight: 800, color: '#071828', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
              {counts.redboard} 台
            </div>
            <div style={{ fontSize: 11, color: '#5a6570' }}>
              最短 {redStats.min != null ? `${redStats.min} 月（${redStats.bestName}）` : '—'}
            </div>
          </article>

          <article className="panel" style={{ padding: '12px 14px', borderTop: '3px solid #2563a6' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#3d4754', fontWeight: 700 }}>
              <span>红榜平均工期</span>
              <span style={{ color: '#2563a6' }}>已商运样本均值</span>
            </div>
            <div style={{ fontSize: 26, fontWeight: 800, color: '#071828', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
              {redStats.avg != null ? `${redStats.avg} 月` : '—'}
            </div>
            <div style={{ fontSize: 11, color: '#5a6570' }}>
              {redStats.avg != null
                ? `较 FCD+60 参考基准 ${redStats.avg - 60 > 0 ? '+' : ''}${(redStats.avg - 60).toFixed(1)} 月`
                : '待接入'}
            </div>
          </article>

          <article className="panel" style={{ padding: '12px 14px', borderTop: '3px solid #2b8399' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#3d4754', fontWeight: 700 }}>
              <span>在建跟踪机组</span>
              <span style={{ color: '#2b8399' }}>斜纹标识</span>
            </div>
            <div style={{ fontSize: 26, fontWeight: 800, color: '#071828', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
              {counts.building} 台
            </div>
            <div style={{ fontSize: 11, color: '#5a6570' }}>仅列已持续时间（不入红榜排名）</div>
          </article>

          <article className="panel" style={{ padding: '12px 14px', borderTop: '3px solid #b87614' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#3d4754', fontWeight: 700 }}>
              <span>口径隔离提示</span>
              <span style={{ color: '#7a5410' }}>严格分列</span>
            </div>
            <div style={{ fontSize: 22, fontWeight: 800, color: '#071828', marginTop: 6 }}>
              FCD → COD
            </div>
            <div style={{ fontSize: 11, color: '#5a6570' }}>与全球「开工至首次并网」分开展示</div>
          </article>
        </div>
      )}

      {/* Main Visual 7:3 Area (Default) OR Detail Tables */}
      {viewMode === 'chart' ? (
        <div
          className="viz-split-73"
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 7fr) minmax(270px, 3fr)',
            gap: 14,
            alignItems: 'stretch',
          }}
        >
          {/* Left 70%: Pure Inline SVG Horizontal FCD->COD Benchmark Bar Chart */}
          <div className="panel pad" style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, color: '#0b2545' }}>
                  国内机组 FCD→COD 水平工期对标图
                </h3>
                <p className="hint" style={{ margin: '3px 0 0' }}>
                  红色虚线为 FCD+60 参考基准；实心条为已商运红榜机组，斜纹条为在建已持续月数，悬停查看完整口径
                </p>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 11, color: '#3d4754' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: '#1f7a4d', display: 'inline-block' }} />
                  ≤66 月
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: '#2563a6', display: 'inline-block' }} />
                  67–75 月
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: '#0b2545', display: 'inline-block' }} />
                  &gt;75 月
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span
                    style={{
                      width: 11,
                      height: 10,
                      borderRadius: 2,
                      border: '1px solid #2b8399',
                      background: 'repeating-linear-gradient(-45deg, #d7ecf1, #d7ecf1 3px, #f7fbfc 3px, #f7fbfc 6px)',
                      display: 'inline-block',
                    }}
                  />
                  在建已持续
                </span>
              </div>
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
              {/* Hover Detail Tooltip */}
              {hoveredUnit && (
                <div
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
                    <span>
                      {hoveredUnit.name} · {hoveredUnit.modelLabel}
                    </span>
                    <span
                      style={{
                        padding: '1px 7px',
                        borderRadius: 999,
                        fontSize: 10.5,
                        background:
                          hoveredUnit.category === 'redboard'
                            ? '#fdecea'
                            : hoveredUnit.category === 'building'
                              ? '#e6f4f7'
                              : '#fff6df',
                        color:
                          hoveredUnit.category === 'redboard'
                            ? '#b42318'
                            : hoveredUnit.category === 'building'
                              ? '#1d6678'
                              : '#7a5410',
                      }}
                    >
                      {hoveredUnit.statusText}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                    <span style={{ color: '#5a6570' }}>FCD / COD</span>
                    <strong>
                      {hoveredUnit.fcdDate || '—'} / {hoveredUnit.commercialDate || '—'}
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                    <span style={{ color: '#5a6570' }}>FCD→COD（红榜）</span>
                    <strong style={{ color: '#b42318' }}>
                      {hoveredUnit.fcdCodMonths != null ? `${hoveredUnit.fcdCodMonths} 月` : '—'}
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                    <span style={{ color: '#5a6570' }}>开工至首次并网（另列）</span>
                    <strong>
                      {hoveredUnit.startGridMonths != null ? `${hoveredUnit.startGridMonths} 月` : '—'}
                    </strong>
                  </div>
                  <div
                    style={{
                      marginTop: 5,
                      paddingTop: 5,
                      borderTop: '1px dashed rgba(11, 37, 69, 0.12)',
                      fontSize: 11,
                      color: '#7a5410',
                      fontWeight: 650,
                    }}
                  >
                    {hoveredUnit.note}
                  </div>
                </div>
              )}

              <svg
                viewBox={`0 0 ${W} ${totalH}`}
                width="100%"
                style={{ display: 'block', height: 'auto' }}
                role="img"
                aria-label="国内核电机组 FCD 到 COD 水平工期对标图"
                onMouseLeave={() => setHoveredId(null)}
              >
                <defs>
                  <pattern
                    id="domesticBarHatch"
                    width="8"
                    height="8"
                    patternTransform="rotate(45 0 0)"
                    patternUnits="userSpaceOnUse"
                  >
                    <rect width="8" height="8" fill="#d9eef3" />
                    <line x1="0" y1="0" x2="0" y2="8" stroke="#2b8399" strokeWidth="2.4" opacity="0.65" />
                  </pattern>
                </defs>

                {/* X-Axis Gridlines */}
                {ticks.map((m) => {
                  const gx = xOf(m)
                  const isRef = m === 60
                  return (
                    <g key={m}>
                      <line
                        x1={gx}
                        y1={topPad}
                        x2={gx}
                        y2={totalH - bottomPad}
                        stroke={isRef ? 'rgba(180, 35, 24, 0.16)' : 'rgba(11, 37, 69, 0.08)'}
                        strokeWidth={1}
                      />
                      <text
                        x={gx}
                        y={totalH - 12}
                        textAnchor="middle"
                        fontSize={10.5}
                        fontWeight={isRef ? 700 : 400}
                        fill={isRef ? '#b42318' : '#5a6570'}
                      >
                        {m} 月
                      </text>
                    </g>
                  )
                })}

                {/* Crimson Dashed FCD+60 Reference Line */}
                <line
                  x1={refX}
                  y1={topPad - 8}
                  x2={refX}
                  y2={totalH - bottomPad}
                  stroke="#b42318"
                  strokeWidth={1.8}
                  strokeDasharray="5 4"
                />
                <rect
                  x={refX - 56}
                  y={6}
                  width={112}
                  height={21}
                  rx={10.5}
                  fill="#fdecea"
                  stroke="rgba(180, 35, 24, 0.32)"
                />
                <text
                  x={refX}
                  y={20}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={700}
                  fill="#b42318"
                >
                  FCD+60 参考基准
                </text>

                {/* Axes */}
                <line x1={leftX} y1={topPad} x2={leftX} y2={totalH - bottomPad} stroke="#3d4754" strokeWidth={1.2} />
                <line x1={leftX} y1={totalH - bottomPad} x2={rightX} y2={totalH - bottomPad} stroke="#3d4754" strokeWidth={1.2} />

                {/* Unit Horizontal Bars */}
                {filteredUnits.map((u, idx) => {
                  const cy = topPad + idx * rowH
                  const barY = cy + 7
                  const barH = 20
                  const bw = Math.max(18, xOf(u.barMonths) - leftX)
                  const isSel = selectedId === u.id
                  const isHov = hoveredId === u.id

                  let rightLabel = ''
                  let rightColor = '#1f2933'
                  let barFill = '#2563a6'
                  let barStroke: string | undefined
                  let barDash: string | undefined

                  if (u.category === 'redboard' && u.fcdCodMonths != null) {
                    barFill = u.fcdCodMonths <= 66 ? '#1f7a4d' : u.fcdCodMonths <= 75 ? '#2563a6' : '#0b2545'
                    const delta = u.planMonths != null ? u.fcdCodMonths - u.planMonths : null
                    rightLabel =
                      delta != null
                        ? `${u.fcdCodMonths} 月（较计划 ${delta > 0 ? `+${delta}` : delta} 月）`
                        : `${u.fcdCodMonths} 月`
                    rightColor = barFill
                  } else if (u.category === 'building') {
                    barFill = 'url(#domesticBarHatch)'
                    barStroke = '#2b8399'
                    rightLabel = `在建已持续 ${u.barMonths} 月（非最终）`
                    rightColor = '#1d6678'
                  } else if (u.category === 'built') {
                    barFill = '#eef2f6'
                    barStroke = '#8a96a3'
                    barDash = '4 3'
                    rightLabel =
                      u.startGridMonths != null
                        ? `未商运（并网 ${u.startGridMonths} 月）`
                        : '未商运不入红榜'
                    rightColor = '#5a6570'
                  } else {
                    barFill = '#fff6df'
                    barStroke = '#b87614'
                    barDash = '4 3'
                    rightLabel = '缺少 FCD 不纳入红榜'
                    rightColor = '#7a5410'
                  }

                  return (
                    <g
                      key={u.id}
                      style={{ cursor: 'pointer' }}
                      onMouseEnter={() => setHoveredId(u.id)}
                      onClick={() => setSelectedId((prev) => (prev === u.id ? null : u.id))}
                    >
                      <rect
                        x={4}
                        y={cy}
                        width={W - 8}
                        height={rowH}
                        rx={6}
                        fill={
                          isSel
                            ? 'rgba(180, 35, 24, 0.08)'
                            : isHov
                              ? 'rgba(37, 99, 166, 0.07)'
                              : 'transparent'
                        }
                      />
                      <text x={12} y={cy + 21} fontSize={12} fontWeight={700} fill="#0b2545" pointerEvents="none">
                        {u.name}
                      </text>
                      <rect x={96} y={cy + 8} width={58} height={18} rx={4} fill="#eef3f8" pointerEvents="none" />
                      <text
                        x={125}
                        y={cy + 20.5}
                        textAnchor="middle"
                        fontSize={9.5}
                        fontWeight={700}
                        fill="#1f5fbf"
                        pointerEvents="none"
                      >
                        {u.modelLabel.slice(0, 8)}
                      </text>

                      <rect
                        x={leftX}
                        y={barY}
                        width={bw}
                        height={barH}
                        rx={5}
                        fill={barFill}
                        stroke={barStroke}
                        strokeWidth={barStroke ? 1.3 : 0}
                        strokeDasharray={barDash}
                        pointerEvents="none"
                      />

                      {/* Crisp white halo so text NEVER clashes with crimson FCD+60 dashed line */}
                      <text
                        x={leftX + bw + 8}
                        y={cy + 21}
                        fontSize={11}
                        fontWeight={700}
                        fill={rightColor}
                        paintOrder="stroke"
                        stroke="#ffffff"
                        strokeWidth={5}
                        strokeLinejoin="round"
                        pointerEvents="none"
                      >
                        {rightLabel}
                      </text>
                    </g>
                  )
                })}
              </svg>
            </div>
          </div>

          {/* Right 30%: Upgraded Crimson Red Board Honors Card */}
          <aside
            className="panel red-board"
            data-testid="domestic-bars"
            aria-label="国内工期红榜荣誉卡片"
            style={{
              background: '#ffffff',
              border: '1px solid rgba(11, 37, 69, 0.1)',
              borderTop: '3px solid #b42318',
              borderRadius: 12,
              padding: '16px 16px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <span
                  style={{
                    display: 'inline-flex',
                    padding: '2px 9px',
                    borderRadius: 999,
                    background: '#b42318',
                    color: '#ffffff',
                    fontSize: 11,
                    fontWeight: 800,
                  }}
                >
                  红榜
                </span>
                <strong style={{ fontSize: 15, color: '#0b2545' }}>已商运机组</strong>
              </div>
              <span style={{ fontSize: 11, color: '#5a6570', fontWeight: 650 }}>
                {order === 'asc' ? '从短到长' : '从长到短'}
              </span>
            </div>

            <p className="hint" style={{ margin: 0 }}>
              仅列已商运且 FCD/COD 完整机组{compact ? '（首页展示前列）' : '；点击行联动高亮左侧对标图'}。
            </p>

            <div style={{ display: 'grid', gap: 8, flex: 1, alignContent: 'start' }}>
              {shownRed.map((u, idx) => {
                const uid = String(u.id)
                const months = Number(u.actualMonths ?? 0)
                const rank = order === 'asc' ? idx + 1 : sortedRed.length - idx
                const pct = Math.min(100, Math.round((months / Math.max(90, months)) * 100))
                const barCol = months <= 66 ? '#1f7a4d' : months <= 75 ? '#b42318' : '#7a5410'
                const isSel = selectedId === uid
                const medalBg =
                  rank === 1 ? '#b42318' : rank === 2 ? '#c94a38' : rank === 3 ? '#a8422b' : '#ffffff'
                const medalCol = rank <= 3 ? '#ffffff' : '#8a1f13'

                return (
                  <button
                    key={uid}
                    type="button"
                    onClick={() => setSelectedId((prev) => (prev === uid ? null : uid))}
                    onMouseEnter={() => setHoveredId(uid)}
                    onMouseLeave={() => setHoveredId(null)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      background: isSel
                        ? '#fdecea'
                        : 'linear-gradient(90deg, #fdecea 0%, #fff7f6 100%)',
                      border: isSel
                        ? '2px solid #b42318'
                        : '1px solid rgba(180, 35, 24, 0.22)',
                      borderRadius: 9,
                      padding: '8px 10px',
                      cursor: 'pointer',
                      display: 'grid',
                      gap: 6,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                        <span
                          style={{
                            width: 21,
                            height: 21,
                            borderRadius: '50%',
                            background: medalBg,
                            color: medalCol,
                            border: rank > 3 ? '1.5px solid rgba(180, 35, 24, 0.35)' : undefined,
                            display: 'inline-grid',
                            placeItems: 'center',
                            fontSize: 11,
                            fontWeight: 800,
                            flexShrink: 0,
                          }}
                        >
                          {rank}
                        </span>
                        <strong style={{ fontSize: 13, color: '#0b2545', whiteSpace: 'nowrap' }}>
                          {String(u.name)}
                        </strong>
                        <span
                          style={{
                            padding: '1px 6px',
                            borderRadius: 5,
                            background: 'rgba(255, 255, 255, 0.85)',
                            border: '1px solid rgba(11, 37, 69, 0.12)',
                            fontSize: 10,
                            fontWeight: 700,
                            color: '#3d4754',
                          }}
                        >
                          {String(u.modelLabel)}
                        </span>
                      </div>
                      <em
                        style={{
                          fontStyle: 'normal',
                          fontSize: 14.5,
                          fontWeight: 800,
                          color: '#8a1f13',
                          fontVariantNumeric: 'tabular-nums',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {months} 月
                      </em>
                    </div>

                    <div
                      style={{
                        height: 5,
                        borderRadius: 999,
                        background: 'rgba(180, 35, 24, 0.12)',
                        overflow: 'hidden',
                      }}
                    >
                      <span
                        style={{
                          display: 'block',
                          width: `${pct}%`,
                          height: '100%',
                          background: barCol,
                          borderRadius: 999,
                        }}
                      />
                    </div>
                  </button>
                )
              })}
            </div>

            <div
              style={{
                paddingTop: 8,
                borderTop: '1px solid rgba(11, 37, 69, 0.08)',
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 11,
                color: '#5a6570',
              }}
            >
              <span>标尺：FCD+60 参考线</span>
              <span>
                共 {sortedRed.length} 台入选 · {Math.max(0, rows.length - sortedRed.length)} 台不入榜
              </span>
            </div>
          </aside>
        </div>
      ) : (
        /* Secondary Toggleable Detail Tables */
        <div style={{ display: 'grid', gap: 16 }}>
          <div className="panel pad">
            <h3 style={{ margin: '0 0 8px', color: '#0b2545' }}>红榜全表（已商运 · FCD 到 COD）</h3>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>名次</th>
                    <th>机组</th>
                    <th>型号</th>
                    <th>FCD</th>
                    <th>COD</th>
                    <th>FCD 到 COD（月）</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedRed.map((u, i) => (
                    <tr key={String(u.id)}>
                      <td>#{order === 'asc' ? i + 1 : sortedRed.length - i}</td>
                      <td style={{ fontWeight: 700, color: '#0b2545' }}>{String(u.name)}</td>
                      <td>{String(u.modelLabel)}</td>
                      <td>{String(u.fcdDate)}</td>
                      <td>{String(u.codDate)}</td>
                      <td style={{ fontWeight: 700, color: '#b42318' }}>{String(u.actualMonths)} 月</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel pad">
            <h3 style={{ margin: '0 0 6px', color: '#0b2545' }}>国内机组完整对照表</h3>
            <p className="hint" style={{ margin: '0 0 10px' }}>{meta.tableNote || meta.note}</p>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>机组</th>
                    <th>型号</th>
                    <th>状态</th>
                    <th>FCD</th>
                    <th>COD</th>
                    <th>FCD 到 COD（月）</th>
                    <th>开工至首次并网（另列）</th>
                    <th>计划工期（另列）</th>
                    <th>预测工期（另列）</th>
                    <th>说明</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((u) => (
                    <tr key={String(u.id)}>
                      <td style={{ fontWeight: 700, color: '#0b2545' }}>{String(u.name)}</td>
                      <td>{String(u.modelLabel)}</td>
                      <td>{statusLabel(String(u.status))}</td>
                      <td>{u.fcdDate ? String(u.fcdDate) : '—'}</td>
                      <td>{u.commercialDate ? String(u.commercialDate) : '—'}</td>
                      <td>{u.fcdCodMonths == null ? '—' : String(u.fcdCodMonths)}</td>
                      <td>{u.startGridMonths == null ? '—' : String(u.startGridMonths)}</td>
                      <td>{u.planMonths == null ? '—' : String(u.planMonths)}</td>
                      <td>{u.forecastMonths == null ? '—' : String(u.forecastMonths)}</td>
                      <td>
                        {[u.fcdCodMissingReason, u.startGridMissingReason].filter(Boolean).join('；') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Bottom 3 Visual Caliber Isolation Diagrams on Full Page */}
      {!compact && (
        <section aria-label="口径隔离图示说明" style={{ marginTop: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h3 style={{ margin: 0, fontSize: 15.5, color: '#0b2545' }}>口径隔离图示说明</h3>
            <span className="hint" style={{ margin: 0 }}>严禁将不同口径工期合并排名或混读</span>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))',
              gap: 12,
            }}
          >
            <article className="panel" style={{ padding: 14, display: 'grid', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 13.5, color: '#0b2545' }}>FCD → COD（国内红榜口径）</strong>
                <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 10.5, fontWeight: 700, background: '#fdecea', color: '#b42318' }}>
                  唯一入榜口径
                </span>
              </div>
              <svg viewBox="0 0 360 54" width="100%" height="54" role="img" aria-label="FCD 到 COD 里程碑链条">
                <line x1="34" y1="22" x2="326" y2="22" stroke="#b42318" strokeWidth="2.5" strokeLinecap="round" />
                <circle cx="34" cy="22" r="6.5" fill="#0b2545" />
                <circle cx="180" cy="22" r="4.5" fill="#ffffff" stroke="#b42318" strokeWidth="2" />
                <circle cx="326" cy="22" r="6.5" fill="#b42318" />
                <text x="34" y="45" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0b2545">FCD 浇筑</text>
                <text x="180" y="45" textAnchor="middle" fontSize="10" fill="#5a6570">安装调试与并网</text>
                <text x="326" y="45" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#b42318">COD 商运</text>
              </svg>
            </article>

            <article className="panel" style={{ padding: 14, display: 'grid', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 13.5, color: '#0b2545' }}>开工 → 首次并网（全球口径）</strong>
                <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 10.5, fontWeight: 700, background: '#eef3f8', color: '#1f5fbf' }}>
                  另列不混读
                </span>
              </div>
              <svg viewBox="0 0 360 54" width="100%" height="54" role="img" aria-label="开工至首次并网里程碑链条">
                <line x1="34" y1="22" x2="254" y2="22" stroke="#2563a6" strokeWidth="2.5" strokeLinecap="round" />
                <line x1="254" y1="22" x2="326" y2="22" stroke="#c5ced6" strokeWidth="2" strokeDasharray="4 3" />
                <circle cx="34" cy="22" r="6.5" fill="#0b2545" />
                <circle cx="254" cy="22" r="6.5" fill="#2563a6" />
                <circle cx="326" cy="22" r="4.5" fill="#ffffff" stroke="#8a96a3" strokeWidth="1.8" />
                <text x="34" y="45" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0b2545">开工</text>
                <text x="254" y="45" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#2563a6">首次并网</text>
                <text x="326" y="45" textAnchor="middle" fontSize="10" fill="#8a96a3">后续商运</text>
              </svg>
            </article>

            <article className="panel" style={{ padding: 14, display: 'grid', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 13.5, color: '#0b2545' }}>在建已持续时间（斜纹标识）</strong>
                <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 10.5, fontWeight: 700, background: '#e6f4f7', color: '#1d6678' }}>
                  不入排名
                </span>
              </div>
              <svg viewBox="0 0 360 54" width="100%" height="54" role="img" aria-label="在建已持续时间斜纹标识">
                <defs>
                  <pattern id="domCardHatch" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
                    <rect width="8" height="8" fill="#e6f4f7" />
                    <line x1="0" y1="0" x2="0" y2="8" stroke="#2b8399" strokeWidth="2.4" opacity="0.55" />
                  </pattern>
                </defs>
                <rect x="34" y="14" width="184" height="15" rx="4" fill="url(#domCardHatch)" stroke="#2b8399" strokeWidth="1.2" />
                <line x1="218" y1="21.5" x2="326" y2="21.5" stroke="#c5ced6" strokeWidth="2" strokeDasharray="4 3" />
                <circle cx="34" cy="21.5" r="5.5" fill="#0b2545" />
                <circle cx="326" cy="21.5" r="4.5" fill="#ffffff" stroke="#8a96a3" strokeWidth="1.8" />
                <text x="34" y="45" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0b2545">FCD</text>
                <text x="136" y="45" textAnchor="middle" fontSize="10" fontWeight="650" fill="#1d6678">至数据日已持续</text>
                <text x="326" y="45" textAnchor="middle" fontSize="10" fill="#8a96a3">预测 COD</text>
              </svg>
            </article>
          </div>

          <div style={{ marginTop: 12 }}>
            <ProvenanceNote p={sortedRed[0]?.provenance as never} />
          </div>
        </section>
      )}
    </section>
  )
}
