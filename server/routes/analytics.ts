import { Router } from 'express'
import type { Request, Response } from 'express'
import { randomUUID } from 'node:crypto'
import type { SqliteDb } from '../db/db.js'
import { config } from '../lib/config.js'
import { getUser } from '../middleware/session.js'
import { hasPermission } from '../lib/identities.js'
import { writeAudit } from '../lib/audit.js'

const SENSITIVE_PREFIXES = ['/cost', '/projects/hualong', '/admin']

const ROLE_DEPT: Record<string, string> = {
  demo_viewer: '示例·工程建设部',
  demo_contributor: '示例·现场施工管理',
  demo_cost: '示例·造价合同部',
  demo_reviewer: '示例·技术与设计部',
  demo_admin: '示例·项目群管理中心',
  guest: '示例·内网访客',
}

const ROUTE_LABELS: Record<string, string> = {
  '/': '首页',
  '/projects/hualong': '华龙项目群',
  '/units/global': '全球核电机组',
  '/units/domestic': '国内工期与红榜',
  '/cost': '造价分析',
  '/plans': '核电发展规划',
  '/topics': '先进建造技术专题',
  '/knowledge/experience': '经验反馈与良好实践',
  '/knowledge/peers': '同行动态',
  '/hot': '热门内容',
  '/ccpm': '关键链方法',
  '/contribute': '提交与审核',
  '/metrics': '建设指标说明',
  '/admin': '管理后台',
}

function normalizeRoute(raw: string): string {
  const clean = raw.split('?')[0].split('#')[0].trim() || '/'
  if (clean.startsWith('/topics/')) return '/topics'
  if (clean.startsWith('/knowledge/experience/')) return '/knowledge/experience'
  if (clean.startsWith('/knowledge/peers/')) return '/knowledge/peers'
  return clean.slice(0, 80)
}

function maskIp(ip: string | undefined): string {
  if (!ip) return '10.18.*.*'
  const clean = ip.replace(/^::ffff:/, '')
  if (clean === '127.0.0.1' || clean === '::1') return '10.18.24.*'
  const parts = clean.split('.')
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.*.*`
  return '10.18.*.*'
}

function seedDemoVisitsIfEmpty(db: SqliteDb) {
  if (config.dataProfile !== 'demo') return
  const countRow = db.prepare(`SELECT COUNT(*) AS c FROM page_visits`).get() as { c: number } | undefined
  if (Number(countRow?.c ?? 0) > 0) return

  const users = [
    { id: 'ad:demo_u01', display: '示例·张工 (AD: demo_u01)', dept: '示例·工程建设部', role: 'demo_viewer', ip: '10.18.24.*' },
    { id: 'ad:demo_u02', display: '示例·李工 (AD: demo_u02)', dept: '示例·造价合同部', role: 'demo_cost', ip: '10.18.31.*' },
    { id: 'ad:demo_u03', display: '示例·王工 (AD: demo_u03)', dept: '示例·项目群管理中心', role: 'demo_admin', ip: '10.18.24.*' },
    { id: 'ad:demo_u04', display: '示例·陈工 (AD: demo_u04)', dept: '示例·技术与设计部', role: 'demo_reviewer', ip: '10.18.19.*' },
    { id: 'ad:demo_u05', display: '示例·赵工 (AD: demo_u05)', dept: '示例·现场施工管理', role: 'demo_contributor', ip: '10.19.12.*' },
    { id: 'ad:demo_u06', display: '示例·刘工 (AD: demo_u06)', dept: '示例·工程建设部', role: 'demo_viewer', ip: '10.18.24.*' },
    { id: 'ad:demo_u07', display: '示例·周工 (AD: demo_u07)', dept: '示例·项目群管理中心', role: 'demo_viewer', ip: '10.18.25.*' },
    { id: 'ad:demo_u08', display: '示例·吴工 (AD: demo_u08)', dept: '示例·技术与设计部', role: 'demo_contributor', ip: '10.18.19.*' },
  ]

  const routeSpecs = [
    { route: '/projects/hualong', baseSec: 360, weight: 22 },
    { route: '/', baseSec: 175, weight: 20 },
    { route: '/units/global', baseSec: 268, weight: 15 },
    { route: '/units/domestic', baseSec: 245, weight: 12 },
    { route: '/cost', baseSec: 319, weight: 10 },
    { route: '/knowledge/experience', baseSec: 292, weight: 8 },
    { route: '/ccpm', baseSec: 346, weight: 7 },
    { route: '/plans', baseSec: 168, weight: 6 },
  ]

  const stmt = db.prepare(
    `INSERT INTO page_visits (id, user_id, user_display, dept, role, route, enter_at, active_seconds, is_sensitive, ip_masked)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )

  const now = Date.now()
  const peakHours = [9, 9, 10, 10, 11, 14, 15, 15, 16, 17]
  let idx = 0
  for (let dayOffset = 6; dayOffset >= 0; dayOffset--) {
    const dayCount = dayOffset === 5 || dayOffset === 6 ? 12 : 24
    for (let k = 0; k < dayCount; k++) {
      const u = users[(idx * 3 + k) % users.length]
      const rs = routeSpecs[(idx + k * 2) % routeSpecs.length]
      const hour = peakHours[(idx + k) % peakHours.length]
      const minute = (idx * 7 + k * 13) % 60
      const d = new Date(now - dayOffset * 86400_000)
      d.setHours(hour, minute, 0, 0)
      const sec = Math.max(30, rs.baseSec + ((idx * 29) % 110) - 50)
      const isSens = SENSITIVE_PREFIXES.some((p) => rs.route.startsWith(p)) ? 1 : 0
      stmt.run(
        `seed-visit-${idx++}`,
        u.id,
        u.display,
        u.dept,
        u.role,
        rs.route,
        d.toISOString(),
        sec,
        isSens,
        u.ip,
      )
    }
  }
}

export function analyticsRouter(db: SqliteDb) {
  const r = Router()
  seedDemoVisitsIfEmpty(db)

  // 前台轻量埋点：仅统计前台可见活跃时长（挂机超 300s 封顶）
  r.post('/analytics/visit', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>
    const rawRoute = typeof body.route === 'string' ? body.route : '/'
    const route = normalizeRoute(rawRoute)
    const rawSec = Number(body.activeSeconds ?? 0)
    const activeSeconds = Number.isFinite(rawSec) ? Math.min(300, Math.max(1, Math.round(rawSec))) : 1
    const user = getUser(req)
    const userId = user?.id || 'guest:intranet'
    const userDisplay = user?.displayName || '未登录访客（示例）'
    const role = user?.role || 'guest'
    const dept = ROLE_DEPT[role] || '示例·内网访客'
    const isSensitive = SENSITIVE_PREFIXES.some((p) => route.startsWith(p)) ? 1 : 0
    const ipMasked = maskIp(req.ip)

    db.prepare(
      `INSERT INTO page_visits (id, user_id, user_display, dept, role, route, enter_at, active_seconds, is_sensitive, ip_masked)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      randomUUID(),
      userId,
      userDisplay,
      dept,
      role,
      route,
      new Date().toISOString(),
      activeSeconds,
      isSensitive,
      ipMasked,
    )
    res.json({ ok: true })
  })

  // 管理后台访问统计（聚合图形）+ 受控实名访问明细
  r.get('/admin/analytics', (req: Request, res: Response) => {
    const user = getUser(req)
    if (!user || !hasPermission(user, 'admin:enter')) {
      res.status(403).json({ error: '权限不足或未登录（示例鉴权）', code: 'FORBIDDEN' })
      return
    }
    const rawDays = Number(req.query.days ?? 7)
    const days = [1, 7, 30, 90].includes(rawDays) ? rawDays : 7
    const since = new Date(Date.now() - days * 86400_000).toISOString()
    const includeDetails = String(req.query.includeDetails || '') === '1'
    const sensitiveOnly = String(req.query.sensitiveOnly || '') === '1'
    const routeFilter = typeof req.query.route === 'string' ? req.query.route.trim() : ''
    const queryUser = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : ''

    type VisitRow = {
      id: string
      user_id: string
      user_display: string
      dept: string
      role: string
      route: string
      enter_at: string
      active_seconds: number
      is_sensitive: number
      ip_masked: string
    }

    const rows = db
      .prepare(
        `SELECT id, user_id, user_display, dept, role, route, enter_at, active_seconds, is_sensitive, ip_masked
         FROM page_visits
         WHERE enter_at >= ?
         ORDER BY enter_at DESC`,
      )
      .all(since) as VisitRow[]

    const uvSet = new Set<string>()
    let totalSeconds = 0
    const byDay = new Map<string, { pv: number; uvs: Set<string> }>()
    const byPage = new Map<string, { pv: number; totalSec: number; uvs: Set<string> }>()
    const byDept = new Map<string, Set<string>>()
    // 7 days (Mon=0..Sun=6) x 13 hours (08..20)
    const heatmap: number[][] = Array.from({ length: 7 }, () => Array.from({ length: 13 }, () => 0))

    for (const row of rows) {
      uvSet.add(row.user_id)
      totalSeconds += Number(row.active_seconds || 0)

      const dayKey = row.enter_at.slice(0, 10)
      if (!byDay.has(dayKey)) byDay.set(dayKey, { pv: 0, uvs: new Set() })
      const dEntry = byDay.get(dayKey)!
      dEntry.pv += 1
      dEntry.uvs.add(row.user_id)

      if (!byPage.has(row.route)) byPage.set(row.route, { pv: 0, totalSec: 0, uvs: new Set() })
      const pEntry = byPage.get(row.route)!
      pEntry.pv += 1
      pEntry.totalSec += Number(row.active_seconds || 0)
      pEntry.uvs.add(row.user_id)

      if (!byDept.has(row.dept)) byDept.set(row.dept, new Set())
      byDept.get(row.dept)!.add(row.user_id)

      const dt = new Date(row.enter_at)
      if (!Number.isNaN(dt.getTime())) {
        const dow = (dt.getDay() + 6) % 7 // Mon=0 .. Sun=6
        const hr = dt.getHours()
        if (hr >= 8 && hr <= 20) {
          heatmap[dow][hr - 8] += 1
        }
      }
    }

    const series = [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({ date, pv: v.pv, uv: v.uvs.size }))

    const pages = [...byPage.entries()]
      .map(([route, v]) => ({
        route,
        label: ROUTE_LABELS[route] || route,
        pv: v.pv,
        uv: v.uvs.size,
        avgActiveSeconds: v.pv > 0 ? Math.round(v.totalSec / v.pv) : 0,
      }))
      .sort((a, b) => b.pv - a.pv)

    const departments = [...byDept.entries()]
      .map(([dept, set]) => ({
        dept,
        uv: set.size,
        pct: uvSet.size > 0 ? Math.round((set.size / uvSet.size) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.uv - a.uv)

    const canViewDetails = hasPermission(user, 'catalog:manage') || hasPermission(user, 'cost:grant')
    let details: Array<{
      id: string
      userDisplay: string
      dept: string
      route: string
      routeLabel: string
      enterAt: string
      activeSeconds: number
      isSensitive: boolean
      ipMasked: string
    }> = []

    if (includeDetails && canViewDetails) {
      writeAudit(db, user.id, 'analytics_realname_query', {
        days,
        sensitiveOnly,
        routeFilter: routeFilter || 'all',
      })
      details = rows
        .filter((row) => {
          if (sensitiveOnly && !row.is_sensitive) return false
          if (routeFilter && row.route !== routeFilter) return false
          if (queryUser) {
            const hay = `${row.user_display} ${row.dept} ${row.ip_masked}`.toLowerCase()
            if (!hay.includes(queryUser)) return false
          }
          return true
        })
        .slice(0, 40)
        .map((row) => ({
          id: row.id,
          userDisplay: row.user_display,
          dept: row.dept,
          route: row.route,
          routeLabel: ROUTE_LABELS[row.route] || row.route,
          enterAt: row.enter_at,
          activeSeconds: Number(row.active_seconds || 0),
          isSensitive: Boolean(row.is_sensitive),
          ipMasked: row.ip_masked,
        }))
    }

    const topPage = pages[0] || { route: '/', label: '首页', pv: 0, avgActiveSeconds: 0 }
    res.json({
      days,
      kpis: {
        uv: uvSet.size,
        pv: rows.length,
        avgActiveSeconds: rows.length > 0 ? Math.round(totalSeconds / rows.length) : 0,
        topRoute: topPage.route,
        topRouteLabel: topPage.label,
        topRouteSharePct: rows.length > 0 ? Math.round((topPage.pv / rows.length) * 1000) / 10 : 0,
        topRouteAvgSeconds: topPage.avgActiveSeconds,
      },
      series,
      heatmap,
      pages,
      departments,
      canViewDetails,
      details,
      exampleBanner: '示例数据，非生产数据',
    })
  })

  return r
}
