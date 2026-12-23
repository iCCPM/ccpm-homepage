/**
 * 只读读取 global-nuclear-globe/data.csv（IAEA PRIS 公开机组快照）。
 * - getGlobeCsvStats(): 首页前三项 KPI 的只读统计（与地球页状态口径一致）
 * - getGlobeCsvSnapshot(): 发展规划引擎使用的完整机组只读快照
 * 均按文件 mtime+size 缓存；不写任何文件。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_CSV_PATH = path.resolve(__dirname, '../../global-nuclear-globe/data.csv')
const FALLBACK_CUTOFF_DATE = '2026-12-19'

export interface GlobeCsvStats {
  total: number
  operating: number
  domesticConstruction: number
  cutoffDate: string
  rows: number
  filePath: string
  mtimeMs: number
}

export interface GlobeCsvRow {
  id: string
  countryCode: string
  countryName: string
  siteName: string
  unitName: string
  statusCode: string
  statusName: string
  netElectricalCapacity: string
  designNetElectricalCapacity: string
  grossElectricalCapacity: string
  constructionDate: string
  gridDate: string
  commercialDate: string
  shutdownDate: string
  decommissioningStartDate: string
  latestSuspendedOperationsDate: string
  latestRestartOperationsDate: string
  latestSuspendedConstructionsDate: string
  latestRestartConstructionsDate: string
  operatorName: string
  ownerName: string
  fetchDate: string
}

export interface GlobeCsvSnapshot {
  rows: GlobeCsvRow[]
  cutoffDate: string
  filePath: string
  mtimeMs: number
}

function cleanText(s: string | null | undefined): string {
  if (s === null || s === undefined) return ''
  let v = String(s)
    .replace(/\r\n/g, '; ')
    .replace(/\n/g, '; ')
    .replace(/\r/g, '; ')
  v = v.replace(/\s+/g, ' ').trim()
  while (v.endsWith(';')) v = v.slice(0, -1).trim()
  return v
}

/**
 * 统一兼容 PRIS 原始日期与 Excel 另存 CSV 的日期格式并规范化为 YYYY-MM-DD：
 * - YYYY-MM-DD / YYYY-M-D / YYYY/M/D（可带时间后缀）
 * - D/M/YYYY（Excel 英文/中文区域另存的日/月/年，与地球页 normalizeCsvDate 口径一致，按日优先解析）
 * 无法识别或非法日期返回空字符串。
 */
export function normalizeCsvDate(s: string | null | undefined): string {
  const v = cleanText(s).trim()
  if (!v) return ''
  let y = 0
  let m = 0
  let d = 0
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:\b|T|\s|$)/.exec(v)
  if (iso) {
    y = Number(iso[1])
    m = Number(iso[2])
    d = Number(iso[3])
  } else {
    const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v)
    if (!dmy) return ''
    d = Number(dmy[1])
    m = Number(dmy[2])
    y = Number(dmy[3])
  }
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return ''
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return ''
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** 与地球页 parseCSV_RFC4180 相同的 RFC-4180 解析（支持 BOM、引号转义、字段内换行、CRLF/LF/CR） */
function parseCsvRfc4180(rawText: string): Array<Record<string, string>> {
  let text = rawText
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  const len = text.length
  for (let i = 0; i < len; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\r') {
      if (i + 1 < len && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (ch === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  if (rows.length < 2) return []
  const headerRow = rows[0].map((h) => cleanText(h).split(/\s+/).pop() ?? '')
  const out: Array<Record<string, string>> = []
  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r]
    if (cols.length === 1 && cleanText(cols[0]) === '') continue
    const obj: Record<string, string> = {}
    for (let c = 0; c < headerRow.length; c++) {
      obj[headerRow[c]] = cols[c] !== undefined ? cols[c] : ''
    }
    out.push(obj)
  }
  return out
}

function dateToMs(str: string): number | null {
  if (!str) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(normalizeCsvDate(str))
  if (!m) return null
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

function classifyActualStatus(
  u: { sc: string; comm: string; grid: string },
  cutoffDate: string,
): string {
  if (u.sc === '1O' && u.comm && u.comm <= cutoffDate) return 'operational'
  if (u.sc === '1O' && !u.comm && u.grid) return 'grid_no_comm'
  if (u.sc === '2C') return 'construction'
  if (u.sc === '4L') return 'suspended'
  if (u.sc === '4S' || u.sc === '5XE') return 'retired'
  return 'retired'
}

function buildSnapshot(rawText: string, filePath: string, mtimeMs: number): GlobeCsvSnapshot | null {
  const objs = parseCsvRfc4180(rawText)
  if (!objs.length) return null
  const rows: GlobeCsvRow[] = objs
    .map((r) => ({
      id: cleanText(r.id),
      countryCode: cleanText(r.countryCode),
      countryName: cleanText(r.countryName),
      siteName: cleanText(r.siteName),
      unitName: cleanText(r.unitName),
      statusCode: cleanText(r.statusCode),
      statusName: cleanText(r.statusName),
      netElectricalCapacity: cleanText(r.netElectricalCapacity),
      designNetElectricalCapacity: cleanText(r.designNetElectricalCapacity),
      grossElectricalCapacity: cleanText(r.grossElectricalCapacity),
      constructionDate: normalizeCsvDate(r.constructionDate),
      gridDate: normalizeCsvDate(r.gridDate),
      commercialDate: normalizeCsvDate(r.commercialDate),
      shutdownDate: normalizeCsvDate(r.shutdownDate),
      decommissioningStartDate: normalizeCsvDate(r.decommissioningStartDate),
      latestSuspendedOperationsDate: normalizeCsvDate(r.latestSuspendedOperationsDate),
      latestRestartOperationsDate: normalizeCsvDate(r.latestRestartOperationsDate),
      latestSuspendedConstructionsDate: normalizeCsvDate(r.latestSuspendedConstructionsDate),
      latestRestartConstructionsDate: normalizeCsvDate(r.latestRestartConstructionsDate),
      operatorName: cleanText(r.operatorName),
      ownerName: cleanText(r.ownerName),
      fetchDate: normalizeCsvDate(r.fetchDate),
    }))
    // 与地球页 convertCsvObjects 末尾 filter(u => u.id || u.un) 一致
    .filter((u) => u.id || u.unitName)
  if (!rows.length) return null
  const fetchDates = rows
    .map((u) => u.fetchDate)
    .filter(Boolean)
    .sort()
  const cutoffDate = fetchDates.length ? fetchDates[fetchDates.length - 1] : FALLBACK_CUTOFF_DATE
  return { rows, cutoffDate, filePath, mtimeMs }
}

function computeStats(snapshot: GlobeCsvSnapshot): GlobeCsvStats {
  const cutoffDate = snapshot.cutoffDate
  const cutoffMs = dateToMs(cutoffDate) || Date.UTC(2026, 11, 19)
  let total = 0
  let operating = 0
  let domesticConstruction = 0
  for (const u of snapshot.rows) {
    const fcdMs = dateToMs(u.constructionDate)
    // 与 resolveUnitAtDate 在截止日（evalMs >= cutoffMs）的 visible 判定一致：已开工且开工日不晚于截止日
    if (fcdMs === null || fcdMs > cutoffMs) continue
    const status = classifyActualStatus(
      { sc: u.statusCode, comm: u.commercialDate, grid: u.gridDate },
      cutoffDate,
    )
    total++
    if (status === 'operational') operating++
    if (u.countryCode === 'CN' && status === 'construction') domesticConstruction++
  }
  return {
    total,
    operating,
    domesticConstruction,
    cutoffDate,
    rows: snapshot.rows.length,
    filePath: snapshot.filePath,
    mtimeMs: snapshot.mtimeMs,
  }
}

let cachedKey = ''
let cachedSnapshot: GlobeCsvSnapshot | null = null
let cachedStats: GlobeCsvStats | null = null

export function resolveGlobeCsvPath(): string {
  const fromEnv = (process.env.GLOBE_CSV_PATH || '').trim()
  return fromEnv || DEFAULT_CSV_PATH
}

/** 读取完整只读机组快照；文件不存在/不可读/空表返回 null（不抛错）。 */
export function getGlobeCsvSnapshot(): GlobeCsvSnapshot | null {
  const filePath = resolveGlobeCsvPath()
  try {
    const st = fs.statSync(filePath)
    if (!st.isFile()) return null
    const key = `${filePath}|${st.mtimeMs}|${st.size}`
    if (key === cachedKey) return cachedSnapshot
    const raw = fs.readFileSync(filePath, 'utf8')
    const snapshot = buildSnapshot(raw, filePath, st.mtimeMs)
    cachedKey = key
    cachedSnapshot = snapshot
    cachedStats = snapshot ? computeStats(snapshot) : null
    return cachedSnapshot
  } catch {
    cachedKey = ''
    cachedSnapshot = null
    cachedStats = null
    return null
  }
}

/**
 * 读取并按文件 mtime+size 缓存 CSV 统计；文件不存在/不可读/空表返回 null（不抛错）。
 */
export function getGlobeCsvStats(): GlobeCsvStats | null {
  if (cachedKey) {
    // 触发缓存校验：若文件已变更，getGlobeCsvSnapshot 会重新计算 stats
    const snapshot = getGlobeCsvSnapshot()
    if (!snapshot) return null
    return cachedStats
  }
  const snapshot = getGlobeCsvSnapshot()
  if (!snapshot) return null
  return cachedStats
}
