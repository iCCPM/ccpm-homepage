import { Router } from 'express'
import type { SqliteDb } from '../db/db.js'
import { config } from '../lib/config.js'
import { DEMO_IDENTITIES, buildSessionUser } from '../lib/identities.js'
import { getUser } from '../middleware/session.js'
import { writeAudit } from '../lib/audit.js'
import type { RoleId } from '../../shared/types.js'

export function authRouter(db: SqliteDb) {
  const r = Router()

  r.get('/status', (req, res) => {
    res.json({
      demoAuthEnabled: config.demoAuthEnabled,
      user: getUser(req),
      identities: config.demoAuthEnabled
        ? Object.values(DEMO_IDENTITIES).map((i) => ({
            role: i.role,
            displayName: i.displayName,
            note: i.note,
          }))
        : [],
      notice:
        '模拟身份仅用于纯示例环境，不得作为生产认证；真实 SSO 未配置时保持关闭。',
      sso: {
        configured: Boolean(config.internalSsoUrl),
        url: config.internalSsoUrl,
        label: config.internalSsoUrl ? '内部 SSO' : '待接入',
      },
    })
  })

  r.post('/demo-login', (req, res) => {
    if (!config.demoAuthEnabled) {
      res.status(503).json({
        error: '示例鉴权已关闭（DEMO_AUTH_ENABLED=false）',
        code: 'DEMO_AUTH_DISABLED',
      })
      return
    }
    const rawRole = req.body?.role
    const role = (typeof rawRole === 'string' ? rawRole : '') as RoleId
    if (!DEMO_IDENTITIES[role]) {
      res.status(400).json({ error: '未知示例身份', code: 'BAD_ROLE' })
      return
    }
    const user = buildSessionUser(role)
    // 登录时重建会话，防止会话固定攻击
    req.session.regenerate((err) => {
      if (err) {
        res.status(500).json({ error: '会话创建失败', code: 'SESSION_ERROR' })
        return
      }
      req.session.user = user
      req.session.save((saveErr) => {
        if (saveErr) {
          res.status(500).json({ error: '会话保存失败', code: 'SESSION_ERROR' })
          return
        }
        writeAudit(db, user.id, 'demo_login', { role })
        res.json({ user, watermark: user.watermark, auditHint: '已记录示例登录审计' })
      })
    })
  })

  r.post('/logout', (req, res) => {
    const uid = getUser(req)?.id
    req.session.destroy(() => {
      writeAudit(db, uid, 'logout', {})
      res.clearCookie('ccpm_demo_sid')
      res.json({ ok: true })
    })
  })

  r.get('/me', (req, res) => {
    const user = getUser(req)
    res.json({
      user,
      recentVisits: req.session.recentVisits ?? [],
    })
  })

  r.post('/recent-visits', (req, res) => {
    // 未登录不写 session
    if (!getUser(req)) {
      res.json({ recentVisits: [] })
      return
    }
    const rawPath = req.body?.path
    const path = typeof rawPath === 'string' ? rawPath : ''
    if (!path.startsWith('#') && !path.startsWith('/')) {
      res.status(400).json({ error: '仅记录站内路径', code: 'BAD_PATH' })
      return
    }
    if (path.length > 200) {
      res.status(400).json({ error: '路径过长（最多 200 字符）', code: 'BAD_PATH' })
      return
    }
    const prev = req.session.recentVisits ?? []
    req.session.recentVisits = [path, ...prev.filter((p) => p !== path)].slice(0, 8)
    res.json({ recentVisits: req.session.recentVisits })
  })

  return r
}
