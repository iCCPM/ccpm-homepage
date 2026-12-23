/**
 * 发展规划 Excel 模板生成与导入解析：
 * - 模板默认导出 .xlsx（双 Sheet：数据 + 列名说明），与 CSV 模板同源
 * - 导入同时支持 .xlsx / .xls / .csv，仅读取第一个数据 Sheet，复用同一套表头与行级校验
 * - 全部本地处理，零外网依赖
 */
import * as XLSX from 'xlsx'
import type { PlanScope } from './plans-engine.js'
import {
  PLANS_COLUMN_DEFS,
  PLANS_CSV_HEADERS,
  PLANS_CSV_MAX_ROWS,
  PLANS_VALUE_MAX,
  buildPlansTemplateTable,
  parsePlansCsv,
  plansColumnGuides,
  validatePlansTable,
  type PlansColumnDef,
  type PlansCsvParseError,
  type PlansCsvParseErrorCode,
  type PlansCsvParseResult,
  type RawCsvRow,
} from './plans-csv.js'
import { isPlanScope } from './plans-engine.js'

export const PLANS_IMPORT_MAX_FILE_BYTES = 1_000_000

function fail(code: PlansCsvParseErrorCode, error: string): PlansCsvParseError {
  return { ok: false, status: 400, code, error }
}

function headerWidth(name: string): number {
  switch (name) {
    case 'kind':
      return 12
    case 'year':
      return 8
    case 'missingReason':
      return 42
    default:
      return 14
  }
}

function guideRows(scope: PlanScope): Array<Array<string>> {
  const isGlobal = scope === 'global'
  return [
    ['列名', '中文含义', '适用范围', '必填 / 选填', '单位', '填写说明'],
    ...plansColumnGuides(scope).map((c) => [
      c.name,
      c.label,
      c.scopeLabel,
      c.required,
      c.unit,
      c.description,
    ]),
    [
      '说明',
      '类型取值',
      isGlobal ? 'forecast' : 'forecast / approval',
      isGlobal ? '必填' : 'forecast 必填；approval 仅中国 / 中广核',
      '—',
      `数据 Sheet 首行须保留英文列名，可直接修改后回传导入；仅读取第一个数据 Sheet；最多 ${PLANS_CSV_MAX_ROWS} 行；数值上限 ${PLANS_VALUE_MAX}。`,
    ],
  ]
}

/** 生成 .xlsx 模板（数据 Sheet + 列名说明 Sheet），可直接回传导入 */
export function buildPlansTemplateXlsx(
  scope: PlanScope,
  rawGroups: unknown,
  cutoffYear: number,
): Buffer {
  const table = buildPlansTemplateTable(scope, rawGroups, cutoffYear)
  const dataSheet = XLSX.utils.aoa_to_sheet([table.headers, ...table.rows])
  dataSheet['!cols'] = table.headers.map((h) => ({ wch: headerWidth(h) }))
  // 年份与数值列统一按常规数字显示
  const guideSheet = XLSX.utils.aoa_to_sheet(guideRows(scope))
  guideSheet['!cols'] = [
    { wch: 18 },
    { wch: 18 },
    { wch: 26 },
    { wch: 28 },
    { wch: 10 },
    { wch: 64 },
  ]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, dataSheet, '数据')
  XLSX.utils.book_append_sheet(wb, guideSheet, '列名说明')
  const out = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true }) as Buffer
  return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer)
}

function cellToText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return ''
    if (Number.isInteger(value)) return String(value)
    return String(Math.round(value * 1e9) / 1e9)
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value).trim()
}

function looksZip(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04
}

function looksOle(buf: Buffer): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0 &&
    buf[4] === 0xa1 &&
    buf[5] === 0xb1 &&
    buf[6] === 0x1a &&
    buf[7] === 0xe1
  )
}

function looksMarkup(buf: Buffer): boolean {
  const head = buf.subarray(0, 512).toString('utf8').trimStart().toLowerCase()
  return head.startsWith('<?xml') || head.startsWith('<html') || head.startsWith('<!doctype html') || head.startsWith('<table')
}

function headerAliasMap(): Map<string, string> {
  const map = new Map<string, string>()
  for (const def of PLANS_COLUMN_DEFS) {
    map.set(def.name.toLowerCase(), def.name)
    map.set(def.label.toLowerCase(), def.name)
  }
  return map
}

const HEADER_ALIASES = headerAliasMap()

function normalizeExcelHeader(raw: unknown[]): string[] {
  const cells = raw.map((v) => cellToText(v))
  while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop()
  return cells.map((cell) => {
    if (cell === '') return ''
    const direct = HEADER_ALIASES.get(cell)
    if (direct) return direct
    const lower = HEADER_ALIASES.get(cell.toLowerCase())
    return lower || cell
  })
}

/** 解析 .xlsx / .xls Buffer（仅读取第一个数据 Sheet） */
export function parsePlansExcelBuffer(
  buffer: Buffer,
  scopeInput: unknown,
  cutoffYear: number,
  ext?: string,
): PlansCsvParseResult {
  if (!isPlanScope(scopeInput)) return fail('BAD_SCOPE', 'scope 需为 global、china 或 cgn')
  if (!buffer || buffer.length === 0) return fail('EMPTY_CSV', 'Excel 文件内容为空')
  if (buffer.length > PLANS_IMPORT_MAX_FILE_BYTES) {
    return fail(
      'FILE_TOO_LARGE',
      `文件大小超过上限 ${Math.round(PLANS_IMPORT_MAX_FILE_BYTES / 1024)} KB`,
    )
  }
  if (ext === 'xlsx' && !looksZip(buffer)) {
    return fail('BAD_FILE_FORMAT', '文件扩展名为 .xlsx，但内容不是有效的 Excel 工作簿（可能已损坏）')
  }
  if (ext === 'xls' && !looksOle(buffer) && !looksMarkup(buffer)) {
    return fail('BAD_FILE_FORMAT', '文件扩展名为 .xls，但内容不是有效的 Excel 工作簿（可能已损坏）')
  }
  let workbook: XLSX.WorkBook
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, raw: true })
  } catch {
    return fail('BAD_FILE_FORMAT', '无法解析 Excel 文件（文件可能已损坏或格式不受支持）')
  }
  if (!workbook || !Array.isArray(workbook.SheetNames) || workbook.SheetNames.length === 0) {
    return fail('EMPTY_CSV', 'Excel 文件不包含任何工作表')
  }
  // 只读取第一个数据 Sheet，忽略后续说明 Sheet
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]]
  if (!firstSheet) return fail('EMPTY_CSV', 'Excel 第一个工作表为空')
  let rawRows: unknown[][]
  try {
    rawRows = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
      header: 1,
      raw: true,
      defval: '',
      blankrows: false,
    })
  } catch {
    return fail('BAD_FILE_FORMAT', '无法读取 Excel 工作表内容')
  }
  const nonEmptyRows: string[][] = []
  for (const raw of rawRows) {
    if (!Array.isArray(raw)) continue
    const cells = raw.map((v) => cellToText(v))
    while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop()
    if (cells.length === 0 || cells.every((c) => c === '')) continue
    nonEmptyRows.push(cells)
  }
  if (nonEmptyRows.length === 0) return fail('EMPTY_CSV', 'Excel 工作表内容为空')
  if (nonEmptyRows.length === 1) {
    return fail('EMPTY_CSV', 'Excel 只有表头，缺少数据行')
  }
  const header = normalizeExcelHeader(nonEmptyRows[0])
  if (header.length === 0 || header.every((h) => h === '')) {
    return fail('BAD_CSV_HEADER', 'Excel 表头为空')
  }
  const dataRows = nonEmptyRows.slice(1)
  if (dataRows.length > PLANS_CSV_MAX_ROWS) {
    return fail(
      'TOO_MANY_ROWS',
      `Excel 数据行超过上限 ${PLANS_CSV_MAX_ROWS} 行（实际 ${dataRows.length} 行）`,
    )
  }
  const rows: RawCsvRow[] = dataRows.map((cells, idx) => {
    const fields = cells.slice()
    // Excel 常省略尾部空单元格：短行补空，长行保留以触发字段数不符校验
    while (fields.length < header.length) fields.push('')
    return { fields, line: idx + 2 }
  })
  return validatePlansTable(header, rows, scopeInput, cutoffYear)
}

export interface PlansUploadFileInput {
  buffer: Buffer
  fileName?: string
  fileType?: string
}

/** 按扩展名 / MIME / 文件魔数分发 .xlsx / .xls / .csv 解析 */
export function parsePlansUploadFile(
  file: PlansUploadFileInput,
  scopeInput: unknown,
  cutoffYear: number,
): PlansCsvParseResult {
  if (!isPlanScope(scopeInput)) return fail('BAD_SCOPE', 'scope 需为 global、china 或 cgn')
  const { buffer } = file
  if (!buffer || buffer.length === 0) return fail('EMPTY_CSV', '上传文件内容为空')
  if (buffer.length > PLANS_IMPORT_MAX_FILE_BYTES) {
    return fail(
      'FILE_TOO_LARGE',
      `文件大小超过上限 ${Math.round(PLANS_IMPORT_MAX_FILE_BYTES / 1024)} KB`,
    )
  }
  const fileName = String(file.fileName || '').trim()
  const fileType = String(file.fileType || '').trim().toLowerCase()
  const extMatch = /\.([a-zA-Z0-9]+)$/.exec(fileName)
  const ext = extMatch ? extMatch[1].toLowerCase() : ''
  const isExcelMime = /(spreadsheet|excel|ms-excel|officedocument\.spreadsheetml)/i.test(fileType)
  const isCsvMime = /(csv|text\/plain)/i.test(fileType)
  const isZip = looksZip(buffer)
  const isOle = looksOle(buffer)

  if (ext === 'xlsx' || ext === 'xls') {
    return parsePlansExcelBuffer(buffer, scopeInput, cutoffYear, ext)
  }
  if (ext === 'csv' || ext === 'txt') {
    return parsePlansCsv(buffer.toString('utf8'), scopeInput, cutoffYear)
  }
  if (ext !== '') {
    return fail(
      'BAD_FILE_FORMAT',
      `不支持的文件类型 .${ext}，仅支持 .xlsx、.xls 与 .csv`,
    )
  }
  if (isExcelMime || isZip || isOle) {
    return parsePlansExcelBuffer(buffer, scopeInput, cutoffYear)
  }
  if (isCsvMime) {
    return parsePlansCsv(buffer.toString('utf8'), scopeInput, cutoffYear)
  }
  // 无扩展名与 MIME：尝试按 UTF-8 CSV 解析，仍失败则给出明确格式错误
  const text = buffer.toString('utf8')
  const head = text.replace(/^\uFEFF/, '').trimStart().slice(0, 200)
  if (head.toLowerCase().startsWith('kind,') || head.toLowerCase().startsWith('kind\t')) {
    return parsePlansCsv(text, scopeInput, cutoffYear)
  }
  return fail('BAD_FILE_FORMAT', '无法识别文件格式，仅支持 .xlsx、.xls 与 .csv')
}

/** 解码前端上传的 base64（支持 data URL 前缀） */
export function decodePlansFileBase64(
  raw: unknown,
): { ok: true; buffer: Buffer } | { ok: false; error: PlansCsvParseError } {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { ok: false, error: fail('EMPTY_CSV', '上传文件内容为空') }
  }
  let text = raw.trim()
  const dataUrl = /^data:([^;,]*)(;base64)?,/i.exec(text)
  if (dataUrl) {
    if (!dataUrl[2]) {
      return { ok: false, error: fail('BAD_BASE64', '文件内容需为 base64 编码') }
    }
    text = text.slice(dataUrl[0].length)
  }
  const clean = text.replace(/\s+/g, '')
  if (clean === '' || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) {
    return { ok: false, error: fail('BAD_BASE64', '文件内容不是合法的 base64 编码') }
  }
  if (clean.length > Math.ceil((PLANS_IMPORT_MAX_FILE_BYTES * 4) / 3) + 16) {
    return {
      ok: false,
      error: fail(
        'FILE_TOO_LARGE',
        `文件大小超过上限 ${Math.round(PLANS_IMPORT_MAX_FILE_BYTES / 1024)} KB`,
      ),
    }
  }
  let buffer: Buffer
  try {
    buffer = Buffer.from(clean, 'base64')
  } catch {
    return { ok: false, error: fail('BAD_BASE64', '文件内容不是合法的 base64 编码') }
  }
  if (!buffer || buffer.length === 0) {
    return { ok: false, error: fail('EMPTY_CSV', '上传文件内容为空') }
  }
  return { ok: true, buffer }
}

export { PLANS_COLUMN_DEFS, PLANS_CSV_HEADERS }
export type { PlansColumnDef }
