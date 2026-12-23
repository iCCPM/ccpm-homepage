import { useEffect, useMemo, useRef, useState } from 'react'
import { client, type CatalogInfo } from '../api/client'
import { FeverChart, classifyFeverZone } from '../components/FeverChart'
import { ExampleBanner } from '../components/ProvenanceNote'
import { navigate } from '../lib/router'

function catalogBanner(catalog: CatalogInfo | null | undefined, fallback: string) {
  if (!catalog) return fallback
  return `${catalog.isExample ? '示例数据，非生产数据' : '已发布批次数据'} · 批次 ${catalog.batch || '待接入'} · 数据日 ${catalog.dataAsOf || '待接入'}`
}

function nodeState(
  timeline: Array<Record<string, string>>,
  index: number,
): 'done' | 'current' | 'todo' {
  const node = timeline[index]
  if (node?.actual) return 'done'
  const firstOpen = timeline.findIndex((t) => !t.actual)
  if (index === firstOpen) return 'current'
  return 'todo'
}

function statusTone(stage: string) {
  if (stage.includes('商运')) return { label: '在运', color: '#1f7a4d' }
  return { label: '在建', color: '#2563a6' }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function MilestoneIcon({ state }: { state: 'done' | 'current' | 'todo' }) {
  if (state === 'done') {
    return (
      <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
        <circle cx="11" cy="11" r="10" fill="#e3f3eb" stroke="#1f7a4d" strokeWidth="1.4" />
        <path
          d="M6.8 11.3L9.7 14.1L15.4 8.2"
          fill="none"
          stroke="#1f7a4d"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )
  }
  if (state === 'current') {
    return (
      <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
        <circle cx="11" cy="11" r="10" fill="#eef3f8" stroke="#1f5fbf" strokeWidth="1.6" />
        <circle cx="11" cy="11" r="5" fill="#1f5fbf" />
      </svg>
    )
  }
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <circle cx="11" cy="11" r="9" fill="#ffffff" stroke="#c5ced6" strokeWidth="1.8" />
    </svg>
  )
}

export function HualongModule({
  compact = false,
  action,
}: {
  compact?: boolean
  action?: React.ReactNode
}) {
  const [group, setGroup] = useState('hpr10')
  const [groups, setGroups] = useState<Array<{ id: string; label: string }>>([
    { id: 'hpr10', label: '华龙一号 1.0' },
    { id: 'hpr20', label: '华龙一号 2.0' },
    { id: 'other', label: '其他机组' },
  ])
  const [items, setItems] = useState<Array<Record<string, unknown>>>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [banner, setBanner] = useState('示例数据，非生产数据')
  const [catalog, setCatalog] = useState<CatalogInfo | null>(null)
  const [error, setError] = useState('')

  // Export popover state (full page only)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportScopes, setExportScopes] = useState<string[]>(['hpr10', 'hpr20'])
  const [exportFormat, setExportFormat] = useState<'html' | 'pdf'>('html')
  const [exportBusy, setExportBusy] = useState(false)
  const [exportToast, setExportToast] = useState('')
  const exportWrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    client
      .hualong(group)
      .then((r) => {
        if (cancelled) return
        setGroups(r.groups)
        setItems(r.items)
        setBanner(r.exampleBanner || '示例数据，非生产数据')
        setCatalog(r.catalog || null)
        const preferred =
          r.items.find((p) => classifyFeverZone(p) === 'red') ||
          r.items.find((p) => classifyFeverZone(p) === 'yellow') ||
          r.items.find((p) => {
            const tl = (p.timeline as Array<Record<string, string>>) || []
            return tl.some((t) => t.actual) && tl.some((t) => !t.actual)
          }) ||
          r.items[0] ||
          null
        setSelectedId(preferred ? String(preferred.id) : null)
        setError('')
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [group, compact])

  useEffect(() => {
    if (!exportOpen) return
    const onDocClick = (ev: MouseEvent) => {
      if (exportWrapRef.current && !exportWrapRef.current.contains(ev.target as Node)) {
        setExportOpen(false)
      }
    }
    document.addEventListener('click', onDocClick)
    return () => document.removeEventListener('click', onDocClick)
  }, [exportOpen])

  const isExample = catalog ? catalog.isExample : true

  const zoneCounts = useMemo(() => {
    let green = 0
    let yellow = 0
    let red = 0
    items.forEach((p) => {
      const z = classifyFeverZone(p)
      if (z === 'red') red += 1
      else if (z === 'yellow') yellow += 1
      else green += 1
    })
    return { total: items.length, green, yellow, red }
  }, [items])

  const activeItem = useMemo(() => {
    if (selectedId) {
      const found = items.find((p) => String(p.id) === selectedId)
      if (found) return found
    }
    return (
      items.find((p) => {
        const timeline = (p.timeline as Array<Record<string, string>>) || []
        return timeline.some((t) => t.actual) && timeline.some((t) => !t.actual)
      }) ||
      items[0] ||
      null
    )
  }, [items, selectedId])

  const activeGroupLabel = groups.find((g) => g.id === group)?.label || '华龙项目群'

  const toggleExportScope = (gid: string) => {
    setExportScopes((prev) =>
      prev.includes(gid) ? prev.filter((x) => x !== gid) : [...prev, gid],
    )
  }

  const handleExportReport = async () => {
    if (exportFormat === 'pdf') {
      setExportOpen(false)
      setExportToast('')
      setTimeout(() => window.print(), 120)
      return
    }
    const scopes = exportScopes.length ? exportScopes : [group]
    setExportBusy(true)
    setExportToast('')
    try {
      const responses = await Promise.all(scopes.map((gid) => client.hualong(gid)))
      const sectionsHtml = responses
        .map((res) => {
          const gLabel = res.groups.find((g) => g.id === res.group)?.label || res.group
          const rows = res.items
            .map((p) => {
              const z = classifyFeverZone(p)
              const zLabel = z === 'red' ? '红区关注' : z === 'yellow' ? '黄区预警' : '绿区正常'
              const zColor = z === 'red' ? '#b42318' : z === 'yellow' ? '#7a5410' : '#1f7a4d'
              return `<tr>
                <td><strong>${escapeHtml(String(p.name || ''))}</strong></td>
                <td>${escapeHtml(String(p.stage || ''))}</td>
                <td>${Number(p.completionPct ?? 0)}%</td>
                <td style="color:${zColor};font-weight:700;">${zLabel}</td>
                <td>${escapeHtml(String(p.planDate || '待接入'))} / ${escapeHtml(String(p.actualOrForecastDate || '待接入'))}</td>
                <td>${escapeHtml(String(p.recent || '—'))}</td>
                <td>${escapeHtml(String(p.risk || '—'))}</td>
              </tr>`
            })
            .join('')
          return `<section style="margin-top:20px;">
            <h2 style="font-size:16px;color:#0b2545;border-left:4px solid #2563a6;padding-left:10px;">${escapeHtml(gLabel)}（${res.items.length} 台）</h2>
            <table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:8px;">
              <thead>
                <tr style="background:#f4f7fa;color:#0b2545;">
                  <th style="padding:8px;border:1px solid #d9e2ec;text-align:left;">项目/机组</th>
                  <th style="padding:8px;border:1px solid #d9e2ec;text-align:left;">阶段</th>
                  <th style="padding:8px;border:1px solid #d9e2ec;text-align:left;">进展</th>
                  <th style="padding:8px;border:1px solid #d9e2ec;text-align:left;">落区状态</th>
                  <th style="padding:8px;border:1px solid #d9e2ec;text-align:left;">计划 / 实际或预测</th>
                  <th style="padding:8px;border:1px solid #d9e2ec;text-align:left;">近期进展</th>
                  <th style="padding:8px;border:1px solid #d9e2ec;text-align:left;">风险与制约</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </section>`
        })
        .join('')

      const reportHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>核电建设管理智库 · 华龙项目群进展汇报简报</title>
</head>
<body style="font-family:'PingFang SC','Microsoft YaHei',system-ui,sans-serif;color:#1f2933;margin:28px;background:#ffffff;">
  <div style="border-bottom:2px solid #0b2545;padding-bottom:12px;display:flex;justify-content:space-between;align-items:flex-end;">
    <div>
      <h1 style="margin:0;font-size:22px;color:#0b2545;">核电建设管理智库 · 华龙项目群进展简报</h1>
      <p style="margin:6px 0 0;font-size:12px;color:#5a6570;">${escapeHtml(catalogBanner(catalog, banner))}</p>
    </div>
    <span style="font-size:12px;color:#7a5410;background:#fff6df;border:1px solid #f0d7a2;padding:4px 10px;border-radius:999px;font-weight:700;">封闭局域网离线简报</span>
  </div>
  ${sectionsHtml}
  <p style="margin-top:24px;font-size:11px;color:#5a6570;border-top:1px solid #d9e2ec;padding-top:10px;">
    本离线简报由核电建设管理智库本地生成，零外链依赖；红黄绿落区基于 FCD+58 参考基准评估。
  </p>
</body>
</html>`

      const blob = new Blob([reportHtml], { type: 'text/html;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `华龙项目群进展简报-${catalog?.dataAsOf || 'snapshot'}.html`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setExportToast(`已生成并下载离线 HTML 简报（含 ${scopes.length} 个项目群）`)
    } catch (e) {
      setExportToast(`导出失败：${(e as Error).message}`)
    } finally {
      setExportBusy(false)
    }
  }

  const displayedCards = compact ? items.slice(0, 3) : items

  return (
    <section className="module" id="hualong">
      <div className="module-head">
        <div>
          <h2>华龙项目群</h2>
          {!compact && (
            <p className="module-desc">
              按机组类型分组查看在建红黄绿发烧图、偏差预警、工程治理抽屉与 7 节点关键里程碑。
            </p>
          )}
        </div>
        <div className="module-head-side module-head-side-row">
          <span className="module-helper">红黄绿发烧图联动项目群与里程碑</span>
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
          <ExampleBanner text={catalogBanner(catalog, banner || '示例数据，非生产数据')} />
        </div>
      </div>

      {error && <p className="hint">{error}</p>}

      {/* Top Toolbar: Group Tabs + Summary Zone Pills + Export Report Popover */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 14,
        }}
      >
        <div className="tabs project-tabs" role="tablist" aria-label="机组类型分组">
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={group === g.id}
              className={group === g.id ? 'active' : ''}
              onClick={() => setGroup(g.id)}
            >
              {g.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }} aria-label="监控汇总统计">
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '4px 10px',
                borderRadius: 999,
                fontSize: 11.5,
                fontWeight: 700,
                background: '#ffffff',
                color: '#0b2545',
                border: '1px solid rgba(11, 37, 69, 0.12)',
              }}
            >
              纳入监控 {zoneCounts.total} 台
            </span>
            <span
              className="badge-green"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '4px 10px',
                borderRadius: 999,
                fontSize: 11.5,
                fontWeight: 700,
                background: '#eef6f1',
                color: '#1f7a4d',
                border: '1px solid rgba(31, 122, 77, 0.22)',
              }}
            >
              <i style={{ width: 6, height: 6, borderRadius: '50%', background: '#1f7a4d', display: 'inline-block' }} />
              绿区正常 {zoneCounts.green} 台
            </span>
            <span
              className="badge-amber"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '4px 10px',
                borderRadius: 999,
                fontSize: 11.5,
                fontWeight: 700,
                background: '#fff7e0',
                color: '#7a5410',
                border: '1px solid rgba(196, 122, 18, 0.28)',
              }}
            >
              <i style={{ width: 6, height: 6, borderRadius: '50%', background: '#c47a12', display: 'inline-block' }} />
              黄区预警 {zoneCounts.yellow} 台
            </span>
            <span
              className="badge-red"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '4px 10px',
                borderRadius: 999,
                fontSize: 11.5,
                fontWeight: 700,
                background: '#fdf0ef',
                color: '#b42318',
                border: '1px solid rgba(180, 35, 24, 0.25)',
              }}
            >
              <i style={{ width: 6, height: 6, borderRadius: '50%', background: '#b42318', display: 'inline-block' }} />
              红区关注 {zoneCounts.red} 台
            </span>
          </div>

          {!compact && (
            <div ref={exportWrapRef} style={{ position: 'relative' }}>
              <button
                type="button"
                className="btn btn-outline"
                aria-expanded={exportOpen}
                onClick={(e) => {
                  e.stopPropagation()
                  setExportOpen((v) => !v)
                  setExportToast('')
                }}
                style={{
                  borderColor: '#1f5fbf',
                  color: '#1f5fbf',
                  background: exportOpen ? '#eef3f8' : '#ffffff',
                }}
              >
                导出进展报告 ↓
              </button>

              {exportOpen && (
                <div
                  role="dialog"
                  aria-label="导出进展报告配置"
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 'calc(100% + 8px)',
                    width: 320,
                    background: '#ffffff',
                    border: '1px solid rgba(11, 37, 69, 0.2)',
                    borderRadius: 10,
                    boxShadow: '0 14px 32px rgba(11, 37, 69, 0.16)',
                    padding: '14px 16px',
                    zIndex: 45,
                    display: 'grid',
                    gap: 12,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      borderBottom: '1px solid rgba(11, 37, 69, 0.1)',
                      paddingBottom: 8,
                    }}
                  >
                    <strong style={{ fontSize: 13, color: '#0b2545' }}>导出项目群进展报告</strong>
                    <span style={{ fontSize: 11, color: '#5a6570' }}>
                      {catalog?.dataAsOf || '当前批次'}
                    </span>
                  </div>

                  <div style={{ display: 'grid', gap: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#0b2545' }}>选择项目群范围</span>
                    {groups.map((g) => (
                      <label
                        key={g.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 7,
                          fontSize: 12,
                          color: '#3d4754',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={exportScopes.includes(g.id)}
                          onChange={() => toggleExportScope(g.id)}
                        />
                        {g.label}
                      </label>
                    ))}
                  </div>

                  <div style={{ display: 'grid', gap: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#0b2545' }}>导出格式</span>
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        fontSize: 12,
                        color: '#3d4754',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="radio"
                        name="hlExportFormat"
                        checked={exportFormat === 'html'}
                        onChange={() => setExportFormat('html')}
                      />
                      离线 HTML 汇报简报（单文件零外链）
                    </label>
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        fontSize: 12,
                        color: '#3d4754',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="radio"
                        name="hlExportFormat"
                        checked={exportFormat === 'pdf'}
                        onChange={() => setExportFormat('pdf')}
                      />
                      打印 PDF 汇报版（调用系统打印）
                    </label>
                  </div>

                  {exportToast && (
                    <div
                      style={{
                        padding: '6px 10px',
                        borderRadius: 6,
                        background: '#e3f3eb',
                        color: '#1f7a4d',
                        fontSize: 11.5,
                        fontWeight: 700,
                      }}
                    >
                      {exportToast}
                    </div>
                  )}

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'flex-end',
                      gap: 8,
                      paddingTop: 8,
                      borderTop: '1px solid rgba(11, 37, 69, 0.1)',
                    }}
                  >
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => setExportOpen(false)}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={exportBusy}
                      onClick={handleExportReport}
                    >
                      {exportBusy ? '生成中…' : '生成并导出报告'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Centerpiece: Interactive 7:3 Fever Chart */}
      <FeverChart
        items={items}
        selectedId={selectedId}
        onSelect={(id) => setSelectedId(id)}
        compact={compact}
        isExample={isExample}
        title={`${activeGroupLabel} · 在建核电项目进展监控图（红黄绿发烧图）`}
        dataAsOf={catalog?.dataAsOf}
      />

      {!error && items.length === 0 && <p className="hint">暂无内容</p>}

      {/* 3-Column Project Cards */}
      <div
        className="card-grid-3"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: 14,
        }}
      >
        {displayedCards.map((p) => {
          const pid = String(p.id)
          const isSelected = activeItem ? String(activeItem.id) === pid : false
          const zone = classifyFeverZone(p)
          const tone = statusTone(String(p.stage || ''))
          const pct = Number(p.completionPct ?? 0)
          const zoneBg = zone === 'red' ? '#fdecea' : zone === 'yellow' ? '#fff6df' : '#e3f3eb'
          const zoneCol = zone === 'red' ? '#b42318' : zone === 'yellow' ? '#7a5410' : '#1f7a4d'
          const zoneText = zone === 'red' ? '红区 · 关注' : zone === 'yellow' ? '黄区 · 预警' : '绿区 · 正常'

          return (
            <article
              key={pid}
              className={`group-card attention-${String(p.attention || 'normal')}`}
              onClick={() => setSelectedId(pid)}
              style={{
                background: isSelected ? '#eef3f8' : '#ffffff',
                border: isSelected ? '2px solid #1f5fbf' : '1px solid rgba(11, 37, 69, 0.1)',
                borderRadius: 12,
                padding: 15,
                cursor: 'pointer',
                display: 'grid',
                gap: 9,
                boxShadow: isSelected
                  ? '0 8px 22px rgba(31, 95, 191, 0.12)'
                  : '0 6px 18px rgba(16, 35, 61, 0.05)',
                transition: 'border-color 0.15s ease, background-color 0.15s ease',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 15.5, color: '#0b2545' }}>{String(p.name)}</h3>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: 12,
                    color: '#3d4754',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <i
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: tone.color,
                      display: 'inline-block',
                    }}
                  />
                  {tone.label}
                </span>
              </div>

              <div style={{ fontSize: 12, color: '#5a6570' }}>
                {String(p.stage)} · {String(p.attentionText || '')}
                {p.planDate || p.actualOrForecastDate
                  ? ` ｜ 计划 ${p.planDate ? String(p.planDate) : '待接入'} / ${p.actualOrForecastDate ? String(p.actualOrForecastDate) : '待接入'}`
                  : ''}
              </div>

              <div
                style={{
                  height: 8,
                  borderRadius: 999,
                  background: '#e4eaf0',
                  overflow: 'hidden',
                }}
              >
                <span
                  style={{
                    display: 'block',
                    height: '100%',
                    width: `${Math.max(0, Math.min(100, pct))}%`,
                    background: zone === 'red' ? '#b42318' : zone === 'yellow' ? '#c47a12' : '#2563a6',
                    borderRadius: 999,
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                <span style={{ fontWeight: 700, color: '#0b2545', fontVariantNumeric: 'tabular-nums' }}>
                  {isExample ? '示例进度' : '进度'} {pct}%
                </span>
                <span
                  style={{
                    display: 'inline-flex',
                    padding: '2px 8px',
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 700,
                    background: zoneBg,
                    color: zoneCol,
                  }}
                >
                  {isSelected ? `${zoneText} · 已选中` : zoneText}
                </span>
              </div>
            </article>
          )
        })}
      </div>

      {/* Expanded Governance Drawer (Full Page /projects/hualong) */}
      {!compact && activeItem && (
        <section
          aria-label="选中项目详细治理抽屉"
          style={{
            marginTop: 16,
            background: '#ffffff',
            border: '1px solid rgba(31, 95, 191, 0.28)',
            borderLeft: '4px solid #1f5fbf',
            borderRadius: 12,
            boxShadow: '0 8px 22px rgba(16, 35, 61, 0.06)',
            padding: '16px 18px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
              paddingBottom: 10,
              marginBottom: 12,
              borderBottom: '1px solid rgba(11, 37, 69, 0.1)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: 16, color: '#0b2545' }}>
                {String(activeItem.name)} · 工程治理详情
              </h3>
              {(() => {
                const z = classifyFeverZone(activeItem)
                const vDays = Number(activeItem.varianceDays ?? 0)
                return (
                  <span
                    style={{
                      display: 'inline-flex',
                      padding: '2px 9px',
                      borderRadius: 999,
                      fontSize: 11,
                      fontWeight: 700,
                      background: z === 'red' ? '#fdecea' : z === 'yellow' ? '#fff6df' : '#e3f3eb',
                      color: z === 'red' ? '#b42318' : z === 'yellow' ? '#7a5410' : '#1f7a4d',
                    }}
                  >
                    {z === 'red' ? '红区关注' : z === 'yellow' ? '黄区预警' : '绿区正常'}
                    {vDays !== 0 ? ` · 偏差 ${vDays > 0 ? '+' : ''}${vDays} 天` : ' · 按期受控'}
                  </span>
                )
              })()}
            </div>
            <span style={{ fontSize: 12, color: '#5a6570' }}>
              当前阶段：{String(activeItem.stage)} · 进度 {Number(activeItem.completionPct ?? 0)}%
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 14,
            }}
          >
            <div
              style={{
                background: '#f7f9fb',
                border: '1px solid rgba(11, 37, 69, 0.08)',
                borderRadius: 8,
                padding: '11px 13px',
              }}
            >
              <h4 style={{ margin: '0 0 6px', fontSize: 13, color: '#0b2545' }}>近期进展</h4>
              <p style={{ margin: 0, fontSize: 12.5, color: '#3d4754', lineHeight: 1.6 }}>
                {String(activeItem.recent || '暂无近期进展说明')}
              </p>
            </div>
            <div
              style={{
                background: '#f7f9fb',
                border: '1px solid rgba(11, 37, 69, 0.08)',
                borderRadius: 8,
                padding: '11px 13px',
              }}
            >
              <h4 style={{ margin: '0 0 6px', fontSize: 13, color: '#0b2545' }}>下一步计划</h4>
              <p style={{ margin: 0, fontSize: 12.5, color: '#3d4754', lineHeight: 1.6 }}>
                {String(activeItem.next || '暂无下一步计划说明')}
              </p>
            </div>
            <div
              style={{
                background: '#f7f9fb',
                border: '1px solid rgba(11, 37, 69, 0.08)',
                borderRadius: 8,
                padding: '11px 13px',
              }}
            >
              <h4 style={{ margin: '0 0 6px', fontSize: 13, color: '#0b2545' }}>主要风险与纠偏措施</h4>
              <p style={{ margin: 0, fontSize: 12.5, color: '#3d4754', lineHeight: 1.6 }}>
                {String(activeItem.risk || '暂无风险条目')}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 7-Node Milestone Timeline with Crisp Inline SVG Status Icons */}
      {activeItem && (
        <div
          className="panel pad milestone-board"
          style={{ marginTop: 16, padding: compact ? 14 : 18 }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
              marginBottom: 12,
            }}
          >
            <h3 style={{ margin: 0, fontSize: 15, color: '#0b2545' }}>
              {String(activeItem.name)} · 7 节点里程碑时间轴
            </h3>
            <span className="hint" style={{ margin: 0 }}>
              已完成 ✓ · 当前节点 ● · 待开展 ○ · {isExample ? '示例里程碑' : '计划/实际日期'}
            </span>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))',
              gap: 10,
            }}
          >
            {((activeItem.timeline as Array<Record<string, string>>) || []).map((t, i, arr) => {
              const state = nodeState(arr, i)
              return (
                <div
                  key={t.key || i}
                  className={`milestone-node is-${state}`}
                  style={{
                    background: state === 'current' ? '#eef3f8' : '#f7f9fb',
                    border:
                      state === 'current'
                        ? '1.5px solid #1f5fbf'
                        : '1px solid rgba(11, 37, 69, 0.1)',
                    borderRadius: 10,
                    padding: 10,
                    display: 'grid',
                    gap: 4,
                    fontSize: 12,
                  }}
                >
                  <MilestoneIcon state={state} />
                  <strong style={{ color: '#0b2545', fontSize: 13 }}>{t.label}</strong>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 650,
                      color:
                        state === 'done'
                          ? '#1f7a4d'
                          : state === 'current'
                            ? '#1f5fbf'
                            : '#5a6570',
                    }}
                  >
                    {state === 'done' ? '已完成' : state === 'current' ? '当前节点' : '待开展'}
                  </span>
                  <span style={{ fontSize: 11, color: '#5a6570', fontVariantNumeric: 'tabular-nums' }}>
                    {t.actual || t.plan || '待接入'}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}
