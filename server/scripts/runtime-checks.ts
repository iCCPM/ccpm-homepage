/**
 * 运行时检查（独立进程验证）：
 *  a) 生产模式冒烟（DEMO_AUTH 关闭、空库目录返回空、demo-login 503、缺 SESSION_SECRET 退出非 0）
 *  b) 会话跨重启（登录→重启仍有效→退出→重启后旧 cookie 403）
 *  c) 备份检查（backup.ts 输出内容、manifest camelCase、VACUUM 快照可读、缺失 DB 失败）
 * 用法：npm run verify:runtime（或 tsx server/scripts/runtime-checks.ts）
 * 全部使用临时目录与随机端口，结束后清理。
 */
import dotenv from 'dotenv'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(scriptDir, '../..')
// 与服务端保持一致：只加载仓库根目录 .env（SQLITE_DRIVER 等在脚本内同步读取）
dotenv.config({ path: path.resolve(repoRoot, '.env') })
const tsxCli = path.join(repoRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs')
const tsxBin = path.join(
  repoRoot,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'tsx.cmd' : 'tsx',
)

const driver = (process.env.SQLITE_DRIVER || 'better-sqlite3').trim() || 'better-sqlite3'

function tsxCommand(scriptPath: string): [string, string[]] {
  if (fs.existsSync(tsxCli)) return [process.execPath, [tsxCli, scriptPath]]
  return [tsxBin, [scriptPath]]
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

function pickPort(offset: number) {
  return 18800 + ((process.pid + offset * 73) % 500)
}

interface ServerHandle {
  child: ChildProcess
  base: string
  getLog: () => string
  getError: () => Error | null
}

function startServer(port: number, env: Record<string, string>): ServerHandle {
  const [cmd, args] = tsxCommand(path.join(repoRoot, 'server', 'index.ts'))
  let log = ''
  let spawnError: Error | null = null
  const append = (chunk: unknown) => {
    log = (log + String(chunk)).slice(-8000)
  }
  const child = spawn(cmd, args, {
    cwd: repoRoot,
    env: { ...process.env, PORT: String(port), SQLITE_DRIVER: driver, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  child.on('error', (err) => {
    spawnError = err instanceof Error ? err : new Error(String(err))
    append(`\n[spawn error] ${String(err)}\n`)
  })
  child.stdout?.setEncoding('utf8')
  child.stderr?.setEncoding('utf8')
  child.stdout?.on('data', append)
  child.stderr?.on('data', append)
  return { child, base: `http://127.0.0.1:${port}`, getLog: () => log, getError: () => spawnError }
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<number | null> {
  if (!child.pid) return Promise.resolve(null)
  if (child.exitCode !== null) return Promise.resolve(child.exitCode)
  if (child.signalCode !== null) return Promise.resolve(null)
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(null)
    }, timeoutMs)
    child.once('exit', (code) => {
      clearTimeout(timer)
      resolve(code)
    })
  })
}

async function stopServer(handle: ServerHandle | null) {
  if (!handle) return
  const child = handle.child
  // 子进程未成功拉起（spawn error）时无需也无法结束
  if (handle.getError() || !child.pid) return
  if (child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32' && child.pid) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    child.kill('SIGTERM')
  }
  const code = await waitForExit(child, 8000)
  if (code === null && child.exitCode === null && child.signalCode === null) {
    try {
      child.kill('SIGKILL')
    } catch {
      /* 忽略 */
    }
    await waitForExit(child, 2000)
  }
}

async function waitHealth(handle: ServerHandle, timeoutMs = 20000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const spawnErr = handle.getError()
    if (spawnErr) {
      throw new Error(`服务进程启动失败：${String(spawnErr)}：\n${handle.getLog()}`)
    }
    if (handle.child.exitCode !== null) {
      throw new Error(`服务进程提前退出（code=${handle.child.exitCode}）：\n${handle.getLog()}`)
    }
    try {
      const res = await fetch(`${handle.base}/api/health`, {
        signal: AbortSignal.timeout(1500),
      })
      if (res.ok) {
        return (await res.json()) as {
          ok?: boolean
          dataProfile?: string
          demoAuthEnabled?: boolean
          sqliteDriver?: string
        }
      }
    } catch {
      /* 尚未就绪 */
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`服务在 ${timeoutMs}ms 内未就绪：\n${handle.getLog()}`)
}

function cleanupDb(dbPath: string) {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(dbPath + suffix, { force: true })
    } catch {
      /* 忽略 */
    }
  }
}

async function checkProduction(tmpRoot: string) {
  // 放入独立子目录，隔离 report-files 上传目录，便于断言生产档零文件
  const prodDir = path.join(tmpRoot, 'prod')
  const dbPath = path.join(prodDir, 'prod.sqlite')
  const port = pickPort(1)
  const handle = startServer(port, {
    DATA_PROFILE: 'production',
    SESSION_SECRET: 'prod-check-secret',
    // 显式覆盖本地 .env 里的 DEMO_AUTH_ENABLED=true，验证生产档默认关闭
    DEMO_AUTH_ENABLED: 'false',
    DB_PATH: dbPath,
  })
  try {
    const health = await waitHealth(handle)
    assert(
      health.dataProfile === 'production',
      `生产模式 health.dataProfile 应为 production，得 ${String(health.dataProfile)}`,
    )
    assert(
      health.demoAuthEnabled === false,
      `生产模式 health.demoAuthEnabled 应为 false，得 ${String(health.demoAuthEnabled)}`,
    )

    const loginRes = await fetch(`${handle.base}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'demo_viewer' }),
    })
    assert(loginRes.status === 503, `生产模式 demo-login 应 503，得 ${loginRes.status}`)

    const statusRes = await fetch(`${handle.base}/api/auth/status`)
    const statusBody = (await statusRes.json().catch(() => ({}))) as { identities?: unknown }
    assert(
      statusRes.status === 200 &&
        Array.isArray(statusBody.identities) &&
        statusBody.identities.length === 0,
      `生产模式 identities 应为 []，得 ${JSON.stringify(statusBody.identities)}`,
    )

    const practicesRes = await fetch(`${handle.base}/api/content/practices`)
    const practicesBody = (await practicesRes.json().catch(() => ({}))) as { items?: unknown }
    assert(
      practicesRes.status === 200 &&
        Array.isArray(practicesBody.items) &&
        practicesBody.items.length === 0,
      `生产空库 practices 应为 []，得 ${JSON.stringify(practicesBody.items)?.slice(0, 160)}`,
    )

    const overviewRes = await fetch(`${handle.base}/api/admin/overview`)
    assert(overviewRes.status === 403, `生产模式未登录 admin/overview 应 403，得 ${overviewRes.status}`)

    const analyticsRes = await fetch(`${handle.base}/api/admin/analytics`)
    assert(
      analyticsRes.status === 403,
      `生产模式未登录 admin/analytics 应 403，得 ${analyticsRes.status}`,
    )

    const unitsRes = await fetch(`${handle.base}/api/catalog/global-units`)
    const unitsBody = (await unitsRes.json().catch(() => ({}))) as {
      items?: unknown
      catalog?: { isExample?: unknown } | null
    }
    assert(
      unitsRes.status === 200 && Array.isArray(unitsBody.items) && unitsBody.items.length === 0,
      `生产空库无已发布批次时目录应返回空数组，得 ${JSON.stringify(unitsBody.items)?.slice(0, 160)}`,
    )
    const ex = unitsBody.catalog?.isExample
    assert(
      ex === true || ex === undefined || ex === null,
      `生产空库 catalog.isExample 应为 true 或空，得 ${JSON.stringify(ex)}`,
    )

    // 生产空库：首页前三项指标保持空/0，不混入 demo 的地球 CSV 快照口径
    const metricsRes = await fetch(`${handle.base}/api/catalog/metrics`)
    const metricsRaw = await metricsRes.text()
    const metricsBody = JSON.parse(metricsRaw || '{}') as {
      metrics?: Array<{
        id?: string
        value?: number | string
        provenance?: { sourceLabel?: string; updatedAt?: string }
      }>
    }
    const metricMap = new Map(
      (metricsBody.metrics || []).map((m) => [String(m.id || ''), m]),
    )
    const prodTopIds = ['global_total', 'global_operating', 'domestic_construction']
    assert(
      metricsRes.status === 200 &&
        prodTopIds.every((id) => Number(metricMap.get(id)?.value) === 0),
      `生产空库前三项指标应为 0，得 ${JSON.stringify(
        prodTopIds.map((id) => metricMap.get(id)?.value),
      )}`,
    )
    assert(
      !metricsRaw.includes('IAEA PRIS 快照') &&
        prodTopIds.every((id) => metricMap.get(id)?.provenance?.sourceLabel !== 'IAEA PRIS 快照'),
      `生产模式不应混入 IAEA PRIS 快照口径，得 ${JSON.stringify(
        metricMap.get('global_total')?.provenance,
      )}`,
    )

    // 生产空库：规划 groups 为空（或每个 group 的 years 为空）
    const plansRes = await fetch(`${handle.base}/api/catalog/plans`)
    const plansBody = (await plansRes.json().catch(() => ({}))) as {
      groups?: unknown
      cutoffYear?: unknown
      defaultWindow?: unknown
      defaultYears?: unknown
      windows?: { bridge10?: unknown }
      defaultRule?: unknown
    }
    assert(
      plansRes.status === 200 && Array.isArray(plansBody.groups),
      `生产空库规划 groups 应为数组，得 ${plansRes.status} ${JSON.stringify(plansBody.groups)?.slice(0, 160)}`,
    )
    const planGroups = plansBody.groups as Array<{ years?: unknown; approvalHistory?: unknown }>
    assert(
      planGroups.length === 0,
      `生产空库规划 groups 应为空数组（零演示预测/核准种子），得 ${JSON.stringify(planGroups)?.slice(0, 200)}`,
    )
    const prodDefaultYears = Array.isArray(plansBody.defaultYears)
      ? (plansBody.defaultYears as number[])
      : []
    const prodBridge10 = Array.isArray(plansBody.windows?.bridge10)
      ? (plansBody.windows?.bridge10 as number[])
      : []
    const prodCutoffYear = Number(plansBody.cutoffYear)
    assert(
      plansBody.defaultWindow === 'bridge10' &&
        prodDefaultYears.length === 10 &&
        prodDefaultYears[0] === prodCutoffYear - 4 &&
        prodDefaultYears[9] === prodCutoffYear + 5 &&
        prodDefaultYears.join(',') === prodBridge10.join(',') &&
        String(plansBody.defaultRule || '').includes('近 5 年 + 未来 5 年'),
      `生产模式规划默认时间窗应为跨越视角（近 5 年 + 未来 5 年），得 ${JSON.stringify({
        defaultWindow: plansBody.defaultWindow,
        defaultYears: prodDefaultYears,
        cutoffYear: plansBody.cutoffYear,
        bridge10: prodBridge10,
        defaultRule: plansBody.defaultRule,
      })}`,
    )
    const tplAnonRes = await fetch(
      `${handle.base}/api/admin/catalog/plans/template?scope=global`,
    )
    assert(
      tplAnonRes.status === 401 || tplAnonRes.status === 403,
      `生产模式未登录下载规划模板应被拒绝（401/403），得 ${tplAnonRes.status}`,
    )

    // 生产空库：华龙 hpr10 为空
    const hualongRes = await fetch(`${handle.base}/api/catalog/hualong?group=hpr10`)
    const hualongBody = (await hualongRes.json().catch(() => ({}))) as { items?: unknown }
    assert(
      hualongRes.status === 200 && Array.isArray(hualongBody.items) && hualongBody.items.length === 0,
      `生产空库华龙 hpr10 items 应为 []，得 ${hualongRes.status} ${JSON.stringify(hualongBody.items)?.slice(0, 160)}`,
    )

    // 生产空库：国内红榜为空
    const redRes = await fetch(`${handle.base}/api/catalog/domestic-red`)
    const redBody = (await redRes.json().catch(() => ({}))) as { items?: unknown }
    assert(
      redRes.status === 200 && Array.isArray(redBody.items) && redBody.items.length === 0,
      `生产空库国内红榜 items 应为 []，得 ${redRes.status} ${JSON.stringify(redBody.items)?.slice(0, 160)}`,
    )

    // 生产空库：专题为空
    const topicsRes = await fetch(`${handle.base}/api/content/topics`)
    const topicsBody = (await topicsRes.json().catch(() => ({}))) as { items?: unknown }
    assert(
      topicsRes.status === 200 && Array.isArray(topicsBody.items) && topicsBody.items.length === 0,
      `生产空库专题 items 应为 []，得 ${topicsRes.status} ${JSON.stringify(topicsBody.items)?.slice(0, 160)}`,
    )

    // 生产空库：重大事件通告条为空（零示例种子）
    const majorRes = await fetch(`${handle.base}/api/major-events`)
    const majorBody = (await majorRes.json().catch(() => ({}))) as { items?: unknown }
    assert(
      majorRes.status === 200 && Array.isArray(majorBody.items) && majorBody.items.length === 0,
      `生产空库重大事件 items 应为 []，得 ${majorRes.status} ${JSON.stringify(majorBody.items)?.slice(0, 160)}`,
    )
    const majorAllRes = await fetch(`${handle.base}/api/major-events?all=1`)
    const majorAllBody = (await majorAllRes.json().catch(() => ({}))) as { items?: unknown }
    assert(
      majorAllRes.status === 200 &&
        Array.isArray(majorAllBody.items) &&
        majorAllBody.items.length === 0,
      `生产空库查看全部重大事件应为 []，得 ${majorAllRes.status} ${JSON.stringify(majorAllBody.items)?.slice(0, 160)}`,
    )

    // 生产空库：行业报告零种子（列表/精选为空，示例种子详情/预览/下载 404）
    const reportsRes = await fetch(`${handle.base}/api/reports`)
    const reportsRaw = await reportsRes.text()
    const reportsBody = JSON.parse(reportsRaw || '{}') as { items?: unknown[] }
    assert(
      reportsRes.status === 200 &&
        Array.isArray(reportsBody.items) &&
        reportsBody.items.length === 0,
      `生产空库行业报告列表应为 []，得 ${reportsRes.status} ${reportsRaw.slice(0, 160)}`,
    )
    const reportsFeatured = await fetch(`${handle.base}/api/reports?featured=1`)
    const reportsFeaturedBody = (await reportsFeatured.json().catch(() => ({}))) as {
      items?: unknown[]
    }
    assert(
      reportsFeatured.status === 200 &&
        Array.isArray(reportsFeaturedBody.items) &&
        reportsFeaturedBody.items.length === 0,
      `生产空库行业报告 featured 应为 []，得 ${JSON.stringify(reportsFeaturedBody.items)?.slice(0, 160)}`,
    )
    for (const seedId of [
      'report-global-trend-example',
      'report-domestic-gen3-example',
      'report-hualong-intl-benchmark-example',
      'report-hualong-cn-benchmark-example',
    ]) {
      for (const suffix of ['', '/preview', '/download']) {
        const r = await fetch(`${handle.base}/api/reports/${seedId}${suffix}`)
        assert(
          r.status === 404,
          `生产空库示例报告 ${seedId}${suffix} 应 404，得 ${r.status}`,
        )
      }
    }

    // 生产空库：堆型对标零种子
    const reactorRes = await fetch(`${handle.base}/api/catalog/reactor-benchmark`)
    const reactorRaw = await reactorRes.text()
    const reactorBody = JSON.parse(reactorRaw || '{}') as { items?: unknown[] }
    assert(
      reactorRes.status === 200 &&
        Array.isArray(reactorBody.items) &&
        reactorBody.items.length === 0,
      `生产空库堆型对标 items 应为 []，得 ${reactorRes.status} ${reactorRaw.slice(0, 160)}`,
    )

    // 生产空库：进度计划对标零种子
    const scheduleRes = await fetch(`${handle.base}/api/catalog/schedule-benchmark`)
    const scheduleRaw = await scheduleRes.text()
    const scheduleBody = JSON.parse(scheduleRaw || '{}') as {
      items?: unknown[]
      hiddenInternalCount?: number
    }
    assert(
      scheduleRes.status === 200 &&
        Array.isArray(scheduleBody.items) &&
        scheduleBody.items.length === 0 &&
        scheduleBody.hiddenInternalCount === 0,
      `生产空库进度计划对标 items 应为 []，得 ${scheduleRes.status} ${scheduleRaw.slice(0, 200)}`,
    )

    // 生产空库：三平三高三优零种子（9 维/成果/案例均为空，受控文件直链 404）
    const methRes = await fetch(`${handle.base}/api/methodology/three-principles`)
    const methRaw = await methRes.text()
    const methBody = JSON.parse(methRaw || '{}') as {
      dimensions?: unknown[]
      achievements?: unknown[]
      cases?: unknown[]
      hiddenInternalCount?: number
    }
    assert(
      methRes.status === 200 &&
        Array.isArray(methBody.dimensions) &&
        methBody.dimensions.length === 0 &&
        Array.isArray(methBody.achievements) &&
        methBody.achievements.length === 0 &&
        Array.isArray(methBody.cases) &&
        methBody.cases.length === 0 &&
        methBody.hiddenInternalCount === 0,
      `生产空库三平三高三优应为空，得 ${methRes.status} ${methRaw.slice(0, 160)}`,
    )
    for (const suffix of ['preview', 'download']) {
      const r = await fetch(
        `${handle.base}/api/methodology/three-principles/file/mfile-fcd-policy/${suffix}`,
      )
      assert(
        r.status === 404,
        `生产空库三平三高三优受控文件 ${suffix} 应 404，得 ${r.status}`,
      )
    }
  } finally {
    await stopServer(handle)
  }

  // 生产档零演示种子：page_visits 表必须存在且为 0 行（analytics 路由启动时不写入演示访问种子）
  {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(dbPath)
    try {
      const row = db.prepare('SELECT COUNT(*) AS c FROM page_visits').get() as
        | { c?: number }
        | undefined
      assert(
        Number(row?.c ?? -1) === 0,
        `生产档 page_visits 应为 0 行（零演示种子），实际 ${String(row?.c)}`,
      )
      const majorRow = db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM practices WHERE id LIKE 'seed-major-%' OR major_event_enabled = 1) +
            (SELECT COUNT(*) FROM news WHERE id LIKE 'seed-major-%' OR major_event_enabled = 1) AS c`,
        )
        .get() as { c?: number } | undefined
      assert(
        Number(majorRow?.c ?? -1) === 0,
        `生产档重大事件示例种子应为 0（零演示种子），实际 ${String(majorRow?.c)}`,
      )
      const markerRow = db
        .prepare(`SELECT COUNT(*) AS c FROM app_meta WHERE key = 'major_event_seed_v1'`)
        .get() as { c?: number } | undefined
      assert(
        Number(markerRow?.c ?? -1) === 0,
        `生产档不应写入重大事件种子标记，实际 ${String(markerRow?.c)}`,
      )
      const reportRow = db
        .prepare('SELECT COUNT(*) AS c FROM industry_reports')
        .get() as { c?: number } | undefined
      assert(
        Number(reportRow?.c ?? -1) === 0,
        `生产档 industry_reports 应为 0 行（零演示种子），实际 ${String(reportRow?.c)}`,
      )
      const reportMarker = db
        .prepare(`SELECT COUNT(*) AS c FROM seed_meta WHERE key = 'industry_reports_seed_v1'`)
        .get() as { c?: number } | undefined
      assert(
        Number(reportMarker?.c ?? -1) === 0,
        `生产档不应写入行业报告种子标记，实际 ${String(reportMarker?.c)}`,
      )
      const reactorMarker = db
        .prepare(`SELECT COUNT(*) AS c FROM seed_meta WHERE key = 'reactor_benchmark_seed_v1'`)
        .get() as { c?: number } | undefined
      assert(
        Number(reactorMarker?.c ?? -1) === 0,
        `生产档不应写入堆型对标种子标记，实际 ${String(reactorMarker?.c)}`,
      )
      const reactorDoc = db
        .prepare(`SELECT COUNT(*) AS c FROM catalog_docs WHERE key = 'reactor-benchmark'`)
        .get() as { c?: number } | undefined
      assert(
        Number(reactorDoc?.c ?? -1) === 0,
        `生产档 catalog_docs 不应写入 reactor-benchmark 行，实际 ${String(reactorDoc?.c)}`,
      )
      const scheduleMarker = db
        .prepare(`SELECT COUNT(*) AS c FROM seed_meta WHERE key = 'schedule_benchmark_seed_v1'`)
        .get() as { c?: number } | undefined
      assert(
        Number(scheduleMarker?.c ?? -1) === 0,
        `生产档不应写入进度计划对标种子标记，实际 ${String(scheduleMarker?.c)}`,
      )
      const scheduleDoc = db
        .prepare(`SELECT COUNT(*) AS c FROM catalog_docs WHERE key = 'schedule-benchmark'`)
        .get() as { c?: number } | undefined
      assert(
        Number(scheduleDoc?.c ?? -1) === 0,
        `生产档 catalog_docs 不应写入 schedule-benchmark 行，实际 ${String(scheduleDoc?.c)}`,
      )
      const methRows = db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM methodology_docs) +
            (SELECT COUNT(*) FROM methodology_drafts) +
            (SELECT COUNT(*) FROM methodology_batches) +
            (SELECT COUNT(*) FROM methodology_files) AS c`,
        )
        .get() as { c?: number } | undefined
      assert(
        Number(methRows?.c ?? -1) === 0,
        `生产档 methodology_* 四表应均为 0 行（零演示种子），实际合计 ${String(methRows?.c)}`,
      )
      const methMarker = db
        .prepare(`SELECT COUNT(*) AS c FROM seed_meta WHERE key = 'methodology_seed_v1'`)
        .get() as { c?: number } | undefined
      assert(
        Number(methMarker?.c ?? -1) === 0,
        `生产档不应写入 methodology_seed_v1 种子标记，实际 ${String(methMarker?.c)}`,
      )
    } finally {
      db.close()
    }
  }
  const prodFilesDir = path.join(prodDir, 'report-files')
  assert(
    !fs.existsSync(prodFilesDir) || fs.readdirSync(prodFilesDir).length === 0,
    `生产档不应写入 report-files 文件，实际 ${fs.existsSync(prodFilesDir) ? JSON.stringify(fs.readdirSync(prodFilesDir)) : '目录不存在'}`,
  )
  const prodMethDir = path.join(prodDir, 'methodology-files')
  assert(
    !fs.existsSync(prodMethDir) || fs.readdirSync(prodMethDir).length === 0,
    `生产档不应写入 methodology-files 文件，实际 ${fs.existsSync(prodMethDir) ? JSON.stringify(fs.readdirSync(prodMethDir)) : '目录不存在'}`,
  )

  // 缺 SESSION_SECRET：生产模式进程应退出非 0
  const missingDb = path.join(tmpRoot, 'prod-missing-secret.sqlite')
  const missing = startServer(pickPort(2), {
    DATA_PROFILE: 'production',
    SESSION_SECRET: '',
    DEMO_AUTH_ENABLED: 'false',
    DB_PATH: missingDb,
  })
  const code = await waitForExit(missing.child, 15000)
  if (code === null) {
    await stopServer(missing)
    assert(false, `缺 SESSION_SECRET 时进程应退出非 0，但 15 秒内未退出：\n${missing.getLog()}`)
  }
  assert(code !== 0, `缺 SESSION_SECRET 时进程应退出非 0，得 ${String(code)}`)
  cleanupDb(missingDb)
}

async function checkSessionPersistence(tmpRoot: string) {
  const dbPath = path.join(tmpRoot, 'sess.sqlite')
  const port = pickPort(3)
  const env: Record<string, string> = {
    DATA_PROFILE: 'demo',
    DEMO_AUTH_ENABLED: 'true',
    SESSION_SECRET: 'verify-runtime-secret',
    DB_PATH: dbPath,
  }

  const editedReportTitle = '全球核电发展趋势报告（人工编辑·示例）'
  const editedReactorName = 'EPR（运行时人工编辑）'
  const editedScheduleName = '华龙一号 1.0 · 60 个月基准方案（运行时人工编辑）'
  const methEditTitle = '高质量开工（运行时人工编辑）'
  let cookie = ''
  let handle: ServerHandle | null = startServer(port, env)
  try {
    await waitHealth(handle)
    const loginRes = await fetch(`${handle.base}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'demo_cost' }),
    })
    assert(loginRes.status === 200, `demo_cost 登录失败 ${loginRes.status}`)
    const setCookie = loginRes.headers.getSetCookie?.() || []
    cookie = setCookie.map((c) => c.split(';')[0]).join('; ')
    assert(cookie.includes('ccpm_demo_sid'), `登录应返回会话 Cookie，得 ${JSON.stringify(cookie)}`)

    // 初次启动：demo 档写入 3 条重大事件示例种子
    const majorRes = await fetch(`${handle.base}/api/major-events?all=1`)
    const majorBody = (await majorRes.json().catch(() => ({}))) as {
      items?: Array<{ id: string; visibility: string }>
    }
    assert(
      majorRes.status === 200 &&
        Array.isArray(majorBody.items) &&
        majorBody.items.some((it) => it.id === 'seed-major-safety') &&
        majorBody.items.some((it) => it.id === 'seed-major-milestone') &&
        majorBody.items.every((it) => it.visibility !== 'internal' && it.id !== 'seed-major-warning'),
      `demo 档游客应看到 2 条公开重大事件种子，得 ${JSON.stringify(majorBody.items?.map((it) => it.id))}`,
    )
    // 审核员将蓝色种子设为已过期（模拟人工修改），验证重启后种子初始化不会覆盖人工修改
    const revLogin = await fetch(`${handle.base}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'demo_reviewer' }),
    })
    assert(revLogin.status === 200, `demo_reviewer 登录失败 ${revLogin.status}`)
    const revCookie = (revLogin.headers.getSetCookie?.() || [])
      .map((c) => c.split(';')[0])
      .join('; ')
    const expRes = await fetch(
      `${handle.base}/api/admin/major-events/news/seed-major-milestone`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: revCookie },
        body: JSON.stringify({ preset: 'expired' }),
      },
    )
    assert(expRes.status === 200, `设置蓝色种子过期失败 ${expRes.status}`)

    // 行业报告：demo 档首启写入 4 条示例种子，游客可见 4 条且受限报告锁定
    const reportsRes = await fetch(`${handle.base}/api/reports`)
    const reportsBody = (await reportsRes.json().catch(() => ({}))) as {
      items?: Array<{ id: string; locked: boolean }>
    }
    const reportItems = reportsBody.items || []
    const seedReportIds = [
      'report-global-trend-example',
      'report-domestic-gen3-example',
      'report-hualong-intl-benchmark-example',
      'report-hualong-cn-benchmark-example',
    ]
    assert(
      reportsRes.status === 200 &&
        reportItems.length === 4 &&
        seedReportIds.every((id) => reportItems.some((it) => it.id === id)) &&
        reportItems.find((it) => it.id === 'report-hualong-cn-benchmark-example')?.locked === true,
      `demo 档首启行业报告应有 4 条种子且受限锁定，得 ${JSON.stringify(reportItems.map((it) => `${it.id}:${it.locked}`))}`,
    )
    // 审核员修改公开示例报告标题（模拟人工修改），验证重启后种子不覆盖、不重复
    const reportEditRes = await fetch(
      `${handle.base}/api/admin/reports/report-global-trend-example`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: revCookie },
        body: JSON.stringify({ title: editedReportTitle }),
      },
    )
    assert(reportEditRes.status === 200, `修改示例报告标题失败 ${reportEditRes.status}`)

    // 三平三高三优：demo 档首启写入 9 维 / 5 组公开成果（10 个受控文件）/ 6 条公开案例
    const methGuestRes = await fetch(`${handle.base}/api/methodology/three-principles`)
    const methGuestRaw = await methGuestRes.text()
    const methGuest = JSON.parse(methGuestRaw || '{}') as {
      dimensions?: Array<{ id?: string }>
      achievements?: Array<{ id?: string; files?: Array<{ format?: string; previewMode?: string }> }>
      cases?: Array<{ id?: string; type?: string }>
      hiddenInternalCount?: number
    }
    const methFiles = (methGuest.achievements || []).flatMap((a) => a.files || [])
    assert(
      methGuestRes.status === 200 &&
        methGuest.dimensions?.length === 9 &&
        methGuest.achievements?.length === 5 &&
        methFiles.length === 10 &&
        methFiles.filter((f) => f.format === 'PDF' && f.previewMode === 'pdf').length === 5 &&
        methFiles.filter((f) => f.format === 'XLSX' && f.previewMode === 'xlsx').length === 5 &&
        methGuest.cases?.length === 6 &&
        methGuest.cases.filter((c) => c.type === 'positive').length === 3 &&
        methGuest.cases.filter((c) => c.type === 'negative').length === 3 &&
        methGuest.hiddenInternalCount === 1 &&
        !methGuestRaw.includes('case-neg-internal-commercial'),
      `demo 档首启三平三高三优种子异常：${methGuestRes.status} dims=${methGuest.dimensions?.length} ach=${methGuest.achievements?.length} files=${methFiles.length} cases=${methGuest.cases?.length} hidden=${methGuest.hiddenInternalCount}`,
    )
    const methSeedPdfRes = await fetch(
      `${handle.base}/api/methodology/three-principles/file/mfile-fcd-policy/preview`,
    )
    const methSeedPdfBuf = Buffer.from(await methSeedPdfRes.arrayBuffer())
    assert(
      methSeedPdfRes.status === 200 &&
        (methSeedPdfRes.headers.get('content-type') || '').startsWith('application/pdf') &&
        methSeedPdfBuf.subarray(0, 5).toString('latin1') === '%PDF-',
      `demo 档种子 PDF 应可在线预览，得 ${methSeedPdfRes.status}`,
    )

    // 审核员人工修改三平三高三优维度名称并发布（验证重启后种子不覆盖、不重复）
    const methAdminRes = await fetch(`${handle.base}/api/admin/methodology`, {
      headers: { Cookie: revCookie },
    })
    const methAdmin = (await methAdminRes.json().catch(() => ({}))) as {
      published?: {
        dimensions?: Array<Record<string, unknown>>
        achievements?: unknown[]
        cases?: unknown[]
      }
    }
    const methPub = methAdmin.published || {}
    assert(
      methAdminRes.status === 200 &&
        (methPub.dimensions || []).length === 9 &&
        (methPub.achievements || []).length === 5 &&
        (methPub.cases || []).length === 7,
      `审核员读取三平三高三优后台失败 ${methAdminRes.status}`,
    )
    const methEdited = (methPub.dimensions || []).map((d, i) =>
      i === 0 ? { ...d, name: methEditTitle } : d,
    )
    const methPutRes = await fetch(`${handle.base}/api/admin/methodology`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: revCookie },
      body: JSON.stringify({
        dimensions: methEdited,
        achievements: methPub.achievements || [],
        cases: methPub.cases || [],
      }),
    })
    assert(methPutRes.status === 200, `保存三平三高三优草稿失败 ${methPutRes.status}`)
    const methPubRes = await fetch(`${handle.base}/api/admin/methodology/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: revCookie },
      body: JSON.stringify({ note: '运行时人工编辑发布' }),
    })
    assert(methPubRes.status === 200, `发布三平三高三优草稿失败 ${methPubRes.status}`)

    // 堆型对标：demo 档首启写入 8 种示例种子，游客仅见公开字段，受限模块后端置空
    const rbGuestRes = await fetch(`${handle.base}/api/catalog/reactor-benchmark`)
    const rbGuest = (await rbGuestRes.json().catch(() => ({}))) as {
      items?: Array<{
        id: string
        name: string
        restrictedGroups?: string[]
        ratedPowerMw: number | null
        mainPumpCount: number | null
        nuclearIslandInstallPoints: number | null
        nuclearIslandWeldJoints: number | null
        hydroTestCount: number | null
        commissionTestCount: number | null
      }>
      hiddenInternalCount?: number
    }
    const rbGuestItems = rbGuest.items || []
    const rbGuest15 = rbGuestItems.find((it) => it.id === 'cn-hpr15')
    const rbGuestCgn20 = rbGuestItems.find((it) => it.id === 'cgn-hpr20')
    assert(
      rbGuestRes.status === 200 &&
        rbGuestItems.length === 8 &&
        rbGuest.hiddenInternalCount === 0 &&
        rbGuest15?.restrictedGroups?.includes('install') === true &&
        rbGuest15.mainPumpCount === null &&
        rbGuest15.nuclearIslandInstallPoints === null &&
        rbGuest15.nuclearIslandWeldJoints === null &&
        rbGuest15.ratedPowerMw === 1250 &&
        rbGuestCgn20?.restrictedGroups?.includes('commission') === true &&
        rbGuestCgn20.hydroTestCount === null &&
        rbGuestCgn20.commissionTestCount === null &&
        rbGuestCgn20.ratedPowerMw === 1350,
      `demo 档首启堆型对标应有 8 种且受限模块置空，得 ${rbGuestRes.status} count=${rbGuestItems.length} hpr15=${JSON.stringify(rbGuest15)?.slice(0, 200)}`,
    )

    // 进度计划对标：demo 档首启写入 5 份示例种子（全部公开），默认基准 60 月方案
    const sbGuestRes = await fetch(`${handle.base}/api/catalog/schedule-benchmark`)
    const sbGuestBody = (await sbGuestRes.json().catch(() => ({}))) as {
      items?: Array<{ id: string; name: string; totalMonths: number }>
      defaults?: { baselineId?: string; selectedIds?: string[]; minSelected?: number; maxSelected?: number }
      hiddenInternalCount?: number
    }
    const sbGuestItems = sbGuestBody.items || []
    const sbSeedIds = ['hpr10-58', 'hpr10-60', 'hpr20-master', 'ap1000-ref', 'reactor-special']
    assert(
      sbGuestRes.status === 200 &&
        sbGuestItems.length === 5 &&
        sbSeedIds.every((id) => sbGuestItems.some((it) => it.id === id)) &&
        sbGuestItems.find((it) => it.id === 'hpr10-60')?.totalMonths === 60 &&
        sbGuestBody.hiddenInternalCount === 0 &&
        sbGuestBody.defaults?.baselineId === 'hpr10-60' &&
        JSON.stringify(sbGuestBody.defaults?.selectedIds) ===
          JSON.stringify(['hpr10-60', 'hpr10-58', 'hpr20-master']) &&
        sbGuestBody.defaults?.minSelected === 2 &&
        sbGuestBody.defaults?.maxSelected === 4,
      `demo 档首启进度计划对标应有 5 份示例种子，得 ${sbGuestRes.status} ${JSON.stringify(sbGuestItems.map((it) => `${it.id}:${it.totalMonths}`))}`,
    )

    // 管理员人工修改堆型对标 epr 名称并发布（验证重启后种子不覆盖、不重复）
    const adminLogin = await fetch(`${handle.base}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'demo_admin' }),
    })
    assert(adminLogin.status === 200, `demo_admin 登录失败 ${adminLogin.status}`)
    const adminCookie = (adminLogin.headers.getSetCookie?.() || [])
      .map((c) => c.split(';')[0])
      .join('; ')
    const rbAdminRes = await fetch(`${handle.base}/api/admin/catalog/reactor-benchmark`, {
      headers: { Cookie: adminCookie },
    })
    const rbAdmin = (await rbAdminRes.json().catch(() => ({}))) as {
      published?: { items?: Array<Record<string, unknown>> }
    }
    const rbAdminItems = rbAdmin.published?.items || []
    assert(
      rbAdminRes.status === 200 && rbAdminItems.length === 8,
      `管理员读取堆型对标失败 ${rbAdminRes.status} count=${rbAdminItems.length}`,
    )
    const rbEdited = rbAdminItems.map((it) =>
      it.id === 'epr' ? { ...it, name: editedReactorName } : it,
    )
    const rbPutRes = await fetch(`${handle.base}/api/admin/catalog/reactor-benchmark`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        items: rbEdited,
        batch: 'RB-RUNTIME-EDIT',
        dataAsOf: '2026-12-20',
        source: '运行时人工编辑（示例）',
        isExample: true,
      }),
    })
    assert(rbPutRes.status === 200, `保存堆型对标草稿失败 ${rbPutRes.status}`)
    const rbPubRes = await fetch(`${handle.base}/api/admin/catalog/reactor-benchmark/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ note: '运行时编辑发布' }),
    })
    assert(rbPubRes.status === 200, `发布堆型对标草稿失败 ${rbPubRes.status}`)

    // 管理员人工修改进度计划对标 hpr10-60 名称并发布（验证重启后种子不覆盖、不重复）
    const sbAdminRes = await fetch(`${handle.base}/api/admin/catalog/schedule-benchmark`, {
      headers: { Cookie: adminCookie },
    })
    const sbAdmin = (await sbAdminRes.json().catch(() => ({}))) as {
      published?: { items?: Array<Record<string, unknown>> }
    }
    const sbAdminItems = sbAdmin.published?.items || []
    assert(
      sbAdminRes.status === 200 && sbAdminItems.length === 5,
      `管理员读取进度计划对标失败 ${sbAdminRes.status} count=${sbAdminItems.length}`,
    )
    const sbEdited = sbAdminItems.map((it) =>
      it.id === 'hpr10-60' ? { ...it, name: editedScheduleName } : it,
    )
    const sbPutRes = await fetch(`${handle.base}/api/admin/catalog/schedule-benchmark`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        items: sbEdited,
        batch: 'SB-RUNTIME-EDIT',
        dataAsOf: '2026-12-20',
        source: '运行时人工编辑（示例）',
        isExample: true,
      }),
    })
    assert(sbPutRes.status === 200, `保存进度计划对标草稿失败 ${sbPutRes.status}`)
    const sbPubRes = await fetch(`${handle.base}/api/admin/catalog/schedule-benchmark/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ note: '运行时编辑发布' }),
    })
    assert(sbPubRes.status === 200, `发布进度计划对标草稿失败 ${sbPubRes.status}`)
  } finally {
    await stopServer(handle)
    handle = null
  }

  // 重启 1：旧 cookie 仍有效，可读造价；随后退出登录
  handle = startServer(port, env)
  try {
    await waitHealth(handle)
    const meRes = await fetch(`${handle.base}/api/auth/me`, { headers: { Cookie: cookie } })
    const meBody = (await meRes.json().catch(() => ({}))) as { user?: { role?: string } }
    assert(
      meRes.status === 200 && meBody.user?.role === 'demo_cost',
      `重启后 /api/auth/me 应仍为 demo_cost，得 ${meRes.status} ${JSON.stringify(meBody)}`,
    )
    const costRes = await fetch(`${handle.base}/api/catalog/cost-points`, {
      headers: { Cookie: cookie },
    })
    assert(costRes.status === 200, `重启后带 cookie 读造价应 200，得 ${costRes.status}`)
    const logoutRes = await fetch(`${handle.base}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookie },
    })
    assert(logoutRes.status === 200, `退出登录失败 ${logoutRes.status}`)

    // 重启后种子初始化幂等：人工设为已过期的蓝色种子不应被覆盖回生效
    const majorAfterRestart = await fetch(`${handle.base}/api/major-events?all=1`)
    const majorAfterRestartBody = (await majorAfterRestart.json().catch(() => ({}))) as {
      items?: Array<{ id: string }>
    }
    const idsAfterRestart = majorAfterRestartBody.items?.map((it) => it.id) || []
    assert(
      majorAfterRestart.status === 200 &&
        idsAfterRestart.includes('seed-major-safety') &&
        !idsAfterRestart.includes('seed-major-milestone'),
      `重启后人工过期设置应保留（仅剩红色公开种子），得 ${JSON.stringify(idsAfterRestart)}`,
    )

    // 重启后行业报告种子幂等：人工修改的标题保留，且不重复插入种子
    const reportsAfterRestart = await fetch(`${handle.base}/api/reports`)
    const reportsAfterRestartBody = (await reportsAfterRestart.json().catch(() => ({}))) as {
      items?: Array<{ id: string; title: string }>
    }
    const reportItemsAfter = reportsAfterRestartBody.items || []
    const globalReportAfter = reportItemsAfter.find(
      (it) => it.id === 'report-global-trend-example',
    )
    assert(
      reportsAfterRestart.status === 200 &&
        reportItemsAfter.length === 4 &&
        reportItemsAfter.filter((it) => it.id === 'report-global-trend-example').length === 1 &&
        globalReportAfter?.title === editedReportTitle,
      `重启后行业报告种子不应覆盖人工修改或重复插入，得 ${JSON.stringify(reportItemsAfter.map((it) => `${it.id}:${it.title}`))}`,
    )

    // 重启后堆型对标种子幂等：人工修改保留、不重复插入、默认基准不变
    const rbAfterRestartRes = await fetch(`${handle.base}/api/catalog/reactor-benchmark`)
    const rbAfterRestart = (await rbAfterRestartRes.json().catch(() => ({}))) as {
      items?: Array<{
        id: string
        name: string
        restrictedGroups?: string[]
        commissionTestCount: number | null
      }>
      defaults?: { baselineId?: string }
      hiddenInternalCount?: number
    }
    const rbItemsAfter = rbAfterRestart.items || []
    const rbEprAfter = rbItemsAfter.filter((it) => it.id === 'epr')
    const rbCgn20After = rbItemsAfter.find((it) => it.id === 'cgn-hpr20')
    assert(
      rbAfterRestartRes.status === 200 &&
        rbItemsAfter.length === 8 &&
        rbEprAfter.length === 1 &&
        rbEprAfter[0]?.name === editedReactorName &&
        rbAfterRestart.defaults?.baselineId === 'cgn-hpr10' &&
        rbAfterRestart.hiddenInternalCount === 0 &&
        rbCgn20After?.restrictedGroups?.includes('commission') === true &&
        rbCgn20After.commissionTestCount === null,
      `重启后堆型对标种子不应覆盖人工修改或重复插入，得 ${JSON.stringify(rbItemsAfter.map((it) => `${it.id}:${it.name}`))}`,
    )

    // 重启后进度计划对标种子幂等：人工修改保留、不重复插入、默认基准不变
    const sbAfterRestartRes = await fetch(`${handle.base}/api/catalog/schedule-benchmark`)
    const sbAfterRestart = (await sbAfterRestartRes.json().catch(() => ({}))) as {
      items?: Array<{ id: string; name: string; totalMonths: number }>
      defaults?: { baselineId?: string; selectedIds?: string[] }
      hiddenInternalCount?: number
    }
    const sbItemsAfter = sbAfterRestart.items || []
    const sb60After = sbItemsAfter.filter((it) => it.id === 'hpr10-60')
    assert(
      sbAfterRestartRes.status === 200 &&
        sbItemsAfter.length === 5 &&
        sb60After.length === 1 &&
        sb60After[0]?.name === editedScheduleName &&
        sb60After[0]?.totalMonths === 60 &&
        sbAfterRestart.defaults?.baselineId === 'hpr10-60' &&
        JSON.stringify(sbAfterRestart.defaults?.selectedIds) ===
          JSON.stringify(['hpr10-60', 'hpr10-58', 'hpr20-master']) &&
        sbAfterRestart.hiddenInternalCount === 0,
      `重启后进度计划对标种子不应覆盖人工修改或重复插入，得 ${JSON.stringify(sbItemsAfter.map((it) => `${it.id}:${it.name}`))}`,
    )

    // 重启后三平三高三优种子幂等：人工修改保留、不重复插入、内部条目继续剥离
    const methAfterRes = await fetch(`${handle.base}/api/methodology/three-principles`)
    const methAfterRaw = await methAfterRes.text()
    const methAfter = JSON.parse(methAfterRaw || '{}') as {
      dimensions?: Array<{ name?: string }>
      achievements?: Array<{ id?: string; files?: unknown[] }>
      cases?: Array<{ id?: string; type?: string }>
      hiddenInternalCount?: number
    }
    const methAfterFiles = (methAfter.achievements || []).flatMap((a) => a.files || [])
    assert(
      methAfterRes.status === 200 &&
        methAfter.dimensions?.length === 9 &&
        methAfter.dimensions?.[0]?.name === methEditTitle &&
        methAfter.achievements?.length === 5 &&
        methAfterFiles.length === 10 &&
        methAfter.hiddenInternalCount === 1 &&
        methAfter.cases?.length === 6 &&
        methAfter.cases.filter((c) => c.type === 'positive').length === 3 &&
        methAfter.cases.filter((c) => c.type === 'negative').length === 3 &&
        !methAfterRaw.includes('case-neg-internal-commercial'),
      `重启后三平三高三优应保留人工编辑且不重复插入：${methAfterRes.status} dims=${methAfter.dimensions?.length} first=${methAfter.dimensions?.[0]?.name} ach=${methAfter.achievements?.length} cases=${methAfter.cases?.length}`,
    )
  } finally {
    await stopServer(handle)
    handle = null
  }

  // 重启 2：退出后旧 cookie 访问造价应 403
  handle = startServer(port, env)
  try {
    await waitHealth(handle)
    const costAfterLogout = await fetch(`${handle.base}/api/catalog/cost-points`, {
      headers: { Cookie: cookie },
    })
    assert(
      costAfterLogout.status === 403,
      `退出后重启，旧 cookie 读造价应 403，得 ${costAfterLogout.status}`,
    )
  } finally {
    await stopServer(handle)
  }

  // 校验 demo 种子标记与人工修改落盘
  {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(dbPath)
    try {
      const marker = db
        .prepare(`SELECT value FROM seed_meta WHERE key = 'reactor_benchmark_seed_v1'`)
        .get() as { value?: string } | undefined
      let markerValue: { seeded?: number; profile?: string } | null = null
      try {
        markerValue = JSON.parse(String(marker?.value || '')) as {
          seeded?: number
          profile?: string
        }
      } catch {
        markerValue = null
      }
      assert(
        markerValue?.seeded === 8 && markerValue?.profile === 'demo',
        `demo 档 seed_meta 应写入 reactor_benchmark_seed_v1 且 seeded=8/profile=demo，实际 ${JSON.stringify(marker?.value)}`,
      )
      const docRow = db
        .prepare(`SELECT payload FROM catalog_docs WHERE key = 'reactor-benchmark'`)
        .get() as { payload?: string } | undefined
      let docItems: Array<{ id?: string; name?: string }> = []
      try {
        docItems = JSON.parse(String(docRow?.payload || '[]')) as Array<{
          id?: string
          name?: string
        }>
      } catch {
        docItems = []
      }
      const eprDoc = docItems.filter((it) => it.id === 'epr')
      assert(
        docItems.length === 8 &&
          eprDoc.length === 1 &&
          eprDoc[0]?.name === editedReactorName,
        `catalog_docs 堆型对标 payload 应保留人工改名且为 8 条，实际 ${JSON.stringify(docItems.map((it) => `${it.id}:${it.name}`))}`,
      )

      // 进度计划对标：种子标记幂等、已发布文档保留人工编辑、不重复
      const sbMarkerRow = db
        .prepare(`SELECT value FROM seed_meta WHERE key = 'schedule_benchmark_seed_v1'`)
        .get() as { value?: string } | undefined
      let sbMarkerValue: { seeded?: number; profile?: string } | null = null
      try {
        sbMarkerValue = JSON.parse(String(sbMarkerRow?.value || '')) as {
          seeded?: number
          profile?: string
        }
      } catch {
        sbMarkerValue = null
      }
      assert(
        sbMarkerValue?.seeded === 5 && sbMarkerValue?.profile === 'demo',
        `demo 档 seed_meta 应写入 schedule_benchmark_seed_v1 且 seeded=5/profile=demo，实际 ${JSON.stringify(sbMarkerRow?.value)}`,
      )
      const sbDocRow = db
        .prepare(`SELECT payload FROM catalog_docs WHERE key = 'schedule-benchmark'`)
        .get() as { payload?: string } | undefined
      let sbDocItems: Array<{ id?: string; name?: string }> = []
      try {
        sbDocItems = JSON.parse(String(sbDocRow?.payload || '[]')) as Array<{
          id?: string
          name?: string
        }>
      } catch {
        sbDocItems = []
      }
      const sb60Doc = sbDocItems.filter((it) => it.id === 'hpr10-60')
      assert(
        sbDocItems.length === 5 &&
          sb60Doc.length === 1 &&
          sb60Doc[0]?.name === editedScheduleName,
        `catalog_docs 进度计划对标 payload 应保留人工改名且为 5 条，实际 ${JSON.stringify(sbDocItems.map((it) => `${it.id}:${it.name}`))}`,
      )

      // 三平三高三优：种子标记幂等、已发布文档保留人工编辑、文件记录不重复
      const methMarkerRow = db
        .prepare(`SELECT value FROM seed_meta WHERE key = 'methodology_seed_v1'`)
        .get() as { value?: string } | undefined
      let methMarkerValue: {
        seeded?: number
        files?: number
        cases?: number
        profile?: string
      } | null = null
      try {
        methMarkerValue = JSON.parse(String(methMarkerRow?.value || '')) as {
          seeded?: number
          files?: number
          cases?: number
          profile?: string
        }
      } catch {
        methMarkerValue = null
      }
      assert(
        methMarkerValue?.seeded === 5 &&
          methMarkerValue?.files === 10 &&
          methMarkerValue?.cases === 7 &&
          methMarkerValue?.profile === 'demo',
        `demo 档 seed_meta 应写入 methodology_seed_v1（seeded=5/files=10/cases=7/profile=demo），实际 ${JSON.stringify(methMarkerRow?.value)}`,
      )
      const methDocRow = db
        .prepare(`SELECT payload, batch FROM methodology_docs WHERE key = 'three-principles'`)
        .get() as { payload?: string; batch?: string } | undefined
      let methDocDims: Array<{ name?: string }> = []
      let methDocAch = 0
      let methDocCases = 0
      try {
        const parsed = JSON.parse(String(methDocRow?.payload || '{}')) as {
          dimensions?: Array<{ name?: string }>
          achievements?: unknown[]
          cases?: unknown[]
        }
        methDocDims = parsed.dimensions || []
        methDocAch = (parsed.achievements || []).length
        methDocCases = (parsed.cases || []).length
      } catch {
        /* 损坏 JSON 按空处理，由下列断言报错 */
      }
      assert(
        methDocDims.length === 9 &&
          methDocDims[0]?.name === methEditTitle &&
          methDocAch === 5 &&
          methDocCases === 7,
        `methodology_docs 应保留人工编辑后的 9 维/5 成果/7 案例，实际 ${JSON.stringify({ dims: methDocDims.length, first: methDocDims[0]?.name, ach: methDocAch, cases: methDocCases })}`,
      )
      const methFileCount = db
        .prepare(`SELECT COUNT(*) AS c FROM methodology_files`)
        .get() as { c?: number } | undefined
      assert(
        Number(methFileCount?.c ?? -1) === 10,
        `methodology_files 应保持 10 行不重复，实际 ${String(methFileCount?.c)}`,
      )
    } finally {
      db.close()
    }
  }
  const sessMethDir = path.join(tmpRoot, 'methodology-files')
  const sessMethDisk = fs.existsSync(sessMethDir) ? fs.readdirSync(sessMethDir) : []
  assert(
    sessMethDisk.length === 10,
    `demo 档 methodology-files 应落盘 10 个受控文件，实际 ${sessMethDisk.length}`,
  )
}

/**
 * 旧 demo.sqlite 兼容：历史初始种子行 units 无批次元数据
 * （batch/source/data_as_of 均为 null、is_example=1，updated_by 可能为 demo:demo_admin），
 * 且 catalog_batches 无 units 发布记录时，首页前三项仍应回退地球 CSV 快照口径（739/415/36）。
 */
async function checkLegacyDemoSeed(tmpRoot: string) {
  const dbPath = path.join(tmpRoot, 'legacy-demo.sqlite')
  const port = pickPort(5)
  const env: Record<string, string> = {
    DATA_PROFILE: 'demo',
    DEMO_AUTH_ENABLED: 'true',
    SESSION_SECRET: 'verify-legacy-seed-secret',
    DB_PATH: dbPath,
  }

  // 首次启动生成新库种子
  let handle: ServerHandle | null = startServer(port, env)
  try {
    await waitHealth(handle)
  } finally {
    await stopServer(handle)
    handle = null
  }

  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    db.prepare(
      `UPDATE catalog_docs
       SET is_example = 1, updated_by = 'demo:demo_admin', source = NULL, data_as_of = NULL, batch = NULL
       WHERE key = 'units'`,
    ).run()
    db.prepare(`DELETE FROM catalog_batches WHERE key = 'units'`).run()
    const row = db
      .prepare(
        `SELECT is_example, updated_by, source, data_as_of, batch FROM catalog_docs WHERE key = 'units'`,
      )
      .get() as
      | {
          is_example?: number
          updated_by?: string | null
          source?: string | null
          data_as_of?: string | null
          batch?: string | null
        }
      | undefined
    assert(
      row &&
        Number(row.is_example) === 1 &&
        row.updated_by === 'demo:demo_admin' &&
        row.source === null &&
        row.data_as_of === null &&
        row.batch === null,
      `旧库种子模拟失败：${JSON.stringify(row)}`,
    )
  } finally {
    db.close()
  }

  // 重启后应识别旧库初始种子并回退 CSV 快照口径
  handle = startServer(port, env)
  try {
    await waitHealth(handle)
    const res = await fetch(`${handle.base}/api/catalog/metrics`)
    const body = (await res.json().catch(() => ({}))) as {
      metrics?: Array<{
        id?: string
        value?: number | string
        provenance?: { sourceLabel?: string; updatedAt?: string; isExample?: boolean }
      }>
    }
    const map = new Map((body.metrics || []).map((m) => [String(m.id || ''), m]))
    const total = map.get('global_total')
    const operating = map.get('global_operating')
    const construction = map.get('domestic_construction')
    assert(
      res.status === 200 &&
        Number(total?.value) === 739 &&
        Number(operating?.value) === 415 &&
        Number(construction?.value) === 36,
      `旧库种子行前三项应为 739/415/36，得 ${JSON.stringify({
        status: res.status,
        total: total?.value,
        operating: operating?.value,
        construction: construction?.value,
      })}`,
    )
    assert(
      total?.provenance?.sourceLabel === 'IAEA PRIS 快照' &&
        total?.provenance?.updatedAt === '2026-12-19' &&
        total?.provenance?.isExample === true,
      `旧库种子行 provenance 应为 IAEA PRIS 快照/2026-12-19/示例，得 ${JSON.stringify(total?.provenance)}`,
    )
  } finally {
    await stopServer(handle)
  }
}

/**
 * 旧 demo.sqlite 平滑升级：历史库缺少 industry_reports / seed_meta 表时，
 * 重启后自动建表并写入 4 条示例报告种子与离线 PDF 文件，原有业务数据不受影响。
 */
async function checkLegacyReportTableUpgrade(tmpRoot: string) {
  const dir = path.join(tmpRoot, 'legacy-reports')
  const dbPath = path.join(dir, 'legacy.sqlite')
  const port = pickPort(6)
  const env: Record<string, string> = {
    DATA_PROFILE: 'demo',
    DEMO_AUTH_ENABLED: 'true',
    SESSION_SECRET: 'verify-legacy-reports-secret',
    DB_PATH: dbPath,
  }

  // 首次启动生成完整库（含行业报告表与种子）
  let handle: ServerHandle | null = startServer(port, env)
  try {
    await waitHealth(handle)
  } finally {
    await stopServer(handle)
    handle = null
  }

  // 模拟旧库：删除行业报告相关表与文件，保留既有业务数据
  const { DatabaseSync } = await import('node:sqlite')
  let topicsBefore = 0
  {
    const db = new DatabaseSync(dbPath)
    try {
      db.exec('PRAGMA busy_timeout = 5000')
      const t = db.prepare('SELECT COUNT(*) AS c FROM topics').get() as
        | { c?: number }
        | undefined
      topicsBefore = Number(t?.c ?? 0)
      db.exec('DROP TABLE IF EXISTS industry_reports')
      db.exec('DROP TABLE IF EXISTS seed_meta')
      db.exec('DROP TABLE IF EXISTS methodology_docs')
      db.exec('DROP TABLE IF EXISTS methodology_drafts')
      db.exec('DROP TABLE IF EXISTS methodology_batches')
      db.exec('DROP TABLE IF EXISTS methodology_files')
      // 模拟旧库尚无堆型对标目录数据（升级后应由 seedReactorBenchmarkIfNeeded 补种）
      db.prepare(`DELETE FROM catalog_docs WHERE key = 'reactor-benchmark'`).run()
      db.prepare(`DELETE FROM catalog_drafts WHERE key = 'reactor-benchmark'`).run()
      db.prepare(`DELETE FROM catalog_batches WHERE key = 'reactor-benchmark'`).run()
      // 模拟旧库尚无进度计划对标目录数据（升级后应由 seedScheduleBenchmarkIfNeeded 补种）
      db.prepare(`DELETE FROM catalog_docs WHERE key = 'schedule-benchmark'`).run()
      db.prepare(`DELETE FROM catalog_drafts WHERE key = 'schedule-benchmark'`).run()
      db.prepare(`DELETE FROM catalog_batches WHERE key = 'schedule-benchmark'`).run()
    } finally {
      db.close()
    }
  }
  fs.rmSync(path.join(dir, 'report-files'), { recursive: true, force: true })
  fs.rmSync(path.join(dir, 'methodology-files'), { recursive: true, force: true })
  assert(topicsBefore > 0, `升级前专题行数应大于 0，实际 ${topicsBefore}`)

  // 重启后应自动重建表、写入 4 条种子与离线 PDF，并保留原有数据
  handle = startServer(port, env)
  try {
    await waitHealth(handle)
    const listRes = await fetch(`${handle.base}/api/reports`)
    const listBody = (await listRes.json().catch(() => ({}))) as {
      items?: Array<{ id: string; locked: boolean }>
    }
    const items = listBody.items || []
    assert(
      listRes.status === 200 &&
        items.length === 4 &&
        items.some((it) => it.id === 'report-global-trend-example') &&
        items.some(
          (it) => it.id === 'report-hualong-cn-benchmark-example' && it.locked === true,
        ),
      `旧库升级后应自动建表并写入 4 条行业报告种子，得 ${JSON.stringify(items.map((it) => it.id))}`,
    )
    const previewRes = await fetch(`${handle.base}/api/reports/report-global-trend-example/preview`)
    const previewText = await previewRes.text()
    assert(
      previewRes.status === 200 && previewText.startsWith('%PDF-'),
      `旧库升级后种子 PDF 文件应存在且可预览，得 ${previewRes.status}`,
    )
    const topicsRes = await fetch(`${handle.base}/api/content/topics`)
    const topicsBody = (await topicsRes.json().catch(() => ({}))) as { items?: unknown[] }
    assert(
      topicsRes.status === 200 &&
        Array.isArray(topicsBody.items) &&
        topicsBody.items.length === topicsBefore,
      `旧库升级后原有专题数据应保留（${topicsBefore} 条），得 ${topicsBody.items?.length}`,
    )
    const rbRes = await fetch(`${handle.base}/api/catalog/reactor-benchmark`)
    const rbBody = (await rbRes.json().catch(() => ({}))) as {
      items?: Array<{
        id: string
        restrictedGroups?: string[]
        nuclearIslandInstallPoints: number | null
      }>
    }
    const rbItems = rbBody.items || []
    const rb15 = rbItems.find((it) => it.id === 'cn-hpr15')
    assert(
      rbRes.status === 200 &&
        rbItems.length === 8 &&
        rb15?.restrictedGroups?.includes('install') === true &&
        rb15?.nuclearIslandInstallPoints === null,
      `旧库升级后应自动补种 8 种堆型对标示例（受限模块置空），得 ${rbRes.status} ${JSON.stringify(rbItems.map((it) => it.id))}`,
    )
    const legacySbRes = await fetch(`${handle.base}/api/catalog/schedule-benchmark`)
    const legacySbBody = (await legacySbRes.json().catch(() => ({}))) as {
      items?: Array<{ id?: string; totalMonths?: number; visibility?: string }>
      defaults?: { baselineId?: string; selectedIds?: string[] }
      hiddenInternalCount?: number
      exampleBanner?: string
      ccpm?: { readonly?: boolean; connected?: boolean }
    }
    const legacySbItems = legacySbBody.items || []
    assert(
      legacySbRes.status === 200 &&
        legacySbItems.length === 5 &&
        ['hpr10-58', 'hpr10-60', 'hpr20-master', 'ap1000-ref', 'reactor-special'].every((id) =>
          legacySbItems.some((it) => it.id === id),
        ) &&
        legacySbItems.every((it) => it.visibility === 'public') &&
        legacySbItems.find((it) => it.id === 'hpr10-60')?.totalMonths === 60 &&
        legacySbBody.defaults?.baselineId === 'hpr10-60' &&
        JSON.stringify(legacySbBody.defaults?.selectedIds) ===
          JSON.stringify(['hpr10-60', 'hpr10-58', 'hpr20-master']) &&
        legacySbBody.hiddenInternalCount === 0 &&
        legacySbBody.ccpm?.readonly === true &&
        typeof legacySbBody.ccpm?.connected === 'boolean' &&
        String(legacySbBody.exampleBanner || '').includes('示例数据，非生产数据'),
      `旧库升级后应自动补种 5 份进度计划对标示例，得 ${legacySbRes.status} ${JSON.stringify(legacySbItems.map((it) => it.id))}`,
    )
    const legacyMethRes = await fetch(`${handle.base}/api/methodology/three-principles`)
    const legacyMethRaw = await legacyMethRes.text()
    const legacyMeth = JSON.parse(legacyMethRaw || '{}') as {
      dimensions?: unknown[]
      achievements?: Array<{ files?: Array<{ format?: string }> }>
      cases?: Array<{ type?: string }>
      hiddenInternalCount?: number
    }
    const legacyMethFiles = (legacyMeth.achievements || []).flatMap((a) => a.files || [])
    assert(
      legacyMethRes.status === 200 &&
        legacyMeth.dimensions?.length === 9 &&
        legacyMeth.achievements?.length === 5 &&
        legacyMethFiles.length === 10 &&
        legacyMethFiles.filter((f) => f.format === 'PDF').length === 5 &&
        legacyMethFiles.filter((f) => f.format === 'XLSX').length === 5 &&
        legacyMeth.cases?.length === 6 &&
        legacyMeth.cases.filter((c) => c.type === 'positive').length === 3 &&
        legacyMeth.cases.filter((c) => c.type === 'negative').length === 3 &&
        legacyMeth.hiddenInternalCount === 1 &&
        !legacyMethRaw.includes('case-neg-internal-commercial'),
      `旧库升级后应自动补种三平三高三优示例（9 维/5 成果/10 文件/6 案例），得 ${legacyMethRes.status} ${JSON.stringify({ dims: legacyMeth.dimensions?.length, ach: legacyMeth.achievements?.length, files: legacyMethFiles.length, cases: legacyMeth.cases?.length, hidden: legacyMeth.hiddenInternalCount })}`,
    )
    const legacyMethPreviewRes = await fetch(
      `${handle.base}/api/methodology/three-principles/file/mfile-fcd-policy/preview`,
    )
    const legacyMethPreviewBuf = Buffer.from(await legacyMethPreviewRes.arrayBuffer())
    assert(
      legacyMethPreviewRes.status === 200 &&
        (legacyMethPreviewRes.headers.get('content-type') || '').startsWith('application/pdf') &&
        legacyMethPreviewBuf.subarray(0, 5).toString('latin1') === '%PDF-',
      `旧库升级后三平三高三优种子 PDF 应存在且可预览，得 ${legacyMethPreviewRes.status}`,
    )
  } finally {
    await stopServer(handle)
  }

  // 校验重建后的表、种子标记与落盘文件
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare('SELECT COUNT(*) AS c FROM industry_reports').get() as
      | { c?: number }
      | undefined
    assert(
      Number(row?.c ?? -1) === 4,
      `升级后 industry_reports 应为 4 行，实际 ${String(row?.c)}`,
    )
    const marker = db
      .prepare(`SELECT value FROM seed_meta WHERE key = 'industry_reports_seed_v1'`)
      .get() as { value?: string } | undefined
    assert(Boolean(marker?.value), '升级后 seed_meta 应写入 industry_reports_seed_v1 标记')
    const rbMarker = db
      .prepare(`SELECT value FROM seed_meta WHERE key = 'reactor_benchmark_seed_v1'`)
      .get() as { value?: string } | undefined
    let rbMarkerValue: { seeded?: number } | null = null
    try {
      rbMarkerValue = JSON.parse(String(rbMarker?.value || '')) as { seeded?: number }
    } catch {
      rbMarkerValue = null
    }
    assert(
      rbMarkerValue?.seeded === 8,
      `升级后 seed_meta 应写入 reactor_benchmark_seed_v1 标记（seeded=8），实际 ${JSON.stringify(rbMarker?.value)}`,
    )
    const rbDoc = db
      .prepare(`SELECT COUNT(*) AS c FROM catalog_docs WHERE key = 'reactor-benchmark'`)
      .get() as { c?: number } | undefined
    assert(
      Number(rbDoc?.c ?? -1) === 1,
      `升级后 catalog_docs 应补种 1 行 reactor-benchmark，实际 ${String(rbDoc?.c)}`,
    )
    const sbMarker = db
      .prepare(`SELECT value FROM seed_meta WHERE key = 'schedule_benchmark_seed_v1'`)
      .get() as { value?: string } | undefined
    let sbMarkerValue: { seeded?: number; profile?: string } | null = null
    try {
      sbMarkerValue = JSON.parse(String(sbMarker?.value || '')) as {
        seeded?: number
        profile?: string
      }
    } catch {
      sbMarkerValue = null
    }
    assert(
      sbMarkerValue?.seeded === 5 && sbMarkerValue?.profile === 'demo',
      `升级后 seed_meta 应写入 schedule_benchmark_seed_v1（seeded=5/profile=demo），实际 ${JSON.stringify(sbMarker?.value)}`,
    )
    const sbDoc = db
      .prepare(`SELECT COUNT(*) AS c FROM catalog_docs WHERE key = 'schedule-benchmark'`)
      .get() as { c?: number } | undefined
    assert(
      Number(sbDoc?.c ?? -1) === 1,
      `升级后 catalog_docs 应补种 1 行 schedule-benchmark，实际 ${String(sbDoc?.c)}`,
    )
    const legacyMethMarker = db
      .prepare(`SELECT value FROM seed_meta WHERE key = 'methodology_seed_v1'`)
      .get() as { value?: string } | undefined
    let legacyMethMarkerValue: {
      seeded?: number
      files?: number
      cases?: number
      profile?: string
    } | null = null
    try {
      legacyMethMarkerValue = JSON.parse(String(legacyMethMarker?.value || '')) as {
        seeded?: number
        files?: number
        cases?: number
        profile?: string
      }
    } catch {
      legacyMethMarkerValue = null
    }
    assert(
      legacyMethMarkerValue?.seeded === 5 &&
        legacyMethMarkerValue?.files === 10 &&
        legacyMethMarkerValue?.cases === 7 &&
        legacyMethMarkerValue?.profile === 'demo',
      `升级后 seed_meta 应写入 methodology_seed_v1（seeded=5/files=10/cases=7），实际 ${JSON.stringify(legacyMethMarker?.value)}`,
    )
    const legacyMethDocCount = db
      .prepare(`SELECT COUNT(*) AS c FROM methodology_docs WHERE key = 'three-principles'`)
      .get() as { c?: number } | undefined
    const legacyMethFileRows = db
      .prepare(`SELECT COUNT(*) AS c FROM methodology_files`)
      .get() as { c?: number } | undefined
    const legacyMethBatchCount = db
      .prepare(
        `SELECT COUNT(*) AS c FROM methodology_batches WHERE key = 'three-principles' AND batch = 'METH-SEED-01' AND action = 'publish'`,
      )
      .get() as { c?: number } | undefined
    const legacyMethDraftCount = db
      .prepare(`SELECT COUNT(*) AS c FROM methodology_drafts`)
      .get() as { c?: number } | undefined
    assert(
      Number(legacyMethDocCount?.c ?? -1) === 1 &&
        Number(legacyMethFileRows?.c ?? -1) === 10 &&
        Number(legacyMethBatchCount?.c ?? -1) === 1 &&
        Number(legacyMethDraftCount?.c ?? -1) === 0,
      `升级后 methodology_docs/files/batches/drafts 应补种为 1/10/1/0，实际 ${String(legacyMethDocCount?.c)}/${String(legacyMethFileRows?.c)}/${String(legacyMethBatchCount?.c)}/${String(legacyMethDraftCount?.c)}`,
    )
  } finally {
    db.close()
  }
  const filesDir = path.join(dir, 'report-files')
  const pdfCount = fs.existsSync(filesDir)
    ? fs.readdirSync(filesDir).filter((f) => f.endsWith('.pdf')).length
    : 0
  assert(
    pdfCount === 4,
    `升级后 report-files 应写入 4 个 PDF 文件，实际 ${fs.existsSync(filesDir) ? JSON.stringify(fs.readdirSync(filesDir)) : '目录不存在'}`,
  )
  const legacyMethDir = path.join(dir, 'methodology-files')
  const legacyMethDisk = fs.existsSync(legacyMethDir) ? fs.readdirSync(legacyMethDir) : []
  assert(
    legacyMethDisk.length === 10,
    `升级后 methodology-files 应写入 10 个受控文件，实际 ${legacyMethDisk.length}`,
  )
}

function findManifestDir(root: string): string | null {
  if (fs.existsSync(path.join(root, 'manifest.json'))) return root
  const dirs = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join(root, e.name))
  for (const dir of dirs) {
    if (fs.existsSync(path.join(dir, 'manifest.json'))) return dir
  }
  for (const dir of dirs) {
    for (const sub of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!sub.isDirectory()) continue
      const d2 = path.join(dir, sub.name)
      if (fs.existsSync(path.join(d2, 'manifest.json'))) return d2
    }
  }
  return null
}

async function checkBackup(tmpRoot: string) {
  const sessDb = path.join(tmpRoot, 'sess.sqlite')
  assert(
    fs.existsSync(sessDb),
    `未找到会话检查使用的库 ${sessDb}（会话跨重启检查可能失败），无法执行备份检查`,
  )
  const [cmd, args] = tsxCommand(path.join(repoRoot, 'server', 'scripts', 'backup.ts'))
  const backupEnv: NodeJS.ProcessEnv = {
    ...process.env,
    DATA_PROFILE: 'demo',
    DEMO_AUTH_ENABLED: 'true',
    SESSION_SECRET: 'verify-runtime-secret',
    DB_PATH: sessDb,
    SQLITE_DRIVER: driver,
  }

  const outRoot = path.join(tmpRoot, 'backup-out')
  const res = spawnSync(cmd, [...args, outRoot], {
    cwd: repoRoot,
    env: backupEnv,
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  })
  assert(
    res.status === 0,
    `backup 退出码应 0，得 ${String(res.status)}；stderr=${String(res.stderr || '').slice(-600)}`,
  )
  assert(fs.existsSync(outRoot), `备份输出目录不存在：${outRoot}`)
  const dir = findManifestDir(outRoot)
  assert(dir, `备份目录中未找到 manifest.json：${outRoot}`)
  const files = fs.readdirSync(dir!)
  const sqliteFiles = files.filter((f) => f.endsWith('.sqlite'))
  assert(
    sqliteFiles.length === 1,
    `备份目录应包含一个 .sqlite，实际文件：${JSON.stringify(files)}`,
  )
  assert(files.includes('manifest.json'), `备份目录缺少 manifest.json：${JSON.stringify(files)}`)
  // 球体 CSV 仅在源文件存在时才应被备份；源不存在时备份目录不得出现该文件（干净检出也不失败）
  const globeSource = path.join(repoRoot, 'global-nuclear-globe', 'data.csv')
  if (fs.existsSync(globeSource)) {
    assert(
      files.includes('global-nuclear-globe-data.csv'),
      `源文件 global-nuclear-globe/data.csv 存在时，备份目录应包含 global-nuclear-globe-data.csv：${JSON.stringify(files)}`,
    )
    const csvSize = fs.statSync(path.join(dir!, 'global-nuclear-globe-data.csv')).size
    assert(
      csvSize > 0,
      `备份的 global-nuclear-globe-data.csv 应非空，实际大小 ${csvSize}`,
    )
  } else {
    assert(
      !files.includes('global-nuclear-globe-data.csv'),
      `源文件 global-nuclear-globe/data.csv 不存在时，备份目录不应包含 global-nuclear-globe-data.csv：${JSON.stringify(files)}`,
    )
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(dir!, 'manifest.json'), 'utf8')) as {
    backedUpAt?: unknown
    dataProfile?: unknown
    dbFile?: unknown
    dataAsOf?: unknown
    snapshotBatch?: unknown
    catalogPublished?: unknown
  }
  assert(
    manifest.dbFile === path.basename(sessDb),
    `manifest.dbFile 应为 ${path.basename(sessDb)}，得 ${JSON.stringify(manifest.dbFile)}`,
  )
  assert(
    typeof manifest.backedUpAt === 'string' &&
      !Number.isNaN(Date.parse(manifest.backedUpAt)),
    `manifest.backedUpAt 应为合法时间字符串，得 ${JSON.stringify(manifest.backedUpAt)}`,
  )
  assert(
    manifest.dataProfile === 'demo',
    `manifest.dataProfile 应为 demo（会话测试库为 demo 档），得 ${JSON.stringify(manifest.dataProfile)}`,
  )
  assert(
    typeof manifest.dataAsOf === 'string' && typeof manifest.snapshotBatch === 'string',
    `manifest.dataAsOf/snapshotBatch 应为字符串，得 dataAsOf=${JSON.stringify(manifest.dataAsOf)} snapshotBatch=${JSON.stringify(manifest.snapshotBatch)}`,
  )
  assert(
    Array.isArray(manifest.catalogPublished) && manifest.catalogPublished.length > 0,
    `manifest.catalogPublished 应为非空数组，得 ${JSON.stringify(manifest.catalogPublished)?.slice(0, 200)}`,
  )
  const requiredCatalogKeys = [
    'key',
    'batch',
    'dataAsOf',
    'source',
    'isExample',
    'updatedAt',
    'updatedBy',
  ]
  for (const item of manifest.catalogPublished as Array<Record<string, unknown>>) {
    assert(
      item &&
        typeof item === 'object' &&
        typeof item.key === 'string' &&
        requiredCatalogKeys.every((k) => k in item),
      `manifest.catalogPublished 元素应含键 ${requiredCatalogKeys.join('/')}：${JSON.stringify(item)}`,
    )
  }

  // 备份的同名 .sqlite 可打开，catalog_docs 行数与原库一致且非空
  const { DatabaseSync } = await import('node:sqlite')
  const countDocs = (file: string) => {
    const db = new DatabaseSync(file)
    try {
      const row = db.prepare('SELECT COUNT(*) AS c FROM catalog_docs').get() as
        | { c?: number }
        | undefined
      return Number(row?.c ?? 0)
    } finally {
      db.close()
    }
  }
  const origCount = countDocs(sessDb)
  const backupCount = countDocs(path.join(dir!, sqliteFiles[0]))
  assert(
    origCount > 0 && backupCount === origCount,
    `备份库 catalog_docs 行数应与原库一致且非空：原库 ${origCount}，备份 ${backupCount}`,
  )

  // DB_PATH 指向不存在的文件：backup 应退出非 0
  const missingDb = path.join(tmpRoot, 'no-such-backup.sqlite')
  assert(!fs.existsSync(missingDb), `测试用缺失 DB 路径不应存在：${missingDb}`)
  const bad = spawnSync(cmd, [...args, path.join(tmpRoot, 'backup-missing-out')], {
    cwd: repoRoot,
    env: { ...backupEnv, DB_PATH: missingDb },
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  })
  assert(
    bad.status !== null && bad.status !== 0,
    `DB 文件不存在时 backup 应退出非 0，得 ${String(bad.status)}；stdout=${String(bad.stdout || '').slice(-300)}`,
  )
  cleanupDb(missingDb)
}

/**
 * 球体 CSV 日期兼容回归：Excel 另存 CSV 常把日期写成 D/M/YYYY（如 31/5/1968、19/12/2026），
 * 后端 globe-csv 必须与地球页一致按日优先归一化为 YYYY-MM-DD，否则首页 KPI 与 /plans 实绩会全部归零。
 */
async function checkGlobeCsvDateFormat(tmpRoot: string) {
  const { getGlobeCsvStats, getGlobeCsvSnapshot, normalizeCsvDate } = await import(
    '../lib/globe-csv.js'
  )
  const { buildPlansPayload } = await import('../lib/plans-engine.js')

  // 1) 归一化函数多格式兼容
  const normCases: Array<[string, string]> = [
    ['2026-12-19', '2026-12-19'],
    ['2026-1-5', '2026-01-05'],
    ['2026/1/5', '2026-01-05'],
    ['2026-12-19T08:00:00', '2026-12-19'],
    ['31/5/1968', '1968-05-31'],
    ['19/12/2026', '2026-12-19'],
    ['', ''],
    ['not-a-date', ''],
    ['32/13/2026', ''],
  ]
  for (const [raw, expected] of normCases) {
    const got = normalizeCsvDate(raw)
    assert(got === expected, `normalizeCsvDate(${JSON.stringify(raw)}) 应为 ${JSON.stringify(expected)}，实际 ${JSON.stringify(got)}`)
  }

  // 2) 直接读取仓库当前只读 data.csv（不修改）：统计与规划实绩不得归零
  const realStats = getGlobeCsvStats()
  assert(realStats, 'getGlobeCsvStats() 应能读取 global-nuclear-globe/data.csv')
  assert(
    /^\d{4}-\d{2}-\d{2}$/.test(realStats.cutoffDate),
    `当前 data.csv cutoffDate 应规范化为 YYYY-MM-DD，实际 ${realStats.cutoffDate}`,
  )
  assert(
    realStats.rows > 0 && realStats.total > 0 && realStats.operating > 0 && realStats.domesticConstruction > 0,
    `当前 data.csv 统计不应归零：${JSON.stringify(realStats)}`,
  )
  const realSnap = getGlobeCsvSnapshot()
  const badDates = (realSnap?.rows || []).filter((r) =>
    [
      r.constructionDate,
      r.gridDate,
      r.commercialDate,
      r.shutdownDate,
      r.decommissioningStartDate,
      r.latestSuspendedOperationsDate,
      r.latestRestartOperationsDate,
      r.latestSuspendedConstructionsDate,
      r.latestRestartConstructionsDate,
      r.fetchDate,
    ].some((v) => v && !/^\d{4}-\d{2}-\d{2}$/.test(v)),
  )
  assert(badDates.length === 0, `当前 data.csv 快照应全部为 YYYY-MM-DD，仍有 ${badDates.length} 行未归一化`)

  const payloadEmpty = buildPlansPayload([])
  assert(
    payloadEmpty.firstYear < 2000 && payloadEmpty.actualAsOf === realStats.cutoffDate,
    `buildPlansPayload 实绩首年/截止日异常：firstYear=${payloadEmpty.firstYear} actualAsOf=${payloadEmpty.actualAsOf}`,
  )
  const payloadGrouped = buildPlansPayload([
    { id: 'global', years: [{ year: 2027, startCount: 1, startGw: 1.1, commissionCount: 1, commissionGw: 1.1 }] },
  ])
  const globalGroup = payloadGrouped.groups.find((g) => g.id === 'global')
  const cutoffYear = payloadGrouped.cutoffYear
  const cutoffCell = globalGroup?.years.find((y) => y.year === cutoffYear)
  assert(
    Boolean(cutoffCell) &&
      (cutoffCell?.operatingCount ?? 0) > 0 &&
      (cutoffCell?.underConstructionCount ?? 0) > 0,
    `buildPlansPayload ${cutoffYear} 年实绩不应归零：${JSON.stringify(cutoffCell)}`,
  )

  // 3) 临时 D/M/YYYY CSV（模拟 Excel 另存）：日期归一化、统计与截止日正确
  const tmpCsv = path.join(tmpRoot, 'globe-dmy.csv')
  const header =
    '机组ID id,国家代码 countryCode,国家 countryName,电站名称 siteName,机组名称 unitName,状态代码 statusCode,状态 statusName,净电功率 netElectricalCapacity,开工日期_FCD constructionDate,首次并网日期 gridDate,商运日期 commercialDate,永久停堆日期 shutdownDate,退役开始日期 decommissioningStartDate,最近暂停运行日期 latestSuspendedOperationsDate,最近重启运行日期 latestRestartOperationsDate,最近暂停建造日期 latestSuspendedConstructionsDate,最近重启建造日期 latestRestartConstructionsDate,运营方 operatorName,业主 ownerName,抓取日期 fetchDate'
  const csvLines = [
    header,
    'DMY-1,CN,China,SITE A,DMY-1,1O,Operational,1000,31/5/2018,19/3/2024,24/6/2024,,,,,,,OP,OWN,19/12/2026',
    'DMY-2,CN,China,SITE B,DMY-2,2C,Under Construction,1000,10/8/2025,,,,,,,,,,OP,OWN,19/12/2026',
    'DMY-3,US,United States,SITE C,DMY-3,1O,Operational,1000,2020/1/5,2021-2-6,2021/3/7,,,,,,,,OP,OWN,19/12/2026',
    'DMY-4,US,United States,SITE D,DMY-4,2C,Under Construction,1000,1/1/2027,,,,,,,,,,OP,OWN,19/12/2026',
  ]
  fs.writeFileSync(tmpCsv, csvLines.join('\r\n'), 'utf8')
  const prevPath = process.env.GLOBE_CSV_PATH
  try {
    process.env.GLOBE_CSV_PATH = tmpCsv
    const stats = getGlobeCsvStats()
    assert(stats, '临时 D/M/YYYY CSV 应可解析出统计')
    assert(
      stats.rows === 4 &&
        stats.total === 3 &&
        stats.operating === 2 &&
        stats.domesticConstruction === 1 &&
        stats.cutoffDate === '2026-12-19',
      `临时 D/M/YYYY CSV 统计应为 rows=4 total=3 operating=2 domesticConstruction=1 cutoff=2026-12-19，实际 ${JSON.stringify(stats)}`,
    )
    const snap = getGlobeCsvSnapshot()
    const r1 = snap?.rows.find((r) => r.id === 'DMY-1')
    const r3 = snap?.rows.find((r) => r.id === 'DMY-3')
    assert(
      r1?.constructionDate === '2018-05-31' &&
        r1?.gridDate === '2024-03-19' &&
        r1?.commercialDate === '2024-06-24' &&
        r1?.fetchDate === '2026-12-19',
      `D/M/YYYY 行归一化错误：${JSON.stringify(r1)}`,
    )
    assert(
      r3?.constructionDate === '2020-01-05' &&
        r3?.gridDate === '2021-02-06' &&
        r3?.commercialDate === '2021-03-07',
      `YYYY/M/D 与 YYYY-M-D 混合行归一化错误：${JSON.stringify(r3)}`,
    )
  } finally {
    if (prevPath === undefined) delete process.env.GLOBE_CSV_PATH
    else process.env.GLOBE_CSV_PATH = prevPath
    cleanupDb(tmpCsv)
    // 触发缓存回到默认 data.csv，避免后续读取命中临时文件缓存
    getGlobeCsvStats()
  }
}

async function main() {
  const results: Array<{ item: string; ok: boolean; detail?: string }> = []
  const check = async (item: string, fn: () => Promise<void>) => {
    try {
      await fn()
      results.push({ item, ok: true })
      console.log(`✓ ${item}`)
    } catch (e) {
      results.push({ item, ok: false, detail: String(e) })
      console.error(`✗ ${item}:`, e)
    }
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'thinktank-runtime-'))
  try {
    await check('生产模式冒烟（production + SESSION_SECRET）', () => checkProduction(tmpRoot))
    await check('会话跨重启（登录→重启→退出→重启 403）', () => checkSessionPersistence(tmpRoot))
    await check('旧库 demo 种子行兼容（无批次元数据仍取 CSV 快照口径）', () =>
      checkLegacyDemoSeed(tmpRoot),
    )
    await check('旧库平滑升级（自动建 industry_reports/seed_meta/methodology_* 表并补种报告、堆型对标、进度计划对标与三平三高三优示例）', () =>
      checkLegacyReportTableUpgrade(tmpRoot),
    )
    await check('备份检查（backup.ts 输出与快照）', () => checkBackup(tmpRoot))
    await check('球体 CSV 日期兼容（D/M/YYYY 解析/统计/规划实绩回归）', () =>
      checkGlobeCsvDateFormat(tmpRoot),
    )
  } finally {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      /* 忽略清理失败 */
    }
  }

  console.log('\n==== 运行时检查汇总 ====')
  for (const r of results) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.item}${r.ok ? '' : `：${r.detail}`}`)
  }
  const failed = results.filter((r) => !r.ok)
  if (failed.length) {
    console.error(`\n运行时检查失败 ${failed.length} 项`)
    process.exit(1)
  }
  console.log(`\n运行时检查全部通过 ${results.length} 项`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
