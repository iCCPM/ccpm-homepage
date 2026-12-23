/**
 * 三平三高三优：校验归一化、文件上传校验、xlsx 预览解析与本地受控文件存储。
 * 全部为本地离线处理，禁止任何外网请求与第三方转换服务。
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import * as XLSX from 'xlsx'
import type { SqliteDb } from '../db/db.js'
import { config } from './config.js'
import {
  METHODOLOGY_CALC_EXTS,
  METHODOLOGY_DIMENSION_IDS,
  METHODOLOGY_FORMAT_LABELS,
  METHODOLOGY_KIND_LABELS,
  METHODOLOGY_MAX_UPLOAD_BYTES,
  METHODOLOGY_POLICY_EXTS,
  cloneDefaultDimensions,
  formatFileSizeLabel,
  isMethodologyFileKind,
  isMethodologyGateId,
  isMethodologyVisibility,
  isSafeInternalHref,
  methodologyGroupOf,
} from '../../shared/three-principles.js'
import type {
  MethodologyAchievement,
  MethodologyCase,
  MethodologyDimension,
  MethodologyFileFormat,
  MethodologyFileKind,
  MethodologyFileMeta,
  MethodologyFileRecord,
  MethodologyMetricPoint,
  MethodologyPayload,
} from '../../shared/three-principles.js'

export const text = (v: unknown, fallback = ''): string =>
  typeof v === 'string' ? v : typeof v === 'number' ? String(v) : fallback

export interface MethodologyFileRow {
  id: string
  storage_name: string
  original_name: string
  format: string
  kind: string
  mime: string
  size: number
  created_by: string | null
  created_at: string
}

export function normalizeMethodologyFormat(raw: unknown): MethodologyFileFormat {
  const value = text(raw).toUpperCase()
  if (value === 'PDF' || value === 'DOC' || value === 'DOCX' || value === 'XLSX') return value
  return 'PDF'
}

export function previewModeOfFormat(format: MethodologyFileFormat): 'pdf' | 'xlsx' | 'word' {
  if (format === 'PDF') return 'pdf'
  if (format === 'XLSX') return 'xlsx'
  return 'word'
}

export function mapMethodologyFileRecord(row: MethodologyFileRow): MethodologyFileRecord {
  const kind: MethodologyFileKind = row.kind === 'calc' ? 'calc' : 'policy'
  const format = normalizeMethodologyFormat(row.format)
  const size = Number(row.size) || 0
  return {
    id: row.id,
    kind,
    kindLabel: METHODOLOGY_KIND_LABELS[kind],
    fileName: row.original_name,
    format,
    formatLabel: METHODOLOGY_FORMAT_LABELS[format],
    mime: row.mime || 'application/octet-stream',
    size,
    sizeLabel: formatFileSizeLabel(size),
    previewMode: previewModeOfFormat(format),
    createdAt: row.created_at,
    createdBy: row.created_by ?? null,
  }
}

export function pickFileMeta(record: MethodologyFileRecord, restricted = false): MethodologyFileMeta {
  return {
    id: record.id,
    kind: record.kind,
    kindLabel: record.kindLabel,
    fileName: record.fileName,
    format: record.format,
    formatLabel: record.formatLabel,
    mime: record.mime,
    size: record.size,
    sizeLabel: record.sizeLabel,
    previewMode: record.previewMode,
    ...(restricted ? { restricted: true } : {}),
  }
}

/* ------------------------------ 文件存储 ------------------------------ */

export function methodologyFilesDir(): string {
  return path.join(path.dirname(config.dbPath), 'methodology-files')
}

export function methodologyFilePath(storageName: unknown): string | null {
  const name = text(storageName)
  if (!name || name !== path.basename(name) || /[/\\]/.test(name) || name.includes('..')) {
    return null
  }
  return path.join(methodologyFilesDir(), name)
}

export function removeMethodologyFile(storageName: unknown) {
  const file = methodologyFilePath(storageName)
  if (!file) return
  try {
    fs.rmSync(file, { force: true })
  } catch {
    /* 忽略清理失败 */
  }
}

export function contentDispositionFor(
  type: 'inline' | 'attachment',
  fileName: string,
  format: string,
) {
  const fallback = `methodology.${format.toLowerCase()}`
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || fallback
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
}

export function listMethodologyFileRows(db: SqliteDb): MethodologyFileRow[] {
  return db
    .prepare(`SELECT * FROM methodology_files ORDER BY created_at ASC, id ASC`)
    .all() as MethodologyFileRow[]
}

export function getMethodologyFileRow(db: SqliteDb, id: string): MethodologyFileRow | undefined {
  return db.prepare(`SELECT * FROM methodology_files WHERE id = ?`).get(id) as
    | MethodologyFileRow
    | undefined
}

/* ------------------------------ 输入校验 ------------------------------ */

type Fail = { ok: false; error: string; code: string }
type Result<T> = { ok: true; value: T } | Fail

const fail = (error: string, code: string): Fail => ({ ok: false, error, code })

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function cleanTextArray(raw: unknown, maxItems: number, maxLen: number): Result<string[]> {
  if (raw === undefined || raw === null) return { ok: true, value: [] }
  if (!Array.isArray(raw)) return fail('列表字段必须为数组', 'BAD_LIST')
  const out: string[] = []
  for (const entry of raw) {
    if (typeof entry !== 'string') continue
    const value = entry.trim()
    if (!value) continue
    if (value.length > maxLen) return fail(`列表条目不能超过 ${maxLen} 字`, 'BAD_LIST')
    out.push(value)
    if (out.length > maxItems) return fail(`列表条目最多 ${maxItems} 项`, 'BAD_LIST')
  }
  return { ok: true, value: out }
}

function cleanMetricPoints(raw: unknown): Result<MethodologyMetricPoint[]> {
  if (raw === undefined || raw === null) return { ok: true, value: [] }
  if (!Array.isArray(raw)) return fail('指标必须为数组', 'BAD_METRICS')
  const out: MethodologyMetricPoint[] = []
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i]
    if (!isPlainObject(entry)) return fail(`第 ${i + 1} 项指标格式不合法`, 'BAD_METRICS')
    const label = text(entry.label).trim()
    const value = text(entry.value).trim()
    const unit = text(entry.unit).trim()
    if (!label && !value && !unit) continue
    if (!label || !value) return fail(`第 ${i + 1} 项指标缺少名称或数值`, 'BAD_METRICS')
    if (label.length > 40 || value.length > 40 || unit.length > 20) {
      return fail(`第 ${i + 1} 项指标文字过长`, 'BAD_METRICS')
    }
    out.push({ label, value, ...(unit ? { unit } : {}) })
    if (out.length > 6) return fail('指标最多 6 项', 'BAD_METRICS')
  }
  return { ok: true, value: out }
}

function cleanDimensionIds(
  raw: unknown,
  label: string,
): Result<string[]> {
  if (!Array.isArray(raw)) return fail(`${label}需要至少选择 1 个维度`, 'BAD_DIMENSION')
  const valid = new Set<string>(METHODOLOGY_DIMENSION_IDS)
  const out: string[] = []
  for (const entry of raw) {
    const id = text(entry).trim()
    if (!id || !valid.has(id)) return fail(`${label}包含未知维度`, 'BAD_DIMENSION')
    if (!out.includes(id)) out.push(id)
  }
  if (out.length === 0) return fail(`${label}需要至少选择 1 个维度`, 'BAD_DIMENSION')
  return { ok: true, value: out }
}

function cleanLink(
  rawLabel: unknown,
  rawHref: unknown,
): Result<{ linkLabel: string; linkHref: string }> {
  const href = text(rawHref).trim()
  let label = text(rawLabel).trim()
  if (!href) return { ok: true, value: { linkLabel: '', linkHref: '' } }
  if (!isSafeInternalHref(href)) {
    return fail('站内链接仅允许以 / 开头的站内路径（可带 #锚点），禁止外部地址', 'BAD_LINK')
  }
  if (label.length > 40) return fail('链接名称不能超过 40 字', 'BAD_LINK')
  if (!label) label = '查看站内落地抓手'
  return { ok: true, value: { linkLabel: label, linkHref: href } }
}

/**
 * 校验并归一化整份方法论数据（九维内涵 + 成果 + 正反案例）。
 * 成果关联的文件必须已存在于 methodology_files，且每项成果最多 1 份制度文档 + 1 份计算表格。
 */
export function validateMethodologyPayload(db: SqliteDb, raw: unknown): Result<MethodologyPayload> {
  if (!isPlainObject(raw)) return fail('提交内容格式不合法', 'BAD_PAYLOAD')

  /* 1) 九维内涵 */
  const rawDims = raw.dimensions
  if (!Array.isArray(rawDims)) return fail('九维内涵必须为数组', 'BAD_DIMENSIONS')
  const dimMap = new Map<string, Record<string, unknown>>()
  for (const item of rawDims) {
    if (!isPlainObject(item)) return fail('九维内涵条目格式不合法', 'BAD_DIMENSIONS')
    const id = text(item.id).trim()
    if (!(METHODOLOGY_DIMENSION_IDS as readonly string[]).includes(id)) {
      return fail('九维内涵包含未知维度编号', 'BAD_DIMENSIONS')
    }
    if (dimMap.has(id)) return fail('九维内涵存在重复维度', 'BAD_DIMENSIONS')
    dimMap.set(id, item)
  }
  const dimensions: MethodologyDimension[] = []
  for (const id of METHODOLOGY_DIMENSION_IDS) {
    const item = dimMap.get(id)
    if (!item) return fail('九维内涵必须完整包含全部 9 个维度', 'BAD_DIMENSIONS')
    const name = text(item.name).trim()
    const subtitle = text(item.subtitle).trim()
    const summary = text(item.summary).trim()
    if (!name || name.length > 40) return fail(`维度「${name || id}」名称不能为空且不超过 40 字`, 'BAD_DIMENSIONS')
    if (subtitle.length > 60) return fail(`维度「${name}」副标题不能超过 60 字`, 'BAD_DIMENSIONS')
    if (summary.length > 400) return fail(`维度「${name}」释义不能超过 400 字`, 'BAD_DIMENSIONS')
    const points = cleanTextArray(item.points, 8, 120)
    if (!points.ok) return points
    const link = cleanLink(item.linkLabel, item.linkHref)
    if (!link.ok) return link
    dimensions.push({
      id,
      groupId: methodologyGroupOf(id),
      name,
      subtitle,
      summary,
      points: points.value,
      linkLabel: link.value.linkLabel,
      linkHref: link.value.linkHref,
    })
  }

  /* 2) 读已有文件表用于关联校验 */
  const fileRows = listMethodologyFileRows(db)
  const fileKindById = new Map(fileRows.map((r) => [r.id, r.kind === 'calc' ? 'calc' : 'policy'] as const))

  /* 3) 成果 */
  const rawAchievements = raw.achievements
  if (!Array.isArray(rawAchievements)) return fail('成果资料必须为数组', 'BAD_ACHIEVEMENTS')
  if (rawAchievements.length > 60) return fail('成果资料最多 60 项', 'BAD_ACHIEVEMENTS')
  const achievements: MethodologyAchievement[] = []
  const achievementIds = new Set<string>()
  for (let i = 0; i < rawAchievements.length; i++) {
    const item = rawAchievements[i]
    if (!isPlainObject(item)) return fail(`第 ${i + 1} 项成果格式不合法`, 'BAD_ACHIEVEMENTS')
    const id = text(item.id).trim()
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
      return fail(`第 ${i + 1} 项成果编号不合法（仅字母、数字、短横线、下划线，1–64 位）`, 'BAD_ACHIEVEMENTS')
    }
    if (achievementIds.has(id)) return fail(`成果编号 ${id} 重复`, 'BAD_ACHIEVEMENTS')
    achievementIds.add(id)
    const title = text(item.title).trim()
    if (!title || title.length > 120) return fail(`成果 ${id} 名称不能为空且不超过 120 字`, 'BAD_ACHIEVEMENTS')
    const gate = text(item.gate).trim()
    if (!isMethodologyGateId(gate)) return fail(`成果「${title}」所属门禁不合法`, 'BAD_ACHIEVEMENTS')
    const dims = cleanDimensionIds(item.dimensionIds, `成果「${title}」`)
    if (!dims.ok) return dims
    const versionLabel = text(item.versionLabel).trim()
    if (!versionLabel || versionLabel.length > 40) {
      return fail(`成果「${title}」版本号不能为空且不超过 40 字`, 'BAD_ACHIEVEMENTS')
    }
    const publishYear = Number(item.publishYear)
    if (!Number.isInteger(publishYear) || publishYear < 2000 || publishYear > 2100) {
      return fail(`成果「${title}」发布年份须为 2000–2100 的整数`, 'BAD_ACHIEVEMENTS')
    }
    const summary = text(item.summary).trim()
    if (!summary || summary.length > 800) {
      return fail(`成果「${title}」简介不能为空且不超过 800 字`, 'BAD_ACHIEVEMENTS')
    }
    const points = cleanTextArray(item.points, 8, 160)
    if (!points.ok) return points
    const metrics = cleanMetricPoints(item.metrics)
    if (!metrics.ok) return metrics
    const visibilityRaw = text(item.visibility).trim() || 'public'
    if (!isMethodologyVisibility(visibilityRaw)) {
      return fail(`成果「${title}」可见级别不合法`, 'BAD_ACHIEVEMENTS')
    }
    if (!Array.isArray(item.fileIds)) return fail(`成果「${title}」附件编号必须为数组`, 'BAD_ACHIEVEMENTS')
    const fileIds: string[] = []
    let policyCount = 0
    let calcCount = 0
    for (const rawFileId of item.fileIds) {
      const fileId = text(rawFileId).trim()
      if (!fileId) continue
      if (fileIds.includes(fileId)) continue
      const kind = fileKindById.get(fileId)
      if (!kind) return fail(`成果「${title}」关联的文件 ${fileId} 不存在，请先上传`, 'BAD_FILE_REF')
      if (kind === 'policy') policyCount += 1
      else calcCount += 1
      if (policyCount > 1) return fail(`成果「${title}」最多关联 1 份评估制度文档`, 'BAD_FILE_REF')
      if (calcCount > 1) return fail(`成果「${title}」最多关联 1 份成熟度计算表`, 'BAD_FILE_REF')
      fileIds.push(fileId)
    }
    achievements.push({
      id,
      title,
      gate,
      dimensionIds: dims.value,
      versionLabel,
      publishYear,
      summary,
      points: points.value,
      metrics: metrics.value,
      fileIds,
      visibility: visibilityRaw,
    })
  }

  /* 4) 正反案例 */
  const rawCases = raw.cases
  if (!Array.isArray(rawCases)) return fail('正反案例必须为数组', 'BAD_CASES')
  if (rawCases.length > 60) return fail('正反案例最多 60 项', 'BAD_CASES')
  const cases: MethodologyCase[] = []
  const caseIds = new Set<string>()
  for (let i = 0; i < rawCases.length; i++) {
    const item = rawCases[i]
    if (!isPlainObject(item)) return fail(`第 ${i + 1} 个案例格式不合法`, 'BAD_CASES')
    const id = text(item.id).trim()
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
      return fail(`第 ${i + 1} 个案例编号不合法（仅字母、数字、短横线、下划线，1–64 位）`, 'BAD_CASES')
    }
    if (caseIds.has(id)) return fail(`案例编号 ${id} 重复`, 'BAD_CASES')
    caseIds.add(id)
    const type = text(item.type).trim()
    if (type !== 'positive' && type !== 'negative') {
      return fail(`案例 ${id} 类型必须为正面标杆或反面警示`, 'BAD_CASES')
    }
    const title = text(item.title).trim()
    if (!title || title.length > 120) return fail(`案例 ${id} 标题不能为空且不超过 120 字`, 'BAD_CASES')
    const dims = cleanDimensionIds(item.dimensionIds, `案例「${title}」`)
    if (!dims.ok) return dims
    const visibilityRaw = text(item.visibility).trim() || 'public'
    if (!isMethodologyVisibility(visibilityRaw)) return fail(`案例「${title}」可见级别不合法`, 'BAD_CASES')
    const projectLabel = text(item.projectLabel).trim()
    if (projectLabel.length > 80) return fail(`案例「${title}」项目标签不能超过 80 字`, 'BAD_CASES')
    const summary = text(item.summary).trim()
    if (!summary || summary.length > 800) {
      return fail(`案例「${title}」摘要不能为空且不超过 800 字`, 'BAD_CASES')
    }
    const link = cleanLink(item.linkLabel, item.linkHref)
    if (!link.ok) return link

    if (type === 'positive') {
      const approach = text(item.approach).trim()
      if (!approach || approach.length > 1000) {
        return fail(`正面案例「${title}」核心做法不能为空且不超过 1000 字`, 'BAD_CASES')
      }
      const outcomes = cleanMetricPoints(item.outcomes)
      if (!outcomes.ok) return outcomes
      const metrics = cleanMetricPoints(item.metrics)
      if (!metrics.ok) return metrics
      cases.push({
        id,
        type: 'positive',
        title,
        dimensionIds: dims.value,
        visibility: visibilityRaw,
        projectLabel,
        summary,
        approach,
        outcomes: outcomes.value,
        metrics: metrics.value,
        linkLabel: link.value.linkLabel,
        linkHref: link.value.linkHref,
        violatedRule: '',
        consequenceChain: [],
        consequence: '',
        prevention: [],
      })
    } else {
      const violatedRule = text(item.violatedRule).trim()
      if (!violatedRule || violatedRule.length > 600) {
        return fail(`反面案例「${title}」违背要求不能为空且不超过 600 字`, 'BAD_CASES')
      }
      const chain = cleanTextArray(item.consequenceChain, 8, 160)
      if (!chain.ok) return chain
      if (chain.value.length === 0) {
        return fail(`反面案例「${title}」至少填写 1 条连锁后果路径`, 'BAD_CASES')
      }
      const consequence = text(item.consequence).trim()
      if (!consequence || consequence.length > 600) {
        return fail(`反面案例「${title}」后果说明不能为空且不超过 600 字`, 'BAD_CASES')
      }
      const prevention = cleanTextArray(item.prevention, 10, 160)
      if (!prevention.ok) return prevention
      if (prevention.value.length === 0) {
        return fail(`反面案例「${title}」至少填写 1 条预防纠偏措施`, 'BAD_CASES')
      }
      cases.push({
        id,
        type: 'negative',
        title,
        dimensionIds: dims.value,
        visibility: visibilityRaw,
        projectLabel,
        summary,
        approach: '',
        outcomes: [],
        metrics: [],
        linkLabel: link.value.linkLabel,
        linkHref: link.value.linkHref,
        violatedRule,
        consequenceChain: chain.value,
        consequence,
        prevention: prevention.value,
      })
    }
  }

  return { ok: true, value: { dimensions, achievements, cases } }
}

/** 防御性读取：任何损坏或缺字段的已存数据都回退为默认九维与空列表 */
export function normalizeStoredPayload(raw: unknown): MethodologyPayload {
  if (!isPlainObject(raw)) {
    return { dimensions: cloneDefaultDimensions(), achievements: [], cases: [] }
  }
  const dimensions = Array.isArray(raw.dimensions) && raw.dimensions.length === 9
    ? (raw.dimensions as MethodologyDimension[])
    : cloneDefaultDimensions()
  return {
    dimensions,
    achievements: Array.isArray(raw.achievements) ? (raw.achievements as MethodologyAchievement[]) : [],
    cases: Array.isArray(raw.cases) ? (raw.cases as MethodologyCase[]) : [],
  }
}

/* ------------------------------ 上传解析 ------------------------------ */

export interface ParsedMethodologyFile {
  buffer: Buffer
  ext: string
  kind: MethodologyFileKind
  format: MethodologyFileFormat
  mime: string
  originalName: string
  size: number
}

export type MethodologyUploadParseResult =
  | { ok: true; value: ParsedMethodologyFile }
  | { ok: false; status: number; error: string; code: string }

function hasZipMagic(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04
}

export function parseMethodologyUpload(body: Record<string, unknown>): MethodologyUploadParseResult {
  const kind = text(body.kind).trim()
  if (!isMethodologyFileKind(kind)) {
    return { ok: false, status: 400, error: '文件类型归类必须为评估制度文档或成熟度计算表', code: 'BAD_KIND' }
  }
  const originalName = text(body.fileName).trim()
  if (!originalName) {
    return { ok: false, status: 400, error: '缺少上传文件名', code: 'FILE_NAME_REQUIRED' }
  }
  const hasControlOrColon = Array.from(originalName).some((ch) => {
    const code = ch.charCodeAt(0)
    return code < 0x20 || code === 0x7f || ch === ':'
  })
  if (
    originalName.length > 200 ||
    /[/\\]/.test(originalName) ||
    originalName.includes('..') ||
    hasControlOrColon ||
    path.basename(originalName) !== originalName
  ) {
    return {
      ok: false,
      status: 400,
      error: '文件名不合法（禁止路径分隔符、.. 或控制字符）',
      code: 'BAD_FILE_NAME',
    }
  }
  const dot = originalName.lastIndexOf('.')
  if (dot <= 0) {
    return {
      ok: false,
      status: 400,
      error: kind === 'policy' ? '评估制度文档仅支持 .pdf / .doc / .docx' : '成熟度计算表仅支持 .xlsx',
      code: 'BAD_FILE_TYPE',
    }
  }
  const ext = originalName.slice(dot).toLowerCase()
  const allowed = kind === 'policy' ? METHODOLOGY_POLICY_EXTS : METHODOLOGY_CALC_EXTS
  const typeInfo = allowed[ext]
  if (!typeInfo) {
    return {
      ok: false,
      status: 400,
      error: kind === 'policy' ? '评估制度文档仅支持 .pdf / .doc / .docx' : '成熟度计算表仅支持 .xlsx',
      code: 'BAD_FILE_TYPE',
    }
  }
  let base64 = text(body.fileBase64)
  if (!base64.trim()) {
    return { ok: false, status: 400, error: '缺少上传文件内容', code: 'FILE_REQUIRED' }
  }
  const dataUrlMatch = /^data:[^,]*;base64,/i.exec(base64)
  if (dataUrlMatch) base64 = base64.slice(dataUrlMatch[0].length)
  base64 = base64.replace(/\s+/g, '')
  if (!base64 || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    return { ok: false, status: 400, error: '文件内容不是合法的 Base64', code: 'BAD_FILE_BASE64' }
  }
  const buffer = Buffer.from(base64, 'base64')
  if (buffer.length === 0) {
    return { ok: false, status: 400, error: '上传文件不能为空', code: 'EMPTY_FILE' }
  }
  if (buffer.length > METHODOLOGY_MAX_UPLOAD_BYTES) {
    return { ok: false, status: 413, error: '上传文件超过 20MB 限制', code: 'FILE_TOO_LARGE' }
  }

  const format = typeInfo.format
  if (format === 'PDF') {
    if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
      return { ok: false, status: 400, error: 'PDF 文件魔数校验失败（文件头不是 %PDF-）', code: 'BAD_FILE_MAGIC' }
    }
  } else if (format === 'XLSX') {
    if (!hasZipMagic(buffer)) {
      return { ok: false, status: 400, error: 'Excel 计算表魔数校验失败（非 .xlsx 压缩包）', code: 'BAD_FILE_MAGIC' }
    }
    try {
      const wb = XLSX.read(buffer, { type: 'buffer' })
      if (!wb.SheetNames || wb.SheetNames.length === 0) {
        return { ok: false, status: 400, error: 'Excel 计算表不包含任何工作表', code: 'BAD_FILE_MAGIC' }
      }
    } catch {
      return { ok: false, status: 400, error: 'Excel 计算表无法解析（请另存为有效的 .xlsx）', code: 'BAD_FILE_MAGIC' }
    }
  } else if (format === 'DOCX') {
    if (!hasZipMagic(buffer) || !buffer.includes(Buffer.from('word/'))) {
      return { ok: false, status: 400, error: 'Word 文档魔数校验失败（非有效 .docx）', code: 'BAD_FILE_MAGIC' }
    }
  } else if (format === 'DOC') {
    const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
    if (buffer.length < ole.length || !buffer.subarray(0, 8).equals(ole)) {
      return { ok: false, status: 400, error: 'Word 文档魔数校验失败（非有效 .doc）', code: 'BAD_FILE_MAGIC' }
    }
  }

  return {
    ok: true,
    value: {
      buffer,
      ext,
      kind,
      format,
      mime: typeInfo.mime,
      originalName,
      size: buffer.length,
    },
  }
}

export function storeMethodologyFile(file: ParsedMethodologyFile): {
  storageName: string
  dir: string
} {
  const dir = methodologyFilesDir()
  fs.mkdirSync(dir, { recursive: true })
  const storageName = `${randomUUID()}${file.ext}`
  fs.writeFileSync(path.join(dir, storageName), file.buffer)
  return { storageName, dir }
}

/* ------------------------------ 预览解析 ------------------------------ */

const XLSX_PREVIEW_MAX_SHEETS = 6
const XLSX_PREVIEW_MAX_ROWS = 60
const XLSX_PREVIEW_MAX_COLS = 16

export function buildXlsxPreview(buffer: Buffer): {
  sheetNames: string[]
  sheets: Array<{ name: string; rows: string[][] }>
  truncated: boolean
} {
  const wb = XLSX.read(buffer, { type: 'buffer' })
  const names = wb.SheetNames || []
  const sheetNames = names.slice(0, XLSX_PREVIEW_MAX_SHEETS)
  let truncated = names.length > sheetNames.length
  const sheets: Array<{ name: string; rows: string[][] }> = []
  for (const name of sheetNames) {
    const sheet = wb.Sheets[name]
    if (!sheet) {
      sheets.push({ name, rows: [] })
      continue
    }
    const rawRows = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      raw: false,
      defval: '',
      blankrows: false,
    }) as unknown[][]
    if (rawRows.length > XLSX_PREVIEW_MAX_ROWS) truncated = true
    const rows = rawRows.slice(0, XLSX_PREVIEW_MAX_ROWS).map((row) => {
      if (!Array.isArray(row)) return [String(row ?? '')]
      if (row.length > XLSX_PREVIEW_MAX_COLS) truncated = true
      return row
        .slice(0, XLSX_PREVIEW_MAX_COLS)
        .map((cell) => (cell === null || cell === undefined ? '' : String(cell)))
    })
    sheets.push({ name, rows })
  }
  return { sheetNames, sheets, truncated }
}
