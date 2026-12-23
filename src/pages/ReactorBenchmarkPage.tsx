import { useEffect, useMemo, useRef, useState } from 'react'
import * as echarts from 'echarts'
import type { EChartsOption } from 'echarts'
import * as XLSX from 'xlsx'
import {
  client,
  type ReactorBenchmarkColumnDef,
  type ReactorBenchmarkItem,
  type ReactorBenchmarkNumericKey,
  type ReactorBenchmarkResponse,
  type SessionUser,
} from '../api/client'
import { ExampleBanner } from '../components/ProvenanceNote'
import {
  REACTOR_BENCHMARK_COLUMN_DEFS,
  REACTOR_BENCHMARK_GROUPS,
  visibilityLabel,
} from '../../shared/reactor-benchmark'
import './reactor-benchmark.css'

/* ============================================================================
 * 堆型工程量对标（独立路由 /projects/reactor-benchmark）
 * - 图形总览：安全壳等比例轮廓（SVG）+ 五大核心工程量归一化雷达图 + 分专业横向条形图
 * - 明细对标表：行=指标（按基本/土建/安装/调试分组），列=所选堆型，支持导出 .xlsx
 * - 完全离线：ECharts + xlsx 均来自本地依赖，无任何外链/CDN 请求
 * ========================================================================== */

type BasisMode = 'total' | 'intensity'
type ViewMode = 'charts' | 'table'
type ProfessionKey = 'civil' | 'install' | 'commission'

type EChartInstance = ReturnType<typeof echarts.init>

const PALETTE = [
  '#1f5fbf',
  '#0e8a8a',
  '#c47a12',
  '#6d4fc2',
  '#1f7a4d',
  '#b8463a',
  '#2a7fb8',
  '#52657a',
  '#9a5b13',
  '#3f7d20',
]

const DEF_BY_KEY: Record<string, ReactorBenchmarkColumnDef> = Object.fromEntries(
  REACTOR_BENCHMARK_COLUMN_DEFS.map((def) => [String(def.key), def]),
)

const RADAR_AXES: Array<{
  id: string
  label: string
  keys: ReactorBenchmarkNumericKey[]
}> = [
  { id: 'concrete', label: '混凝土量', keys: ['nuclearIslandConcreteM3'] },
  { id: 'rebar', label: '钢筋量', keys: ['nuclearIslandRebarT'] },
  { id: 'rooms', label: '房间数', keys: ['nuclearIslandRooms'] },
  {
    id: 'install',
    label: '安装点数/焊口数',
    keys: ['nuclearIslandInstallPoints', 'nuclearIslandWeldJoints'],
  },
  { id: 'commission', label: '调试试验数', keys: ['commissionTestCount'] },
]

const PROFESSIONS: Array<{ id: ProfessionKey; label: string; hint: string }> = [
  { id: 'civil', label: '土建', hint: '核岛结构混凝土量、钢筋量、房间数' },
  { id: 'install', label: '安装', hint: '主泵数量、核岛安装点数、核岛焊口数' },
  { id: 'commission', label: '调试', hint: '水压试验数、调试试验数' },
]

const BASIS_LABEL: Record<BasisMode, string> = {
  total: '单台总量',
  intensity: '单位装机强度（每 GW 工程量）',
}

const SHELL_VB_W = 360
const SHELL_VB_H = 330
const SHELL_PAD_LEFT = 26
const SHELL_PAD_RIGHT = 104
const SHELL_PAD_TOP = 22
const SHELL_PAD_BOTTOM = 52

/* ------------------------------ 基础工具 ------------------------------ */

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex)
  if (!m) return `rgba(31, 95, 191, ${alpha})`
  const num = parseInt(m[1], 16)
  return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`
}

const NUMBER_INT = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 })
const NUMBER_1 = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 })
const NUMBER_2 = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const NUMBER_AXIS = new Intl.NumberFormat('zh-CN', {
  notation: 'compact',
  maximumFractionDigits: 1,
})

function formatExact(value: number, def: ReactorBenchmarkColumnDef, scaled: boolean): string {
  if (scaled) return NUMBER_2.format(value)
  if (def.kind === 'integer') return NUMBER_INT.format(Math.round(value))
  return Number.isInteger(value) ? NUMBER_INT.format(value) : NUMBER_2.format(value)
}

function formatPhysical(value: number): string {
  return Number.isInteger(value) ? NUMBER_INT.format(value) : NUMBER_1.format(value)
}

function formatAxisNumber(value: number): string {
  return NUMBER_AXIS.format(value)
}

/* ------------------------------ 指标读数 ------------------------------ */

interface MetricReading {
  key: ReactorBenchmarkNumericKey
  def: ReactorBenchmarkColumnDef
  value: number | null
  unit: string
  scaled: boolean
  restricted: boolean
  missing: boolean
  note: string
}

function readMetric(
  item: ReactorBenchmarkItem,
  def: ReactorBenchmarkColumnDef,
  basis: BasisMode,
): MetricReading {
  const key = def.key as ReactorBenchmarkNumericKey
  const scaled = basis === 'intensity' && Boolean(def.scaleWithPower)
  const unit = scaled ? `${def.unit}/GW` : def.unit
  const groupRestricted = Boolean(
    def.group !== 'meta' && item.restrictedGroups?.includes(def.group),
  )
  if (groupRestricted) {
    return {
      key,
      def,
      value: null,
      unit,
      scaled,
      restricted: true,
      missing: false,
      note: '仅登录内部可见',
    }
  }
  const raw = item[key]
  const rawNum = typeof raw === 'number' && Number.isFinite(raw) ? raw : null
  if (scaled) {
    const power = item.ratedPowerMw
    if (power == null || power <= 0) {
      const powerRestricted = Boolean(item.restrictedGroups?.includes('basic'))
      return {
        key,
        def,
        value: null,
        unit,
        scaled,
        restricted: powerRestricted,
        missing: !powerRestricted,
        note: powerRestricted
          ? '额定电功率仅登录内部可见，无法折算'
          : '待补（缺少额定电功率，无法折算）',
      }
    }
    if (rawNum == null) {
      return {
        key,
        def,
        value: null,
        unit,
        scaled,
        restricted: false,
        missing: true,
        note: '待补',
      }
    }
    return {
      key,
      def,
      value: rawNum / (power / 1000),
      unit,
      scaled,
      restricted: false,
      missing: false,
      note: '',
    }
  }
  if (rawNum == null) {
    return { key, def, value: null, unit, scaled, restricted: false, missing: true, note: '待补' }
  }
  return { key, def, value: rawNum, unit, scaled, restricted: false, missing: false, note: '' }
}

interface TextReading {
  text: string
  restricted: boolean
  missing: boolean
}

function readContainmentType(item: ReactorBenchmarkItem): TextReading {
  if (item.restrictedGroups?.includes('basic')) {
    return { text: '', restricted: true, missing: false }
  }
  const text = String(item.containmentType ?? '').trim()
  return { text, restricted: false, missing: text === '' }
}

/* ------------------------------ 相对基准增减 ------------------------------ */

type DeltaKind = 'baseline' | 'delta' | 'na' | 'missing' | 'restricted'

interface DeltaReading {
  kind: DeltaKind
  pct: number | null
  text: string
  title: string
}

function deltaFor(
  isBaseline: boolean,
  reading: MetricReading,
  baseReading: MetricReading,
  baseName: string,
): DeltaReading {
  if (reading.restricted) {
    return {
      kind: 'restricted',
      pct: null,
      text: '仅登录内部可见',
      title: '该指标仅登录内部可见（由后端过滤）',
    }
  }
  if (reading.missing || reading.value == null) {
    return { kind: 'missing', pct: null, text: '待补', title: '该项数据待补，无法计算相对基准增减' }
  }
  if (isBaseline) {
    return { kind: 'baseline', pct: 0, text: '基准', title: '当前基准堆型（相对自身增减为 0）' }
  }
  if (baseReading.restricted) {
    return {
      kind: 'na',
      pct: null,
      text: '—',
      title: `基准「${baseName}」该项仅登录内部可见，无法计算增减`,
    }
  }
  if (baseReading.missing || baseReading.value == null) {
    return {
      kind: 'na',
      pct: null,
      text: '—',
      title: `基准「${baseName}」该项待补，无法计算相对增减`,
    }
  }
  if (baseReading.value === 0) {
    return {
      kind: 'na',
      pct: null,
      text: '—',
      title: `基准「${baseName}」该项为 0，无法计算增减百分比`,
    }
  }
  const rawPct = ((reading.value - baseReading.value) / baseReading.value) * 100
  const pct = Math.abs(rawPct) < 0.05 ? 0 : rawPct
  const text = pct === 0 ? '0.0%' : `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`
  return {
    kind: 'delta',
    pct,
    text,
    title: `相对基准「${baseName}」${pct === 0 ? '持平' : pct > 0 ? '增加' : '减少'} ${Math.abs(pct).toFixed(1)}%`,
  }
}

function deltaClass(delta: DeltaReading): string {
  if (delta.kind === 'baseline') return 'is-baseline'
  if (delta.kind === 'delta' && delta.pct != null) {
    if (delta.pct > 0) return 'is-up'
    if (delta.pct < 0) return 'is-down'
    return 'is-flat'
  }
  if (delta.kind === 'missing') return 'is-missing'
  if (delta.kind === 'restricted') return 'is-restricted'
  return 'is-na'
}

/* ------------------------------ 悬浮提示框位置（自动避让边缘） ------------------------------ */

function clampEChartTooltip(
  point: number[],
  _params: unknown,
  _dom: unknown,
  _rect: unknown,
  size: { viewSize: number[]; contentSize: number[] },
): number[] {
  const vw = size.viewSize?.[0] ?? 0
  const vh = size.viewSize?.[1] ?? 0
  const cw = size.contentSize?.[0] ?? 0
  const ch = size.contentSize?.[1] ?? 0
  let x = point[0] + 14
  let y = point[1] + 14
  if (x + cw > vw - 8) x = point[0] - cw - 14
  if (y + ch > vh - 8) y = point[1] - ch - 14
  if (x < 8) x = 8
  if (y < 8) y = 8
  return [x, y]
}

const TOOLTIP_BASE = {
  trigger: 'item' as const,
  confine: true,
  position: clampEChartTooltip,
  backgroundColor: 'rgba(255,255,255,0.98)',
  borderColor: '#cbd5e1',
  borderWidth: 1,
  padding: [10, 12] as [number, number],
  textStyle: { color: '#1f2933', fontSize: 12 },
  extraCssText: 'border-radius:10px;box-shadow:0 10px 28px rgba(11,37,69,0.18);',
}

/* ------------------------------ ECharts 容器 ------------------------------ */

function EChart({
  option,
  height,
  ariaLabel,
}: {
  option: EChartsOption
  height: number
  ariaLabel: string
}) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const instRef = useRef<EChartInstance | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const inst = echarts.init(host)
    instRef.current = inst
    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => inst.resize())
      ro.observe(host)
    }
    return () => {
      ro?.disconnect()
      inst.dispose()
      instRef.current = null
    }
  }, [])

  useEffect(() => {
    instRef.current?.setOption(option, { notMerge: true })
  }, [option])

  return (
    <div
      ref={hostRef}
      className="rb-echart"
      style={{ height }}
      role="img"
      aria-label={ariaLabel}
    />
  )
}

/* ------------------------------ 雷达图数据 ------------------------------ */

interface RadarAxisDetail {
  label: string
  ratioText: string
  actualText: string
  pending: boolean
  note: string
}

interface RadarPointDetail {
  name: string
  color: string
  axes: RadarAxisDetail[]
  placeholderCount: number
  baselineName: string
}

interface RadarEntry {
  name: string
  value: number[]
  color: string
  detail: RadarPointDetail
}

interface RadarBuildResult {
  entries: RadarEntry[]
  placeholderNotes: string[]
  partialNotes: string[]
  axisMax: number
  axisLabels: string[]
}

function computeAxisCell(
  item: ReactorBenchmarkItem,
  baseline: ReactorBenchmarkItem,
  axis: (typeof RADAR_AXES)[number],
  basis: BasisMode,
): {
  value: number
  placeholder: boolean
  pending: boolean
  ratioText: string
  actualText: string
  note: string
  placeholderNote: string
} {
  const ratios: number[] = []
  const parts: string[] = []
  const blockReasons: string[] = []
  let firstBlock = ''
  for (const key of axis.keys) {
    const def = DEF_BY_KEY[key]
    if (!def) continue
    const ir = readMetric(item, def, basis)
    const br = readMetric(baseline, def, basis)
    const actual = ir.restricted
      ? '仅登录内部可见'
      : ir.missing || ir.value == null
        ? '待补'
        : `${formatExact(ir.value, def, ir.scaled)} ${ir.unit}`
    parts.push(axis.keys.length > 1 ? `${def.label} ${actual}` : actual)
    let blocked = ''
    if (ir.restricted) blocked = '仅登录内部可见'
    else if (ir.missing || ir.value == null) blocked = '待补'
    else if (br.restricted) blocked = '基准仅登录内部可见'
    else if (br.missing || br.value == null) blocked = '基准待补'
    else if (br.value === 0) blocked = '基准为 0'
    if (blocked) {
      if (!firstBlock) firstBlock = blocked
      blockReasons.push(`${def.label}：${blocked}`)
    } else if (ir.value != null && br.value != null) {
      ratios.push(ir.value / br.value)
    }
  }
  const actualText = parts.join(' · ')
  if (ratios.length === 0) {
    const reason = firstBlock || '待补'
    return {
      value: 1,
      placeholder: true,
      pending: true,
      ratioText: `${reason}（1.00× 占位）`,
      actualText,
      note: `${reason}，无有效归一化数据，按 1.00× 基准占位，不代表实际值`,
      placeholderNote: `${reason}（按 1.00× 基准占位，不代表实际值）`,
    }
  }
  const avg = ratios.reduce((sum, r) => sum + r, 0) / ratios.length
  const partial = ratios.length < axis.keys.length
  return {
    value: avg,
    placeholder: false,
    pending: partial,
    ratioText: `${avg.toFixed(2)}×`,
    actualText,
    note: partial ? `${blockReasons.join('；')}，按已提供指标计算` : '',
    placeholderNote: '',
  }
}

function buildRadar(
  selectedItems: ReactorBenchmarkItem[],
  baseline: ReactorBenchmarkItem,
  colorMap: Map<string, string>,
  basis: BasisMode,
): RadarBuildResult {
  const entries: RadarEntry[] = []
  const placeholderNotes: string[] = []
  const partialNotes: string[] = []
  let maxRatio = 1
  const axisCellMap = new Map<string, ReturnType<typeof computeAxisCell>[]>()

  for (const item of selectedItems) {
    const cells = RADAR_AXES.map((axis) => computeAxisCell(item, baseline, axis, basis))
    axisCellMap.set(item.id, cells)
    let placeholderCount = 0
    const axisDetails: RadarAxisDetail[] = []
    cells.forEach((cell, idx) => {
      const axis = RADAR_AXES[idx]
      if (!cell.placeholder) maxRatio = Math.max(maxRatio, cell.value)
      if (cell.placeholder) {
        placeholderCount++
        placeholderNotes.push(`${item.name} · ${axis.label}：${cell.placeholderNote}`)
      } else if (cell.pending) {
        partialNotes.push(`${item.name} · ${axis.label}：${cell.note}`)
      }
      axisDetails.push({
        label: axis.label,
        ratioText: cell.ratioText,
        actualText: cell.actualText,
        pending: cell.pending,
        note: cell.note,
      })
    })
    const color = colorMap.get(item.id) || PALETTE[0]
    entries.push({
      name: placeholderCount > 0 ? `${item.name} *` : item.name,
      value: cells.map((c) => Number(c.value.toFixed(4))),
      color,
      detail: {
        name: item.name,
        color,
        axes: axisDetails,
        placeholderCount,
        baselineName: baseline.name,
      },
    })
  }

  const axisMax = Math.max(1.25, Math.ceil((maxRatio + 0.12) * 4) / 4)
  return {
    entries,
    placeholderNotes,
    partialNotes,
    axisMax,
    axisLabels: RADAR_AXES.map((a) => a.label),
  }
}

function radarTooltipFormatter(params: unknown): string {
  const p = params as { data?: { detail?: RadarPointDetail } }
  const d = p?.data?.detail
  if (!d) return ''
  const rows = d.axes
    .map((axis) => {
      const extra = axis.pending
        ? `<span style="color:#a16207;font-weight:600"> · ${escapeHtml(axis.ratioText)}</span>`
        : ''
      const actual =
        axis.actualText && axis.actualText !== axis.ratioText
          ? `<div style="font-size:11px;color:#64748b;padding-left:54px">${escapeHtml(axis.actualText)}</div>`
          : ''
      return `<div style="margin-top:4px"><div style="display:flex;justify-content:space-between;gap:16px"><span style="color:#334155">${escapeHtml(axis.label)}</span><span style="font-weight:700;color:#0b2545">${escapeHtml(axis.ratioText)}${extra}</span></div>${actual}</div>`
    })
    .join('')
  const foot =
    d.placeholderCount > 0
      ? `<div style="margin-top:7px;padding-top:6px;border-top:1px dashed #d7dee8;font-size:11px;color:#a16207;line-height:1.5">含 ${d.placeholderCount} 项无有效数据，已按 1.00× 基准占位，不代表实际值</div>`
      : ''
  return `<div style="min-width:230px;max-width:330px;font-size:12px;line-height:1.5;color:#1f2933"><div style="display:flex;align-items:center;gap:6px;margin-bottom:2px"><span style="width:9px;height:9px;border-radius:50%;background:${d.color};display:inline-block"></span><strong style="color:#0b2545;font-size:12.5px">${escapeHtml(d.name)}${d.placeholderCount > 0 ? ' *' : ''}</strong></div><div style="font-size:11px;color:#64748b;margin-bottom:4px">按基准「${escapeHtml(d.baselineName)}」归一化（基准 = 1.00×）</div>${rows}${foot}</div>`
}

/* ------------------------------ 分专业条形图 ------------------------------ */

interface BarPointDetail {
  name: string
  color: string
  metricLabel: string
  unit: string
  valueText: string
  deltaText: string
  deltaTitle: string
  baselineName: string
  baselineText: string
  note: string
  status: 'ok' | 'missing' | 'restricted'
}

function barTooltipFormatter(params: unknown): string {
  const p = params as { data?: { detail?: BarPointDetail } }
  const d = p?.data?.detail
  if (!d) return ''
  const statusLine =
    d.status === 'ok'
      ? `<div style="margin-top:5px;display:flex;justify-content:space-between;gap:16px"><span style="color:#64748b">相对基准</span><span style="font-weight:700;color:${d.deltaText.startsWith('+') ? '#b45309' : d.deltaText.startsWith('-') ? '#1f7a4d' : '#0b2545'}">${escapeHtml(d.deltaText)}</span></div>`
      : ''
  const noteLine = d.note
    ? `<div style="margin-top:6px;padding-top:6px;border-top:1px dashed #d7dee8;font-size:11px;color:${d.status === 'restricted' ? '#1e3a8a' : '#a16207'};line-height:1.5">${escapeHtml(d.note)}</div>`
    : ''
  return `<div style="min-width:220px;max-width:320px;font-size:12px;line-height:1.55;color:#1f2933"><div style="display:flex;align-items:center;gap:6px"><span style="width:9px;height:9px;border-radius:50%;background:${d.color};display:inline-block"></span><strong style="color:#0b2545;font-size:12.5px">${escapeHtml(d.name)}</strong></div><div style="font-size:11px;color:#64748b;margin:2px 0 6px">${escapeHtml(d.metricLabel)}（${escapeHtml(d.unit)}）</div><div style="display:flex;justify-content:space-between;gap:16px"><span style="color:#64748b">当前值</span><strong style="color:#0b2545">${escapeHtml(d.valueText)}</strong></div>${statusLine}<div style="display:flex;justify-content:space-between;gap:16px"><span style="color:#64748b">基准值</span><span>${escapeHtml(d.baselineName)} · ${escapeHtml(d.baselineText)}</span></div>${noteLine}</div>`
}

function buildBarChart(
  selectedItems: ReactorBenchmarkItem[],
  baseline: ReactorBenchmarkItem,
  profession: ProfessionKey,
  colorMap: Map<string, string>,
  basis: BasisMode,
): { option: EChartsOption; height: number } {
  const metrics = REACTOR_BENCHMARK_COLUMN_DEFS.filter(
    (def) => def.group === profession && def.compare,
  )
  const rowH = 30
  const titleH = 24
  const xAxisH = 24
  const blockGap = 22
  const topOffset = 4
  const blockH = titleH + selectedItems.length * rowH + xAxisH + blockGap
  const height = topOffset + metrics.length * blockH + 2

  const titles: Array<Record<string, unknown>> = []
  const grids: Array<Record<string, unknown>> = []
  const xAxes: Array<Record<string, unknown>> = []
  const yAxes: Array<Record<string, unknown>> = []
  const series: Array<Record<string, unknown>> = []

  metrics.forEach((def, idx) => {
    const unit = basis === 'intensity' && def.scaleWithPower ? `${def.unit}/GW` : def.unit
    const titleTop = topOffset + idx * blockH
    const gridTop = titleTop + titleH
    const baseReading = readMetric(baseline, def, basis)
    const itemsData: Array<Record<string, unknown>> = []
    let maxValid = 0

    for (const item of selectedItems) {
      const reading = readMetric(item, def, basis)
      const color = colorMap.get(item.id) || PALETTE[0]
      const isBaseline = item.id === baseline.id
      const delta = deltaFor(isBaseline, reading, baseReading, baseline.name)
      const baselineText = baseReading.restricted
        ? '仅登录内部可见'
        : baseReading.missing || baseReading.value == null
          ? '待补'
          : `${formatExact(baseReading.value, def, baseReading.scaled)} ${baseReading.unit}`

      if (reading.restricted || reading.missing || reading.value == null) {
        const restricted = reading.restricted
        const status: BarPointDetail['status'] = restricted ? 'restricted' : 'missing'
        const labelText = restricted ? '仅登录内部可见' : '待补'
        const detail: BarPointDetail = {
          name: item.name,
          color,
          metricLabel: def.label,
          unit,
          valueText: labelText,
          deltaText: '—',
          deltaTitle: reading.note,
          baselineName: baseline.name,
          baselineText,
          note: reading.note,
          status,
        }
        itemsData.push({
          value: 0,
          itemStyle: { color: 'transparent' },
          emphasis: { disabled: true },
          label: {
            show: true,
            position: 'right',
            distance: 6,
            formatter: labelText,
            color: restricted ? '#1e3a8a' : '#a16207',
            fontSize: 11,
            fontWeight: 600,
          },
          detail,
        })
        continue
      }

      const value = reading.value
      maxValid = Math.max(maxValid, value)
      const valueText = `${formatExact(value, def, reading.scaled)} ${reading.unit}`
      const labelText = `${valueText} · ${delta.text}`
      const detail: BarPointDetail = {
        name: item.name,
        color,
        metricLabel: def.label,
        unit,
        valueText,
        deltaText: delta.text,
        deltaTitle: delta.title,
        baselineName: baseline.name,
        baselineText,
        note: delta.kind === 'na' ? delta.title : '',
        status: 'ok',
      }
      itemsData.push({
        value,
        itemStyle: { color, borderRadius: [0, 4, 4, 0] },
        label: {
          show: true,
          position: 'right',
          distance: 6,
          formatter: labelText,
          color: '#0b2545',
          fontSize: 11,
          fontWeight: 600,
        },
        detail,
      })
    }

    const xMax = maxValid > 0 ? maxValid * 1.02 : 1
    titles.push({
      text: `${def.label}（${unit}）`,
      left: 10,
      top: titleTop,
      textStyle: { fontSize: 12.5, fontWeight: 700, color: '#0b2545' },
    })
    grids.push({
      left: 132,
      right: 146,
      top: gridTop,
      height: selectedItems.length * rowH,
      containLabel: false,
      borderWidth: 0,
    })
    yAxes.push({
      type: 'category',
      gridIndex: idx,
      inverse: true,
      data: selectedItems.map((it) => it.name),
      axisLabel: {
        color: '#243140',
        fontSize: 11,
        width: 112,
        overflow: 'truncate',
        interval: 0,
      },
      axisTick: { show: false },
      axisLine: { lineStyle: { color: '#d6dee8' } },
      splitLine: { show: false },
    })
    xAxes.push({
      type: 'value',
      gridIndex: idx,
      min: 0,
      max: xMax,
      splitNumber: 3,
      axisLabel: {
        color: '#6b7785',
        fontSize: 10,
        formatter: (value: number) => formatAxisNumber(value),
      },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: '#edf1f5' } },
    })
    series.push({
      name: def.label,
      type: 'bar',
      xAxisIndex: idx,
      yAxisIndex: idx,
      gridIndex: idx,
      barWidth: 15,
      data: itemsData,
      emphasis: { focus: 'none' },
    })
  })

  const option = {
    animationDuration: 420,
    tooltip: { ...TOOLTIP_BASE, formatter: (params: unknown) => barTooltipFormatter(params) },
    title: titles,
    grid: grids,
    xAxis: xAxes,
    yAxis: yAxes,
    series,
  } as unknown as EChartsOption

  return { option, height }
}

function buildRadarOption(radar: RadarBuildResult): EChartsOption {
  const option = {
    animationDuration: 420,
    color: radar.entries.map((e) => e.color),
    tooltip: { ...TOOLTIP_BASE, formatter: (params: unknown) => radarTooltipFormatter(params) },
    legend: {
      bottom: 0,
      type: 'scroll',
      itemWidth: 12,
      itemHeight: 8,
      itemGap: 14,
      textStyle: { color: '#334155', fontSize: 11 },
      pageTextStyle: { color: '#334155' },
      pageIconColor: '#1f5fbf',
      pageIconInactiveColor: '#b6c2d1',
      data: radar.entries.map((e) => e.name),
    },
    radar: {
      indicator: RADAR_AXES.map((axis) => ({ name: axis.label, max: radar.axisMax })),
      center: ['50%', '48%'],
      radius: '62%',
      splitNumber: 4,
      shape: 'polygon',
      axisName: { color: '#0b2545', fontSize: 12, fontWeight: 600 },
      axisNameGap: 14,
      axisLine: { lineStyle: { color: '#d7e0ea' } },
      splitLine: { lineStyle: { color: '#d7e0ea' } },
      splitArea: { areaStyle: { color: ['#ffffff', '#f7fafd'] } },
    },
    series: [
      {
        type: 'radar',
        symbol: 'circle',
        symbolSize: 4,
        lineStyle: { width: 2 },
        emphasis: { lineStyle: { width: 3 }, areaStyle: { opacity: 0.12 } },
        data: radar.entries.map((entry) => ({
          name: entry.name,
          value: entry.value,
          itemStyle: { color: entry.color },
          lineStyle: { color: entry.color, width: 2 },
          areaStyle: { color: entry.color, opacity: 0.055 },
          detail: entry.detail,
        })),
      },
    ],
  } as unknown as EChartsOption
  return option
}

/* ------------------------------ 安全壳等比例绘制 ------------------------------ */

type ShellKind = 'double' | 'steel' | 'single' | 'unknown'

function shellKindOf(text: string): ShellKind {
  if (/双/.test(text)) return 'double'
  if (/钢/.test(text)) return 'steel'
  if (/单/.test(text)) return 'single'
  return 'unknown'
}

function capsulePath(cx: number, baseY: number, r: number, topY: number): string {
  const shoulder = Math.min(baseY - 1, topY + r)
  return `M ${cx - r} ${baseY} L ${cx - r} ${shoulder} A ${r} ${r} 0 0 1 ${cx + r} ${shoulder} L ${cx + r} ${baseY} Z`
}

function shellScaleModel(items: ReactorBenchmarkItem[]): {
  maxD: number
  maxH: number
  scale: number
} {
  let maxD = 0
  let maxH = 0
  for (const item of items) {
    const d = typeof item.containmentDiameterM === 'number' ? item.containmentDiameterM : 0
    const h = typeof item.containmentHeightM === 'number' ? item.containmentHeightM : 0
    if (d > maxD) maxD = d
    if (h > maxH) maxH = h
  }
  if (maxD <= 0) maxD = 40
  if (maxH <= 0) maxH = 50
  const availW = SHELL_VB_W - SHELL_PAD_LEFT - SHELL_PAD_RIGHT
  const availH = SHELL_VB_H - SHELL_PAD_TOP - SHELL_PAD_BOTTOM
  const scale = Math.min(availW / maxD, availH / maxH)
  return { maxD, maxH, scale }
}

function PumpGlyph({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r="6.4" fill={color} stroke="#ffffff" strokeWidth="1" />
      <circle r="3.5" fill="#ffffff" opacity="0.92" />
      <path
        d="M 0 -3.2 L 0 3.2 M -2.8 -1.6 L 2.8 1.6 M -2.8 1.6 L 2.8 -1.6"
        stroke={color}
        strokeWidth="1.1"
        strokeLinecap="round"
        fill="none"
      />
    </g>
  )
}

function restrictedGroupsText(item: ReactorBenchmarkItem): string {
  if (!item.restrictedGroups || item.restrictedGroups.length === 0) return ''
  return item.restrictedGroups
    .map((g) => REACTOR_BENCHMARK_GROUPS.find((group) => group.id === g)?.shortLabel || g)
    .join('/')
}

function ShellCard({
  item,
  color,
  scale,
  onHover,
  onLeave,
}: {
  item: ReactorBenchmarkItem
  color: string
  scale: number
  onHover: (ev: { clientX: number; clientY: number }, item: ReactorBenchmarkItem) => void
  onLeave: () => void
}) {
  const typeReading = readContainmentType(item)
  const kind: ShellKind =
    typeReading.restricted || typeReading.missing ? 'unknown' : shellKindOf(typeReading.text)
  const diameterDef = DEF_BY_KEY.containmentDiameterM
  const heightDef = DEF_BY_KEY.containmentHeightM
  const powerDef = DEF_BY_KEY.ratedPowerMw
  const pumpDef = DEF_BY_KEY.mainPumpCount
  const diameterReading = readMetric(item, diameterDef, 'total')
  const heightReading = readMetric(item, heightDef, 'total')
  const powerReading = readMetric(item, powerDef, 'total')
  const pumpReading = readMetric(item, pumpDef, 'total')

  const canDraw =
    !diameterReading.restricted &&
    !heightReading.restricted &&
    !diameterReading.missing &&
    !heightReading.missing &&
    diameterReading.value != null &&
    heightReading.value != null &&
    diameterReading.value > 0 &&
    heightReading.value > 0

  const cx = SHELL_PAD_LEFT + (SHELL_VB_W - SHELL_PAD_LEFT - SHELL_PAD_RIGHT) / 2
  const groundY = SHELL_VB_H - SHELL_PAD_BOTTOM
  const d = diameterReading.value ?? 0
  const h = heightReading.value ?? 0
  const r = canDraw ? (d * scale) / 2 : 0
  const topY = canDraw ? groundY - h * scale : groundY
  const xDimLine = Math.min(cx + r + 13, SHELL_VB_W - 78)

  const pumpCount =
    pumpReading.restricted || pumpReading.missing || pumpReading.value == null
      ? null
      : Math.max(0, Math.round(pumpReading.value))
  const pumpPositions: Array<{ x: number; y: number }> = []
  if (pumpCount != null) {
    const total = Math.min(pumpCount, 16)
    for (let i = 0; i < total; i++) {
      const row = Math.floor(i / 4)
      const colCount = Math.min(4, total - row * 4)
      const col = i - row * 4
      const spacing = 16
      pumpPositions.push({
        x: cx - ((colCount - 1) * spacing) / 2 + col * spacing,
        y: groundY - 13 - row * 16,
      })
    }
  }

  const pumpSummary = pumpReading.restricted
    ? '主泵 仅登录内部可见'
    : pumpReading.missing || pumpCount == null
      ? '主泵 待补'
      : `主泵 × ${pumpCount} 台`
  const powerText = powerReading.restricted
    ? '仅登录内部可见'
    : powerReading.missing || powerReading.value == null
      ? '待补'
      : `${formatExact(powerReading.value, powerDef, false)} MW`
  const restricted = restrictedGroupsText(item)

  const innerR = Math.max(4, r - Math.max(4.2, r * 0.085))
  const innerTopY = topY + (r - innerR) + 2.2

  return (
    <div
      className="rb-shell-card"
      style={{ borderTopColor: color }}
      onMouseMove={(e) => onHover(e, item)}
      onMouseLeave={onLeave}
    >
      <div className="rb-shell-card-head">
        <div className="rb-shell-name">
          <span className="rb-dot" style={{ background: color }} />
          <strong>{item.name}</strong>
        </div>
        <span className={`rb-shell-type kind-${kind}`}>
          {typeReading.restricted
            ? '安全壳类型仅登录内部可见'
            : typeReading.missing
              ? '安全壳类型待补'
              : typeReading.text}
        </span>
      </div>
      <div className="rb-shell-svg-wrap">
        <svg
          viewBox={`0 0 ${SHELL_VB_W} ${SHELL_VB_H}`}
          className="rb-shell-svg"
          role="img"
          aria-label={`${item.name} 安全壳等比例轮廓与主泵配置`}
        >
          <line
            x1="14"
            y1={groundY}
            x2={SHELL_VB_W - 12}
            y2={groundY}
            stroke="#b8c4d2"
            strokeWidth="1"
          />
          {canDraw ? (
            <>
              {kind === 'double' && (
                <>
                  <path
                    d={capsulePath(cx, groundY, r, topY)}
                    fill="#e6ebf0"
                    stroke="#243b53"
                    strokeWidth="1.6"
                  />
                  <path
                    d={capsulePath(cx, groundY - 1.6, innerR, innerTopY)}
                    fill="#f8fbfe"
                    stroke="#1f5fbf"
                    strokeWidth="1.1"
                  />
                </>
              )}
              {kind === 'steel' && (
                <>
                  <path
                    d={capsulePath(cx, groundY, r, topY)}
                    fill="#dbeafe"
                    stroke="#1d4ed8"
                    strokeWidth="1.6"
                  />
                  <path
                    d={capsulePath(cx, groundY - 3, Math.max(3, r - 4.5), topY + 4.5)}
                    fill="none"
                    stroke="#3b82f6"
                    strokeWidth="0.9"
                    strokeDasharray="4 3"
                  />
                </>
              )}
              {kind === 'single' && (
                <>
                  <path
                    d={capsulePath(cx, groundY, r, topY)}
                    fill="#ebe7dd"
                    stroke="#4b5563"
                    strokeWidth="1.5"
                  />
                  <path
                    d={capsulePath(cx, groundY - 2.5, Math.max(3, r - 5), topY + 5)}
                    fill="none"
                    stroke="#8a7f6b"
                    strokeWidth="0.9"
                    strokeDasharray="4 3"
                  />
                </>
              )}
              {kind === 'unknown' && (
                <path
                  d={capsulePath(cx, groundY, r, topY)}
                  fill="#f1f5f9"
                  stroke="#64748b"
                  strokeWidth="1.4"
                  strokeDasharray="6 4"
                />
              )}

              {/* 高度标注 */}
              <line x1={xDimLine} y1={topY} x2={xDimLine} y2={groundY} stroke="#64748b" strokeWidth="1" />
              <line x1={xDimLine - 4} y1={topY} x2={xDimLine + 4} y2={topY} stroke="#64748b" strokeWidth="1" />
              <line x1={xDimLine - 4} y1={groundY} x2={xDimLine + 4} y2={groundY} stroke="#64748b" strokeWidth="1" />
              <text
                x={xDimLine + 6}
                y={(topY + groundY) / 2}
                fontSize="12"
                fontWeight="700"
                fill="#0b2545"
                dominantBaseline="middle"
              >
                H {formatPhysical(h)} m
              </text>

              {/* 直径标注 */}
              <line x1={cx - r} y1={groundY + 15} x2={cx + r} y2={groundY + 15} stroke="#64748b" strokeWidth="1" />
              <line x1={cx - r} y1={groundY + 10} x2={cx - r} y2={groundY + 20} stroke="#64748b" strokeWidth="1" />
              <line x1={cx + r} y1={groundY + 10} x2={cx + r} y2={groundY + 20} stroke="#64748b" strokeWidth="1" />
              <text
                x={cx}
                y={groundY + 34}
                fontSize="12"
                fontWeight="700"
                fill="#0b2545"
                textAnchor="middle"
              >
                Ø {formatPhysical(d)} m
              </text>

              {/* 主泵图标（按台数渲染） */}
              {pumpPositions.map((pos, idx) => (
                <PumpGlyph key={idx} x={pos.x} y={pos.y} color={color} />
              ))}
            </>
          ) : (
            <>
              <rect
                x="42"
                y="54"
                width={SHELL_VB_W - 84}
                height={groundY - 54 - 10}
                rx="14"
                fill="#f8fafc"
                stroke="#b6c2d1"
                strokeWidth="1.4"
                strokeDasharray="6 5"
              />
              <text x={SHELL_VB_W / 2} y={groundY / 2 - 6} fontSize="18" fontWeight="700" fill="#0b2545" textAnchor="middle">
                {diameterReading.restricted || heightReading.restricted ? '仅登录内部可见' : '待补'}
              </text>
              <text x={SHELL_VB_W / 2} y={groundY / 2 + 18} fontSize="11.5" fill="#64748b" textAnchor="middle">
                缺少安全壳直径或高度，无法等比例绘制
              </text>
            </>
          )}

          <text x="14" y="20" fontSize="11.5" fontWeight="700" fill="#0b2545">
            {pumpSummary}
          </text>
        </svg>
      </div>
      <div className="rb-shell-foot">
        <span>
          额定电功率：<strong>{powerText}</strong>
        </span>
        <span className="rb-shell-badge">
          {visibilityLabel(item.visibility) === '内部'
            ? '内部堆型（仅登录可见）'
            : restricted
              ? `受限模块：${restricted}`
              : '公开'}
        </span>
      </div>
    </div>
  )
}

/* ------------------------------ 导出当前对标表为 .xlsx ------------------------------ */

function exportBenchmarkWorkbook(
  selectedItems: ReactorBenchmarkItem[],
  baseline: ReactorBenchmarkItem,
  basis: BasisMode,
  catalog: ReactorBenchmarkResponse['catalog'] | undefined,
  viewer: ReactorBenchmarkResponse['viewer'] | undefined,
): string {
  const sheet1: Array<Array<string | number>> = [
    ['指标分组', '指标', '单位', ...selectedItems.map((it) => it.name)],
  ]
  const sheet2: Array<Array<string | number>> = [
    ['指标分组', '指标', '单位', ...selectedItems.map((it) => it.name)],
  ]

  for (const group of REACTOR_BENCHMARK_GROUPS) {
    const defs = REACTOR_BENCHMARK_COLUMN_DEFS.filter((def) => def.group === group.id)
    for (const def of defs) {
      if (def.kind === 'text') {
        const row: Array<string | number> = [group.label, def.label, def.unit]
        for (const item of selectedItems) {
          if (item.restrictedGroups?.includes('basic')) row.push('仅登录内部可见')
          else {
            const text = String(item[def.key] ?? '').trim()
            row.push(text || '待补')
          }
        }
        sheet1.push(row)
        continue
      }
      if (def.kind !== 'number' && def.kind !== 'integer') continue
      const unit = basis === 'intensity' && def.scaleWithPower ? `${def.unit}/GW` : def.unit
      const baseReading = readMetric(baseline, def, basis)
      const row1: Array<string | number> = [group.label, def.label, unit]
      const row2: Array<string | number> = [group.label, def.label, unit]
      for (const item of selectedItems) {
        const reading = readMetric(item, def, basis)
        const isBaseline = item.id === baseline.id
        const delta = deltaFor(isBaseline, reading, baseReading, baseline.name)
        if (reading.restricted) {
          row1.push('仅登录内部可见')
          row2.push('仅登录内部可见')
        } else if (reading.missing || reading.value == null) {
          row1.push('待补')
          row2.push('待补')
        } else {
          row1.push(reading.scaled ? Number(reading.value.toFixed(4)) : reading.value)
          row2.push(delta.text)
        }
      }
      sheet1.push(row1)
      sheet2.push(row2)
    }
  }

  const sheet3: Array<Array<string | number>> = [
    ['堆型编号', '堆型名称', '可见级别', '仅登录内部可见模块', '备注', '口径说明'],
  ]
  for (const item of selectedItems) {
    const restricted = restrictedGroupsText(item)
    sheet3.push([
      item.id,
      item.name,
      visibilityLabel(item.visibility),
      restricted || '—',
      item.remark || '—',
      item.basisNote || '—',
    ])
  }

  const now = new Date()
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`
  const sheet4: Array<Array<string | number>> = [
    ['项目', '内容'],
    ['数据性质', catalog?.isExample === false ? '已发布批次数据（非示例）' : '示例数据，非生产数据'],
    ['对标口径', BASIS_LABEL[basis]],
    ['基准堆型', baseline.name],
    [
      '口径说明',
      basis === 'total'
        ? '单台总量：直接采用各堆型单台机组核岛范围实物工程量原始示例值。'
        : '单位装机强度：对随额定功率折算的工程量指标按「原始值 ÷（额定电功率 MW ÷ 1000）」换算为每 GW 工程量；额定电功率、安全壳直径/高度、主泵数量与安全壳类型不折算。缺失额定电功率时相关指标显示「待补」。',
    ],
    ['缺失项处理', '缺失项统一标注「待补」，不得以 0 代替；仅登录内部可见项游客视角标注「仅登录内部可见」。'],
    ['查看身份', viewer?.loggedIn ? `已登录（角色：${viewer.role || '—'}）` : '未登录游客（后端已过滤受控数据）'],
    ['数据批次', catalog?.batch || '—'],
    ['数据日', catalog?.dataAsOf || '—'],
    ['来源', catalog?.source || '—'],
    ['导出时间', now.toLocaleString('zh-CN', { hour12: false })],
    ['说明', '本工作簿含 4 个工作表：明细对标表（当前口径数值）、相对基准增减、备注与口径、导出说明。仅用于对标演示。'],
  ]

  const wb = XLSX.utils.book_new()
  const ws1 = XLSX.utils.aoa_to_sheet(sheet1)
  ws1['!cols'] = [{ wch: 14 }, { wch: 22 }, { wch: 10 }, ...selectedItems.map(() => ({ wch: 20 }))]
  const ws2 = XLSX.utils.aoa_to_sheet(sheet2)
  ws2['!cols'] = [{ wch: 14 }, { wch: 22 }, { wch: 10 }, ...selectedItems.map(() => ({ wch: 18 }))]
  const ws3 = XLSX.utils.aoa_to_sheet(sheet3)
  ws3['!cols'] = [{ wch: 16 }, { wch: 22 }, { wch: 10 }, { wch: 18 }, { wch: 42 }, { wch: 56 }]
  const ws4 = XLSX.utils.aoa_to_sheet(sheet4)
  ws4['!cols'] = [{ wch: 16 }, { wch: 90 }]
  XLSX.utils.book_append_sheet(wb, ws1, '明细对标表')
  XLSX.utils.book_append_sheet(wb, ws2, '相对基准增减')
  XLSX.utils.book_append_sheet(wb, ws3, '备注与口径')
  XLSX.utils.book_append_sheet(wb, ws4, '导出说明')
  const safeBase = baseline.name.replace(/[\\/:*?"<>|\s]+/g, '-')
  const filename = `堆型工程量对标_${basis === 'total' ? '单台总量' : '单位装机强度'}_基准-${safeBase}_${stamp}.xlsx`
  XLSX.writeFile(wb, filename)
  return filename
}

/* ============================================================================
 * 前台页面组件
 * ========================================================================== */

export function ReactorBenchmarkPage({
  user,
  onLogin,
}: {
  user: SessionUser | null
  onLogin?: () => void
}) {
  const [data, setData] = useState<ReactorBenchmarkResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadSeq, setReloadSeq] = useState(0)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [baselineId, setBaselineId] = useState('')
  const [basis, setBasis] = useState<BasisMode>('total')
  const [view, setView] = useState<ViewMode>('charts')
  const [profession, setProfession] = useState<ProfessionKey>('civil')
  const [shellTip, setShellTip] = useState<{
    x: number
    y: number
    title: string
    rows: Array<[string, string]>
    note?: string
  } | null>(null)
  const [exportNote, setExportNote] = useState('')
  const initializedRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    client
      .reactorBenchmark()
      .then((res) => {
        if (cancelled) return
        setData(res)
        const idSet = new Set(res.items.map((it) => it.id))
        const keep = initializedRef.current
        setSelectedIds((prev) => {
          if (keep) {
            const kept = prev.filter((id) => idSet.has(id))
            if (kept.length > 0) return kept
          }
          const defaults = (res.defaults?.selectedIds || []).filter((id) => idSet.has(id))
          if (defaults.length > 0) return defaults
          return res.items.slice(0, 5).map((it) => it.id)
        })
        setBaselineId((prev) => {
          if (keep && prev && idSet.has(prev)) return prev
          if (res.defaults?.baselineId && idSet.has(res.defaults.baselineId)) {
            return res.defaults.baselineId
          }
          return res.items[0]?.id || ''
        })
        initializedRef.current = true
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message || '加载堆型对标数据失败')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [user?.id, reloadSeq])

  const items = data?.items ?? []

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
    items.forEach((it, idx) => map.set(it.id, PALETTE[idx % PALETTE.length]))
    return map
  }, [items])

  const shellModel = useMemo(() => shellScaleModel(selectedItems), [selectedItems])

  const radar = useMemo(
    () =>
      baselineItem && selectedItems.length > 0
        ? buildRadar(selectedItems, baselineItem, colorMap, basis)
        : null,
    [selectedItems, baselineItem, colorMap, basis],
  )
  const radarOption = useMemo(() => (radar ? buildRadarOption(radar) : null), [radar])

  const barChart = useMemo(
    () =>
      baselineItem && selectedItems.length > 0
        ? buildBarChart(selectedItems, baselineItem, profession, colorMap, basis)
        : null,
    [selectedItems, baselineItem, profession, colorMap, basis],
  )

  const toggleItem = (id: string) => {
    const exists = selectedIds.includes(id)
    const next = exists ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]
    setSelectedIds(next)
    setExportNote('')
    if (exists && (id === effectiveBaselineId || !next.includes(baselineId))) {
      const defaultBase = data?.defaults?.baselineId || ''
      const fallback = next.find((x) => x === defaultBase) || next[0] || ''
      setBaselineId(fallback)
    }
  }

  const selectAll = () => {
    setSelectedIds(items.map((it) => it.id))
    setExportNote('')
  }

  const resetDefault = () => {
    const idSet = new Set(items.map((it) => it.id))
    const defaults = (data?.defaults?.selectedIds || []).filter((id) => idSet.has(id))
    const next = defaults.length > 0 ? defaults : items.slice(0, 5).map((it) => it.id)
    setSelectedIds(next)
    const defaultBase = data?.defaults?.baselineId || ''
    setBaselineId(defaultBase && next.includes(defaultBase) ? defaultBase : next[0] || '')
    setExportNote('')
  }

  const showShellTip = (
    ev: { clientX: number; clientY: number },
    item: ReactorBenchmarkItem,
  ) => {
    const typeReading = readContainmentType(item)
    const diameterReading = readMetric(item, DEF_BY_KEY.containmentDiameterM, 'total')
    const heightReading = readMetric(item, DEF_BY_KEY.containmentHeightM, 'total')
    const powerReading = readMetric(item, DEF_BY_KEY.ratedPowerMw, 'total')
    const pumpReading = readMetric(item, DEF_BY_KEY.mainPumpCount, 'total')
    const fmtDim = (r: MetricReading) =>
      r.restricted
        ? '仅登录内部可见'
        : r.missing || r.value == null
          ? '待补'
          : `${formatPhysical(r.value)} m`
    const dimText =
      diameterReading.restricted || heightReading.restricted
        ? diameterReading.restricted && heightReading.restricted
          ? '仅登录内部可见'
          : `${fmtDim(diameterReading)} × ${fmtDim(heightReading)}`
        : diameterReading.missing || heightReading.missing
          ? `${fmtDim(diameterReading)} × ${fmtDim(heightReading)}`
          : `${fmtDim(diameterReading)} × ${fmtDim(heightReading)}`
    const restricted = restrictedGroupsText(item)
    const rows: Array<[string, string]> = [
      [
        '安全壳类型',
        typeReading.restricted ? '仅登录内部可见' : typeReading.missing ? '待补' : typeReading.text,
      ],
      ['直径 × 高度', dimText],
      [
        '额定电功率',
        powerReading.restricted
          ? '仅登录内部可见'
          : powerReading.missing || powerReading.value == null
            ? '待补'
            : `${formatExact(powerReading.value, DEF_BY_KEY.ratedPowerMw, false)} MW`,
      ],
      [
        '主泵配置',
        pumpReading.restricted
          ? '仅登录内部可见'
          : pumpReading.missing || pumpReading.value == null
            ? '待补'
            : `${pumpReading.value} 台`,
      ],
      [
        '可见级别',
        visibilityLabel(item.visibility) === '内部'
          ? '内部（仅登录可见）'
          : restricted
            ? `受限模块：${restricted}`
            : '公开',
      ],
    ]
    const note = item.remark ? `备注：${item.remark}` : undefined
    const w = 300
    const h = 48 + rows.length * 22 + (note ? 46 : 0)
    let x = ev.clientX + 16
    let y = ev.clientY + 16
    if (x + w > window.innerWidth - 10) x = ev.clientX - w - 16
    if (y + h > window.innerHeight - 10) y = ev.clientY - h - 16
    x = Math.max(10, x)
    y = Math.max(10, y)
    setShellTip({ x, y, title: item.name, rows, note })
  }

  const handleExport = () => {
    if (!baselineItem || selectedItems.length === 0) return
    setExportNote('')
    try {
      const filename = exportBenchmarkWorkbook(
        selectedItems,
        baselineItem,
        basis,
        data?.catalog,
        data?.viewer,
      )
      setExportNote(
        `已导出 ${filename}（含明细对标表、相对基准增减、备注与口径、导出说明 4 个工作表）`,
      )
    } catch (e) {
      setExportNote(`导出失败：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const catalog = data?.catalog
  const viewerLoggedIn = Boolean(data?.viewer?.loggedIn)
  const hiddenCount = data?.hiddenInternalCount ?? 0
  const viewerRestrictedSelected = selectedItems.filter(
    (it) => (it.restrictedGroups?.length || 0) > 0,
  ).length

  return (
    <section className="module workspace-module rb-root" id="reactor-benchmark">
      <div className="module-head">
        <div>
          <p className="module-kicker">REACTOR BENCHMARK · 三代核电堆型对标</p>
          <h2>堆型工程量对标</h2>
          <p className="module-desc">
            各三代核电堆型土建、安装、调试实物工程量可视化对标：安全壳等比例轮廓与主设备配置、五大核心工程量归一化雷达图、分专业横向对标条形图与分组明细对标表。
          </p>
        </div>
        <div className="module-head-side module-head-side-row">
          <ExampleBanner text={data?.exampleBanner || '示例数据，非生产数据'} />
          {catalog && (
            <span className="rb-meta-pill">
              批次 <b>{catalog.batch || '待接入'}</b> · 数据日 <b>{catalog.dataAsOf || '待接入'}</b>
            </span>
          )}
        </div>
      </div>

      <div className="rb-example-bar" role="note">
        <span className="rb-example-badge">示例数据，非生产数据</span>
        <span>
          以下堆型工程量均为脱敏演示数据，不代表真实工程造价或工程口径；缺失项统一展示为「待补」，不以 0 代替。
        </span>
      </div>

      {loading && !data && <p className="rb-state">正在读取堆型对标数据…</p>}

      {error && !data && (
        <div className="rb-state rb-state-error">
          <p>读取失败：{error}</p>
          <button type="button" className="btn btn-outline" onClick={() => setReloadSeq((n) => n + 1)}>
            重新加载
          </button>
        </div>
      )}

      {data && (
        <>
          <div className="rb-notice-row">
            <span className={`rb-viewer-chip ${viewerLoggedIn ? 'is-in' : 'is-guest'}`}>
              {viewerLoggedIn ? `已登录 · ${data.viewer.role || '内部用户'}` : '未登录游客视角'}
            </span>
            <span className="rb-notice-text">{data.visibilityNotice}</span>
            {hiddenCount > 0 && (
              <span className="rb-hidden-chip">已有 {hiddenCount} 种仅登录内部可见的堆型由后端直接过滤</span>
            )}
            {!viewerLoggedIn && viewerRestrictedSelected > 0 && (
              <span className="rb-hidden-chip">所选堆型中有 {viewerRestrictedSelected} 种含受限模块</span>
            )}
            {!viewerLoggedIn && onLogin && (
              <button type="button" className="rb-login-link" onClick={onLogin}>
                登录查看内部数据 →
              </button>
            )}
          </div>

          {items.length === 0 ? (
            <div className="rb-empty">
              <strong>当前暂无已发布的堆型对标数据</strong>
              <p>
                请由具备目录维护权限的管理员在「管理后台 → 堆型对标」中新增、导入并发布批次后查看。
              </p>
            </div>
          ) : (
            <>
              {/* 控制栏 */}
              <div className="rb-control-card">
                <div className="rb-control-row">
                  <div className="rb-control-label">
                    <span className="rb-step-dot">1</span>
                    对标堆型
                    <small>
                      已选 {selectedItems.length} / {items.length}
                    </small>
                  </div>
                  <div className="rb-chips" role="group" aria-label="选择对标堆型">
                    {items.map((item) => {
                      const active = selectedIds.includes(item.id)
                      const color = colorMap.get(item.id) || PALETTE[0]
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`rb-chip ${active ? 'is-active' : ''}`}
                          aria-pressed={active}
                          onClick={() => toggleItem(item.id)}
                          title={item.name}
                        >
                          <span
                            className="rb-chip-check"
                            style={
                              active
                                ? { background: color, borderColor: color }
                                : { borderColor: color }
                            }
                          >
                            {active ? '✓' : ''}
                          </span>
                          <span>{item.name}</span>
                          {item.visibility === 'internal' && <span className="rb-chip-lock">内部</span>}
                          {(item.restrictedGroups?.length || 0) > 0 && (
                            <span className="rb-chip-lock">受限</span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                  <div className="rb-chip-actions">
                    <button type="button" className="btn btn-outline btn-sm" onClick={selectAll}>
                      全选
                    </button>
                    <button type="button" className="btn btn-outline btn-sm" onClick={resetDefault}>
                      恢复默认
                    </button>
                  </div>
                </div>

                <div className="rb-control-grid">
                  <label className="rb-field">
                    <span>基准堆型</span>
                    <select
                      aria-label="基准堆型"
                      value={effectiveBaselineId}
                      disabled={selectedItems.length === 0}
                      onChange={(e) => {
                        setBaselineId(e.target.value)
                        setExportNote('')
                      }}
                    >
                      {selectedItems.length === 0 && <option value="">请先选择堆型</option>}
                      {selectedItems.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="rb-field">
                    <span>对标口径</span>
                    <div className="rb-seg" role="group" aria-label="对标口径切换">
                      <button
                        type="button"
                        className={basis === 'total' ? 'is-active' : ''}
                        aria-pressed={basis === 'total'}
                        onClick={() => {
                          setBasis('total')
                          setExportNote('')
                        }}
                      >
                        单台总量
                      </button>
                      <button
                        type="button"
                        className={basis === 'intensity' ? 'is-active' : ''}
                        aria-pressed={basis === 'intensity'}
                        onClick={() => {
                          setBasis('intensity')
                          setExportNote('')
                        }}
                      >
                        单位装机强度（每 GW 工程量）
                      </button>
                    </div>
                  </div>

                  <div className="rb-field">
                    <span>视图</span>
                    <div className="rb-seg" role="group" aria-label="视图切换">
                      <button
                        type="button"
                        className={view === 'charts' ? 'is-active' : ''}
                        aria-pressed={view === 'charts'}
                        onClick={() => {
                          setView('charts')
                          setExportNote('')
                        }}
                      >
                        图形总览
                      </button>
                      <button
                        type="button"
                        className={view === 'table' ? 'is-active' : ''}
                        aria-pressed={view === 'table'}
                        onClick={() => {
                          setView('table')
                          setExportNote('')
                        }}
                      >
                        明细对标表
                      </button>
                    </div>
                  </div>

                  <div className="rb-field rb-field-export">
                    <span>导出</span>
                    <button
                      type="button"
                      className="btn btn-primary rb-export-btn"
                      disabled={selectedItems.length === 0 || !baselineItem}
                      onClick={handleExport}
                    >
                      导出当前对标表 .xlsx
                    </button>
                  </div>
                </div>

                <p className="rb-basis-note">
                  {basis === 'total'
                    ? '当前口径：单台总量，直接对比各堆型单台机组核岛范围实物工程量。'
                    : '当前口径：单位装机强度（每 GW 工程量），工程量指标按「原始值 ÷（额定电功率 MW ÷ 1000）」折算；额定电功率、安全壳直径/高度、主泵数量不折算，缺少额定电功率时相关指标显示「待补」。'}
                  {baselineItem && (
                    <>
                      {' '}
                      基准堆型：<b>{baselineItem.name}</b>，其余已选堆型自动计算相对基准增减 %。
                    </>
                  )}
                </p>
                {exportNote && (
                  <p className="rb-export-note" role="status">
                    {exportNote}
                  </p>
                )}
              </div>

              {selectedItems.length === 0 ? (
                <div className="rb-empty">
                  <strong>请至少勾选一个堆型</strong>
                  <p>在上方勾选需要对标的堆型，或点击「全选 / 恢复默认」快速开始。</p>
                  <button type="button" className="btn btn-primary" onClick={resetDefault}>
                    恢复默认选择
                  </button>
                </div>
              ) : view === 'charts' ? (
                <>
                  {/* 图 1：安全壳等比例轮廓与主设备配置图 */}
                  <div className="rb-chart-card">
                    <div className="rb-chart-head">
                      <div>
                        <h3>
                          <span className="rb-num">01</span>
                          安全壳等比例轮廓与主设备配置图
                        </h3>
                        <p>
                          按真实直径、高度与壳体类型绘制等比例矢量剖面；所有卡片共用同一比例尺（当前 1 m ≈{' '}
                          {shellModel.scale.toFixed(2)} px，最大直径 {formatPhysical(shellModel.maxD)} m
                          、最大高度 {formatPhysical(shellModel.maxH)} m）。泵图标按主泵台数渲染。
                        </p>
                      </div>
                      <span className="rb-chip-note">等比例矢量 · 悬浮查看配置详情</span>
                    </div>
                    <div className="rb-shell-grid">
                      {selectedItems.map((item) => (
                        <ShellCard
                          key={item.id}
                          item={item}
                          color={colorMap.get(item.id) || PALETTE[0]}
                          scale={shellModel.scale}
                          onHover={showShellTip}
                          onLeave={() => setShellTip(null)}
                        />
                      ))}
                    </div>
                  </div>

                  {/* 图 2：五大核心工程量归一化雷达图 */}
                  <div className="rb-chart-card">
                    <div className="rb-chart-head">
                      <div>
                        <h3>
                          <span className="rb-num">02</span>
                          五大核心工程量归一化雷达图
                        </h3>
                        <p>
                          五个核心轴：混凝土量、钢筋量、房间数、安装点数/焊口数（两项归一化后取均值）、调试试验数；按基准堆型归一化（基准 = 1.00×），当前口径：{BASIS_LABEL[basis]}。
                        </p>
                      </div>
                      <span className="rb-chip-note">基准：{baselineItem?.name}</span>
                    </div>
                    {radar && radarOption && (
                      <EChart option={radarOption} height={430} ariaLabel="五大核心工程量归一化雷达图" />
                    )}
                    {(radar?.placeholderNotes.length || 0) > 0 && (
                      <div className="rb-pending-box">
                        <strong>缺失与受限项处理说明：</strong>
                        雷达图中以下项无有效归一化数据，已按 <b>1.00× 基准占位</b>绘制以保持多边形闭合，
                        <u>不代表实际值</u>；请以明细对标表「待补 / 仅登录内部可见」为准。
                        <ul>
                          {radar?.placeholderNotes.map((note, idx) => (
                            <li key={idx}>{note}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {(radar?.partialNotes.length || 0) > 0 && (
                      <div className="rb-pending-box is-partial">
                        <strong>部分指标缺失说明：</strong>
                        <ul>
                          {radar?.partialNotes.map((note, idx) => (
                            <li key={idx}>{note}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {(radar?.placeholderNotes.length || 0) === 0 &&
                      (radar?.partialNotes.length || 0) === 0 && (
                        <p className="rb-chart-footnote">
                          五项核心指标均有效，无占位项；悬浮任意堆型多边形可查看各轴归一化倍数与实际值。
                        </p>
                      )}
                  </div>

                  {/* 图 3：分专业横向对标条形图 */}
                  <div className="rb-chart-card">
                    <div className="rb-chart-head">
                      <div>
                        <h3>
                          <span className="rb-num">03</span>
                          分专业横向对标条形图
                        </h3>
                        <p>
                          按土建 / 安装 / 调试切换专业指标；条形末端标注当前口径精确数值与相对基准增减 %，基准项标注「基准」，缺失项标注「待补」。
                        </p>
                      </div>
                      <div className="rb-prof-tabs" role="group" aria-label="专业切换">
                        {PROFESSIONS.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            className={profession === p.id ? 'is-active' : ''}
                            aria-pressed={profession === p.id}
                            title={p.hint}
                            onClick={() => setProfession(p.id)}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="rb-bar-legend" aria-label="堆型颜色图例">
                      {selectedItems.map((item) => (
                        <span key={item.id} className="rb-legend-item">
                          <i style={{ background: colorMap.get(item.id) || PALETTE[0] }} />
                          {item.name}
                        </span>
                      ))}
                    </div>
                    {barChart && (
                      <EChart
                        option={barChart.option}
                        height={barChart.height}
                        ariaLabel={`${PROFESSIONS.find((p) => p.id === profession)?.label || ''}分专业横向对标条形图`}
                      />
                    )}
                    <p className="rb-chart-footnote">
                      当前专业：{PROFESSIONS.find((p) => p.id === profession)?.label}（
                      {PROFESSIONS.find((p) => p.id === profession)?.hint}）；口径：{BASIS_LABEL[basis]}，基准：
                      {baselineItem?.name}。
                    </p>
                  </div>
                </>
              ) : (
                /* 明细对标表 */
                <div className="rb-chart-card rb-table-card">
                  <div className="rb-chart-head">
                    <div>
                      <h3>
                        <span className="rb-num">04</span>
                        明细对标表
                      </h3>
                      <p>
                        行 = 指标（按基本与安全壳、土建、安装、调试分组），列 = 所选堆型；单元格淡色数据条表示相对本行所选堆型最大值的比例，并标注相对基准（{baselineItem?.name}）增减 %。当前口径：
                        {BASIS_LABEL[basis]}。
                      </p>
                    </div>
                    <button type="button" className="btn btn-primary" onClick={handleExport}>
                      导出当前对标表 .xlsx
                    </button>
                  </div>
                  <div className="rb-table-scroll">
                    <table className="rb-table">
                      <thead>
                        <tr>
                          <th className="rb-th-metric" scope="col">
                            指标 / 单位
                          </th>
                          {selectedItems.map((item) => {
                            const isBaseline = item.id === baselineItem?.id
                            return (
                              <th key={item.id} scope="col" className={isBaseline ? 'is-baseline-col' : ''}>
                                <div className="rb-th-name">
                                  <span
                                    className="rb-dot"
                                    style={{ background: colorMap.get(item.id) || PALETTE[0] }}
                                  />
                                  <span>{item.name}</span>
                                  {isBaseline && <span className="rb-base-tag">基准</span>}
                                </div>
                                {(item.restrictedGroups?.length || 0) > 0 && (
                                  <span className="rb-th-sub">
                                    受限模块：{restrictedGroupsText(item)}
                                  </span>
                                )}
                                {item.visibility === 'internal' && (
                                  <span className="rb-th-sub">内部堆型（仅登录可见）</span>
                                )}
                              </th>
                            )
                          })}
                        </tr>
                      </thead>
                      {REACTOR_BENCHMARK_GROUPS.map((group) => {
                        const defs = REACTOR_BENCHMARK_COLUMN_DEFS.filter(
                          (def) => def.group === group.id,
                        )
                        return (
                          <tbody key={group.id}>
                            <tr className="rb-group-row">
                              <th colSpan={selectedItems.length + 1} scope="colgroup">
                                <span className="rb-group-code">{group.shortLabel}</span>
                                {group.label}
                              </th>
                            </tr>
                            {defs.map((def) => {
                              if (def.kind === 'text') {
                                return (
                                  <tr key={String(def.key)}>
                                    <th scope="row" className="rb-row-head">
                                      <span>{def.label}</span>
                                      <small>文本</small>
                                    </th>
                                    {selectedItems.map((item) => {
                                      const tr = readContainmentType(item)
                                      return (
                                        <td key={item.id} className="rb-text-cell">
                                          {tr.restricted ? (
                                            <span className="rb-pill rb-pill-restricted">仅登录内部可见</span>
                                          ) : tr.missing ? (
                                            <span className="rb-pill rb-pill-missing">待补</span>
                                          ) : (
                                            <span>{tr.text}</span>
                                          )}
                                        </td>
                                      )
                                    })}
                                  </tr>
                                )
                              }
                              if (def.kind !== 'number' && def.kind !== 'integer') return null
                              const baseReading = baselineItem
                                ? readMetric(baselineItem, def, basis)
                                : null
                              const unit =
                                basis === 'intensity' && def.scaleWithPower
                                  ? `${def.unit}/GW`
                                  : def.unit
                              const readings = selectedItems.map((item) =>
                                readMetric(item, def, basis),
                              )
                              const rowMax = readings.reduce(
                                (max, r) => (r.value != null && r.value > max ? r.value : max),
                                0,
                              )
                              return (
                                <tr key={String(def.key)}>
                                  <th scope="row" className="rb-row-head">
                                    <span>{def.label}</span>
                                    <small>{unit}</small>
                                  </th>
                                  {selectedItems.map((item, idx) => {
                                    const reading = readings[idx]
                                    const isBaseline = item.id === baselineItem?.id
                                    const color = colorMap.get(item.id) || PALETTE[0]
                                    const delta =
                                      baseReading != null
                                        ? deltaFor(isBaseline, reading, baseReading, baselineItem?.name || '')
                                        : null
                                    if (reading.restricted) {
                                      return (
                                        <td
                                          key={item.id}
                                          className={`rb-metric-cell is-restricted ${isBaseline ? 'is-baseline-col' : ''}`}
                                        >
                                          <span className="rb-pill rb-pill-restricted">仅登录内部可见</span>
                                          <div className="rb-cell-sub">
                                            <span className="rb-delta is-restricted" title={reading.note}>
                                              后端已过滤
                                            </span>
                                          </div>
                                        </td>
                                      )
                                    }
                                    if (reading.missing || reading.value == null) {
                                      return (
                                        <td
                                          key={item.id}
                                          className={`rb-metric-cell is-missing ${isBaseline ? 'is-baseline-col' : ''}`}
                                        >
                                          <span className="rb-pill rb-pill-missing">待补</span>
                                          <div className="rb-cell-sub">
                                            <span className="rb-delta is-missing" title={reading.note}>
                                              不以 0 代替
                                            </span>
                                          </div>
                                        </td>
                                      )
                                    }
                                    const pct =
                                      rowMax > 0 ? Math.max(0, Math.min(100, (reading.value / rowMax) * 100)) : 0
                                    const barBg =
                                      pct > 0
                                        ? `linear-gradient(90deg, ${hexToRgba(color, 0.2)} 0%, ${hexToRgba(color, 0.2)} ${pct}%, transparent ${pct}%)`
                                        : 'transparent'
                                    return (
                                      <td
                                        key={item.id}
                                        className={`rb-metric-cell ${isBaseline ? 'is-baseline-col' : ''}`}
                                        style={{ background: barBg }}
                                      >
                                        <div className="rb-cell-main">
                                          <strong>{formatExact(reading.value, def, reading.scaled)}</strong>
                                          <span className="rb-cell-unit">{reading.unit}</span>
                                        </div>
                                        <div className="rb-cell-sub">
                                          {delta && (
                                            <span
                                              className={`rb-delta ${deltaClass(delta)}`}
                                              title={delta.title}
                                            >
                                              {delta.kind === 'baseline'
                                                ? '基准'
                                                : delta.kind === 'delta'
                                                  ? `${delta.pct != null && delta.pct > 0 ? '▲ ' : delta.pct != null && delta.pct < 0 ? '▼ ' : ''}${delta.text}`
                                                  : delta.text}
                                            </span>
                                          )}
                                        </div>
                                      </td>
                                    )
                                  })}
                                </tr>
                              )
                            })}
                          </tbody>
                        )
                      })}
                    </table>
                  </div>
                  <p className="rb-chart-footnote">
                    数据条按每行所选堆型的最大值归一化；相对基准增减 % 按未四舍五入的当前口径数值计算后保留 1 位小数。基准值待补或为 0 时显示「—」，不计算增减。
                  </p>
                </div>
              )}

              {/* 备注与口径说明 */}
              <div className="rb-notes-section">
                <div className="rb-section-head">
                  <h3>备注与口径说明</h3>
                  <span>逐堆型展示数据备注、统计口径与可见性标记</span>
                </div>
                <div className="rb-notes-grid">
                  {selectedItems.map((item) => {
                    const restricted = restrictedGroupsText(item)
                    return (
                      <div
                        key={item.id}
                        className="rb-note-card"
                        style={{ borderLeftColor: colorMap.get(item.id) || PALETTE[0] }}
                      >
                        <div className="rb-note-head">
                          <strong>{item.name}</strong>
                          <div className="rb-note-tags">
                            <span className={`rb-mini-tag vis-${item.visibility}`}>
                              {visibilityLabel(item.visibility) === '内部' ? '内部（仅登录可见）' : '公开'}
                            </span>
                            {restricted && <span className="rb-mini-tag is-restricted">受限模块：{restricted}</span>}
                          </div>
                        </div>
                        <p>
                          <b>备注：</b>
                          {item.remark ? item.remark : <span className="rb-muted">未填写</span>}
                        </p>
                        <p>
                          <b>口径说明：</b>
                          {item.basisNote ? item.basisNote : <span className="rb-muted">未填写</span>}
                        </p>
                      </div>
                    )
                  })}
                </div>
              </div>
            </>
          )}
        </>
      )}

      {shellTip && (
        <div
          className="rb-float-tip"
          role="tooltip"
          style={{ left: shellTip.x, top: shellTip.y }}
        >
          <div className="rb-float-tip-title">{shellTip.title}</div>
          {shellTip.rows.map(([label, value]) => (
            <div key={label} className="rb-float-tip-row">
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
          {shellTip.note && <div className="rb-float-tip-note">{shellTip.note}</div>}
        </div>
      )}
    </section>
  )
}

