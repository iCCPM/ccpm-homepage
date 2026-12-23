import { Router } from 'express'
import type { SqliteDb } from '../db/db.js'
import { randomUUID } from 'node:crypto'
import { config } from '../lib/config.js'
import { getUser, requirePerm } from '../middleware/session.js'
import { hasPermission } from '../lib/identities.js'
import { writeAudit, writeContentHistory } from '../lib/audit.js'
import { exampleProv } from '../lib/provenance.js'
import { getCriticalChain } from '../db/catalog-store.js'
import { isInternalMajorEventRow } from '../lib/major-events.js'

type TargetType = 'practice' | 'news' | 'experience'

const text = (v: unknown, fallback = '') => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : fallback)

/** 解析数据库中的 JSON 字符串数组；格式异常时回退空数组。 */
function parseStringArray(raw: unknown): string[] {
  try {
    const parsed = JSON.parse(String(raw ?? '[]'))
    return Array.isArray(parsed) ? parsed.map((x) => text(x)).filter((x) => x !== '') : []
  } catch {
    return []
  }
}

function tableFor(kind: string): 'practices' | 'news' | 'comments' | 'topics' | null {
  if (kind === 'practice' || kind === 'experience' || kind === 'good_practice') return 'practices'
  if (kind === 'news') return 'news'
  if (kind === 'comment') return 'comments'
  if (kind === 'topic') return 'topics'
  return null
}

/** 有效打开登记：同一用户、同一内容、同一天只记一次（由唯一索引去重）。 */
function recordClick(db: SqliteDb, userId: string, targetType: 'practice' | 'news', targetId: string) {
  const now = new Date()
  const day = now.toISOString().slice(0, 10)
  db.prepare(
    `INSERT OR IGNORE INTO engagements (id, user_id, target_type, target_id, event_type, created_at, window_key)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(randomUUID(), userId, targetType, targetId, 'click', now.toISOString(), `${day}:click`)
}

function requireLogin(req: import('express').Request, res: import('express').Response) {
  const user = getUser(req)
  if (!user) {
    res.status(401).json({ error: '请先登录后再投稿', code: 'LOGIN_REQUIRED' })
    return null
  }
  return user
}

export function contentRouter(db: SqliteDb) {
  const r = Router()

  // 示例种子仅在 demo 数据档写入；kind 列已由 schema.ts 建好
  if (config.dataProfile === 'demo') {
    const exp = db.prepare(`SELECT COUNT(*) AS c FROM practices WHERE kind='experience'`).get() as {
      c: number
    }
    if (exp.c === 0) {
      db.prepare(`UPDATE practices SET kind='good_practice' WHERE id IN ('prac-open-top','prac-modular','prac-island')`).run()
      const now = '2026-12-10T08:00:00+08:00'
      db.prepare(
        `INSERT OR IGNORE INTO practices (
          id, title, stage_tags, problem, approach, conditions, effect, source_type,
          author_id, author_display, created_at, updated_at, status, reject_reason,
          like_count, comment_count, is_seed, kind, related_topic_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'seed', '示例编辑部', ?, ?, 'published', NULL, 2, 0, 1, 'experience', 'topic-heavy-lift')`,
      ).run(
        'exp-feedback-1',
        '经验反馈：示意吊装窗口协调（示例）',
        JSON.stringify(['安装']),
        '多专业窗口冲突导致等待（示例问题）。',
        '建立联合日计划与缓冲告警（示例做法）。',
        '需进度与施工协同例会机制。',
        '示例效果：等待时间下降（非真实成效）。',
        '内部示例文稿',
        now,
        now,
      )
    }
  }

  r.get('/practices', (req, res) => {
    const user = getUser(req)
    const stage = String(req.query.stage || '')
    const kind = String(req.query.kind || '') // experience | good_practice | ''
    const mine = String(req.query.mine || '') === '1'
    let sql = `SELECT * FROM practices WHERE 1=1`
    const params: unknown[] = []
    if (mine && user) {
      sql += ` AND author_id = ?`
      params.push(user.id)
    } else {
      sql += ` AND status = 'published'`
    }
    if (kind === 'experience' || kind === 'good_practice') {
      sql += ` AND kind = ?`
      params.push(kind)
    }
    if (stage) {
      sql += ` AND stage_tags LIKE ?`
      params.push(`%${stage}%`)
    }
    sql += ` ORDER BY updated_at DESC`
    const allRows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>
    // 游客隔离：标记为仅内部登录可见的重大事件，在公开列表中彻底隐藏
    const rows = user ? allRows : allRows.filter((row) => !isInternalMajorEventRow(row))
    res.json({
      items: rows.map(mapPractice),
      stages: ['土建', '吊装', '安装', '预制', '海工', '取排水'],
      kinds: [
        { id: 'experience', label: '经验反馈' },
        { id: 'good_practice', label: '良好实践' },
      ],
      exampleBanner: '示例数据，非生产数据',
      loginHint: user ? null : '登录后可投稿、点赞与评论；审核前内容不会公开',
    })
  })

  r.get('/news', (req, res) => {
    const user = getUser(req)
    const category = String(req.query.category || '')
    const mine = String(req.query.mine || '') === '1'
    let sql = `SELECT * FROM news WHERE 1=1`
    const params: unknown[] = []
    if (mine && user) {
      sql += ` AND submitter_id = ?`
      params.push(user.id)
    } else {
      sql += ` AND status = 'published'`
    }
    if (category) {
      sql += ` AND category = ?`
      params.push(category)
    }
    sql += ` ORDER BY updated_at DESC`
    const allRows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>
    // 游客隔离：标记为仅内部登录可见的重大事件，在公开列表中彻底隐藏
    const rows = user ? allRows : allRows.filter((row) => !isInternalMajorEventRow(row))
    res.json({
      items: rows.map(mapNews),
      categories: ['停复工', '工期创优', '造价创优', '里程碑'],
      exampleBanner: '示例数据，非生产数据',
      loginHint: user ? null : '登录后可投稿、点赞与评论；不伪造消息来源',
    })
  })

  r.get('/comments', (req, res) => {
    const targetType = text(req.query.targetType)
    const targetId = text(req.query.targetId)
    if (targetType !== 'practice' && targetType !== 'news') {
      res.status(400).json({ error: '无效目标类型', code: 'BAD_TARGET' })
      return
    }
    if (!targetId) {
      res.status(400).json({ error: '缺少目标编号', code: 'BAD_TARGET' })
      return
    }
    const table = targetType === 'practice' ? 'practices' : 'news'
    const target = db.prepare(`SELECT status, major_event_visibility FROM ${table} WHERE id = ?`).get(targetId) as
      | { status: string; major_event_visibility?: string }
      | undefined
    const commentUser = getUser(req)
    // 目标不存在、未发布或为仅内部可见重大事件（游客）时返回空列表，不泄漏内容
    if (!target || target.status !== 'published' || (!commentUser && isInternalMajorEventRow(target as Record<string, unknown>))) {
      res.json({
        targetType,
        targetId,
        items: [],
        exampleBanner: '示例数据，非生产数据',
      })
      return
    }
    const rows = db
      .prepare(
        `SELECT id, body, author_display, created_at FROM comments
         WHERE target_type = ? AND target_id = ? AND status = 'published'
         ORDER BY created_at ASC`,
      )
      .all(targetType, targetId) as Array<Record<string, unknown>>
    res.json({
      targetType,
      targetId,
      items: rows.map((row) => ({
        id: row.id,
        body: row.body,
        authorDisplay: row.author_display,
        createdAt: row.created_at,
      })),
      exampleBanner: '示例数据，非生产数据',
    })
  })

  r.post('/practices', (req, res) => {
    const user = requireLogin(req, res)
    if (!user) return
    if (!hasPermission(user, 'content:submit')) {
      res.status(403).json({ error: '当前身份不可投稿', code: 'FORBIDDEN' })
      return
    }
    const body = req.body ?? {}
    const id = randomUUID()
    const now = new Date().toISOString()
    const kind = body.kind === 'experience' ? 'experience' : 'good_practice'
    const stageTags = Array.isArray(body.stageTags)
      ? body.stageTags.map((x: unknown) => text(x)).filter((x) => x !== '')
      : []
    db.prepare(
      `INSERT INTO practices (
        id, title, stage_tags, problem, approach, conditions, effect, source_type,
        author_id, author_display, created_at, updated_at, status, reject_reason,
        like_count, comment_count, is_seed, kind
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', NULL, 0, 0, 0, ?)`,
    ).run(
      id,
      text(body.title) || '未命名示例',
      JSON.stringify(stageTags),
      text(body.problem),
      text(body.approach),
      text(body.conditions),
      text(body.effect),
      text(body.sourceType) || '用户投稿（示例）',
      user.id,
      user.displayName,
      now,
      now,
      kind,
    )
    writeContentHistory(db, {
      targetType: 'practice',
      targetId: id,
      actorId: user.id,
      action: 'create_draft',
      toStatus: 'draft',
    })
    res.status(201).json({ id, status: 'draft' })
  })

  r.post('/news', (req, res) => {
    const user = requireLogin(req, res)
    if (!user) return
    if (!hasPermission(user, 'content:submit')) {
      res.status(403).json({ error: '当前身份不可投稿', code: 'FORBIDDEN' })
      return
    }
    const body = req.body ?? {}
    const id = randomUUID()
    const now = new Date().toISOString()
    const sourceUrl = text(body.sourceUrl) || null
    db.prepare(
      `INSERT INTO news (
        id, category, title, summary, source_url, source_label,
        submitter_id, submitter_display, created_at, updated_at, status, reject_reason,
        like_count, comment_count, is_seed
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', NULL, 0, 0, 0)`,
    ).run(
      id,
      text(body.category) || '里程碑',
      text(body.title) || '未命名示例',
      text(body.summary),
      sourceUrl,
      text(body.sourceLabel) || '用户投稿（示例）',
      user.id,
      user.displayName,
      now,
      now,
    )
    writeContentHistory(db, {
      targetType: 'news',
      targetId: id,
      actorId: user.id,
      action: 'create_draft',
      toStatus: 'draft',
    })
    res.status(201).json({ id, status: 'draft' })
  })

  r.post('/:type/:id/transition', (req, res) => {
    const user = getUser(req)
    if (!user) {
      res.status(401).json({ error: '请先登录示例身份', code: 'UNAUTHENTICATED' })
      return
    }
    const type = String(req.params.type)
    const id = String(req.params.id)
    const action = text(req.body?.action)
    const reason = text(req.body?.reason).trim() || null
    const table = tableFor(type)
    if (!table) {
      res.status(400).json({ error: '未知类型', code: 'BAD_TYPE' })
      return
    }
    const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined
    if (!row) {
      res.status(404).json({ error: '未找到', code: 'NOT_FOUND' })
      return
    }
    const isTopic = table === 'topics'
    const ownerField =
      table === 'practices' ? 'author_id' : table === 'comments' ? 'author_id' : 'submitter_id'
    // 专题没有作者列：不按作者判定，所有动作都按审核权限处理
    const isOwner = isTopic ? false : row[ownerField] === user.id
    const canReview = hasPermission(user, 'content:review')
    const from = String(row.status)
    let to = from

    const transitions: Record<string, { need: 'owner' | 'reviewer'; next: string }> = {
      submit: { need: 'owner', next: 'pending' },
      withdraw: { need: 'owner', next: 'withdrawn' },
      approve: { need: 'reviewer', next: 'approved' },
      publish: { need: 'reviewer', next: 'published' },
      reject: { need: 'reviewer', next: 'rejected' },
      revise: { need: 'owner', next: 'draft' },
    }
    const t = transitions[action]
    if (!t) {
      res.status(400).json({ error: '未知操作', code: 'BAD_ACTION' })
      return
    }
    const allowedFrom: Record<string, string[]> = {
      submit: ['draft', 'rejected', 'withdrawn'],
      withdraw: ['pending', 'draft', 'approved', 'published'],
      approve: ['pending'],
      publish: ['approved'],
      reject: ['pending', 'approved'],
      revise: ['rejected', 'withdrawn', 'draft'],
    }
    if (!(allowedFrom[action] || []).includes(from)) {
      res.status(409).json({
        error: `当前状态 ${from} 不能执行 ${action}`,
        code: 'BAD_STATE',
      })
      return
    }
    const need = isTopic ? 'reviewer' : t.need
    if (need === 'owner' && !isOwner && !canReview) {
      res.status(403).json({ error: '仅作者可操作', code: 'FORBIDDEN' })
      return
    }
    if (need === 'reviewer' && !canReview) {
      res.status(403).json({ error: '需要审核权限', code: 'FORBIDDEN' })
      return
    }
    if (action === 'reject' && !(reason && reason.trim())) {
      res.status(400).json({ error: '退回必须填写原因', code: 'REASON_REQUIRED' })
      return
    }
    to = t.next
    if (table === 'comments') {
      db.prepare(`UPDATE comments SET status = ?, reject_reason = ? WHERE id = ?`).run(
        to,
        action === 'reject' ? reason : null,
        id,
      )
      if (to === 'published' && from !== 'published') {
        const parentTable = row.target_type === 'practice' ? 'practices' : 'news'
        db.prepare(`UPDATE ${parentTable} SET comment_count = comment_count + 1 WHERE id = ?`).run(
          row.target_id,
        )
      }
      if (from === 'published' && to !== 'published') {
        const parentTable = row.target_type === 'practice' ? 'practices' : 'news'
        db.prepare(
          `UPDATE ${parentTable} SET comment_count = CASE WHEN comment_count > 0 THEN comment_count - 1 ELSE 0 END WHERE id = ?`,
        ).run(row.target_id)
      }
    } else if (table === 'topics') {
      // topics 表没有 reject_reason 列；退回原因写入 content_history.note 与 audit
      db.prepare(`UPDATE topics SET status = ?, updated_at = ? WHERE id = ?`).run(
        to,
        new Date().toISOString(),
        id,
      )
    } else {
      db.prepare(
        `UPDATE ${table} SET status = ?, reject_reason = ?, updated_at = ? WHERE id = ?`,
      ).run(to, action === 'reject' ? reason : null, new Date().toISOString(), id)
    }
    writeContentHistory(db, {
      targetType:
        table === 'practices'
          ? 'practice'
          : table === 'comments'
            ? 'comment'
            : table === 'topics'
              ? 'topic'
              : 'news',
      targetId: id,
      actorId: user.id,
      action,
      fromStatus: from,
      toStatus: to,
      note: reason,
    })
    writeAudit(db, user.id, `content_${action}`, {
      table,
      id,
      from,
      to,
      ...(reason ? { reason } : {}),
    })
    res.json({ id, status: to })
  })

  r.get('/review-queue', requirePerm('content:review'), (_req, res) => {
    const practices = db
      .prepare(`SELECT * FROM practices WHERE status IN ('pending','approved') ORDER BY updated_at`)
      .all()
    const news = db
      .prepare(`SELECT * FROM news WHERE status IN ('pending','approved') ORDER BY updated_at`)
      .all()
    const comments = db
      .prepare(`SELECT * FROM comments WHERE status IN ('pending','approved') ORDER BY created_at`)
      .all()
    res.json({
      practices: (practices as Array<Record<string, unknown>>).map((row) => ({
        ...mapPractice(row),
        type: 'practice',
      })),
      news: (news as Array<Record<string, unknown>>).map((row) => ({
        ...mapNews(row),
        type: 'news',
      })),
      comments: (comments as Array<Record<string, unknown>>).map((row) => ({
        ...mapComment(row),
        type: 'comment',
      })),
      exampleBanner: '示例数据，非生产数据',
    })
  })

  r.get('/mine', (req, res) => {
    if (!requireLogin(req, res)) return
    const user = getUser(req)!
    const practices = db
      .prepare(`SELECT * FROM practices WHERE author_id = ? ORDER BY updated_at DESC`)
      .all(user.id)
    const news = db
      .prepare(`SELECT * FROM news WHERE submitter_id = ? ORDER BY updated_at DESC`)
      .all(user.id)
    const comments = db
      .prepare(`SELECT * FROM comments WHERE author_id = ? ORDER BY created_at DESC`)
      .all(user.id)
    res.json({
      practices: (practices as Array<Record<string, unknown>>).map(mapPractice),
      news: (news as Array<Record<string, unknown>>).map(mapNews),
      comments: (comments as Array<Record<string, unknown>>).map(mapComment),
    })
  })

  r.post('/engage', (req, res) => {
    const user = getUser(req)
    if (!user) {
      res.status(401).json({ error: '登录后可点赞/评论/计入有效点击', code: 'LOGIN_REQUIRED' })
      return
    }
    if (!hasPermission(user, 'content:submit')) {
      res.status(403).json({ error: '当前身份不可点赞或评论', code: 'FORBIDDEN' })
      return
    }
    const targetType = text(req.body?.targetType)
    const targetId = text(req.body?.targetId)
    const eventType = text(req.body?.eventType)
    const rawBody = text(req.body?.body)
    if (!['practice', 'news'].includes(targetType)) {
      res.status(400).json({ error: '无效目标', code: 'BAD_TARGET' })
      return
    }
    // 点击只由服务端详情 GET 内部 recordClick 登记，不允许客户端直接上报
    if (!['like', 'comment'].includes(eventType)) {
      res.status(400).json({ error: '无效事件', code: 'BAD_EVENT' })
      return
    }
    const commentBody = eventType === 'comment' ? rawBody.trim() : ''
    if (eventType === 'comment' && !commentBody) {
      res.status(400).json({ error: '评论内容不能为空', code: 'EMPTY_COMMENT' })
      return
    }
    if (eventType === 'comment' && commentBody.length > config.commentMaxLength) {
      res.status(400).json({ error: '评论过长', code: 'COMMENT_TOO_LONG' })
      return
    }
    const table = targetType === 'practice' ? 'practices' : 'news'
    const published = db.prepare(`SELECT status FROM ${table} WHERE id = ?`).get(targetId) as
      | { status: string }
      | undefined
    if (!published || published.status !== 'published') {
      res.status(404).json({ error: '只能对已发布内容互动', code: 'NOT_PUBLISHED' })
      return
    }
    const day = new Date().toISOString().slice(0, 10)
    if (eventType === 'comment') {
      const daily = db
        .prepare(`SELECT COUNT(*) AS c FROM comments WHERE author_id = ? AND created_at LIKE ?`)
        .get(user.id, `${day}%`) as { c: number }
      if (daily.c >= config.commentDailyLimit) {
        res.status(429).json({ error: '今日评论已达上限', code: 'COMMENT_LIMIT' })
        return
      }
    }
    const windowKey = `${day}:${eventType}`
    const id = randomUUID()
    let deduped = false
    try {
      db.prepare(
        `INSERT INTO engagements (id, user_id, target_type, target_id, event_type, created_at, window_key)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, user.id, targetType, targetId, eventType, new Date().toISOString(), windowKey)
    } catch {
      deduped = true
    }
    if (eventType === 'like' && !deduped) {
      db.prepare(`UPDATE ${table} SET like_count = like_count + 1 WHERE id = ?`).run(targetId)
    }
    if (eventType === 'comment') {
      const cid = randomUUID()
      db.prepare(
        `INSERT INTO comments (id, target_type, target_id, body, author_id, author_display, created_at, status, reject_reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL)`,
      ).run(
        cid,
        targetType,
        targetId,
        commentBody,
        user.id,
        user.displayName,
        new Date().toISOString(),
      )
      writeContentHistory(db, {
        targetType: 'comment',
        targetId: cid,
        actorId: user.id,
        action: 'create_pending',
        toStatus: 'pending',
      })
    }
    res.json({ ok: true, deduped })
  })

  r.get('/hot', (req, res) => {
    const fallbackDaysRaw = Math.floor(Number(config.hotDefaultWindowDays))
    const fallbackDays =
      Number.isFinite(fallbackDaysRaw) && fallbackDaysRaw >= 1 ? Math.min(365, fallbackDaysRaw) : 7
    const parsedDays = Number(text(req.query.windowDays) || config.hotDefaultWindowDays)
    const windowDays =
      Number.isFinite(parsedDays) && parsedDays >= 1
        ? Math.min(365, Math.floor(parsedDays))
        : fallbackDays
    const category = String(req.query.category || 'all') // all | experience | good_practice | news
    const sortBy = String(req.query.sort || 'score')
    const since = new Date(Date.now() - windowDays * 86400000).toISOString()
    const w = config.hotWeights

    const hotUser = getUser(req)
    const rawPracticeRows = db
      .prepare(`SELECT * FROM practices WHERE status='published'`)
      .all() as Array<Record<string, unknown>>
    const rawNewsRows = db
      .prepare(`SELECT * FROM news WHERE status='published'`)
      .all() as Array<Record<string, unknown>>
    const practiceRows = hotUser
      ? rawPracticeRows
      : rawPracticeRows.filter((row) => !isInternalMajorEventRow(row))
    const newsRows = hotUser ? rawNewsRows : rawNewsRows.filter((row) => !isInternalMajorEventRow(row))

    const countEvents = (type: string, id: string, ev: string) => {
      if (ev === 'comment') {
        return (
          db
            .prepare(
              `SELECT COUNT(*) AS c FROM comments
               WHERE target_type=? AND target_id=? AND status='published' AND julianday(created_at) >= julianday(?)`,
            )
            .get(type, id, since) as { c: number }
        ).c
      }
      return (
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM engagements
             WHERE target_type=? AND target_id=? AND event_type=? AND julianday(created_at) >= julianday(?)`,
          )
          .get(type, id, ev, since) as { c: number }
      ).c
    }

    type Hot = {
      rank?: number
      contentType: 'experience' | 'good_practice' | 'news'
      id: string
      title: string
      clicks: number
      likes: number
      comments: number
      score: number
      windowDays: number
      sourceLabel: string
      updatedAt: string
    }

    const items: Hot[] = []
    for (const p of practiceRows) {
      const kind = (p.kind as string) === 'experience' ? 'experience' : 'good_practice'
      if (category !== 'all' && category !== kind) continue
      const clicks = countEvents('practice', String(p.id), 'click')
      const likes = countEvents('practice', String(p.id), 'like')
      const comments = countEvents('practice', String(p.id), 'comment')
      items.push({
        contentType: kind,
        id: String(p.id),
        title: String(p.title),
        clicks,
        likes,
        comments,
        score: clicks * w.click + likes * w.like + comments * w.comment,
        windowDays,
        sourceLabel: String(p.source_type),
        updatedAt: String(p.updated_at),
      })
    }
    for (const n of newsRows) {
      if (category !== 'all' && category !== 'news') continue
      const clicks = countEvents('news', String(n.id), 'click')
      const likes = countEvents('news', String(n.id), 'like')
      const comments = countEvents('news', String(n.id), 'comment')
      items.push({
        contentType: 'news',
        id: String(n.id),
        title: String(n.title),
        clicks,
        likes,
        comments,
        score: clicks * w.click + likes * w.like + comments * w.comment,
        windowDays,
        sourceLabel: String(n.source_label),
        updatedAt: String(n.updated_at),
      })
    }

    items.sort((a, b) => (sortBy === 'clicks' ? b.clicks - a.clicks : b.score - a.score))
    const ranked = items.slice(0, 20).map((it, i) => ({ ...it, rank: i + 1 }))
    res.json({
      windowDays,
      category,
      categories: [
        { id: 'all', label: '全部' },
        { id: 'experience', label: '经验反馈' },
        { id: 'good_practice', label: '良好实践' },
        { id: 'news', label: '同行新闻' },
      ],
      weights: w,
      weightNote: '窗口内事件去重计数；得分=点击×w1+点赞×w2+评论×w3（可配），非历史累计',
      items: ranked,
      exampleBanner: '示例数据，非生产数据',
    })
  })

  r.get('/critical-chain', (_req, res) => {
    res.json(getCriticalChain(db))
  })

  r.get('/topics', (_req, res) => {
    const rows = db
      .prepare(`SELECT * FROM topics WHERE status = 'published' ORDER BY updated_at DESC`)
      .all() as Array<Record<string, unknown>>
    res.json({
      items: rows.map(mapTopic),
      exampleBanner: '示例数据，非生产数据',
    })
  })

  r.get('/topics/:id', (req, res) => {
    const row = db.prepare(`SELECT * FROM topics WHERE id = ?`).get(String(req.params.id)) as
      | Record<string, unknown>
      | undefined
    if (!row || row.status !== 'published') {
      res.status(404).json({ error: '未找到已发布专题', code: 'NOT_FOUND' })
      return
    }
    const relatedIds = parseStringArray(row.related_practice_ids)
    const topicUser = getUser(req)
    const related = relatedIds
      .map((id) => db.prepare(`SELECT id, title, status, major_event_visibility FROM practices WHERE id = ?`).get(id) as
        | { id: string; title: string; status: string; major_event_visibility?: string }
        | undefined)
      .filter((x) => x && x.status === 'published' && (topicUser || !isInternalMajorEventRow(x as Record<string, unknown>)))
      .map((x) => ({ id: x!.id, title: x!.title }))
    res.json({ item: { ...mapTopic(row), relatedPractices: related }, exampleBanner: '示例数据，非生产数据' })
  })

  r.get('/practices/:id', (req, res) => {
    const row = db.prepare(`SELECT * FROM practices WHERE id = ?`).get(String(req.params.id)) as
      | Record<string, unknown>
      | undefined
    const user = getUser(req)
    if (!row || (row.status !== 'published' && row.author_id !== user?.id && !hasPermission(user, 'content:review'))) {
      res.status(404).json({ error: '未找到', code: 'NOT_FOUND' })
      return
    }
    // 游客不可查看仅内部登录可见的重大事件原文
    if (!user && isInternalMajorEventRow(row)) {
      res.status(404).json({ error: '未找到', code: 'NOT_FOUND' })
      return
    }
    if (user && row.status === 'published' && req.method === 'GET') {
      recordClick(db, user.id, 'practice', String(row.id))
    }
    res.json({ item: mapPractice(row), exampleBanner: '示例数据，非生产数据' })
  })

  r.get('/news/:id', (req, res) => {
    const row = db.prepare(`SELECT * FROM news WHERE id = ?`).get(String(req.params.id)) as
      | Record<string, unknown>
      | undefined
    const user = getUser(req)
    if (!row || (row.status !== 'published' && row.submitter_id !== user?.id && !hasPermission(user, 'content:review'))) {
      res.status(404).json({ error: '未找到', code: 'NOT_FOUND' })
      return
    }
    // 游客不可查看仅内部登录可见的重大事件原文
    if (!user && isInternalMajorEventRow(row)) {
      res.status(404).json({ error: '未找到', code: 'NOT_FOUND' })
      return
    }
    if (user && row.status === 'published' && req.method === 'GET') {
      recordClick(db, user.id, 'news', String(row.id))
    }
    res.json({ item: mapNews(row), exampleBanner: '示例数据，非生产数据' })
  })

  return r
}

function mapPractice(row: Record<string, unknown>) {
  return {
    id: row.id,
    title: row.title,
    kind: row.kind || 'good_practice',
    stageTags: parseStringArray(row.stage_tags),
    problem: row.problem,
    summary: row.problem,
    approach: row.approach,
    conditions: row.conditions,
    effect: row.effect,
    sourceType: row.source_type,
    authorDisplay: row.author_display,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    status: row.status,
    rejectReason: row.reject_reason,
    likeCount: row.like_count,
    commentCount: row.comment_count,
    relatedTopicId: row.related_topic_id || null,
    provenance: exampleProv(String(row.source_type), '示例实践/经验条目', '条'),
  }
}

function parseJsonArray(raw: unknown): Array<Record<string, unknown>> {
  try {
    const parsed = JSON.parse(String(raw ?? '[]'))
    return Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : []
  } catch {
    return []
  }
}

function mapTopic(row: Record<string, unknown>) {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    applicability: row.applicability,
    boundary: row.boundary,
    body: row.body,
    relatedPracticeIds: parseStringArray(row.related_practice_ids),
    stageId: String(row.stage_id || ''),
    metrics: parseJsonArray(row.metrics_json),
    steps: parseJsonArray(row.steps_json),
    heroIcon: String(row.hero_icon || 'open-top'),
    heroImageData: row.hero_image_data == null ? null : String(row.hero_image_data),
    attachments: parseJsonArray(row.attachments_json),
    status: row.status,
    isExample: Boolean(row.is_example),
    updatedAt: row.updated_at,
    provenance: exampleProv('示例专题文稿', '专题只讲技术、适用条件和边界', '篇'),
  }
}

function mapComment(row: Record<string, unknown>) {
  return {
    id: row.id,
    targetType: row.target_type,
    targetId: row.target_id,
    body: row.body,
    authorDisplay: row.author_display,
    createdAt: row.created_at,
    status: row.status,
    rejectReason: row.reject_reason,
  }
}

function mapNews(row: Record<string, unknown>) {
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    summary: row.summary,
    sourceUrl: row.source_url,
    sourceLabel: row.source_label,
    submitterDisplay: row.submitter_display,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    status: row.status,
    rejectReason: row.reject_reason,
    likeCount: row.like_count,
    commentCount: row.comment_count,
    provenance: exampleProv(String(row.source_label), '示例同行动态；不伪造消息', '条'),
  }
}
