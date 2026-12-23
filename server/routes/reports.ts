import { Router, type Response } from 'express'
import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { SqliteDb } from '../db/db.js'
import { config } from '../lib/config.js'
import { getUser } from '../middleware/session.js'
import { hasPermission } from '../lib/identities.js'
import { writeAudit, writeContentHistory } from '../lib/audit.js'
import type {
  ReportAdminItem,
  ReportBenchmarkItem,
  ReportCard,
  ReportCategory,
  ReportDetail,
  ReportStatus,
  ReportVisibility,
  SessionUser,
} from '../../shared/types.js'

const EXAMPLE_BANNER = '示例数据，非生产数据'
const MAX_FILE_BYTES = 20 * 1024 * 1024

const CATEGORY_LABELS: Record<ReportCategory, string> = {
  global_trend: '全球核电趋势',
  domestic_gen3: '国内三代前景',
  reactor_benchmark: '堆型与施工对标',
  policy_economics: '政策与经济性',
}
const CATEGORY_IDS = Object.keys(CATEGORY_LABELS) as ReportCategory[]

const VISIBILITY_LABELS: Record<ReportVisibility, string> = {
  public: '公开',
  internal: '内部',
  restricted: '受限',
}
const VISIBILITY_IDS = Object.keys(VISIBILITY_LABELS) as ReportVisibility[]

const STATUS_LABELS: Record<ReportStatus, string> = {
  draft: '草稿',
  pending: '待审核',
  approved: '已通过',
  published: '已发布',
  rejected: '已退回',
  withdrawn: '已撤回',
}

const FILE_TYPES: Record<string, { format: string; mime: string }> = {
  '.pdf': { format: 'PDF', mime: 'application/pdf' },
  '.ppt': { format: 'PPT', mime: 'application/vnd.ms-powerpoint' },
  '.pptx': {
    format: 'PPTX',
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
  '.doc': { format: 'DOC', mime: 'application/msword' },
  '.docx': {
    format: 'DOCX',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
}
const ALLOWED_FORMATS = new Set(['PDF', 'PPT', 'PPTX', 'DOC', 'DOCX'])

type ReportRow = Record<string, unknown>

const text = (value: unknown, fallback = '') =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : fallback

function reportFilesDir() {
  return path.join(path.dirname(config.dbPath), 'report-files')
}

function normalizeCategory(raw: unknown): ReportCategory {
  const value = text(raw)
  return (CATEGORY_IDS as string[]).includes(value) ? (value as ReportCategory) : 'global_trend'
}

function normalizeVisibility(raw: unknown): ReportVisibility {
  const value = text(raw)
  return (VISIBILITY_IDS as string[]).includes(value) ? (value as ReportVisibility) : 'internal'
}

function normalizeStatus(raw: unknown): ReportStatus {
  const value = text(raw)
  return value in STATUS_LABELS ? (value as ReportStatus) : 'draft'
}

function formatFileSize(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0)
  if (safe < 1024) return `${safe} B`
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`
  return `${(safe / (1024 * 1024)).toFixed(2)} MB`
}

function parseStringArray(raw: unknown): string[] {
  try {
    const parsed = JSON.parse(String(raw ?? '[]')) as unknown
    return Array.isArray(parsed)
      ? parsed.map((x) => text(x).trim()).filter((x) => x !== '')
      : []
  } catch {
    return []
  }
}

function parseBenchmarkItems(raw: unknown): ReportBenchmarkItem[] {
  let parsed: unknown = raw
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw)
    } catch {
      return []
    }
  }
  if (!Array.isArray(parsed)) return []
  const items: ReportBenchmarkItem[] = []
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const obj = entry as Record<string, unknown>
    const a = obj.seriesA as Record<string, unknown> | undefined
    const b = obj.seriesB as Record<string, unknown> | undefined
    if (!a || !b) continue
    const valueA = Number(a.value)
    const valueB = Number(b.value)
    if (!Number.isFinite(valueA) || !Number.isFinite(valueB)) continue
    const label = text(obj.label).trim()
    if (!label) continue
    items.push({
      label,
      unit: text(obj.unit).trim() || '示例指数',
      seriesA: { name: text(a.name).trim() || '示例 A', value: valueA },
      seriesB: { name: text(b.name).trim() || '示例 B', value: valueB },
      ...(text(obj.note).trim() ? { note: text(obj.note).trim() } : {}),
    })
  }
  return items
}

function attachmentOf(row: ReportRow) {
  if (!row.file_original_name || !row.file_storage_name) return null
  const format = (text(row.file_format) || 'PDF').toUpperCase()
  const size = Number(row.file_size ?? 0)
  return {
    fileName: text(row.file_original_name),
    format,
    mime: text(row.file_mime) || 'application/octet-stream',
    size: Number.isFinite(size) ? size : 0,
    sizeLabel: formatFileSize(size),
  }
}

function canAccessReport(user: SessionUser | null, visibility: unknown): boolean {
  const v = normalizeVisibility(visibility)
  if (v === 'public') return true
  if (v === 'internal') return Boolean(user)
  return hasPermission(user, 'reports:read_restricted')
}

function lockReasonFor(user: SessionUser | null, visibility: unknown): string | null {
  if (canAccessReport(user, visibility)) return null
  const v = normalizeVisibility(visibility)
  if (v === 'internal') return '该报告仅限登录用户阅读，请先登录后查看。'
  if (!user) return '该报告为受限报告，仅限具备受限报告阅读权限的登录用户查看。'
  return '当前身份不具备受限报告阅读权限，无法阅读、预览或下载。'
}

function mapReportBase(row: ReportRow) {
  const category = normalizeCategory(row.category)
  const visibility = normalizeVisibility(row.visibility)
  return {
    id: text(row.id),
    title: text(row.title),
    category,
    categoryLabel: CATEGORY_LABELS[category],
    org: text(row.org),
    publishYear: Number(row.publish_year ?? 0),
    pageCount: Number(row.page_count ?? 0),
    fileFormat: (text(row.file_format) || 'PDF').toUpperCase(),
    visibility,
    visibilityLabel: VISIBILITY_LABELS[visibility],
    isExample: Number(row.is_example ?? 0) === 1,
    publishedAt: row.published_at ? text(row.published_at) : null,
  }
}

function mapReportCard(row: ReportRow, user: SessionUser | null): ReportCard {
  const base = mapReportBase(row)
  const visibility = base.visibility
  const locked = !canAccessReport(user, visibility)
  if (locked) {
    return {
      ...base,
      locked,
      lockReason: lockReasonFor(user, visibility),
      summary: '',
      highlights: [],
      benchmarkItems: [],
      attachment: null,
    }
  }
  return {
    ...base,
    locked,
    lockReason: null,
    summary: text(row.summary),
    highlights: parseStringArray(row.highlights_json),
    benchmarkItems: parseBenchmarkItems(row.benchmark_json),
    attachment: attachmentOf(row),
  }
}

function previewModeOf(format: unknown): 'pdf' | 'structured' {
  return text(format).toUpperCase() === 'PDF' ? 'pdf' : 'structured'
}

function mapReportDetail(row: ReportRow, user: SessionUser | null): ReportDetail {
  const card = mapReportCard(row, user)
  const format = card.fileFormat
  return {
    ...card,
    body: card.locked ? '' : text(row.body),
    watermark: user?.watermark ?? null,
    previewMode: previewModeOf(format),
  }
}

function mapAdminItem(row: ReportRow): ReportAdminItem {
  const base = mapReportBase(row)
  const status = normalizeStatus(row.status)
  return {
    ...base,
    locked: false,
    lockReason: null,
    summary: text(row.summary),
    highlights: parseStringArray(row.highlights_json),
    benchmarkItems: parseBenchmarkItems(row.benchmark_json),
    attachment: attachmentOf(row),
    body: text(row.body),
    status,
    rejectReason: row.reject_reason == null ? null : text(row.reject_reason),
    createdBy: row.created_by == null ? null : text(row.created_by),
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at),
  }
}

function basicReportInfo(row: ReportRow) {
  const category = normalizeCategory(row.category)
  const visibility = normalizeVisibility(row.visibility)
  return {
    id: text(row.id),
    title: text(row.title),
    category,
    categoryLabel: CATEGORY_LABELS[category],
    org: text(row.org),
    publishYear: Number(row.publish_year ?? 0),
    pageCount: Number(row.page_count ?? 0),
    fileFormat: (text(row.file_format) || 'PDF').toUpperCase(),
    visibility,
    visibilityLabel: VISIBILITY_LABELS[visibility],
    isExample: Number(row.is_example ?? 0) === 1,
  }
}

function sendLocked(res: Response, row: ReportRow, user: SessionUser | null) {
  const lockReason = lockReasonFor(user, row.visibility) || '当前身份无权访问该报告。'
  res.status(403).json({
    error: lockReason,
    code: 'REPORT_LOCKED',
    locked: true,
    lockReason,
    title: text(row.title),
    visibility: normalizeVisibility(row.visibility),
    visibilityLabel: VISIBILITY_LABELS[normalizeVisibility(row.visibility)],
    report: basicReportInfo(row),
  })
}

function getPublishedReport(db: SqliteDb, id: string): ReportRow | undefined {
  return db
    .prepare(`SELECT * FROM industry_reports WHERE id = ? AND status = 'published'`)
    .get(id) as ReportRow | undefined
}

function getAnyReport(db: SqliteDb, id: string): ReportRow | undefined {
  return db.prepare(`SELECT * FROM industry_reports WHERE id = ?`).get(id) as
    | ReportRow
    | undefined
}

function reportFilePath(storageName: unknown): string | null {
  const name = text(storageName)
  if (!name || name !== path.basename(name) || /[/\\]/.test(name) || name.includes('..')) {
    return null
  }
  return path.join(reportFilesDir(), name)
}

function removeReportFile(storageName: unknown) {
  const file = reportFilePath(storageName)
  if (!file) return
  try {
    fs.rmSync(file, { force: true })
  } catch {
    /* 忽略清理失败 */
  }
}

function contentDisposition(type: 'inline' | 'attachment', fileName: string, format: string) {
  const fallback = `report.${format.toLowerCase()}`
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || fallback
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
}

function encodeWatermarkHeader(watermark: string): string {
  return encodeURIComponent(watermark)
}

/* ------------------------------ 输入校验 ------------------------------ */

function validateHighlights(raw: unknown): { ok: true; value: string[] } | { ok: false; error: string; code: string } {
  let parsed: unknown = raw
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw)
    } catch {
      return { ok: false, error: '核心结论速读格式不合法', code: 'BAD_HIGHLIGHTS' }
    }
  }
  if (!Array.isArray(parsed)) {
    return { ok: false, error: '核心结论速读必须为 2–4 条非空文本', code: 'BAD_HIGHLIGHTS' }
  }
  const values = parsed.map((x) => text(x).trim())
  if (values.length < 2 || values.length > 4) {
    return { ok: false, error: '核心结论速读必须为 2–4 条非空文本', code: 'BAD_HIGHLIGHTS' }
  }
  if (values.some((v) => v === '' || v.length > 600)) {
    return { ok: false, error: '核心结论速读每条须非空且不超过 600 字', code: 'BAD_HIGHLIGHTS' }
  }
  return { ok: true, value: values }
}

function validateBenchmark(raw: unknown): { ok: true; value: ReportBenchmarkItem[] } | { ok: false; error: string; code: string } {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: [] }
  let parsed: unknown = raw
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw)
    } catch {
      return { ok: false, error: '对标要点格式不合法', code: 'BAD_BENCHMARK' }
    }
  }
  if (!Array.isArray(parsed)) {
    return { ok: false, error: '对标要点必须为数组', code: 'BAD_BENCHMARK' }
  }
  if (parsed.length > 8) {
    return { ok: false, error: '对标要点最多 8 项', code: 'BAD_BENCHMARK' }
  }
  const items: ReportBenchmarkItem[] = []
  for (let i = 0; i < parsed.length; i++) {
    const entry = parsed[i]
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { ok: false, error: `第 ${i + 1} 项对标要点格式不合法`, code: 'BAD_BENCHMARK' }
    }
    const obj = entry as Record<string, unknown>
    const label = text(obj.label).trim()
    const unit = text(obj.unit).trim() || '示例指数'
    const a = obj.seriesA as Record<string, unknown> | undefined
    const b = obj.seriesB as Record<string, unknown> | undefined
    if (!label || !a || !b) {
      return { ok: false, error: `第 ${i + 1} 项对标要点缺少指标名或对比系列`, code: 'BAD_BENCHMARK' }
    }
    const nameA = text(a.name).trim()
    const nameB = text(b.name).trim()
    const valueA = Number(a.value)
    const valueB = Number(b.value)
    if (!nameA || !nameB || !Number.isFinite(valueA) || !Number.isFinite(valueB)) {
      return { ok: false, error: `第 ${i + 1} 项对标要点的系列名称或数值不合法`, code: 'BAD_BENCHMARK' }
    }
    const note = text(obj.note).trim()
    items.push({
      label,
      unit,
      seriesA: { name: nameA, value: valueA },
      seriesB: { name: nameB, value: valueB },
      ...(note ? { note } : {}),
    })
  }
  return { ok: true, value: items }
}

interface ParsedReportFields {
  title: string
  category: ReportCategory
  org: string
  publishYear: number
  pageCount: number
  fileFormat: string
  visibility: ReportVisibility
  summary: string
  highlights: string[]
  benchmarkItems: ReportBenchmarkItem[]
  body: string
}

type FieldResult =
  | { ok: true; value: ParsedReportFields }
  | { ok: false; error: string; code: string }

function validateFields(
  source: Record<string, unknown>,
  existing?: ReportRow,
): FieldResult {
  const has = (key: string) => Object.prototype.hasOwnProperty.call(source, key)
  const pick = (key: string, fallback: string) => (has(key) ? text(source[key]).trim() : fallback)

  const title = pick('title', existing ? text(existing.title) : '')
  if (!title || title.length > 200) {
    return { ok: false, error: '报告标题不能为空且不超过 200 字', code: 'BAD_TITLE' }
  }
  const org = pick('org', existing ? text(existing.org) : '')
  if (!org || org.length > 120) {
    return { ok: false, error: '出品机构不能为空且不超过 120 字', code: 'BAD_ORG' }
  }
  const categoryRaw = has('category') ? text(source.category).trim() : existing ? text(existing.category) : ''
  if (!(CATEGORY_IDS as string[]).includes(categoryRaw)) {
    return { ok: false, error: '报告分类不合法', code: 'BAD_CATEGORY' }
  }
  const visibilityRaw = has('visibility')
    ? text(source.visibility).trim()
    : existing
      ? text(existing.visibility)
      : ''
  if (!(VISIBILITY_IDS as string[]).includes(visibilityRaw)) {
    return { ok: false, error: '可见范围不合法', code: 'BAD_VISIBILITY' }
  }
  const yearRaw = has('publishYear')
    ? source.publishYear
    : has('publish_year')
      ? source.publish_year
      : existing
        ? existing.publish_year
        : undefined
  const publishYear = Number(yearRaw)
  if (!Number.isInteger(publishYear) || publishYear < 1900 || publishYear > 2100) {
    return { ok: false, error: '发布年份须为 1900–2100 的整数', code: 'BAD_YEAR' }
  }
  const pageRaw = has('pageCount')
    ? source.pageCount
    : has('page_count')
      ? source.page_count
      : existing
        ? existing.page_count
        : undefined
  const pageCount = Number(pageRaw)
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 100000) {
    return { ok: false, error: '页数须为正整数', code: 'BAD_PAGES' }
  }
  const formatRaw = has('fileFormat')
    ? text(source.fileFormat).trim().toUpperCase()
    : existing
      ? text(existing.file_format).toUpperCase()
      : 'PDF'
  const fileFormat = formatRaw || 'PDF'
  if (!ALLOWED_FORMATS.has(fileFormat)) {
    return { ok: false, error: '文件格式仅支持 PDF / PPT / PPTX / DOC / DOCX', code: 'BAD_FORMAT' }
  }
  const summary = has('summary')
    ? text(source.summary).trim()
    : existing
      ? text(existing.summary)
      : ''
  if (!summary || summary.length > 4000) {
    return { ok: false, error: '报告简介不能为空且不超过 4000 字', code: 'BAD_SUMMARY' }
  }
  let highlights: string[]
  if (has('highlights')) {
    const parsed = validateHighlights(source.highlights)
    if (!parsed.ok) return parsed
    highlights = parsed.value
  } else if (existing) {
    highlights = parseStringArray(existing.highlights_json)
    if (highlights.length < 2 || highlights.length > 4) {
      return { ok: false, error: '核心结论速读必须为 2–4 条非空文本', code: 'BAD_HIGHLIGHTS' }
    }
  } else {
    return { ok: false, error: '核心结论速读必须为 2–4 条非空文本', code: 'BAD_HIGHLIGHTS' }
  }
  let benchmarkItems: ReportBenchmarkItem[]
  if (has('benchmarkItems') || has('benchmarkItems_json') || has('benchmarkItemsJson')) {
    const raw = has('benchmarkItems')
      ? source.benchmarkItems
      : has('benchmarkItems_json')
        ? source.benchmarkItems_json
        : source.benchmarkItemsJson
    const parsed = validateBenchmark(raw)
    if (!parsed.ok) return parsed
    benchmarkItems = parsed.value
  } else if (existing) {
    benchmarkItems = parseBenchmarkItems(existing.benchmark_json)
  } else {
    benchmarkItems = []
  }
  const body = has('body')
    ? text(source.body)
    : existing
      ? text(existing.body)
      : ''
  if (body.length > 200000) {
    return { ok: false, error: '报告正文过长', code: 'BAD_BODY' }
  }
  return {
    ok: true,
    value: {
      title,
      category: categoryRaw as ReportCategory,
      org,
      publishYear,
      pageCount,
      fileFormat,
      visibility: visibilityRaw as ReportVisibility,
      summary,
      highlights,
      benchmarkItems,
      body,
    },
  }
}

interface ParsedFile {
  buffer: Buffer
  ext: string
  format: string
  mime: string
  originalName: string
  size: number
}

type FileResult =
  | { ok: true; value: ParsedFile }
  | { ok: false; status: number; error: string; code: string }

function parseFilePayload(body: Record<string, unknown>): FileResult {
  const originalName = text(body.fileName ?? body.file_original_name).trim()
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
      error: '仅支持 .pdf / .ppt / .pptx / .doc / .docx 文件',
      code: 'BAD_FILE_TYPE',
    }
  }
  const ext = originalName.slice(dot).toLowerCase()
  const typeInfo = FILE_TYPES[ext]
  if (!typeInfo) {
    return {
      ok: false,
      status: 400,
      error: '仅支持 .pdf / .ppt / .pptx / .doc / .docx 文件',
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
  if (buffer.length > MAX_FILE_BYTES) {
    return {
      ok: false,
      status: 413,
      error: '上传文件超过 20MB 限制',
      code: 'FILE_TOO_LARGE',
    }
  }
  return {
    ok: true,
    value: {
      buffer,
      ext,
      format: typeInfo.format,
      mime: typeInfo.mime,
      originalName,
      size: buffer.length,
    },
  }
}

function storeUploadedFile(file: ParsedFile) {
  const dir = reportFilesDir()
  fs.mkdirSync(dir, { recursive: true })
  const storageName = `${randomUUID()}${file.ext}`
  fs.writeFileSync(path.join(dir, storageName), file.buffer)
  return { storageName, dir }
}

/* ------------------------------ 公开接口 ------------------------------ */

export function reportsRouter(db: SqliteDb) {
  const r = Router()

  r.get('/', (req, res) => {
    const user = getUser(req)
    const rows = db
      .prepare(
        `SELECT * FROM industry_reports WHERE status = 'published'
         ORDER BY COALESCE(published_at, created_at) DESC, created_at DESC`,
      )
      .all() as ReportRow[]

    const years = [...new Set(rows.map((row) => Number(row.publish_year)).filter((y) => Number.isFinite(y)))]
      .sort((a, b) => b - a)
    const orgs = [...new Set(rows.map((row) => text(row.org)).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, 'zh-CN'),
    )

    const categoryFilter = text(req.query.category).trim()
    const yearRaw = text(req.query.year).trim()
    const yearFilter = yearRaw ? Number(yearRaw) : NaN
    const orgFilter = text(req.query.org).trim()
    const q = text(req.query.q).trim().toLowerCase()
    const featured = text(req.query.featured) === '1'

    const entries = rows.map((row) => ({ row, card: mapReportCard(row, user) }))
    const filtered = entries.filter(({ row, card }) => {
      if (categoryFilter && categoryFilter !== 'all' && card.category !== categoryFilter) return false
      if (yearRaw && Number.isFinite(yearFilter) && card.publishYear !== yearFilter) return false
      if (orgFilter && card.org !== orgFilter) return false
      if (q) {
        // 无权报告只检索基础书架元信息，避免通过关键词探测敏感正文
        const haystack = card.locked
          ? [
              card.title,
              card.org,
              card.categoryLabel,
              String(card.publishYear),
              card.fileFormat,
              card.visibilityLabel,
            ]
              .join(' ')
              .toLowerCase()
          : [
              card.title,
              card.org,
              card.categoryLabel,
              String(card.publishYear),
              card.fileFormat,
              card.visibilityLabel,
              card.summary,
              card.highlights.join(' '),
              text(row.body),
            ]
              .join(' ')
              .toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })

    const cards = (featured ? filtered.slice(0, 3) : filtered).map((entry) => entry.card)
    res.json({
      items: cards,
      total: filtered.length,
      categories: CATEGORY_IDS.map((id) => ({ id, label: CATEGORY_LABELS[id] })),
      years,
      orgs,
      watermark: user?.watermark ?? null,
      exampleBanner: EXAMPLE_BANNER,
      loginHint: user ? null : '登录后可阅读内部报告；受限报告需具备受限报告阅读权限。',
    })
  })

  r.get('/:id', (req, res) => {
    const user = getUser(req)
    const row = getPublishedReport(db, String(req.params.id))
    if (!row) {
      res.status(404).json({ error: '报告不存在或尚未发布', code: 'NOT_FOUND' })
      return
    }
    if (!canAccessReport(user, row.visibility)) {
      sendLocked(res, row, user)
      return
    }
    const item = mapReportDetail(row, user)
    if (normalizeVisibility(row.visibility) === 'restricted' && user) {
      writeAudit(db, user.id, 'report_read_restricted', {
        reportId: item.id,
        title: item.title,
        visibility: item.visibility,
        watermark: user.watermark,
      })
    }
    res.json({
      item,
      watermark: item.watermark,
      exampleBanner: EXAMPLE_BANNER,
    })
  })

  r.get('/:id/preview', (req, res) => {
    const user = getUser(req)
    const row = getPublishedReport(db, String(req.params.id))
    if (!row) {
      res.status(404).json({ error: '报告不存在或尚未发布', code: 'NOT_FOUND' })
      return
    }
    if (!canAccessReport(user, row.visibility)) {
      sendLocked(res, row, user)
      return
    }
    const filePath = reportFilePath(row.file_storage_name)
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: '报告文件缺失，请联系管理员重新上传', code: 'FILE_MISSING' })
      return
    }
    const format = (text(row.file_format) || 'PDF').toUpperCase()
    const originalName = text(row.file_original_name) || `report.${format.toLowerCase()}`
    const watermark = user?.watermark ?? null
    if (format === 'PDF') {
      const buffer = fs.readFileSync(filePath)
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', contentDisposition('inline', originalName, 'PDF'))
      res.setHeader('Content-Length', String(buffer.length))
      res.setHeader('Cache-Control', 'private, no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      if (watermark) {
        res.setHeader('X-Report-Watermark', encodeWatermarkHeader(watermark))
        res.setHeader('X-Report-Watermark-Encoding', 'uri')
      }
      writeAudit(db, user?.id ?? null, 'report_preview', {
        reportId: text(row.id),
        title: text(row.title),
        visibility: normalizeVisibility(row.visibility),
        format,
        previewMode: 'pdf',
        watermark,
      })
      res.send(buffer)
      return
    }
    const detail = mapReportDetail(row, user)
    writeAudit(db, user?.id ?? null, 'report_preview', {
      reportId: detail.id,
      title: detail.title,
      visibility: detail.visibility,
      format,
      previewMode: 'structured',
      watermark,
    })
    res.json({
      previewMode: 'structured',
      report: detail,
      watermark,
      notice:
        '内网离线结构化预览：PPT / Word 原文不上传任何第三方服务，仅在本地面板展示核心结论与要点。',
      exampleBanner: EXAMPLE_BANNER,
    })
  })

  r.get('/:id/download', (req, res) => {
    const user = getUser(req)
    const row = getPublishedReport(db, String(req.params.id))
    if (!row) {
      res.status(404).json({ error: '报告不存在或尚未发布', code: 'NOT_FOUND' })
      return
    }
    if (!canAccessReport(user, row.visibility)) {
      sendLocked(res, row, user)
      return
    }
    const filePath = reportFilePath(row.file_storage_name)
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: '报告文件缺失，请联系管理员重新上传', code: 'FILE_MISSING' })
      return
    }
    const buffer = fs.readFileSync(filePath)
    const format = (text(row.file_format) || 'PDF').toUpperCase()
    const originalName = text(row.file_original_name) || `report.${format.toLowerCase()}`
    const watermark = user?.watermark ?? null
    res.setHeader('Content-Type', text(row.file_mime) || 'application/octet-stream')
    res.setHeader('Content-Disposition', contentDisposition('attachment', originalName, format))
    res.setHeader('Content-Length', String(buffer.length))
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (watermark) {
      res.setHeader('X-Report-Watermark', encodeWatermarkHeader(watermark))
      res.setHeader('X-Report-Watermark-Encoding', 'uri')
    }
    writeAudit(db, user?.id ?? null, 'report_download', {
      reportId: text(row.id),
      title: text(row.title),
      visibility: normalizeVisibility(row.visibility),
      format,
      fileName: originalName,
      size: buffer.length,
      watermark,
    })
    res.send(buffer)
  })

  return r
}

/* ------------------------------ 后台接口 ------------------------------ */

const TRANSITIONS: Record<
  string,
  { next: ReportStatus; from: ReportStatus[] }
> = {
  submit: { next: 'pending', from: ['draft', 'rejected', 'withdrawn'] },
  approve: { next: 'approved', from: ['pending'] },
  publish: { next: 'published', from: ['approved'] },
  reject: { next: 'rejected', from: ['pending', 'approved'] },
  withdraw: { next: 'withdrawn', from: ['pending', 'approved', 'published'] },
  revise: { next: 'draft', from: ['rejected', 'withdrawn'] },
}

export function adminReportsRouter(db: SqliteDb) {
  const r = Router()
  // 允许上传 20MB 文件（Base64 后约 27MB）；该路由挂载在全局 2MB JSON 解析之前
  r.use(express.json({ limit: '30mb' }))
  r.use((req, res, next) => {
    const user = getUser(req)
    if (
      !user ||
      (!hasPermission(user, 'content:manage') && !hasPermission(user, 'content:review'))
    ) {
      res.status(403).json({
        error: '权限不足或未登录（仅内容管理/审核身份可访问行业报告后台）',
        code: 'FORBIDDEN',
      })
      return
    }
    next()
  })

  r.get('/', (_req, res) => {
    const rows = db
      .prepare(`SELECT * FROM industry_reports ORDER BY updated_at DESC, created_at DESC`)
      .all() as ReportRow[]
    res.json({ items: rows.map(mapAdminItem), exampleBanner: EXAMPLE_BANNER })
  })

  r.get('/:id', (req, res) => {
    const row = getAnyReport(db, String(req.params.id))
    if (!row) {
      res.status(404).json({ error: '报告不存在', code: 'NOT_FOUND' })
      return
    }
    res.json({ item: mapAdminItem(row), exampleBanner: EXAMPLE_BANNER })
  })

  r.post('/', (req, res) => {
    const user = getUser(req) as SessionUser
    const body = (req.body ?? {}) as Record<string, unknown>
    const fieldsResult = validateFields(body)
    if (!fieldsResult.ok) {
      res.status(400).json({ error: fieldsResult.error, code: fieldsResult.code })
      return
    }
    const fields = fieldsResult.value
    let uploaded: ParsedFile | null = null
    if (body.fileBase64 !== undefined || body.fileName !== undefined) {
      const parsedFile = parseFilePayload(body)
      if (!parsedFile.ok) {
        res.status(parsedFile.status).json({ error: parsedFile.error, code: parsedFile.code })
        return
      }
      uploaded = parsedFile.value
    }
    const id = randomUUID()
    const now = new Date().toISOString()
    let stored: { storageName: string; dir: string } | null = null
    if (uploaded) {
      try {
        stored = storeUploadedFile(uploaded)
      } catch {
        res.status(500).json({ error: '报告文件保存失败', code: 'FILE_STORE_FAILED' })
        return
      }
    }
    try {
      db.prepare(
        `INSERT INTO industry_reports (
          id, title, category, org, publish_year, page_count, file_format, visibility,
          summary, highlights_json, benchmark_json, body,
          file_storage_name, file_original_name, file_mime, file_size,
          status, reject_reason, is_example, created_by, created_at, updated_at, published_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', NULL, 0, ?, ?, ?, NULL)`,
      ).run(
        id,
        fields.title,
        fields.category,
        fields.org,
        fields.publishYear,
        fields.pageCount,
        uploaded ? uploaded.format : fields.fileFormat,
        fields.visibility,
        fields.summary,
        JSON.stringify(fields.highlights),
        JSON.stringify(fields.benchmarkItems),
        fields.body,
        stored?.storageName ?? null,
        uploaded?.originalName ?? null,
        uploaded?.mime ?? null,
        uploaded?.size ?? null,
        user.id,
        now,
        now,
      )
    } catch (err) {
      if (stored) removeReportFile(stored.storageName)
      throw err
    }
    writeAudit(db, user.id, 'report_create', {
      reportId: id,
      title: fields.title,
      category: fields.category,
      visibility: fields.visibility,
      status: 'draft',
      hasFile: Boolean(uploaded),
      ...(uploaded ? { fileName: uploaded.originalName, format: uploaded.format, size: uploaded.size } : {}),
    })
    const row = getAnyReport(db, id) as ReportRow
    res.status(201).json({ ok: true, id, item: mapAdminItem(row) })
  })

  r.put('/:id', (req, res) => {
    const user = getUser(req) as SessionUser
    const id = String(req.params.id)
    const row = getAnyReport(db, id)
    if (!row) {
      res.status(404).json({ error: '报告不存在', code: 'NOT_FOUND' })
      return
    }
    const body = (req.body ?? {}) as Record<string, unknown>
    const fieldsResult = validateFields(body, row)
    if (!fieldsResult.ok) {
      res.status(400).json({ error: fieldsResult.error, code: fieldsResult.code })
      return
    }
    const fields = fieldsResult.value
    let uploaded: ParsedFile | null = null
    if (body.fileBase64 !== undefined) {
      const parsedFile = parseFilePayload(body)
      if (!parsedFile.ok) {
        res.status(parsedFile.status).json({ error: parsedFile.error, code: parsedFile.code })
        return
      }
      uploaded = parsedFile.value
    }
    const now = new Date().toISOString()
    const oldStorage = text(row.file_storage_name)
    let stored: { storageName: string; dir: string } | null = null
    if (uploaded) {
      try {
        stored = storeUploadedFile(uploaded)
      } catch {
        res.status(500).json({ error: '报告文件保存失败', code: 'FILE_STORE_FAILED' })
        return
      }
    }
    try {
      if (uploaded && stored) {
        db.prepare(
          `UPDATE industry_reports SET
            title = ?, category = ?, org = ?, publish_year = ?, page_count = ?, file_format = ?,
            visibility = ?, summary = ?, highlights_json = ?, benchmark_json = ?, body = ?,
            file_storage_name = ?, file_original_name = ?, file_mime = ?, file_size = ?,
            updated_at = ?
           WHERE id = ?`,
        ).run(
          fields.title,
          fields.category,
          fields.org,
          fields.publishYear,
          fields.pageCount,
          uploaded.format,
          fields.visibility,
          fields.summary,
          JSON.stringify(fields.highlights),
          JSON.stringify(fields.benchmarkItems),
          fields.body,
          stored.storageName,
          uploaded.originalName,
          uploaded.mime,
          uploaded.size,
          now,
          id,
        )
      } else {
        db.prepare(
          `UPDATE industry_reports SET
            title = ?, category = ?, org = ?, publish_year = ?, page_count = ?, file_format = ?,
            visibility = ?, summary = ?, highlights_json = ?, benchmark_json = ?, body = ?,
            updated_at = ?
           WHERE id = ?`,
        ).run(
          fields.title,
          fields.category,
          fields.org,
          fields.publishYear,
          fields.pageCount,
          fields.fileFormat,
          fields.visibility,
          fields.summary,
          JSON.stringify(fields.highlights),
          JSON.stringify(fields.benchmarkItems),
          fields.body,
          now,
          id,
        )
      }
    } catch (err) {
      if (stored) removeReportFile(stored.storageName)
      throw err
    }
    if (uploaded && stored && oldStorage && oldStorage !== stored.storageName) {
      removeReportFile(oldStorage)
    }
    writeAudit(db, user.id, 'report_update', {
      reportId: id,
      title: fields.title,
      category: fields.category,
      visibility: fields.visibility,
      status: normalizeStatus(row.status),
      fileReplaced: Boolean(uploaded),
    })
    const updated = getAnyReport(db, id) as ReportRow
    res.json({ ok: true, item: mapAdminItem(updated) })
  })

  r.post('/:id/file', (req, res) => {
    const user = getUser(req) as SessionUser
    const id = String(req.params.id)
    const row = getAnyReport(db, id)
    if (!row) {
      res.status(404).json({ error: '报告不存在', code: 'NOT_FOUND' })
      return
    }
    const body = (req.body ?? {}) as Record<string, unknown>
    const parsedFile = parseFilePayload(body)
    if (!parsedFile.ok) {
      res.status(parsedFile.status).json({ error: parsedFile.error, code: parsedFile.code })
      return
    }
    const uploaded = parsedFile.value
    let stored: { storageName: string; dir: string }
    try {
      stored = storeUploadedFile(uploaded)
    } catch {
      res.status(500).json({ error: '报告文件保存失败', code: 'FILE_STORE_FAILED' })
      return
    }
    const oldStorage = text(row.file_storage_name)
    const now = new Date().toISOString()
    try {
      db.prepare(
        `UPDATE industry_reports SET
          file_storage_name = ?, file_original_name = ?, file_mime = ?, file_size = ?,
          file_format = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        stored.storageName,
        uploaded.originalName,
        uploaded.mime,
        uploaded.size,
        uploaded.format,
        now,
        id,
      )
    } catch (err) {
      removeReportFile(stored.storageName)
      throw err
    }
    if (oldStorage && oldStorage !== stored.storageName) removeReportFile(oldStorage)
    writeAudit(db, user.id, 'report_upload', {
      reportId: id,
      title: text(row.title),
      fileName: uploaded.originalName,
      format: uploaded.format,
      size: uploaded.size,
    })
    const updated = getAnyReport(db, id) as ReportRow
    res.json({ ok: true, item: mapAdminItem(updated) })
  })

  r.post('/:id/transition', (req, res) => {
    const user = getUser(req) as SessionUser
    const id = String(req.params.id)
    const row = getAnyReport(db, id)
    if (!row) {
      res.status(404).json({ error: '报告不存在', code: 'NOT_FOUND' })
      return
    }
    const body = (req.body ?? {}) as Record<string, unknown>
    const action = text(body.action).trim()
    const reason = text(body.reason).trim()
    const transition = TRANSITIONS[action]
    if (!transition) {
      res.status(400).json({ error: '未知状态操作', code: 'BAD_ACTION' })
      return
    }
    const from = normalizeStatus(row.status)
    if (!transition.from.includes(from)) {
      res.status(409).json({
        error: `当前状态 ${STATUS_LABELS[from]} 不能执行该操作`,
        code: 'BAD_STATE',
      })
      return
    }
    if (action === 'reject' && !reason) {
      res.status(400).json({ error: '退回必须填写原因', code: 'REASON_REQUIRED' })
      return
    }
    if (action === 'publish' && !row.file_storage_name) {
      res.status(409).json({
        error: '发布前请先上传报告文件（PDF / PPT / Word）',
        code: 'FILE_REQUIRED',
      })
      return
    }
    const to = transition.next
    const now = new Date().toISOString()
    const publishedAt = action === 'publish' ? now : row.published_at ?? null
    db.prepare(
      `UPDATE industry_reports SET
        status = ?, reject_reason = ?, updated_at = ?, published_at = ?
       WHERE id = ?`,
    ).run(to, action === 'reject' ? reason : null, now, publishedAt, id)
    writeContentHistory(db, {
      targetType: 'report',
      targetId: id,
      actorId: user.id,
      action,
      fromStatus: from,
      toStatus: to,
      note: reason || null,
    })
    writeAudit(db, user.id, 'report_transition', {
      reportId: id,
      title: text(row.title),
      action,
      from,
      to,
      ...(reason ? { reason } : {}),
    })
    const updated = getAnyReport(db, id) as ReportRow
    res.json({ ok: true, id, status: to, item: mapAdminItem(updated) })
  })

  return r
}
