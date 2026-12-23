import { randomUUID } from 'node:crypto'
import type { SqliteDb } from './db.js'
import type { CostPointAuthorized, GlobalUnitPublic, HualongProject } from '../../shared/types.js'
import {
  COST_POINTS_AUTHORIZED,
  DEVELOPMENT_PLANS,
  GLOBAL_UNITS,
  HUALONG_PROJECTS,
} from './seed-catalog.js'
import { CRITICAL_CHAIN_SEED } from '../lib/critical-chain-seed.js'
import { REACTOR_BENCHMARK_SEED } from './seed-reactor-benchmark.js'
import { SCHEDULE_BENCHMARK_SEED } from './seed-schedule-benchmark.js'
import { config } from '../lib/config.js'
import type { CatalogMeta } from '../lib/provenance.js'

export type { CatalogMeta }

export type CatalogKey =
  | 'units'
  | 'plans'
  | 'hualong'
  | 'cost'
  | 'reactor-benchmark'
  | 'schedule-benchmark'

export interface CatalogDoc {
  items: unknown
  meta: CatalogMeta
}

export interface CatalogBatchItem {
  id: string
  key: string
  batch: string
  dataAsOf: string | null
  source: string | null
  isExample: boolean
  action: string
  note: string | null
  at: string
  by: string | null
}

export type CatalogMetaInput = Partial<
  Pick<CatalogMeta, 'batch' | 'dataAsOf' | 'source' | 'isExample'>
>

const SEED_SOURCE = '本地示例种子'
const DRAFT_SOURCE = '后台维护（示例）'
const CRITICAL_CHAIN_SOURCE = '示例文稿'
const META_MAX_LENGTH = 120

const SEED_DOCS: Record<string, unknown> = {
  units: GLOBAL_UNITS,
  plans: DEVELOPMENT_PLANS,
  hualong: HUALONG_PROJECTS,
  cost: COST_POINTS_AUTHORIZED,
  critical_chain: CRITICAL_CHAIN_SEED,
  'reactor-benchmark': REACTOR_BENCHMARK_SEED,
  'schedule-benchmark': SCHEDULE_BENCHMARK_SEED,
}

interface DocRow {
  payload: string
  is_example: number
  updated_at: string
  updated_by: string | null
  source: string | null
  data_as_of: string | null
  batch: string | null
}

interface DraftRow {
  payload: string
  is_example: number
  source: string | null
  data_as_of: string | null
  batch: string | null
  updated_at: string
  updated_by: string | null
}

interface BatchRow {
  id: string
  key: string
  batch: string
  payload: string
  is_example: number
  source: string | null
  data_as_of: string | null
  action: string
  note: string | null
  at: string
  by: string | null
}

function parsePayload<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function cleanMetaValue(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null
  const trimmed = String(value).trim()
  if (trimmed === '') return null
  // 兜底截断；路由层对超长 meta 已返回 400 BAD_META
  return trimmed.length > META_MAX_LENGTH ? trimmed.slice(0, META_MAX_LENGTH) : trimmed
}

/** 缺失/损坏时的回退：仅 demo 回退种子；production 下 critical_chain 保留科普文稿，其余目录返回空数组 */
function fallbackCatalogDoc(key: string): CatalogDoc {
  if (config.dataProfile === 'demo') {
    return {
      items: SEED_DOCS[key] ?? [],
      meta: {
        batch: config.snapshotBatch,
        dataAsOf: config.dataAsOf,
        source: SEED_SOURCE,
        isExample: true,
        updatedAt: config.dataAsOf,
        updatedBy: 'seed',
      },
    }
  }
  if (key === 'critical_chain') {
    return {
      items: CRITICAL_CHAIN_SEED,
      meta: {
        batch: config.snapshotBatch,
        dataAsOf: config.dataAsOf,
        source: CRITICAL_CHAIN_SOURCE,
        isExample: true,
        updatedAt: config.dataAsOf,
        updatedBy: 'seed',
      },
    }
  }
  return {
    items: [],
    meta: {
      batch: null,
      dataAsOf: null,
      source: null,
      isExample: true,
      updatedAt: '',
      updatedBy: null,
    },
  }
}

function readDoc<T>(db: SqliteDb, key: string, seed: T): T {
  // 回退种子只在 demo 档生效；critical_chain 科普文本两档都保留
  const fallback =
    config.dataProfile === 'demo' || key === 'critical_chain'
      ? seed
      : ([] as unknown as T)
  const row = db.prepare(`SELECT payload FROM catalog_docs WHERE key = ?`).get(key) as
    | { payload: string }
    | undefined
  if (!row) return fallback
  return parsePayload<T>(row.payload, fallback)
}

/** critical_chain 直写已发布文档；meta 缺省口径同示例种子 */
export function writeCatalogDoc(
  db: SqliteDb,
  key: string,
  payload: unknown,
  actorId: string | null,
) {
  db.prepare(
    `INSERT INTO catalog_docs (key, payload, is_example, updated_at, updated_by, source, data_as_of, batch)
     VALUES (?, ?, 1, ?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       payload = excluded.payload,
       is_example = excluded.is_example,
       updated_at = excluded.updated_at,
       updated_by = excluded.updated_by,
       source = excluded.source,
       data_as_of = excluded.data_as_of,
       batch = excluded.batch`,
  ).run(
    key,
    JSON.stringify(payload),
    new Date().toISOString(),
    actorId,
    CRITICAL_CHAIN_SOURCE,
    config.dataAsOf,
    config.snapshotBatch,
  )
}

export function seedCatalogIfEmpty(db: SqliteDb) {
  if (config.dataProfile !== 'demo') return
  const count = (db.prepare(`SELECT COUNT(*) AS c FROM catalog_docs`).get() as { c: number }).c
  if (count > 0) return
  const now = new Date().toISOString()
  const insert = db.prepare(
    `INSERT INTO catalog_docs (key, payload, is_example, updated_at, updated_by, source, data_as_of, batch)
     VALUES (?, ?, 1, ?, 'seed', ?, ?, ?)`,
  )
  insert.run(
    'units',
    JSON.stringify(GLOBAL_UNITS),
    now,
    SEED_SOURCE,
    config.dataAsOf,
    config.snapshotBatch,
  )
  insert.run(
    'plans',
    JSON.stringify(DEVELOPMENT_PLANS),
    now,
    SEED_SOURCE,
    config.dataAsOf,
    config.snapshotBatch,
  )
  insert.run(
    'hualong',
    JSON.stringify(HUALONG_PROJECTS),
    now,
    SEED_SOURCE,
    config.dataAsOf,
    config.snapshotBatch,
  )
  insert.run(
    'cost',
    JSON.stringify(COST_POINTS_AUTHORIZED),
    now,
    SEED_SOURCE,
    config.dataAsOf,
    config.snapshotBatch,
  )
  insert.run(
    'critical_chain',
    JSON.stringify(CRITICAL_CHAIN_SEED),
    now,
    SEED_SOURCE,
    config.dataAsOf,
    config.snapshotBatch,
  )
  insert.run(
    'reactor-benchmark',
    JSON.stringify(REACTOR_BENCHMARK_SEED),
    now,
    SEED_SOURCE,
    config.dataAsOf,
    config.snapshotBatch,
  )
  insert.run(
    'schedule-benchmark',
    JSON.stringify(SCHEDULE_BENCHMARK_SEED),
    now,
    SEED_SOURCE,
    config.dataAsOf,
    config.snapshotBatch,
  )
}

/** 读已发布文档（catalog_docs；demo 缺失时回退种子并视作示例，production 缺失时返回空数组与空 meta） */
export function getPublishedCatalog(db: SqliteDb, key: string): CatalogDoc {
  const row = db
    .prepare(
      `SELECT payload, is_example, updated_at, updated_by, source, data_as_of, batch
       FROM catalog_docs WHERE key = ?`,
    )
    .get(key) as DocRow | undefined
  if (!row) return fallbackCatalogDoc(key)
  let items: unknown
  try {
    items = JSON.parse(row.payload) as unknown
  } catch {
    const fallback = fallbackCatalogDoc(key)
    if (fallback.meta.updatedAt !== '') {
      fallback.meta = { ...fallback.meta, updatedAt: row.updated_at }
    }
    return fallback
  }
  return {
    items,
    meta: {
      batch: row.batch ?? null,
      dataAsOf: row.data_as_of ?? null,
      source: row.source ?? null,
      isExample: Boolean(row.is_example),
      updatedAt: row.updated_at,
      updatedBy: row.updated_by ?? null,
    },
  }
}

/** 读草稿（catalog_drafts；无则 null） */
export function getDraftCatalog(db: SqliteDb, key: string): CatalogDoc | null {
  const row = db
    .prepare(
      `SELECT payload, is_example, source, data_as_of, batch, updated_at, updated_by
       FROM catalog_drafts WHERE key = ?`,
    )
    .get(key) as DraftRow | undefined
  if (!row) return null
  let items: unknown
  try {
    items = JSON.parse(row.payload) as unknown
  } catch {
    return null
  }
  return {
    items,
    meta: {
      batch: row.batch ?? null,
      dataAsOf: row.data_as_of ?? null,
      source: row.source ?? null,
      isExample: Boolean(row.is_example),
      updatedAt: row.updated_at,
      updatedBy: row.updated_by ?? null,
    },
  }
}

/** 保存草稿（不替换前台） */
export function saveCatalogDraft(
  db: SqliteDb,
  key: string,
  payload: unknown,
  meta: CatalogMetaInput,
  actorId: string,
): CatalogMeta {
  const now = new Date().toISOString()
  const batch = cleanMetaValue(meta.batch) ?? `${config.snapshotBatch}-DRAFT`
  const dataAsOf = cleanMetaValue(meta.dataAsOf) ?? config.dataAsOf
  const source = cleanMetaValue(meta.source) ?? DRAFT_SOURCE
  const isExample = meta.isExample === undefined ? true : Boolean(meta.isExample)
  db.prepare(
    `INSERT INTO catalog_drafts (key, payload, is_example, source, data_as_of, batch, updated_at, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       payload = excluded.payload,
       is_example = excluded.is_example,
       source = excluded.source,
       data_as_of = excluded.data_as_of,
       batch = excluded.batch,
       updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`,
  ).run(key, JSON.stringify(payload), isExample ? 1 : 0, source, dataAsOf, batch, now, actorId)
  return { batch, dataAsOf, source, isExample, updatedAt: now, updatedBy: actorId }
}

/** 发布草稿：把 catalog_drafts 写入 catalog_docs，并插入 catalog_batches(action='publish')；无草稿返回 null */
export function publishCatalogDraft(
  db: SqliteDb,
  key: string,
  actorId: string,
  note?: string | null,
): CatalogMeta | null {
  const tx = db.transaction((): CatalogMeta | null => {
    const draft = db
      .prepare(
        `SELECT payload, is_example, source, data_as_of, batch, updated_at, updated_by
         FROM catalog_drafts WHERE key = ?`,
      )
      .get(key) as DraftRow | undefined
    if (!draft) return null
    const now = new Date().toISOString()
    const batch = cleanMetaValue(draft.batch) ?? `${config.snapshotBatch}-DRAFT`
    const source = draft.source ?? null
    const dataAsOf = draft.data_as_of ?? null
    const isExample = Boolean(draft.is_example)
    const payload = draft.payload
    db.prepare(
      `INSERT INTO catalog_docs (key, payload, is_example, updated_at, updated_by, source, data_as_of, batch)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         payload = excluded.payload,
         is_example = excluded.is_example,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by,
         source = excluded.source,
         data_as_of = excluded.data_as_of,
         batch = excluded.batch`,
    ).run(key, payload, isExample ? 1 : 0, now, actorId, source, dataAsOf, batch)
    db.prepare(
      `INSERT INTO catalog_batches (id, key, batch, payload, is_example, source, data_as_of, action, note, at, by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'publish', ?, ?, ?)`,
    ).run(
      randomUUID(),
      key,
      batch,
      payload,
      isExample ? 1 : 0,
      source,
      dataAsOf,
      note ?? null,
      now,
      actorId,
    )
    db.prepare(`DELETE FROM catalog_drafts WHERE key = ?`).run(key)
    return { batch, dataAsOf, source, isExample, updatedAt: now, updatedBy: actorId }
  })
  return tx()
}

/** 批次历史（不返回 payload），按 at 倒序，最多 50 条 */
export function listCatalogBatches(db: SqliteDb, key: string): CatalogBatchItem[] {
  const rows = db
    .prepare(
      `SELECT id, key, batch, is_example, source, data_as_of, action, note, at, by
       FROM catalog_batches WHERE key = ?
       ORDER BY at DESC, rowid DESC LIMIT 50`,
    )
    .all(key) as Array<{
    id: string
    key: string
    batch: string
    is_example: number
    source: string | null
    data_as_of: string | null
    action: string
    note: string | null
    at: string
    by: string | null
  }>
  return rows.map((row) => ({
    id: row.id,
    key: row.key,
    batch: row.batch,
    dataAsOf: row.data_as_of ?? null,
    source: row.source ?? null,
    isExample: Boolean(row.is_example),
    action: row.action,
    note: row.note ?? null,
    at: row.at,
    by: row.by ?? null,
  }))
}

/** 切回/激活某个历史批次：把该批 payload 写回 catalog_docs 并记一条 activate 历史；找不到返回 null */
export function activateCatalogBatch(
  db: SqliteDb,
  key: string,
  batchId: string,
  actorId: string,
): CatalogMeta | null {
  const tx = db.transaction((): CatalogMeta | null => {
    const row = db
      .prepare(
        `SELECT id, key, batch, payload, is_example, source, data_as_of, action, note, at, by
         FROM catalog_batches WHERE id = ? AND key = ?`,
      )
      .get(batchId, key) as BatchRow | undefined
    if (!row) return null
    const now = new Date().toISOString()
    const isExample = Boolean(row.is_example)
    db.prepare(
      `INSERT INTO catalog_docs (key, payload, is_example, updated_at, updated_by, source, data_as_of, batch)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         payload = excluded.payload,
         is_example = excluded.is_example,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by,
         source = excluded.source,
         data_as_of = excluded.data_as_of,
         batch = excluded.batch`,
    ).run(key, row.payload, isExample ? 1 : 0, now, actorId, row.source, row.data_as_of, row.batch)
    db.prepare(
      `INSERT INTO catalog_batches (id, key, batch, payload, is_example, source, data_as_of, action, note, at, by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'activate', ?, ?, ?)`,
    ).run(
      randomUUID(),
      key,
      row.batch,
      row.payload,
      isExample ? 1 : 0,
      row.source,
      row.data_as_of,
      `切回批次 ${row.batch}`,
      now,
      actorId,
    )
    // 切回后清除旧草稿，避免旧草稿随后发布覆盖刚切回的批次
    db.prepare(`DELETE FROM catalog_drafts WHERE key = ?`).run(key)
    return {
      batch: row.batch,
      dataAsOf: row.data_as_of,
      source: row.source,
      isExample,
      updatedAt: now,
      updatedBy: actorId,
    }
  })
  return tx()
}

export function getUnits(db: SqliteDb): GlobalUnitPublic[] {
  return readDoc(db, 'units', GLOBAL_UNITS)
}

export function getPlans(db: SqliteDb): unknown {
  return readDoc(db, 'plans', DEVELOPMENT_PLANS)
}

export function getHualong(db: SqliteDb): HualongProject[] {
  return readDoc(db, 'hualong', HUALONG_PROJECTS)
}

export function getCostPoints(db: SqliteDb): CostPointAuthorized[] {
  return readDoc(db, 'cost', COST_POINTS_AUTHORIZED)
}

export function getCriticalChain(db: SqliteDb) {
  return readDoc(db, 'critical_chain', CRITICAL_CHAIN_SEED)
}

export function hasCostGrant(db: SqliteDb, subjectId: string | undefined) {
  if (!subjectId) return false
  const row = db
    .prepare(`SELECT active FROM cost_grants WHERE subject_id = ?`)
    .get(subjectId) as { active: number } | undefined
  return Boolean(row?.active)
}

export function seedCostGrant(db: SqliteDb) {
  if (config.dataProfile !== 'demo') return
  db.prepare(
    `INSERT OR IGNORE INTO cost_grants (subject_id, granted_by, granted_at, active)
     VALUES ('demo:demo_cost', 'seed', ?, 1)`,
  ).run(new Date().toISOString())
}
