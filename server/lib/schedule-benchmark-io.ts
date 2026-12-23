/**
 * 进度计划对标 Excel / CSV 模板、导出与导入解析（全部本地处理，零外网依赖）。
 * - 导入同时支持真实 .xlsx / .xls / .csv，仅读取第一个数据 Sheet
 * - 严格校验中文表头（带单位）与逐行数值，错误精确到行号与列名
 * - 仅支持「按计划编号」增量更新或新增，预览确认后写入草稿，不改前台
 */
import * as XLSX from 'xlsx'
import {
  SCHEDULE_BENCHMARK_COLUMN_DEFS,
  SCHEDULE_BENCHMARK_HEADERS,
  SCHEDULE_BENCHMARK_IMPORT_MAX_FILE_BYTES,
  SCHEDULE_BENCHMARK_MAX_ITEMS,
  SCHEDULE_BENCHMARK_MILESTONES,
  SCHEDULE_BENCHMARK_STAGES,
  formatScheduleGroupText,
  formatScheduleWorksText,
  scheduleVisibilityLabel,
} from '../../shared/schedule-benchmark.js'
import type { ScheduleBenchmarkItem } from '../../shared/schedule-benchmark.js'
import {
  normalizeScheduleBenchmarkItem,
  type ScheduleBenchmarkFieldError,
} from './schedule-benchmark.js'

export interface ScheduleBenchmarkImportRowError {
  row: number
  column: string
  message: string
}

export type ScheduleBenchmarkParseResult =
  | {
      ok: true
      format: 'xlsx' | 'xls' | 'csv'
      items: ScheduleBenchmarkItem[]
    }
  | {
      ok: false
      code:
        | 'EMPTY_FILE'
        | 'EMPTY_DATA'
        | 'BAD_FORMAT'
        | 'FILE_TOO_LARGE'
        | 'BAD_HEADER'
        | 'IMPORT_VALIDATION_FAILED'
      error: string
      errors?: ScheduleBenchmarkImportRowError[]
    }

function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return ''
}

function serializeItemRow(item: ScheduleBenchmarkItem): Array<string | number> {
  return SCHEDULE_BENCHMARK_COLUMN_DEFS.map((col) => {
    if (col.key === 'visibility') return scheduleVisibilityLabel(item.visibility)
    if (col.key === 'groupIds') return formatScheduleGroupText(item.groupIds)
    if (col.key === 'criticalWorks') return formatScheduleWorksText(item.criticalWorks)
    if (col.key === 'id' || col.key === 'name' || col.key === 'version' || col.key === 'updatedAt') {
      return String(item[col.key] ?? '')
    }
    if (col.key === 'note') return String(item.note ?? '')
    if (col.key === 'totalMonths') {
      return typeof item.totalMonths === 'number' && Number.isFinite(item.totalMonths)
        ? item.totalMonths
        : ''
    }
    const stage = SCHEDULE_BENCHMARK_STAGES.find((s) => s.id === col.key)
    if (stage) {
      const value = item.stages?.[stage.id]
      return typeof value === 'number' && Number.isFinite(value) ? value : ''
    }
    const milestone = SCHEDULE_BENCHMARK_MILESTONES.find((m) => m.id === col.key)
    if (milestone) {
      const value = item.milestones?.[milestone.id]
      return typeof value === 'number' && Number.isFinite(value) ? value : ''
    }
    return ''
  })
}

/** 当前数据 → Excel 表头 + 数据行（不含表头行） */
export function buildScheduleBenchmarkTable(items: ScheduleBenchmarkItem[]): {
  headers: string[]
  rows: Array<Array<string | number>>
} {
  return {
    headers: [...SCHEDULE_BENCHMARK_HEADERS],
    rows: items.map((item) => serializeItemRow(item)),
  }
}

export function buildScheduleBenchmarkXlsxBuffer(items: ScheduleBenchmarkItem[]): Buffer {
  const table = buildScheduleBenchmarkTable(items)
  const dataSheet = XLSX.utils.aoa_to_sheet([table.headers, ...table.rows])
  dataSheet['!cols'] = SCHEDULE_BENCHMARK_COLUMN_DEFS.map((col) => {
    if (col.key === 'id') return { wch: 16 }
    if (col.key === 'name') return { wch: 30 }
    if (col.key === 'visibility') return { wch: 20 }
    if (col.key === 'groupIds') return { wch: 32 }
    if (col.key === 'updatedAt') return { wch: 22 }
    if (col.key === 'criticalWorks') return { wch: 72 }
    if (col.key === 'note') return { wch: 44 }
    return { wch: Math.max(14, col.csvHeader.length + 4) }
  })

  const guideRows: Array<Array<string | number>> = [
    ['列名（中文表头）', '对应字段', '单位', '是否必填', '填写说明'],
    ...SCHEDULE_BENCHMARK_COLUMN_DEFS.map((col) => [
      col.csvHeader,
      String(col.key),
      col.unit,
      col.required,
      col.description,
    ]),
    [],
    [
      '说明',
      '仅读取第一个数据 Sheet；阶段之和须等于总工期与 COD，里程碑须严格递增，各阶段关键路径工作耗时之和须等于对应阶段时长；导入仅写入草稿，发布后才替换前台。',
      '',
      '',
      '示例数据，非生产数据',
    ],
  ]
  const guideSheet = XLSX.utils.aoa_to_sheet(guideRows)
  guideSheet['!cols'] = [{ wch: 38 }, { wch: 24 }, { wch: 12 }, { wch: 22 }, { wch: 90 }]

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, dataSheet, '进度计划对标')
  XLSX.utils.book_append_sheet(wb, guideSheet, '填写说明')
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}

export function buildScheduleBenchmarkCsvText(items: ScheduleBenchmarkItem[]): string {
  const table = buildScheduleBenchmarkTable(items)
  const csvCell = (value: string | number) => {
    const text = String(value ?? '')
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const lines = [table.headers, ...table.rows].map((row) => row.map(csvCell).join(','))
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

/** 解析 RFC-4180 CSV 文本，保留每条记录在原始文本中的行号（从 1 开始） */
function parseCsvRecords(text: string): Array<{ rowNumber: number; cells: string[] }> {
  const clean = text.replace(/^\uFEFF/, '')
  const rows: Array<{ rowNumber: number; cells: string[] }> = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let lineNumber = 1
  let rowStartLine = 1

  const pushRow = () => {
    row.push(field)
    field = ''
    if (row.some((cell) => cell.trim() !== '')) {
      rows.push({ rowNumber: rowStartLine, cells: row.map((cell) => cell.trim()) })
    }
    row = []
    rowStartLine = lineNumber + 1
  }

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        if (ch === '\n') lineNumber++
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field.trim())
      field = ''
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i++
      pushRow()
      lineNumber++
      rowStartLine = lineNumber
    } else {
      field += ch
    }
  }
  if (field !== '' || row.length > 0) {
    pushRow()
  }
  return rows
}

function parseTableRows(
  rawRows: Array<{ rowNumber: number; cells: unknown[] }>,
  format: 'xlsx' | 'xls' | 'csv',
): ScheduleBenchmarkParseResult {
  // 找到首个非空行作为表头
  const headerIndex = rawRows.findIndex((r) => r.cells.some((cell) => cellText(cell) !== ''))
  if (headerIndex < 0) {
    return { ok: false, code: 'EMPTY_FILE', error: '文件内容为空，未找到中文表头行' }
  }
  const headerRow = rawRows[headerIndex]
  const actualHeadersRaw = headerRow.cells.map((cell) => cellText(cell))
  while (actualHeadersRaw.length > 0 && actualHeadersRaw[actualHeadersRaw.length - 1] === '') {
    actualHeadersRaw.pop()
  }
  const expected = SCHEDULE_BENCHMARK_HEADERS
  const missing = expected.filter((h) => !actualHeadersRaw.includes(h))
  const extra = actualHeadersRaw.filter((h) => !expected.includes(h))
  const orderMismatch =
    missing.length === 0 && extra.length === 0 && actualHeadersRaw.length === expected.length
      ? actualHeadersRaw.some((h, idx) => h !== expected[idx])
      : false
  if (missing.length > 0 || extra.length > 0 || orderMismatch) {
    const parts: string[] = []
    if (missing.length > 0) parts.push(`缺少列：${missing.join('、')}`)
    if (extra.length > 0) parts.push(`多余或无法识别的列：${extra.join('、')}`)
    if (orderMismatch) parts.push('列顺序与模板不一致')
    return {
      ok: false,
      code: 'BAD_HEADER',
      error: `表头校验未通过（${parts.join('；')}）。请下载最新中文表头模板（含单位）后重新填写。`,
    }
  }

  const dataRows = rawRows.slice(headerIndex + 1)
  const nonEmptyRows = dataRows.filter((r) => r.cells.some((cell) => cellText(cell) !== ''))
  if (nonEmptyRows.length === 0) {
    return { ok: false, code: 'EMPTY_DATA', error: '表头正确但缺少数据行，请至少填写一条进度计划记录' }
  }
  if (nonEmptyRows.length > SCHEDULE_BENCHMARK_MAX_ITEMS) {
    return {
      ok: false,
      code: 'IMPORT_VALIDATION_FAILED',
      error: `数据行数 ${nonEmptyRows.length} 超过上限 ${SCHEDULE_BENCHMARK_MAX_ITEMS} 行`,
      errors: [
        {
          row: nonEmptyRows[SCHEDULE_BENCHMARK_MAX_ITEMS].rowNumber,
          column: '整行',
          message: `超过单次导入上限 ${SCHEDULE_BENCHMARK_MAX_ITEMS} 行`,
        },
      ],
    }
  }

  const items: ScheduleBenchmarkItem[] = []
  const errors: ScheduleBenchmarkImportRowError[] = []
  const seenIds = new Map<string, number>()

  for (const row of nonEmptyRows) {
    const cells = row.cells
    let lastNonEmpty = cells.length - 1
    while (lastNonEmpty >= 0 && cellText(cells[lastNonEmpty]) === '') lastNonEmpty--
    if (lastNonEmpty >= expected.length) {
      errors.push({
        row: row.rowNumber,
        column: '整行',
        message: `列数（${lastNonEmpty + 1} 列）多于表头列数（${expected.length} 列）`,
      })
      continue
    }
    const rawItem: Record<string, unknown> = {}
    SCHEDULE_BENCHMARK_COLUMN_DEFS.forEach((col, idx) => {
      const cell = cells[idx]
      rawItem[col.key] = cell === undefined ? '' : cell
    })
    const normalized = normalizeScheduleBenchmarkItem(rawItem)
    if (!normalized.ok) {
      for (const err of normalized.errors as ScheduleBenchmarkFieldError[]) {
        errors.push({ row: row.rowNumber, column: err.column, message: err.message })
      }
      continue
    }
    const item = normalized.item
    const firstRow = seenIds.get(item.id)
    if (firstRow !== undefined) {
      errors.push({
        row: row.rowNumber,
        column: '计划编号',
        message: `计划编号「${item.id}」与第 ${firstRow} 行重复`,
      })
      continue
    }
    seenIds.set(item.id, row.rowNumber)
    items.push(item)
  }

  if (errors.length > 0) {
    return {
      ok: false,
      code: 'IMPORT_VALIDATION_FAILED',
      error: `导入数据校验未通过：共 ${errors.length} 项错误（首项：第 ${errors[0].row} 行「${errors[0].column}」${errors[0].message}）`,
      errors,
    }
  }
  return { ok: true, format, items }
}

export function parseScheduleBenchmarkCsvText(csvText: string): ScheduleBenchmarkParseResult {
  if (typeof csvText !== 'string' || csvText.replace(/^\uFEFF/, '').trim() === '') {
    return { ok: false, code: 'EMPTY_FILE', error: 'CSV 内容为空' }
  }
  if (Buffer.byteLength(csvText, 'utf8') > SCHEDULE_BENCHMARK_IMPORT_MAX_FILE_BYTES) {
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      error: `文件大小超过上限 ${Math.round(SCHEDULE_BENCHMARK_IMPORT_MAX_FILE_BYTES / 1024)} KB`,
    }
  }
  const records = parseCsvRecords(csvText)
  return parseTableRows(
    records.map((r) => ({ rowNumber: r.rowNumber, cells: r.cells })),
    'csv',
  )
}

export function decodeScheduleBenchmarkFileBase64(
  raw: unknown,
):
  | { ok: true; buffer: Buffer }
  | { ok: false; code: 'BAD_FILE' | 'FILE_TOO_LARGE'; error: string } {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { ok: false, code: 'BAD_FILE', error: '缺少上传文件内容' }
  }
  let data = raw.trim()
  const comma = data.indexOf(',')
  if (data.startsWith('data:') && comma >= 0) data = data.slice(comma + 1)
  data = data.replace(/\s+/g, '')
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length % 4 === 1) {
    return { ok: false, code: 'BAD_FILE', error: '文件内容不是合法的 Base64 数据' }
  }
  const buffer = Buffer.from(data, 'base64')
  if (buffer.length === 0) {
    return { ok: false, code: 'BAD_FILE', error: '上传文件为空' }
  }
  if (buffer.length > SCHEDULE_BENCHMARK_IMPORT_MAX_FILE_BYTES) {
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      error: `文件大小超过上限 ${Math.round(SCHEDULE_BENCHMARK_IMPORT_MAX_FILE_BYTES / 1024)} KB（当前 ${Math.ceil(buffer.length / 1024)} KB）`,
    }
  }
  return { ok: true, buffer }
}

export function parseScheduleBenchmarkUploadFile(
  buffer: Buffer,
  fileName: string,
): ScheduleBenchmarkParseResult {
  const lower = String(fileName || '').trim().toLowerCase()
  const extMatch = /\.([a-z0-9]+)$/.exec(lower)
  const ext = extMatch ? extMatch[1] : ''
  if (ext !== 'xlsx' && ext !== 'xls' && ext !== 'csv') {
    return {
      ok: false,
      code: 'BAD_FORMAT',
      error: '仅支持 .xlsx、.xls 与 .csv 文件，已拦截非法文件格式',
    }
  }
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b) {
    if (ext === 'csv') {
      return {
        ok: false,
        code: 'BAD_FORMAT',
        error: '文件内容为压缩包/Excel 二进制格式，与 .csv 扩展名不符，已拦截',
      }
    }
  }
  if (buffer.length >= 8 && buffer[0] === 0xd0 && buffer[1] === 0xcf) {
    if (ext === 'csv' || ext === 'xlsx') {
      return {
        ok: false,
        code: 'BAD_FORMAT',
        error: '文件内容与扩展名不符（疑似旧版 .xls 二进制），请另存为 .xlsx 或 .csv 后重新上传',
      }
    }
  }

  if (ext === 'csv') {
    const text = buffer.toString('utf8')
    if (text.includes('\u0000')) {
      return { ok: false, code: 'BAD_FORMAT', error: '文件内容不是合法的 UTF-8 CSV 文本' }
    }
    const parsed = parseScheduleBenchmarkCsvText(text)
    return parsed.ok ? { ...parsed, format: 'csv' } : parsed
  }

  let workbook: XLSX.WorkBook
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false })
  } catch {
    return {
      ok: false,
      code: 'BAD_FORMAT',
      error: '无法解析 Excel 文件，请确认上传的是真实 .xlsx / .xls 文件',
    }
  }
  const sheetName = workbook.SheetNames?.[0]
  if (!sheetName) {
    return { ok: false, code: 'EMPTY_FILE', error: 'Excel 文件不包含任何工作表' }
  }
  const sheet = workbook.Sheets[sheetName]
  const aoa = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    raw: true,
    defval: '',
    blankrows: true,
  }) as unknown[][]
  const rows = aoa.map((cells, idx) => ({
    rowNumber: idx + 1,
    cells: Array.isArray(cells) ? cells : [],
  }))
  return parseTableRows(rows, ext === 'xls' ? 'xls' : 'xlsx')
}

export interface ScheduleBenchmarkMergeResult {
  items: ScheduleBenchmarkItem[]
  addedCount: number
  updatedCount: number
  unchangedCount: number
  totalCount: number
}

function cleanItem(item: ScheduleBenchmarkItem): ScheduleBenchmarkItem {
  return {
    id: item.id,
    name: item.name,
    groupIds: [...(item.groupIds || [])],
    version: item.version,
    updatedAt: item.updatedAt,
    totalMonths: item.totalMonths,
    stages: { ...(item.stages || { civil: 0, install: 0, commission: 0 }) },
    milestones: { ...(item.milestones || { dome: 0, coldTest: 0, hotTest: 0, fuelLoad: 0, cod: 0 }) },
    criticalWorks: (item.criticalWorks || []).map((w) => ({ ...w })),
    visibility: item.visibility,
    note: item.note ?? '',
  }
}

function comparableItem(item: ScheduleBenchmarkItem): string {
  const clean = cleanItem(item)
  // 模板/导出不回写内部工作 ID（导入时按顺序重新生成），对比时忽略 ID 以保证导出回导识别为「未变化」
  return JSON.stringify({
    ...clean,
    criticalWorks: clean.criticalWorks.map((w) => ({
      name: w.name,
      stage: w.stage,
      durationMonths: w.durationMonths,
    })),
  })
}

/** 按计划编号增量合并：已存在则更新，不存在则新增；顺序保持既有条目位置、新增追加在后 */
export function mergeScheduleBenchmarkItems(
  baseItems: ScheduleBenchmarkItem[],
  parsedItems: ScheduleBenchmarkItem[],
): ScheduleBenchmarkMergeResult {
  const merged = baseItems.map((item) => cleanItem(item))
  const indexById = new Map<string, number>()
  merged.forEach((item, idx) => indexById.set(item.id, idx))
  let addedCount = 0
  let updatedCount = 0
  let unchangedCount = 0
  for (const item of parsedItems) {
    const idx = indexById.get(item.id)
    if (idx === undefined) {
      indexById.set(item.id, merged.length)
      merged.push(item)
      addedCount++
    } else {
      if (comparableItem(merged[idx]) === comparableItem(item)) {
        unchangedCount++
      } else {
        updatedCount++
      }
      merged[idx] = item
    }
  }
  return {
    items: merged,
    addedCount,
    updatedCount,
    unchangedCount,
    totalCount: merged.length,
  }
}
