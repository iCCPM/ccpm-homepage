import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import * as XLSX from 'xlsx'
import {
  client,
  type ScheduleBenchmarkGroupId,
  type ScheduleBenchmarkItem,
  type ScheduleBenchmarkResponse,
  type ScheduleBenchmarkStageKey,
  type SessionUser,
} from '../api/client'
import { ExampleBanner } from '../components/ProvenanceNote'
import {
  SCHEDULE_BENCHMARK_GROUPS,
  SCHEDULE_BENCHMARK_MAX_SELECTED,
  SCHEDULE_BENCHMARK_MIN_SELECTED,
  SCHEDULE_BENCHMARK_MILESTONES,
  SCHEDULE_BENCHMARK_STAGES,
  formatScheduleDelta,
  formatScheduleMonths,
  scheduleGroupLabel,
  scheduleStageLabel,
  scheduleVisibilityLabel,
} from '../../shared/schedule-benchmark'
import './schedule-benchmark.css'

/* ============================================================================
 * 进度计划对标（独立路由 /projects/schedule-benchmark）
 * - 多计划概览：分组筛选 + 名称搜索 + 卡片勾选 2–4 个（默认 3 个，基准 60 月方案）
 * - 对标区：可切换基准并自动算总工期差值；图 1 总工期与分阶段耗时、图 2 关键里程碑时间轴、
 *   图 3 关键路径/关键链核心工作对照（图表 / 明细对标表切换 + 导出 .xlsx）
 * - CCPM360 只读探测：连通时提示已连接并可刷新；离线零报错自动展示本地只读快照
 * - 完全离线：xlsx 来自本地依赖，无任何外链/CDN 请求
 * ========================================================================== */

const STAGE_META = SCHEDULE_BENCHMARK_STAGES
const MILESTONE_META = SCHEDULE_BENCHMARK_MILESTONES

const PLAN_COLORS = ['#1f5fbf', '#0b2545', '#1f7a4d', '#7a5410']

type GroupFilter = 'all' | ScheduleBenchmarkGroupId
type WorkViewMode = 'chart' | 'table'

interface TooltipState {
  x: number
  y: number
  title: string
  rows: Array<[string, string]>
  note?: string
}

interface WorkCompareRow {
  key: string
  name: string
  stage: ScheduleBenchmarkStageKey
  values: Record<string, number | null>
  deltas: Record<string, number | null>
  maxAbsDelta: number
  maxDuration: number
}

function clampDelta(value: number): number {
  const rounded = Math.round(value * 10) / 10
  return Object.is(rounded, -0) ? 0 : rounded
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function DeltaChip({ delta, baseline }: { delta: number; baseline?: boolean }) {
  if (baseline) return <span className="sb-delta is-base">基准</span>
  const d = clampDelta(delta)
  const cls = d < 0 ? 'is-down' : d > 0 ? 'is-up' : 'is-flat'
  return <span className={`sb-delta ${cls}`}>{formatScheduleDelta(d)}</span>
}

function buildWorkRows(
  selectedItems: ScheduleBenchmarkItem[],
  baselineItem: ScheduleBenchmarkItem | null,
): WorkCompareRow[] {
  if (!baselineItem) return []
  const rowsMap = new Map<string, WorkCompareRow>()
  const ordered = [baselineItem, ...selectedItems.filter((it) => it.id !== baselineItem.id)]
  for (const item of ordered) {
    const baseWorks = new Map(baselineItem.criticalWorks.map((w) => [w.name, w.durationMonths]))
    for (const work of item.criticalWorks || []) {
      let row = rowsMap.get(work.name)
      if (!row) {
        row = {
          key: work.name,
          name: work.name,
          stage: work.stage,
          values: {},
          deltas: {},
          maxAbsDelta: 0,
          maxDuration: 0,
        }
        rowsMap.set(work.name, row)
      }
      row.values[item.id] = work.durationMonths
      if (item.id !== baselineItem.id) {
        const baseVal = baseWorks.get(work.name)
        row.deltas[item.id] =
          baseVal !== undefined && Number.isFinite(baseVal)
            ? round3(work.durationMonths - baseVal)
            : null
      }
    }
  }
  const stageRank: Record<ScheduleBenchmarkStageKey, number> = {
    civil: 0,
    install: 1,
    commission: 2,
  }
  const rows = Array.from(rowsMap.values())
  for (const row of rows) {
    let maxAbs = 0
    let maxDur = 0
    for (const item of selectedItems) {
      const val = row.values[item.id]
      const num = typeof val === 'number' && Number.isFinite(val) ? val : null
      if (num != null) maxDur = Math.max(maxDur, num)
      if (item.id === baselineItem.id) {
        row.deltas[item.id] = null
        continue
      }
      if (row.deltas[item.id] === undefined) row.deltas[item.id] = null
      const d = row.deltas[item.id]
      if (typeof d === 'number') maxAbs = Math.max(maxAbs, Math.abs(d))
    }
    row.maxAbsDelta = maxAbs
    row.maxDuration = maxDur > 0 ? maxDur : 1
  }
  rows.sort((a, b) => stageRank[a.stage] - stageRank[b.stage])
  return rows
}

export function ScheduleBenchmarkPage({
  user,
  onLogin,
}: {
  user: SessionUser | null
  onLogin?: () => void
}) {
  const [data, setData] = useState<ScheduleBenchmarkResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadSeq, setReloadSeq] = useState(0)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [baselineId, setBaselineId] = useState('')
  const [groupFilter, setGroupFilter] = useState<GroupFilter>('all')
  const [search, setSearch] = useState('')
  const [workView, setWorkView] = useState<WorkViewMode>('chart')
  const [tip, setTip] = useState<TooltipState | null>(null)
  const [selectNote, setSelectNote] = useState('')
  const [exportNote, setExportNote] = useState('')
  const initializedRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    client
      .scheduleBenchmark()
      .then((res) => {
        if (cancelled) return
        setData(res)
        const idSet = new Set(res.items.map((it) => it.id))
        const minSel = Math.min(res.defaults?.minSelected ?? SCHEDULE_BENCHMARK_MIN_SELECTED, res.items.length)
        const maxSel = res.defaults?.maxSelected ?? SCHEDULE_BENCHMARK_MAX_SELECTED
        setSelectedIds((prev) => {
          if (initializedRef.current) {
            const kept = prev.filter((id) => idSet.has(id))
            if (kept.length >= minSel && kept.length > 0) return kept.slice(0, maxSel)
          }
          const next: string[] = []
          for (const id of res.defaults?.selectedIds || []) {
            if (idSet.has(id) && !next.includes(id) && next.length < maxSel) next.push(id)
          }
          for (const it of res.items) {
            if (next.length >= minSel) break
            if (!next.includes(it.id)) next.push(it.id)
          }
          return next.slice(0, maxSel)
        })
        setBaselineId((prev) => {
          if (initializedRef.current && prev && idSet.has(prev)) return prev
          if (res.defaults?.baselineId && idSet.has(res.defaults.baselineId)) {
            return res.defaults.baselineId
          }
          return res.items[0]?.id || ''
        })
        initializedRef.current = true
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message || '加载进度计划对标数据失败')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [user?.id, reloadSeq])

  const items = useMemo(() => data?.items ?? [], [data])
  const minSelected = Math.min(
    data?.defaults?.minSelected ?? SCHEDULE_BENCHMARK_MIN_SELECTED,
    Math.max(items.length, 1),
  )
  const maxSelected = data?.defaults?.maxSelected ?? SCHEDULE_BENCHMARK_MAX_SELECTED
  const groups = data?.groups ?? SCHEDULE_BENCHMARK_GROUPS
  const milestones = data?.milestones ?? MILESTONE_META

  const selectedItems = useMemo(
    () => items.filter((it) => selectedIds.includes(it.id)),
    [items, selectedIds],
  )

  const effectiveBaselineId = selectedItems.some((it) => it.id === baselineId)
    ? baselineId
    : selectedItems[0]?.id || ''
  const baselineItem = selectedItems.find((it) => it.id === effectiveBaselineId) || null

  const colorMap = useMemo(() => {
    const map = new Map<string, string>()
    selectedItems.forEach((it, idx) => map.set(it.id, PLAN_COLORS[idx % PLAN_COLORS.length]))
    return map
  }, [selectedItems])

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((item) => {
      if (groupFilter !== 'all' && !item.groupIds.includes(groupFilter)) return false
      if (!q) return true
      return `${item.id} ${item.name} ${item.version} ${scheduleGroupLabel(item.groupIds[0] || 'hpr10')} ${item.note}`
        .toLowerCase()
        .includes(q)
    })
  }, [items, groupFilter, search])

  const workRows = useMemo(
    () => buildWorkRows(selectedItems, baselineItem),
    [selectedItems, baselineItem],
  )

  const maxDiffKey = useMemo(() => {
    let best = ''
    let bestVal = 0
    for (const row of workRows) {
      if (row.maxAbsDelta > bestVal) {
        bestVal = row.maxAbsDelta
        best = row.key
      }
    }
    return best
  }, [workRows])

  const timeline = useMemo(() => {
    const maxTotal = selectedItems.reduce((m, it) => Math.max(m, it.totalMonths || 0), 0)
    const step = maxTotal <= 60 ? 10 : 20
    const ticks: number[] = []
    for (let t = 0; t <= Math.ceil(Math.max(maxTotal, 1) / step) * step; t += step) ticks.push(t)
    return { maxTotal, ticks, axisMax: ticks[ticks.length - 1] || 1 }
  }, [selectedItems])

  const toggleSelect = (id: string) => {
    const exists = selectedIds.includes(id)
    if (!exists && selectedIds.length >= maxSelected) {
      setSelectNote(`最多同时勾选 ${maxSelected} 个计划参与对标，请先取消一个已选计划。`)
      return
    }
    if (exists && selectedIds.length <= minSelected) {
      setSelectNote(`至少保留 ${minSelected} 个计划参与对标，可切换基准计划或更换勾选方案。`)
      return
    }
    const next = exists ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]
    setSelectedIds(next)
    setSelectNote('')
    setExportNote('')
    if (exists && (id === effectiveBaselineId || !next.includes(baselineId))) {
      const defaultBase = data?.defaults?.baselineId || ''
      const fallback = next.find((x) => x === defaultBase) || next[0] || ''
      setBaselineId(fallback)
    }
  }

  const resetDefault = () => {
    const idSet = new Set(items.map((it) => it.id))
    const maxSel = maxSelected
    const minSel = Math.min(data?.defaults?.minSelected ?? SCHEDULE_BENCHMARK_MIN_SELECTED, items.length)
    const next: string[] = []
    for (const id of data?.defaults?.selectedIds || []) {
      if (idSet.has(id) && !next.includes(id) && next.length < maxSel) next.push(id)
    }
    for (const it of items) {
      if (next.length >= minSel) break
      if (!next.includes(it.id)) next.push(it.id)
    }
    const finalIds = next.slice(0, maxSel)
    setSelectedIds(finalIds)
    const defaultBase = data?.defaults?.baselineId || ''
    setBaselineId(defaultBase && finalIds.includes(defaultBase) ? defaultBase : finalIds[0] || '')
    setSelectNote('')
    setExportNote('')
  }

  const showTip = (
    ev: { clientX: number; clientY: number },
    title: string,
    rows: Array<[string, string]>,
    note?: string,
  ) => {
    const w = 300
    const h = 84 + rows.length * 22 + (note ? 32 : 0)
    let x = ev.clientX + 14
    let y = ev.clientY + 14
    if (x + w > window.innerWidth - 8) x = ev.clientX - w - 14
    if (y + h > window.innerHeight - 8) y = ev.clientY - h - 14
    if (x < 8) x = 8
    if (y < 8) y = 8
    setTip({ x, y, title, rows, note })
  }

  const hideTip = () => setTip(null)

  const exportXlsx = () => {
    if (!baselineItem || selectedItems.length === 0) return
    const overviewHeader = [
      '计划名称',
      '计划编号',
      '分组',
      '版本',
      '更新时间',
      '总工期（月）',
      '相对基准（月）',
      '土建（月）',
      '安装（月）',
      '调试（月）',
      '穹顶吊装（FCD+月）',
      '冷试（FCD+月）',
      '热试（FCD+月）',
      '装料（FCD+月）',
      'COD（FCD+月）',
      '可见级别',
      '备注',
    ]
    const overviewRows = selectedItems.map((item) => {
      const isBase = item.id === baselineItem.id
      return [
        item.name,
        item.id,
        item.groupIds.map((g) => scheduleGroupLabel(g)).join('|'),
        item.version,
        item.updatedAt,
        item.totalMonths,
        isBase ? '基准' : formatScheduleDelta(round3(item.totalMonths - baselineItem.totalMonths)),
        item.stages.civil,
        item.stages.install,
        item.stages.commission,
        item.milestones.dome,
        item.milestones.coldTest,
        item.milestones.hotTest,
        item.milestones.fuelLoad,
        item.milestones.cod,
        scheduleVisibilityLabel(item.visibility),
        item.note || '',
      ]
    })

    const msHeader = ['计划名称', '里程碑', 'FCD+月', '相对基准（月）']
    const msRows: Array<Array<string | number>> = []
    for (const item of selectedItems) {
      const isBase = item.id === baselineItem.id
      for (const ms of milestones) {
        const val = item.milestones[ms.id]
        const baseVal = baselineItem.milestones[ms.id]
        msRows.push([
          item.name,
          ms.label,
          val,
          isBase ? '基准' : formatScheduleDelta(round3(val - baseVal)),
        ])
      }
    }

    const worksHeader = [
      '关键路径工作',
      '阶段',
      '是否差异最大',
      ...selectedItems.flatMap((it) =>
        it.id === baselineItem.id
          ? [`${it.name}（月）`]
          : [`${it.name}（月）`, `${it.name} 相对基准差值（月）`],
      ),
    ]
    const worksRows = workRows.map((row) => {
      const cells: Array<string | number> = [row.name, scheduleStageLabel(row.stage), row.key === maxDiffKey ? '是' : '']
      for (const it of selectedItems) {
        const val = row.values[it.id]
        cells.push(typeof val === 'number' ? val : '—')
        if (it.id !== baselineItem.id) {
          const d = row.deltas[it.id]
          cells.push(typeof d === 'number' ? formatScheduleDelta(d) : '—')
        }
      }
      return cells
    })

    const noteRows: Array<Array<string | number>> = [
      ['项目', '说明'],
      ['基准计划', baselineItem.name],
      ['参与对标计划数', selectedItems.length],
      ['导出时间', new Date().toLocaleString('zh-CN')],
      ['CCPM360 状态', data?.ccpm?.connected ? '已连接 CCPM360（只读概览，不修改源数据）' : '本地只读快照（CCPM360 未连接）'],
      ['数据口径', '示例数据，非生产数据；总工期=FCD 至 COD，单位：月；相对基准差值=本计划数值 − 基准计划数值。'],
      ['差异最大工序', workRows.find((r) => r.key === maxDiffKey)?.name || '—'],
    ]

    const wb = XLSX.utils.book_new()
    const ws1 = XLSX.utils.aoa_to_sheet([overviewHeader, ...overviewRows])
    ws1['!cols'] = overviewHeader.map((h, idx) => ({ wch: idx === 0 || idx === 16 ? 32 : Math.max(12, h.length + 2) }))
    const ws2 = XLSX.utils.aoa_to_sheet([msHeader, ...msRows])
    ws2['!cols'] = [{ wch: 32 }, { wch: 14 }, { wch: 12 }, { wch: 16 }]
    const ws3 = XLSX.utils.aoa_to_sheet([worksHeader, ...worksRows])
    ws3['!cols'] = worksHeader.map((h) => ({ wch: Math.max(14, Math.min(30, h.length + 4)) }))
    const ws4 = XLSX.utils.aoa_to_sheet(noteRows)
    ws4['!cols'] = [{ wch: 18 }, { wch: 90 }]
    XLSX.utils.book_append_sheet(wb, ws1, '计划概览')
    XLSX.utils.book_append_sheet(wb, ws2, '里程碑时间轴')
    XLSX.utils.book_append_sheet(wb, ws3, '关键路径工作对照')
    XLSX.utils.book_append_sheet(wb, ws4, '导出说明')
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
    XLSX.writeFile(wb, `schedule-benchmark-${stamp}.xlsx`)
    setExportNote(`已导出 schedule-benchmark-${stamp}.xlsx（含计划概览、里程碑时间轴、关键路径工作对照、导出说明 4 个工作表）。`)
  }

  const catalog = data?.catalog
  const ccpm = data?.ccpm
  const viewerLoggedIn = Boolean(data?.viewer?.loggedIn)
  const hiddenCount = data?.hiddenInternalCount ?? 0
  const deltaSummary = selectedItems.map((item) => ({
    item,
    delta: round3(item.totalMonths - (baselineItem?.totalMonths ?? item.totalMonths)),
    isBase: item.id === (baselineItem?.id ?? ''),
  }))

  return (
    <section className="module workspace-module sb-root" id="schedule-benchmark">
      <div className="module-head">
        <div>
          <p className="module-kicker">SCHEDULE BENCHMARK · 进度计划对标</p>
          <h2>进度计划对标</h2>
          <p className="module-desc">
            智库只读概览与多计划对标：按堆型/分组筛选并勾选 2–4 个计划，切换基准自动计算总工期与分阶段差值，对照关键里程碑时间轴与关键路径核心工作；点击可直达 CCPM360 查看详细计划，本站不修改 CCPM360 数据。
          </p>
        </div>
        <div className="module-head-side module-head-side-row">
          <ExampleBanner text={data?.exampleBanner || '示例数据，非生产数据'} />
          {catalog && (
            <span className="sb-meta-pill">
              批次 <b>{catalog.batch || '待接入'}</b> · 数据日 <b>{catalog.dataAsOf || '待接入'}</b>
            </span>
          )}
        </div>
      </div>

      <div className="sb-example-bar" role="note">
        <span className="sb-example-badge">示例数据，非生产数据</span>
        <span>
          以下进度计划与关键路径工作均为脱敏演示口径，不代表真实项目承诺工期；如需查看正式计划请前往 CCPM360。
        </span>
      </div>

      {loading && !data && <p className="sb-state">正在读取进度计划对标数据…</p>}

      {error && !data && (
        <div className="sb-state sb-state-error">
          <p>读取失败：{error}</p>
          <button type="button" className="btn btn-outline" onClick={() => setReloadSeq((n) => n + 1)}>
            重新加载
          </button>
        </div>
      )}

      {data && (
        <>
          <div className="sb-notice-row">
            <span className={`sb-viewer-chip ${viewerLoggedIn ? 'is-in' : 'is-guest'}`}>
              {viewerLoggedIn ? `已登录 · ${data.viewer.role || '内部用户'}` : '未登录游客视角'}
            </span>
            <span className="sb-notice-text">{data.visibilityNotice}</span>
            {hiddenCount > 0 && (
              <span className="sb-hidden-chip">已有 {hiddenCount} 份仅登录内部可见的计划由后端直接过滤</span>
            )}
            {!viewerLoggedIn && onLogin && (
              <button type="button" className="sb-login-link" onClick={onLogin}>
                登录查看内部计划 →
              </button>
            )}
          </div>

          {ccpm && (
            <div className={`sb-ccpm-bar ${ccpm.connected ? 'is-on' : 'is-off'}`}>
              <span className={`sb-ccpm-pill ${ccpm.connected ? 'is-on' : 'is-off'}`}>
                <i aria-hidden="true" />
                {ccpm.connected ? '已连接 CCPM360' : '本地只读快照'}
              </span>
              <span className="sb-ccpm-msg">{ccpm.message}</span>
              <span className="sb-ccpm-target">
                只读探测目标：<code>{ccpm.targetUrl}</code>
                {ccpm.configuredOfficial ? '（内网正式地址）' : ccpm.configuredSystem ? '（本机联调地址）' : '（默认地址）'}
                {ccpm.checkedAt ? ` · 检测于 ${new Date(ccpm.checkedAt).toLocaleTimeString('zh-CN')}` : ''}
              </span>
              <button
                type="button"
                className="btn btn-outline btn-sm sb-ccpm-refresh"
                disabled={loading}
                onClick={() => setReloadSeq((n) => n + 1)}
              >
                {loading ? '检测中…' : '刷新检测'}
              </button>
            </div>
          )}

          {items.length === 0 ? (
            <div className="sb-empty">
              <strong>当前暂无已发布的进度计划对标数据</strong>
              <p>
                请由具备目录维护权限的管理员在「管理后台 → 进度计划对标」中新增、导入并发布批次后查看。
              </p>
            </div>
          ) : (
            <>
              {/* 多计划概览：筛选 + 搜索 + 卡片勾选 */}
              <div className="sb-control-card">
                <div className="sb-control-row">
                  <div className="sb-control-label">
                    <span className="sb-step-dot">1</span>
                    筛选计划
                  </div>
                  <div className="sb-filter-chips" role="group" aria-label="按分组筛选">
                    <button
                      type="button"
                      className={`sb-filter-chip ${groupFilter === 'all' ? 'is-active' : ''}`}
                      aria-pressed={groupFilter === 'all'}
                      onClick={() => setGroupFilter('all')}
                    >
                      全部 <em>{items.length}</em>
                    </button>
                    {groups.map((g) => {
                      const count = items.filter((it) => it.groupIds.includes(g.id)).length
                      return (
                        <button
                          key={g.id}
                          type="button"
                          className={`sb-filter-chip ${groupFilter === g.id ? 'is-active' : ''}`}
                          aria-pressed={groupFilter === g.id}
                          onClick={() => setGroupFilter(g.id)}
                        >
                          {g.label} <em>{count}</em>
                        </button>
                      )
                    })}
                  </div>
                  <input
                    className="input sb-search"
                    type="search"
                    placeholder="按计划名称 / 编号 / 版本搜索…"
                    aria-label="按计划名称搜索"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <div className="sb-control-row sb-control-row-sub">
                  <div className="sb-control-label">
                    <span className="sb-step-dot">2</span>
                    勾选参与对标计划
                    <small>
                      已选 {selectedItems.length} / {items.length} · 可选 {minSelected}–{maxSelected} 个
                    </small>
                  </div>
                  <div className="sb-chip-actions">
                    <button type="button" className="btn btn-outline btn-sm" onClick={resetDefault}>
                      恢复默认 3 个（含 60 月基准）
                    </button>
                  </div>
                </div>
                {selectNote && <p className="sb-inline-note">{selectNote}</p>}
                {selectedItems.length < minSelected && (
                  <p className="sb-inline-note">
                    当前仅选中 {selectedItems.length} 个计划；至少需要 {minSelected} 个计划才能进行多计划对标。
                  </p>
                )}

                {filteredItems.length === 0 ? (
                  <div className="sb-empty sb-empty-sm">
                    <strong>没有符合当前筛选条件的计划</strong>
                    <p>请调整分组筛选或清空搜索关键词。</p>
                  </div>
                ) : (
                  <div className="sb-card-grid">
                    {filteredItems.map((item) => {
                      const active = selectedIds.includes(item.id)
                      const isBase = item.id === effectiveBaselineId
                      const total = item.totalMonths > 0 ? item.totalMonths : 1
                      const delta = round3(item.totalMonths - (baselineItem?.totalMonths ?? item.totalMonths))
                      return (
                        <article
                          key={item.id}
                          className={`sb-plan-card ${active ? 'is-selected' : ''} ${isBase ? 'is-baseline' : ''}`}
                        >
                          <div className="sb-plan-card-head">
                            <button
                              type="button"
                              className={`sb-check ${active ? 'is-on' : ''}`}
                              aria-pressed={active}
                              aria-label={`${active ? '取消勾选' : '勾选'} ${item.name}`}
                              onClick={() => toggleSelect(item.id)}
                            >
                              {active ? '✓' : ''}
                            </button>
                            <div className="sb-plan-title">
                              <h4 title={item.name}>{item.name}</h4>
                              <div className="sb-plan-tags">
                                {item.groupIds.map((gid) => (
                                  <span key={gid} className="sb-tag sb-tag-group">
                                    {scheduleGroupLabel(gid)}
                                  </span>
                                ))}
                                {item.visibility === 'internal' && <span className="sb-tag sb-tag-internal">内部</span>}
                                {isBase && <span className="sb-tag sb-tag-base">基准计划</span>}
                              </div>
                            </div>
                            <div className="sb-plan-total">
                              <b>{formatScheduleMonths(item.totalMonths)}</b>
                              <span>个月</span>
                            </div>
                          </div>

                          <div className="sb-plan-meta">
                            <span>版本 {item.version}</span>
                            <span>更新 {item.updatedAt}</span>
                            {active && !isBase && <DeltaChip delta={delta} />}
                            {active && isBase && <DeltaChip delta={0} baseline />}
                          </div>

                          <div
                            className="sb-mini-gantt"
                            role="img"
                            aria-label={`${item.name} 分阶段耗时与里程碑迷你甘特条`}
                            onMouseMove={(e) =>
                              showTip(
                                e,
                                item.name,
                                [
                                  ['总工期', `${formatScheduleMonths(item.totalMonths)} 月`],
                                  ['土建 / 安装 / 调试', `${formatScheduleMonths(item.stages.civil)} / ${formatScheduleMonths(item.stages.install)} / ${formatScheduleMonths(item.stages.commission)} 月`],
                                  ...MILESTONE_META.map(
                                    (ms) => [ms.label, `FCD+${formatScheduleMonths(item.milestones[ms.id])} 月`] as [string, string],
                                  ),
                                ],
                                `版本 ${item.version} · 更新时间 ${item.updatedAt}`,
                              )
                            }
                            onMouseLeave={hideTip}
                          >
                            <div className="sb-mini-track">
                              {STAGE_META.map((stage) => (
                                <span
                                  key={stage.id}
                                  className="sb-mini-seg"
                                  style={{
                                    width: `${(item.stages[stage.id] / total) * 100}%`,
                                    background: stage.color,
                                  }}
                                />
                              ))}
                            </div>
                            <div className="sb-mini-markers">
                              {MILESTONE_META.map((ms) => (
                                <span
                                  key={ms.id}
                                  className="sb-mini-marker"
                                  style={{ left: `${Math.min(100, (item.milestones[ms.id] / total) * 100)}%` }}
                                  title={`${ms.label} FCD+${formatScheduleMonths(item.milestones[ms.id])} 月`}
                                />
                              ))}
                            </div>
                          </div>

                          <div className="sb-plan-foot">
                            <span className="sb-plan-note" title={item.note}>
                              {item.note || '—'}
                            </span>
                            <div className="sb-plan-actions">
                              {active && !isBase && (
                                <button
                                  type="button"
                                  className="sb-link-btn"
                                  onClick={() => {
                                    setBaselineId(item.id)
                                    setExportNote('')
                                  }}
                                >
                                  设为基准
                                </button>
                              )}
                              <a
                                className="sb-detail-link"
                                href={ccpm?.targetUrl || 'http://127.0.0.1:8088/'}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="在新标签页打开 CCPM360 详细计划"
                              >
                                打开详细计划 ↗
                              </a>
                            </div>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* 对标区 */}
              {selectedItems.length >= 2 && baselineItem ? (
                <div className="sb-bench-area">
                  <div className="sb-bench-toolbar">
                    <div className="sb-bench-toolbar-left">
                      <label className="sb-field">
                        <span>基准计划</span>
                        <select
                          aria-label="基准计划"
                          value={effectiveBaselineId}
                          onChange={(e) => {
                            setBaselineId(e.target.value)
                            setExportNote('')
                          }}
                        >
                          {selectedItems.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="sb-delta-summary" aria-label="相对基准总工期差值">
                        {deltaSummary.map(({ item, delta, isBase }) => (
                          <span key={item.id} className={`sb-delta-card ${isBase ? 'is-base' : ''}`}>
                            <span className="sb-delta-card-name" title={item.name}>
                              {item.name}
                            </span>
                            <b>{formatScheduleMonths(item.totalMonths)} 月</b>
                            <DeltaChip delta={delta} baseline={isBase} />
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="sb-bench-toolbar-right">
                      <div className="sb-seg" role="group" aria-label="关键路径工作展示方式">
                        <button
                          type="button"
                          className={workView === 'chart' ? 'is-active' : ''}
                          aria-pressed={workView === 'chart'}
                          onClick={() => setWorkView('chart')}
                        >
                          图形对照
                        </button>
                        <button
                          type="button"
                          className={workView === 'table' ? 'is-active' : ''}
                          aria-pressed={workView === 'table'}
                          onClick={() => setWorkView('table')}
                        >
                          明细对标表
                        </button>
                      </div>
                      <button type="button" className="btn btn-primary btn-sm sb-export-btn" onClick={exportXlsx}>
                        导出 .xlsx
                      </button>
                    </div>
                  </div>
                  {exportNote && <p className="sb-inline-note sb-export-note">{exportNote}</p>}

                  {/* 图 1：总工期与分阶段耗时横向分段条形图 */}
                  <div className="sb-figure">
                    <div className="sb-figure-head">
                      <h3>图 1 · 总工期与分阶段耗时</h3>
                      <div className="sb-legend">
                        {STAGE_META.map((stage) => (
                          <span key={stage.id} className="sb-legend-item">
                            <i style={{ background: stage.color }} />
                            {stage.label}
                          </span>
                        ))}
                        <span className="sb-legend-hint">悬停查看各阶段耗时与相对基准差值</span>
                      </div>
                    </div>
                    <div className="sb-bars">
                      {(() => {
                        const scaleMax = selectedItems.reduce((m, it) => Math.max(m, it.totalMonths || 0), 0) || 1
                        return selectedItems.map((item) => {
                          const total = item.totalMonths > 0 ? item.totalMonths : 1
                          const isBase = item.id === baselineItem.id
                          const delta = round3(item.totalMonths - baselineItem.totalMonths)
                          return (
                            <div
                              key={item.id}
                              className={`sb-bar-row ${isBase ? 'is-base' : ''}`}
                              onMouseMove={(e) =>
                                showTip(
                                  e,
                                  item.name,
                                  [
                                    ['总工期', `${formatScheduleMonths(item.totalMonths)} 月`],
                                    ['相对基准', isBase ? '基准计划' : formatScheduleDelta(delta)],
                                    ...STAGE_META.map(
                                      (stage) =>
                                        [
                                          `${stage.label}阶段`,
                                          `${formatScheduleMonths(item.stages[stage.id])} 月（占 ${Math.round((item.stages[stage.id] / total) * 100)}%）`,
                                        ] as [string, string],
                                    ),
                                  ],
                                  `基准：${baselineItem.name}`,
                                )
                              }
                              onMouseLeave={hideTip}
                            >
                              <div className="sb-bar-label">
                                <span className="sb-bar-name" title={item.name}>
                                  {item.name}
                                </span>
                                {isBase && <span className="sb-tag sb-tag-base">基准</span>}
                              </div>
                              <div className="sb-bar-track">
                                <div
                                  className="sb-bar-total"
                                  style={{ width: `${(item.totalMonths / scaleMax) * 100}%` }}
                                >
                                  {STAGE_META.map((stage) => {
                                    const pct = (item.stages[stage.id] / total) * 100
                                    return (
                                      <span
                                        key={stage.id}
                                        className="sb-bar-seg"
                                        style={{ width: `${pct}%`, background: stage.color }}
                                      >
                                        {pct >= 11 ? `${stage.shortLabel} ${formatScheduleMonths(item.stages[stage.id])}` : ''}
                                      </span>
                                    )
                                  })}
                                </div>
                              </div>
                              <div className="sb-bar-value">
                                <b>{formatScheduleMonths(item.totalMonths)} 月</b>
                                <DeltaChip delta={delta} baseline={isBase} />
                              </div>
                            </div>
                          )
                        })
                      })()}
                    </div>
                  </div>

                  {/* 图 2：关键里程碑时间轴 */}
                  <div className="sb-figure">
                    <div className="sb-figure-head">
                      <h3>图 2 · 关键里程碑时间轴（FCD+X 月对齐）</h3>
                      <span className="sb-figure-sub">
                        穹顶吊装 → 冷试 → 热试 → 装料 → COD；悬停里程碑查看相对基准差值
                      </span>
                    </div>
                    <div className="sb-timeline" role="img" aria-label="各计划关键里程碑 FCD+X 月时间轴">
                      <div className="sb-tl-row sb-tl-axis-row">
                        <div className="sb-tl-label">FCD+月</div>
                        <div className="sb-tl-track">
                          {timeline.ticks.map((t) => (
                            <span
                              key={t}
                              className="sb-tl-tick"
                              style={{ left: `${(t / timeline.axisMax) * 100}%` }}
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      </div>
                      {selectedItems.map((item) => {
                        const isBase = item.id === baselineItem.id
                        const color = colorMap.get(item.id) || PLAN_COLORS[0]
                        return (
                          <div key={item.id} className={`sb-tl-row ${isBase ? 'is-base' : ''}`}>
                            <div className="sb-tl-label" title={item.name}>
                              <i style={{ background: color }} />
                              <span>{item.name}</span>
                            </div>
                            <div className="sb-tl-track">
                              <span className="sb-tl-line" />
                              {MILESTONE_META.map((ms, idx) => {
                                const val = item.milestones[ms.id]
                                const baseVal = baselineItem.milestones[ms.id]
                                const delta = round3(val - baseVal)
                                return (
                                  <span
                                    key={ms.id}
                                    className={`sb-tl-ms ${idx % 2 === 0 ? 'is-up' : 'is-down'}`}
                                    style={{ left: `${Math.min(100, (val / timeline.axisMax) * 100)}%` }}
                                    onMouseMove={(e) =>
                                      showTip(
                                        e,
                                        `${item.name} · ${ms.label}`,
                                        [
                                          ['计划时间', `FCD+${formatScheduleMonths(val)} 月`],
                                          ['相对基准', isBase ? '基准计划' : formatScheduleDelta(delta)],
                                          ['基准时间', `${baselineItem.name}：FCD+${formatScheduleMonths(baseVal)} 月`],
                                        ],
                                        `版本 ${item.version} · 更新 ${item.updatedAt}`,
                                      )
                                    }
                                    onMouseLeave={hideTip}
                                  >
                                    <i className="sb-tl-dot" style={{ background: color }} />
                                    <em className="sb-tl-ms-label">
                                      {ms.shortLabel} +{formatScheduleMonths(val)}
                                    </em>
                                  </span>
                                )
                              })}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>

                  {/* 图 3：关键路径 / 关键链核心工作对照 */}
                  <div className="sb-figure">
                    <div className="sb-figure-head">
                      <h3>图 3 · 关键路径 / 关键链核心工作对照</h3>
                      <span className="sb-figure-sub">
                        以「{baselineItem.name}」为基准对比同工序耗时
                        {maxDiffKey ? `，高亮差异最大工序「${maxDiffKey}」` : '，各工序耗时与基准一致'}
                      </span>
                    </div>

                    {workRows.length === 0 ? (
                      <div className="sb-empty sb-empty-sm">
                        <strong>所选计划暂无关键路径工作数据</strong>
                        <p>请在管理后台为计划补充关键路径工作后重新发布。</p>
                      </div>
                    ) : workView === 'chart' ? (
                      <div
                        className="sb-works-chart"
                        style={{ '--sb-plans': selectedItems.length } as CSSProperties}
                      >
                        <div className="sb-works-head">
                          <div className="sb-works-col-name">关键路径工作</div>
                          <div className="sb-works-col-stage">阶段</div>
                          {selectedItems.map((item) => (
                            <div key={item.id} className="sb-works-col-plan" title={item.name}>
                              <i style={{ background: colorMap.get(item.id) || PLAN_COLORS[0] }} />
                              {item.name}
                            </div>
                          ))}
                        </div>
                        {workRows.map((row) => {
                          const isMax = row.key === maxDiffKey
                          return (
                            <div key={row.key} className={`sb-works-row ${isMax ? 'is-max-diff' : ''}`}>
                              <div className="sb-works-col-name">
                                <span className="sb-work-name" title={row.name}>
                                  {row.name}
                                </span>
                                {isMax && <span className="sb-max-badge">差异最大</span>}
                              </div>
                              <div className="sb-works-col-stage">
                                <span className={`sb-stage-tag is-${row.stage}`}>
                                  {scheduleStageLabel(row.stage)}
                                </span>
                              </div>
                              {selectedItems.map((item) => {
                                const val = row.values[item.id]
                                const num = typeof val === 'number' && Number.isFinite(val) ? val : null
                                const isBase = item.id === baselineItem.id
                                const delta = row.deltas[item.id]
                                const pct = num != null ? (num / row.maxDuration) * 100 : 0
                                return (
                                  <div
                                    key={item.id}
                                    className="sb-works-col-plan sb-work-plan-cell"
                                    onMouseMove={(e) =>
                                      showTip(
                                        e,
                                        `${row.name} · ${item.name}`,
                                        [
                                          ['阶段', scheduleStageLabel(row.stage)],
                                          ['持续时间', num != null ? `${formatScheduleMonths(num)} 月` : '该计划未列出'],
                                          [
                                            '相对基准',
                                            isBase
                                              ? '基准计划'
                                              : typeof delta === 'number'
                                                ? formatScheduleDelta(delta)
                                                : '—',
                                          ],
                                        ],
                                        isBase ? undefined : `基准：${baselineItem.name}`,
                                      )
                                    }
                                    onMouseLeave={hideTip}
                                  >
                                    {num != null ? (
                                      <>
                                        <div className="sb-work-bar-track">
                                          <span
                                            className="sb-work-bar-fill"
                                            style={{
                                              width: `${Math.max(4, pct)}%`,
                                              background: colorMap.get(item.id) || PLAN_COLORS[0],
                                            }}
                                          />
                                        </div>
                                        <div className="sb-work-bar-meta">
                                          <b>{formatScheduleMonths(num)} 月</b>
                                          <DeltaChip delta={typeof delta === 'number' ? delta : 0} baseline={isBase} />
                                        </div>
                                      </>
                                    ) : (
                                      <span className="sb-work-na">— 未列出</span>
                                    )}
                                  </div>
                                )
                              })}
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <div className="sb-table-wrap">
                        <table className="sb-compare-table">
                          <thead>
                            <tr>
                              <th>关键路径工作</th>
                              <th>阶段</th>
                              {selectedItems.map((item) => (
                                <th key={item.id} title={item.name}>
                                  {item.name}
                                  {item.id === baselineItem.id ? '（基准）' : ''}
                                </th>
                              ))}
                              <th>最大差异</th>
                            </tr>
                          </thead>
                          <tbody>
                            {workRows.map((row) => {
                              const isMax = row.key === maxDiffKey
                              return (
                                <tr key={row.key} className={isMax ? 'is-max-diff' : ''}>
                                  <td>
                                    <span className="sb-work-name">{row.name}</span>
                                    {isMax && <span className="sb-max-badge">差异最大</span>}
                                  </td>
                                  <td>
                                    <span className={`sb-stage-tag is-${row.stage}`}>
                                      {scheduleStageLabel(row.stage)}
                                    </span>
                                  </td>
                                  {selectedItems.map((item) => {
                                    const val = row.values[item.id]
                                    const num = typeof val === 'number' && Number.isFinite(val) ? val : null
                                    const isBase = item.id === baselineItem.id
                                    const delta = row.deltas[item.id]
                                    return (
                                      <td key={item.id} className="sb-num-cell">
                                        <b>{num != null ? `${formatScheduleMonths(num)} 月` : '—'}</b>
                                        {num != null && (
                                          <DeltaChip
                                            delta={typeof delta === 'number' ? delta : 0}
                                            baseline={isBase}
                                          />
                                        )}
                                      </td>
                                    )
                                  })}
                                  <td className="sb-num-cell">
                                    {row.maxAbsDelta > 0 ? (
                                      <span className="sb-delta is-up">{formatScheduleDelta(row.maxAbsDelta)}</span>
                                    ) : (
                                      <span className="sb-delta is-flat">0.0 月</span>
                                    )}
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              ) : items.length > 0 ? (
                <div className="sb-empty sb-empty-sm">
                  <strong>请至少勾选 {minSelected} 个计划开始对标</strong>
                  <p>在上方计划卡片中勾选 {minSelected}–{maxSelected} 个计划后，将自动展示总工期、里程碑与关键路径工作对照。</p>
                </div>
              ) : null}
            </>
          )}
        </>
      )}

      {tip && (
        <div className="sb-tooltip" style={{ left: tip.x, top: tip.y }} role="status">
          <strong>{tip.title}</strong>
          <dl>
            {tip.rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          {tip.note && <p>{tip.note}</p>}
        </div>
      )}
    </section>
  )
}
