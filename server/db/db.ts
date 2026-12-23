/**
 * SQLite 访问适配层。
 * 默认 better-sqlite3（本机开发）；正式环境通过 SQLITE_DRIVER=node:sqlite
 * 收拢到与 CCPM360 相同的 Node 内置驱动（要求 Node >= 22.13）。
 * 只暴露业务代码实际用到的最小接口：prepare / exec / pragma / transaction / close。
 */

export interface SqliteStatement {
  get(...params: unknown[]): unknown
  all(...params: unknown[]): unknown[]
  run(...params: unknown[]): unknown
}

export interface SqliteDb {
  driver: 'better-sqlite3' | 'node:sqlite'
  prepare(sql: string): SqliteStatement
  exec(sql: string): void
  pragma(sql: string): void
  transaction<T extends (...args: never[]) => unknown>(fn: T): T
  close(): void
}

interface RawStatement {
  get(...params: unknown[]): unknown
  all(...params: unknown[]): unknown[]
  run(...params: unknown[]): unknown
}

/** 参数规范化：把 undefined 统一规整为 null（两种驱动共用） */
function normalizeParams(args: unknown[]): unknown[] {
  return args.map((a) => (a === undefined ? null : a))
}

/** 语句包装：两种驱动共用，get/all/run 调用前规范化参数 */
function wrapStatement(raw: RawStatement): SqliteStatement {
  return {
    get: (...args) => raw.get(...normalizeParams(args)),
    all: (...args) => raw.all(...normalizeParams(args)),
    run: (...args) => raw.run(...normalizeParams(args)),
  }
}

/**
 * 事务包装：基于 SAVEPOINT 且可嵌套（两种驱动共用）。
 * depth 0：BEGIN / COMMIT / ROLLBACK；
 * depth > 0：SAVEPOINT sp_<depth> / RELEASE sp_<depth> / ROLLBACK TO sp_<depth>。
 */
function createTransaction(exec: (sql: string) => void) {
  let depth = 0
  return function transaction<T extends (...args: never[]) => unknown>(fn: T): T {
    const wrapped = (...args: unknown[]) => {
      const level = depth
      if (level === 0) {
        exec('BEGIN')
      } else {
        exec(`SAVEPOINT sp_${level}`)
      }
      depth = level + 1
      const rollback = () => {
        depth = level
        try {
          if (level === 0) {
            exec('ROLLBACK')
          } else {
            exec(`ROLLBACK TO sp_${level}`)
            exec(`RELEASE sp_${level}`)
          }
        } catch {
          /* ignore rollback failure */
        }
      }
      try {
        const result = (fn as (...a: unknown[]) => unknown)(...args)
        // 事务回调必须同步：返回 Promise/thenable 时回滚并报错，避免提交后才执行异步写入
        if (result && typeof (result as { then?: unknown }).then === 'function') {
          rollback()
          throw new TypeError('transaction callback must be synchronous')
        }
        depth = level
        if (level === 0) {
          exec('COMMIT')
        } else {
          exec(`RELEASE sp_${level}`)
        }
        return result
      } catch (err) {
        rollback()
        throw err
      }
    }
    return wrapped as unknown as T
  }
}

async function openBetterSqlite(file: string): Promise<SqliteDb> {
  const mod = await import('better-sqlite3')
  const Database = mod.default
  const raw = new Database(file)
  return {
    driver: 'better-sqlite3',
    prepare: (sql) => wrapStatement(raw.prepare(sql) as unknown as RawStatement),
    exec: (sql) => {
      raw.exec(sql)
    },
    pragma: (sql) => {
      raw.pragma(sql)
    },
    transaction: createTransaction((sql) => raw.exec(sql)),
    close: () => raw.close(),
  }
}

async function openNodeSqlite(file: string): Promise<SqliteDb> {
  const { DatabaseSync } = await import('node:sqlite')
  const raw = new DatabaseSync(file)
  return {
    driver: 'node:sqlite',
    prepare: (sql) => wrapStatement(raw.prepare(sql) as unknown as RawStatement),
    exec: (sql) => {
      raw.exec(sql)
    },
    pragma: (sql) => {
      raw.exec(`PRAGMA ${sql}`)
    },
    transaction: createTransaction((sql) => raw.exec(sql)),
    close: () => raw.close(),
  }
}

export async function openSqlite(file: string, driver: string): Promise<SqliteDb> {
  const normalized = (driver || '').trim() || 'better-sqlite3'
  let db: SqliteDb
  if (normalized === 'node:sqlite' || normalized === 'node') {
    db = await openNodeSqlite(file)
  } else if (normalized === 'better-sqlite3') {
    db = await openBetterSqlite(file)
  } else {
    throw new Error('未知 SQLITE_DRIVER: ' + driver)
  }
  // 统一设置忙等待，降低并发写入时 SQLITE_BUSY 的概率
  db.pragma('busy_timeout = 5000')
  return db
}
