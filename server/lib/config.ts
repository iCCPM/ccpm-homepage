import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.resolve(__dirname, '../../.env') })
// 只把 .env 当作运行时来源；.env.example 是模板，不参与加载，
// 避免示例值（如 DEMO_AUTH_ENABLED=true）渗入正式环境。

function parseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

const dataProfile = (process.env.DATA_PROFILE || 'demo').trim() === 'production' ? 'production' : 'demo'
const defaultDb =
  dataProfile === 'production'
    ? path.resolve(__dirname, '../data/prod.sqlite')
    : path.resolve(__dirname, '../data/demo.sqlite')

// 生产环境必须显式配置会话密钥；演示环境的默认值不得用于正式数据
const rawSecret = (process.env.SESSION_SECRET || '').trim()
const sessionSecret = rawSecret || (dataProfile === 'production' ? '' : 'dev-only-change-me')
if (dataProfile === 'production' && (!sessionSecret || sessionSecret === 'dev-only-change-me')) {
  throw new Error('DATA_PROFILE=production 时必须配置非默认的 SESSION_SECRET')
}

// 示例身份：演示环境默认开启；正式环境默认关闭，只有显式设置 DEMO_AUTH_ENABLED=true 才开启
const demoAuthEnabled =
  process.env.DEMO_AUTH_ENABLED !== undefined
    ? process.env.DEMO_AUTH_ENABLED === 'true'
    : dataProfile !== 'production'
if (dataProfile === 'production' && demoAuthEnabled) {
  throw new Error('正式环境禁止开启示例身份（DEMO_AUTH_ENABLED）。请移除该配置并使用内网登录。')
}

// 反向代理信任：未设置/空 → false；纯数字 → 跳数；其他非空字符串（如 loopback）→ 原样传给 express
function parseTrustProxy(raw: string | undefined): false | number | string {
  if (raw === undefined) return false
  const trimmed = raw.trim()
  if (trimmed === '') return false
  if (/^\d+$/.test(trimmed)) return Number(trimmed)
  return raw
}

export const config = {
  port: Number(process.env.PORT || 8787),
  sessionSecret,
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  demoAuthEnabled,
  dataProfile,
  sqliteDriver: (process.env.SQLITE_DRIVER || 'better-sqlite3').trim(),
  ccpmSystemUrl:
    (process.env.CCPM_SYSTEM_URL || '').trim() ||
    (dataProfile === 'demo' ? 'http://127.0.0.1:8088/' : null),
  ccpmOfficialUrl: (process.env.CCPM_OFFICIAL_URL || '').trim() || null,
  internalSsoUrl: (process.env.INTERNAL_SSO_URL || '').trim() || null,
  dataAsOf: process.env.DATA_AS_OF || '2026-12-18',
  snapshotBatch: process.env.SNAPSHOT_BATCH || 'DEMO-SNAP-2026-12-18',
  prisReferenceUrl:
    process.env.PRIS_REFERENCE_URL || 'https://pris-stats.iaea.org/',
  groupVi: parseJson(process.env.GROUP_VI_GUIDELINE, {
    navy: '#0B2748',
    green: '#1F7A4D',
    blue: '#2A6AAD',
    gray: '#5A6570',
    white: '#FFFFFF',
  }),
  hotWeights: parseJson(process.env.HOT_WEIGHTS, {
    click: 1,
    like: 3,
    comment: 5,
  }),
  hotDefaultWindowDays: Number(process.env.HOT_DEFAULT_WINDOW_DAYS || 7),
  commentDailyLimit: Number(process.env.COMMENT_DAILY_LIMIT || 20),
  commentMaxLength: Number(process.env.COMMENT_MAX_LENGTH || 1000),
  dbPath: (process.env.DB_PATH || '').trim() || defaultDb,
}
