/**
 * 三平三高三优：草稿 / 发布 / 批次切回 / 文件记录与孤儿文件清理。
 * 表：methodology_docs、methodology_drafts、methodology_batches、methodology_files。
 */
import { randomUUID } from 'node:crypto'
import type { SqliteDb } from './db.js'
import { config } from '../lib/config.js'
import { THREE_PRINCIPLES_KEY } from '../../shared/three-principles.js'
import type {
  MethodologyAdminBatchItem,
  MethodologyFileRecord,
  MethodologyMeta,
  MethodologyPayload,
} from '../../shared/three-principles.js'
import {
  listMethodologyFileRows,
  mapMethodologyFileRecord,
  normalizeStoredPayload,
  removeMethodologyFile,
} from '../lib/methodology.js'

export interface StoredMethodologyDoc {
  payload: MethodologyPayload
  meta: MethodologyMeta
}

interface DocRow {
  payload: string
  batch: string | null
  updated_at: string
  updated_by: string | null
}

interface BatchRow {
  id: string
  key: string
  batch: string
  payload: string
  action: string
  note: string | null
  at: string
  by: string | null
}

function parseDocPayload(raw: string | null | undefined): MethodologyPayload {
  if (!raw) return normalizeStoredPayload(null)
  try {
    return normalizeStoredPayload(JSON.parse(raw))
  } catch {
    return normalizeStoredPayload(null)
  }
}

function metaOf(row: DocRow): MethodologyMeta {
  return {
    key: THREE_PRINCIPLES_KEY,
    batch: row.batch ?? null,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by ?? null,
    isExample: true,
  }
}

/** 读已发布文档（无则 null） */
export function getPublishedMethodology(db: SqliteDb): StoredMethodologyDoc | null {
  const row = db
    .prepare(
      `SELECT payload, batch, updated_at, updated_by FROM methodology_docs WHERE key = ?`,
    )
    .get(THREE_PRINCIPLES_KEY) as DocRow | undefined
  if (!row) return null
  return { payload: parseDocPayload(row.payload), meta: metaOf(row) }
}

/** 读草稿（无则 null） */
export function getMethodologyDraft(db: SqliteDb): StoredMethodologyDoc | null {
  const row = db
    .prepare(
      `SELECT payload, batch, updated_at, updated_by FROM methodology_drafts WHERE key = ?`,
    )
    .get(THREE_PRINCIPLES_KEY) as DocRow | undefined
  if (!row) return null
  return { payload: parseDocPayload(row.payload), meta: metaOf(row) }
}

/** 保存草稿（不替换前台），并在保存后清理未被任何位置引用的孤儿文件 */
export function saveMethodologyDraft(
  db: SqliteDb,
  payload: MethodologyPayload,
  actorId: string,
): MethodologyMeta {
  const now = new Date().toISOString()
  const batch = `${config.snapshotBatch}-METH-DRAFT`
  db.prepare(
    `INSERT INTO methodology_drafts (key, payload, batch, updated_at, updated_by)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       payload = excluded.payload,
       batch = excluded.batch,
       updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`,
  ).run(THREE_PRINCIPLES_KEY, JSON.stringify(payload), batch, now, actorId)
  cleanupOrphanMethodologyFiles(db)
  return {
    key: THREE_PRINCIPLES_KEY,
    batch,
    updatedAt: now,
    updatedBy: actorId,
    isExample: true,
  }
}

/** 发布草稿：写入 methodology_docs 并记批次；无草稿返回 null */
export function publishMethodologyDraft(
  db: SqliteDb,
  actorId: string,
  note?: string | null,
): MethodologyMeta | null {
  const tx = db.transaction((): MethodologyMeta | null => {
    const draft = db
      .prepare(
        `SELECT payload, batch, updated_at, updated_by FROM methodology_drafts WHERE key = ?`,
      )
      .get(THREE_PRINCIPLES_KEY) as DocRow | undefined
    if (!draft) return null
    const now = new Date().toISOString()
    const batch = draft.batch || `${config.snapshotBatch}-METH-PUBLISH`
    db.prepare(
      `INSERT INTO methodology_docs (key, payload, batch, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         payload = excluded.payload,
         batch = excluded.batch,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by`,
    ).run(THREE_PRINCIPLES_KEY, draft.payload, batch, now, actorId)
    const cleanNote = typeof note === 'string' && note.trim() ? note.trim().slice(0, 200) : null
    db.prepare(
      `INSERT INTO methodology_batches (id, key, batch, payload, action, note, at, by)
       VALUES (?, ?, ?, ?, 'publish', ?, ?, ?)`,
    ).run(
      randomUUID(),
      THREE_PRINCIPLES_KEY,
      batch,
      draft.payload,
      cleanNote ?? `发布批次 ${batch}`,
      now,
      actorId,
    )
    db.prepare(`DELETE FROM methodology_drafts WHERE key = ?`).run(THREE_PRINCIPLES_KEY)
    return {
      key: THREE_PRINCIPLES_KEY,
      batch,
      updatedAt: now,
      updatedBy: actorId,
      isExample: true,
    }
  })
  const meta = tx()
  if (meta) cleanupOrphanMethodologyFiles(db)
  return meta
}

/** 批次历史（不返回 payload），按时间倒序最多 50 条 */
export function listMethodologyBatches(db: SqliteDb): MethodologyAdminBatchItem[] {
  const rows = db
    .prepare(
      `SELECT id, key, batch, action, note, at, by
       FROM methodology_batches WHERE key = ?
       ORDER BY at DESC, rowid DESC LIMIT 50`,
    )
    .all(THREE_PRINCIPLES_KEY) as Array<{
    id: string
    key: string
    batch: string
    action: string
    note: string | null
    at: string
    by: string | null
  }>
  return rows.map((row) => ({
    id: row.id,
    key: row.key,
    batch: row.batch,
    action: row.action,
    note: row.note ?? null,
    at: row.at,
    by: row.by ?? null,
  }))
}

/** 切回历史批次：把该批 payload 写回 methodology_docs、记 activate 批次并清除旧草稿；找不到返回 null */
export function activateMethodologyBatch(
  db: SqliteDb,
  batchId: string,
  actorId: string,
): MethodologyMeta | null {
  const tx = db.transaction((): MethodologyMeta | null => {
    const row = db
      .prepare(
        `SELECT id, key, batch, payload, action, note, at, by
         FROM methodology_batches WHERE id = ? AND key = ?`,
      )
      .get(batchId, THREE_PRINCIPLES_KEY) as BatchRow | undefined
    if (!row) return null
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO methodology_docs (key, payload, batch, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         payload = excluded.payload,
         batch = excluded.batch,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by`,
    ).run(THREE_PRINCIPLES_KEY, row.payload, row.batch, now, actorId)
    db.prepare(
      `INSERT INTO methodology_batches (id, key, batch, payload, action, note, at, by)
       VALUES (?, ?, ?, ?, 'activate', ?, ?, ?)`,
    ).run(
      randomUUID(),
      THREE_PRINCIPLES_KEY,
      row.batch,
      row.payload,
      `切回批次 ${row.batch}`,
      now,
      actorId,
    )
    // 切回后清除旧草稿，避免旧草稿随后发布覆盖刚切回的批次
    db.prepare(`DELETE FROM methodology_drafts WHERE key = ?`).run(THREE_PRINCIPLES_KEY)
    return {
      key: THREE_PRINCIPLES_KEY,
      batch: row.batch,
      updatedAt: now,
      updatedBy: actorId,
      isExample: true,
    }
  })
  const meta = tx()
  if (meta) cleanupOrphanMethodologyFiles(db)
  return meta
}

/* ------------------------------ 文件记录 ------------------------------ */

export function listMethodologyFiles(db: SqliteDb): MethodologyFileRecord[] {
  return listMethodologyFileRows(db).map(mapMethodologyFileRecord)
}

export function insertMethodologyFileRow(
  db: SqliteDb,
  row: {
    id: string
    storageName: string
    originalName: string
    format: string
    kind: string
    mime: string
    size: number
    createdBy: string | null
    createdAt: string
  },
) {
  db.prepare(
    `INSERT INTO methodology_files (id, storage_name, original_name, format, kind, mime, size, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.storageName,
    row.originalName,
    row.format,
    row.kind,
    row.mime,
    row.size,
    row.createdBy,
    row.createdAt,
  )
}

/**
 * 清理孤儿文件：未被「已发布文档 / 草稿 / 任意历史批次」引用的 methodology_files 行及磁盘文件。
 * 因历史批次保留 payload，切回批次仍可访问其文件，不会误删。
 */
export function cleanupOrphanMethodologyFiles(db: SqliteDb): number {
  const referenced = new Set<string>()
  const collect = (raw: unknown) => {
    if (typeof raw !== 'string' || !raw) return
    try {
      const parsed = JSON.parse(raw) as { achievements?: Array<{ fileIds?: unknown }> }
      for (const achievement of parsed.achievements || []) {
        for (const fileId of achievement.fileIds || []) {
          if (typeof fileId === 'string' && fileId) referenced.add(fileId)
        }
      }
    } catch {
      /* 损坏 JSON 忽略 */
    }
  }
  const doc = db
    .prepare(`SELECT payload FROM methodology_docs WHERE key = ?`)
    .get(THREE_PRINCIPLES_KEY) as { payload?: string } | undefined
  collect(doc?.payload)
  const draft = db
    .prepare(`SELECT payload FROM methodology_drafts WHERE key = ?`)
    .get(THREE_PRINCIPLES_KEY) as { payload?: string } | undefined
  collect(draft?.payload)
  const batches = db
    .prepare(`SELECT payload FROM methodology_batches WHERE key = ?`)
    .all(THREE_PRINCIPLES_KEY) as Array<{ payload?: string }>
  for (const batch of batches) collect(batch.payload)

  const files = db
    .prepare(`SELECT id, storage_name FROM methodology_files`)
    .all() as Array<{ id: string; storage_name: string }>
  const orphanStorage: string[] = []
  const orphanIds: string[] = []
  for (const file of files) {
    if (!referenced.has(file.id)) {
      orphanIds.push(file.id)
      orphanStorage.push(file.storage_name)
    }
  }
  if (orphanIds.length === 0) return 0
  const del = db.prepare(`DELETE FROM methodology_files WHERE id = ?`)
  const tx = db.transaction(() => {
    for (const id of orphanIds) del.run(id)
  })
  tx()
  for (const storage of orphanStorage) removeMethodologyFile(storage)
  return orphanIds.length
}
