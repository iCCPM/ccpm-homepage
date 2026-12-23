/**
 * 发展规划 CSV 模板 / 校验 / 草稿合并：
 * - 三组独立模板：global（不含核准与待开工储备列）、china / cgn（含未来预测与历史核准）
 * - 严格 RFC-4180 解析与精准 400 错误码
 * - 导入仅替换目标 scope 的预测 years 与核准 approvalHistory，写入草稿，不改前台
 */
import type { PlanApprovalRecord } from '../../shared/types.js'
import {
  PLAN_SCOPE_IDS,
  PLAN_SCOPE_LABELS,
  isPlanScope,
  normalizePlanGroups,
  type PlanScope,
  type StoredPlanGroup,
} from './plans-engine.js'

export interface PlansColumnDef {
  name: string
  label: string
  scopes: PlanScope[]
  required: string
  unit: string
  description: string
}

/**
 * 规划导入/导出列元数据（与后端校验、CSV/Excel 表头、后台列名说明同源）。
 * 顺序即各组模板列顺序；global 严格不含 approvedCount / approvedGw。
 */
export const PLANS_COLUMN_DEFS: PlansColumnDef[] = [
  {
    name: 'kind',
    label: '数据类型',
    scopes: ['global', 'china', 'cgn'],
    required: '必填',
    unit: '—',
    description:
      '取值 forecast（规划预测）或 approval（历史核准，仅中国/中广核）；全球口径禁止 approval 行。',
  },
  {
    name: 'year',
    label: '年份',
    scopes: ['global', 'china', 'cgn'],
    required: '必填',
    unit: '年',
    description:
      '4 位整数年份（1900–2150）；approval 行年份不得晚于实绩截止年（未来年份须填 forecast 行）。',
  },
  {
    name: 'approvedCount',
    label: '新核准台数',
    scopes: ['china', 'cgn'],
    required: 'forecast 必填；approval 必填',
    unit: '台',
    description:
      '非负整数；仅中国/中广核模板包含此列，forecast 与 approval 行均填写；全球表不含此列（出现即 400 拦截）。',
  },
  {
    name: 'approvedGw',
    label: '新核准装机容量',
    scopes: ['china', 'cgn'],
    required: 'forecast 必填；approval 必填',
    unit: 'GW',
    description:
      '非负数（可带小数）；仅中国/中广核模板包含此列；全球表不含此列（出现即 400 拦截）。',
  },
  {
    name: 'startCount',
    label: '新开工台数',
    scopes: ['global', 'china', 'cgn'],
    required: 'forecast 必填；approval 留空',
    unit: '台',
    description: '非负整数；表示当年新开工（FCD）机组台数。',
  },
  {
    name: 'startGw',
    label: '新开工装机容量',
    scopes: ['global', 'china', 'cgn'],
    required: 'forecast 必填；approval 留空',
    unit: 'GW',
    description: '非负数（可带小数）；表示当年新开工装机容量。',
  },
  {
    name: 'commissionCount',
    label: '商运投产台数',
    scopes: ['global', 'china', 'cgn'],
    required: 'forecast 必填；approval 留空',
    unit: '台',
    description: '非负整数；表示当年投入商业运行的机组台数。',
  },
  {
    name: 'commissionGw',
    label: '商运投产装机容量',
    scopes: ['global', 'china', 'cgn'],
    required: 'forecast 必填；approval 留空',
    unit: 'GW',
    description: '非负数（可带小数）；表示当年商运投产装机容量。',
  },
  {
    name: 'missingReason',
    label: '备注 / 缺失说明',
    scopes: ['global', 'china', 'cgn'],
    required: '选填（≤200 字）',
    unit: '文本',
    description: 'forecast 行用作缺数/口径备注；approval 行用作核准备注（示例批次建议注明示例占位）。',
  },
]

export const PLANS_CSV_HEADERS: Record<PlanScope, string[]> = {
  global: PLANS_COLUMN_DEFS.filter((c) => c.scopes.includes('global')).map((c) => c.name),
  china: PLANS_COLUMN_DEFS.filter((c) => c.scopes.includes('china')).map((c) => c.name),
  cgn: PLANS_COLUMN_DEFS.filter((c) => c.scopes.includes('cgn')).map((c) => c.name),
}

export interface PlansScopeColumnGuide extends PlansColumnDef {
  /** 该口径下的适用范围中文说明 */
  scopeLabel: string
}

/** 全球口径下按列名覆写的文案：不出现核准 / 待开工储备 / approval 字样 */
const GLOBAL_COLUMN_TEXT: Record<string, { required?: string; description?: string }> = {
  kind: { description: '取值固定为 forecast（规划预测）。' },
  year: { description: '4 位整数年份（1900–2150）；未来年份填写 forecast 行。' },
  startCount: { required: '必填' },
  startGw: { required: '必填' },
  commissionCount: { required: '必填' },
  commissionGw: { required: '必填' },
  missingReason: { description: 'forecast 行用作缺数/口径备注（示例批次建议注明示例占位）。' },
}

/**
 * 按口径返回列说明（后台列名说明 / Excel 模板「列名说明」同源）。
 * global 仅 7 列且文案不含核准与储备字样；china / cgn 为 9 列。
 */
export function plansColumnGuides(scope: PlanScope): PlansScopeColumnGuide[] {
  return PLANS_COLUMN_DEFS.filter((c) => c.scopes.includes(scope)).map((c) => {
    const scopeLabel =
      scope === 'global'
        ? '全球'
        : c.scopes.includes('global')
          ? '全球 / 中国 / 中广核'
          : '中国 / 中广核'
    if (scope === 'global') {
      const t = GLOBAL_COLUMN_TEXT[c.name] || {}
      return {
        ...c,
        required: t.required ?? c.required,
        description: t.description ?? c.description,
        scopeLabel,
      }
    }
    return { ...c, scopeLabel }
  })
}

export const PLANS_CSV_MAX_ROWS = 500
export const PLANS_CSV_MAX_LENGTH = 1_000_000
export const PLANS_CSV_MAX_TEXT = 200
export const PLANS_VALUE_MAX = 1_000_000
export const PLANS_MAX_YEAR = 2150
export const PLANS_MIN_YEAR = 1900

export interface PlansCsvForecastRow {
  year: number
  approvedCount: number | null
  approvedGw: number | null
  startCount: number
  startGw: number
  commissionCount: number
  commissionGw: number
  missingReason: string | null
}

export type PlansCsvParseErrorCode =
  | 'EMPTY_CSV'
  | 'BAD_SCOPE'
  | 'BAD_CSV_HEADER'
  | 'BAD_KIND'
  | 'BAD_YEAR'
  | 'BAD_NUMBER'
  | 'NEGATIVE_VALUE'
  | 'TOO_LONG'
  | 'DUPLICATE_ROW'
  | 'GLOBAL_APPROVAL_FORBIDDEN'
  | 'MISSING_VALUE'
  | 'BAD_ROW_FIELDS'
  | 'TOO_MANY_ROWS'
  | 'BAD_FILE_FORMAT'
  | 'FILE_TOO_LARGE'
  | 'BAD_BASE64'

export interface PlansCsvParseError {
  ok: false
  status: 400
  code: PlansCsvParseErrorCode
  error: string
}

export interface PlansCsvParseSuccess {
  ok: true
  scope: PlanScope
  forecastRows: PlansCsvForecastRow[]
  approvalHistory: PlanApprovalRecord[]
  importedRows: number
  forecastCount: number
  approvalCount: number
}

export type PlansCsvParseResult = PlansCsvParseSuccess | PlansCsvParseError

function fail(code: PlansCsvParseErrorCode, error: string): PlansCsvParseError {
  return { ok: false, status: 400, code, error }
}

function csvEscape(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`
  return value
}

export interface PlansTemplateTable {
  scope: PlanScope
  cutoffYear: number
  headers: string[]
  rows: Array<Array<string | number>>
  columns: PlansColumnDef[]
}

function roundNum(n: number | null | undefined, fallback = 0): number {
  const v = n === null || n === undefined || !Number.isFinite(n) ? fallback : n
  return Math.round(v * 1000) / 1000
}

function roundCount(n: number | null | undefined, fallback = 0): number {
  const v = n === null || n === undefined || !Number.isFinite(n) ? fallback : n
  return Math.round(v)
}

/** 生成三组独立模板的二维表（CSV 与 Excel 共用同一份数据源） */
export function buildPlansTemplateTable(
  scope: PlanScope,
  rawGroups: unknown,
  cutoffYear: number,
): PlansTemplateTable {
  const groups = normalizePlanGroups(rawGroups)
  const group = groups.find((g) => g.id === scope)
  const header = PLANS_CSV_HEADERS[scope]
  const rows: Array<Array<string | number>> = []
  const futureYears = Array.from({ length: 5 }, (_, i) => cutoffYear + 1 + i)
  for (const year of futureYears) {
    const row = group?.years.find((y) => y.year === year)
    if (scope === 'global') {
      rows.push([
        'forecast',
        year,
        roundCount(row?.startCount),
        roundNum(row?.startGw),
        roundCount(row?.commissionCount),
        roundNum(row?.commissionGw),
        row?.missingReason ?? '',
      ])
    } else {
      rows.push([
        'forecast',
        year,
        roundCount(row?.approvedCount),
        roundNum(row?.approvedGw),
        roundCount(row?.startCount),
        roundNum(row?.startGw),
        roundCount(row?.commissionCount),
        roundNum(row?.commissionGw),
        row?.missingReason ?? '',
      ])
    }
  }
  if (scope !== 'global') {
    const history = group?.approvalHistory ?? []
    const historyMap = new Map<number, PlanApprovalRecord>()
    for (const rec of history) {
      if (rec.year <= cutoffYear) historyMap.set(rec.year, rec)
    }
    for (let i = 4; i >= 0; i--) {
      const y = cutoffYear - i
      if (!historyMap.has(y)) {
        historyMap.set(y, { year: y, approvedCount: 0, approvedGw: 0 })
      }
    }
    const years = Array.from(historyMap.keys()).sort((a, b) => a - b)
    for (const year of years) {
      const rec = historyMap.get(year)
      rows.push([
        'approval',
        year,
        roundCount(rec?.approvedCount),
        roundNum(rec?.approvedGw),
        '',
        '',
        '',
        '',
        rec?.note ?? '',
      ])
    }
  }
  return {
    scope,
    cutoffYear,
    headers: header,
    rows,
    columns: PLANS_COLUMN_DEFS.filter((c) => c.scopes.includes(scope)),
  }
}

/** 生成三组独立 CSV 模板（未来 5 年预测；china/cgn 另含近 5 年历史核准占位行及已有历史年份） */
export function buildPlansTemplateCsv(
  scope: PlanScope,
  rawGroups: unknown,
  cutoffYear: number,
): string {
  const table = buildPlansTemplateTable(scope, rawGroups, cutoffYear)
  const lines: string[] = [table.headers.join(',')]
  for (const row of table.rows) {
    lines.push(
      row
        .map((cell) => (typeof cell === 'number' ? String(cell) : csvEscape(cell)))
        .join(','),
    )
  }
  return lines.join('\n')
}

export interface RawCsvRow {
  fields: string[]
  line: number
}

interface ParsedCsvTable {
  header: string[]
  rows: RawCsvRow[]
}

function parseCsvTable(
  rawText: string,
): { ok: true; table: ParsedCsvTable } | { ok: false; error: PlansCsvParseError } {
  if (typeof rawText !== 'string' || rawText.length > PLANS_CSV_MAX_LENGTH) {
    if (typeof rawText === 'string' && rawText.length > PLANS_CSV_MAX_LENGTH) {
      return { ok: false, error: fail('TOO_LONG', `CSV 文本超过 ${PLANS_CSV_MAX_LENGTH} 字符上限`) }
    }
    return { ok: false, error: fail('EMPTY_CSV', 'CSV 内容为空') }
  }
  let text = rawText
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  if (text.trim() === '') return { ok: false, error: fail('EMPTY_CSV', 'CSV 内容为空') }
  const rows: RawCsvRow[] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let line = 1
  let rowStartLine = 1
  let closedQuote = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
          closedQuote = true
        }
      } else {
        if (ch === '\n') line++
        field += ch
      }
      continue
    }
    if (ch === '"') {
      if (field.trim() !== '' || closedQuote) {
        return {
          ok: false,
          error: fail('BAD_ROW_FIELDS', `第 ${line} 行：引号位置不合法（字段中间出现引号）`),
        }
      }
      inQuotes = true
      closedQuote = true
    } else if (ch === ',') {
      row.push(field.trim())
      field = ''
      closedQuote = false
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field.trim())
      if (row.some((cell) => cell !== '')) rows.push({ fields: row, line: rowStartLine })
      row = []
      field = ''
      closedQuote = false
      line++
      rowStartLine = line
    } else {
      field += ch
      if (closedQuote && ch.trim() !== '') {
        return {
          ok: false,
          error: fail('BAD_ROW_FIELDS', `第 ${line} 行：引号闭合后存在多余字符`),
        }
      }
    }
  }
  if (inQuotes) {
    return { ok: false, error: fail('BAD_ROW_FIELDS', `第 ${rowStartLine} 行：CSV 引号未闭合`) }
  }
  if (field !== '' || row.length > 0) {
    row.push(field.trim())
    if (row.some((cell) => cell !== '')) rows.push({ fields: row, line: rowStartLine })
  }
  if (!rows.length) return { ok: false, error: fail('EMPTY_CSV', 'CSV 内容为空') }
  const header = rows[0].fields
  if (rows.length < 2) {
    return { ok: false, error: fail('EMPTY_CSV', 'CSV 只有表头，缺少数据行') }
  }
  return { ok: true, table: { header, rows: rows.slice(1) } }
}

interface ParsedNumberOk {
  ok: true
  value: number
}
interface ParsedNumberErr {
  ok: false
  code: 'MISSING_VALUE' | 'BAD_NUMBER' | 'NEGATIVE_VALUE'
  message: string
}
function parseNumericField(
  raw: string,
  col: string,
  rowLine: number,
  opts: { integer: boolean },
): ParsedNumberOk | ParsedNumberErr {
  const s = raw.trim()
  if (s === '') {
    return { ok: false, code: 'MISSING_VALUE', message: `第 ${rowLine} 行：${col} 不能为空` }
  }
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s)) {
    return { ok: false, code: 'BAD_NUMBER', message: `第 ${rowLine} 行：${col} 不是合法数字「${s}」` }
  }
  const n = Number(s)
  if (!Number.isFinite(n) || Math.abs(n) > PLANS_VALUE_MAX) {
    return { ok: false, code: 'BAD_NUMBER', message: `第 ${rowLine} 行：${col} 数值超出合法范围「${s}」` }
  }
  if (n < 0) {
    return { ok: false, code: 'NEGATIVE_VALUE', message: `第 ${rowLine} 行：${col} 不能为负数「${s}」` }
  }
  if (opts.integer && !Number.isInteger(n)) {
    return { ok: false, code: 'BAD_NUMBER', message: `第 ${rowLine} 行：${col} 台数须为非负整数「${s}」` }
  }
  return { ok: true, value: n }
}

/** 解析并校验规划 CSV（scope 与 cutoffYear 决定表头与核准年份上限） */
export function parsePlansCsv(rawText: string, scopeInput: unknown, cutoffYear: number): PlansCsvParseResult {
  if (!isPlanScope(scopeInput)) return fail('BAD_SCOPE', 'scope 需为 global、china 或 cgn')
  const tableRes = parseCsvTable(rawText)
  if (!tableRes.ok) return tableRes.error
  return validatePlansTable(tableRes.table.header, tableRes.table.rows, scopeInput, cutoffYear)
}

/** 校验已解析的二维表（CSV 与 Excel 共用同一套表头/行级校验） */
export function validatePlansTable(
  headerInput: string[],
  rowsInput: RawCsvRow[],
  scopeInput: unknown,
  cutoffYear: number,
): PlansCsvParseResult {
  if (!isPlanScope(scopeInput)) return fail('BAD_SCOPE', 'scope 需为 global、china 或 cgn')
  const scope = scopeInput
  const expected = PLANS_CSV_HEADERS[scope]
  const header = headerInput.map((h) => h.trim())
  const rows = rowsInput

  if (scope === 'global') {
    const approvalCols = header.filter((h) => /approved|approval|reserve/i.test(h))
    if (approvalCols.length) {
      return fail(
        'GLOBAL_APPROVAL_FORBIDDEN',
        `全球口径不含核准与核准待开工储备列（禁止列：${approvalCols.join('、')}）`,
      )
    }
  }
  const dupHeader = header.find((h, i) => header.indexOf(h) !== i)
  if (dupHeader !== undefined) {
    return fail('BAD_CSV_HEADER', `CSV 表头存在重复列「${dupHeader}」`)
  }
  const missingCols = expected.filter((h) => !header.includes(h))
  const extraCols = header.filter((h) => !expected.includes(h))
  if (missingCols.length || extraCols.length) {
    const parts: string[] = []
    if (missingCols.length) parts.push(`缺少列：${missingCols.join('、')}`)
    if (extraCols.length) parts.push(`未知列：${extraCols.join('、')}`)
    return fail('BAD_CSV_HEADER', `CSV 表头不符（${parts.join('；')}）`)
  }
  if (rows.length > PLANS_CSV_MAX_ROWS) {
    return fail('TOO_MANY_ROWS', `CSV 数据行超过上限 ${PLANS_CSV_MAX_ROWS} 行（实际 ${rows.length} 行）`)
  }
  const colIndex = new Map<string, number>()
  header.forEach((h, i) => colIndex.set(h, i))
  const get = (fields: string[], col: string) => {
    const idx = colIndex.get(col)
    return idx === undefined ? '' : (fields[idx] ?? '').trim()
  }

  const forecastRows: PlansCsvForecastRow[] = []
  const approvalHistory: PlanApprovalRecord[] = []
  const seen = new Map<string, number>()
  const numericColsByScope: Array<{ name: string; integer: boolean }> =
    scope === 'global'
      ? [
          { name: 'startCount', integer: true },
          { name: 'startGw', integer: false },
          { name: 'commissionCount', integer: true },
          { name: 'commissionGw', integer: false },
        ]
      : [
          { name: 'approvedCount', integer: true },
          { name: 'approvedGw', integer: false },
          { name: 'startCount', integer: true },
          { name: 'startGw', integer: false },
          { name: 'commissionCount', integer: true },
          { name: 'commissionGw', integer: false },
        ]

  for (const { fields, line } of rows) {
    if (fields.length !== header.length) {
      return fail(
        'BAD_ROW_FIELDS',
        `第 ${line} 行：字段数 ${fields.length} 与表头列数 ${header.length} 不一致`,
      )
    }
    const kindRaw = get(fields, 'kind').toLowerCase()
    if (scope === 'global' && (kindRaw === 'approval' || kindRaw.startsWith('approval'))) {
      return fail('GLOBAL_APPROVAL_FORBIDDEN', `第 ${line} 行：全球口径禁止导入 kind=approval 核准记录`)
    }
    if (kindRaw !== 'forecast' && kindRaw !== 'approval') {
      return fail('BAD_KIND', `第 ${line} 行：kind 只能为 forecast 或 approval，得「${get(fields, 'kind')}」`)
    }
    const yearRaw = get(fields, 'year')
    if (!/^\d{4}$/.test(yearRaw)) {
      return fail('BAD_YEAR', `第 ${line} 行：year 需为 4 位年份，得「${yearRaw}」`)
    }
    const year = Number(yearRaw)
    if (year < PLANS_MIN_YEAR || year > PLANS_MAX_YEAR) {
      return fail('BAD_YEAR', `第 ${line} 行：year 超出合法范围 ${PLANS_MIN_YEAR}-${PLANS_MAX_YEAR}，得「${yearRaw}」`)
    }
    if (kindRaw === 'approval' && year > cutoffYear) {
      return fail(
        'BAD_YEAR',
        `第 ${line} 行：历史核准年份 ${year} 不得晚于实绩截止年 ${cutoffYear}（未来年份请填 forecast 行）`,
      )
    }
    const dedupKey = `${kindRaw}:${year}`
    if (seen.has(dedupKey)) {
      return fail(
        'DUPLICATE_ROW',
        `第 ${line} 行：kind=${kindRaw}、year=${year} 与第 ${seen.get(dedupKey)} 行重复`,
      )
    }
    seen.set(dedupKey, line)
    const missingReasonRaw = get(fields, 'missingReason')
    if (missingReasonRaw.length > PLANS_CSV_MAX_TEXT) {
      return fail(
        'TOO_LONG',
        `第 ${line} 行：missingReason 超过 ${PLANS_CSV_MAX_TEXT} 字符（实际 ${missingReasonRaw.length} 字符）`,
      )
    }
    if (kindRaw === 'approval') {
      for (const col of ['startCount', 'startGw', 'commissionCount', 'commissionGw']) {
        if (get(fields, col) !== '') {
          return fail(
            'BAD_ROW_FIELDS',
            `第 ${line} 行：kind=approval 行仅填写 approvedCount/approvedGw，${col} 须留空`,
          )
        }
      }
      const cnt = parseNumericField(get(fields, 'approvedCount'), 'approvedCount', line, { integer: true })
      if (!cnt.ok) return fail(cnt.code, cnt.message)
      const gw = parseNumericField(get(fields, 'approvedGw'), 'approvedGw', line, { integer: false })
      if (!gw.ok) return fail(gw.code, gw.message)
      approvalHistory.push({
        year,
        approvedCount: Math.round(cnt.value),
        approvedGw: Math.round(gw.value * 1000) / 1000,
        ...(missingReasonRaw ? { note: missingReasonRaw } : {}),
      })
    } else {
      const values: Record<string, number> = {}
      for (const col of numericColsByScope) {
        const parsed = parseNumericField(get(fields, col.name), col.name, line, { integer: col.integer })
        if (!parsed.ok) return fail(parsed.code, parsed.message)
        values[col.name] = parsed.value
      }
      forecastRows.push({
        year,
        approvedCount: scope === 'global' ? null : Math.round(values.approvedCount),
        approvedGw: scope === 'global' ? null : Math.round(values.approvedGw * 1000) / 1000,
        startCount: Math.round(values.startCount),
        startGw: Math.round(values.startGw * 1000) / 1000,
        commissionCount: Math.round(values.commissionCount),
        commissionGw: Math.round(values.commissionGw * 1000) / 1000,
        missingReason: missingReasonRaw || null,
      })
    }
  }
  forecastRows.sort((a, b) => a.year - b.year)
  approvalHistory.sort((a, b) => a.year - b.year)
  return {
    ok: true,
    scope,
    forecastRows,
    approvalHistory,
    importedRows: rows.length,
    forecastCount: forecastRows.length,
    approvalCount: approvalHistory.length,
  }
}

/** 以当前 draft ?? published 为底，仅替换目标 scope 的 years / approvalHistory（空库补三组壳） */
export function mergePlansCsvGroups(
  rawGroups: unknown,
  scope: PlanScope,
  forecastRows: PlansCsvForecastRow[],
  approvalHistory: PlanApprovalRecord[],
): StoredPlanGroup[] {
  let base = normalizePlanGroups(rawGroups)
  if (!base.length) {
    base = PLAN_SCOPE_IDS.map((id) => ({ id, label: PLAN_SCOPE_LABELS[id], years: [] }))
  }
  const hasTarget = base.some((g) => g.id === scope)
  if (!hasTarget) base.push({ id: scope, label: PLAN_SCOPE_LABELS[scope], years: [] })
  return base
    .map((g) => {
      if (g.id !== scope) {
        if (g.id === 'global') {
          return {
            ...g,
            years: g.years.map((y) => ({ ...y, approvedCount: null, approvedGw: null })),
          }
        }
        return g
      }
      const nextYears = forecastRows
        .map((r) => ({
          year: r.year,
          approvedCount: scope === 'global' ? null : r.approvedCount,
          approvedGw: scope === 'global' ? null : r.approvedGw,
          startCount: r.startCount,
          startGw: r.startGw,
          commissionCount: r.commissionCount,
          commissionGw: r.commissionGw,
          missingReason: r.missingReason,
        }))
        .sort((a, b) => a.year - b.year)
      const next: StoredPlanGroup = { ...g, years: nextYears }
      if (scope === 'global') {
        delete next.approvalHistory
      } else {
        next.approvalHistory = approvalHistory.map((rec) => ({
          year: rec.year,
          approvedCount: rec.approvedCount,
          approvedGw: rec.approvedGw,
          ...(rec.note ? { note: rec.note } : {}),
        }))
      }
      return next
    })
    .sort((a, b) => PLAN_SCOPE_IDS.indexOf(a.id) - PLAN_SCOPE_IDS.indexOf(b.id))
}

/** 后台 PUT / 发布前 plans 校验：返回错误原因（不含前缀），通过返回 null */
export function validatePlansCatalogItems(items: unknown, cutoffYear?: number): string | null {
  if (!Array.isArray(items)) return 'items 需为数组'
  const seenIds = new Set<string>()
  const numericFields = [
    { name: 'approvedCount', integer: true },
    { name: 'approvedGw', integer: false },
    { name: 'startCount', integer: true },
    { name: 'startGw', integer: false },
    { name: 'commissionCount', integer: true },
    { name: 'commissionGw', integer: false },
  ] as const
  const checkNum = (v: unknown, integer: boolean): 'ok' | 'type' | 'negative' | 'range' | 'integer' => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return 'type'
    if (v < 0) return 'negative'
    if (v > PLANS_VALUE_MAX) return 'range'
    if (integer && !Number.isInteger(v)) return 'integer'
    return 'ok'
  }
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    const at = `第 ${i + 1} 条`
    if (!item || typeof item !== 'object' || Array.isArray(item)) return `${at}不是对象`
    const obj = item as Record<string, unknown>
    if (typeof obj.id !== 'string' || !isPlanScope(obj.id)) {
      return `${at}规划 id 需为 global、china 或 cgn`
    }
    if (seenIds.has(obj.id)) return `${at}规划 id ${obj.id} 重复`
    seenIds.add(obj.id)
    const isGlobal = obj.id === 'global'
    if (obj.label !== undefined && (typeof obj.label !== 'string' || obj.label.length > 60)) {
      return `${at}规划 label 需为不超过 60 字符的字符串`
    }
    if (!Array.isArray(obj.years)) return `${at}规划 years 需为数组`
    const seenYears = new Set<number>()
    for (let j = 0; j < obj.years.length; j++) {
      const row = obj.years[j]
      const rowAt = `${at}规划第 ${j + 1} 个年度行`
      if (!row || typeof row !== 'object' || Array.isArray(row)) return `${rowAt}不是对象`
      const r = row as Record<string, unknown>
      if (
        typeof r.year !== 'number' ||
        !Number.isInteger(r.year) ||
        r.year < PLANS_MIN_YEAR ||
        r.year > PLANS_MAX_YEAR
      ) {
        return `${rowAt}缺少合法整数 year（${PLANS_MIN_YEAR}-${PLANS_MAX_YEAR}）`
      }
      if (seenYears.has(r.year)) return `${rowAt} year ${r.year} 重复`
      seenYears.add(r.year)
      for (const f of numericFields) {
        if (isGlobal && (f.name === 'approvedCount' || f.name === 'approvedGw')) {
          const gv = r[f.name]
          if (gv !== undefined && gv !== null) return `${rowAt} 全球口径禁止填写 ${f.name}`
          continue
        }
        const v = r[f.name]
        if (v === undefined || v === null) continue
        const st = checkNum(v, f.integer)
        if (st === 'type') return `${rowAt} ${f.name} 需为非负数字`
        if (st === 'negative') return `${rowAt} ${f.name} 不能为负数`
        if (st === 'range') return `${rowAt} ${f.name} 超过上限 ${PLANS_VALUE_MAX}`
        if (st === 'integer') return `${rowAt} ${f.name} 台数需为非负整数`
      }
      if (r.missingReason !== undefined && r.missingReason !== null) {
        if (typeof r.missingReason !== 'string') return `${rowAt} missingReason 需为字符串`
        if (r.missingReason.length > PLANS_CSV_MAX_TEXT) {
          return `${rowAt} missingReason 超过 ${PLANS_CSV_MAX_TEXT} 字符`
        }
      }
    }
    if (obj.approvalHistory !== undefined && obj.approvalHistory !== null) {
      if (isGlobal) {
        if (Array.isArray(obj.approvalHistory) && obj.approvalHistory.length > 0) {
          return `${at}全球口径禁止携带 approvalHistory 历史核准`
        }
        if (!Array.isArray(obj.approvalHistory)) return `${at}规划 approvalHistory 需为数组`
      } else if (!Array.isArray(obj.approvalHistory)) {
        return `${at}规划 approvalHistory 需为数组`
      }
      const history = Array.isArray(obj.approvalHistory) ? obj.approvalHistory : []
      const seenHistory = new Set<number>()
      for (let j = 0; j < history.length; j++) {
        const rec = history[j]
        const recAt = `${at}规划第 ${j + 1} 条核准记录`
        if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return `${recAt}不是对象`
        const h = rec as Record<string, unknown>
        if (
          typeof h.year !== 'number' ||
          !Number.isInteger(h.year) ||
          h.year < PLANS_MIN_YEAR ||
          h.year > PLANS_MAX_YEAR
        ) {
          return `${recAt}缺少合法整数 year（${PLANS_MIN_YEAR}-${PLANS_MAX_YEAR}）`
        }
        if (cutoffYear !== undefined && h.year > cutoffYear) {
          return `${recAt} year ${h.year} 不得晚于实绩截止年 ${cutoffYear}`
        }
        if (seenHistory.has(h.year)) return `${recAt} year ${h.year} 重复`
        seenHistory.add(h.year)
        for (const f of [
          { name: 'approvedCount', integer: true },
          { name: 'approvedGw', integer: false },
        ] as const) {
          const v = h[f.name]
          if (v === undefined || v === null) continue
          const st = checkNum(v, f.integer)
          if (st === 'type') return `${recAt} ${f.name} 需为非负数字`
          if (st === 'negative') return `${recAt} ${f.name} 不能为负数`
          if (st === 'range') return `${recAt} ${f.name} 超过上限 ${PLANS_VALUE_MAX}`
          if (st === 'integer') return `${recAt} ${f.name} 台数需为非负整数`
        }
        if (h.note !== undefined && h.note !== null) {
          if (typeof h.note !== 'string') return `${recAt} note 需为字符串`
          if (h.note.length > PLANS_CSV_MAX_TEXT) return `${recAt} note 超过 ${PLANS_CSV_MAX_TEXT} 字符`
        }
      }
    }
  }
  return null
}

/** 获取某 scope 当前 draft ?? published 的分组（用于模板填充） */
export function findStoredGroup(rawGroups: unknown, scope: PlanScope): StoredPlanGroup | undefined {
  return normalizePlanGroups(rawGroups).find((g) => g.id === scope)
}

export { PLAN_SCOPE_LABELS }
