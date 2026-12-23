import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import * as echarts from 'echarts'
import type { EChartsOption } from 'echarts'
import { client, type PlanMilestone, type PlansResponse } from '../api/client'

type PlanGroup = PlansResponse['groups'][number]
type PlanRow = PlanGroup['years'][number]
type UnitMode = 'units' | 'gw'
type TimeWindowKey = 'future5' | 'bridge10' | 'full'
type MetricView = 'delta' | 'stock'
type EChartInstance = ReturnType<typeof echarts.init>
type MetricKey = 'approved' | 'start' | 'commission' | 'retire' | 'underConstruction' | 'operating' | 'approvalReserve'

const COLOR_START = '#2563eb'
const COLOR_COMMISSION = '#0f9d8f'
const COLOR_APPROVED = '#d97706'
const COLOR_RETIRE = '#dc2626'
const COLOR_UC = '#4f46e5'
const COLOR_OPERATING = '#16a34a'
const COLOR_RESERVE = '#d97706'

const TIME_WINDOW_LABELS: Record<TimeWindowKey, string> = {
  future5: '未来 5 年规划',
  bridge10: '近 5 年 + 未来 5 年（跨越视角）',
  full: '全历史 + 规划全景',
}

const RULE_LABELS: Record<string, string> = {
  approved: '新核准',
  reserve: '核准待开工储备',
  approvalReserve: '核准待开工储备',
  start: '新开工',
  commission: '商运投产',
  retire: '退役 / 停运',
  underConstruction: '同时在建',
  operating: '累计净在运',
  actualOverride: '实绩覆盖预测',
  partialActual: '年内快照',
  units: '计量单位',
  separate: '独立展示',
}

function cleanGlobalText(text: string): string {
  return text
    .replace(/[^。；;]*核准[^。；;]*[。；;]?/g, '')
    .replace(/[^。；;]*待开工储备[^。；;]*[。；;]?/g, '')
    .trim()
}

function formatUnits(value: number): string {
  return `${Math.round(value)} 台`
}

function formatGw(value: number): string {
  const rounded = Math.round(value * 100) / 100
  return `${Number(rounded.toFixed(2))} GW`
}

function trimNumber(value: number): string {
  return Number(value.toFixed(2)).toString()
}

function formatByUnit(value: number | null | undefined, unit: UnitMode): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return unit === 'units' ? formatUnits(value) : formatGw(value)
}

function metricValue(row: PlanRow | undefined, key: MetricKey, unit: UnitMode): number | null {
  if (!row) return null
  const field = (unit === 'units' ? `${key}Count` : `${key}Gw`) as keyof PlanRow
  const value = row[field]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function windowSum(
  rowByYear: Map<number, PlanRow>,
  years: number[],
  key: MetricKey,
  unit: UnitMode,
): number {
  let total = 0
  for (const year of years) total += metricValue(rowByYear.get(year), key, unit) ?? 0
  return total
}

function kindShort(kind: PlanRow['kind']): string {
  if (kind === 'actual') return '实际'
  if (kind === 'partial_actual') return '年内快照'
  return '预测'
}

function kindText(kind: PlanRow['kind']): string {
  if (kind === 'actual') return '历史实绩'
  if (kind === 'partial_actual') return '部分年度实绩'
  return '规划预测'
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function tooltipHtml(row: PlanRow, unit: UnitMode, showApproval: boolean, isExample: boolean): string {
  const badge =
    row.kind === 'forecast'
      ? isExample
        ? '预测 · 示例'
        : '预测'
      : row.kind === 'partial_actual'
        ? '年内快照'
        : '实际'
  const kindColor = row.kind === 'forecast' ? '#92400e' : row.kind === 'partial_actual' ? '#1d4ed8' : '#166534'
  const kindBg = row.kind === 'forecast' ? '#fff4dc' : row.kind === 'partial_actual' ? '#e0edff' : '#e8f5ee'
  const line = (label: string, value: number | null, color: string, bold = false) =>
    `<div style="display:flex;justify-content:space-between;gap:18px;line-height:1.65;"><span style="color:#5a6570;">${label}</span><span style="color:${color};font-weight:${bold ? 800 : 650};font-variant-numeric:tabular-nums;">${formatByUnit(value, unit)}</span></div>`
  const nature = `${row.dataNature || kindText(row.kind)}${
    row.kind === 'forecast' && isExample ? ' · 示例数据，非生产数据' : ''
  }`
  return [
    '<div style="min-width:200px;max-width:260px;white-space:normal;">',
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:4px;">',
    `<strong style="font-size:14px;color:#0b2545;">${row.year} 年</strong>`,
    `<span style="display:inline-block;padding:1px 7px;border-radius:999px;background:${kindBg};color:${kindColor};font-size:10.5px;font-weight:700;white-space:nowrap;">${badge}</span>`,
    '</div>',
    `<div style="font-size:11px;color:#5a6570;margin-bottom:6px;">数据性质：${escapeHtml(nature)}</div>`,
    '<div style="font-size:11px;font-weight:800;color:#0b2545;margin:4px 0 2px;letter-spacing:.02em;">当年变动</div>',
    line('新开工', metricValue(row, 'start', unit), COLOR_START),
    line('商运投产', metricValue(row, 'commission', unit), '#0f766e'),
    ...(showApproval ? [line('新核准', metricValue(row, 'approved', unit), '#b45309')] : []),
    line('退役/停运', metricValue(row, 'retire', unit), COLOR_RETIRE),
    '<div style="font-size:11px;font-weight:800;color:#0b2545;margin:6px 0 2px;letter-spacing:.02em;">年末存量</div>',
    line('同时在建', metricValue(row, 'underConstruction', unit), '#3730a3', true),
    ...(showApproval
      ? [line('核准待开工储备', metricValue(row, 'approvalReserve', unit), '#b45309', true)]
      : []),
    line('累计净在运', metricValue(row, 'operating', unit), '#15803d', true),
    row.missingReason
      ? `<div style="margin-top:5px;color:#92400e;font-size:11px;">缺数说明：${escapeHtml(row.missingReason)}</div>`
      : '',
    '</div>',
  ].join('')
}

interface ChartArgs {
  rowByYear: Map<number, PlanRow>
  years: number[]
  unit: UnitMode
  showApproval: boolean
  cutoffYear: number
  actualAsOf: string
  isFull: boolean
  isExample: boolean
  milestones: PlanMilestone[]
  groupLabel: string
}

interface CompareSummary {
  id: string
  label: string
  start: number
  commission: number
  uc: number
  operating: number
  lastYear: number | null
}

function axisTooltip(
  rowByYear: Map<number, PlanRow>,
  unit: UnitMode,
  showApproval: boolean,
  isExample: boolean,
): Record<string, unknown> {
  return {
    trigger: 'axis',
    confine: true,
    backgroundColor: '#ffffff',
    borderColor: 'rgba(11,37,69,0.12)',
    borderWidth: 1,
    padding: [10, 12],
    transitionDuration: 0,
    extraCssText: 'box-shadow: 0 8px 24px rgba(11,37,69,0.16); border-radius: 10px; z-index: 20;',
    textStyle: { color: '#10233d', fontSize: 12 },
    formatter: (params: unknown) => {
      const list = (Array.isArray(params) ? params : [params]) as Array<{
        axisValue?: unknown
        value?: unknown
        data?: unknown
      }>
      let raw: unknown = list[0]?.axisValue
      if (raw == null && Array.isArray(list[0]?.value)) raw = list[0].value[0]
      if (raw == null && Array.isArray(list[0]?.data)) raw = list[0].data[0]
      const year = Math.round(Number(raw))
      const row = rowByYear.get(year)
      if (!row) return ''
      return tooltipHtml(row, unit, showApproval, isExample)
    },
  }
}

function valueYAxis(unit: UnitMode, name: string): Record<string, unknown> {
  return {
    type: 'value',
    name,
    nameTextStyle: { color: '#5a6570', fontSize: 11, padding: [0, 0, 0, 2] },
    min: 0,
    minInterval: unit === 'units' ? 1 : 0,
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: {
      color: '#5a6570',
      fontSize: 11,
      formatter: (v: number) => (unit === 'units' ? String(Math.round(v)) : trimNumber(v)),
    },
    splitLine: { lineStyle: { color: '#e8eef4', type: 'dashed' } },
  }
}

function yearXAxis(years: number[], isFull: boolean): Record<string, unknown> {
  const min = years[0] - 0.5
  const max = years[years.length - 1] + 0.5
  const span = years.length
  const tickStep = !isFull ? 1 : span > 55 ? 10 : span > 30 ? 5 : span > 14 ? 2 : 1
  return {
    type: 'value',
    min,
    max,
    interval: tickStep,
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: {
      color: '#5a6570',
      fontSize: 11,
      margin: 12,
      hideOverlap: true,
      formatter: (v: number) => (Number.isInteger(v) ? String(v) : ''),
    },
    splitLine: { show: false },
    axisPointer: {
      show: true,
      lineStyle: { color: 'rgba(11,37,69,0.28)', width: 1, type: 'dashed' },
      label: { show: false },
    },
  }
}

function boundaryMarkLine(args: ChartArgs): Record<string, unknown> | undefined {
  const { years, cutoffYear, isFull, milestones } = args
  const data: Array<Record<string, unknown>> = []
  if (years[0] <= cutoffYear) {
    data.push({
      xAxis: cutoffYear + 0.5,
      lineStyle: { color: '#b45309', width: 1.5, type: 'dashed' },
      label: {
        show: true,
        position: 'insideEndTop',
        formatter: '历史实绩 | 规划预测',
        color: '#8a4f0b',
        fontSize: 10.5,
        fontWeight: 700,
        backgroundColor: 'rgba(255,251,235,0.92)',
        padding: [2, 5],
        borderRadius: 4,
      },
    })
  }
  if (isFull) {
    for (const m of milestones || []) {
      if (m.kind === 'cutoff') continue
      data.push({
        xAxis: m.year,
        lineStyle: { color: 'rgba(11,37,69,0.18)', width: 1, type: 'dotted' },
        label: { show: false },
      })
    }
  }
  if (!data.length) return undefined
  return { silent: true, symbol: 'none', animation: false, data }
}

function forecastMarkArea(args: ChartArgs): Record<string, unknown> | undefined {
  const { years, cutoffYear } = args
  const maxYear = years[years.length - 1]
  if (maxYear <= cutoffYear) return undefined
  const start = Math.max(years[0] - 0.5, cutoffYear + 0.5)
  return {
    silent: true,
    itemStyle: { color: 'rgba(245,158,11,0.06)' },
    data: [[{ xAxis: start }, { xAxis: maxYear + 0.5 }]],
  }
}

function zoomConfig(isFull: boolean, withSlider: boolean): Record<string, unknown>[] | undefined {
  if (!isFull) return undefined
  const list: Array<Record<string, unknown>> = [
    {
      type: 'inside',
      xAxisIndex: 0,
      zoomOnMouseWheel: true,
      moveOnMouseMove: true,
      moveOnMouseWheel: false,
      throttle: 40,
    },
  ]
  if (withSlider) {
    list.push({
      type: 'slider',
      xAxisIndex: 0,
      height: 16,
      bottom: 8,
      left: 56,
      right: 20,
      borderColor: 'transparent',
      backgroundColor: '#eef3f8',
      fillerColor: 'rgba(37,99,235,0.14)',
      handleSize: '110%',
      handleStyle: { color: '#2563eb', borderColor: '#2563eb' },
      moveHandleSize: 3,
      showDetail: false,
      textStyle: { color: '#5a6570', fontSize: 10 },
      dataBackground: {
        lineStyle: { color: '#cbd5e1', width: 1 },
        areaStyle: { color: '#e2e8f0' },
      },
      selectedDataBackground: {
        lineStyle: { color: '#93c5fd', width: 1 },
        areaStyle: { color: '#bfdbfe' },
      },
    })
  }
  return list
}

function buildDeltaOption(a: ChartArgs): EChartsOption {
  const line = a.isFull
  const boundary = boundaryMarkLine(a)
  const markArea = forecastMarkArea(a)
  const firstExtra = {
    ...(boundary ? { markLine: boundary } : {}),
    ...(markArea ? { markArea } : {}),
  }
  const series: Array<Record<string, unknown>> = [
    {
      name: '新开工',
      type: line ? 'line' : 'bar',
      data: a.years.map((y) => [y, metricValue(a.rowByYear.get(y), 'start', a.unit)]),
      ...(line
        ? {
            smooth: false,
            symbol: 'circle',
            symbolSize: 4,
            showSymbol: false,
            lineStyle: { width: 2.2, color: COLOR_START },
            itemStyle: { color: COLOR_START },
            areaStyle: { color: 'rgba(37,99,235,0.12)' },
          }
        : {
            barWidth: a.showApproval ? 11 : 16,
            barGap: '18%',
            itemStyle: { color: COLOR_START, borderRadius: [3, 3, 0, 0] },
          }),
      ...firstExtra,
    },
    {
      name: '商运投产',
      type: line ? 'line' : 'bar',
      data: a.years.map((y) => [y, metricValue(a.rowByYear.get(y), 'commission', a.unit)]),
      ...(line
        ? {
            smooth: false,
            symbol: 'circle',
            symbolSize: 4,
            showSymbol: false,
            lineStyle: { width: 2.2, color: COLOR_COMMISSION },
            itemStyle: { color: COLOR_COMMISSION },
            areaStyle: { color: 'rgba(15,157,143,0.10)' },
          }
        : {
            barWidth: a.showApproval ? 11 : 16,
            barGap: '18%',
            itemStyle: { color: COLOR_COMMISSION, borderRadius: [3, 3, 0, 0] },
          }),
    },
  ]
  if (a.showApproval) {
    series.push({
      name: '新核准',
      type: line ? 'line' : 'bar',
      data: a.years.map((y) => [y, metricValue(a.rowByYear.get(y), 'approved', a.unit)]),
      ...(line
        ? {
            smooth: false,
            symbol: 'diamond',
            symbolSize: 5,
            showSymbol: false,
            lineStyle: { width: 2, color: COLOR_APPROVED, type: 'dashed' },
            itemStyle: { color: COLOR_APPROVED },
          }
        : {
            barWidth: 11,
            itemStyle: { color: COLOR_APPROVED, borderRadius: [3, 3, 0, 0] },
          }),
    })
  }
  series.push({
    name: '退役/停运',
    type: line ? 'line' : 'bar',
    data: a.years.map((y) => [y, metricValue(a.rowByYear.get(y), 'retire', a.unit)]),
    ...(line
      ? {
          smooth: false,
          symbol: 'triangle',
          symbolSize: 5,
          showSymbol: false,
          lineStyle: { width: 2.2, color: COLOR_RETIRE },
          itemStyle: { color: COLOR_RETIRE },
        }
      : {
          barWidth: a.showApproval ? 11 : 16,
          barGap: '18%',
          itemStyle: { color: COLOR_RETIRE, borderRadius: [3, 3, 0, 0] },
        }),
  })
  return {
    animationDuration: 260,
    animationDurationUpdate: 200,
    grid: { left: 56, right: 20, top: 30, bottom: line ? 60 : 28, containLabel: false },
    tooltip: axisTooltip(a.rowByYear, a.unit, a.showApproval, a.isExample),
    xAxis: yearXAxis(a.years, line),
    yAxis: valueYAxis(a.unit, a.unit === 'units' ? '台' : 'GW'),
    dataZoom: zoomConfig(line, line),
    series: series as EChartsOption['series'],
  } as EChartsOption
}

function buildStockOption(a: ChartArgs, part: 'top' | 'bottom'): EChartsOption {
  const isFull = a.isFull
  const boundary = boundaryMarkLine(a)
  const markArea = forecastMarkArea(a)
  const markerExtras = {
    ...(boundary ? { markLine: boundary } : {}),
    ...(markArea ? { markArea } : {}),
  }
  const showSymbol = !isFull || a.years.length < 45
  const series: Array<Record<string, unknown>> = []
  if (part === 'top') {
    series.push({
      name: '同时在建',
      type: 'line',
      data: a.years.map((y) => [y, metricValue(a.rowByYear.get(y), 'underConstruction', a.unit)]),
      smooth: false,
      symbol: 'circle',
      symbolSize: 5,
      showSymbol,
      connectNulls: false,
      lineStyle: { width: 2.5, color: COLOR_UC },
      itemStyle: { color: COLOR_UC },
      areaStyle: { color: 'rgba(79,70,229,0.14)' },
      ...markerExtras,
    })
    if (a.showApproval) {
      series.push({
        name: '核准待开工储备',
        type: 'line',
        data: a.years.map((y) => [y, metricValue(a.rowByYear.get(y), 'approvalReserve', a.unit)]),
        smooth: false,
        symbol: 'diamond',
        symbolSize: 5,
        showSymbol,
        connectNulls: false,
        lineStyle: { width: 2, color: COLOR_RESERVE, type: 'dashed' },
        itemStyle: { color: COLOR_RESERVE },
        areaStyle: { color: 'rgba(217,119,6,0.07)' },
      })
    }
  } else {
    series.push({
      name: '累计净在运',
      type: 'line',
      data: a.years.map((y) => [y, metricValue(a.rowByYear.get(y), 'operating', a.unit)]),
      smooth: false,
      symbol: 'circle',
      symbolSize: 5,
      showSymbol,
      connectNulls: false,
      lineStyle: { width: 2.5, color: COLOR_OPERATING },
      itemStyle: { color: COLOR_OPERATING },
      areaStyle: { color: 'rgba(22,163,74,0.14)' },
      ...markerExtras,
    })
  }
  return {
    animationDuration: 260,
    animationDurationUpdate: 200,
    grid: {
      left: 56,
      right: 20,
      top: part === 'top' ? 26 : 24,
      bottom: part === 'bottom' && isFull ? 48 : 26,
      containLabel: false,
    },
    tooltip: axisTooltip(a.rowByYear, a.unit, a.showApproval, a.isExample),
    xAxis: yearXAxis(a.years, isFull),
    yAxis: valueYAxis(a.unit, a.unit === 'units' ? '台' : 'GW'),
    dataZoom: zoomConfig(isFull, part === 'bottom'),
    series: series as EChartsOption['series'],
  } as EChartsOption
}

function buildCompareOption(summaries: CompareSummary[], view: MetricView, unit: UnitMode): EChartsOption {
  const names = summaries.map((s) => s.label)
  const series =
    view === 'delta'
      ? [
          {
            name: '新开工合计',
            type: 'bar',
            barWidth: 22,
            itemStyle: { color: COLOR_START, borderRadius: [3, 3, 0, 0] },
            data: summaries.map((s) => s.start),
          },
          {
            name: '商运投产合计',
            type: 'bar',
            barWidth: 22,
            itemStyle: { color: COLOR_COMMISSION, borderRadius: [3, 3, 0, 0] },
            data: summaries.map((s) => s.commission),
          },
        ]
      : [
          {
            name: '期末同时在建',
            type: 'bar',
            barWidth: 22,
            itemStyle: { color: COLOR_UC, borderRadius: [3, 3, 0, 0] },
            data: summaries.map((s) => s.uc),
          },
          {
            name: '期末累计净在运',
            type: 'bar',
            barWidth: 22,
            itemStyle: { color: COLOR_OPERATING, borderRadius: [3, 3, 0, 0] },
            data: summaries.map((s) => s.operating),
          },
        ]
  return {
    animationDuration: 240,
    animationDurationUpdate: 200,
    grid: { left: 60, right: 20, top: 26, bottom: 34, containLabel: false },
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: '#ffffff',
      borderColor: 'rgba(11,37,69,0.12)',
      borderWidth: 1,
      padding: [10, 12],
      transitionDuration: 0,
      extraCssText: 'box-shadow: 0 8px 24px rgba(11,37,69,0.16); border-radius: 10px;',
      textStyle: { color: '#10233d', fontSize: 12 },
      formatter: (params: unknown) => {
        const list = (Array.isArray(params) ? params : [params]) as Array<{
          axisValue?: string
          seriesName?: string
          value?: number
          marker?: string
        }>
        const title = escapeHtml(String(list[0]?.axisValue || ''))
        return `<div style="min-width:180px;"><div style="font-weight:800;color:#0b2545;margin-bottom:4px;">${title}</div>${list
          .map(
            (p) =>
              `<div style="display:flex;justify-content:space-between;gap:16px;line-height:1.65;"><span>${p.marker || ''}${escapeHtml(
                String(p.seriesName || ''),
              )}</span><b style="color:#0b2545;font-variant-numeric:tabular-nums;">${formatByUnit(
                Number(p.value),
                unit,
              )}</b></div>`,
          )
          .join('')}</div>`
      },
    },
    xAxis: {
      type: 'category',
      data: names,
      axisLine: { lineStyle: { color: '#dbe3ec' } },
      axisTick: { show: false },
      axisLabel: { color: '#334155', fontSize: 12, fontWeight: 600 },
    },
    yAxis: valueYAxis(unit, unit === 'units' ? '台' : 'GW'),
    series,
  } as EChartsOption
}

function EChart({
  option,
  height,
  ariaLabel,
  groupId,
  onInit,
  onHoverYear,
}: {
  option: EChartsOption
  height: number
  ariaLabel: string
  groupId?: string
  onInit?: (inst: EChartInstance | null) => void
  onHoverYear?: (year: number | null) => void
}) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const instRef = useRef<EChartInstance | null>(null)
  const initRef = useRef(onInit)
  const hoverRef = useRef(onHoverYear)

  useEffect(() => {
    initRef.current = onInit
    hoverRef.current = onHoverYear
  }, [onInit, onHoverYear])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const inst = echarts.init(host)
    instRef.current = inst
    if (groupId) inst.group = groupId
    initRef.current?.(inst)
    const handlePointer = (evt: unknown) => {
      const e = evt as { axesInfo?: Array<{ value?: number | string }> }
      const raw = e?.axesInfo?.[0]?.value
      const year = Number(raw)
      if (Number.isFinite(year)) hoverRef.current?.(Math.round(year))
    }
    const handleGlobalOut = () => hoverRef.current?.(null)
    inst.on('updateAxisPointer', handlePointer)
    inst.on('globalout', handleGlobalOut)
    const ro = new ResizeObserver(() => inst.resize())
    ro.observe(host)
    return () => {
      ro.disconnect()
      inst.off('updateAxisPointer', handlePointer)
      inst.off('globalout', handleGlobalOut)
      inst.dispose()
      instRef.current = null
      initRef.current?.(null)
    }
    // 仅在挂载时初始化一次；groupId 通过下面的 setOption 副作用同步
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const inst = instRef.current
    if (!inst) return
    if (groupId) inst.group = groupId
    inst.setOption(option, { notMerge: true })
  }, [option, groupId])

  return <div ref={hostRef} className="plan-chart" style={{ height }} role="img" aria-label={ariaLabel} />
}

function KpiCard({ title, value, sub, color }: { title: string; value: string; sub: string; color: string }) {
  return (
    <article className="plan-kpi" style={{ borderTopColor: color }}>
      <div className="plan-kpi-title">{title}</div>
      <div className="plan-kpi-value">{value}</div>
      <div className="plan-kpi-sub">{sub}</div>
    </article>
  )
}

function LegendChips({
  items,
}: {
  items: Array<{ label: string; color?: string; kind?: 'dash' | 'shade' }>
}) {
  return (
    <div className="plan-legend">
      {items.map((item) => (
        <span key={item.label} className="plan-legend-item">
          {item.kind === 'dash' ? (
            <i className="plan-dash" aria-hidden="true" />
          ) : item.kind === 'shade' ? (
            <i className="plan-shade" aria-hidden="true" />
          ) : (
            <i className="plan-dot" style={{ background: item.color }} aria-hidden="true" />
          )}
          {item.label}
        </span>
      ))}
    </div>
  )
}

export function PlansModule({
  compact = false,
  action,
}: {
  compact?: boolean
  action?: ReactNode
}) {
  const [data, setData] = useState<PlansResponse | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    client
      .plans()
      .then((r) => {
        if (cancelled) return
        setData(r)
        setError('')
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (error) {
    return (
      <section className="module workspace-module plan-module" id="plans">
        <div className="module-head">
          <div>
            <h2>核电发展规划</h2>
          </div>
          <div className="module-head-side module-head-side-row">{action}</div>
        </div>
        <p className="hint">规划数据加载失败：{error}</p>
      </section>
    )
  }

  if (!data) {
    return (
      <section className="module workspace-module plan-module" id="plans">
        <div className="module-head">
          <div>
            <h2>核电发展规划</h2>
          </div>
          <div className="module-head-side module-head-side-row">{action}</div>
        </div>
        <p className="hint">正在加载核电发展规划…</p>
      </section>
    )
  }

  return <PlansView data={data} compact={compact} action={action} />
}

function PlansView({
  data,
  compact,
  action,
}: {
  data: PlansResponse
  compact: boolean
  action?: ReactNode
}) {
  const allGroups = useMemo(() => data.groups || [], [data.groups])
  const [scope, setScope] = useState<string>('global')
  const [timeWindow, setTimeWindow] = useState<TimeWindowKey>('bridge10')
  const [metricView, setMetricView] = useState<MetricView>('delta')
  const [unit, setUnit] = useState<UnitMode>('units')
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart')
  const [hoverYear, setHoverYear] = useState<number | null>(null)
  const rawId = useId()
  const stockGroupId = useMemo(() => `plan-stock-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`, [rawId])

  const isCompare = scope === 'compare'
  const activeGroup = isCompare
    ? null
    : allGroups.find((g) => g.id === scope) || allGroups.find((g) => g.id === 'global') || allGroups[0] || null
  const activeId = activeGroup?.id || 'global'
  const showApproval = !isCompare && activeId !== 'global'
  const cutoffYear =
    data.cutoffYear ?? data.actualCutoffYear ?? (data.years && data.years.length ? data.years[0] - 1 : 2026)
  const actualAsOf = data.actualAsOf || data.dataAsOf || ''
  const future5 = data.windows?.future5 ?? data.years ?? []
  const bridge10 = data.windows?.bridge10 ?? []
  const defaultRange = bridge10.length
    ? `${bridge10[0]}–${bridge10[bridge10.length - 1]}`
    : future5.length
      ? `${future5[0]}–${future5[future5.length - 1]}`
      : '待接入'
  const isExample = data.catalog ? Boolean(data.catalog.isExample) : true

  const windowYears = useMemo(() => {
    if (timeWindow === 'future5') return data.windows?.future5 ?? data.years ?? []
    if (timeWindow === 'bridge10') return data.windows?.bridge10 ?? []
    if (isCompare) return data.windows?.full ?? []
    return data.windows?.fullByScope?.[activeId] ?? data.windows?.full ?? []
  }, [data, timeWindow, isCompare, activeId])

  const rowByYear = useMemo(() => {
    const map = new Map<number, PlanRow>()
    for (const row of activeGroup?.years || []) map.set(row.year, row)
    return map
  }, [activeGroup])

  const milestones = useMemo<PlanMilestone[]>(
    () => (activeGroup ? data.milestones?.[activeGroup.id] || [] : []),
    [activeGroup, data.milestones],
  )

  const topInstRef = useRef<EChartInstance | null>(null)
  const bottomInstRef = useRef<EChartInstance | null>(null)
  const connectedRef = useRef(false)
  const handleInit = useCallback(
    (which: 'top' | 'bottom') => (inst: EChartInstance | null) => {
      if (which === 'top') topInstRef.current = inst
      else bottomInstRef.current = inst
      const both = Boolean(topInstRef.current && bottomInstRef.current)
      if (both && !connectedRef.current) {
        if (topInstRef.current) topInstRef.current.group = stockGroupId
        if (bottomInstRef.current) bottomInstRef.current.group = stockGroupId
        echarts.connect(stockGroupId)
        connectedRef.current = true
      } else if (!both && connectedRef.current) {
        echarts.disconnect(stockGroupId)
        connectedRef.current = false
      }
    },
    [stockGroupId],
  )
  const onTopInit = useMemo(() => handleInit('top'), [handleInit])
  const onBottomInit = useMemo(() => handleInit('bottom'), [handleInit])

  const chartArgs = useMemo<ChartArgs | null>(() => {
    if (isCompare || !activeGroup) return null
    return {
      rowByYear,
      years: windowYears,
      unit,
      showApproval,
      cutoffYear,
      actualAsOf,
      isFull: timeWindow === 'full',
      isExample,
      milestones,
      groupLabel: activeGroup.label || activeId,
    }
  }, [
    isCompare,
    activeGroup,
    activeId,
    rowByYear,
    windowYears,
    unit,
    showApproval,
    cutoffYear,
    actualAsOf,
    timeWindow,
    isExample,
    milestones,
  ])

  const deltaOption = useMemo(
    () => (chartArgs && metricView === 'delta' ? buildDeltaOption(chartArgs) : null),
    [chartArgs, metricView],
  )
  const stockTopOption = useMemo(
    () => (chartArgs && metricView === 'stock' ? buildStockOption(chartArgs, 'top') : null),
    [chartArgs, metricView],
  )
  const stockBottomOption = useMemo(
    () => (chartArgs && metricView === 'stock' ? buildStockOption(chartArgs, 'bottom') : null),
    [chartArgs, metricView],
  )

  const compareSummaries = useMemo<CompareSummary[]>(() => {
    const lastYear = windowYears.length ? windowYears[windowYears.length - 1] : null
    return allGroups.map((g) => {
      const map = new Map<number, PlanRow>()
      for (const row of g.years || []) map.set(row.year, row)
      const lastRow = lastYear != null ? map.get(lastYear) : undefined
      return {
        id: g.id,
        label: g.label || g.id,
        start: windowSum(map, windowYears, 'start', unit),
        commission: windowSum(map, windowYears, 'commission', unit),
        uc: metricValue(lastRow, 'underConstruction', unit) ?? 0,
        operating: metricValue(lastRow, 'operating', unit) ?? 0,
        lastYear,
      }
    })
  }, [allGroups, windowYears, unit])

  const compareOption = useMemo(
    () => (isCompare && allGroups.length ? buildCompareOption(compareSummaries, metricView, unit) : null),
    [isCompare, allGroups.length, compareSummaries, metricView, unit],
  )

  const kpiCards = useMemo(() => {
    if (isCompare || !activeGroup) return []
    const startCount = windowSum(rowByYear, windowYears, 'start', 'units')
    const startGw = windowSum(rowByYear, windowYears, 'start', 'gw')
    const commCount = windowSum(rowByYear, windowYears, 'commission', 'units')
    const commGw = windowSum(rowByYear, windowYears, 'commission', 'gw')
    const apprCount = windowSum(rowByYear, windowYears, 'approved', 'units')
    const apprGw = windowSum(rowByYear, windowYears, 'approved', 'gw')
    const lastYear = windowYears.length ? windowYears[windowYears.length - 1] : null
    const lastRow = lastYear != null ? rowByYear.get(lastYear) : undefined
    const ucCount = metricValue(lastRow, 'underConstruction', 'units')
    const ucGw = metricValue(lastRow, 'underConstruction', 'gw')
    const opCount = metricValue(lastRow, 'operating', 'units')
    const opGw = metricValue(lastRow, 'operating', 'gw')
    const main = (count: number | null, gw: number | null) =>
      formatByUnit(unit === 'units' ? count : gw, unit)
    const other = (count: number | null, gw: number | null) =>
      unit === 'units'
        ? gw == null
          ? '装机 —'
          : `装机 ${formatGw(gw)}`
        : count == null
          ? '台数 —'
          : `台数 ${formatUnits(count)}`
    const rangeText = windowYears.length
      ? `${windowYears[0]}–${windowYears[windowYears.length - 1]}`
      : '—'
    const cards = [
      {
        key: 'start',
        title: '新开工合计',
        value: main(startCount, startGw),
        sub: `${other(startCount, startGw)} · ${rangeText} 窗口合计`,
        color: COLOR_START,
      },
      {
        key: 'commission',
        title: '商运投产合计',
        value: main(commCount, commGw),
        sub: `${other(commCount, commGw)} · ${rangeText} 窗口合计`,
        color: COLOR_COMMISSION,
      },
      ...(showApproval
        ? [
            {
              key: 'approved',
              title: '新核准合计',
              value: main(apprCount, apprGw),
              sub: `${other(apprCount, apprGw)} · ${rangeText} 窗口合计`,
              color: COLOR_APPROVED,
            },
          ]
        : []),
      {
        key: 'uc',
        title: '期末同时在建',
        value: main(ucCount, ucGw),
        sub: `${other(ucCount, ucGw)} · ${lastYear ?? '—'} 年末`,
        color: COLOR_UC,
      },
      {
        key: 'operating',
        title: '期末累计净在运',
        value: main(opCount, opGw),
        sub: `${other(opCount, opGw)} · ${lastYear ?? '—'} 年末`,
        color: COLOR_OPERATING,
      },
    ]
    return cards
  }, [isCompare, activeGroup, rowByYear, windowYears, unit, showApproval])

  const defaultReadoutYear = useMemo(() => {
    if (!windowYears.length) return null
    if (windowYears.includes(cutoffYear)) return cutoffYear
    return windowYears[0]
  }, [windowYears, cutoffYear])
  const readoutYear =
    hoverYear != null && rowByYear.has(hoverYear) ? hoverYear : defaultReadoutYear
  const readoutRow = readoutYear != null ? rowByYear.get(readoutYear) : undefined

  const rulesForDisplay = useMemo(() => {
    const raw = isCompare ? data.rules || {} : data.rulesByScope?.[activeId] || data.rules || {}
    const out: Record<string, string> = {}
    for (const [key, value] of Object.entries(raw)) {
      const text = String(value)
      if (activeId === 'global' || isCompare) {
        if (/approv|reserve/i.test(key)) continue
        if (/核准|待开工储备/.test(text)) continue
        out[key] = cleanGlobalText(text)
      } else {
        out[key] = text
      }
    }
    return out
  }, [data, isCompare, activeId])

  const sourceNoteForDisplay = useMemo(() => {
    const raw = String(data.sourceNote || '')
    return activeId === 'global' || isCompare ? cleanGlobalText(raw) : raw
  }, [data.sourceNote, activeId, isCompare])

  const renderReadout = (mode: 'delta' | 'stock') => {
    if (!readoutRow) return null
    return (
      <div className="plan-readout" aria-live="polite">
        <span className="plan-readout-year">
          {readoutRow.year} 年
          <em className={`plan-kind ${readoutRow.kind}`}>{kindShort(readoutRow.kind)}</em>
        </span>
        {mode === 'delta' ? (
          <>
            <span>
              新开工 <b>{formatByUnit(metricValue(readoutRow, 'start', unit), unit)}</b>
            </span>
            <span>
              商运投产 <b>{formatByUnit(metricValue(readoutRow, 'commission', unit), unit)}</b>
            </span>
            {showApproval && (
              <span>
                新核准 <b>{formatByUnit(metricValue(readoutRow, 'approved', unit), unit)}</b>
              </span>
            )}
            <span>
              退役/停运 <b>{formatByUnit(metricValue(readoutRow, 'retire', unit), unit)}</b>
            </span>
            <span>
              同时在建 <b>{formatByUnit(metricValue(readoutRow, 'underConstruction', unit), unit)}</b>
            </span>
            <span>
              累计净在运 <b>{formatByUnit(metricValue(readoutRow, 'operating', unit), unit)}</b>
            </span>
          </>
        ) : (
          <>
            <span>
              同时在建 <b>{formatByUnit(metricValue(readoutRow, 'underConstruction', unit), unit)}</b>
            </span>
            {showApproval && (
              <span>
                核准待开工储备（独立）
                <b>{formatByUnit(metricValue(readoutRow, 'approvalReserve', unit), unit)}</b>
              </span>
            )}
            <span>
              累计净在运 <b>{formatByUnit(metricValue(readoutRow, 'operating', unit), unit)}</b>
            </span>
          </>
        )}
        <span className="plan-readout-hint">
          {mode === 'stock' ? '悬停上下图同步对齐线与读数 · ' : '悬停图表查看读数 · '}
          当前单位：{unit === 'units' ? '台数' : 'GW'}
        </span>
      </div>
    )
  }

  const renderSingleTable = () => (
    <table className="plan-table">
      <thead>
        <tr>
          <th>年份</th>
          <th>数据性质</th>
          <th className="num">新开工</th>
          <th className="num">商运投产</th>
          {showApproval && <th className="num">新核准</th>}
          <th className="num">退役/停运</th>
          <th className="num">年末同时在建</th>
          {showApproval && <th className="num">核准待开工储备</th>}
          <th className="num">年末累计净在运</th>
          <th>缺数说明</th>
        </tr>
      </thead>
      <tbody>
        {windowYears.map((year) => {
          const row = rowByYear.get(year)
          const missing = row?.missingReason || (!row ? '后台尚未维护该年预测' : '')
          return (
            <tr key={year}>
              <td>
                <b>{year}</b>
              </td>
              <td>
                {row ? (
                  <span className={`plan-kind ${row.kind}`} title={row.dataNature}>
                    {kindShort(row.kind)}
                  </span>
                ) : (
                  '—'
                )}
              </td>
              <td className="num">{formatByUnit(metricValue(row, 'start', unit), unit)}</td>
              <td className="num">{formatByUnit(metricValue(row, 'commission', unit), unit)}</td>
              {showApproval && (
                <td className="num">{formatByUnit(metricValue(row, 'approved', unit), unit)}</td>
              )}
              <td className="num">{formatByUnit(metricValue(row, 'retire', unit), unit)}</td>
              <td className="num">
                {formatByUnit(metricValue(row, 'underConstruction', unit), unit)}
              </td>
              {showApproval && (
                <td className="num">
                  {formatByUnit(metricValue(row, 'approvalReserve', unit), unit)}
                </td>
              )}
              <td className="num">{formatByUnit(metricValue(row, 'operating', unit), unit)}</td>
              <td className="plan-missing">{missing || '—'}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )

  const renderCompareTable = () => (
    <table className="plan-table plan-table-compare">
      <thead>
        <tr>
          <th>年份</th>
          {allGroups.map((g) => (
            <th key={g.id}>{g.label || g.id}（开工 / 商运 / 期末在建 / 期末在运）</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {windowYears.map((year) => (
          <tr key={year}>
            <td>
              <b>{year}</b>
            </td>
            {allGroups.map((g) => {
              const row = (g.years || []).find((r) => r.year === year)
              return (
                <td key={g.id} className="plan-compare-cell">
                  {formatByUnit(metricValue(row, 'start', unit), unit)} /{' '}
                  {formatByUnit(metricValue(row, 'commission', unit), unit)} /{' '}
                  {formatByUnit(metricValue(row, 'underConstruction', unit), unit)} /{' '}
                  {formatByUnit(metricValue(row, 'operating', unit), unit)}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )

  const provenance = !isCompare ? activeGroup?.provenance : undefined
  const windowRange = windowYears.length
    ? `${windowYears[0]}–${windowYears[windowYears.length - 1]}`
    : '—'

  return (
    <section className={`module workspace-module plan-module${compact ? ' is-compact' : ''}`} id="plans">
      <div className="module-head">
        <div>
          <h2>核电发展规划</h2>
          {!compact && (
            <p className="module-desc">
              基于 data.csv 只读实绩自动汇总（实绩截止 {actualAsOf}），覆盖预测重叠早年；全球、中国、中广核三组独立口径，默认展示近 5
              年 + 未来 5 年（跨越视角，{defaultRange} 年），支持三档时间窗、年度增量 / 存量负荷与台数 / GW 切换。
            </p>
          )}
        </div>
        <div className="module-head-side module-head-side-row">
          <span className="module-helper">
            实绩截止 {actualAsOf} · 默认 {defaultRange} 年（近 5 年 + 未来 5 年）
          </span>
          {action}
        </div>
      </div>

      {isExample ? (
        <div className="plan-demo-banner" role="status">
          <strong>示例数据，非生产数据</strong>
          <span>预测与规划数据为示例占位，不代表真实规划或已核实结论；历史实绩来自 data.csv 只读快照。</span>
        </div>
      ) : (
        <div className="plan-real-banner" role="status">
          <strong>已发布批次数据</strong>
          <span>
            批次 {data.catalog?.batch || data.snapshotBatch || '—'} · 数据日 {data.dataAsOf || actualAsOf} ·
            历史实绩来自 data.csv 只读快照
          </span>
        </div>
      )}

      {allGroups.length === 0 ? (
        <div className="panel plan-empty">
          <strong>暂无已发布的发展规划数据</strong>
          <p>
            当前环境尚未发布规划批次，系统不会自动生成任何演示或推测数据。请由系统管理员在后台「规划」页签下载 Excel
            / CSV 模板、导入并发布后再查看。
          </p>
        </div>
      ) : (
        <>
          <div className="plan-toolbar">
            <div className="plan-toolbar-group">
              <span className="plan-control-label">口径</span>
              <div className="tabs" role="tablist" aria-label="统计范围切换">
                {allGroups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    role="tab"
                    aria-selected={scope === g.id}
                    className={scope === g.id ? 'active' : ''}
                    onClick={() => setScope(g.id)}
                  >
                    {g.label || g.id}
                  </button>
                ))}
                <button
                  type="button"
                  role="tab"
                  aria-selected={isCompare}
                  className={isCompare ? 'active' : ''}
                  onClick={() => setScope('compare')}
                >
                  三组对比
                </button>
              </div>
            </div>
            <div className="plan-toolbar-group">
              <span className="plan-control-label">时间窗</span>
              <div className="tabs" role="tablist" aria-label="时间窗口切换">
                {(Object.keys(TIME_WINDOW_LABELS) as TimeWindowKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={timeWindow === key}
                    className={timeWindow === key ? 'active' : ''}
                    onClick={() => setTimeWindow(key)}
                  >
                    {TIME_WINDOW_LABELS[key]}
                  </button>
                ))}
              </div>
            </div>
            <div className="plan-toolbar-group">
              <span className="plan-control-label">视角</span>
              <div className="tabs" role="tablist" aria-label="视角切换">
                <button
                  type="button"
                  role="tab"
                  aria-selected={metricView === 'delta'}
                  className={metricView === 'delta' ? 'active' : ''}
                  onClick={() => setMetricView('delta')}
                >
                  年度增量
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={metricView === 'stock'}
                  className={metricView === 'stock' ? 'active' : ''}
                  onClick={() => setMetricView('stock')}
                >
                  存量负荷
                </button>
              </div>
              <div className="tabs" role="tablist" aria-label="单位切换">
                <button
                  type="button"
                  role="tab"
                  aria-selected={unit === 'units'}
                  className={unit === 'units' ? 'active' : ''}
                  onClick={() => setUnit('units')}
                >
                  台数
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={unit === 'gw'}
                  className={unit === 'gw' ? 'active' : ''}
                  onClick={() => setUnit('gw')}
                >
                  GW
                </button>
              </div>
              <div className="tabs" role="tablist" aria-label="显示模式切换">
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'chart'}
                  className={viewMode === 'chart' ? 'active' : ''}
                  onClick={() => setViewMode('chart')}
                >
                  图形总览
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'table'}
                  className={viewMode === 'table' ? 'active' : ''}
                  onClick={() => setViewMode('table')}
                >
                  明细数据表
                </button>
              </div>
            </div>
          </div>

          {isCompare ? (
            <div className="plan-kpi-grid plan-kpi-grid-compare">
              {compareSummaries.map((s) => (
                <article key={s.id} className="plan-kpi plan-compare-card">
                  <div className="plan-kpi-title">{s.label}</div>
                  <div className="plan-compare-list">
                    <span>新开工合计</span>
                    <b>{formatByUnit(s.start, unit)}</b>
                    <span>商运投产合计</span>
                    <b>{formatByUnit(s.commission, unit)}</b>
                    <span>期末同时在建{s.lastYear != null ? `（${s.lastYear}）` : ''}</span>
                    <b>{formatByUnit(s.uc, unit)}</b>
                    <span>期末累计净在运{s.lastYear != null ? `（${s.lastYear}）` : ''}</span>
                    <b>{formatByUnit(s.operating, unit)}</b>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="plan-kpi-grid">
              {kpiCards.map((c) => (
                <KpiCard key={c.key} title={c.title} value={c.value} sub={c.sub} color={c.color} />
              ))}
            </div>
          )}

          {viewMode === 'table' ? (
            <div className="viz-card plan-panel plan-table-panel">
              <div className="plan-panel-head">
                <div>
                  <h3 className="plan-panel-title">
                    明细数据表 · {isCompare ? '三组对比' : activeGroup?.label || activeId}
                  </h3>
                  <p className="plan-panel-sub">
                    当前单位：{unit === 'units' ? '台数（台）' : '装机容量（GW）'} · 窗口 {windowRange} ·
                    与顶部指标卡、图表、tooltip 同源一致
                  </p>
                </div>
              </div>
              <div className="plan-table-wrap">{isCompare ? renderCompareTable() : renderSingleTable()}</div>
            </div>
          ) : isCompare ? (
            <div className="viz-card plan-panel">
              <div className="plan-panel-head">
                <div>
                  <h3 className="plan-panel-title">
                    三组对比 · {metricView === 'delta' ? '年度增量' : '存量负荷'}（窗口合计 / 期末值）
                  </h3>
                  <p className="plan-panel-sub">
                    {windowRange} · 三组独立口径，不合并为单一总量 · 当前单位：
                    {unit === 'units' ? '台数（台）' : '装机容量（GW）'}
                  </p>
                </div>
                <LegendChips
                  items={
                    metricView === 'delta'
                      ? [
                          { label: '新开工合计', color: COLOR_START },
                          { label: '商运投产合计', color: COLOR_COMMISSION },
                        ]
                      : [
                          { label: '期末同时在建', color: COLOR_UC },
                          { label: '期末累计净在运', color: COLOR_OPERATING },
                        ]
                  }
                />
              </div>
              {compareOption && (
                <EChart
                  option={compareOption}
                  height={compact ? 260 : 320}
                  ariaLabel={`三组对比 ${metricView === 'delta' ? '年度增量' : '存量负荷'} 柱状图`}
                />
              )}
            </div>
          ) : (
            <div className="viz-card plan-panel">
              <div className="plan-panel-head">
                <div>
                  <h3 className="plan-panel-title">
                    {activeGroup?.label || activeId} · {metricView === 'delta' ? '年度增量' : '存量负荷'}
                    {timeWindow === 'full'
                      ? '（全历史 + 规划全景）'
                      : timeWindow === 'bridge10'
                        ? '（跨越视角）'
                        : '（未来 5 年规划）'}
                  </h3>
                  <p className="plan-panel-sub">
                    {metricView === 'delta'
                      ? `年度新开工、商运投产${showApproval ? '、新核准' : ''}与退役/停运（${
                          unit === 'units' ? '台数' : 'GW'
                        }）；实绩截止 ${actualAsOf} 起为后台规划预测。`
                      : `上：同时在建${
                          showApproval ? '（叠加独立核准待开工储备，不计入在建负荷）' : ''
                        }；下：累计净在运；上下图独立纵轴、联动对齐。`}
                  </p>
                </div>
                {metricView === 'delta' ? (
                  <LegendChips
                    items={[
                      { label: '新开工', color: COLOR_START },
                      { label: '商运投产', color: COLOR_COMMISSION },
                      ...(showApproval ? [{ label: '新核准', color: COLOR_APPROVED }] : []),
                      { label: '退役/停运', color: COLOR_RETIRE },
                      ...(windowYears[0] <= cutoffYear
                        ? [{ label: '历史实绩 | 规划预测', kind: 'dash' as const }]
                        : []),
                      ...(windowYears[windowYears.length - 1] > cutoffYear
                        ? [{ label: '预测区间', kind: 'shade' as const }]
                        : []),
                    ]}
                  />
                ) : (
                  <LegendChips
                    items={[
                      { label: '同时在建', color: COLOR_UC },
                      ...(showApproval ? [{ label: '核准待开工储备（独立）', color: COLOR_RESERVE }] : []),
                      { label: '累计净在运', color: COLOR_OPERATING },
                      ...(windowYears[0] <= cutoffYear
                        ? [{ label: '历史实绩 | 规划预测', kind: 'dash' as const }]
                        : []),
                      ...(windowYears[windowYears.length - 1] > cutoffYear
                        ? [{ label: '预测区间', kind: 'shade' as const }]
                        : []),
                    ]}
                  />
                )}
              </div>

              {timeWindow === 'full' && milestones.length > 0 && (
                <div className="plan-milestones">
                  {milestones.map((m) => (
                    <span key={`${m.kind}-${m.year}`} className={`plan-milestone ${m.kind}`}>
                      <b>{m.year}</b>
                      {m.label}
                    </span>
                  ))}
                </div>
              )}

              {metricView === 'delta' && deltaOption && (
                <>
                  <EChart
                    option={deltaOption}
                    height={compact ? (timeWindow === 'full' ? 300 : 280) : timeWindow === 'full' ? 390 : 360}
                    ariaLabel={`${activeGroup?.label || activeId} 年度增量${
                      timeWindow === 'full' ? '趋势图' : '柱状图'
                    }`}
                    onHoverYear={setHoverYear}
                  />
                  {renderReadout('delta')}
                </>
              )}

              {metricView === 'stock' && stockTopOption && stockBottomOption && (
                <>
                  <div className="plan-subchart-title">
                    <span>同时在建（上）</span>
                    <small>
                      {showApproval
                        ? '核准待开工储备以独立虚线展示，不混入在建施工负荷'
                        : `年末同时在建 · ${unit === 'units' ? '台' : 'GW'}`}
                    </small>
                  </div>
                  <EChart
                    option={stockTopOption}
                    height={compact ? 218 : timeWindow === 'full' ? 270 : 250}
                    ariaLabel={`${activeGroup?.label || activeId} 同时在建存量图`}
                    groupId={stockGroupId}
                    onInit={onTopInit}
                    onHoverYear={setHoverYear}
                  />
                  {renderReadout('stock')}
                  <div className="plan-subchart-title">
                    <span>累计净在运（下）</span>
                    <small>
                      年末累计净在运 · 独立纵轴
                      {timeWindow === 'full' ? ' · 底部拖动条 / 滚轮缩放（上下图同步）' : ''}
                    </small>
                  </div>
                  <EChart
                    option={stockBottomOption}
                    height={compact ? 218 : timeWindow === 'full' ? 292 : 250}
                    ariaLabel={`${activeGroup?.label || activeId} 累计净在运存量图`}
                    groupId={stockGroupId}
                    onInit={onBottomInit}
                    onHoverYear={setHoverYear}
                  />
                </>
              )}
            </div>
          )}

          <div className="plan-notes">
            <details className="plan-details" open={!compact}>
              <summary>口径与规则说明</summary>
              <dl className="plan-rules-list">
                {Object.entries(rulesForDisplay).map(([key, value]) => (
                  <div key={key}>
                    <dt>{RULE_LABELS[key] || key}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <p className="plan-source-note">{sourceNoteForDisplay}</p>
            </details>
            {provenance && (
              <details className="plan-details">
                <summary>归属规则与数据来源{activeId === 'cgn' ? '（中广核口径）' : ''}</summary>
                <div className="plan-prov-grid">
                  <span>数据来源</span>
                  <b>{provenance.sourceLabel}</b>
                  <span>口径规则</span>
                  <b>{activeId === 'global' ? cleanGlobalText(provenance.rule) : provenance.rule}</b>
                  <span>单位</span>
                  <b>{provenance.unit}</b>
                  <span>实绩来源</span>
                  <b>{provenance.actualSource || 'data.csv 只读快照'}</b>
                  {provenance.matchedUnitCount != null && (
                    <>
                      <span>匹配机组数</span>
                      <b>{provenance.matchedUnitCount} 台</b>
                    </>
                  )}
                  <span>批次 / 更新</span>
                  <b>
                    {provenance.snapshotBatch || data.snapshotBatch || '—'} · {provenance.updatedAt}
                  </b>
                </div>
                {activeId === 'cgn' && provenance.matchedSites && provenance.matchedSites.length > 0 && (
                  <div className="plan-site-chips" aria-label="中广核匹配站点">
                    {provenance.matchedSites.map((site) => (
                      <span key={site} className="plan-site-chip">
                        {site}
                      </span>
                    ))}
                  </div>
                )}
              </details>
            )}
          </div>
        </>
      )}
    </section>
  )
}
