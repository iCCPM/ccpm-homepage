import type { SqliteDb } from '../db/db.js'

export type MajorEventType = 'news' | 'practice'
export type MajorEventLevel = 'safety' | 'group_warning' | 'milestone'
export type MajorEventVisibility = 'public' | 'internal'
export type MajorEventPreset = '7d' | '15d' | '30d' | 'expired' | 'custom' | ''

export const MAJOR_EVENT_LEVELS: readonly MajorEventLevel[] = [
  'safety',
  'group_warning',
  'milestone',
]

export const MAJOR_EVENT_LEVEL_LABELS: Record<MajorEventLevel, string> = {
  safety: '核安全警示',
  group_warning: '集团共性预警',
  milestone: '重大里程碑',
}

export const MAJOR_EVENT_LEVEL_RANK: Record<MajorEventLevel, number> = {
  safety: 0,
  group_warning: 1,
  milestone: 2,
}

export const MAJOR_EVENT_MAX_ACTIVE = 5
export const MAJOR_EVENT_EXAMPLE_BANNER = '示例数据，非生产数据'

const DAY_MS = 86400000

type RawRow = Record<string, unknown>

export interface MajorEventRow {
  type: MajorEventType
  id: string
  title: string
  summary: string
  status: string
  category: string
  kind: string
  authorDisplay: string
  createdAt: string
  updatedAt: string
  enabled: boolean
  level: MajorEventLevel
  visibility: MajorEventVisibility
  expiresAt: string | null
  presetRaw: string
}

export function isValidMajorLevel(raw: unknown): raw is MajorEventLevel {
  return raw === 'safety' || raw === 'group_warning' || raw === 'milestone'
}

export function normalizeMajorLevel(raw: unknown): MajorEventLevel {
  return isValidMajorLevel(raw) ? raw : 'milestone'
}

export function isValidMajorVisibility(raw: unknown): raw is MajorEventVisibility {
  return raw === 'public' || raw === 'internal'
}

export function normalizeMajorVisibility(raw: unknown): MajorEventVisibility {
  return raw === 'internal' ? 'internal' : 'public'
}

function timeValue(iso: string): number {
  const t = Date.parse(iso)
  return Number.isFinite(t) ? t : 0
}

/** 已到期（含非法时间字符串，按已过期安全处理） */
export function isPastExpiry(expiresAt: string | null | undefined, now = Date.now()): boolean {
  if (!expiresAt) return false
  const t = Date.parse(expiresAt)
  return Number.isFinite(t) ? t <= now : true
}

/** 后台回显档位：到期时间已过一律按 expired 处理 */
export function effectiveMajorPreset(
  presetRaw: string,
  expiresAt: string | null,
  now = Date.now(),
): MajorEventPreset {
  if (presetRaw === 'expired') return 'expired'
  if (expiresAt && isPastExpiry(expiresAt, now)) return 'expired'
  if (presetRaw === '7d' || presetRaw === '15d' || presetRaw === '30d' || presetRaw === 'custom') {
    return expiresAt ? presetRaw : ''
  }
  return expiresAt ? 'custom' : ''
}

/** 首页生效条件：已发布 + 置顶开启 + 已配置到期时间且未过期 */
export function isMajorEventActive(row: MajorEventRow, now = Date.now()): boolean {
  return (
    row.status === 'published' &&
    row.enabled &&
    Boolean(row.expiresAt) &&
    !isPastExpiry(row.expiresAt, now)
  )
}

/** 游客内容隔离：标为仅内部登录可见的重大事件，在公开内容接口中同样对游客隐藏 */
export function isInternalMajorEventRow(row: RawRow): boolean {
  return String(row.major_event_visibility || 'public') === 'internal'
}

function mapPracticeRow(row: RawRow): MajorEventRow {
  return {
    type: 'practice',
    id: String(row.id ?? ''),
    title: String(row.title ?? ''),
    summary: String(row.problem ?? ''),
    status: String(row.status ?? ''),
    category: '',
    kind: String(row.kind || 'good_practice'),
    authorDisplay: String(row.author_display ?? ''),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
    enabled: Number(row.major_event_enabled ?? 0) === 1,
    level: normalizeMajorLevel(row.major_event_level),
    visibility: normalizeMajorVisibility(row.major_event_visibility),
    expiresAt:
      row.major_event_expires_at == null || String(row.major_event_expires_at) === ''
        ? null
        : String(row.major_event_expires_at),
    presetRaw: String(row.major_event_preset ?? ''),
  }
}

function mapNewsRow(row: RawRow): MajorEventRow {
  return {
    type: 'news',
    id: String(row.id ?? ''),
    title: String(row.title ?? ''),
    summary: String(row.summary ?? ''),
    status: String(row.status ?? ''),
    category: String(row.category ?? ''),
    kind: 'news',
    authorDisplay: String(row.submitter_display ?? ''),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
    enabled: Number(row.major_event_enabled ?? 0) === 1,
    level: normalizeMajorLevel(row.major_event_level),
    visibility: normalizeMajorVisibility(row.major_event_visibility),
    expiresAt:
      row.major_event_expires_at == null || String(row.major_event_expires_at) === ''
        ? null
        : String(row.major_event_expires_at),
    presetRaw: String(row.major_event_preset ?? ''),
  }
}

export function mapMajorEventRow(type: MajorEventType, row: RawRow): MajorEventRow {
  return type === 'practice' ? mapPracticeRow(row) : mapNewsRow(row)
}

export function getMajorEventRow(
  db: SqliteDb,
  type: MajorEventType,
  id: string,
): MajorEventRow | null {
  const table = type === 'practice' ? 'practices' : 'news'
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as RawRow | undefined
  if (!row) return null
  return mapMajorEventRow(type, row)
}

export function listMajorEventRows(
  db: SqliteDb,
  opts: { publishedOnly?: boolean } = {},
): MajorEventRow[] {
  const where = opts.publishedOnly ? ` WHERE status = 'published'` : ''
  const practices = db.prepare(`SELECT * FROM practices${where}`).all() as RawRow[]
  const news = db.prepare(`SELECT * FROM news${where}`).all() as RawRow[]
  return [...practices.map(mapPracticeRow), ...news.map(mapNewsRow)]
}

/** 排序：核安全警示 > 集团共性预警 > 重大里程碑；同级按创建时间倒序（新在前） */
export function compareMajorEventRows(a: MajorEventRow, b: MajorEventRow): number {
  const rank = MAJOR_EVENT_LEVEL_RANK[a.level] - MAJOR_EVENT_LEVEL_RANK[b.level]
  if (rank !== 0) return rank
  const diff = timeValue(b.createdAt || b.updatedAt) - timeValue(a.createdAt || a.updatedAt)
  if (diff !== 0) return diff
  return a.id.localeCompare(b.id)
}

export function toPublicMajorEventItem(row: MajorEventRow) {
  const href =
    row.type === 'news'
      ? `/knowledge/peers/${encodeURIComponent(row.id)}`
      : `/knowledge/experience/${encodeURIComponent(row.id)}`
  return {
    type: row.type,
    id: row.id,
    title: row.title,
    summary: row.summary,
    level: row.level,
    levelLabel: MAJOR_EVENT_LEVEL_LABELS[row.level],
    visibility: row.visibility,
    expiresAt: row.expiresAt,
    category: row.category || null,
    kind: row.kind || null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    href,
    isExample: true,
  }
}

/**
 * 公开接口读取：
 * - 游客（includeInternal=false）在过滤阶段就彻底剔除 internal 条目，后续切片与映射均不接触内部数据；
 * - 只返回 published + 置顶开启 + 未过期。
 */
export function listPublicMajorEvents(
  db: SqliteDb,
  opts: { includeInternal: boolean; limit?: number | null },
  now = Date.now(),
) {
  const rows = listMajorEventRows(db, { publishedOnly: true })
    .filter((r) => isMajorEventActive(r, now))
    .filter((r) => (opts.includeInternal ? true : r.visibility !== 'internal'))
    .sort(compareMajorEventRows)
  const sliced =
    typeof opts.limit === 'number' && Number.isFinite(opts.limit)
      ? rows.slice(0, Math.max(0, Math.floor(opts.limit)))
      : rows
  return sliced.map(toPublicMajorEventItem)
}

export function toAdminMajorEventItem(row: MajorEventRow, now = Date.now()) {
  const preset = effectiveMajorPreset(row.presetRaw, row.expiresAt, now)
  const expired = preset === 'expired'
  const active = isMajorEventActive(row, now)
  return {
    type: row.type,
    id: row.id,
    title: row.title,
    summary: row.summary,
    status: row.status,
    category: row.category || null,
    kind: row.kind || null,
    authorDisplay: row.authorDisplay || null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    majorEvent: {
      enabled: row.enabled,
      level: row.level,
      visibility: row.visibility,
      expiresAt: row.expiresAt,
      preset,
      expired,
      active,
    },
  }
}

export function listAdminMajorEvents(db: SqliteDb, now = Date.now()) {
  const rows = listMajorEventRows(db, { publishedOnly: true })
  const activeCount = rows.filter((r) => isMajorEventActive(r, now)).length
  rows.sort((a, b) => {
    const aActive = isMajorEventActive(a, now) ? 0 : 1
    const bActive = isMajorEventActive(b, now) ? 0 : 1
    if (aActive !== bActive) return aActive - bActive
    if (aActive === 0) return compareMajorEventRows(a, b)
    const diff = timeValue(b.updatedAt) - timeValue(a.updatedAt)
    if (diff !== 0) return diff
    return a.id.localeCompare(b.id)
  })
  return {
    items: rows.map((r) => toAdminMajorEventItem(r, now)),
    activeCount,
    maxActive: MAJOR_EVENT_MAX_ACTIVE,
    exampleBanner: MAJOR_EVENT_EXAMPLE_BANNER,
  }
}

/** 解析手动到期日期：YYYY-MM-DD 按本地当日 23:59:59.999 处理；其他按标准时间解析 */
export function parseMajorExpiryDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999)
    if (
      Number.isNaN(d.getTime()) ||
      d.getFullYear() !== Number(m[1]) ||
      d.getMonth() !== Number(m[2]) - 1 ||
      d.getDate() !== Number(m[3])
    ) {
      return null
    }
    return d.toISOString()
  }
  const t = Date.parse(trimmed)
  if (!Number.isFinite(t)) return null
  return new Date(t).toISOString()
}

export interface MajorExpiryUpdate {
  ok: true
  preset: string
  expiresAt: string | null
  touched: boolean
}

export function resolveMajorExpiryUpdate(
  existingPreset: string,
  existingExpiresAt: string | null,
  body: Record<string, unknown>,
  now: number,
): MajorExpiryUpdate | { ok: false; error: string } {
  const hasPreset = body.preset !== undefined && body.preset !== null && body.preset !== ''
  if (hasPreset) {
    const raw = String(body.preset)
    if (raw === '7d' || raw === '15d' || raw === '30d') {
      const days = raw === '7d' ? 7 : raw === '15d' ? 15 : 30
      return {
        ok: true,
        preset: raw,
        expiresAt: new Date(now + days * DAY_MS).toISOString(),
        touched: true,
      }
    }
    if (raw === 'expired') {
      return { ok: true, preset: 'expired', expiresAt: new Date(now - 1000).toISOString(), touched: true }
    }
    if (raw === 'custom') {
      const iso = parseMajorExpiryDate(body.expiresAt)
      if (!iso) return { ok: false, error: '请提供合法的到期日期（YYYY-MM-DD 或 ISO 时间）' }
      return { ok: true, preset: 'custom', expiresAt: iso, touched: true }
    }
    return { ok: false, error: 'preset 仅支持 7d、15d、30d、expired 或 custom' }
  }
  if (body.expiresAt !== undefined && body.expiresAt !== null && body.expiresAt !== '') {
    const iso = parseMajorExpiryDate(body.expiresAt)
    if (!iso) return { ok: false, error: '请提供合法的到期日期（YYYY-MM-DD 或 ISO 时间）' }
    return { ok: true, preset: 'custom', expiresAt: iso, touched: true }
  }
  if (body.expiresAt === null || body.expiresAt === '') {
    return { ok: true, preset: '', expiresAt: null, touched: true }
  }
  return { ok: true, preset: existingPreset, expiresAt: existingExpiresAt, touched: false }
}
