/**
 * 三平三高三优：公开专题接口 + 管理后台接口。
 * - 公开侧：游客投影剥离 internal 条目；internal 直链预览/下载/案例由服务端 403 INTERNAL_ONLY 拦截；
 * - 后台侧：仅 content:review || content:manage 可访问；草稿保存不泄露前台，发布后生效，批次可切回。
 */
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { Router, type Request, type Response } from 'express'
import express from 'express'
import type { SqliteDb } from '../db/db.js'
import { getUser } from '../middleware/session.js'
import { hasPermission } from '../lib/identities.js'
import { writeAudit } from '../lib/audit.js'
import { config } from '../lib/config.js'
import {
  activateMethodologyBatch,
  getMethodologyDraft,
  getPublishedMethodology,
  insertMethodologyFileRow,
  listMethodologyBatches,
  listMethodologyFiles,
  publishMethodologyDraft,
  saveMethodologyDraft,
} from '../db/methodology-store.js'
import {
  buildXlsxPreview,
  contentDispositionFor,
  getMethodologyFileRow,
  listMethodologyFileRows,
  mapMethodologyFileRecord,
  methodologyFilePath,
  parseMethodologyUpload,
  pickFileMeta,
  removeMethodologyFile,
  storeMethodologyFile,
  text,
  validateMethodologyPayload,
} from '../lib/methodology.js'
import {
  METHODOLOGY_GATES,
  METHODOLOGY_GROUPS,
  THREE_PRINCIPLES_KEY,
  cloneDefaultDimensions,
} from '../../shared/three-principles.js'
import type {
  MethodologyAchievement,
  MethodologyPublicResponse,
} from '../../shared/three-principles.js'

const EXAMPLE_BANNER = '示例数据，非生产数据'

/* ------------------------------ 公开接口 ------------------------------ */

export function methodologyRouter(db: SqliteDb) {
  const r = Router()

  r.get('/three-principles', (req, res) => {
    const user = getUser(req)
    const doc = getPublishedMethodology(db)
    const viewer = { loggedIn: Boolean(user), role: user?.role ?? null }
    const loginHint = user
      ? null
      : '内部成果、内部文件与内部案例仅登录内部人员可见；游客直链访问将被服务端拦截。'

    if (!doc) {
      const empty: MethodologyPublicResponse = {
        dimensions: [],
        achievements: [],
        cases: [],
        groups: METHODOLOGY_GROUPS,
        gates: METHODOLOGY_GATES,
        viewer,
        hiddenInternalCount: 0,
        exampleBanner: EXAMPLE_BANNER,
        loginHint,
        catalog: {
          key: THREE_PRINCIPLES_KEY,
          batch: null,
          updatedAt: '',
          updatedBy: null,
          isExample: true,
        },
      }
      res.json(empty)
      return
    }

    const fileRows = new Map(listMethodologyFileRows(db).map((row) => [row.id, row]))
    let hiddenAchievements = 0
    let hiddenCases = 0

    const achievements: MethodologyAchievement[] = []
    for (const item of doc.payload.achievements) {
      const internal = item.visibility === 'internal'
      if (internal && !user) {
        hiddenAchievements += 1
        continue
      }
      const files = (item.fileIds || [])
        .map((fileId) => {
          const row = fileRows.get(fileId)
          if (!row) return null
          return pickFileMeta(mapMethodologyFileRecord(row), internal)
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
      achievements.push({ ...item, files })
    }

    const cases = doc.payload.cases.filter((item) => {
      if (item.visibility === 'internal' && !user) {
        hiddenCases += 1
        return false
      }
      return true
    })

    const body: MethodologyPublicResponse = {
      dimensions: doc.payload.dimensions,
      achievements,
      cases,
      groups: METHODOLOGY_GROUPS,
      gates: METHODOLOGY_GATES,
      viewer,
      hiddenInternalCount: hiddenAchievements + hiddenCases,
      exampleBanner: EXAMPLE_BANNER,
      loginHint,
      catalog: { ...doc.meta, key: THREE_PRINCIPLES_KEY, isExample: true },
    }
    res.setHeader('Cache-Control', 'private, no-store')
    res.json(body)
  })

  r.get('/three-principles/cases/:caseId', (req, res) => {
    const user = getUser(req)
    const doc = getPublishedMethodology(db)
    const caseId = String(req.params.caseId)
    const item = doc?.payload.cases.find((c) => c.id === caseId)
    if (!doc || !item) {
      res.status(404).json({ error: '案例不存在或尚未发布', code: 'NOT_FOUND' })
      return
    }
    if (item.visibility === 'internal' && !user) {
      res.status(403).json({
        error: '该案例为内部警示，仅登录内部人员可见，请先登录。',
        code: 'INTERNAL_ONLY',
      })
      return
    }
    if (item.visibility === 'internal' && user) {
      writeAudit(db, user.id, 'methodology_case_view', {
        caseId: item.id,
        title: item.title,
        visibility: 'internal',
      })
    }
    res.json({
      item,
      watermark: user?.watermark ?? null,
      exampleBanner: EXAMPLE_BANNER,
    })
  })

  const handleFile = (mode: 'preview' | 'download') => (req: Request, res: Response) => {
    const user = getUser(req)
    const fileId = String(req.params.fileId)
    const doc = getPublishedMethodology(db)
    let owner: MethodologyAchievement | undefined
    if (doc) {
      owner = doc.payload.achievements.find((a) => (a.fileIds || []).includes(fileId))
    }
    if (!doc || !owner) {
      res.status(404).json({ error: '文件不存在或尚未发布', code: 'NOT_FOUND' })
      return
    }
    const restricted = owner.visibility === 'internal'
    if (restricted && !user) {
      res.status(403).json({
        error: '该成果文件仅登录内部人员可见，请先登录。',
        code: 'INTERNAL_ONLY',
      })
      return
    }
    const row = getMethodologyFileRow(db, fileId)
    if (!row) {
      res.status(404).json({ error: '文件记录缺失，请重新上传', code: 'FILE_MISSING' })
      return
    }
    const filePath = methodologyFilePath(row.storage_name)
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: '文件缺失，请联系管理员重新上传', code: 'FILE_MISSING' })
      return
    }
    const buffer = fs.readFileSync(filePath)
    const record = mapMethodologyFileRecord(row)
    const meta = pickFileMeta(record, restricted)
    const watermark = user?.watermark ?? null

    if (mode === 'download') {
      res.setHeader('Content-Type', record.mime || 'application/octet-stream')
      res.setHeader(
        'Content-Disposition',
        contentDispositionFor('attachment', record.fileName, record.format),
      )
      res.setHeader('Content-Length', String(buffer.length))
      res.setHeader('Cache-Control', 'private, no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      if (restricted && user) {
        writeAudit(db, user.id, 'methodology_file_download', {
          fileId,
          achievementId: owner.id,
          fileName: record.fileName,
          format: record.format,
          kind: record.kind,
          visibility: 'internal',
          size: buffer.length,
          watermark,
        })
      }
      res.send(buffer)
      return
    }

    if (record.format === 'PDF') {
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader(
        'Content-Disposition',
        contentDispositionFor('inline', record.fileName, record.format),
      )
      res.setHeader('Content-Length', String(buffer.length))
      res.setHeader('Cache-Control', 'private, no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      if (restricted && user) {
        writeAudit(db, user.id, 'methodology_file_preview', {
          fileId,
          achievementId: owner.id,
          fileName: record.fileName,
          format: record.format,
          kind: record.kind,
          visibility: 'internal',
          previewMode: 'pdf',
          watermark,
        })
      }
      res.send(buffer)
      return
    }

    if (record.format === 'XLSX') {
      let preview: ReturnType<typeof buildXlsxPreview>
      try {
        preview = buildXlsxPreview(buffer)
      } catch {
        res.status(500).json({ error: '成熟度计算表解析失败', code: 'PREVIEW_FAILED' })
        return
      }
      if (restricted && user) {
        writeAudit(db, user.id, 'methodology_file_preview', {
          fileId,
          achievementId: owner.id,
          fileName: record.fileName,
          format: record.format,
          kind: record.kind,
          visibility: 'internal',
          previewMode: 'xlsx',
          watermark,
        })
      }
      res.json({
        previewMode: 'xlsx',
        file: meta,
        sheetNames: preview.sheetNames,
        sheets: preview.sheets,
        truncated: preview.truncated,
        watermark,
        notice: '内网离线表格预览：仅读取计算表前若干行/列用于核验，不调用任何第三方服务。',
        exampleBanner: EXAMPLE_BANNER,
      })
      return
    }

    // Word（.doc / .docx）：不上传第三方转换，返回结构化校验提示与下载入口
    if (restricted && user) {
      writeAudit(db, user.id, 'methodology_file_preview', {
        fileId,
        achievementId: owner.id,
        fileName: record.fileName,
        format: record.format,
        kind: record.kind,
        visibility: 'internal',
        previewMode: 'word',
        watermark,
      })
    }
    res.json({
      previewMode: 'word',
      file: meta,
      paragraphs: [],
      watermark,
      notice:
        '内网离线结构化预览：Word 原文不上传任何第三方服务，此处仅展示文件校验信息，请下载原文查看。',
      exampleBanner: EXAMPLE_BANNER,
    })
  }

  r.get('/three-principles/file/:fileId/preview', handleFile('preview'))
  r.get('/three-principles/file/:fileId/download', handleFile('download'))

  return r
}

/* ------------------------------ 后台接口 ------------------------------ */

export function adminMethodologyRouter(db: SqliteDb) {
  const r = Router()
  // 允许上传最大 20MB 文件（Base64 后约 27MB）；该路由挂载在全局 2MB JSON 解析之前
  r.use(express.json({ limit: '30mb' }))
  r.use((req, res, next) => {
    const user = getUser(req)
    if (
      !user ||
      (!hasPermission(user, 'content:review') && !hasPermission(user, 'content:manage'))
    ) {
      res.status(403).json({
        error: '权限不足或未登录（仅内容审核/管理身份可访问三平三高三优后台）',
        code: 'FORBIDDEN',
      })
      return
    }
    next()
  })

  r.get('/', (_req, res) => {
    const published = getPublishedMethodology(db)
    const draft = getMethodologyDraft(db)
    res.json({
      ok: true,
      key: THREE_PRINCIPLES_KEY,
      published: published ? { ...published.payload, meta: published.meta } : null,
      draft: draft ? { ...draft.payload, meta: draft.meta } : null,
      defaultDimensions: cloneDefaultDimensions(),
      batches: listMethodologyBatches(db),
      files: listMethodologyFiles(db),
      groups: METHODOLOGY_GROUPS,
      gates: METHODOLOGY_GATES,
      exampleBanner: EXAMPLE_BANNER,
    })
  })

  r.put('/', (req, res) => {
    const user = getUser(req)!
    const body = (req.body ?? {}) as Record<string, unknown>
    const validated = validateMethodologyPayload(db, body)
    if (!validated.ok) {
      res.status(400).json({ error: validated.error, code: validated.code })
      return
    }
    const meta = saveMethodologyDraft(db, validated.value, user.id)
    const fileIds = Array.from(
      new Set(validated.value.achievements.flatMap((item) => item.fileIds)),
    )
    writeAudit(db, user.id, 'methodology_draft_save', {
      batch: meta.batch,
      dimensions: validated.value.dimensions.length,
      achievements: validated.value.achievements.length,
      cases: validated.value.cases.length,
      fileIds,
    })
    res.json({ ok: true, saved: 'draft', meta })
  })

  r.post('/publish', (req, res) => {
    const user = getUser(req)!
    const body = (req.body ?? {}) as Record<string, unknown>
    const note = text(body.note).trim().slice(0, 200)
    const meta = publishMethodologyDraft(db, user.id, note || null)
    if (!meta) {
      res.status(409).json({
        error: '当前没有待发布草稿，请先保存草稿后再发布',
        code: 'NO_DRAFT',
      })
      return
    }
    writeAudit(db, user.id, 'methodology_publish', {
      batch: meta.batch,
      note: note || null,
    })
    res.json({ ok: true, meta })
  })

  r.get('/batches', (_req, res) => {
    res.json({ ok: true, items: listMethodologyBatches(db) })
  })

  r.post('/batches/:id/activate', (req, res) => {
    const user = getUser(req)!
    const batchId = String(req.params.id)
    const meta = activateMethodologyBatch(db, batchId, user.id)
    if (!meta) {
      res.status(404).json({ error: '批次不存在', code: 'NOT_FOUND' })
      return
    }
    writeAudit(db, user.id, 'methodology_activate', {
      batchId,
      batch: meta.batch,
    })
    res.json({ ok: true, meta })
  })

  r.post('/upload', (req, res) => {
    const user = getUser(req)!
    const body = (req.body ?? {}) as Record<string, unknown>
    const parsed = parseMethodologyUpload(body)
    if (!parsed.ok) {
      res.status(parsed.status).json({ error: parsed.error, code: parsed.code })
      return
    }
    let stored: { storageName: string; dir: string }
    try {
      stored = storeMethodologyFile(parsed.value)
    } catch {
      res.status(500).json({ error: '文件保存失败', code: 'FILE_STORE_FAILED' })
      return
    }
    const id = `mfile-${randomUUID()}`
    const now = new Date().toISOString()
    try {
      insertMethodologyFileRow(db, {
        id,
        storageName: stored.storageName,
        originalName: parsed.value.originalName,
        format: parsed.value.format,
        kind: parsed.value.kind,
        mime: parsed.value.mime,
        size: parsed.value.size,
        createdBy: user.id,
        createdAt: now,
      })
    } catch (err) {
      removeMethodologyFile(stored.storageName)
      throw err
    }
    writeAudit(db, user.id, 'methodology_file_upload', {
      fileId: id,
      fileName: parsed.value.originalName,
      format: parsed.value.format,
      kind: parsed.value.kind,
      size: parsed.value.size,
    })
    const row = getMethodologyFileRow(db, id)
    res.json({
      ok: true,
      file: row ? mapMethodologyFileRecord(row) : null,
      storageDir: config.dataProfile === 'demo' ? 'methodology-files' : undefined,
    })
  })

  return r
}
