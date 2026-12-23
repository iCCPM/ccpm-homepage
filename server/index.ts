import express, { type NextFunction, type Request, type Response } from 'express'
import cookieParser from 'cookie-parser'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { config } from './lib/config.js'
import { openDb } from './db/schema.js'
import { seedContentIfEmpty } from './db/seed.js'
import { seedCatalogIfEmpty, seedCostGrant } from './db/catalog-store.js'
import { seedTopicsIfEmpty } from './db/seed-topics.js'
import { seedMajorEventsIfNeeded } from './db/seed-major-events.js'
import { seedReportsIfNeeded } from './db/seed-reports.js'
import { seedReactorBenchmarkIfNeeded } from './db/seed-reactor-benchmark.js'
import { seedScheduleBenchmarkIfNeeded } from './db/seed-schedule-benchmark.js'
import { seedMethodologyIfNeeded } from './db/seed-methodology.js'
import { createSessionMiddleware } from './middleware/session.js'
import { authRouter } from './routes/auth.js'
import { catalogRouter } from './routes/catalog.js'
import { contentRouter } from './routes/content.js'
import { adminRouter } from './routes/admin.js'
import { analyticsRouter } from './routes/analytics.js'
import { majorEventsRouter } from './routes/major-events.js'
import { adminReportsRouter, reportsRouter } from './routes/reports.js'
import { adminMethodologyRouter, methodologyRouter } from './routes/methodology.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const db = await openDb()
// 示例种子只在 demo 库写入；正式库不自动灌入示例内容
if (config.dataProfile === 'demo') {
  seedContentIfEmpty(db)
  seedCatalogIfEmpty(db)
  seedCostGrant(db)
  seedTopicsIfEmpty(db)
  seedMajorEventsIfNeeded(db)
  seedReportsIfNeeded(db)
  seedReactorBenchmarkIfNeeded(db)
  seedScheduleBenchmarkIfNeeded(db)
  seedMethodologyIfNeeded(db)
}

const app = express()
app.disable('x-powered-by')
// 反向代理 HTTPS 终结时需要信任代理，req.secure 才为 true，express-session 才会下发 Secure Cookie
if (config.trustProxy !== false) app.set('trust proxy', config.trustProxy)
app.use(cookieParser())
app.use(createSessionMiddleware(db))
// 行业报告后台需接收最大 20MB 本地文件（Base64 约 27MB），先于全局 2MB JSON 解析挂载
app.use('/api/admin/reports', adminReportsRouter(db))
// 三平三高三优后台同需接收最大 20MB 上传（30MB JSON 上限），同样先于全局 2MB 解析挂载
app.use('/api/admin/methodology', adminMethodologyRouter(db))
app.use(express.json({ limit: '2mb' }))

// 绝不把受限造价数据放到静态目录
app.use('/api/auth', authRouter(db))
app.use('/api/catalog', catalogRouter(db))
app.use('/api/content', contentRouter(db))
app.use('/api/reports', reportsRouter(db))
app.use('/api/methodology', methodologyRouter(db))
app.use('/api/admin', adminRouter(db))
app.use('/api', majorEventsRouter(db))
app.use('/api', analyticsRouter(db))

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    demoAuthEnabled: config.demoAuthEnabled,
    dataAsOf: config.dataAsOf,
    dataProfile: config.dataProfile,
    sqliteDriver: db.driver,
    dbFile: path.basename(config.dbPath),
    exampleBanner: '示例数据，非生产数据',
  })
})

// 生产：托管前端构建；开发由 Vite 代理
const dist = path.resolve(__dirname, '../dist')
const globeDir = path.resolve(__dirname, '../global-nuclear-globe')
app.use(
  '/global-nuclear-globe',
  express.static(globeDir, { index: 'index.html', fallthrough: true }),
)
app.use(express.static(dist, { index: false, fallthrough: true }))
app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) {
    res.status(404).json({ error: 'Not found', code: 'NOT_FOUND' })
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    next()
    return
  }
  res.sendFile(path.join(dist, 'index.html'), (err) => {
    if (err) next()
  })
})

// 统一错误响应：不返回堆栈或 HTML（express.json 解析失败也会进入这里）
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(err)
    return
  }
  const e = err as { type?: string } | null
  if (e?.type === 'entity.parse.failed') {
    res.status(400).json({ error: '请求体不是合法 JSON', code: 'BAD_JSON' })
    return
  }
  if (e?.type === 'entity.too.large') {
    res.status(413).json({ error: '请求体过大', code: 'PAYLOAD_TOO_LARGE' })
    return
  }
  console.error(err)
  res.status(500).json({ error: '服务器内部错误', code: 'INTERNAL_ERROR' })
})

app.listen(config.port, '127.0.0.1', () => {
  console.log(`[ccpm] API listening on http://127.0.0.1:${config.port}`)
  console.log(`[ccpm] DEMO_AUTH_ENABLED=${config.demoAuthEnabled}`)
  console.log(`[ccpm] local CCPM360=${config.ccpmSystemUrl}`)
  console.log(`[ccpm] official CCPM=${config.ccpmOfficialUrl ? 'set' : 'unset→待接入'}`)
  console.log(`[ccpm] DATA_PROFILE=${config.dataProfile} driver=${db.driver} db=${config.dbPath}`)
})
