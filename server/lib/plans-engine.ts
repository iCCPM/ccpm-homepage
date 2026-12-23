/**
 * 发展规划引擎：
 * - 基于 global-nuclear-globe/data.csv 只读实绩，按年度汇总「开工 / 商运 / 退出 / 年末同时在建 / 年末净在运」
 * - 三组独立口径：global（全球）、china（countryCode=CN，含台湾地区）、cgn（中广核归属规则见 provenance）
 * - 凡 year <= 实绩截止年（CSV 最新 fetchDate）一律采用 CSV 实绩，自动覆盖后台预测重叠早年
 * - 全球口径不统计、不输出核准与核准待开工储备（相应字段恒为 null 且无 approvalHistory）
 * - 中国 / 中广核额外合并历史核准（后台维护）与预测新核准，递推年末核准待开工储备
 */
import { getGlobeCsvSnapshot, type GlobeCsvRow } from './globe-csv.js'
import type {
  DevelopmentPlanGroup,
  PlanApprovalRecord,
  PlanDataKind,
  PlanGroupProvenance,
  PlanMilestone,
  PlanYearCell,
} from '../../shared/types.js'

export type PlanScope = 'global' | 'china' | 'cgn'
export const PLAN_SCOPE_IDS: PlanScope[] = ['global', 'china', 'cgn']
export const PLAN_SCOPE_LABELS: Record<PlanScope, string> = {
  global: '全球',
  china: '中国',
  cgn: '中广核',
}

export function isPlanScope(v: unknown): v is PlanScope {
  return v === 'global' || v === 'china' || v === 'cgn'
}

/** 中广核公开归属规则（仅依据 data.csv 电站/运营商/业主名称，可核对、可复现） */
const CGN_NAME_PATTERN = /CGN|CHINA GENERAL NUCLEAR|DAYA BAY NUCLEAR POWER OPERATIONS/i
const CGN_SITE_NAMES = new Set([
  'YANGJIANG',
  'TAISHAN',
  'NINGDE',
  'HONGYANHE',
  'DAYA BAY',
  'LING AO',
  'LING AO II',
  'LUFENG',
  'TAIPINGLING',
  'CANGNAN SANAO',
  'SANAO',
])

function normalizeSiteName(raw: string): string {
  return raw.trim().toUpperCase().replace(/[’']/g, '')
}

export const CGN_RULE_TEXT =
  "countryCode === 'CN'，且运营商/业主/电站名称命中中广核主体（CGN、China General Nuclear、Daya Bay Nuclear Power Operations），" +
  "或电站属于中广核控股/运营站点（阳江 YANGJIANG、台山 TAISHAN、宁德 NINGDE、红沿河 HONGYANHE、大亚湾 DAYA BAY、岭澳 LING AO / LING AO II、陆丰 LUFENG、太平岭 TAIPINGLING、苍南三澳 CANGNAN SANAO / San'ao）；" +
  '不含台湾地区机组及 CNNC、SPIC、Huaneng 等其他主体。'

export function isCgnRow(
  row: Pick<GlobeCsvRow, 'countryCode' | 'siteName' | 'operatorName' | 'ownerName'>,
): boolean {
  if (row.countryCode !== 'CN') return false
  const haystack = `${row.operatorName} ${row.ownerName} ${row.siteName}`
  if (CGN_NAME_PATTERN.test(haystack)) return true
  const site = normalizeSiteName(row.siteName)
  return CGN_SITE_NAMES.has(site) || site === 'SAN\'AO'
}

export function rowInScope(row: GlobeCsvRow, scope: PlanScope): boolean {
  if (scope === 'global') return true
  if (scope === 'china') return row.countryCode === 'CN'
  return isCgnRow(row)
}

interface StoredPlanYear {
  year: number
  approvedCount: number | null
  approvedGw: number | null
  startCount: number | null
  startGw: number | null
  commissionCount: number | null
  commissionGw: number | null
  missingReason: string | null
}

export interface StoredPlanGroup {
  id: PlanScope
  label: string
  years: StoredPlanYear[]
  approvalHistory?: PlanApprovalRecord[]
}

export interface PlansPayload {
  years: number[]
  timezone: string
  defaultRule: string
  defaultWindow: 'bridge10'
  defaultYears: number[]
  cutoffYear: number
  actualCutoffYear: number
  actualAsOf: string
  groups: DevelopmentPlanGroup[]
  source: null
  sourceNote: string
  rules: Record<string, string>
  rulesByScope: Record<PlanScope, Record<string, string>>
  windows: {
    future5: number[]
    bridge10: number[]
    fullByScope: Record<PlanScope, number[]>
    full: number[]
  }
  firstYearByScope: Record<PlanScope, number>
  lastYearByScope: Record<PlanScope, number>
  firstYear: number
  lastYear: number
  milestones: Record<PlanScope, PlanMilestone[]>
  dataAsOf: string
  snapshotBatch: string
  exampleBanner: string
}

export interface PlanBuildMeta {
  dataAsOf?: string | null
  batch?: string | null
  source?: string | null
  isExample?: boolean
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const FETCH_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})/

function validDate(raw: string | null | undefined): string | null {
  if (!raw) return null
  const s = String(raw).trim().slice(0, 10)
  if (!DATE_RE.test(s)) return null
  const y = Number(s.slice(0, 4))
  const m = Number(s.slice(5, 7))
  const d = Number(s.slice(8, 10))
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null
  return s
}

function dateYear(date: string): number {
  return Number(date.slice(0, 4))
}

function round3(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.round(n * 1000) / 1000
}

function roundCount(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.round(n)
}

function parseMw(raw: string): number | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  const v = Number(s)
  return Number.isFinite(v) && v > 0 ? v : null
}

function capacityGw(row: GlobeCsvRow): number {
  const mw =
    parseMw(row.netElectricalCapacity) ??
    parseMw(row.designNetElectricalCapacity) ??
    parseMw(row.grossElectricalCapacity) ??
    0
  return mw / 1000
}

function earliest(...dates: Array<string | null>): string | null {
  const list = dates.filter((d): d is string => Boolean(d)).sort()
  return list.length ? list[0] : null
}

interface Interval {
  start: string
  end: string | null
}

interface UnitTimeline {
  row: GlobeCsvRow
  gw: number
  constructionStart: string | null
  constructionIntervals: Interval[]
  commercialDate: string | null
  operatingIntervals: Interval[]
  retireDates: string[]
}

/**
 * 建造区间：
 * - 起：constructionDate
 * - 止：commercialDate；若商业运行日期缺失且机组已处于退役/停运状态，则止于最早停堆/退役/并网日期，避免被误算为至今在建
 * - 停建（latestSuspendedConstructionsDate）当年年末立即剔除；重启建造日期晚于停建日的，按重启年份重新计入
 */
function buildConstruction(row: GlobeCsvRow) {
  const start = validDate(row.constructionDate)
  if (!start) return { start: null as string | null, intervals: [] as Interval[] }
  const commercial = validDate(row.commercialDate)
  const suspended = validDate(row.latestSuspendedConstructionsDate)
  const restarted = validDate(row.latestRestartConstructionsDate)
  let permanentEnd: string | null = commercial
  if (!permanentEnd && row.statusCode !== '2C' && row.statusCode !== '1O') {
    permanentEnd = earliest(
      validDate(row.shutdownDate),
      validDate(row.decommissioningStartDate),
      validDate(row.latestSuspendedOperationsDate),
      validDate(row.gridDate),
      suspended,
    )
  }
  if (suspended && suspended > start && (!permanentEnd || suspended < permanentEnd)) {
    const intervals: Interval[] = [{ start, end: suspended }]
    if (restarted && restarted > suspended && (!permanentEnd || restarted < permanentEnd)) {
      intervals.push({ start: restarted, end: permanentEnd })
    }
    return { start, intervals }
  }
  return { start, intervals: [{ start, end: permanentEnd }] }
}

/**
 * 运行区间：
 * - 起：commercialDate（缺失则不计在运）
 * - 止：shutdownDate / decommissioningStartDate / latestSuspendedOperationsDate
 * - 停运后在 latestRestartOperationsDate 实际重启且早于永久停堆/退役日的，按重启年份重新计入净在运
 */
function buildOperating(row: GlobeCsvRow) {
  const start = validDate(row.commercialDate)
  if (!start) return { start: null as string | null, intervals: [] as Interval[], retireDates: [] as string[] }
  const shutdown = validDate(row.shutdownDate)
  const decom = validDate(row.decommissioningStartDate)
  let permanentEnd: string | null = earliest(shutdown, decom)
  if (permanentEnd && permanentEnd <= start) permanentEnd = null
  const suspendedRaw = validDate(row.latestSuspendedOperationsDate)
  const suspended = suspendedRaw && suspendedRaw > start && (!permanentEnd || suspendedRaw < permanentEnd) ? suspendedRaw : null
  const restarted = validDate(row.latestRestartOperationsDate)
  const intervals: Interval[] = []
  if (permanentEnd && !suspended) {
    intervals.push({ start, end: permanentEnd })
  } else if (suspended) {
    intervals.push({ start, end: suspended })
    if (restarted && restarted > suspended && (!permanentEnd || restarted < permanentEnd)) {
      intervals.push({ start: restarted, end: permanentEnd })
    }
  } else {
    intervals.push({ start, end: permanentEnd })
  }
  const retireDates = intervals
    .map((it) => it.end)
    .filter((d): d is string => Boolean(d))
  return { start, intervals, retireDates }
}

function buildTimeline(row: GlobeCsvRow): UnitTimeline {
  const c = buildConstruction(row)
  const o = buildOperating(row)
  return {
    row,
    gw: capacityGw(row),
    constructionStart: c.start,
    constructionIntervals: c.intervals,
    commercialDate: o.start,
    operatingIntervals: o.intervals,
    retireDates: o.retireDates,
  }
}

function intervalCovers(it: Interval, endDate: string): boolean {
  return it.start <= endDate && (it.end === null || it.end > endDate)
}

interface YearBucket {
  starts: { count: number; gw: number }
  commissions: { count: number; gw: number }
  retires: { count: number; gw: number }
  underConstruction: { count: number; gw: number }
  operating: { count: number; gw: number }
}

function emptyBucket(): YearBucket {
  return {
    starts: { count: 0, gw: 0 },
    commissions: { count: 0, gw: 0 },
    retires: { count: 0, gw: 0 },
    underConstruction: { count: 0, gw: 0 },
    operating: { count: 0, gw: 0 },
  }
}

interface ScopeActuals {
  scope: PlanScope
  rowsCount: number
  cgnSites: string[]
  timelines: UnitTimeline[]
  firstYear: number
  map: Map<number, YearBucket>
}

function computeScopeActuals(
  allRows: GlobeCsvRow[],
  scope: PlanScope,
  cutoffYear: number,
  cutoffDate: string,
): ScopeActuals {
  const scoped = allRows.filter((r) => rowInScope(r, scope))
  const timelines = scoped.map(buildTimeline)
  const timelineByRow = new Map<GlobeCsvRow, UnitTimeline>()
  for (const t of timelines) timelineByRow.set(t.row, t)
  let firstYear = Number.POSITIVE_INFINITY
  for (const t of timelines) {
    if (t.constructionStart) firstYear = Math.min(firstYear, dateYear(t.constructionStart))
    if (t.commercialDate) firstYear = Math.min(firstYear, dateYear(t.commercialDate))
  }
  if (!Number.isFinite(firstYear)) firstYear = cutoffYear
  const map = new Map<number, YearBucket>()
  for (let y = firstYear; y <= cutoffYear; y++) {
    const endDate = y === cutoffYear ? cutoffDate : `${y}-12-31`
    const bucket = emptyBucket()
    for (const t of timelines) {
      if (t.constructionStart && dateYear(t.constructionStart) === y && t.constructionStart <= endDate) {
        bucket.starts.count += 1
        bucket.starts.gw += t.gw
      }
      if (t.commercialDate && dateYear(t.commercialDate) === y && t.commercialDate <= endDate) {
        bucket.commissions.count += 1
        bucket.commissions.gw += t.gw
      }
      for (const rd of t.retireDates) {
        if (dateYear(rd) === y && rd <= endDate) {
          bucket.retires.count += 1
          bucket.retires.gw += t.gw
        }
      }
      if (t.constructionIntervals.some((it) => intervalCovers(it, endDate))) {
        bucket.underConstruction.count += 1
        bucket.underConstruction.gw += t.gw
      }
      if (t.operatingIntervals.some((it) => intervalCovers(it, endDate))) {
        bucket.operating.count += 1
        bucket.operating.gw += t.gw
      }
    }
    map.set(y, bucket)
  }
  const cgnSites =
    scope === 'cgn'
      ? Array.from(new Set(scoped.map((r) => r.siteName.trim()).filter(Boolean))).sort()
      : []
  return { scope, rowsCount: scoped.length, cgnSites, timelines, firstYear, map }
}

function planScopeMilestones(
  rows: GlobeCsvRow[],
  scope: PlanScope,
  cutoffYear: number,
  cutoffDate: string,
): PlanMilestone[] {
  const scoped = rows.filter((r) => rowInScope(r, scope))
  let firstC: { date: string; unit: string } | null = null
  let firstO: { date: string; unit: string } | null = null
  for (const r of scoped) {
    const fcd = validDate(r.constructionDate)
    if (fcd && (!firstC || fcd < firstC.date)) firstC = { date: fcd, unit: r.unitName || r.id }
    const cod = validDate(r.commercialDate)
    if (cod && (!firstO || cod < firstO.date)) firstO = { date: cod, unit: r.unitName || r.id }
  }
  const list: PlanMilestone[] = []
  if (firstC) list.push({ year: dateYear(firstC.date), label: `首台开工 · ${firstC.unit}`, kind: 'first_construction' })
  if (firstO) list.push({ year: dateYear(firstO.date), label: `首台商运 · ${firstO.unit}`, kind: 'first_commercial' })
  const asOfYear = Number(String(cutoffDate).slice(0, 4)) || cutoffYear
  const isYearEnd = cutoffDate === `${asOfYear}-12-31`
  list.push({
    year: asOfYear,
    label: isYearEnd ? `实绩截止 ${cutoffDate}` : `实绩截止 ${cutoffDate}（年内快照）`,
    kind: 'cutoff',
  })
  return list
}

function numToStr(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return null
}

/** 归一化存储态规划三组（兼容旧库仅含 approved/start/commission 的 payload；global 严格清空核准字段与核准历史） */
export function normalizePlanGroups(raw: unknown): StoredPlanGroup[] {
  if (!Array.isArray(raw)) return []
  const byId = new Map<PlanScope, StoredPlanGroup>()
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const obj = item as Record<string, unknown>
    const id = obj.id
    if (!isPlanScope(id)) continue
    const label =
      typeof obj.label === 'string' && obj.label.trim() !== '' ? obj.label.trim() : PLAN_SCOPE_LABELS[id]
    const yearsRaw = Array.isArray(obj.years) ? obj.years : []
    const years: StoredPlanYear[] = []
    for (const yRaw of yearsRaw) {
      if (!yRaw || typeof yRaw !== 'object' || Array.isArray(yRaw)) continue
      const yObj = yRaw as Record<string, unknown>
      const year = numToStr(yObj.year)
      if (year === null || !Number.isInteger(year)) continue
      years.push({
        year,
        approvedCount: id === 'global' ? null : numToStr(yObj.approvedCount),
        approvedGw: id === 'global' ? null : numToStr(yObj.approvedGw),
        startCount: numToStr(yObj.startCount),
        startGw: numToStr(yObj.startGw),
        commissionCount: numToStr(yObj.commissionCount),
        commissionGw: numToStr(yObj.commissionGw),
        missingReason:
          typeof yObj.missingReason === 'string' && yObj.missingReason.trim() !== ''
            ? yObj.missingReason.trim()
            : null,
      })
    }
    years.sort((a, b) => a.year - b.year)
    const group: StoredPlanGroup = { id, label, years }
    if (id !== 'global') {
      const history: PlanApprovalRecord[] = []
      const rawHistory = obj.approvalHistory
      if (Array.isArray(rawHistory)) {
        for (const hRaw of rawHistory) {
          if (!hRaw || typeof hRaw !== 'object' || Array.isArray(hRaw)) continue
          const h = hRaw as Record<string, unknown>
          const year = numToStr(h.year)
          if (year === null || !Number.isInteger(year)) continue
          history.push({
            year,
            approvedCount: numToStr(h.approvedCount),
            approvedGw: numToStr(h.approvedGw),
            ...(typeof h.note === 'string' && h.note.trim() !== '' ? { note: h.note.trim() } : {}),
          })
        }
        history.sort((a, b) => a.year - b.year)
      }
      if (history.length) group.approvalHistory = history
      else if (Array.isArray(rawHistory)) group.approvalHistory = []
    }
    byId.set(id, group)
  }
  return PLAN_SCOPE_IDS.map((id) => byId.get(id)).filter((g): g is StoredPlanGroup => Boolean(g))
}

/** 供后台 PUT / 发布前清洗：保证 global 不携带任何核准字段与 approvalHistory */
export function sanitizePlanGroups(raw: unknown): StoredPlanGroup[] {
  return normalizePlanGroups(raw).map((g) => {
    if (g.id === 'global') {
      return {
        id: g.id,
        label: g.label,
        years: g.years.map((y) => ({
          ...y,
          approvedCount: null,
          approvedGw: null,
        })),
      }
    }
    return g
  })
}

/** 兼容旧调用：将旧种子/旧库 payload 归一化为可读结构（不含计算字段） */
export function getStoredGroups(raw: unknown): DevelopmentPlanGroup[] {
  return normalizePlanGroups(raw) as unknown as DevelopmentPlanGroup[]
}

function approvalMapOf(group: StoredPlanGroup, scope: PlanScope, cutoffYear: number) {
  const map = new Map<number, PlanApprovalRecord>()
  if (scope === 'global') return map
  const history = Array.isArray(group.approvalHistory) ? group.approvalHistory : []
  if (history.length) {
    for (const rec of history) {
      if (rec.year <= cutoffYear) map.set(rec.year, rec)
    }
    return map
  }
  // 旧库兼容：没有 approvalHistory 时，把重叠早年预测里填写的 approved 值视为示例历史核准
  for (const row of group.years) {
    if (row.year <= cutoffYear && (row.approvedCount !== null || row.approvedGw !== null)) {
      map.set(row.year, {
        year: row.year,
        approvedCount: row.approvedCount,
        approvedGw: row.approvedGw,
        note: '旧库预测重叠年份迁移（示例）',
      })
    }
  }
  return map
}

const SHARED_RULES: Record<string, string> = {
  start: '年度新开工：按 constructionDate 所在自然年统计，台数与装机容量双计（台 / GW）。',
  commission:
    '年度商运：按 commercialDate 所在自然年统计；商运当年年末即从同时在建剔除，商运当年进入净在运。',
  retire:
    '年度退出（净在运减少事件）：永久停堆、退役开始或停运所在自然年；当年年末立即从净在运剔除，重启运行晚于停运日的按实际重启年份重新计入。',
  underConstruction:
    '年末同时在建：constructionDate 起计，至 commercialDate 或停建/取消日期；停建或商运当年年末立即剔除，重启建造日期晚于停建日的按重启年份重新计入。',
  operating:
    '年末净在运：commercialDate 起计，至 shutdownDate / decommissioningStartDate / latestSuspendedOperationsDate；退出当年年末立即剔除，重启运行晚于停运日的按实际重启年份重新计入。',
  actualOverride:
    '凡 year <= 实绩截止年（由 data.csv 最新 fetchDate 自动确定）一律采用 CSV 实绩，后台预测中重叠的早年数据自动被覆盖；分界年随 fetchDate 自动右移，历史实绩按文件 mtime 缓存。',
  partialActual:
    '实绩截止年若 fetchDate 非 12 月 31 日，标注为「部分年度实绩」并附实际截至日期；截止年之前为完整年度实绩，之后为规划预测。',
  units: '台数单位为台，装机容量单位为 GW（netElectricalCapacity 优先，缺失回退设计净电功率/毛电功率，保留 3 位小数）。',
  separate: '规划年度事件与 FCD 到 COD、开工至首次并网分开口径。',
}

const APPROVAL_RULES: Record<string, string> = {
  approved:
    '年度新核准：历史核准（year <= 实绩截止年）来自后台独立维护的核准记录；未来年份来自规划预测的新核准台数与 GW。',
  reserve:
    '年末核准待开工储备：自首个有核准记录的年份起递推 reserve_y = max(0, reserve_{y-1} + approved_y - start_y)，台数与 GW 分别递推；独立展示，不混入在建施工负荷。',
}

function actualNature(year: number, cutoffYear: number, cutoffDate: string): { kind: PlanDataKind; dataNature: string; actualAsOf: string | null } {
  if (year < cutoffYear) {
    return { kind: 'actual', dataNature: '历史实绩（CSV 只读）', actualAsOf: null }
  }
  if (cutoffDate === `${cutoffYear}-12-31`) {
    return { kind: 'actual', dataNature: '历史实绩（CSV 只读，年末）', actualAsOf: cutoffDate }
  }
  return {
    kind: 'partial_actual',
    dataNature: `部分年度实绩（CSV 只读，截至 ${cutoffDate}）`,
    actualAsOf: cutoffDate,
  }
}

function forecastYearRow(
  y: number,
  stored: StoredPlanYear | undefined,
  scope: PlanScope,
): PlanYearCell {
  const isGlobal = scope === 'global'
  return {
    year: y,
    kind: 'forecast',
    dataNature: '规划预测（后台维护）',
    actualAsOf: null,
    approvedCount: isGlobal ? null : stored ? stored.approvedCount : null,
    approvedGw: isGlobal ? null : stored ? stored.approvedGw : null,
    startCount: stored ? stored.startCount : null,
    startGw: stored ? stored.startGw : null,
    commissionCount: stored ? stored.commissionCount : null,
    commissionGw: stored ? stored.commissionGw : null,
    retireCount: 0,
    retireGw: 0,
    underConstructionCount: null,
    underConstructionGw: null,
    operatingCount: null,
    operatingGw: null,
    approvalReserveCount: null,
    approvalReserveGw: null,
    missingReason: stored ? stored.missingReason : '后台尚未维护该年预测',
  }
}

function buildScopeGroup(
  group: StoredPlanGroup,
  actuals: ScopeActuals,
  snapshotRows: GlobeCsvRow[],
  cutoffYear: number,
  cutoffDate: string,
  meta: PlanBuildMeta,
): { group: DevelopmentPlanGroup; firstYear: number; lastYear: number } {
  const scope = group.id
  const isGlobal = scope === 'global'
  const approvalMap = approvalMapOf(group, scope, cutoffYear)
  const approvalYears = Array.from(approvalMap.keys()).sort((a, b) => a - b)
  const firstApprovalYear = approvalYears.length ? approvalYears[0] : null

  const storedForecast = new Map<number, StoredPlanYear>()
  for (const row of group.years) {
    if (row.year > cutoffYear) storedForecast.set(row.year, row)
  }
  const future5 = Array.from({ length: 5 }, (_, i) => cutoffYear + 1 + i)
  const forecastYears = Array.from(new Set([...future5, ...storedForecast.keys()])).sort((a, b) => a - b)
  const lastYear = forecastYears.length ? forecastYears[forecastYears.length - 1] : cutoffYear + 5

  const actualFirstYear = actuals.firstYear
  const firstYear = Math.min(
    actualFirstYear,
    firstApprovalYear !== null ? firstApprovalYear : actualFirstYear,
  )

  const hasForecastApproval = !isGlobal && forecastYears.some((y) => {
    const row = storedForecast.get(y)
    return Boolean(row && (row.approvedCount !== null || row.approvedGw !== null))
  })
  const reserveEnabled = !isGlobal && (firstApprovalYear !== null || hasForecastApproval)

  const zeroActual = emptyBucket()
  let cutoffUC = { count: 0, gw: 0 }
  let cutoffOp = { count: 0, gw: 0 }
  let reserveUnits = 0
  let reserveGw = 0
  let reserveStarted = false

  const cells: PlanYearCell[] = []
  // 先按年推进实绩，记录截止年库存供预测期递推
  for (let y = firstYear; y <= cutoffYear; y++) {
    const bucket = actuals.map.get(y) ?? zeroActual
    const nature = actualNature(y, cutoffYear, cutoffDate)
    let approvedCount: number | null = null
    let approvedGw: number | null = null
    let reserveCount: number | null = null
    let reserveGwVal: number | null = null
    if (!isGlobal) {
      if (approvalMap.has(y)) {
        const rec = approvalMap.get(y) as PlanApprovalRecord
        approvedCount = rec.approvedCount
        approvedGw = rec.approvedGw
      } else if (firstApprovalYear !== null && y >= firstApprovalYear) {
        approvedCount = 0
        approvedGw = 0
      }
      if (firstApprovalYear !== null && y >= firstApprovalYear) {
        if (!reserveStarted) reserveStarted = true
        const addUnits = approvalMap.get(y)?.approvedCount ?? (y >= firstApprovalYear && !approvalMap.has(y) ? 0 : 0)
        const addGw = approvalMap.get(y)?.approvedGw ?? 0
        reserveUnits = Math.max(0, reserveUnits + (addUnits ?? 0) - bucket.starts.count)
        reserveGw = Math.max(0, reserveGw + (addGw ?? 0) - bucket.starts.gw)
        reserveCount = roundCount(reserveUnits)
        reserveGwVal = round3(reserveGw)
      }
    }
    if (y === cutoffYear) {
      cutoffUC = { count: bucket.underConstruction.count, gw: bucket.underConstruction.gw }
      cutoffOp = { count: bucket.operating.count, gw: bucket.operating.gw }
      if (reserveEnabled && !reserveStarted) {
        reserveUnits = 0
        reserveGw = 0
        reserveStarted = true
      }
    }
    cells.push({
      year: y,
      kind: nature.kind,
      dataNature: nature.dataNature,
      actualAsOf: nature.actualAsOf,
      approvedCount: isGlobal ? null : approvedCount,
      approvedGw: isGlobal ? null : approvedGw,
      startCount: roundCount(bucket.starts.count),
      startGw: round3(bucket.starts.gw),
      commissionCount: roundCount(bucket.commissions.count),
      commissionGw: round3(bucket.commissions.gw),
      retireCount: roundCount(bucket.retires.count),
      retireGw: round3(bucket.retires.gw),
      underConstructionCount: roundCount(bucket.underConstruction.count),
      underConstructionGw: round3(bucket.underConstruction.gw),
      operatingCount: roundCount(bucket.operating.count),
      operatingGw: round3(bucket.operating.gw),
      approvalReserveCount: isGlobal ? null : reserveCount,
      approvalReserveGw: isGlobal ? null : reserveGwVal,
      missingReason: null,
    })
  }

  let prevUCUnits = cutoffUC.count
  let prevUCGw = cutoffUC.gw
  let prevOpUnits = cutoffOp.count
  let prevOpGw = cutoffOp.gw
  let prevReserveUnits = reserveUnits
  let prevReserveGw = reserveGw

  for (const y of forecastYears) {
    const stored = storedForecast.get(y)
    const row = forecastYearRow(y, stored, scope)
    const startU = stored?.startCount ?? 0
    const startG = stored?.startGw ?? 0
    const commU = stored?.commissionCount ?? 0
    const commG = stored?.commissionGw ?? 0
    const nextUCUnits = Math.max(0, prevUCUnits + startU - commU)
    const nextUCGw = Math.max(0, prevUCGw + startG - commG)
    const nextOpUnits = Math.max(0, prevOpUnits + commU)
    const nextOpGw = Math.max(0, prevOpGw + commG)
    prevUCUnits = nextUCUnits
    prevUCGw = nextUCGw
    prevOpUnits = nextOpUnits
    prevOpGw = nextOpGw
    row.underConstructionCount = roundCount(nextUCUnits)
    row.underConstructionGw = round3(nextUCGw)
    row.operatingCount = roundCount(nextOpUnits)
    row.operatingGw = round3(nextOpGw)
    if (isGlobal) {
      row.approvedCount = null
      row.approvedGw = null
      row.approvalReserveCount = null
      row.approvalReserveGw = null
    } else if (reserveEnabled) {
      const appU = stored?.approvedCount ?? 0
      const appG = stored?.approvedGw ?? 0
      const nextReserveU = Math.max(0, prevReserveUnits + appU - startU)
      const nextReserveG = Math.max(0, prevReserveGw + appG - startG)
      prevReserveUnits = nextReserveU
      prevReserveGw = nextReserveG
      row.approvalReserveCount = roundCount(nextReserveU)
      row.approvalReserveGw = round3(nextReserveG)
    } else {
      row.approvalReserveCount = null
      row.approvalReserveGw = null
    }
    if (stored) {
      row.approvedCount = isGlobal ? null : stored.approvedCount === null ? null : roundCount(stored.approvedCount)
      row.approvedGw = isGlobal ? null : stored.approvedGw === null ? null : round3(stored.approvedGw)
      row.startCount = stored.startCount === null ? null : roundCount(stored.startCount)
      row.startGw = stored.startGw === null ? null : round3(stored.startGw)
      row.commissionCount = stored.commissionCount === null ? null : roundCount(stored.commissionCount)
      row.commissionGw = stored.commissionGw === null ? null : round3(stored.commissionGw)
    }
    row.missingReason = stored ? stored.missingReason : '后台尚未维护该年预测'
    cells.push(row)
  }

  const approvalHistoryOut: PlanApprovalRecord[] = isGlobal
    ? []
    : Array.from(approvalMap.values())
        .sort((a, b) => a.year - b.year)
        .map((rec) => ({
          year: rec.year,
          approvedCount: rec.approvedCount,
          approvedGw: rec.approvedGw,
          ...(rec.note ? { note: rec.note } : {}),
        }))

  const ruleText =
    scope === 'global'
      ? '全球全部国家/地区机组（只读 data.csv）；仅统计新开工、商运、退出及年末同时在建与净在运存量。'
      : scope === 'china'
        ? "countryCode === 'CN' 的全部机组（含台湾地区机组）。"
        : CGN_RULE_TEXT
  const provenance: PlanGroupProvenance = {
    sourceLabel: 'IAEA PRIS 只读快照（global-nuclear-globe/data.csv）+ 后台规划维护',
    口径: ruleText,
    unit: '台 / GW',
    updatedAt: meta.dataAsOf || cutoffDate,
    ...(meta.batch ? { snapshotBatch: meta.batch } : {}),
    isExample: meta.isExample === undefined ? true : Boolean(meta.isExample),
    rule: ruleText,
    matchedUnitCount: actuals.rowsCount,
    actualSource: 'global-nuclear-globe/data.csv（只读；按 mtime 缓存）',
    ...(scope === 'cgn' ? { matchedSites: actuals.cgnSites } : {}),
  }

  const out: DevelopmentPlanGroup = {
    id: scope,
    label: group.label || PLAN_SCOPE_LABELS[scope],
    years: cells,
    provenance,
  }
  if (!isGlobal) out.approvalHistory = approvalHistoryOut

  return { group: out, firstYear, lastYear }
}

function fullRange(first: number, last: number): number[] {
  const out: number[] = []
  for (let y = first; y <= last; y++) out.push(y)
  return out
}

/**
 * 生成 `/api/catalog/plans` 完整响应。
 * - published items 为空数组（如 production 空库）时 groups 返回 []，零演示种子；
 * - 后台预测中的 global 核准字段在读取时一律归零/剔除。
 */
export function buildPlansPayload(rawItems: unknown, meta: PlanBuildMeta = {}): PlansPayload {
  const snapshot = getGlobeCsvSnapshot()
  const rows = snapshot?.rows ?? []
  const cutoffDate = snapshot?.cutoffDate || '2026-12-19'
  const m = FETCH_DATE_RE.exec(cutoffDate)
  const cutoffYear = m ? Number(m[1]) : Number(meta.dataAsOf?.slice(0, 4)) || 2026

  const storedGroups = normalizePlanGroups(rawItems)
  const rawEmpty = !Array.isArray(rawItems) || rawItems.length === 0
  const actualsByScope = new Map<PlanScope, ScopeActuals>()
  for (const scope of PLAN_SCOPE_IDS) {
    actualsByScope.set(scope, computeScopeActuals(rows, scope, cutoffYear, cutoffDate))
  }

  const groups: DevelopmentPlanGroup[] = []
  const firstYearByScope = {} as Record<PlanScope, number>
  const lastYearByScope = {} as Record<PlanScope, number>

  for (const scope of PLAN_SCOPE_IDS) {
    const actuals = actualsByScope.get(scope) as ScopeActuals
    const stored = storedGroups.find((g) => g.id === scope)
    if (rawEmpty || !stored) {
      // 生产空库 / 未发布该分组：若没有实际分组则跳过（不生成演示数据）
      const approvalYears = stored && scope !== 'global' ? (stored.approvalHistory ?? []).map((r) => r.year) : []
      firstYearByScope[scope] = Math.min(actuals.firstYear, ...(approvalYears.length ? approvalYears : [actuals.firstYear]))
      lastYearByScope[scope] = cutoffYear + 5
      continue
    }
    const isShell =
      stored.years.length === 0 &&
      (scope === 'global' || !(stored.approvalHistory && stored.approvalHistory.length))
    const approvalYears = scope !== 'global' ? (stored.approvalHistory ?? []).map((r) => r.year) : []
    const firstCandidate = Math.min(actuals.firstYear, ...(approvalYears.length ? approvalYears : [actuals.firstYear]))
    if (isShell) {
      firstYearByScope[scope] = firstCandidate
      lastYearByScope[scope] = cutoffYear + 5
      continue
    }
    const built = buildScopeGroup(stored, actuals, rows, cutoffYear, cutoffDate, meta)
    groups.push(built.group)
    firstYearByScope[scope] = built.firstYear
    lastYearByScope[scope] = built.lastYear
  }

  const future5 = Array.from({ length: 5 }, (_, i) => cutoffYear + 1 + i)
  const bridge10 = Array.from({ length: 10 }, (_, i) => cutoffYear - 4 + i)
  const fullByScope = {} as Record<PlanScope, number[]>
  for (const scope of PLAN_SCOPE_IDS) {
    fullByScope[scope] = fullRange(firstYearByScope[scope], lastYearByScope[scope])
  }
  const milestones = {} as Record<PlanScope, PlanMilestone[]>
  for (const scope of PLAN_SCOPE_IDS) {
    milestones[scope] = planScopeMilestones(rows, scope, cutoffYear, cutoffDate)
  }
  const rulesByScope = {} as Record<PlanScope, Record<string, string>>
  for (const scope of PLAN_SCOPE_IDS) {
    rulesByScope[scope] =
      scope === 'global' ? { ...SHARED_RULES } : { ...SHARED_RULES, ...APPROVAL_RULES }
  }
  const globalFirst = firstYearByScope.global
  const globalLast = lastYearByScope.global
  return {
    years: future5,
    timezone: 'Asia/Shanghai',
    defaultRule: `默认展示实绩截止年前 4 年至后 5 年（近 5 年 + 未来 5 年，${bridge10[0]}–${bridge10[bridge10.length - 1]} 年，共 10 个自然年）。年份按北京时间。`,
    defaultWindow: 'bridge10',
    defaultYears: bridge10,
    cutoffYear,
    actualCutoffYear: cutoffYear,
    actualAsOf: cutoffDate,
    groups,
    source: null,
    sourceNote:
      '实绩来自 IAEA PRIS 只读快照（data.csv）；分界年之后为后台维护的规划预测。示例批次数据非生产数据，不是已核实结论，也不是集团正式规划。',
    rules: { ...SHARED_RULES },
    rulesByScope,
    windows: {
      future5,
      bridge10,
      fullByScope,
      full: fullRange(globalFirst, globalLast),
    },
    firstYearByScope,
    lastYearByScope,
    firstYear: globalFirst,
    lastYear: globalLast,
    milestones,
    dataAsOf: meta.dataAsOf || cutoffDate,
    snapshotBatch: meta.batch || '',
    exampleBanner: '示例数据，非生产数据',
  }
}
