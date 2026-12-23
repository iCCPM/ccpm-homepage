import { Router } from 'express'
import type { SqliteDb } from '../db/db.js'
import { getUser } from '../middleware/session.js'
import {
  listPublicMajorEvents,
  MAJOR_EVENT_EXAMPLE_BANNER,
  MAJOR_EVENT_MAX_ACTIVE,
} from '../lib/major-events.js'

export function majorEventsRouter(db: SqliteDb) {
  const r = Router()

  // 公开读取：仅已发布 + 置顶开启 + 未过期；游客由服务端过滤 internal（不泄露任何内部条目信息）
  r.get('/major-events', (req, res) => {
    const user = getUser(req)
    const includeInternal = Boolean(user)
    const all = String(req.query.all || '') === '1'
    const rawLimit = Number(req.query.limit)
    const limit = all
      ? null
      : Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(50, Math.max(1, Math.floor(rawLimit)))
        : MAJOR_EVENT_MAX_ACTIVE
    const items = listPublicMajorEvents(db, { includeInternal, limit })
    res.json({
      items,
      maxActive: MAJOR_EVENT_MAX_ACTIVE,
      exampleBanner: MAJOR_EVENT_EXAMPLE_BANNER,
      loginHint: includeInternal ? null : '登录后可查看仅内部登录可见的重大事件',
    })
  })

  return r
}
