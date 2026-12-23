import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CatalogInfo, GlobalUnitsResponse } from '../api/client'
import { ProvenanceNote } from '../components/ProvenanceNote'
import { ReactorSymbolSvg, modelShape } from '../lib/reactorSymbols'
import { syncGlobeFrameHeight } from '../lib/globeFrame'
import { STATUS_COLOR } from './EnergyGlobe'
import { NuclearGlobeEmbed } from './NuclearGlobeEmbed'

const EMBED_SRC = '/global-nuclear-globe/index.html'
const STANDALONE_SRC = '/global-nuclear-globe/index.html?mode=standalone'

function catalogBanner(catalog: CatalogInfo | null | undefined, fallback: string) {
  if (!catalog) return fallback
  return `${catalog.isExample ? '示例数据，非生产数据' : '已发布批次数据'} · 批次 ${catalog.batch || '待接入'} · 数据日 ${catalog.dataAsOf || '待接入'}`
}

const STATUS_LABEL: Record<string, string> = {
  built_not_operating: '已建成未商运',
  operating: '在运',
  decommissioned: '退役',
  under_construction: '在建',
}

export function GlobalModule({
  data,
  embedded = false,
  compact = false,
  action,
}: {
  data: GlobalUnitsResponse | null
  embedded?: boolean
  compact?: boolean
  action?: React.ReactNode
}) {
  // Visual-First: default to embedded 3D globe tab!
  const [sideView, setSideView] = useState<'globe' | 'bars' | 'table'>('globe')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [keyword, setKeyword] = useState('')
  const [country, setCountry] = useState('')
  const [sort, setSort] = useState<'duration' | 'country' | 'model' | 'status'>('duration')
  const [statusFilter, setStatusFilter] = useState<Record<string, boolean>>({})
  const [reactorFilter, setReactorFilter] = useState<Record<string, boolean>>({})
  const inited = useRef(false)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const globeCleanupRef = useRef<(() => void) | null>(null)

  useEffect(
    () => () => {
      globeCleanupRef.current?.()
      globeCleanupRef.current = null
    },
    [],
  )

  useEffect(() => {
    if (sideView !== 'globe') {
      globeCleanupRef.current?.()
      globeCleanupRef.current = null
    }
  }, [sideView])

  useEffect(() => {
    if (!data) return
    setStatusFilter((prev) => {
      if (Object.keys(prev).length) return prev
      const s: Record<string, boolean> = {}
      data.legend.statuses.forEach((x) => {
        s[x.id] = true
      })
      return s
    })
    setReactorFilter((prev) => {
      if (Object.keys(prev).length) return prev
      const r: Record<string, boolean> = {}
      data.legend.reactors.forEach((x) => {
        r[x.id] = true
      })
      return r
    })
    if (!inited.current) {
      inited.current = true
      setSelectedId(data.items[0]?.id ?? null)
    }
  }, [data])

  const onIframeLoad = useCallback(() => {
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

    globeCleanupRef.current?.()
    globeCleanupRef.current = syncGlobeFrameHeight(iframe)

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

  const units = data?.items ?? []
  const countries = useMemo(
    () => [...new Set(units.map((u) => u.country))].sort((a, b) => a.localeCompare(b, 'zh')),
    [units],
  )

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return units.filter((u) => {
      if (statusFilter[u.status] === false) return false
      if (reactorFilter[u.model] === false) return false
      if (country && u.country !== country) return false
      if (!kw) return true
      return (
        u.name.toLowerCase().includes(kw) ||
        u.country.toLowerCase().includes(kw) ||
        u.model.toLowerCase().includes(kw) ||
        (u.modelShort || '').toLowerCase().includes(kw)
      )
    })
  }, [units, statusFilter, reactorFilter, country, keyword])

  const sorted = useMemo(() => {
    const arr = [...filtered]
    arr.sort((a, b) => {
      if (sort === 'duration') return (a.durationMonths || 0) - (b.durationMonths || 0)
      if (sort === 'country') return a.country.localeCompare(b.country, 'zh')
      if (sort === 'model') return a.model.localeCompare(b.model)
      return a.status.localeCompare(b.status)
    })
    return arr
  }, [filtered, sort])

  // Auto-select first filtered unit so right sticky detail card is never empty
  const selected = useMemo(() => {
    if (selectedId) {
      const match = sorted.find((u) => u.id === selectedId) || units.find((u) => u.id === selectedId)
      if (match) return match
    }
    return sorted[0] || units[0] || null
  }, [selectedId, sorted, units])

  const maxDur = Math.max(...sorted.map((u) => u.durationMonths || 0), 1)
  const allStatusOn = Boolean(
    data?.legend.statuses.every((s) => statusFilter[s.id] !== false),
  )
  const allModelOn = Boolean(
    data?.legend.reactors.every((s) => reactorFilter[s.id] !== false),
  )

  // Preserve homepage embedded 3D globe seamlessly
  if (embedded && compact) {
    return <NuclearGlobeEmbed action={action} />
  }

  if (!data) {
    return (
      <section className="module workspace-module" id="global">
        正在加载全球机组…
      </section>
    )
  }

  const modelText = (u: { model: string; modelShort: string }) =>
    u.model === 'OTHER' ? `其他型号 · ${u.modelShort}` : u.model

  const catalog = data.catalog
  const isExample = catalog ? catalog.isExample : true

  const toggleAllStatus = () => {
    const next: Record<string, boolean> = {}
    data.legend.statuses.forEach((s) => {
      next[s.id] = !allStatusOn
    })
    setStatusFilter(next)
  }

  const toggleAllModel = () => {
    const next: Record<string, boolean> = {}
    data.legend.reactors.forEach((s) => {
      next[s.id] = !allModelOn
    })
    setReactorFilter(next)
  }

  const resetFilters = () => {
    setKeyword('')
    setCountry('')
    setSort('duration')
    const sNext: Record<string, boolean> = {}
    data.legend.statuses.forEach((s) => {
      sNext[s.id] = true
    })
    const rNext: Record<string, boolean> = {}
    data.legend.reactors.forEach((r) => {
      rNext[r.id] = true
    })
    setStatusFilter(sNext)
    setReactorFilter(rNext)
  }

  return (
    <section className="module workspace-module" id="global">
      <div className="module-head">
        <div>
          <h2>全球核电机组</h2>
          <p className="module-desc">{data.durationRule}</p>
        </div>
        <div className="module-head-side module-head-side-row">
          <span className="module-helper">支持 3D 态势球体、工期条形图与工期表联动查看</span>
          {action}
          <div className="example-banner">
            {catalogBanner(catalog, data.exampleBanner || '示例数据，非生产数据')}
          </div>
        </div>
      </div>

      {/* 3-Row Multi-Dimensional Filter Toolbar Card */}
      <div
        className="panel"
        aria-label="多维检索与筛选"
        style={{
          padding: '15px 18px',
          marginBottom: 16,
          display: 'grid',
          gap: 11,
        }}
      >
        {/* Row 1: Keyword + Country + Sort + Counter + Reset */}
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <input
            className="input"
            style={{ flex: '1 1 240px', minWidth: 200 }}
            placeholder="关键词：国家 / 名称 / 型号（例如：HPR1000）"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            aria-label="关键词筛选"
          />
          <select
            className="input"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            aria-label="国家/地区筛选"
            style={{ minWidth: 148 }}
          >
            <option value="">全部国家/地区</option>
            {countries.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#3d4754' }}>
            排序
            <select
              className="input"
              value={sort}
              onChange={(e) => setSort(e.target.value as typeof sort)}
            >
              <option value="duration">工期（短→长）</option>
              <option value="country">国家/地区</option>
              <option value="model">型号</option>
              <option value="status">状态</option>
            </select>
          </label>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: '#0b2545',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              当前筛选：{sorted.length} 台（台账共 {units.length} 台）
            </span>
            <button type="button" className="btn btn-outline" onClick={resetFilters}>
              重置筛选
            </button>
          </div>
        </div>

        {/* Row 2: Status Dot Chips */}
        <div
          role="group"
          aria-label="状态筛选"
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            paddingTop: 10,
            borderTop: '1px solid rgba(11, 37, 69, 0.08)',
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 700, color: '#5a6570', minWidth: 36 }}>状态</span>
          <button
            type="button"
            className={`chip legend-chip ${allStatusOn ? 'on' : 'off'}`}
            aria-pressed={allStatusOn}
            onClick={toggleAllStatus}
            style={{
              background: allStatusOn ? '#0b2545' : '#f7f9fb',
              color: allStatusOn ? '#ffffff' : '#3d4754',
              borderColor: allStatusOn ? '#0b2545' : 'rgba(11, 37, 69, 0.14)',
              padding: '4px 11px',
              opacity: 1,
            }}
          >
            全部状态
          </button>
          {data.legend.statuses.map((s) => {
            const on = statusFilter[s.id] !== false
            return (
              <button
                key={s.id}
                type="button"
                className={`chip legend-chip ${on ? 'on' : 'off'}`}
                aria-pressed={on}
                onClick={() => setStatusFilter((f) => ({ ...f, [s.id]: f[s.id] === false }))}
                style={{
                  background: on ? '#ffffff' : '#f7f9fb',
                  borderColor: on ? 'rgba(11, 37, 69, 0.28)' : 'rgba(11, 37, 69, 0.1)',
                  padding: '4px 11px',
                  opacity: on ? 1 : 0.42,
                }}
              >
                <i style={{ background: STATUS_COLOR[s.id] || s.color }} />
                {s.label}
              </button>
            )
          })}
        </div>

        {/* Row 3: 7 Geometric ReactorSymbolSvg Model Chips */}
        <div
          role="group"
          aria-label="型号筛选"
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            paddingTop: 10,
            borderTop: '1px solid rgba(11, 37, 69, 0.08)',
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 700, color: '#5a6570', minWidth: 36 }}>型号</span>
          <button
            type="button"
            className={`chip legend-chip ${allModelOn ? 'on' : 'off'}`}
            aria-pressed={allModelOn}
            onClick={toggleAllModel}
            style={{
              background: allModelOn ? '#0b2545' : '#f7f9fb',
              color: allModelOn ? '#ffffff' : '#3d4754',
              borderColor: allModelOn ? '#0b2545' : 'rgba(11, 37, 69, 0.14)',
              padding: '4px 11px',
              opacity: 1,
            }}
          >
            全部型号
          </button>
          {data.legend.reactors.map((s) => {
            const on = reactorFilter[s.id] !== false
            return (
              <button
                key={s.id}
                type="button"
                className={`chip legend-chip ${on ? 'on' : 'off'}`}
                aria-pressed={on}
                onClick={() => setReactorFilter((f) => ({ ...f, [s.id]: f[s.id] === false }))}
                style={{
                  background: on ? '#ffffff' : '#f7f9fb',
                  borderColor: on ? 'rgba(11, 37, 69, 0.28)' : 'rgba(11, 37, 69, 0.1)',
                  padding: '4px 11px',
                  opacity: on ? 1 : 0.42,
                }}
              >
                <ReactorSymbolSvg
                  shape={modelShape(s.id)}
                  fill={on ? '#dce9f7' : '#e4eaf0'}
                  stroke="#0b2545"
                  size={12}
                  shortName={s.id === 'OTHER' ? '其他' : undefined}
                />
                {s.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Split Workspace (Left Visual/Table 1.6fr + Right Sticky Unit Detail Card 0.7fr) */}
      <div
        className="global-table-layout"
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.6fr) minmax(290px, 0.7fr)',
          gap: 16,
          alignItems: 'start',
        }}
      >
        <div className="panel pad global-side-table" style={{ padding: 16 }}>
          {/* 3-Tab Visual-First View Switch + Standalone Fullscreen Link */}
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
            <div className="tabs" role="tablist" aria-label="全球机组视图切换">
              <button
                type="button"
                role="tab"
                aria-selected={sideView === 'globe'}
                className={sideView === 'globe' ? 'active' : ''}
                onClick={() => setSideView('globe')}
              >
                3D 态势球体
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sideView === 'bars'}
                className={sideView === 'bars' ? 'active' : ''}
                onClick={() => setSideView('bars')}
              >
                工期条形图
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sideView === 'table'}
                className={sideView === 'table' ? 'active' : ''}
                onClick={() => setSideView('table')}
              >
                工期表
              </button>
            </div>

            <a
              className="link-action"
              href={STANDALONE_SRC}
              style={{
                color: '#1f5fbf',
                fontSize: 12.5,
                fontWeight: 650,
                whiteSpace: 'nowrap',
              }}
            >
              全屏独立打开 ↗
            </a>
          </div>

          {sideView === 'globe' ? (
            <div>
              <div
                style={{
                  borderRadius: 10,
                  overflow: 'hidden',
                  border: '1px solid rgba(11, 37, 69, 0.2)',
                  background: 'radial-gradient(circle at 50% 44%, #153864 0%, #0d2849 62%, #071828 100%)',
                }}
              >
                <iframe
                  ref={iframeRef}
                  className="nuclear-globe-frame"
                  title="全球核电机组 3D 态势"
                  src={EMBED_SRC}
                  onLoad={onIframeLoad}
                  style={{
                    width: '100%',
                    border: 0,
                    display: 'block',
                  }}
                />
              </div>
              <p className="hint" style={{ margin: '10px 0 0' }}>
                3D 态势球体支持拖动旋转与滚轮缩放；可切换「工期条形图」或「工期表」按上方筛选条件逐台检索并联动右侧单机详情卡。
              </p>
            </div>
          ) : sideView === 'bars' ? (
            <div style={{ display: 'grid', gap: 7, maxHeight: 580, overflowY: 'auto', paddingRight: 4 }}>
              {sorted.length === 0 ? (
                <p className="hint">当前筛选条件下无匹配机组。</p>
              ) : (
                sorted.map((u) => {
                  const isSel = selected?.id === u.id
                  return (
                    <button
                      key={u.id}
                      type="button"
                      className={`bar-row ${isSel ? 'selected' : ''}`}
                      onClick={() => setSelectedId(u.id)}
                      style={{
                        width: '100%',
                        border: isSel ? '1.5px solid #1f5fbf' : '1px solid rgba(11, 37, 69, 0.1)',
                        background: isSel ? '#eef3f8' : '#ffffff',
                        borderRadius: 8,
                        padding: '8px 11px',
                        cursor: 'pointer',
                        display: 'grid',
                        gridTemplateColumns: '190px 1fr 78px',
                        gap: 10,
                        alignItems: 'center',
                        textAlign: 'left',
                      }}
                    >
                      <span className="bar-label" style={{ fontSize: 12.5, fontWeight: 650, color: '#0b2545' }}>
                        <ReactorSymbolSvg
                          shape={modelShape(u.model)}
                          fill={STATUS_COLOR[u.status]}
                          size={12}
                          shortName={u.model === 'OTHER' ? u.modelShort : undefined}
                        />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {u.name}
                        </span>
                      </span>
                      <div
                        className="bar-track"
                        style={{
                          height: 11,
                          borderRadius: 999,
                          background: '#e4eaf0',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          className="bar-fill"
                          style={{
                            width: `${Math.max(4, ((u.durationMonths || 0) / maxDur) * 100)}%`,
                            height: '100%',
                            borderRadius: 999,
                            background: STATUS_COLOR[u.status] || '#2563a6',
                          }}
                        />
                      </div>
                      <span
                        style={{
                          textAlign: 'right',
                          fontSize: 12,
                          fontWeight: 700,
                          color: '#0b2545',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {u.durationMonths ?? '—'}
                        {u.durationKind === 'elapsed' ? '*' : ''} 月
                      </span>
                    </button>
                  )
                })
              )}
              <p className="hint" style={{ margin: '6px 0 0' }}>
                条形长度表示开工至首次并网的月数；标 * 的在建机组为截至数据日的已持续时间，不进入已完工排名。
              </p>
            </div>
          ) : (
            <div className="table-wrap" style={{ maxHeight: 580 }}>
              <table className="data">
                <thead>
                  <tr>
                    <th>机组</th>
                    <th>区域</th>
                    <th>型号</th>
                    <th>状态</th>
                    <th>开工</th>
                    <th>首次并网</th>
                    <th>建造工期</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((u) => {
                    const isSel = selected?.id === u.id
                    return (
                      <tr
                        key={u.id}
                        className={isSel ? 'selected' : ''}
                        onClick={() => setSelectedId(u.id)}
                        style={{
                          cursor: 'pointer',
                          background: isSel ? '#eef3f8' : undefined,
                        }}
                      >
                        <td style={{ fontWeight: isSel ? 700 : 500, color: '#0b2545' }}>{u.name}</td>
                        <td>{u.country}</td>
                        <td>
                          <span className="with-symbol">
                            <ReactorSymbolSvg
                              shape={modelShape(u.model)}
                              fill={STATUS_COLOR[u.status]}
                              size={12}
                              shortName={u.model === 'OTHER' ? u.modelShort : undefined}
                            />
                            {modelText(u)}
                          </span>
                        </td>
                        <td>
                          <i className="dot" style={{ background: STATUS_COLOR[u.status] }} />
                          {STATUS_LABEL[u.status] || u.status}
                        </td>
                        <td>{u.startDate || '—'}</td>
                        <td>{u.firstGridDate || '—'}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                          {u.durationMonths ?? '—'} 月{u.durationKind === 'elapsed' ? '（已持续）' : ''}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <p className="hint pad">
                {isExample ? '示例数据' : '已发布批次数据'} · 显示 {sorted.length} 条（已应用筛选）。在建机组只列已持续时间，不进入已完工排名。
              </p>
            </div>
          )}
        </div>

        {/* Right Sticky Unit Detail Card (auto-selected so never empty) */}
        <aside
          className="detail-card unit-panel"
          style={{
            position: 'sticky',
            top: 76,
            padding: 16,
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              padding: '2px 9px',
              borderRadius: 999,
              background: '#eef3f8',
              color: '#1f5fbf',
              fontSize: 11,
              fontWeight: 700,
              marginBottom: 8,
            }}
          >
            {selected ? (isExample ? '选中机组（示例）' : '选中机组') : '暂无匹配机组'}
          </span>

          {selected && (
            <h3 className="unit-selected-name" style={{ margin: '0 0 12px', fontSize: 19, color: '#0b2545' }}>
              {selected.name}
            </h3>
          )}

          <dl
            style={{
              margin: 0,
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: 10,
              paddingBottom: 12,
              borderBottom: '1px solid rgba(11, 37, 69, 0.1)',
            }}
          >
            <div style={{ background: '#f7f9fb', border: '1px solid rgba(11, 37, 69, 0.08)', borderRadius: 8, padding: '8px 10px' }}>
              <dt style={{ fontSize: 11, color: '#5a6570', marginBottom: 3 }}>状态</dt>
              <dd style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#0b2545', display: 'flex', alignItems: 'center', gap: 5 }}>
                {selected ? (
                  <>
                    <i
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        background: STATUS_COLOR[selected.status] || '#5a6570',
                        display: 'inline-block',
                      }}
                    />
                    {STATUS_LABEL[selected.status] || selected.status}
                  </>
                ) : (
                  '—'
                )}
              </dd>
            </div>

            <div style={{ background: '#f7f9fb', border: '1px solid rgba(11, 37, 69, 0.08)', borderRadius: 8, padding: '8px 10px' }}>
              <dt style={{ fontSize: 11, color: '#5a6570', marginBottom: 3 }}>型号</dt>
              <dd className="with-symbol" style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: '#0b2545' }}>
                {selected ? (
                  <>
                    <ReactorSymbolSvg
                      shape={modelShape(selected.model)}
                      fill={STATUS_COLOR[selected.status]}
                      size={13}
                      shortName={selected.model === 'OTHER' ? selected.modelShort : undefined}
                    />
                    {modelText(selected)}
                  </>
                ) : (
                  '—'
                )}
              </dd>
            </div>

            <div style={{ background: '#f7f9fb', border: '1px solid rgba(11, 37, 69, 0.08)', borderRadius: 8, padding: '8px 10px' }}>
              <dt style={{ fontSize: 11, color: '#5a6570', marginBottom: 3 }}>区域</dt>
              <dd style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#0b2545' }}>
                {selected ? selected.country : '—'}
              </dd>
            </div>

            <div style={{ background: '#f7f9fb', border: '1px solid rgba(11, 37, 69, 0.08)', borderRadius: 8, padding: '8px 10px' }}>
              <dt style={{ fontSize: 11, color: '#5a6570', marginBottom: 3 }}>建造工期</dt>
              <dd style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#0b2545', fontVariantNumeric: 'tabular-nums' }}>
                {selected
                  ? `${selected.durationMonths ?? '—'} 月${selected.durationKind === 'elapsed' ? '（已持续）' : ''}`
                  : '—'}
              </dd>
            </div>

            <div style={{ background: '#f7f9fb', border: '1px solid rgba(11, 37, 69, 0.08)', borderRadius: 8, padding: '8px 10px' }}>
              <dt style={{ fontSize: 11, color: '#5a6570', marginBottom: 3 }}>装机容量</dt>
              <dd style={{ margin: 0, fontSize: 13, fontWeight: 700, color: '#0b2545', fontVariantNumeric: 'tabular-nums' }}>
                {selected?.capacityMw ? `${selected.capacityMw} MW` : '—'}
              </dd>
            </div>

            <div style={{ background: '#f7f9fb', border: '1px solid rgba(11, 37, 69, 0.08)', borderRadius: 8, padding: '8px 10px' }}>
              <dt style={{ fontSize: 11, color: '#5a6570', marginBottom: 3 }}>开工 / 首次并网</dt>
              <dd style={{ margin: 0, fontSize: 11.5, fontWeight: 700, color: '#0b2545', fontVariantNumeric: 'tabular-nums' }}>
                {selected ? `${selected.startDate || '—'} / ${selected.firstGridDate || '—'}` : '—'}
              </dd>
            </div>
          </dl>

          {selected ? <ProvenanceNote p={selected.provenance} /> : null}
        </aside>
      </div>

      <p className="globe-source" style={{ marginTop: 12 }}>
        来源：{catalog?.source || '示例数据集（非生产）'} · 口径：
        {isExample ? '开工至首次并网的示例机组' : '开工至首次并网'} · 更新时间：
        {catalog?.dataAsOf || units[0]?.provenance.updatedAt || '2026-12-18'}
        {isExample ? '（示例）' : ''}
        {catalog ? ` · 批次：${catalog.batch || '待接入'} · 数据日：${catalog.dataAsOf || '待接入'}` : ''}
      </p>
    </section>
  )
}
