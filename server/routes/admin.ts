import { Router } from 'express'
import type { Request, Response } from 'express'
import type { SqliteDb } from '../db/db.js'
import { randomUUID } from 'node:crypto'
import { getUser } from '../middleware/session.js'
import { hasPermission, DEMO_IDENTITIES } from '../lib/identities.js'
import type { SessionUser } from '../../shared/types.js'
import { writeAudit } from '../lib/audit.js'
import {
  activateCatalogBatch,
  getCriticalChain,
  getDraftCatalog,
  getPublishedCatalog,
  listCatalogBatches,
  publishCatalogDraft,
  saveCatalogDraft,
  writeCatalogDoc,
} from '../db/catalog-store.js'
import type { CatalogKey, CatalogMetaInput } from '../db/catalog-store.js'
import { config } from '../lib/config.js'
import { getGlobeCsvSnapshot } from '../lib/globe-csv.js'
import { isPlanScope, sanitizePlanGroups } from '../lib/plans-engine.js'
import {
  PLANS_COLUMN_DEFS,
  PLANS_CSV_HEADERS,
  PLANS_CSV_MAX_ROWS,
  buildPlansTemplateCsv,
  buildPlansTemplateTable,
  mergePlansCsvGroups,
  parsePlansCsv,
  plansColumnGuides,
  validatePlansCatalogItems,
} from '../lib/plans-csv.js'
import {
  PLANS_IMPORT_MAX_FILE_BYTES,
  buildPlansTemplateXlsx,
  decodePlansFileBase64,
  parsePlansUploadFile,
} from '../lib/plans-excel.js'
import {
  REACTOR_BENCHMARK_KEY,
  getReactorBenchmarkSchema,
  sanitizeReactorBenchmarkItems,
  validateReactorBenchmarkItems,
} from '../lib/reactor-benchmark.js'
import {
  buildReactorBenchmarkCsvText,
  buildReactorBenchmarkXlsxBuffer,
  decodeReactorBenchmarkFileBase64,
  mergeReactorBenchmarkItems,
  parseReactorBenchmarkCsvText,
  parseReactorBenchmarkUploadFile,
  type ReactorBenchmarkParseResult,
} from '../lib/reactor-benchmark-io.js'
import {
  REACTOR_BENCHMARK_COLUMN_DEFS,
  REACTOR_BENCHMARK_HEADERS,
} from '../../shared/reactor-benchmark.js'
import type { ReactorBenchmarkItem } from '../../shared/reactor-benchmark.js'
import {
  SCHEDULE_BENCHMARK_KEY,
  getScheduleBenchmarkSchema,
  sanitizeScheduleBenchmarkItems,
  validateScheduleBenchmarkItems,
} from '../lib/schedule-benchmark.js'
import {
  buildScheduleBenchmarkCsvText,
  buildScheduleBenchmarkXlsxBuffer,
  decodeScheduleBenchmarkFileBase64,
  mergeScheduleBenchmarkItems,
  parseScheduleBenchmarkCsvText,
  parseScheduleBenchmarkUploadFile,
  type ScheduleBenchmarkParseResult,
} from '../lib/schedule-benchmark-io.js'
import {
  SCHEDULE_BENCHMARK_COLUMN_DEFS,
  SCHEDULE_BENCHMARK_HEADERS,
} from '../../shared/schedule-benchmark.js'
import type { ScheduleBenchmarkItem } from '../../shared/schedule-benchmark.js'
import {
  effectiveMajorPreset,
  getMajorEventRow,
  isMajorEventActive,
  isValidMajorLevel,
  isValidMajorVisibility,
  isPastExpiry,
  listAdminMajorEvents,
  listMajorEventRows,
  MAJOR_EVENT_MAX_ACTIVE,
  resolveMajorExpiryUpdate,
  type MajorEventRow,
  type MajorEventType,
} from '../lib/major-events.js'

const EXAMPLE_BANNER = '示例数据，非生产数据'

function deny(res: Response, message = '权限不足或未登录（示例鉴权）') {
  res.status(403).json({ error: message, code: 'FORBIDDEN' })
}

function requireAdmin(
  req: Request,
  res: Response,
  perm: string,
  message?: string,
): SessionUser | null {
  const user = getUser(req)
  if (!user || !hasPermission(user, perm)) {
    deny(res, message)
    return null
  }
  return user
}

function isCatalogKey(key: string): key is CatalogKey {
  return (
    key === 'units' ||
    key === 'plans' ||
    key === 'hualong' ||
    key === 'cost' ||
    key === 'reactor-benchmark' ||
    key === SCHEDULE_BENCHMARK_KEY
  )
}

/** cost 目录读写发布只认 cost:write；其余目录认 catalog:manage（堆型对标与机组/规划/华龙同属目录维护） */
function requireCatalogAccess(req: Request, res: Response, key: string): SessionUser | null {
  if (key === 'cost') {
    return requireAdmin(req, res, 'cost:write', '造价明细仅造价维护身份可管理')
  }
  return requireAdmin(req, res, 'catalog:manage')
}

function parseStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => text(x))
  if (typeof raw !== 'string' || raw.trim() === '') return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (Array.isArray(parsed)) return parsed.map((x) => text(x))
  } catch {
    /* 非法 JSON 视为空数组 */
  }
  return []
}

/** 请求体字段安全转字符串：对象/数组等异常类型回退默认值，避免 toString 抛错导致 500 */
const text = (v: unknown, fallback = '') =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : fallback

function pickString(value: unknown, fallback: string): string {
  if (value === undefined || value === null) return fallback
  return text(value, fallback)
}

const CATALOG_META_MAX = 120
const UNIT_STATUSES = ['operating', 'under_construction', 'built_not_operating', 'decommissioned']
const HUALONG_GROUPS = ['hpr10', 'hpr20', 'other']

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 当前规划实绩截止年：取自 data.csv 最新 fetchDate，缺失时回退配置数据日 */
function planCutoffYear(): number {
  const snap = getGlobeCsvSnapshot()
  const source = snap?.cutoffDate || config.dataAsOf
  const m = /^(\d{4})/.exec(String(source))
  const y = m ? Number(m[1]) : NaN
  return Number.isFinite(y) && y >= 1900 ? y : new Date().getFullYear()
}

/** 目录条目最小结构校验：返回错误原因（不含前缀），通过返回 null */
function validateCatalogItems(key: string, items: unknown): string | null {
  if (!Array.isArray(items)) return 'items 需为数组'
  if (key === 'plans') return validatePlansCatalogItems(items, planCutoffYear())
  if (key === REACTOR_BENCHMARK_KEY) return validateReactorBenchmarkItems(items)
  if (key === SCHEDULE_BENCHMARK_KEY) return validateScheduleBenchmarkItems(items)
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    const at = `第 ${i + 1} 条`
    if (!isPlainObject(item)) return `${at}不是对象`
    if (key === 'units') {
      if (typeof item.id !== 'string' || item.id.trim() === '') {
        return `${at}机组 id 需为非空字符串`
      }
      if (typeof item.name !== 'string' || item.name.trim() === '') {
        return `${at}机组 name 需为非空字符串`
      }
      if (typeof item.country !== 'string') return `${at}机组 country 需为字符串`
      if (typeof item.status !== 'string' || !UNIT_STATUSES.includes(item.status)) {
        return `${at}机组 status 不合法`
      }
    } else if (key === 'hualong') {
      if (typeof item.id !== 'string') return `${at}华龙项目 id 需为字符串`
      if (typeof item.group !== 'string' || !HUALONG_GROUPS.includes(item.group)) {
        return `${at}华龙项目 group 需为 hpr10、hpr20 或 other`
      }
      if (
        typeof item.completionPct !== 'number' ||
        !Number.isFinite(item.completionPct) ||
        item.completionPct < 0 ||
        item.completionPct > 100
      ) {
        return `${at}华龙项目 completionPct 需为 0 到 100 的数字`
      }
    } else if (key === 'cost') {
      if (typeof item.id !== 'string') return `${at}造价点 id 需为字符串`
      if (typeof item.unitName !== 'string') return `${at}造价点 unitName 需为字符串`
      if (typeof item.approvedBudget !== 'number' || !Number.isFinite(item.approvedBudget)) {
        return `${at}造价点 approvedBudget 需为数字`
      }
      if (typeof item.investment !== 'number' || !Number.isFinite(item.investment)) {
        return `${at}造价点 investment 需为数字`
      }
    } else {
      return '未知目录'
    }
  }
  return null
}

/** 解析草稿提交的 meta：非字符串忽略；超长返回 BAD_META */
function parseCatalogMetaInput(
  body: Record<string, unknown>,
): { ok: true; meta: CatalogMetaInput } | { ok: false; error: string } {
  const meta: CatalogMetaInput = {}
  for (const field of ['batch', 'dataAsOf', 'source'] as const) {
    const raw = body[field]
    if (typeof raw !== 'string') continue
    if (raw.length > CATALOG_META_MAX) {
      return { ok: false, error: `meta 字段 ${field} 超过 ${CATALOG_META_MAX} 字符` }
    }
    meta[field] = raw
  }
  if (typeof body.isExample === 'boolean') meta.isExample = body.isExample
  return { ok: true, meta }
}

/** 发布前复核草稿 meta（防旧草稿超长） */
function validateCatalogMetaValues(meta: {
  batch: string | null
  dataAsOf: string | null
  source: string | null
}): string | null {
  for (const field of ['batch', 'dataAsOf', 'source'] as const) {
    const value = meta[field]
    if (typeof value === 'string' && value.length > CATALOG_META_MAX) {
      return `meta 字段 ${field} 超过 ${CATALOG_META_MAX} 字符`
    }
  }
  return null
}

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (raw === undefined || raw === null) return fallback
  if (typeof raw !== 'string') return raw as T
  if (raw.trim() === '') return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

/** 轻量 RFC-4180 CSV 解析器（无外部依赖，适配封闭局域网） */
function parseCsvRows(csvText: string): Array<Record<string, string>> {
  const clean = csvText.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field.trim())
      field = ''
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i++
      row.push(field.trim())
      if (row.some((cell) => cell !== '')) rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field.trim())
    if (row.some((cell) => cell !== '')) rows.push(row)
  }
  if (rows.length < 2) return []
  const headers = rows[0]
  return rows.slice(1).map((cols) => {
    const obj: Record<string, string> = {}
    headers.forEach((h, idx) => {
      if (h) obj[h] = cols[idx] ?? ''
    })
    return obj
  })
}

function mapAdminTopic(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    title: String(row.title ?? ''),
    summary: String(row.summary ?? ''),
    applicability: String(row.applicability ?? ''),
    boundary: String(row.boundary ?? ''),
    body: String(row.body ?? ''),
    relatedPracticeIds: parseStringArray(row.related_practice_ids),
    stageId: String(row.stage_id || ''),
    metrics: parseJsonSafe<Array<Record<string, unknown>>>(row.metrics_json, []),
    steps: parseJsonSafe<Array<Record<string, unknown>>>(row.steps_json, []),
    heroIcon: String(row.hero_icon || 'open-top'),
    heroImageData: row.hero_image_data == null ? null : String(row.hero_image_data),
    attachments: parseJsonSafe<Array<Record<string, unknown>>>(row.attachments_json, []),
    status: String(row.status ?? ''),
    isExample: Boolean(row.is_example),
    isSeed: Boolean(row.is_seed),
    updatedAt: String(row.updated_at ?? ''),
    updatedBy: row.updated_by == null ? null : String(row.updated_by),
  }
}

function sendReactorBenchmarkWorkbook(
  res: Response,
  items: ReactorBenchmarkItem[],
  formatRaw: string,
  kind: 'template' | 'export',
) {
  const format = formatRaw.trim().toLowerCase()
  if (format !== '' && format !== 'xlsx' && format !== 'csv' && format !== 'json') {
    res.status(400).json({ error: 'format 仅支持 xlsx（默认）、csv 或 json', code: 'BAD_FORMAT' })
    return
  }
  const stamp = new Date().toISOString().slice(0, 10)
  const baseName = kind === 'template' ? 'reactor-benchmark-template' : `reactor-benchmark-export-${stamp}`
  if (format === 'json') {
    const xlsxBuffer = buildReactorBenchmarkXlsxBuffer(items)
    res.json({
      ok: true,
      kind,
      format: 'xlsx',
      filename: `${baseName}.xlsx`,
      xlsxBase64: xlsxBuffer.toString('base64'),
      csvFilename: `${baseName}.csv`,
      csvText: buildReactorBenchmarkCsvText(items),
      headers: [...REACTOR_BENCHMARK_HEADERS],
      columns: REACTOR_BENCHMARK_COLUMN_DEFS,
      rowCount: items.length,
      exampleBanner: EXAMPLE_BANNER,
    })
    return
  }
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.csv"`)
    res.send(buildReactorBenchmarkCsvText(items))
    return
  }
  const xlsxBuffer = buildReactorBenchmarkXlsxBuffer(items)
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  res.setHeader('Content-Disposition', `attachment; filename="${baseName}.xlsx"`)
  res.setHeader('Content-Length', String(xlsxBuffer.length))
  res.send(xlsxBuffer)
}

function runReactorBenchmarkImport(
  db: SqliteDb,
  req: Request,
  res: Response,
  user: SessionUser,
) {
  const body = (req.body ?? {}) as Record<string, unknown>
  const commit = body.commit === true || body.confirm === true
  let parsed: ReactorBenchmarkParseResult
  let format: 'xlsx' | 'xls' | 'csv' = 'csv'
  let fileName = ''

  if (typeof body.fileBase64 === 'string' && body.fileBase64.trim() !== '') {
    const decoded = decodeReactorBenchmarkFileBase64(body.fileBase64)
    if (!decoded.ok) {
      res.status(400).json({ error: decoded.error, code: decoded.code })
      return
    }
    fileName = typeof body.fileName === 'string' ? body.fileName.trim() : ''
    parsed = parseReactorBenchmarkUploadFile(decoded.buffer, fileName)
    if (parsed.ok) {
      format = parsed.format
    } else {
      const extMatch = /\.([a-zA-Z0-9]+)$/.exec(fileName)
      const ext = extMatch ? extMatch[1].toLowerCase() : ''
      if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') format = ext
    }
  } else if (typeof body.csvText === 'string' && body.csvText.trim() !== '') {
    fileName = typeof body.fileName === 'string' ? body.fileName.trim() : ''
    parsed = parseReactorBenchmarkCsvText(body.csvText)
    format = 'csv'
  } else {
    res.status(400).json({
      error: '请上传 .xlsx / .xls / .csv 文件（fileBase64 + fileName）或提供 csvText',
      code: 'BAD_BODY',
    })
    return
  }

  if (!parsed.ok) {
    res.status(400).json({
      error: parsed.error,
      code: parsed.code,
      ...(parsed.errors && parsed.errors.length > 0 ? { errors: parsed.errors } : {}),
    })
    return
  }

  const published = getPublishedCatalog(db, REACTOR_BENCHMARK_KEY)
  const draft = getDraftCatalog(db, REACTOR_BENCHMARK_KEY)
  const baseRaw = draft ? draft.items : published.items
  const baseItems = Array.isArray(baseRaw) ? (baseRaw as ReactorBenchmarkItem[]) : []
  const merge = mergeReactorBenchmarkItems(baseItems, parsed.items)
  const preview = {
    format,
    ...(fileName ? { fileName } : {}),
    importedRows: parsed.items.length,
    addedCount: merge.addedCount,
    updatedCount: merge.updatedCount,
    unchangedCount: merge.unchangedCount,
    totalCount: merge.totalCount,
    errors: [] as Array<{ row: number; column: string; message: string }>,
  }

  if (!commit) {
    res.json({
      ok: true,
      committed: false,
      preview,
      saved: 'none',
      message: '校验通过，尚未写入草稿；请确认新增/更新数量后点击确认写入草稿',
      exampleBanner: EXAMPLE_BANNER,
    })
    return
  }

  const sanitized = sanitizeReactorBenchmarkItems(merge.items)
  if (!sanitized.ok) {
    res.status(400).json({
      error: '导入合并后数据校验未通过：' + sanitized.error,
      code: 'BAD_ITEMS',
    })
    return
  }
  const metaParsed = parseCatalogMetaInput(body)
  if (!metaParsed.ok) {
    res.status(400).json({ error: metaParsed.error, code: 'BAD_META' })
    return
  }
  const meta = saveCatalogDraft(db, REACTOR_BENCHMARK_KEY, sanitized.items, metaParsed.meta, user.id)
  writeAudit(db, user.id, 'catalog_csv_import', {
    key: REACTOR_BENCHMARK_KEY,
    format: preview.format,
    ...(fileName ? { fileName } : {}),
    importedRows: preview.importedRows,
    updatedCount: preview.updatedCount,
    addedCount: preview.addedCount,
    unchangedCount: preview.unchangedCount,
    totalCount: preview.totalCount,
    batch: meta.batch,
  })
  res.json({
    ok: true,
    committed: true,
    saved: 'draft',
    preview,
    meta,
    importedRows: preview.importedRows,
    updatedCount: preview.updatedCount,
    addedCount: preview.addedCount,
    totalCount: preview.totalCount,
    exampleBanner: EXAMPLE_BANNER,
  })
}

function sendScheduleBenchmarkWorkbook(
  res: Response,
  items: ScheduleBenchmarkItem[],
  formatRaw: string,
  kind: 'template' | 'export',
) {
  const format = formatRaw.trim().toLowerCase()
  if (format !== '' && format !== 'xlsx' && format !== 'csv' && format !== 'json') {
    res.status(400).json({ error: 'format 仅支持 xlsx（默认）、csv 或 json', code: 'BAD_FORMAT' })
    return
  }
  const stamp = new Date().toISOString().slice(0, 10)
  const baseName = kind === 'template' ? 'schedule-benchmark-template' : `schedule-benchmark-export-${stamp}`
  if (format === 'json') {
    const xlsxBuffer = buildScheduleBenchmarkXlsxBuffer(items)
    res.json({
      ok: true,
      kind,
      format: 'xlsx',
      filename: `${baseName}.xlsx`,
      xlsxBase64: xlsxBuffer.toString('base64'),
      csvFilename: `${baseName}.csv`,
      csvText: buildScheduleBenchmarkCsvText(items),
      headers: [...SCHEDULE_BENCHMARK_HEADERS],
      columns: SCHEDULE_BENCHMARK_COLUMN_DEFS,
      rowCount: items.length,
      exampleBanner: EXAMPLE_BANNER,
    })
    return
  }
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.csv"`)
    res.send(buildScheduleBenchmarkCsvText(items))
    return
  }
  const xlsxBuffer = buildScheduleBenchmarkXlsxBuffer(items)
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  res.setHeader('Content-Disposition', `attachment; filename="${baseName}.xlsx"`)
  res.setHeader('Content-Length', String(xlsxBuffer.length))
  res.send(xlsxBuffer)
}

function runScheduleBenchmarkImport(
  db: SqliteDb,
  req: Request,
  res: Response,
  user: SessionUser,
) {
  const body = (req.body ?? {}) as Record<string, unknown>
  const commit = body.commit === true || body.confirm === true
  let parsed: ScheduleBenchmarkParseResult
  let format: 'xlsx' | 'xls' | 'csv' = 'csv'
  let fileName = ''

  if (typeof body.fileBase64 === 'string' && body.fileBase64.trim() !== '') {
    const decoded = decodeScheduleBenchmarkFileBase64(body.fileBase64)
    if (!decoded.ok) {
      res.status(400).json({ error: decoded.error, code: decoded.code })
      return
    }
    fileName = typeof body.fileName === 'string' ? body.fileName.trim() : ''
    parsed = parseScheduleBenchmarkUploadFile(decoded.buffer, fileName)
    if (parsed.ok) {
      format = parsed.format
    } else {
      const extMatch = /\.([a-zA-Z0-9]+)$/.exec(fileName)
      const ext = extMatch ? extMatch[1].toLowerCase() : ''
      if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') format = ext
    }
  } else if (typeof body.csvText === 'string' && body.csvText.trim() !== '') {
    fileName = typeof body.fileName === 'string' ? body.fileName.trim() : ''
    parsed = parseScheduleBenchmarkCsvText(body.csvText)
    format = 'csv'
  } else {
    res.status(400).json({
      error: '请上传 .xlsx / .xls / .csv 文件（fileBase64 + fileName）或提供 csvText',
      code: 'BAD_BODY',
    })
    return
  }

  if (!parsed.ok) {
    res.status(400).json({
      error: parsed.error,
      code: parsed.code,
      ...(parsed.errors && parsed.errors.length > 0 ? { errors: parsed.errors } : {}),
    })
    return
  }

  const published = getPublishedCatalog(db, SCHEDULE_BENCHMARK_KEY)
  const draft = getDraftCatalog(db, SCHEDULE_BENCHMARK_KEY)
  const baseRaw = draft ? draft.items : published.items
  const baseItems = Array.isArray(baseRaw) ? (baseRaw as ScheduleBenchmarkItem[]) : []
  const merge = mergeScheduleBenchmarkItems(baseItems, parsed.items)
  const preview = {
    format,
    ...(fileName ? { fileName } : {}),
    importedRows: parsed.items.length,
    addedCount: merge.addedCount,
    updatedCount: merge.updatedCount,
    unchangedCount: merge.unchangedCount,
    totalCount: merge.totalCount,
    errors: [] as Array<{ row: number; column: string; message: string }>,
  }

  if (!commit) {
    res.json({
      ok: true,
      committed: false,
      preview,
      saved: 'none',
      message: '校验通过，尚未写入草稿；请确认新增/更新数量后点击确认写入草稿',
      exampleBanner: EXAMPLE_BANNER,
    })
    return
  }

  const sanitized = sanitizeScheduleBenchmarkItems(merge.items)
  if (!sanitized.ok) {
    res.status(400).json({
      error: '导入合并后数据校验未通过：' + sanitized.error,
      code: 'BAD_ITEMS',
    })
    return
  }
  const metaParsed = parseCatalogMetaInput(body)
  if (!metaParsed.ok) {
    res.status(400).json({ error: metaParsed.error, code: 'BAD_META' })
    return
  }
  const meta = saveCatalogDraft(db, SCHEDULE_BENCHMARK_KEY, sanitized.items, metaParsed.meta, user.id)
  writeAudit(db, user.id, 'catalog_csv_import', {
    key: SCHEDULE_BENCHMARK_KEY,
    format: preview.format,
    ...(fileName ? { fileName } : {}),
    importedRows: preview.importedRows,
    updatedCount: preview.updatedCount,
    addedCount: preview.addedCount,
    unchangedCount: preview.unchangedCount,
    totalCount: preview.totalCount,
    batch: meta.batch,
  })
  res.json({
    ok: true,
    committed: true,
    saved: 'draft',
    preview,
    meta,
    importedRows: preview.importedRows,
    updatedCount: preview.updatedCount,
    addedCount: preview.addedCount,
    totalCount: preview.totalCount,
    exampleBanner: EXAMPLE_BANNER,
  })
}

export function adminRouter(db: SqliteDb) {
  const r = Router()

  r.get('/overview', (req, res) => {
    const user = requireAdmin(req, res, 'admin:enter')
    if (!user) return
    let pending = 0
    if (hasPermission(user, 'content:review')) {
      const row = db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM practices WHERE status IN ('pending','approved')) +
            (SELECT COUNT(*) FROM news WHERE status IN ('pending','approved')) +
            (SELECT COUNT(*) FROM comments WHERE status IN ('pending','approved')) AS c`,
        )
        .get() as { c: number } | undefined
      pending = Number(row?.c ?? 0)
    }
    res.json({
      user,
      sections: {
        review: hasPermission(user, 'content:review'),
        content: hasPermission(user, 'content:manage'),
        majorEvents: hasPermission(user, 'content:review'),
        reports:
          hasPermission(user, 'content:review') || hasPermission(user, 'content:manage'),
        methodology:
          hasPermission(user, 'content:review') || hasPermission(user, 'content:manage'),
        catalog: hasPermission(user, 'catalog:manage'),
        cost: hasPermission(user, 'cost:write'),
        grants: hasPermission(user, 'cost:grant'),
        analytics: true,
      },
      counts: { pending },
      exampleBanner: EXAMPLE_BANNER,
    })
  })

  // ---------- 目录（units | plans | hualong | cost） ----------

  r.get('/catalog/:key', (req, res) => {
    const key = String(req.params.key)
    if (!requireCatalogAccess(req, res, key)) return
    if (!isCatalogKey(key)) {
      res.status(400).json({ error: '未知目录', code: 'BAD_KEY' })
      return
    }
    const published = getPublishedCatalog(db, key)
    const draft = getDraftCatalog(db, key)
    res.json({
      key,
      published: { items: published.items, meta: published.meta },
      draft: draft ? { items: draft.items, meta: draft.meta } : null,
      ...(key === 'plans'
        ? {
            plansSchema: {
              columns: PLANS_COLUMN_DEFS,
              byScope: {
                global: plansColumnGuides('global'),
                china: plansColumnGuides('china'),
                cgn: plansColumnGuides('cgn'),
              },
              headers: PLANS_CSV_HEADERS,
              cutoffYear: planCutoffYear(),
              actualAsOf: getGlobeCsvSnapshot()?.cutoffDate || config.dataAsOf,
              maxRows: PLANS_CSV_MAX_ROWS,
              maxFileBytes: PLANS_IMPORT_MAX_FILE_BYTES,
            },
          }
        : {}),
      ...(key === REACTOR_BENCHMARK_KEY ? { reactorBenchmarkSchema: getReactorBenchmarkSchema() } : {}),
      ...(key === SCHEDULE_BENCHMARK_KEY
        ? { scheduleBenchmarkSchema: getScheduleBenchmarkSchema() }
        : {}),
    })
  })

  r.put('/catalog/:key', (req, res) => {
    const key = String(req.params.key)
    const user = requireCatalogAccess(req, res, key)
    if (!user) return
    if (!isCatalogKey(key)) {
      res.status(400).json({ error: '未知目录', code: 'BAD_KEY' })
      return
    }
    const body = req.body ?? {}
    const items = body.items
    if (!Array.isArray(items)) {
      res.status(400).json({ error: '需要 items 数组', code: 'BAD_BODY' })
      return
    }
    const metaParsed = parseCatalogMetaInput(body)
    if (!metaParsed.ok) {
      res.status(400).json({ error: metaParsed.error, code: 'BAD_META' })
      return
    }
    // plans：保存前先清洗 global 核准字段与 approvalHistory；reactor-benchmark：归一化缺失项与可见级别
    let workingItems: unknown = items
    if (key === 'plans') {
      workingItems = sanitizePlanGroups(items)
    } else if (key === REACTOR_BENCHMARK_KEY) {
      const sanitized = sanitizeReactorBenchmarkItems(items)
      if (!sanitized.ok) {
        res.status(400).json({ error: '目录数据格式不符：' + sanitized.error, code: 'BAD_ITEMS' })
        return
      }
      workingItems = sanitized.items
    } else if (key === SCHEDULE_BENCHMARK_KEY) {
      const sanitized = sanitizeScheduleBenchmarkItems(items)
      if (!sanitized.ok) {
        res.status(400).json({ error: '目录数据格式不符：' + sanitized.error, code: 'BAD_ITEMS' })
        return
      }
      workingItems = sanitized.items
    }
    const itemsError = validateCatalogItems(key, workingItems)
    if (itemsError) {
      res.status(400).json({ error: '目录数据格式不符：' + itemsError, code: 'BAD_ITEMS' })
      return
    }
    const meta = saveCatalogDraft(db, key, workingItems, metaParsed.meta, user.id)
    writeAudit(db, user.id, 'catalog_draft_save', {
      key,
      count: (workingItems as unknown[]).length,
      batch: meta.batch,
      dataAsOf: meta.dataAsOf,
      source: meta.source,
      isExample: meta.isExample,
    })
    res.json({ ok: true, saved: 'draft', meta })
  })

  r.post('/catalog/:key/publish', (req, res) => {
    const key = String(req.params.key)
    const user = requireCatalogAccess(req, res, key)
    if (!user) return
    if (!isCatalogKey(key)) {
      res.status(400).json({ error: '未知目录', code: 'BAD_KEY' })
      return
    }
    const rawNote = req.body?.note
    const noteText = text(rawNote).trim()
    const note = noteText === '' ? null : text(rawNote)
    const draft = getDraftCatalog(db, key)
    if (!draft) {
      res.status(409).json({ error: '没有可发布的草稿，请先保存草稿', code: 'NO_DRAFT' })
      return
    }
    const metaError = validateCatalogMetaValues(draft.meta)
    if (metaError) {
      res.status(400).json({ error: metaError, code: 'BAD_META' })
      return
    }
    // 发布前对草稿 payload 再校验一次，防旧草稿或绕过校验写入的畸形数据
    let publishItems: unknown = draft.items
    if (key === 'plans') {
      const sanitized = sanitizePlanGroups(draft.items)
      if (JSON.stringify(sanitized) !== JSON.stringify(draft.items)) {
        saveCatalogDraft(
          db,
          key,
          sanitized,
          {
            batch: draft.meta.batch ?? undefined,
            dataAsOf: draft.meta.dataAsOf ?? undefined,
            source: draft.meta.source ?? undefined,
            isExample: draft.meta.isExample,
          },
          user.id,
        )
      }
      publishItems = sanitized
    } else if (key === REACTOR_BENCHMARK_KEY) {
      const sanitized = sanitizeReactorBenchmarkItems(draft.items)
      if (!sanitized.ok) {
        res.status(400).json({ error: '目录数据格式不符：' + sanitized.error, code: 'BAD_ITEMS' })
        return
      }
      if (JSON.stringify(sanitized.items) !== JSON.stringify(draft.items)) {
        saveCatalogDraft(
          db,
          key,
          sanitized.items,
          {
            batch: draft.meta.batch ?? undefined,
            dataAsOf: draft.meta.dataAsOf ?? undefined,
            source: draft.meta.source ?? undefined,
            isExample: draft.meta.isExample,
          },
          user.id,
        )
      }
      publishItems = sanitized.items
    } else if (key === SCHEDULE_BENCHMARK_KEY) {
      const sanitized = sanitizeScheduleBenchmarkItems(draft.items)
      if (!sanitized.ok) {
        res.status(400).json({ error: '目录数据格式不符：' + sanitized.error, code: 'BAD_ITEMS' })
        return
      }
      if (JSON.stringify(sanitized.items) !== JSON.stringify(draft.items)) {
        saveCatalogDraft(
          db,
          key,
          sanitized.items,
          {
            batch: draft.meta.batch ?? undefined,
            dataAsOf: draft.meta.dataAsOf ?? undefined,
            source: draft.meta.source ?? undefined,
            isExample: draft.meta.isExample,
          },
          user.id,
        )
      }
      publishItems = sanitized.items
    }
    const itemsError = validateCatalogItems(key, publishItems)
    if (itemsError) {
      res.status(400).json({ error: '目录数据格式不符：' + itemsError, code: 'BAD_ITEMS' })
      return
    }
    const meta = publishCatalogDraft(db, key, user.id, note)
    if (!meta) {
      res.status(409).json({ error: '没有可发布的草稿，请先保存草稿', code: 'NO_DRAFT' })
      return
    }
    writeAudit(db, user.id, 'catalog_publish', {
      key,
      batch: meta.batch,
      dataAsOf: meta.dataAsOf,
      source: meta.source,
      isExample: meta.isExample,
      note,
    })
    res.json({ ok: true, meta })
  })

  r.get('/catalog/:key/batches', (req, res) => {
    const key = String(req.params.key)
    if (!requireCatalogAccess(req, res, key)) return
    if (!isCatalogKey(key)) {
      res.status(400).json({ error: '未知目录', code: 'BAD_KEY' })
      return
    }
    res.json({ items: listCatalogBatches(db, key) })
  })

  // 堆型工程量对标：中文表头（带单位）模板、当前数据导出与 Excel/CSV 导入预览确认
  r.get('/catalog/reactor-benchmark/template', (req, res) => {
    const user = requireCatalogAccess(req, res, REACTOR_BENCHMARK_KEY)
    if (!user) return
    const formatRaw = typeof req.query.format === 'string' ? req.query.format : ''
    // 模板为空白数据行 + 中文表头（带单位）与填写说明 Sheet；当前数据导出走 /export
    sendReactorBenchmarkWorkbook(res, [], formatRaw, 'template')
  })

  r.get('/catalog/reactor-benchmark/export', (req, res) => {
    const user = requireCatalogAccess(req, res, REACTOR_BENCHMARK_KEY)
    if (!user) return
    const formatRaw = typeof req.query.format === 'string' ? req.query.format : ''
    const published = getPublishedCatalog(db, REACTOR_BENCHMARK_KEY)
    const draft = getDraftCatalog(db, REACTOR_BENCHMARK_KEY)
    const baseRaw = draft ? draft.items : published.items
    const items = Array.isArray(baseRaw) ? (baseRaw as ReactorBenchmarkItem[]) : []
    sendReactorBenchmarkWorkbook(res, items, formatRaw, 'export')
  })

  r.post('/catalog/reactor-benchmark/import', (req, res) => {
    const user = requireCatalogAccess(req, res, REACTOR_BENCHMARK_KEY)
    if (!user) return
    runReactorBenchmarkImport(db, req, res, user)
  })

  // 进度计划对标：中文表头（带单位）模板、当前数据导出与 Excel/CSV 导入预览确认
  r.get('/catalog/schedule-benchmark/template', (req, res) => {
    const user = requireCatalogAccess(req, res, SCHEDULE_BENCHMARK_KEY)
    if (!user) return
    const formatRaw = typeof req.query.format === 'string' ? req.query.format : ''
    sendScheduleBenchmarkWorkbook(res, [], formatRaw, 'template')
  })

  r.get('/catalog/schedule-benchmark/export', (req, res) => {
    const user = requireCatalogAccess(req, res, SCHEDULE_BENCHMARK_KEY)
    if (!user) return
    const formatRaw = typeof req.query.format === 'string' ? req.query.format : ''
    const published = getPublishedCatalog(db, SCHEDULE_BENCHMARK_KEY)
    const draft = getDraftCatalog(db, SCHEDULE_BENCHMARK_KEY)
    const baseRaw = draft ? draft.items : published.items
    const items = Array.isArray(baseRaw) ? (baseRaw as ScheduleBenchmarkItem[]) : []
    sendScheduleBenchmarkWorkbook(res, items, formatRaw, 'export')
  })

  r.post('/catalog/schedule-benchmark/import', (req, res) => {
    const user = requireCatalogAccess(req, res, SCHEDULE_BENCHMARK_KEY)
    if (!user) return
    runScheduleBenchmarkImport(db, req, res, user)
  })

  r.get('/catalog/plans/template', (req, res) => {
    const user = requireCatalogAccess(req, res, 'plans')
    if (!user) return
    const scopeRaw = typeof req.query.scope === 'string' ? req.query.scope.trim() : ''
    if (!isPlanScope(scopeRaw)) {
      res.status(400).json({ error: 'scope 需为 global、china 或 cgn', code: 'BAD_SCOPE' })
      return
    }
    const formatRaw = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : ''
    if (formatRaw !== '' && formatRaw !== 'xlsx' && formatRaw !== 'csv' && formatRaw !== 'json') {
      res.status(400).json({ error: 'format 仅支持 xlsx（默认）、csv 或 json', code: 'BAD_FORMAT' })
      return
    }
    const cutoffYear = planCutoffYear()
    const actualAsOf = getGlobeCsvSnapshot()?.cutoffDate || config.dataAsOf
    const published = getPublishedCatalog(db, 'plans')
    const draft = getDraftCatalog(db, 'plans')
    const baseItems = draft ? draft.items : published.items
    const table = buildPlansTemplateTable(scopeRaw, baseItems, cutoffYear)
    const csvText = buildPlansTemplateCsv(scopeRaw, baseItems, cutoffYear)
    const csvFilename = `plans-${scopeRaw}-${cutoffYear}.csv`
    const xlsxFilename = `plans-${scopeRaw}-${cutoffYear}.xlsx`
    if (formatRaw === 'json') {
      const xlsxBuffer = buildPlansTemplateXlsx(scopeRaw, baseItems, cutoffYear)
      res.json({
        ok: true,
        scope: scopeRaw,
        format: 'xlsx',
        cutoffYear,
        actualAsOf,
        filename: xlsxFilename,
        xlsxBase64: xlsxBuffer.toString('base64'),
        csvFilename,
        csvText,
        headers: table.headers,
        columns: PLANS_COLUMN_DEFS,
        exampleBanner: EXAMPLE_BANNER,
      })
      return
    }
    res.setHeader('X-Plans-Scope', scopeRaw)
    res.setHeader('X-Plans-Cutoff-Year', String(cutoffYear))
    if (formatRaw === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename="${csvFilename}"`)
      res.send(csvText)
      return
    }
    const xlsxBuffer = buildPlansTemplateXlsx(scopeRaw, baseItems, cutoffYear)
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    res.setHeader('Content-Disposition', `attachment; filename="${xlsxFilename}"`)
    res.setHeader('Content-Length', String(xlsxBuffer.length))
    res.send(xlsxBuffer)
  })

  r.post('/catalog/:key/import-csv', (req, res) => {
    const key = String(req.params.key)
    const user = requireCatalogAccess(req, res, key)
    if (!user) return
    if (key === REACTOR_BENCHMARK_KEY) {
      runReactorBenchmarkImport(db, req, res, user)
      return
    }
    if (key === SCHEDULE_BENCHMARK_KEY) {
      runScheduleBenchmarkImport(db, req, res, user)
      return
    }
    if (key === 'plans') {
      const body = (req.body ?? {}) as Record<string, unknown>
      const scopeRaw = body.scope
      let parsed: ReturnType<typeof parsePlansCsv>
      let importFormat: 'xlsx' | 'xls' | 'csv' = 'csv'
      let importFileName = ''
      if (typeof body.fileBase64 === 'string' && body.fileBase64.trim() !== '') {
        const decoded = decodePlansFileBase64(body.fileBase64)
        if (!decoded.ok) {
          res.status(400).json({ error: decoded.error.error, code: decoded.error.code })
          return
        }
        importFileName = typeof body.fileName === 'string' ? body.fileName.trim() : ''
        const fileType = typeof body.fileType === 'string' ? body.fileType.trim() : ''
        const extMatch = /\.([a-zA-Z0-9]+)$/.exec(importFileName)
        const ext = extMatch ? extMatch[1].toLowerCase() : ''
        if (ext === 'xlsx' || ext === 'xls') importFormat = ext
        else if (decoded.buffer.length >= 4 && decoded.buffer[0] === 0x50 && decoded.buffer[1] === 0x4b)
          importFormat = 'xlsx'
        else if (decoded.buffer.length >= 8 && decoded.buffer[0] === 0xd0 && decoded.buffer[1] === 0xcf)
          importFormat = 'xls'
        parsed = parsePlansUploadFile(
          { buffer: decoded.buffer, fileName: importFileName, fileType },
          scopeRaw,
          planCutoffYear(),
        )
      } else {
        const csvText = typeof body.csvText === 'string' ? body.csvText : ''
        parsed = parsePlansCsv(csvText, scopeRaw, planCutoffYear())
      }
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error, code: parsed.code })
        return
      }
      const published = getPublishedCatalog(db, 'plans')
      const draft = getDraftCatalog(db, 'plans')
      const baseItems = draft ? draft.items : published.items
      const nextItems = mergePlansCsvGroups(
        baseItems,
        parsed.scope,
        parsed.forecastRows,
        parsed.approvalHistory,
      )
      const itemsError = validateCatalogItems('plans', nextItems)
      if (itemsError) {
        res.status(400).json({ error: 'CSV 数据校验未通过：' + itemsError, code: 'BAD_CSV_ITEMS' })
        return
      }
      const metaParsed = parseCatalogMetaInput(body)
      if (!metaParsed.ok) {
        res.status(400).json({ error: metaParsed.error, code: 'BAD_META' })
        return
      }
      const meta = saveCatalogDraft(db, 'plans', nextItems, metaParsed.meta, user.id)
      const updatedCount = parsed.forecastCount + parsed.approvalCount
      writeAudit(db, user.id, 'catalog_csv_import', {
        key: 'plans',
        scope: parsed.scope,
        format: importFormat,
        ...(importFileName ? { fileName: importFileName } : {}),
        importedRows: parsed.importedRows,
        forecastCount: parsed.forecastCount,
        approvalCount: parsed.approvalCount,
        updatedCount,
        addedCount: 0,
        totalCount: nextItems.length,
        batch: meta.batch,
      })
      res.json({
        ok: true,
        importedRows: parsed.importedRows,
        updatedCount,
        addedCount: 0,
        totalCount: nextItems.length,
        scope: parsed.scope,
        format: importFormat,
        ...(importFileName ? { fileName: importFileName } : {}),
        forecastCount: parsed.forecastCount,
        approvalCount: parsed.approvalCount,
        meta,
      })
      return
    }
    if (key !== 'units' && key !== 'hualong') {
      res.status(400).json({ error: '当前仅支持机组（units）、华龙（hualong）与规划（plans）CSV 批量导入', code: 'BAD_KEY' })
      return
    }
    const body = (req.body ?? {}) as Record<string, unknown>
    const csvText = typeof body.csvText === 'string' ? body.csvText : ''
    const parsedRows = parseCsvRows(csvText)
    if (parsedRows.length === 0) {
      res.status(400).json({ error: 'CSV 内容为空或缺少数据行', code: 'EMPTY_CSV' })
      return
    }
    const published = getPublishedCatalog(db, key)
    const baseItems = Array.isArray(published.items) ? published.items : []
    const byId = new Map<string, Record<string, unknown>>()
    for (const raw of baseItems) {
      if (isPlainObject(raw) && typeof raw.id === 'string') {
        byId.set(raw.id, { ...raw })
      }
    }
    let updatedCount = 0
    let addedCount = 0
    for (let i = 0; i < parsedRows.length; i++) {
      const row = parsedRows[i]
      const id = (row.id || `${key}-csv-${i + 1}`).trim()
      const existing = byId.get(id)
      if (key === 'units') {
        const status = UNIT_STATUSES.includes(row.status) ? row.status : 'operating'
        const cap = Number(row.capacityMw || row.capacity_mw || existing?.capacityMw || 1150)
        const dur = row.durationMonths !== undefined && row.durationMonths !== '' ? Number(row.durationMonths) : existing?.durationMonths ?? null
        const merged: Record<string, unknown> = {
          ...(existing || {}),
          id,
          name: row.name || String(existing?.name || id),
          country: row.country || String(existing?.country || '示例国·东海'),
          status,
          reactor: row.reactor || String(existing?.reactor || 'PWR'),
          model: row.model || String(existing?.model || 'HPR1000'),
          modelShort: row.modelShort || row.model || String(existing?.modelShort || 'HPR1000'),
          capacityMw: Number.isFinite(cap) ? cap : 1150,
          startDate: row.startDate || existing?.startDate || null,
          fcdDate: row.fcdDate || row.startDate || existing?.fcdDate || null,
          firstGridDate: row.firstGridDate || existing?.firstGridDate || null,
          commercialDate: row.commercialDate || existing?.commercialDate || null,
          durationMonths: dur !== null && Number.isFinite(dur) ? dur : null,
          durationKind: status === 'under_construction' ? 'elapsed' : 'final',
          lat: Number.isFinite(Number(row.lat)) && row.lat !== '' ? Number(row.lat) : Number(existing?.lat ?? 28.5),
          lon: Number.isFinite(Number(row.lon)) && row.lon !== '' ? Number(row.lon) : Number(existing?.lon ?? 121.2),
        }
        if (existing) updatedCount++
        else addedCount++
        byId.set(id, merged)
      } else {
        const group = HUALONG_GROUPS.includes(row.group) ? row.group : 'hpr10'
        const pct = Number(row.completionPct ?? existing?.completionPct ?? 50)
        const merged: Record<string, unknown> = {
          ...(existing || {}),
          id,
          group,
          name: row.name || String(existing?.name || id),
          stage: row.stage || String(existing?.stage || '安装'),
          completionPct: Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 50,
          attention: ['normal', 'watch', 'alert'].includes(row.attention) ? row.attention : String(existing?.attention || 'normal'),
          attentionText: row.attentionText || String(existing?.attentionText || '正常'),
          recent: row.recent || String(existing?.recent || ''),
          next: row.next || String(existing?.next || ''),
          risk: row.risk || String(existing?.risk || ''),
          fcdMonth: row.fcdMonth !== undefined && row.fcdMonth !== '' ? Number(row.fcdMonth) : existing?.fcdMonth,
          targetPct: row.targetPct !== undefined && row.targetPct !== '' ? Number(row.targetPct) : existing?.targetPct,
          delayReason: row.delayReason || existing?.delayReason || '',
          timeline: Array.isArray(existing?.timeline) ? existing.timeline : [],
        }
        if (existing) updatedCount++
        else addedCount++
        byId.set(id, merged)
      }
    }
    const nextItems = [...byId.values()]
    const itemsError = validateCatalogItems(key, nextItems)
    if (itemsError) {
      res.status(400).json({ error: 'CSV 数据校验未通过：' + itemsError, code: 'BAD_CSV_ITEMS' })
      return
    }
    const metaParsed = parseCatalogMetaInput(body)
    if (!metaParsed.ok) {
      res.status(400).json({ error: metaParsed.error, code: 'BAD_META' })
      return
    }
    const meta = saveCatalogDraft(db, key, nextItems, metaParsed.meta, user.id)
    writeAudit(db, user.id, 'catalog_csv_import', {
      key,
      importedRows: parsedRows.length,
      updatedCount,
      addedCount,
      totalCount: nextItems.length,
      batch: meta.batch,
    })
    res.json({
      ok: true,
      importedRows: parsedRows.length,
      updatedCount,
      addedCount,
      totalCount: nextItems.length,
      meta,
    })
  })

  r.post('/catalog/:key/batches/:id/activate', (req, res) => {
    const key = String(req.params.key)
    const user = requireCatalogAccess(req, res, key)
    if (!user) return
    if (!isCatalogKey(key)) {
      res.status(400).json({ error: '未知目录', code: 'BAD_KEY' })
      return
    }
    const batchId = String(req.params.id)
    const meta = activateCatalogBatch(db, key, batchId, user.id)
    if (!meta) {
      res.status(404).json({ error: '未找到该批次', code: 'NOT_FOUND' })
      return
    }
    writeAudit(db, user.id, 'catalog_activate', { key, batchId, batch: meta.batch })
    res.json({ ok: true, meta })
  })

  // ---------- 专题 ----------

  r.get('/topics', (req, res) => {
    if (!requireAdmin(req, res, 'content:manage')) return
    const rows = db.prepare(`SELECT * FROM topics ORDER BY updated_at DESC`).all() as Array<
      Record<string, unknown>
    >
    res.json({ items: rows.map(mapAdminTopic), exampleBanner: EXAMPLE_BANNER })
  })

  r.put('/topics/:id', (req, res) => {
    const user = requireAdmin(req, res, 'content:manage')
    if (!user) return
    const id = String(req.params.id || '').trim() || randomUUID()
    const body = req.body ?? {}
    const existing = db
      .prepare(
        `SELECT id, status, title, summary, applicability, boundary, body, related_practice_ids,
                stage_id, metrics_json, steps_json, hero_icon, hero_image_data, attachments_json
         FROM topics WHERE id = ?`,
      )
      .get(id) as Record<string, unknown> | undefined
    const now = new Date().toISOString()
    let status: string
    if (!existing) {
      status = 'draft'
      const rawTitle = pickString(body.title, '')
      const title = rawTitle === '' ? '未命名示例专题' : rawTitle
      const summary = pickString(body.summary, '')
      const applicability = pickString(body.applicability, '')
      const boundary = pickString(body.boundary, '')
      const topicBody = pickString(body.body, '')
      const relatedIds = Array.isArray(body.relatedPracticeIds)
        ? body.relatedPracticeIds.map((x: unknown) => text(x))
        : []
      const stageId = pickString(body.stageId, 'install')
      const metricsJson = JSON.stringify(Array.isArray(body.metrics) ? body.metrics : [])
      const stepsJson = JSON.stringify(Array.isArray(body.steps) ? body.steps : [])
      const heroIcon = pickString(body.heroIcon, 'open-top')
      const heroImageData = typeof body.heroImageData === 'string' && body.heroImageData.startsWith('data:image/')
        ? body.heroImageData
        : null
      const attachmentsJson = JSON.stringify(Array.isArray(body.attachments) ? body.attachments : [])
      db.prepare(
        `INSERT INTO topics (
          id, title, summary, applicability, boundary, body, related_practice_ids,
          stage_id, metrics_json, steps_json, hero_icon, hero_image_data, attachments_json,
          status, is_seed, is_example, updated_at, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 0, 1, ?, ?)`,
      ).run(
        id,
        title,
        summary,
        applicability,
        boundary,
        topicBody,
        JSON.stringify(relatedIds),
        stageId,
        metricsJson,
        stepsJson,
        heroIcon,
        heroImageData,
        attachmentsJson,
        now,
        user.id,
      )
    } else {
      // 局部更新：只更新内容字段，不改 status（忽略 body.status）；
      // 未提供（undefined 或 null）的字段保留原值
      status = String(existing.status ?? '')
      const title = pickString(body.title, String(existing.title ?? ''))
      const summary = pickString(body.summary, String(existing.summary ?? ''))
      const applicability = pickString(body.applicability, String(existing.applicability ?? ''))
      const boundary = pickString(body.boundary, String(existing.boundary ?? ''))
      const topicBody = pickString(body.body, String(existing.body ?? ''))
      const relatedIds =
        body.relatedPracticeIds === undefined || body.relatedPracticeIds === null
          ? parseStringArray(existing.related_practice_ids)
          : Array.isArray(body.relatedPracticeIds)
            ? body.relatedPracticeIds.map((x: unknown) => text(x))
            : parseStringArray(body.relatedPracticeIds)
      const stageId = pickString(body.stageId, String(existing.stage_id || ''))
      const metricsJson =
        body.metrics === undefined || body.metrics === null
          ? String(existing.metrics_json || '[]')
          : JSON.stringify(Array.isArray(body.metrics) ? body.metrics : [])
      const stepsJson =
        body.steps === undefined || body.steps === null
          ? String(existing.steps_json || '[]')
          : JSON.stringify(Array.isArray(body.steps) ? body.steps : [])
      const heroIcon = pickString(body.heroIcon, String(existing.hero_icon || 'open-top'))
      const heroImageData =
        body.heroImageData === undefined
          ? existing.hero_image_data == null
            ? null
            : String(existing.hero_image_data)
          : typeof body.heroImageData === 'string' && body.heroImageData.startsWith('data:image/')
            ? body.heroImageData
            : null
      const attachmentsJson =
        body.attachments === undefined || body.attachments === null
          ? String(existing.attachments_json || '[]')
          : JSON.stringify(Array.isArray(body.attachments) ? body.attachments : [])
      db.prepare(
        `UPDATE topics SET title = ?, summary = ?, applicability = ?, boundary = ?, body = ?, related_practice_ids = ?,
                           stage_id = ?, metrics_json = ?, steps_json = ?, hero_icon = ?, hero_image_data = ?, attachments_json = ?,
                           updated_at = ?, updated_by = ?
         WHERE id = ?`,
      ).run(
        title,
        summary,
        applicability,
        boundary,
        topicBody,
        JSON.stringify(relatedIds),
        stageId,
        metricsJson,
        stepsJson,
        heroIcon,
        heroImageData,
        attachmentsJson,
        now,
        user.id,
        id,
      )
    }
    writeAudit(db, user.id, 'topic_save', { id, created: !existing, status })
    res.json({ ok: true, id, status })
  })

  // ---------- 关键链介绍 ----------

  r.get('/critical-chain', (req, res) => {
    if (!requireAdmin(req, res, 'content:manage')) return
    res.json(getCriticalChain(db))
  })

  r.put('/critical-chain', (req, res) => {
    const user = requireAdmin(req, res, 'content:manage')
    if (!user) return
    writeCatalogDoc(db, 'critical_chain', req.body ?? {}, user.id)
    writeAudit(db, user.id, 'critical_chain_update', {})
    res.json({ ok: true })
  })

  // ---------- 经验反馈 / 良好实践 ----------

  r.get('/practices', (req, res) => {
    if (!requireAdmin(req, res, 'content:manage')) return
    const rows = db
      .prepare(
        `SELECT id, title, kind, status, updated_at, author_display, reject_reason
         FROM practices ORDER BY updated_at DESC`,
      )
      .all() as Array<Record<string, unknown>>
    res.json({
      items: rows.map((row) => ({
        id: String(row.id),
        title: String(row.title ?? ''),
        kind: String(row.kind || 'good_practice'),
        status: String(row.status ?? ''),
        updatedAt: String(row.updated_at ?? ''),
        authorDisplay: String(row.author_display ?? ''),
        rejectReason: row.reject_reason == null ? null : String(row.reject_reason),
      })),
    })
  })

  r.get('/practices/:id', (req, res) => {
    if (!requireAdmin(req, res, 'content:manage')) return
    const row = db.prepare(`SELECT * FROM practices WHERE id = ?`).get(String(req.params.id)) as
      | Record<string, unknown>
      | undefined
    if (!row) {
      res.status(404).json({ error: '未找到', code: 'NOT_FOUND' })
      return
    }
    res.json({
      item: {
        id: String(row.id),
        title: String(row.title ?? ''),
        kind: String(row.kind || 'good_practice'),
        stageTags: parseStringArray(row.stage_tags),
        problem: String(row.problem ?? ''),
        approach: String(row.approach ?? ''),
        conditions: String(row.conditions ?? ''),
        effect: String(row.effect ?? ''),
        sourceType: String(row.source_type ?? ''),
        authorDisplay: String(row.author_display ?? ''),
        status: String(row.status ?? ''),
        rejectReason: row.reject_reason == null ? null : String(row.reject_reason),
        likeCount: Number(row.like_count ?? 0),
        commentCount: Number(row.comment_count ?? 0),
        relatedTopicId: row.related_topic_id == null ? null : String(row.related_topic_id),
        updatedAt: String(row.updated_at ?? ''),
      },
      exampleBanner: EXAMPLE_BANNER,
    })
  })

  r.put('/practices/:id', (req, res) => {
    const user = requireAdmin(req, res, 'content:manage')
    if (!user) return
    const id = String(req.params.id)
    const row = db.prepare(`SELECT * FROM practices WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined
    if (!row) {
      res.status(404).json({ error: '未找到', code: 'NOT_FOUND' })
      return
    }
    const body = req.body ?? {}
    const kind =
      body.kind === undefined || body.kind === null
        ? String(row.kind || 'good_practice')
        : text(body.kind)
    if (kind !== 'experience' && kind !== 'good_practice') {
      res.status(400).json({
        error: 'kind 仅支持 experience 或 good_practice',
        code: 'BAD_KIND',
      })
      return
    }
    const title = pickString(body.title, String(row.title ?? ''))
    const stageTags =
      body.stageTags === undefined
        ? parseStringArray(row.stage_tags)
        : Array.isArray(body.stageTags)
          ? body.stageTags.map((x: unknown) => text(x))
          : parseStringArray(body.stageTags)
    const problem = pickString(body.problem, String(row.problem ?? ''))
    const approach = pickString(body.approach, String(row.approach ?? ''))
    const conditions = pickString(body.conditions, String(row.conditions ?? ''))
    const effect = pickString(body.effect, String(row.effect ?? ''))
    const sourceType = pickString(body.sourceType, String(row.source_type ?? ''))
    const now = new Date().toISOString()
    db.prepare(
      `UPDATE practices SET title = ?, kind = ?, stage_tags = ?, problem = ?, approach = ?, conditions = ?, effect = ?, source_type = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      title,
      kind,
      JSON.stringify(stageTags),
      problem,
      approach,
      conditions,
      effect,
      sourceType,
      now,
      id,
    )
    writeAudit(db, user.id, 'practice_edit', { id, title, kind })
    res.json({ ok: true })
  })

  // ---------- 同行动态 ----------

  r.get('/news', (req, res) => {
    if (!requireAdmin(req, res, 'content:manage')) return
    const rows = db
      .prepare(
        `SELECT id, title, category, status, updated_at, submitter_display, reject_reason
         FROM news ORDER BY updated_at DESC`,
      )
      .all() as Array<Record<string, unknown>>
    res.json({
      items: rows.map((row) => ({
        id: String(row.id),
        title: String(row.title ?? ''),
        category: String(row.category ?? ''),
        status: String(row.status ?? ''),
        updatedAt: String(row.updated_at ?? ''),
        submitterDisplay: String(row.submitter_display ?? ''),
        rejectReason: row.reject_reason == null ? null : String(row.reject_reason),
      })),
    })
  })

  r.get('/news/:id', (req, res) => {
    if (!requireAdmin(req, res, 'content:manage')) return
    const row = db.prepare(`SELECT * FROM news WHERE id = ?`).get(String(req.params.id)) as
      | Record<string, unknown>
      | undefined
    if (!row) {
      res.status(404).json({ error: '未找到', code: 'NOT_FOUND' })
      return
    }
    res.json({
      item: {
        id: String(row.id),
        category: String(row.category ?? ''),
        title: String(row.title ?? ''),
        summary: String(row.summary ?? ''),
        sourceUrl: row.source_url == null ? null : String(row.source_url),
        sourceLabel: String(row.source_label ?? ''),
        submitterDisplay: String(row.submitter_display ?? ''),
        status: String(row.status ?? ''),
        rejectReason: row.reject_reason == null ? null : String(row.reject_reason),
        likeCount: Number(row.like_count ?? 0),
        commentCount: Number(row.comment_count ?? 0),
        updatedAt: String(row.updated_at ?? ''),
      },
      exampleBanner: EXAMPLE_BANNER,
    })
  })

  r.put('/news/:id', (req, res) => {
    const user = requireAdmin(req, res, 'content:manage')
    if (!user) return
    const id = String(req.params.id)
    const row = db.prepare(`SELECT * FROM news WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined
    if (!row) {
      res.status(404).json({ error: '未找到', code: 'NOT_FOUND' })
      return
    }
    const body = req.body ?? {}
    const category = pickString(body.category, String(row.category ?? ''))
    const title = pickString(body.title, String(row.title ?? ''))
    const summary = pickString(body.summary, String(row.summary ?? ''))
    const sourceLabel = pickString(body.sourceLabel, String(row.source_label ?? ''))
    const sourceUrlText = text(body.sourceUrl).trim()
    let sourceUrl: string | null
    if (body.sourceUrl === undefined) {
      sourceUrl = row.source_url == null ? null : String(row.source_url)
    } else if (body.sourceUrl === null || sourceUrlText === '') {
      sourceUrl = null
    } else {
      sourceUrl = sourceUrlText
    }
    const now = new Date().toISOString()
    db.prepare(
      `UPDATE news SET category = ?, title = ?, summary = ?, source_label = ?, source_url = ?, updated_at = ?
       WHERE id = ?`,
    ).run(category, title, summary, sourceLabel, sourceUrl, now, id)
    writeAudit(db, user.id, 'news_edit', { id, title, category })
    res.json({ ok: true })
  })

  // ---------- 造价授权（cost:grant） ----------

  r.get('/cost-grants', (req, res) => {
    if (!requireAdmin(req, res, 'cost:grant', '造价授权由单独维护身份管理')) return
    const grants = db.prepare(`SELECT * FROM cost_grants ORDER BY subject_id`).all()
    res.json({
      identities: Object.values(DEMO_IDENTITIES).map((i) => ({
        subjectId: `demo:${i.role}`,
        displayName: i.displayName,
        role: i.role,
      })),
      grants,
      note: '授权名单维护不返回造价明细。',
    })
  })

  r.put('/cost-grants/:subjectId', (req, res) => {
    const user = requireAdmin(req, res, 'cost:grant', '造价授权由单独维护身份管理')
    if (!user) return
    const subjectId = String(req.params.subjectId)
    const rawActive = req.body?.active
    if (typeof rawActive !== 'boolean') {
      res.status(400).json({ error: 'active 需为布尔值', code: 'BAD_BODY' })
      return
    }
    const role = subjectId.startsWith('demo:') ? subjectId.slice('demo:'.length) : ''
    if (role === '' || !Object.prototype.hasOwnProperty.call(DEMO_IDENTITIES, role)) {
      res.status(400).json({ error: '未知授权对象', code: 'BAD_SUBJECT' })
      return
    }
    if (subjectId === user.id) {
      res.status(400).json({ error: '不能给自己授予造价权限', code: 'SELF_GRANT_FORBIDDEN' })
      return
    }
    const active = rawActive ? 1 : 0
    db.prepare(
      `INSERT INTO cost_grants (subject_id, granted_by, granted_at, active)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(subject_id) DO UPDATE SET active = excluded.active, granted_by = excluded.granted_by, granted_at = excluded.granted_at`,
    ).run(subjectId, user.id, new Date().toISOString(), active)
    writeAudit(db, user.id, 'cost_grant', { subjectId, active: rawActive })
    res.json({ ok: true, subjectId, active: rawActive })
  })

  // ---------- 重大事件与核安全警示（仅 content:review） ----------

  r.get('/major-events', (req, res) => {
    const user = requireAdmin(req, res, 'content:review', '仅内容审核身份可维护重大事件')
    if (!user) return
    const data = listAdminMajorEvents(db)
    res.json({ ...data, exampleBanner: EXAMPLE_BANNER })
  })

  r.put('/major-events/:type/:id', (req, res) => {
    const user = requireAdmin(req, res, 'content:review', '仅内容审核身份可维护重大事件')
    if (!user) return
    const typeRaw = String(req.params.type)
    if (typeRaw !== 'news' && typeRaw !== 'practice') {
      res.status(400).json({ error: 'type 仅支持 news 或 practice', code: 'BAD_TYPE' })
      return
    }
    const type: MajorEventType = typeRaw
    const id = String(req.params.id)
    const existing = getMajorEventRow(db, type, id)
    if (!existing) {
      res.status(404).json({ error: '未找到内容', code: 'NOT_FOUND' })
      return
    }
    if (existing.status !== 'published') {
      res.status(400).json({
        error: '仅已发布内容可设为重大事件',
        code: 'MAJOR_EVENT_NOT_PUBLISHED',
      })
      return
    }
    const body = isPlainObject(req.body) ? req.body : {}

    let enabled = existing.enabled
    if (body.enabled !== undefined) {
      if (typeof body.enabled !== 'boolean') {
        res.status(400).json({ error: 'enabled 需为布尔值', code: 'BAD_ENABLED' })
        return
      }
      enabled = body.enabled
    }
    let level = existing.level
    if (body.level !== undefined) {
      if (!isValidMajorLevel(body.level)) {
        res.status(400).json({
          error: 'level 仅支持 safety、group_warning 或 milestone',
          code: 'BAD_LEVEL',
        })
        return
      }
      level = body.level
    }
    let visibility = existing.visibility
    if (body.visibility !== undefined) {
      if (!isValidMajorVisibility(body.visibility)) {
        res.status(400).json({
          error: 'visibility 仅支持 public 或 internal',
          code: 'BAD_VISIBILITY',
        })
        return
      }
      visibility = body.visibility
    }

    const now = Date.now()
    const expiry = resolveMajorExpiryUpdate(existing.presetRaw, existing.expiresAt, body, now)
    if (!expiry.ok) {
      res.status(400).json({ error: expiry.error, code: 'BAD_EXPIRY' })
      return
    }
    let preset = expiry.preset
    let expiresAt = expiry.expiresAt
    // 置顶开启但未显式修改到期时间且原到期缺失/已过：自动按 7 天补齐，避免出现“已置顶却不生效”
    if (enabled && !expiry.touched && (!expiresAt || isPastExpiry(expiresAt, now))) {
      preset = '7d'
      expiresAt = new Date(now + 7 * 86400000).toISOString()
    }

    const before = {
      enabled: existing.enabled,
      level: existing.level,
      visibility: existing.visibility,
      preset: effectiveMajorPreset(existing.presetRaw, existing.expiresAt, now),
      expiresAt: existing.expiresAt,
    }
    const beforeActive = isMajorEventActive(existing, now)
    const nextRow: MajorEventRow = {
      ...existing,
      enabled,
      level,
      visibility,
      expiresAt,
      presetRaw: preset,
    }
    const willBeActive = isMajorEventActive(nextRow, now)
    const rows = listMajorEventRows(db, { publishedOnly: true })
    const activeCountBefore = rows.filter((r) => isMajorEventActive(r, now)).length
    if (willBeActive && !beforeActive && activeCountBefore >= MAJOR_EVENT_MAX_ACTIVE) {
      res.status(409).json({
        error: `当前生效已达上限 ${MAJOR_EVENT_MAX_ACTIVE} 条，请先将其他条目设为已过期或取消置顶`,
        code: 'MAJOR_EVENT_LIMIT',
        activeCount: activeCountBefore,
        maxActive: MAJOR_EVENT_MAX_ACTIVE,
      })
      return
    }

    const table = type === 'practice' ? 'practices' : 'news'
    db.prepare(
      `UPDATE ${table}
       SET major_event_enabled = ?, major_event_level = ?, major_event_visibility = ?,
           major_event_expires_at = ?, major_event_preset = ?
       WHERE id = ?`,
    ).run(enabled ? 1 : 0, level, visibility, expiresAt, preset || '', id)

    const list = listAdminMajorEvents(db, now)
    const item = list.items.find((it) => it.type === type && it.id === id) || null
    writeAudit(db, user.id, 'major_event_update', {
      type,
      id,
      title: existing.title,
      enabled,
      level,
      visibility,
      preset,
      expiresAt,
      before,
      activeCount: list.activeCount,
    })
    res.json({
      ok: true,
      type,
      id,
      item,
      activeCount: list.activeCount,
      maxActive: list.maxActive,
      exampleBanner: EXAMPLE_BANNER,
    })
  })

  // ---------- 审计 ----------

  r.get('/audit', (req, res) => {
    const user = requireAdmin(req, res, 'admin:enter')
    if (!user) return
    const rawLimit = Number(req.query.limit)
    const limit =
      req.query.limit === undefined || req.query.limit === '' || !Number.isFinite(rawLimit)
        ? 100
        : Math.min(200, Math.max(1, Math.floor(rawLimit)))
    // 审计脱敏：授权名单（cost_grant）仅 cost:grant 可见；造价查阅（cost_read）仅 cost:grant 或 cost:write 可见
    const canSeeGrant = hasPermission(user, 'cost:grant')
    const canSeeCostRead = canSeeGrant || hasPermission(user, 'cost:write')
    const canView = (action: string) => {
      if (action === 'cost_grant') return canSeeGrant
      if (action === 'cost_read') return canSeeCostRead
      return true
    }
    // 目录类审计若涉及造价（catalog_* 且 detail.key === 'cost'），同样仅 cost:grant 或 cost:write 可见
    type AuditRow = {
      id: string
      at: string
      actor_id: string | null
      action: string
      detail: string
    }
    const items: Array<{
      id: string
      at: string
      actorId: string | null
      action: string
      detail: Record<string, unknown>
    }> = []
    // 分批多取，按权限过滤后再截断到 limit，保持 at 倒序
    const batchSize = Math.max(limit * 2, 100)
    let offset = 0
    while (items.length < limit) {
      const rows = db
        .prepare(
          `SELECT id, at, actor_id, action, detail FROM audit_log
           ORDER BY at DESC, rowid DESC LIMIT ? OFFSET ?`,
        )
        .all(batchSize, offset) as AuditRow[]
      if (rows.length === 0) break
      for (const row of rows) {
        if (!canView(row.action)) continue
        let detail: Record<string, unknown> = {}
        try {
          const parsed = JSON.parse(String(row.detail || '{}')) as unknown
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            detail = parsed as Record<string, unknown>
          }
        } catch {
          detail = {}
        }
        if (row.action.startsWith('catalog_') && detail.key === 'cost' && !canSeeCostRead) {
          continue
        }
        items.push({
          id: row.id,
          at: row.at,
          actorId: row.actor_id == null ? null : row.actor_id,
          action: row.action,
          detail,
        })
        if (items.length >= limit) break
      }
      if (rows.length < batchSize) break
      offset += batchSize
    }
    res.json({ items })
  })

  return r
}
