import type { Request, Response, NextFunction } from 'express'
import session from 'express-session'
import { config } from '../lib/config.js'
import type { SqliteDb } from '../db/db.js'
import type { SessionUser } from '../../shared/types.js'

declare module 'express-session' {
  interface SessionData {
    user?: SessionUser
    recentVisits?: string[]
  }
}

const FALLBACK_MAX_AGE = 1000 * 60 * 60 * 12

/**
 * 会话持久化到智库自己的 SQLite 库（sessions 表），
 * 服务重启后已登录会话仍有效；与 CCPM360 的会话库分开。
 */
class SqliteSessionStore extends session.Store {
  private db: SqliteDb
  private timer: ReturnType<typeof setInterval>

  constructor(db: SqliteDb) {
    super()
    this.db = db
    this.prune()
    this.timer = setInterval(() => this.prune(), 30 * 60 * 1000)
    ;(this.timer as { unref?: () => void }).unref?.()
  }

  private prune() {
    try {
      this.db.prepare(`DELETE FROM sessions WHERE expire <= ?`).run(Date.now())
    } catch {
      /* 清理失败不影响服务 */
    }
  }

  get(sid: string, callback: (err: unknown, session?: session.SessionData | null) => void) {
    try {
      const row = this.db.prepare(`SELECT sess, expire FROM sessions WHERE sid = ?`).get(sid) as
        | { sess: string; expire: number }
        | undefined
      if (!row || row.expire <= Date.now()) {
        callback(null, null)
        return
      }
      callback(null, JSON.parse(row.sess) as session.SessionData)
    } catch (err) {
      callback(err)
    }
  }

  set(sid: string, sess: session.SessionData, callback?: (err?: unknown) => void) {
    try {
      const maxAge = sess.cookie?.originalMaxAge ?? FALLBACK_MAX_AGE
      const expire = Date.now() + maxAge
      this.db
        .prepare(
          `INSERT INTO sessions (sid, sess, expire) VALUES (?, ?, ?)
           ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expire = excluded.expire`,
        )
        .run(sid, JSON.stringify(sess), expire)
      callback?.()
    } catch (err) {
      callback?.(err)
    }
  }

  destroy(sid: string, callback?: (err?: unknown) => void) {
    try {
      this.db.prepare(`DELETE FROM sessions WHERE sid = ?`).run(sid)
      callback?.()
    } catch (err) {
      callback?.(err)
    }
  }

  touch(sid: string, sess: session.SessionData, callback?: (err?: unknown) => void) {
    try {
      const maxAge = sess.cookie?.originalMaxAge ?? FALLBACK_MAX_AGE
      this.db.prepare(`UPDATE sessions SET expire = ? WHERE sid = ?`).run(Date.now() + maxAge, sid)
      callback?.()
    } catch (err) {
      callback?.(err)
    }
  }
}

export function createSessionMiddleware(db: SqliteDb) {
  return session({
    name: 'ccpm_demo_sid',
    secret: config.sessionSecret,
    store: new SqliteSessionStore(db),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSecure,
      maxAge: 1000 * 60 * 60 * 12,
    },
  })
}

export function getUser(req: Request): SessionUser | null {
  return req.session.user ?? null
}

export function requirePerm(perm: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = getUser(req)
    if (!user || !user.permissions.includes(perm)) {
      res.status(403).json({
        error: '权限不足或未登录（示例鉴权）',
        code: 'FORBIDDEN',
      })
      return
    }
    next()
  }
}
