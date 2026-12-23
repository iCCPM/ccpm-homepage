import type { SqliteDb } from '../db/db.js'
import { randomUUID } from 'node:crypto'

export function writeAudit(
  db: SqliteDb,
  actorId: string | null | undefined,
  action: string,
  detail: Record<string, unknown>,
) {
  db.prepare(
    `INSERT INTO audit_log (id, at, actor_id, action, detail) VALUES (?, ?, ?, ?, ?)`,
  ).run(
    randomUUID(),
    new Date().toISOString(),
    actorId ?? null,
    action,
    JSON.stringify(detail),
  )
}

export function writeContentHistory(
  db: SqliteDb,
  args: {
    targetType: string
    targetId: string
    actorId?: string | null
    action: string
    fromStatus?: string | null
    toStatus?: string | null
    note?: string | null
  },
) {
  db.prepare(
    `INSERT INTO content_history (id, target_type, target_id, at, actor_id, action, from_status, to_status, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    randomUUID(),
    args.targetType,
    args.targetId,
    new Date().toISOString(),
    args.actorId ?? null,
    args.action,
    args.fromStatus ?? null,
    args.toStatus ?? null,
    args.note ?? null,
  )
}
