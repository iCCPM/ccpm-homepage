import { useMemo, useState } from 'react'

export type FeverZone = 'red' | 'yellow' | 'green'

export interface FeverPoint {
  id: string
  name: string
  shortLabel: string
  stage: string
  pct: number
  fcdMonth: number
  targetPct: number
  targetMonth: number
  deltaVsBenchmark: number
  overBenchmark: boolean
  zone: FeverZone
  zoneLabel: string
  color: string
  reasonLabel: string
  reason: string
  hint: string
  planDate: string
  actualOrForecastDate: string
  varianceDays: number
  points: Array<{ m: number; p: number }>
  raw: Record<string, unknown>
}

export function classifyFeverZone(item: Record<string, unknown>): FeverZone {
  const explicit = String(item.zone || '').toLowerCase()
  if (explicit === 'red' || explicit === 'yellow' || explicit === 'green') {
    return explicit
  }
  const attention = String(item.attention || 'normal')
  const variance = Number(item.varianceDays ?? 0)
  if (attention === 'alert' || variance >= 85) return 'red'
  if (attention === 'watch' || variance >= 30) return 'yellow'
  return 'green'
}

function hashSeed(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

function extractShortLabel(name: string, index: number): string {
  const m = name.match(/机组([甲乙丙丁戊己庚辛壬癸0-9A-Za-z]+)/)
  if (m && m[1]) return m[1]
  const parts = name.split(/[·\s]+/).filter(Boolean)
  const tail = parts[parts.length - 1] || name
  if (tail.length <= 3) return tail
  return tail.slice(-2) || `#${index + 1}`
}

function deriveFeverPoint(
  item: Record<string, unknown>,
  index: number,
  dataAsOf?: string | null,
): FeverPoint {
  const id = String(item.id || `unit-${index}`)
  const name = String(item.name || `机组 ${index + 1}`)
  const stage = String(item.stage || '在建')
  const pct = Math.max(0, Math.min(100, Number(item.completionPct ?? 0)))
  const varianceDays = Number(item.varianceDays ?? 0)
  const zone = classifyFeverZone(item)
  const seed = hashSeed(id)

  const expectedMonth = (pct / 100) * 58
  let fcdMonth: number
  if (typeof item.fcdMonth === 'number' && Number.isFinite(item.fcdMonth)) {
    fcdMonth = Math.max(4, Math.min(68, item.fcdMonth))
  } else {
    let timelineMonths: number | null = null
    const timeline = item.timeline as Array<Record<string, string>> | undefined
    const fcdStr = timeline?.[0]?.actual || timeline?.[0]?.plan
    if (fcdStr && /^\d{4}-\d{2}/.test(fcdStr) && pct < 100) {
      const refStr = dataAsOf && /^\d{4}-\d{2}/.test(dataAsOf) ? dataAsOf : '2026-12'
      const fy = Number(fcdStr.slice(0, 4))
      const fm = Number(fcdStr.slice(5, 7))
      const ry = Number(refStr.slice(0, 4))
      const rm = Number(refStr.slice(5, 7))
      const diff = (ry - fy) * 12 + (rm - fm)
      if (diff >= 4 && diff <= 68) {
        timelineMonths = diff
      }
    }

    if (zone === 'green') {
      if (pct >= 100) {
        fcdMonth = varianceDays < 0 ? 52 : 55
      } else {
        const target = Math.max(6, Math.min(54, Math.round(expectedMonth - 4 - (seed % 4))))
        fcdMonth = timelineMonths != null && timelineMonths <= expectedMonth ? timelineMonths : target
      }
    } else if (zone === 'yellow') {
      const target = Math.max(12, Math.min(59, Math.round(expectedMonth + 4 + (seed % 4))))
      fcdMonth =
        timelineMonths != null && timelineMonths > expectedMonth && timelineMonths <= expectedMonth + 9
          ? timelineMonths
          : target
    } else {
      const target = Math.max(18, Math.min(66, Math.round(expectedMonth + 10 + (seed % 5))))
      fcdMonth = timelineMonths != null && timelineMonths >= expectedMonth + 8 ? timelineMonths : target
    }
  }

  const benchmarkAtMonth = Math.min(100, (fcdMonth / 58) * 100)
  const deltaVsBenchmark = Number((pct - benchmarkAtMonth).toFixed(1))
  const overBenchmark = fcdMonth > 58 && pct < 100

  const targetPct =
    typeof item.targetPct === 'number' && Number.isFinite(item.targetPct)
      ? Math.max(pct, Math.min(100, item.targetPct))
      : pct >= 98
        ? 100
        : Math.min(100, Math.round(pct + Math.min(18, (100 - pct) * 0.42 + 6)))

  const targetMonth = pct >= 100 ? fcdMonth : Math.min(70, Math.round(fcdMonth + 7 + (seed % 3)))

  const steps = Math.max(2, Math.min(5, Math.round(fcdMonth / 12) + 1))
  const points: Array<{ m: number; p: number }> = [{ m: 0, p: 0 }]
  for (let s = 1; s < steps; s += 1) {
    const t = s / steps
    const m = Math.round(fcdMonth * t)
    const curve = Math.sin(t * Math.PI) * ((seed % 5) - 2) * 1.4
    const p = Math.max(2, Math.min(pct - 2, Math.round(pct * Math.pow(t, 0.96) + curve)))
    points.push({ m, p })
  }
  points.push({ m: fcdMonth, p: pct })

  const palette: Record<FeverZone, string[]> = {
    green: ['#1f7a4d', '#248a58', '#16653d'],
    yellow: ['#c47a12', '#b9720e', '#9e620d'],
    red: ['#b42318', '#912018', '#c0392b'],
  }
  const color = palette[zone][index % palette[zone].length]

  const zoneLabel =
    zone === 'red' ? '红区关注' : zone === 'yellow' ? '黄区预警' : '绿区正常'

  const delayReason = String(item.delayReason || '').trim()
  const risk = String(item.risk || '').trim()
  const recent = String(item.recent || '').trim()
  const next = String(item.next || '').trim()

  const reasonLabel =
    zone === 'red'
      ? '延误原因 / 关键制约'
      : zone === 'yellow'
        ? '缓冲消耗 / 关注项'
        : '进展亮点 / 近期状态'

  const reason =
    zone === 'green'
      ? recent || (risk && risk !== '无' ? risk : '关键路径节拍受控，缓冲余量充足。')
      : delayReason || (risk && risk !== '无' ? risk : recent || '关键路径窗口偏紧，正按计划跟踪纠偏。')

  const hint = next
    ? `下一步：${next} · 点击锁定下方里程碑`
    : '点击锁定下方里程碑时间轴'

  return {
    id,
    name,
    shortLabel: extractShortLabel(name, index),
    stage,
    pct,
    fcdMonth,
    targetPct,
    targetMonth,
    deltaVsBenchmark,
    overBenchmark,
    zone,
    zoneLabel,
    color,
    reasonLabel,
    reason,
    hint,
    planDate: item.planDate ? String(item.planDate) : '待接入',
    actualOrForecastDate: item.actualOrForecastDate ? String(item.actualOrForecastDate) : '待接入',
    varianceDays,
    points,
    raw: item,
  }
}

export interface FeverChartProps {
  items: Array<Record<string, unknown>>
  selectedId?: string | null
  onSelect?: (id: string) => void
  compact?: boolean
  isExample?: boolean
  title?: string
  dataAsOf?: string | null
}

const ZONE_ORDER: Record<FeverZone, number> = { red: 0, yellow: 1, green: 2 }

export function FeverChart({
  items,
  selectedId = null,
  onSelect,
  compact = false,
  isExample = true,
  title = '在建核电项目进展监控图（红黄绿发烧图）',
  dataAsOf,
}: FeverChartProps) {
  const [zoneFilter, setZoneFilter] = useState<'all' | FeverZone>('all')
  const [hoveredId, setHoveredId] = useState<string | null>(null)

  const tracks = useMemo(() => {
    return items
      .map((item, idx) => deriveFeverPoint(item, idx, dataAsOf))
      .sort((a, b) => ZONE_ORDER[a.zone] - ZONE_ORDER[b.zone] || b.fcdMonth - a.fcdMonth)
  }, [items, dataAsOf])

  const counts = useMemo(() => {
    let red = 0
    let yellow = 0
    let green = 0
    tracks.forEach((t) => {
      if (t.zone === 'red') red += 1
      else if (t.zone === 'yellow') yellow += 1
      else green += 1
    })
    return { all: tracks.length, red, yellow, green }
  }, [tracks])

  const defaultFocus = useMemo(() => {
    return (
      tracks.find((t) => t.zone === 'red') ||
      tracks.find((t) => t.zone === 'yellow') ||
      tracks[0] ||
      null
    )
  }, [tracks])

  const focusedId = hoveredId || selectedId || null
  const tooltipTrack =
    tracks.find((t) => t.id === focusedId) || defaultFocus

  const visibleList = useMemo(() => {
    if (zoneFilter === 'all') return tracks
    return tracks.filter((t) => t.zone === zoneFilter)
  }, [tracks, zoneFilter])

  // SVG coordinate system (viewBox 0 0 720 380)
  const W = 720
  const H = 380
  const L = 52
  const R = 696
  const T = 26
  const B = 338
  const plotW = R - L
  const plotH = B - T
  const xOf = (m: number) => L + (Math.max(0, Math.min(72, m)) / 72) * plotW
  const yOf = (p: number) => B - (Math.max(0, Math.min(100, p)) / 100) * plotH

  const x58 = xOf(58)
  const x55 = xOf(55)
  const x10 = xOf(10)
  const y8 = yOf(8)
  const snapshotMonth =
    dataAsOf && /^\d{4}-\d{2}/.test(dataAsOf)
      ? `${dataAsOf.slice(0, 4)}年${Number(dataAsOf.slice(5, 7))}月`
      : '当前快照'

  // Position tooltip smartly inside SVG frame to avoid covering the focused dot
  const tooltipPos = useMemo(() => {
    if (!tooltipTrack) return { left: '12%', top: '10%' }
    const dotXRatio = (xOf(tooltipTrack.fcdMonth) / W) * 100
    const dotYRatio = (yOf(tooltipTrack.pct) / H) * 100
    const leftPct = dotXRatio > 52 ? Math.max(8, dotXRatio - 46) : Math.min(52, dotXRatio + 4)
    const topPct = dotYRatio > 58 ? Math.max(8, dotYRatio - 38) : Math.min(46, Math.max(8, dotYRatio - 6))
    return {
      left: `${Math.round(leftPct)}%`,
      top: `${Math.round(topPct)}%`,
    }
  }, [tooltipTrack])

  if (tracks.length === 0) {
    return (
      <div className="panel pad" style={{ marginBottom: 16 }}>
        <p className="hint" style={{ margin: 0 }}>暂无纳入发烧图监控的机组数据。</p>
      </div>
    )
  }

  return (
    <section
      className="panel viz-card"
      aria-label="在建核电项目进展监控图"
      style={{
        padding: compact ? 14 : 18,
        marginBottom: 16,
        background: '#ffffff',
        border: '1px solid rgba(11, 37, 69, 0.1)',
        borderRadius: 12,
      }}
    >
      <div
        className="viz-split-73"
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 7fr) minmax(260px, 3fr)',
          gap: compact ? 14 : 20,
          alignItems: 'stretch',
        }}
      >
        {/* Left 70%: Pure Inline SVG Fever Chart */}
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minWidth: 0 }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              marginBottom: 10,
            }}
          >
            <h3 style={{ margin: 0, fontSize: compact ? 15 : 17, fontWeight: 700, color: '#0b2545' }}>
              {title}
            </h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, fontSize: 11.5, color: '#3d4754' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 12, height: 10, borderRadius: 2, background: '#eef6f1', border: '1px solid rgba(31,122,77,0.35)', display: 'inline-block' }} />
                绿区（正常/提前）
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 12, height: 10, borderRadius: 2, background: '#fff7e0', border: '1px solid rgba(196,122,18,0.35)', display: 'inline-block' }} />
                黄区（缓冲预警）
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 12, height: 10, borderRadius: 2, background: '#fdf0ef', border: '1px solid rgba(180,35,24,0.35)', display: 'inline-block' }} />
                红区（滞后告警）
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <strong style={{ color: '#0b2545' }}>▼</strong> 年底目标
              </span>
            </div>
          </div>

          <div
            style={{
              position: 'relative',
              border: '1px solid rgba(11, 37, 69, 0.1)',
              borderRadius: 10,
              background: '#ffffff',
              padding: '8px 8px 4px',
            }}
          >
            {/* 4-Layer Interactive Tooltip */}
            {tooltipTrack && (
              <div
                role="status"
                aria-live="polite"
                style={{
                  position: 'absolute',
                  left: tooltipPos.left,
                  top: tooltipPos.top,
                  width: compact ? 276 : 306,
                  maxWidth: 'calc(100% - 20px)',
                  background: 'rgba(255, 255, 255, 0.97)',
                  border: '1px solid rgba(11, 37, 69, 0.22)',
                  borderRadius: 10,
                  boxShadow: '0 10px 26px rgba(11, 37, 69, 0.14)',
                  padding: '9px 11px',
                  zIndex: 12,
                  pointerEvents: 'none',
                  display: 'grid',
                  gap: 6,
                  transition: 'left 0.16s ease, top 0.16s ease',
                }}
              >
                {/* Layer 1: Unit + Month + FCD+XX + Zone Badge */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <strong style={{ fontSize: 12, color: '#0b2545', lineHeight: 1.3 }}>
                    {tooltipTrack.name} · {snapshotMonth}（FCD+{tooltipTrack.fcdMonth}）
                  </strong>
                  <span
                    className={
                      tooltipTrack.zone === 'red'
                        ? 'badge-red'
                        : tooltipTrack.zone === 'yellow'
                          ? 'badge-amber'
                          : 'badge-green'
                    }
                    style={{
                      display: 'inline-flex',
                      padding: '2px 7px',
                      borderRadius: 999,
                      fontSize: 10.5,
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                      background:
                        tooltipTrack.zone === 'red'
                          ? '#fdecea'
                          : tooltipTrack.zone === 'yellow'
                            ? '#fff6df'
                            : '#e3f3eb',
                      color:
                        tooltipTrack.zone === 'red'
                          ? '#b42318'
                          : tooltipTrack.zone === 'yellow'
                            ? '#7a5410'
                            : '#1f7a4d',
                    }}
                  >
                    {tooltipTrack.zoneLabel}
                  </span>
                </div>

                {/* Layer 2: Metrics Strip */}
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    color: '#3d4754',
                    background: '#f7f9fb',
                    border: '1px solid rgba(11, 37, 69, 0.08)',
                    borderRadius: 6,
                    padding: '4px 7px',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  <span>
                    实际 <strong style={{ color: '#0b2545' }}>{tooltipTrack.pct}%</strong>
                  </span>
                  <span style={{ color: '#9aa5b1' }}>｜</span>
                  <span>
                    较 FCD+58{' '}
                    <strong
                      style={{
                        color:
                          tooltipTrack.zone === 'red'
                            ? '#b42318'
                            : tooltipTrack.zone === 'yellow'
                              ? '#7a5410'
                              : '#1f7a4d',
                      }}
                    >
                      {tooltipTrack.overBenchmark
                        ? '越过基准'
                        : `${tooltipTrack.deltaVsBenchmark > 0 ? '+' : ''}${tooltipTrack.deltaVsBenchmark}%`}
                    </strong>
                  </span>
                  <span style={{ color: '#9aa5b1' }}>｜</span>
                  <span>
                    年底目标 <strong style={{ color: '#0b2545' }}>{tooltipTrack.targetPct}%</strong>
                  </span>
                </div>

                {/* Layer 3: Delay Reason / Key Constraint */}
                <div style={{ fontSize: 11.5, lineHeight: 1.45, color: '#1f2933' }}>
                  <strong style={{ color: '#0b2545' }}>{tooltipTrack.reasonLabel}：</strong>
                  {tooltipTrack.reason}
                </div>

                {/* Layer 4: Corrective / Action Prompt */}
                <div
                  style={{
                    fontSize: 10.5,
                    color: '#1f5fbf',
                    fontWeight: 650,
                    borderTop: '1px solid rgba(11, 37, 69, 0.08)',
                    paddingTop: 4,
                  }}
                >
                  {tooltipTrack.hint}
                </div>
              </div>
            )}

            <svg
              viewBox={`0 0 ${W} ${H}`}
              width="100%"
              style={{
                display: 'block',
                height: compact ? 316 : 382,
                maxHeight: compact ? 336 : 410,
              }}
              role="img"
              aria-label={title}
              onMouseLeave={() => setHoveredId(null)}
            >
              {/* Soft 3-Zone Background */}
              <rect x={L} y={T} width={plotW} height={plotH} fill="#fdf0ef" />
              <polygon points={`${L},${T} ${x58},${T} ${x10},${B} ${L},${B}`} fill="#fff7e0" />
              <polygon points={`${L},${T} ${x55},${T} ${L},${y8}`} fill="#eef6f1" />

              {/* Y-Axis Gridlines (every 20%) */}
              {[0, 20, 40, 60, 80, 100].map((pctTick) => {
                const gy = yOf(pctTick)
                return (
                  <g key={pctTick}>
                    <line
                      x1={L}
                      y1={gy}
                      x2={R}
                      y2={gy}
                      stroke="rgba(11, 37, 69, 0.08)"
                      strokeWidth={1}
                    />
                    <text
                      x={L - 7}
                      y={gy + 3.5}
                      textAnchor="end"
                      fontSize={10}
                      fill="#5a6570"
                    >
                      {pctTick}%
                    </text>
                  </g>
                )
              })}

              {/* X-Axis Gridlines & Ticks */}
              {[0, 12, 24, 36, 48, 58, 72].map((mTick) => {
                const gx = xOf(mTick)
                const isBench = mTick === 58
                return (
                  <g key={mTick}>
                    {!isBench && mTick > 0 && (
                      <line
                        x1={gx}
                        y1={T}
                        x2={gx}
                        y2={B}
                        stroke="rgba(11, 37, 69, 0.06)"
                        strokeWidth={1}
                      />
                    )}
                    <text
                      x={gx}
                      y={B + 17}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={isBench ? 700 : 400}
                      fill={isBench ? '#0b2545' : '#5a6570'}
                    >
                      FCD+{mTick}
                    </text>
                  </g>
                )
              })}

              {/* Zone Boundary Dashed Lines & FCD+58 Benchmark */}
              <line
                x1={L}
                y1={y8}
                x2={x55}
                y2={T}
                stroke="#1f7a4d"
                strokeWidth={1.1}
                strokeDasharray="4 4"
                opacity={0.55}
              />
              <line
                x1={x10}
                y1={B}
                x2={x58}
                y2={T}
                stroke="#b42318"
                strokeWidth={1.1}
                strokeDasharray="4 4"
                opacity={0.55}
              />
              <line
                x1={L}
                y1={B}
                x2={x58}
                y2={T}
                stroke="#1f5fbf"
                strokeWidth={1.4}
                strokeDasharray="6 4"
                opacity={0.7}
              />
              <line
                x1={x58}
                y1={T}
                x2={x58}
                y2={B}
                stroke="#0b2545"
                strokeWidth={1.4}
                strokeDasharray="5 3"
                opacity={0.75}
              />
              <rect
                x={x58 - 34}
                y={T + 5}
                width={68}
                height={18}
                rx={4}
                fill="#ffffff"
                stroke="rgba(11, 37, 69, 0.22)"
              />
              <text
                x={x58}
                y={T + 17}
                textAnchor="middle"
                fontSize={9.5}
                fontWeight={700}
                fill="#0b2545"
              >
                基准 FCD+58
              </text>

              {/* Axes */}
              <line x1={L} y1={T} x2={L} y2={B} stroke="#3d4754" strokeWidth={1.2} />
              <line x1={L} y1={B} x2={R} y2={B} stroke="#3d4754" strokeWidth={1.2} />

              {/* Unit Trajectories */}
              {tracks.map((tr) => {
                const isFocused = focusedId === tr.id
                const matchesZone = zoneFilter === 'all' || tr.zone === zoneFilter
                let opacity = 1
                if (focusedId) {
                  opacity = isFocused ? 1 : 0.18
                } else if (!matchesZone) {
                  opacity = 0.18
                }

                const polyPoints = tr.points
                  .map((pt) => `${xOf(pt.m).toFixed(1)},${yOf(pt.p).toFixed(1)}`)
                  .join(' ')
                const curX = xOf(tr.fcdMonth)
                const curY = yOf(tr.pct)
                const tgtX = xOf(tr.targetMonth)
                const tgtY = yOf(tr.targetPct)
                const strokeW = isFocused ? 3.4 : tr.zone === 'red' ? 2.4 : 2.1

                return (
                  <g
                    key={tr.id}
                    style={{ cursor: 'pointer', opacity, transition: 'opacity 0.18s ease' }}
                    onMouseEnter={() => setHoveredId(tr.id)}
                    onClick={() => onSelect?.(tr.id)}
                  >
                    {/* Invisible wide hit path for effortless hover/click */}
                    <polyline
                      points={polyPoints}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={14}
                    />
                    <polyline
                      points={polyPoints}
                      fill="none"
                      stroke={tr.color}
                      strokeWidth={strokeW}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {/* Dashed projection to year-end target */}
                    {tr.pct < 100 && (
                      <>
                        <line
                          x1={curX}
                          y1={curY}
                          x2={tgtX}
                          y2={tgtY}
                          stroke={tr.color}
                          strokeWidth={1.5}
                          strokeDasharray="4 3"
                        />
                        <polygon
                          points={`${tgtX},${tgtY + 4.5} ${tgtX - 4.5},${tgtY - 3.5} ${tgtX + 4.5},${tgtY - 3.5}`}
                          fill={tr.color}
                        />
                      </>
                    )}
                    {/* Selection outer ring */}
                    {isFocused && (
                      <circle
                        cx={curX}
                        cy={curY}
                        r={9.5}
                        fill="none"
                        stroke={tr.color}
                        strokeWidth={1.6}
                        strokeDasharray="3 2"
                      />
                    )}
                    {/* Latest point solid dot */}
                    <circle
                      cx={curX}
                      cy={curY}
                      r={isFocused ? 6 : 5}
                      fill={tr.color}
                      stroke="#ffffff"
                      strokeWidth={1.6}
                    />
                    {/* Crisp label with white halo */}
                    <text
                      x={curX + 9}
                      y={curY + 3}
                      fontSize={11}
                      fontWeight={700}
                      fill={tr.color}
                      stroke="#ffffff"
                      strokeWidth={3.5}
                      paintOrder="stroke"
                    >
                      {tr.shortLabel}
                    </text>
                  </g>
                )
              })}
            </svg>
          </div>

          <p className="hint" style={{ margin: '8px 0 0', fontSize: 11 }}>
            {isExample ? '示例数据，非生产数据' : '已发布批次数据'} · 横轴 FCD 起算月数 / 纵轴实际进展评估值（基准 FCD+58）；点击任意轨迹同步联动下方卡片与里程碑
          </p>
        </div>

        {/* Right 30%: Interactive Zone Filter Pills + Unit Focus List */}
        <aside
          aria-label="落区汇总与单机聚焦"
          style={{
            background: '#f7f9fb',
            border: '1px solid rgba(11, 37, 69, 0.1)',
            borderRadius: 10,
            padding: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            minWidth: 0,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
            <strong style={{ fontSize: 13.5, color: '#0b2545' }}>落区汇总与单机聚焦</strong>
            <span style={{ fontSize: 11, color: '#5a6570' }}>悬停/点击高亮</span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }} role="group" aria-label="按落区筛选机组">
            {(
              [
                ['all', `全部 ${counts.all}`],
                ['red', `红区 ${counts.red}`],
                ['yellow', `黄区 ${counts.yellow}`],
                ['green', `绿区 ${counts.green}`],
              ] as const
            ).map(([zKey, label]) => {
              const active = zoneFilter === zKey
              return (
                <button
                  key={zKey}
                  type="button"
                  onClick={() => setZoneFilter(zKey)}
                  style={{
                    border: active ? '1px solid #0b2545' : '1px solid rgba(11, 37, 69, 0.14)',
                    background: active ? '#0b2545' : '#ffffff',
                    color: active ? '#ffffff' : '#3d4754',
                    borderRadius: 6,
                    padding: '4px 9px',
                    fontSize: 11,
                    fontWeight: 650,
                    cursor: 'pointer',
                  }}
                >
                  {label}
                </button>
              )
            })}
          </div>

          <div
            style={{
              display: 'grid',
              gap: 6,
              overflowY: 'auto',
              maxHeight: compact ? 250 : 320,
              alignContent: 'start',
            }}
          >
            {visibleList.length === 0 ? (
              <p className="hint" style={{ margin: '8px 0' }}>当前落区暂无项目</p>
            ) : (
              visibleList.map((tr) => {
                const isSelected = selectedId === tr.id
                const isHovered = hoveredId === tr.id
                return (
                  <button
                    key={tr.id}
                    type="button"
                    onMouseEnter={() => setHoveredId(tr.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => onSelect?.(tr.id)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      border: isSelected
                        ? '1.5px solid #1f5fbf'
                        : isHovered
                          ? '1px solid #1f5fbf'
                          : '1px solid rgba(11, 37, 69, 0.1)',
                      background: isSelected || isHovered ? '#eef3f8' : '#ffffff',
                      borderRadius: 8,
                      padding: '8px 10px',
                      cursor: 'pointer',
                      display: 'grid',
                      gridTemplateColumns: '10px 1fr auto',
                      gap: 8,
                      alignItems: 'center',
                      transition: 'border-color 0.14s ease, background-color 0.14s ease',
                    }}
                  >
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        background: tr.color,
                        display: 'inline-block',
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <span
                        style={{
                          display: 'block',
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: '#0b2545',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {tr.name}
                      </span>
                      <span style={{ display: 'block', fontSize: 11, color: '#5a6570' }}>
                        {tr.zoneLabel} ·{' '}
                        {tr.overBenchmark
                          ? '越过基准'
                          : `较基准 ${tr.deltaVsBenchmark > 0 ? '+' : ''}${tr.deltaVsBenchmark}%`}
                      </span>
                    </div>
                    <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      <strong style={{ display: 'block', fontSize: 12.5, color: '#0b2545' }}>
                        {tr.pct}%
                      </strong>
                      <span style={{ fontSize: 10.5, color: '#5a6570' }}>FCD+{tr.fcdMonth}</span>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </aside>
      </div>
    </section>
  )
}
