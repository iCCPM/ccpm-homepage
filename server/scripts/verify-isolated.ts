/**
 * 隔离验证：自动起临时库 + 动态空闲端口，依次运行 selfcheck、fullchain-test 与内置热门窗口检查。
 * 用法：npm run verify（或 tsx server/scripts/verify-isolated.ts）
 * 全程不写 server/data 下的示例库；结束后关闭服务并删除临时 DB（含 -wal/-shm）。
 */
import dotenv from 'dotenv'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(scriptDir, '../..')
// 与服务端一致：只加载仓库根目录 .env（子进程继承已加载的 process.env，不覆盖其中的 SQLITE_DRIVER）
dotenv.config({ path: path.resolve(repoRoot, '.env') })
const tsxCli = path.join(repoRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs')
const tsxBin = path.join(
  repoRoot,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'tsx.cmd' : 'tsx',
)

function tsxCommand(scriptPath: string): [string, string[]] {
  if (fs.existsSync(tsxCli)) return [process.execPath, [tsxCli, scriptPath]]
  return [tsxBin, [scriptPath]]
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<number | null> {
  if (child.exitCode !== null) return Promise.resolve(child.exitCode)
  if (child.signalCode !== null) return Promise.resolve(null)
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL')
      } catch {
        /* 忽略 */
      }
      resolve(child.exitCode)
    }, timeoutMs)
    child.once('exit', (code) => {
      clearTimeout(timer)
      resolve(code)
    })
  })
}

async function stopChild(child: ChildProcess | null) {
  if (!child || !child.pid) return
  if (child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32' && child.pid) {
    // tsx 会再派生子进程，Windows 下用 taskkill /T 结束整个进程树
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    child.kill('SIGTERM')
  }
  await waitForExit(child, 8000)
  if (child.exitCode === null && child.signalCode === null) {
    try {
      child.kill('SIGKILL')
    } catch {
      /* 忽略 */
    }
    await waitForExit(child, 2000)
  }
}

/** 通过 net listen(0, '127.0.0.1') 获取真正的空闲端口后立即关闭，把端口交给子进程 */
function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('无法获取空闲端口：address() 返回异常')))
        return
      }
      const port = addr.port
      srv.close((err) => {
        if (err) reject(err)
        else resolve(port)
      })
    })
  })
}

function runScript(
  scriptPath: string,
  env: NodeJS.ProcessEnv,
  timeoutMs = 180000,
): Promise<number | null> {
  const [cmd, args] = tsxCommand(scriptPath)
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: repoRoot,
      env,
      stdio: 'inherit',
      windowsHide: true,
    })
    let settled = false
    let timer: NodeJS.Timeout | undefined
    const finish = (code: number | null) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolve(code)
    }
    timer = setTimeout(() => {
      // 超时：结束子进程（Windows 下 tsx 会再派生子进程，用 taskkill /T）并标记失败（非 0）
      if (process.platform === 'win32' && child.pid) {
        spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      } else {
        try {
          child.kill('SIGKILL')
        } catch {
          /* 忽略 */
        }
      }
      finish(-1)
    }, timeoutMs)
    child.once('error', () => finish(-1))
    child.once('exit', (code) => finish(code))
  })
}

async function waitHealthy(
  base: string,
  child: ChildProcess,
  expectedDbFile: string,
  getLog: () => string,
  timeoutMs = 20000,
) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (!child.pid) {
      throw new Error(`服务进程未能启动：\n${getLog()}`)
    }
    if (child.exitCode !== null) {
      throw new Error(`服务进程提前退出（code=${child.exitCode}）：\n${getLog()}`)
    }
    let body: { dbFile?: unknown; dataProfile?: unknown } | null = null
    try {
      const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1500) })
      if (res.ok) {
        body = (await res.json().catch(() => null)) as {
          dbFile?: unknown
          dataProfile?: unknown
        } | null
      }
    } catch {
      /* 尚未就绪 */
    }
    if (body) {
      // 必须确认响应者是本次子进程：health.dbFile 等于本次临时库文件名，且 dataProfile 为 demo
      if (body.dbFile === expectedDbFile && body.dataProfile === 'demo') return
      throw new Error(
        `健康检查响应者不是本次子进程（期望 dbFile=${expectedDbFile}、dataProfile=demo，` +
          `实际 dbFile=${String(body.dbFile)}、dataProfile=${String(body.dataProfile)}；端口可能已被占用）：\n${getLog()}`,
      )
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`服务在 ${timeoutMs}ms 内未就绪：\n${getLog()}`)
}

/** 热门窗口检查：直接向临时库插入 12 天前与 2 天前各一次点击，验证 7/30 日窗口差值 */
async function hotWindowCheck(base: string, dbPath: string) {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(dbPath)
  let targetId = ''
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    // 优先选没有任何点击记录的已发布实践，避免种子/链路测试的旧点击干扰窗口差值
    const clean = db
      .prepare(
        `SELECT p.id AS id FROM practices p
         WHERE p.status = 'published'
           AND NOT EXISTS (
             SELECT 1 FROM engagements e
             WHERE e.target_type = 'practice' AND e.event_type = 'click' AND e.target_id = p.id
           )
         ORDER BY p.id LIMIT 1`,
      )
      .get() as { id?: string } | undefined
    const fallback = clean?.id
      ? undefined
      : (db
          .prepare(`SELECT id FROM practices WHERE status = 'published' ORDER BY id LIMIT 1`)
          .get() as { id?: string } | undefined)
    targetId = String(clean?.id ?? fallback?.id ?? '')
    assert(targetId, '没有已发布的实践，无法执行热门窗口检查')

    const insert = db.prepare(
      `INSERT OR IGNORE INTO engagements (id, user_id, target_type, target_id, event_type, created_at, window_key)
       VALUES (?, ?, 'practice', ?, 'click', ?, ?)`,
    )
    const now = Date.now()
    for (const daysAgo of [12, 2]) {
      const iso = new Date(now - daysAgo * 86400000).toISOString()
      const day = iso.slice(0, 10)
      // 每次使用不同随机 user_id + 不同日期 window_key，满足唯一索引
      const userId = `verify-window-${daysAgo}d-${randomUUID()}`
      insert.run(randomUUID(), userId, targetId, iso, `${day}:click`)
    }
  } finally {
    db.close()
  }

  const clicksAt = async (windowDays: number) => {
    const res = await fetch(
      `${base}/api/content/hot?category=all&windowDays=${windowDays}&sort=clicks`,
    )
    const body = (await res.json().catch(() => ({}))) as {
      items?: Array<{ id: string; clicks: number }>
    }
    assert(
      res.status === 200 && Array.isArray(body.items),
      `hot windowDays=${windowDays} 异常：${res.status}`,
    )
    const item = body.items!.find((x) => x.id === targetId)
    assert(item, `热门列表（windowDays=${windowDays}）找不到实践 ${targetId}`)
    return Number(item!.clicks)
  }
  const c7 = await clicksAt(7)
  const c30 = await clicksAt(30)
  assert(
    c30 === c7 + 1,
    `30 日窗口点击数应比 7 日多 1（12 天前的 click）：c7=${c7} c30=${c30}`,
  )

  // windowDays 非法值不应 500，应回退默认窗口
  const badRes = await fetch(`${base}/api/content/hot?windowDays=abc`)
  const badBody = (await badRes.json().catch(() => ({}))) as {
    items?: unknown
    windowDays?: unknown
  }
  assert(badRes.status === 200, `hot?windowDays=abc 期望 200，得 ${badRes.status}`)
  assert(Array.isArray(badBody.items), 'hot?windowDays=abc 应返回 items 数组')
  assert(
    Number.isFinite(Number(badBody.windowDays)) && Number(badBody.windowDays) > 0,
    `hot?windowDays=abc 应回退到有效默认窗口，得 ${JSON.stringify(badBody.windowDays)}`,
  )
  console.log(`✓ 热门窗口检查（target=${targetId}，c7=${c7}，c30=${c30}）`)
}

async function main() {
  const results: Array<{ item: string; ok: boolean; detail?: string }> = []
  const record = (item: string, ok: boolean, detail?: string) => {
    results.push({ item, ok, detail })
    if (ok) console.log(`✓ ${item}`)
    else console.error(`✗ ${item}: ${detail}`)
  }

  const driver = (process.env.SQLITE_DRIVER || 'better-sqlite3').trim() || 'better-sqlite3'
  // 临时库与 report-files 等上传文件统一放入本次临时目录，结束后整体递归清理
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thinktank-verify-'))
  const dbPath = path.join(tempDir, `thinktank-verify-${Date.now()}.sqlite`)
  const expectedDbFile = path.basename(dbPath)

  let server: ChildProcess | null = null
  let serverLog = ''
  const appendLog = (chunk: unknown) => {
    serverLog = (serverLog + String(chunk)).slice(-8000)
  }

  // 动态空闲端口 + 启动失败时换端口重试（应对端口释放与子进程绑定之间的竞争）
  const MAX_START_ATTEMPTS = 5
  let port = 0
  let base = ''
  let started = false
  let lastStartError = ''
  for (let attempt = 1; attempt <= MAX_START_ATTEMPTS; attempt++) {
    port = await getFreePort()
    base = `http://127.0.0.1:${port}`
    serverLog = ''
    const [cmd, args] = tsxCommand(path.join(repoRoot, 'server', 'index.ts'))
    const serverEnv: NodeJS.ProcessEnv = {
      ...process.env,
      PORT: String(port),
      DB_PATH: dbPath,
      DATA_PROFILE: 'demo',
      DEMO_AUTH_ENABLED: 'true',
      SQLITE_DRIVER: driver,
      EXPECT_SQLITE_DRIVER: driver,
    }
    server = spawn(cmd, args, {
      cwd: repoRoot,
      env: serverEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    server.on('error', (err) => {
      appendLog(`\n[spawn error] ${String(err)}\n`)
    })
    server.stdout?.setEncoding('utf8')
    server.stderr?.setEncoding('utf8')
    server.stdout?.on('data', appendLog)
    server.stderr?.on('data', appendLog)
    try {
      await waitHealthy(base, server, expectedDbFile, () => serverLog)
      started = true
      break
    } catch (e) {
      lastStartError = String(e)
      await stopChild(server)
      server = null
    }
  }

  const testEnv: NodeJS.ProcessEnv = {
    ...process.env,
    SELFCHECK_BASE: base,
    EXPECT_SQLITE_DRIVER: driver,
    EXPECT_DATA_PROFILE: 'demo',
  }

  try {
    if (started) {
      record(`启动临时服务（动态空闲端口 ${port}，临时库）`, true)
    } else {
      record('启动临时服务', false, lastStartError)
    }

    if (results.every((r) => r.ok)) {
      const c1 = await runScript(path.join(repoRoot, 'server', 'scripts', 'selfcheck.ts'), testEnv)
      record('selfcheck（子进程）', c1 === 0, `退出码 ${String(c1)}`)

      const c2 = await runScript(
        path.join(repoRoot, 'server', 'scripts', 'fullchain-test.ts'),
        testEnv,
      )
      record('fullchain-test（子进程）', c2 === 0, `退出码 ${String(c2)}`)

      try {
        await hotWindowCheck(base, dbPath)
        record('热门窗口检查（7/30 日与非法窗口）', true)
      } catch (e) {
        record('热门窗口检查（7/30 日与非法窗口）', false, String(e))
      }
    }
  } catch (e) {
    record('隔离验证流程', false, String(e))
  } finally {
    await stopChild(server)
    try {
      fs.rmSync(tempDir, { recursive: true, force: true })
    } catch {
      /* 忽略清理失败 */
    }
  }

  console.log('\n==== 隔离验证汇总 ====')
  for (const r of results) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.item}${r.ok ? '' : `：${r.detail}`}`)
  }
  const failed = results.filter((r) => !r.ok)
  if (failed.length) {
    console.error(`\n隔离验证失败 ${failed.length} 项`)
    process.exit(1)
  }
  console.log(`\n隔离验证全部通过 ${results.length} 项`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
