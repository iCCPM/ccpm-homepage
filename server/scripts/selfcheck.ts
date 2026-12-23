/**
 * 离线自检：健康检查、公开目录、造价隔离、示例登录关闭语义
 */
import dotenv from 'dotenv'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { probeCcpm360 } from '../lib/schedule-benchmark.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// 与服务端保持一致：只加载仓库根目录 .env，使脚本读取的 CCPM_OFFICIAL_URL / SQLITE_DRIVER 等与服务端同源
dotenv.config({ path: path.resolve(__dirname, '../../.env') })

const base = process.env.SELFCHECK_BASE || 'http://127.0.0.1:8787'

async function main() {
  const failures: string[] = []
  const ok = (name: string) => console.log(`✓ ${name}`)
  const bad = (name: string, detail: string) => {
    failures.push(`${name}: ${detail}`)
    console.error(`✗ ${name}: ${detail}`)
  }

  const health = await fetch(`${base}/api/health`).then((r) => r.json())
  if (health.ok) ok('health')
  else bad('health', JSON.stringify(health))
  if (
    typeof health.sqliteDriver === 'string' &&
    health.sqliteDriver &&
    typeof health.dataProfile === 'string' &&
    health.dataProfile
  )
    ok('health 驱动与数据环境')
  else
    bad(
      'health fields',
      JSON.stringify({ sqliteDriver: health.sqliteDriver, dataProfile: health.dataProfile }),
    )

  // 驱动断言：设置了 EXPECT_SQLITE_DRIVER 时严格相等；否则只要求是已知驱动之一
  const expectDriver = (process.env.EXPECT_SQLITE_DRIVER || '').trim()
  if (expectDriver) {
    if (health.sqliteDriver === expectDriver)
      ok(`health sqliteDriver=${expectDriver}`)
    else
      bad(
        'health sqliteDriver',
        `期望 ${expectDriver}，得到 ${String(health.sqliteDriver)}`,
      )
  } else if (['better-sqlite3', 'node:sqlite'].includes(String(health.sqliteDriver))) {
    ok('health sqliteDriver 合法')
  } else {
    bad(
      'health sqliteDriver',
      `期望 better-sqlite3 或 node:sqlite，得到 ${String(health.sqliteDriver)}`,
    )
  }

  // 数据档断言：设置了 EXPECT_DATA_PROFILE 时严格相等
  const expectProfile = (process.env.EXPECT_DATA_PROFILE || '').trim()
  if (expectProfile) {
    if (health.dataProfile === expectProfile)
      ok(`health dataProfile=${expectProfile}`)
    else
      bad(
        'health dataProfile',
        `期望 ${expectProfile}，得到 ${String(health.dataProfile)}`,
      )
  }

  const topicsRes = await fetch(`${base}/api/content/topics`)
  const topicsBody = await topicsRes.json().catch(() => ({}))
  if (topicsRes.status === 200 && Array.isArray(topicsBody.items)) ok('专题公开列表')
  else bad('content/topics', `期望 200 且 items 为数组，得到 ${topicsRes.status}`)

  const adminPaths = [
    '/api/admin/overview',
    '/api/admin/topics',
    '/api/admin/practices',
    '/api/admin/news',
    '/api/admin/audit',
    '/api/admin/cost-grants',
    '/api/admin/catalog/units',
    '/api/admin/analytics',
    '/api/admin/major-events',
    '/api/admin/reports',
  ]
  for (const p of adminPaths) {
    const res = await fetch(`${base}${p}`)
    if (res.status === 403) ok(`未登录拒绝 ${p}`)
    else bad(`admin 403 ${p}`, `期望 403 得到 ${res.status}`)
  }

  const boot = await fetch(`${base}/api/catalog/bootstrap`).then((r) => r.json())
  if (boot.site?.name === '核电建设管理智库') ok('site name')
  else bad('site name', boot.site?.name)
  if (String(boot.site?.subtitle || '').includes('关键链')) ok('subtitle 关键链')
  else bad('subtitle', boot.site?.subtitle)
  // CCPM 本机联调地址：demo 档默认应已配置且为本机联调地址；EXPECT_CCPM_CONFIGURED=false 时要求未配置；
  // 用户显式设置了 CCPM_SYSTEM_URL（其他地址）时仅断言为 http 地址
  if (process.env.EXPECT_CCPM_CONFIGURED === 'false') {
    if (boot.ccpm?.configured === false) ok('CCPM 未配置（EXPECT_CCPM_CONFIGURED=false）')
    else bad('CCPM configured', JSON.stringify(boot.ccpm))
  } else if (
    boot.ccpm?.configured === true &&
    String(boot.ccpm.url || '').startsWith('http') &&
    (process.env.CCPM_SYSTEM_URL
      ? true
      : String(boot.ccpm.url || '').includes('127.0.0.1:8088'))
  ) {
    ok('CCPM 本机联调地址')
  } else {
    bad('CCPM local', JSON.stringify(boot.ccpm))
  }

  // 集团内网正式地址：设置 CCPM_OFFICIAL_URL 时要求已配置且地址一致；否则保持待接入
  const officialEnv = (process.env.CCPM_OFFICIAL_URL || '').trim()
  if (officialEnv) {
    if (boot.ccpm?.officialConfigured === true && boot.ccpm?.officialUrl === officialEnv)
      ok('内网正式地址已配置')
    else
      bad(
        'CCPM official',
        `期望 officialConfigured=true 且 officialUrl=${officialEnv}，得到 ${JSON.stringify(boot.ccpm)}`,
      )
  } else if (
    boot.ccpm?.officialConfigured === false &&
    String(boot.ccpm?.officialLabel || '').includes('待接入')
  ) {
    ok('内网正式地址待接入')
  } else {
    bad('CCPM official', JSON.stringify(boot.ccpm))
  }

  // 一级导航 3-4-4-3 四分类 14 项：标签、顺序与路由须与页面 GlobalNav 一致
  const expectedNav: Array<[string, string]> = [
    ['全球核电态势', '/units/global'],
    ['核电发展规划', '/plans'],
    ['同行动态', '/knowledge/peers'],
    ['项目群进展监控', '/projects/hualong'],
    ['进度计划对标', '/projects/schedule-benchmark'],
    ['三代核电进度对标', '/units/domestic'],
    ['堆型工程量对标', '/projects/reactor-benchmark'],
    ['造价偏差分析', '/cost'],
    ['行业与对标报告', '/reports'],
    ['先进建造技术', '/topics'],
    ['经验反馈与实践', '/knowledge/experience'],
    ['三平三高三优', '/methodology/three-principles'],
    ['关键链方法 (CCPM)', '/ccpm'],
    ['投稿与审核', '/contribute'],
  ]
  const actualNav = Array.isArray(boot.nav)
    ? (boot.nav as Array<{ id?: string; label?: string; href?: string }>)
    : []
  const navOk =
    actualNav.length === expectedNav.length &&
    expectedNav.every(
      ([label, href], i) => actualNav[i]?.label === label && actualNav[i]?.href === href,
    )
  if (navOk) ok('一级导航 3-4-4-3 共 14 项（顺序、标签、路由一致）')
  else
    bad(
      'nav 3-4-4-3',
      `期望 ${expectedNav.map(([l, h]) => `${l}(${h})`).join(' → ')}；实际：${actualNav.map((n) => `${n.label}(${n.href})`).join(' → ')}`,
    )

  const costMeta = await fetch(`${base}/api/catalog/cost-meta`).then((r) => r.json())
  if (costMeta.authorized === false) ok('未登录无造价授权')
  else bad('cost-meta', '未登录不应授权')

  const costRaw = await fetch(`${base}/api/catalog/cost-points`)
  if (costRaw.status === 403) ok('造价接口未授权拒绝')
  else bad('cost-points', `期望 403 得到 ${costRaw.status}`)

  const hot = await fetch(`${base}/api/content/hot`).then((r) => r.json())
  const labels = (hot.categories || []).map((c: { label: string }) => c.label).join(',')
  if (labels === '全部,经验反馈,良好实践,同行新闻') ok('热门分类固定四项')
  else bad('hot categories', labels)
  if (Array.isArray(hot.items)) ok('热门 items 数组')
  else bad('hot items', `期望数组得到 ${typeof hot.items}`)
  if (String(hot.weightNote || '').includes('去重')) ok('热门口径含去重')
  else bad('hot weightNote', String(hot.weightNote))

  const red = await fetch(`${base}/api/catalog/domestic-red?series=actual`).then((r) =>
    r.json(),
  )
  if (String(red.nodeRule || '').includes('FCD') && String(red.nodeRule).includes('COD'))
    ok('红榜节点 FCD 到 COD')
  else bad('red node', red.nodeRule)
  const redItems = red.items || []
  if (
    redItems.length >= 5 &&
    redItems.every((x: { status?: string; actualMonths?: number }) => x.status === 'operating') &&
    redItems.every(
      (x: { actualMonths?: number }, i: number, arr: Array<{ actualMonths?: number }>) =>
        i === 0 || Number(arr[i - 1].actualMonths) <= Number(x.actualMonths),
    )
  )
    ok('红榜仅商运且从短到长')
  else bad('red board', JSON.stringify(redItems.map((x: { name?: string }) => x.name)))

  const plans = await fetch(`${base}/api/catalog/plans`).then((r) => r.json())
  if ((plans.years || []).join(',') === '2027,2028,2029,2030,2031') ok('规划默认未来五年')
  else bad('plans years', String(plans.years))
  const defaultYears = Array.isArray(plans.defaultYears) ? plans.defaultYears : []
  if (
    plans.defaultWindow === 'bridge10' &&
    defaultYears.join(',') === '2022,2023,2024,2025,2026,2027,2028,2029,2030,2031' &&
    defaultYears.join(',') === (plans.windows?.bridge10 || []).join(',') &&
    defaultYears.length === 10 &&
    defaultYears[0] === plans.cutoffYear - 4 &&
    defaultYears[defaultYears.length - 1] === plans.cutoffYear + 5 &&
    String(plans.defaultRule || '').includes('近 5 年 + 未来 5 年') &&
    String(plans.defaultRule || '').includes('2022–2031')
  )
    ok('规划默认时间窗为跨越视角（近 5 年 + 未来 5 年，2022–2031）')
  else
    bad(
      'plans default window',
      JSON.stringify({
        defaultWindow: plans.defaultWindow,
        defaultYears,
        cutoffYear: plans.cutoffYear,
        defaultRule: plans.defaultRule,
      }),
    )
  if (String(plans.exampleBanner || '').includes('示例数据')) ok('规划示例标注')
  else bad('plans banner', plans.exampleBanner)

  // 规划升级：实绩截止年、三组独立口径、全球不含核准/储备、实绩/预测分界与示例核准
  type PlanRowCheck = Record<string, unknown>
  type PlanGroupCheck = {
    id: string
    label: string
    years: PlanRowCheck[]
    approvalHistory?: Array<{ year: number; approvedCount: number | null; approvedGw: number | null; note?: string }>
    provenance?: { rule?: string; matchedUnitCount?: number; matchedSites?: string[] }
  }
  const planGroupsCheck = (plans.groups || []) as PlanGroupCheck[]
  const planGroupOf = (id: string) => planGroupsCheck.find((g) => g.id === id)
  const planRowOf = (id: string, year: number) =>
    (planGroupOf(id)?.years || []).find((r) => Number(r.year) === year)
  const gGlobal = planGroupOf('global')
  const gChina = planGroupOf('china')
  const gCgn = planGroupOf('cgn')
  if (
    plans.cutoffYear === 2026 &&
    plans.actualCutoffYear === 2026 &&
    plans.actualAsOf === '2026-12-19'
  )
    ok('规划实绩截止年与日期来自 CSV')
  else bad('plans cutoff', `${plans.cutoffYear}/${plans.actualCutoffYear}/${plans.actualAsOf}`)
  if (
    planGroupsCheck.map((g) => g.id).join(',') === 'global,china,cgn' &&
    (plans.windows?.future5 || []).join(',') === '2027,2028,2029,2030,2031' &&
    (plans.windows?.bridge10 || []).join(',') ===
      '2022,2023,2024,2025,2026,2027,2028,2029,2030,2031' &&
    plans.windows?.fullByScope?.global?.[0] === 1951 &&
    plans.windows?.fullByScope?.china?.[0] === 1972 &&
    plans.windows?.fullByScope?.cgn?.[0] === 1987 &&
    plans.windows?.fullByScope?.global?.slice(-1)[0] === 2031
  )
    ok('规划三组独立口径与三档时间窗')
  else
    bad('plans windows', JSON.stringify({ ids: planGroupsCheck.map((g) => g.id), w: plans.windows })?.slice(0, 220))

  const globalCleanText = JSON.stringify({
    group: gGlobal,
    rules: plans.rulesByScope?.global,
    sharedRules: plans.rules,
    sourceNote: plans.sourceNote,
  })
  if (
    gGlobal &&
    !(gGlobal.approvalHistory && gGlobal.approvalHistory.length) &&
    gGlobal.years.every(
      (r) =>
        r.approvedCount === null &&
        r.approvedGw === null &&
        r.approvalReserveCount === null &&
        r.approvalReserveGw === null,
    ) &&
    !/核准|待开工储备/.test(globalCleanText)
  )
    ok('全球口径不含核准与核准待开工储备')
  else bad('global approval leak', globalCleanText.slice(0, 240))

  const g26 = planRowOf('global', 2026)
  if (
    g26 &&
    g26.kind === 'partial_actual' &&
    g26.actualAsOf === '2026-12-19' &&
    g26.operatingCount === 415 &&
    Math.abs(Number(g26.operatingGw) - 376.864) < 1e-6 &&
    g26.underConstructionCount === 80 &&
    Math.abs(Number(g26.underConstructionGw) - 84.096) < 1e-6 &&
    g26.startCount === 8 &&
    g26.commissionCount === 3
  )
    ok('全球 2026 年末实绩 415 在运 / 80 在建')
  else bad('global 2026', JSON.stringify(g26))

  const c26 = planRowOf('china', 2026)
  const c27 = planRowOf('china', 2027)
  if (
    c26 &&
    c26.kind === 'partial_actual' &&
    c26.operatingCount === 59 &&
    Math.abs(Number(c26.operatingGw) - 57.604) < 1e-6 &&
    c26.underConstructionCount === 38 &&
    Math.abs(Number(c26.underConstructionGw) - 41.069) < 1e-6 &&
    c26.approvedCount === 6 &&
    c26.approvedGw === 7 &&
    c26.approvalReserveCount === 3 &&
    c26.startCount === 3 &&
    c26.commissionCount === 2
  )
    ok('中国 2026 实绩与历史核准/年末待开工储备')
  else bad('china 2026', JSON.stringify(c26))
  if (
    c27 &&
    c27.kind === 'forecast' &&
    c27.startCount === 5 &&
    c27.commissionCount === 4 &&
    c27.approvedCount === 5 &&
    c27.underConstructionCount === 39 &&
    c27.operatingCount === 63
  )
    ok('中国 2027 规划预测生效')
  else bad('china 2027', JSON.stringify(c27))

  const cHist = gChina?.approvalHistory || []
  const cgnHist = gCgn?.approvalHistory || []
  if (
    cHist.length === 5 &&
    cHist.every((r) => r.note === '示例占位，非真实历史核准') &&
    cgnHist.length === 5 &&
    cgnHist.every((r) => r.note === '示例占位，非真实历史核准')
  )
    ok('中国/中广核历史核准为示例占位')
  else bad('approval history', `${cHist.length}/${cgnHist.length}`)

  const n26 = planRowOf('cgn', 2026)
  const n27 = planRowOf('cgn', 2027)
  if (
    n26 &&
    n26.operatingCount === 25 &&
    Math.abs(Number(n26.operatingGw) - 26.76) < 1e-6 &&
    n26.underConstructionCount === 12 &&
    Math.abs(Number(n26.underConstructionGw) - 14.025) < 1e-6 &&
    n26.approvedCount === 2 &&
    n26.approvalReserveCount === 1
  )
    ok('中广核 2026 年末实绩 25 在运 / 12 在建')
  else bad('cgn 2026', JSON.stringify(n26))
  if (
    n27 &&
    n27.kind === 'forecast' &&
    n27.startCount === 2 &&
    n27.commissionCount === 1 &&
    n27.approvedCount === 2 &&
    n27.underConstructionCount === 13 &&
    n27.operatingCount === 26
  )
    ok('中广核 2027 规划预测生效')
  else bad('cgn 2027', JSON.stringify(n27))
  if (
    gCgn?.provenance?.matchedUnitCount === 37 &&
    Array.isArray(gCgn?.provenance?.matchedSites) &&
    gCgn.provenance.matchedSites.length >= 9 &&
    gCgn.provenance.matchedSites.some((s) => /TAISHAN|YANGJIANG/i.test(s))
  )
    ok('中广核归属规则透明（37 台 / 站点清单）')
  else bad('cgn provenance', JSON.stringify(gCgn?.provenance)?.slice(0, 180))

  // 在建/在运剔除与重启规则（边界年份回归，对应 CSV 中 BUSHEHR-1 / ARMENIAN-2 / TARAPUR / PICKERING 等）
  const g1977 = planRowOf('global', 1977)
  const g1978 = planRowOf('global', 1978)
  const g1994 = planRowOf('global', 1994)
  const g1995 = planRowOf('global', 1995)
  const g1996 = planRowOf('global', 1996)
  const g2007 = planRowOf('global', 2007)
  const g2012 = planRowOf('global', 2012)
  const g2013 = planRowOf('global', 2013)
  const g2024 = planRowOf('global', 2024)
  const g2025 = planRowOf('global', 2025)
  const g2026 = planRowOf('global', 2026)
  if (
    g1977 &&
    g1978 &&
    g1977.underConstructionCount === 189 &&
    g1978.underConstructionCount === 186
  )
    ok('停建当年年末立即从同时在建剔除（1978 BUSHEHR-1）')
  else bad('uc suspend', `${g1977?.underConstructionCount}/${g1978?.underConstructionCount}`)
  if (
    g1995 &&
    g1996 &&
    g1996.underConstructionCount ===
      Number(g1995.underConstructionCount) + Number(g1996.startCount) - Number(g1996.commissionCount) + 1
  )
    ok('在建重启年份重新计入（1996 BUSHEHR-1 重启建造）')
  else bad('uc restart', JSON.stringify({ a: g1995?.underConstructionCount, b: g1996?.underConstructionCount }))
  if (
    g2012 &&
    g2013 &&
    g2013.underConstructionCount ===
      Number(g2012.underConstructionCount) + Number(g2013.startCount) - Number(g2013.commissionCount)
  )
    ok('商运当年年末立即从同时在建剔除（2013 BUSHEHR-1 商运）')
  else bad('uc commission', JSON.stringify({ a: g2012?.underConstructionCount, b: g2013?.underConstructionCount }))
  if (
    g1994 &&
    g1995 &&
    g1995.operatingCount ===
      Number(g1994.operatingCount) + Number(g1995.commissionCount) - Number(g1995.retireCount) + 2
  )
    ok('在运重启年份重新计入净在运（1995 ARMENIAN-2 等）')
  else bad('op restart 1995', JSON.stringify({ a: g1994?.operatingCount, b: g1995?.operatingCount }))
  if (
    g2025 &&
    g2026 &&
    g2026.operatingCount ===
      Number(g2025.operatingCount) + Number(g2026.commissionCount) - Number(g2026.retireCount) + 2
  )
    ok('截止日前重启运行重新计入 2026 净在运（TARAPUR-1/2）')
  else bad('op restart 2026', JSON.stringify({ a: g2025?.operatingCount, b: g2026?.operatingCount }))
  if (g2007 && g2007.retireCount === 2)
    ok('同日停运并重启不重复计退出（2007 PICKERING-2）')
  else bad('retire dedup', String(g2007?.retireCount))
  if (
    g2024 &&
    g2024.retireCount === 4 &&
    g2024.operatingCount === 415 &&
    g2026?.operatingCount === 415
  )
    ok('永久停堆当年年末立即从净在运剔除（2024 PICKERING-1/4）')
  else bad('op retire 2024', JSON.stringify({ r: g2024?.retireCount, o: g2024?.operatingCount }))

  const models = await fetch(`${base}/api/catalog/global-units`).then((r) => r.json())
  const legend = (models.legend?.reactors || []).map((x: { label: string }) => x.label).join(',')
  if (legend.includes('HPR1000') && legend.includes('AP1000') && !legend.includes('压水堆'))
    ok('型号图例')
  else bad('model legend', legend)

  // 首页前三项指标：demo 默认种子批次应与地球页 data.csv 同源口径一致（739 / 415 / 36，截止 2026-12-19）
  const metricsRes = await fetch(`${base}/api/catalog/metrics`)
  const metricsBody = (await metricsRes.json().catch(() => ({}))) as {
    metrics?: Array<{
      id?: string
      value?: number | string
      provenance?: {
        sourceLabel?: string
        updatedAt?: string
        snapshotBatch?: string
        isExample?: boolean
        口径?: string
      }
    }>
  }
  const metricsById = new Map(
    (metricsBody.metrics || []).map((m) => [String(m.id || ''), m]),
  )
  const mTotal = metricsById.get('global_total')
  const mOperating = metricsById.get('global_operating')
  const mConstruction = metricsById.get('domestic_construction')
  if (
    metricsRes.status === 200 &&
    Number(mTotal?.value) === 739 &&
    Number(mOperating?.value) === 415 &&
    Number(mConstruction?.value) === 36 &&
    mTotal?.provenance?.sourceLabel === 'IAEA PRIS 快照' &&
    mOperating?.provenance?.sourceLabel === 'IAEA PRIS 快照' &&
    mConstruction?.provenance?.sourceLabel === 'IAEA PRIS 快照' &&
    mTotal?.provenance?.updatedAt === '2026-12-19' &&
    mTotal?.provenance?.isExample === true &&
    String(mTotal?.provenance?.snapshotBatch || '').includes('2026-12-19')
  ) {
    ok('首页前三项指标为地球 CSV 快照口径（739/415/36 · IAEA PRIS 快照 2026-12-19）')
  } else {
    bad(
      'metrics csv snapshot',
      `期望 739/415/36 且来源 IAEA PRIS 快照/2026-12-19，得 ${JSON.stringify({
        status: metricsRes.status,
        total: mTotal,
        operating: mOperating,
        construction: mConstruction,
      }).slice(0, 500)}`,
    )
  }

  // 登录造价身份
  const jar = await fetch(`${base}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'demo_cost' }),
  })
  const setCookie = jar.headers.getSetCookie?.() || []
  const cookie = setCookie.map((c) => c.split(';')[0]).join('; ')
  const costOk = await fetch(`${base}/api/catalog/cost-points`, {
    headers: { Cookie: cookie },
  })
  if (costOk.status === 200) ok('造价授权可读')
  else bad('cost authorized', String(costOk.status))

  // 审核员不可读造价
  const jar2 = await fetch(`${base}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'demo_reviewer' }),
  })
  const cookie2 = (jar2.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ')
  const costNo = await fetch(`${base}/api/catalog/cost-points`, {
    headers: { Cookie: cookie2 },
  })
  if (costNo.status === 403) ok('审核员≠造价授权')
  else bad('reviewer cost', String(costNo.status))

  // 访问埋点上报（匿名）
  const visitRes = await fetch(`${base}/api/analytics/visit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ route: '/units/global', activeSeconds: 12 }),
  })
  const visitBody = await visitRes.json().catch(() => ({}))
  if (visitRes.status === 200 && visitBody.ok === true) ok('访问埋点上报')
  else bad('analytics/visit', `期望 200 ok=true 得到 ${visitRes.status} ${JSON.stringify(visitBody)}`)

  // 普通用户不可查看后台访问统计
  const jar3 = await fetch(`${base}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'demo_viewer' }),
  })
  const cookie3 = (jar3.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ')
  const analyticsViewer = await fetch(`${base}/api/admin/analytics`, {
    headers: { Cookie: cookie3 },
  })
  if (analyticsViewer.status === 403) ok('普通用户拒绝 /api/admin/analytics')
  else bad('analytics viewer', `期望 403 得到 ${analyticsViewer.status}`)

  // 审核员 / 造价授权：可见聚合统计，但 includeDetails=1 仍不可见实名明细
  for (const [label, ck] of [
    ['审核员', cookie2],
    ['造价授权', cookie],
  ] as const) {
    const r = await fetch(`${base}/api/admin/analytics?includeDetails=1`, {
      headers: { Cookie: ck },
    })
    const b = await r.json().catch(() => ({}))
    if (
      r.status === 200 &&
      b.canViewDetails === false &&
      Array.isArray(b.details) &&
      b.details.length === 0 &&
      b.kpis &&
      typeof b.kpis.pv === 'number'
    )
      ok(`访问统计仅聚合可见·实名明细不可见（${label}）`)
    else
      bad(
        `analytics ${label}`,
        `期望 200 且 canViewDetails=false、details=[]，得到 ${r.status} canViewDetails=${String(b.canViewDetails)} details=${JSON.stringify(b.details)?.slice(0, 120)}`,
      )
  }

  // ---- 重大事件与核安全警示：游客隔离、排序、后台权限 ----
  const loginRole = async (role: string) => {
    const res = await fetch(`${base}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    })
    return (res.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ')
  }

  const majorGuestRes = await fetch(`${base}/api/major-events`)
  const majorGuestRaw = await majorGuestRes.text()
  const majorGuest = JSON.parse(majorGuestRaw) as {
    items?: Array<{ id: string; level: string; visibility: string }>
  }
  if (
    majorGuestRes.status === 200 &&
    Array.isArray(majorGuest.items) &&
    majorGuest.items.length > 0 &&
    majorGuest.items.every((it) => it.visibility !== 'internal' && it.id !== 'seed-major-warning') &&
    !majorGuestRaw.includes('seed-major-warning') &&
    !majorGuestRaw.includes('集团内部共性焊接质量预警')
  ) {
    ok('重大事件游客隔离（无内部条目泄漏）')
  } else {
    bad('major-events guest', `status=${majorGuestRes.status} raw=${majorGuestRaw.slice(0, 200)}`)
  }

  const majorGuestAllRaw = await fetch(`${base}/api/major-events?all=1`).then((r) => r.text())
  if (
    !majorGuestAllRaw.includes('seed-major-warning') &&
    !majorGuestAllRaw.includes('集团内部共性焊接质量预警')
  ) {
    ok('重大事件查看全部同样隔离 internal')
  } else {
    bad('major-events guest all', '游客查看全部泄漏内部条目')
  }

  const majorGuestDetail = await fetch(`${base}/api/content/news/seed-major-warning`)
  if (majorGuestDetail.status === 404) ok('重大事件内部原文游客 404')
  else bad('major internal detail', `期望 404 得到 ${majorGuestDetail.status}`)

  const majorGuestNews = await fetch(`${base}/api/content/news`).then((r) => r.text())
  const majorGuestHot = await fetch(`${base}/api/content/hot?category=news&windowDays=30`).then((r) =>
    r.text(),
  )
  if (
    !majorGuestNews.includes('seed-major-warning') &&
    !majorGuestNews.includes('集团内部共性焊接质量预警') &&
    !majorGuestHot.includes('seed-major-warning') &&
    !majorGuestHot.includes('集团内部共性焊接质量预警')
  ) {
    ok('重大事件内部条目在内容列表与热门中对游客隐藏')
  } else {
    bad('major internal list/hot', '游客内容列表或热门泄漏内部条目')
  }

  const majorViewerList = (await fetch(`${base}/api/major-events`, {
    headers: { Cookie: cookie3 },
  }).then((r) => r.json())) as { items?: Array<{ id: string; level: string }> }
  const rankOf: Record<string, number> = { safety: 0, group_warning: 1, milestone: 2 }
  const vItems = majorViewerList.items || []
  const vRankOk = vItems.every(
    (it, i) => i === 0 || rankOf[vItems[i - 1].level] <= rankOf[it.level],
  )
  const vSafety = vItems.findIndex((it) => it.id === 'seed-major-safety')
  const vWarn = vItems.findIndex((it) => it.id === 'seed-major-warning')
  const vMilestone = vItems.findIndex((it) => it.id === 'seed-major-milestone')
  if (vWarn >= 0 && vRankOk && vSafety >= 0 && vSafety < vWarn && vWarn < vMilestone) {
    ok('重大事件登录后可见内部且按红→黄→蓝排序')
  } else {
    bad('major logged-in order', JSON.stringify(vItems.map((it) => `${it.level}:${it.id}`)))
  }

  const majorForbidden: Array<[string, string]> = [
    ['demo_viewer', cookie3],
    ['demo_contributor', await loginRole('demo_contributor')],
    ['demo_cost', cookie],
    ['demo_admin', await loginRole('demo_admin')],
  ]
  let majorNonReviewOk = true
  let majorNonReviewDetail = ''
  for (const [role, ck] of majorForbidden) {
    const g = await fetch(`${base}/api/admin/major-events`, { headers: { Cookie: ck } })
    const p = await fetch(`${base}/api/admin/major-events/news/seed-major-milestone`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: ck },
      body: JSON.stringify({ preset: 'expired' }),
    })
    if (g.status !== 403 || p.status !== 403) {
      majorNonReviewOk = false
      majorNonReviewDetail += `${role}: GET ${g.status} PUT ${p.status}; `
    }
  }
  if (majorNonReviewOk) ok('重大事件后台接口非审核角色 403')
  else bad('major non-review 403', majorNonReviewDetail)

  const majorReviewerGet = await fetch(`${base}/api/admin/major-events`, {
    headers: { Cookie: cookie2 },
  })
  const majorReviewerBody = (await majorReviewerGet.json().catch(() => ({}))) as {
    items?: unknown
    activeCount?: unknown
    maxActive?: unknown
  }
  if (
    majorReviewerGet.status === 200 &&
    Array.isArray(majorReviewerBody.items) &&
    typeof majorReviewerBody.activeCount === 'number' &&
    majorReviewerBody.maxActive === 5
  ) {
    ok('重大事件审核员可读后台列表且上限 5 条')
  } else {
    bad(
      'major reviewer list',
      `status=${majorReviewerGet.status} body=${JSON.stringify(majorReviewerBody).slice(0, 200)}`,
    )
  }

  // ---- 行业报告：公开列表清敏、三级权限、水印、后台权限 ----
  const reportSensitive = [
    '以脱敏示例视角梳理',
    '批量化建设阶段',
    '受限示例报告',
    '穹顶吊装相对工期指数',
    '示例路径 A（中核·示例）',
    '本报告为受限行业报告的脱敏演示文稿',
  ]
  const reportGuestRes = await fetch(`${base}/api/reports`)
  const reportGuestRaw = await reportGuestRes.text()
  const reportGuest = JSON.parse(reportGuestRaw || '{}') as {
    items?: Array<{
      id: string
      visibility: string
      locked: boolean
      lockReason: string | null
      summary: string
      highlights: unknown[]
      benchmarkItems: unknown[]
      attachment: unknown
    }>
  }
  const reportGuestItems = reportGuest.items || []
  const reportLockedOk =
    reportGuestItems.length === 4 &&
    reportGuestItems.filter((it) => it.locked).length === 3 &&
    reportGuestItems
      .filter((it) => it.locked)
      .every(
        (it) =>
          typeof it.lockReason === 'string' &&
          it.lockReason.length > 0 &&
          it.summary === '' &&
          Array.isArray(it.highlights) &&
          it.highlights.length === 0 &&
          Array.isArray(it.benchmarkItems) &&
          it.benchmarkItems.length === 0 &&
          it.attachment === null,
      ) &&
    reportSensitive.every((s) => !reportGuestRaw.includes(s))
  if (reportGuestRes.status === 200 && reportLockedOk) ok('行业报告游客列表 4 条且锁定卡片零敏感泄露')
  else
    bad(
      'reports guest list',
      `status=${reportGuestRes.status} count=${reportGuestItems.length} locked=${reportGuestItems.filter((it) => it.locked).length}`,
    )

  const reportFeatured = (await fetch(`${base}/api/reports?featured=1`).then((r) => r.json())) as {
    items?: unknown[]
  }
  if (Array.isArray(reportFeatured.items) && reportFeatured.items.length === 3)
    ok('行业报告首页精选 3 条')
  else bad('reports featured', JSON.stringify(reportFeatured.items?.length))

  const reportCategory = (await fetch(`${base}/api/reports?category=reactor_benchmark`).then((r) =>
    r.json(),
  )) as { items?: unknown[] }
  if (Array.isArray(reportCategory.items) && reportCategory.items.length === 2)
    ok('行业报告分类筛选')
  else bad('reports category', JSON.stringify(reportCategory.items?.length))

  const guestLockedIds = [
    'report-hualong-cn-benchmark-example',
    'report-domestic-gen3-example',
  ]
  let guestLockOk = true
  let guestLockDetail = ''
  for (const id of guestLockedIds) {
    for (const suffix of ['', '/preview', '/download']) {
      const res = await fetch(`${base}/api/reports/${id}${suffix}`)
      const raw = await res.text()
      let body: Record<string, unknown> = {}
      try {
        body = JSON.parse(raw) as Record<string, unknown>
      } catch {
        /* 非 JSON */
      }
      const leaked =
        reportSensitive.some((s) => raw.includes(s)) ||
        raw.startsWith('%PDF') ||
        'summary' in body ||
        'highlights' in body ||
        'benchmarkItems' in body ||
        'attachment' in body ||
        (typeof body.body === 'string' && body.body.length > 0)
      if (res.status !== 403 || body.code !== 'REPORT_LOCKED' || body.locked !== true || leaked) {
        guestLockOk = false
        guestLockDetail += `${id}${suffix}: ${res.status} code=${String(body.code)} leaked=${leaked}; `
      }
    }
  }
  if (guestLockOk) ok('行业报告游客访问内部/受限详情预览下载 403 且零泄露')
  else bad('reports guest lock', guestLockDetail)

  const publicDetailRes = await fetch(`${base}/api/reports/report-global-trend-example`)
  const publicDetail = (await publicDetailRes.json().catch(() => ({}))) as {
    item?: { body?: string; highlights?: unknown[]; summary?: string }
  }
  const publicPreviewRes = await fetch(`${base}/api/reports/report-global-trend-example/preview`)
  const publicPreviewText = await publicPreviewRes.text()
  const publicDownloadRes = await fetch(`${base}/api/reports/report-global-trend-example/download`)
  const publicDownloadText = await publicDownloadRes.text()
  if (
    publicDetailRes.status === 200 &&
    String(publicDetail.item?.body || '').includes('示例数据，非生产数据') &&
    (publicDetail.item?.highlights || []).length >= 2 &&
    publicPreviewRes.status === 200 &&
    publicPreviewText.startsWith('%PDF') &&
    publicDownloadRes.status === 200 &&
    publicDownloadText.startsWith('%PDF') &&
    String(publicDownloadRes.headers.get('content-disposition') || '').includes('attachment')
  ) {
    ok('行业报告公开报告游客可读可预览可下载')
  } else {
    bad(
      'reports public access',
      `detail=${publicDetailRes.status} preview=${publicPreviewRes.status} download=${publicDownloadRes.status}`,
    )
  }

  // 普通登录用户：内部可读，受限 403
  const viewerInternal = await fetch(`${base}/api/reports/report-domestic-gen3-example`, {
    headers: { Cookie: cookie3 },
  })
  const viewerInternalPreview = await fetch(
    `${base}/api/reports/report-domestic-gen3-example/preview`,
    { headers: { Cookie: cookie3 } },
  )
  const viewerInternalPreviewText = await viewerInternalPreview.text()
  const viewerInternalDownload = await fetch(
    `${base}/api/reports/report-domestic-gen3-example/download`,
    { headers: { Cookie: cookie3 } },
  )
  const viewerInternalDownloadText = await viewerInternalDownload.text()
  const viewerRestricted = await fetch(
    `${base}/api/reports/report-hualong-cn-benchmark-example`,
    { headers: { Cookie: cookie3 } },
  )
  const viewerRestrictedRaw = await viewerRestricted.text()
  if (
    viewerInternal.status === 200 &&
    viewerInternalPreview.status === 200 &&
    viewerInternalPreviewText.startsWith('%PDF') &&
    viewerInternalDownload.status === 200 &&
    viewerInternalDownloadText.startsWith('%PDF') &&
    Boolean(viewerInternalDownload.headers.get('x-report-watermark')) &&
    viewerInternalDownload.headers.get('x-report-watermark-encoding') === 'uri' &&
    viewerRestricted.status === 403 &&
    viewerRestrictedRaw.includes('REPORT_LOCKED') &&
    reportSensitive.every((s) => !viewerRestrictedRaw.includes(s))
  ) {
    ok('行业报告普通用户可读内部报告且受限 403')
  } else {
    bad(
      'reports viewer access',
      `internal=${viewerInternal.status} preview=${viewerInternalPreview.status} download=${viewerInternalDownload.status} restricted=${viewerRestricted.status}`,
    )
  }

  // 审核员 / 造价授权：受限可读、预览、下载并带实名水印
  for (const [label, ck] of [
    ['demo_reviewer', cookie2],
    ['demo_cost', cookie],
  ] as const) {
    const restrictedId = 'report-hualong-cn-benchmark-example'
    const detailRes = await fetch(`${base}/api/reports/${restrictedId}`, {
      headers: { Cookie: ck },
    })
    const detailRaw = await detailRes.text()
    const detail = JSON.parse(detailRaw || '{}') as {
      item?: { body?: string; highlights?: unknown[]; benchmarkItems?: unknown[] }
      watermark?: string | null
    }
    const previewRes = await fetch(`${base}/api/reports/${restrictedId}/preview`, {
      headers: { Cookie: ck },
    })
    const previewText = await previewRes.text()
    const downloadRes = await fetch(`${base}/api/reports/${restrictedId}/download`, {
      headers: { Cookie: ck },
    })
    const downloadText = await downloadRes.text()
    const wm = downloadRes.headers.get('x-report-watermark') || ''
    const wmPreview = previewRes.headers.get('x-report-watermark') || ''
    const wmOk =
      Boolean(wm) &&
      decodeURIComponent(wm) === String(detail.watermark || '') &&
      wm === wmPreview &&
      downloadRes.headers.get('x-report-watermark-encoding') === 'uri' &&
      previewRes.headers.get('x-report-watermark-encoding') === 'uri'
    if (
      detailRes.status === 200 &&
      String(detail.item?.body || '').includes('受限示例报告') &&
      (detail.item?.highlights || []).length >= 2 &&
      (detail.item?.benchmarkItems || []).length >= 1 &&
      previewRes.status === 200 &&
      previewText.startsWith('%PDF') &&
      downloadRes.status === 200 &&
      downloadText.startsWith('%PDF') &&
      wmOk
    ) {
      ok(`行业报告 ${label} 受限可读可预览可下载且带实名水印`)
    } else {
      bad(
        `reports ${label} restricted`,
        `detail=${detailRes.status} preview=${previewRes.status} download=${downloadRes.status} wmOk=${wmOk} wm=${wm}`,
      )
    }
  }

  // 系统管理身份无受限报告权限：403
  const adminCookie = await loginRole('demo_admin')
  const adminRestricted = await fetch(
    `${base}/api/reports/report-hualong-cn-benchmark-example`,
    { headers: { Cookie: adminCookie } },
  )
  const adminRestrictedRaw = await adminRestricted.text()
  if (
    adminRestricted.status === 403 &&
    adminRestrictedRaw.includes('REPORT_LOCKED') &&
    reportSensitive.every((s) => !adminRestrictedRaw.includes(s))
  ) {
    ok('行业报告系统管理身份访问受限报告 403')
  } else {
    bad('reports admin restricted', `${adminRestricted.status} ${adminRestrictedRaw.slice(0, 120)}`)
  }

  // 后台行业报告接口：仅内容审核/管理身份可用
  const reportNonReview: Array<[string, string]> = [
    ['demo_viewer', cookie3],
    ['demo_contributor', await loginRole('demo_contributor')],
    ['demo_cost', cookie],
    ['demo_admin', adminCookie],
  ]
  let reportNonReviewOk = true
  let reportNonReviewDetail = ''
  for (const [role, ck] of reportNonReview) {
    const g = await fetch(`${base}/api/admin/reports`, { headers: { Cookie: ck } })
    const p = await fetch(`${base}/api/admin/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ck },
      body: JSON.stringify({ title: 'x' }),
    })
    if (g.status !== 403 || p.status !== 403) {
      reportNonReviewOk = false
      reportNonReviewDetail += `${role}: GET ${g.status} POST ${p.status}; `
    }
  }
  if (reportNonReviewOk) ok('行业报告后台接口非审核角色 403')
  else bad('reports non-review 403', reportNonReviewDetail)

  const reportReviewerList = await fetch(`${base}/api/admin/reports`, {
    headers: { Cookie: cookie2 },
  })
  const reportReviewerBody = (await reportReviewerList.json().catch(() => ({}))) as {
    items?: Array<{ id?: string }>
  }
  if (
    reportReviewerList.status === 200 &&
    Array.isArray(reportReviewerBody.items) &&
    reportReviewerBody.items.some((it) => it.id === 'report-hualong-cn-benchmark-example')
  ) {
    ok('行业报告审核员可读后台列表')
  } else {
    bad(
      'reports reviewer list',
      `status=${reportReviewerList.status} body=${JSON.stringify(reportReviewerBody).slice(0, 200)}`,
    )
  }

  // ---- 堆型工程量对标：8 种种子、默认基准/勾选、分级可见后端过滤、后台权限 ----
  type ReactorBenchItem = {
    id: string
    name: string
    visibility: string
    moduleVisibility: Record<string, boolean>
    ratedPowerMw: number | null
    containmentType: string
    containmentDiameterM: number | null
    containmentHeightM: number | null
    nuclearIslandConcreteM3: number | null
    nuclearIslandRebarT: number | null
    nuclearIslandRooms: number | null
    mainPumpCount: number | null
    nuclearIslandInstallPoints: number | null
    nuclearIslandWeldJoints: number | null
    hydroTestCount: number | null
    commissionTestCount: number | null
    remark: string
    basisNote: string
    restrictedGroups?: string[]
  }
  type ReactorBenchBody = {
    items?: ReactorBenchItem[]
    viewer?: { loggedIn?: boolean; role?: string | null }
    hiddenInternalCount?: number
    defaults?: { baselineId?: string; selectedIds?: string[] }
    exampleBanner?: string
    visibilityNotice?: string
    catalog?: { key?: string; batch?: string | null; isExample?: boolean }
  }
  const reactorSeedIds = [
    'epr',
    'cap1400',
    'ap1000',
    'cn-hpr10',
    'cgn-hpr10',
    'cn-hpr15',
    'cn-hpr20',
    'cgn-hpr20',
  ]
  const reactorGuestRes = await fetch(`${base}/api/catalog/reactor-benchmark`)
  const reactorGuestRaw = await reactorGuestRes.text()
  const reactorGuest = JSON.parse(reactorGuestRaw || '{}') as ReactorBenchBody
  const reactorGuestItems = reactorGuest.items || []
  const guestHpr15 = reactorGuestItems.find((it) => it.id === 'cn-hpr15')
  const guestCgn20 = reactorGuestItems.find((it) => it.id === 'cgn-hpr20')
  const guestCap1400 = reactorGuestItems.find((it) => it.id === 'cap1400')
  const guestEpr = reactorGuestItems.find((it) => it.id === 'epr')
  const guestLeaksRestricted =
    /"nuclearIslandInstallPoints"\s*:\s*108000/.test(reactorGuestRaw) ||
    /"nuclearIslandWeldJoints"\s*:\s*42000/.test(reactorGuestRaw) ||
    /"commissionTestCount"\s*:\s*390/.test(reactorGuestRaw)
  if (
    reactorGuestRes.status === 200 &&
    reactorGuestItems.length === 8 &&
    reactorSeedIds.every((id) => reactorGuestItems.some((it) => it.id === id)) &&
    reactorGuest.defaults?.baselineId === 'cgn-hpr10' &&
    JSON.stringify(reactorGuest.defaults?.selectedIds) ===
      JSON.stringify(['epr', 'cap1400', 'ap1000', 'cgn-hpr10', 'cn-hpr20']) &&
    String(reactorGuest.exampleBanner || '').includes('示例数据，非生产数据') &&
    String(reactorGuest.visibilityNotice || '').includes('未登录') &&
    reactorGuest.viewer?.loggedIn === false &&
    reactorGuest.viewer?.role === null &&
    reactorGuest.hiddenInternalCount === 0 &&
    reactorGuest.catalog?.key === 'reactor-benchmark' &&
    reactorGuestItems.every((it) => it.visibility === 'public') &&
    guestHpr15?.restrictedGroups?.includes('install') === true &&
    guestHpr15.mainPumpCount === null &&
    guestHpr15.nuclearIslandInstallPoints === null &&
    guestHpr15.nuclearIslandWeldJoints === null &&
    guestHpr15.ratedPowerMw === 1250 &&
    guestHpr15.nuclearIslandConcreteM3 === 219000 &&
    guestCgn20?.restrictedGroups?.includes('commission') === true &&
    guestCgn20.hydroTestCount === null &&
    guestCgn20.commissionTestCount === null &&
    guestCgn20.ratedPowerMw === 1350 &&
    guestCap1400?.nuclearIslandRooms === null &&
    guestEpr?.restrictedGroups === undefined &&
    guestEpr?.nuclearIslandConcreteM3 === 265000 &&
    guestEpr?.mainPumpCount === 4 &&
    !guestLeaksRestricted
  ) {
    ok('堆型对标游客 8 种种子、默认基准/勾选与受限模块后端置空')
  } else {
    bad(
      'reactor guest',
      `status=${reactorGuestRes.status} count=${reactorGuestItems.length} hpr15=${JSON.stringify(guestHpr15)?.slice(0, 220)} cgn20=${JSON.stringify(guestCgn20)?.slice(0, 220)} leaks=${guestLeaksRestricted}`,
    )
  }

  const reactorViewerRes = await fetch(`${base}/api/catalog/reactor-benchmark`, {
    headers: { Cookie: cookie3 },
  })
  const reactorViewer = (await reactorViewerRes.json().catch(() => ({}))) as ReactorBenchBody
  const reactorViewerItems = reactorViewer.items || []
  const viewerHpr15 = reactorViewerItems.find((it) => it.id === 'cn-hpr15')
  const viewerCgn20 = reactorViewerItems.find((it) => it.id === 'cgn-hpr20')
  if (
    reactorViewerRes.status === 200 &&
    reactorViewerItems.length === 8 &&
    reactorViewer.viewer?.loggedIn === true &&
    reactorViewer.viewer?.role === 'demo_viewer' &&
    String(reactorViewer.visibilityNotice || '').includes('已登录') &&
    reactorViewer.hiddenInternalCount === 0 &&
    viewerHpr15?.restrictedGroups === undefined &&
    viewerHpr15.mainPumpCount === 3 &&
    viewerHpr15.nuclearIslandInstallPoints === 108000 &&
    viewerHpr15.nuclearIslandWeldJoints === 42000 &&
    viewerCgn20?.restrictedGroups === undefined &&
    viewerCgn20.hydroTestCount === 9 &&
    viewerCgn20.commissionTestCount === 390
  ) {
    ok('堆型对标登录后恢复全部受限模块字段')
  } else {
    bad(
      'reactor viewer',
      `status=${reactorViewerRes.status} loggedIn=${String(reactorViewer.viewer?.loggedIn)} hpr15=${JSON.stringify(viewerHpr15)?.slice(0, 200)} cgn20=${JSON.stringify(viewerCgn20)?.slice(0, 200)}`,
    )
  }

  const reactorDeniedRoles: Array<[string, string | null]> = [
    ['未登录', null],
    ['demo_viewer', cookie3],
    ['demo_contributor', await loginRole('demo_contributor')],
    ['demo_reviewer', cookie2],
    ['demo_cost', cookie],
  ]
  let reactorDenyOk = true
  let reactorDenyDetail = ''
  for (const [role, ck] of reactorDeniedRoles) {
    const probe = (path: string, method = 'GET', body?: unknown) =>
      fetch(`${base}${path}`, {
        method,
        headers: {
          ...(ck ? { Cookie: ck } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }).then((r) => r.status)
    const statuses = await Promise.all([
      probe('/api/admin/catalog/reactor-benchmark'),
      probe('/api/admin/catalog/reactor-benchmark/template'),
      probe('/api/admin/catalog/reactor-benchmark/export'),
      probe('/api/admin/catalog/reactor-benchmark/import', 'POST', { csvText: '堆型编号' }),
      probe('/api/admin/catalog/reactor-benchmark', 'PUT', { items: [] }),
      probe('/api/admin/catalog/reactor-benchmark/publish', 'POST', {}),
      probe('/api/admin/catalog/reactor-benchmark/batches'),
    ])
    if (!statuses.every((s) => s === 403)) {
      reactorDenyOk = false
      reactorDenyDetail += `${role}: ${statuses.join('/')}; `
    }
  }
  if (reactorDenyOk) ok('堆型对标后台接口非目录管理角色 403')
  else bad('reactor non-manage 403', reactorDenyDetail)

  const reactorAdminRes = await fetch(`${base}/api/admin/catalog/reactor-benchmark`, {
    headers: { Cookie: adminCookie },
  })
  const reactorAdmin = (await reactorAdminRes.json().catch(() => ({}))) as {
    key?: string
    published?: { items?: ReactorBenchItem[] }
    draft?: unknown
    reactorBenchmarkSchema?: {
      headers?: string[]
      columns?: unknown[]
      numericKeys?: string[]
      maxRows?: number
      visibilityOptions?: Array<{ id: string; label: string }>
    }
  }
  const reactorSchema = reactorAdmin.reactorBenchmarkSchema
  if (
    reactorAdminRes.status === 200 &&
    reactorAdmin.key === 'reactor-benchmark' &&
    reactorAdmin.draft === null &&
    reactorAdmin.published?.items?.length === 8 &&
    reactorSchema?.headers?.length === 18 &&
    reactorSchema.headers[0] === '堆型编号' &&
    reactorSchema.headers[1] === '堆型名称' &&
    reactorSchema.columns?.length === 18 &&
    reactorSchema.numericKeys?.length === 11 &&
    reactorSchema.maxRows === 500 &&
    reactorSchema.visibilityOptions?.map((o) => o.id).join(',') === 'public,internal'
  ) {
    ok('堆型对标后台 demo_admin 可读且返回 18 列 schema')
  } else {
    bad(
      'reactor admin schema',
      `status=${reactorAdminRes.status} key=${String(reactorAdmin.key)} items=${reactorAdmin.published?.items?.length} schema=${JSON.stringify(reactorSchema)?.slice(0, 220)}`,
    )
  }

  const reactorTplRes = await fetch(
    `${base}/api/admin/catalog/reactor-benchmark/template?format=json`,
    { headers: { Cookie: adminCookie } },
  )
  const reactorTpl = (await reactorTplRes.json().catch(() => ({}))) as {
    headers?: string[]
    rowCount?: number
    xlsxBase64?: string
    csvText?: string
  }
  const reactorExportRes = await fetch(
    `${base}/api/admin/catalog/reactor-benchmark/export?format=json`,
    { headers: { Cookie: adminCookie } },
  )
  const reactorExport = (await reactorExportRes.json().catch(() => ({}))) as {
    headers?: string[]
    rowCount?: number
    xlsxBase64?: string
    csvText?: string
  }
  if (
    reactorTplRes.status === 200 &&
    reactorTpl.headers?.length === 18 &&
    reactorTpl.headers.join(',') === reactorSchema?.headers?.join(',') &&
    reactorTpl.rowCount === 0 &&
    typeof reactorTpl.xlsxBase64 === 'string' &&
    reactorTpl.xlsxBase64.startsWith('UEs') &&
    String(reactorTpl.csvText || '').includes('堆型编号,堆型名称') &&
    reactorExportRes.status === 200 &&
    reactorExport.headers?.length === 18 &&
    reactorExport.rowCount === 8 &&
    typeof reactorExport.xlsxBase64 === 'string' &&
    reactorExport.xlsxBase64.startsWith('UEs')
  ) {
    ok('堆型对标中文表头模板与导出（xlsx/csv/json）')
  } else {
    bad(
      'reactor template/export',
      `tpl=${reactorTplRes.status} tplRows=${String(reactorTpl.rowCount)} exp=${reactorExportRes.status} expRows=${String(reactorExport.rowCount)}`,
    )
  }

  /* ------------------------------ 三平三高三优方法论专题 ------------------------------ */
  type TpFile = { id?: string; kind?: string; format?: string; previewMode?: string; fileName?: string }
  type TpAch = { id?: string; visibility?: string; files?: TpFile[] }
  type TpCase = { id?: string; type?: string; visibility?: string }
  type TpPublic = {
    dimensions?: unknown[]
    achievements?: TpAch[]
    cases?: TpCase[]
    hiddenInternalCount?: number
    exampleBanner?: string
    viewer?: { loggedIn?: boolean; role?: string | null }
    loginHint?: string | null
    gates?: Array<{ id?: string; chain?: boolean }>
    catalog?: { batch?: string | null }
  }

  const tpGuestRes = await fetch(`${base}/api/methodology/three-principles`)
  const tpGuest = (await tpGuestRes.json().catch(() => ({}))) as TpPublic
  const tpGuestFiles = (tpGuest.achievements || []).flatMap((a) => a.files || [])
  const tpGuestRaw = JSON.stringify(tpGuest)
  if (
    tpGuestRes.status === 200 &&
    (tpGuestRes.headers.get('cache-control') || '').includes('no-store') &&
    tpGuest.dimensions?.length === 9 &&
    tpGuest.achievements?.length === 5 &&
    tpGuestFiles.length === 10 &&
    tpGuestFiles.filter((f) => f.kind === 'policy' && f.format === 'PDF').length === 5 &&
    tpGuestFiles.filter((f) => f.kind === 'calc' && f.format === 'XLSX').length === 5 &&
    tpGuest.cases?.length === 6 &&
    tpGuest.cases.filter((c) => c.type === 'positive').length === 3 &&
    tpGuest.cases.filter((c) => c.type === 'negative').length === 3 &&
    tpGuest.hiddenInternalCount === 1 &&
    (tpGuest.gates || []).length === 6 &&
    (tpGuest.gates || []).filter((g) => g.chain).length === 5 &&
    tpGuest.viewer?.loggedIn === false &&
    typeof tpGuest.loginHint === 'string' &&
    tpGuest.exampleBanner === '示例数据，非生产数据' &&
    !tpGuestRaw.includes('case-neg-internal-commercial') &&
    !tpGuestRaw.includes('尾项拖期侵蚀商运窗口')
  ) {
    ok('三平三高三优·游客视图 9 维/5 成果/10 文件/正 3 反 3，内部案例被剥离')
  } else {
    bad(
      'methodology guest view',
      `status=${tpGuestRes.status} dims=${tpGuest.dimensions?.length} ach=${tpGuest.achievements?.length} files=${tpGuestFiles.length} cases=${tpGuest.cases?.length} hidden=${tpGuest.hiddenInternalCount}`,
    )
  }

  const tpCaseGuestRes = await fetch(
    `${base}/api/methodology/three-principles/cases/case-neg-internal-commercial`,
  )
  const tpCaseGuestBody = (await tpCaseGuestRes.json().catch(() => ({}))) as { code?: string }
  if (tpCaseGuestRes.status === 403 && tpCaseGuestBody.code === 'INTERNAL_ONLY') {
    ok('三平三高三优·游客直链内部案例 403 INTERNAL_ONLY')
  } else {
    bad('methodology internal case guest', `${tpCaseGuestRes.status} ${JSON.stringify(tpCaseGuestBody)}`)
  }

  const tpCaseMissingRes = await fetch(
    `${base}/api/methodology/three-principles/cases/case-not-exist-xyz`,
  )
  if (tpCaseMissingRes.status === 404) ok('三平三高三优·未知案例 404')
  else bad('methodology missing case', String(tpCaseMissingRes.status))

  const tpLoggedRes = await fetch(`${base}/api/methodology/three-principles`, {
    headers: { Cookie: cookie3 },
  })
  const tpLogged = (await tpLoggedRes.json().catch(() => ({}))) as TpPublic
  if (
    tpLoggedRes.status === 200 &&
    tpLogged.viewer?.loggedIn === true &&
    tpLogged.achievements?.length === 5 &&
    tpLogged.cases?.length === 7 &&
    tpLogged.cases.filter((c) => c.type === 'positive').length === 3 &&
    tpLogged.cases.filter((c) => c.type === 'negative').length === 4 &&
    tpLogged.hiddenInternalCount === 0 &&
    tpLogged.loginHint === null &&
    tpLogged.cases.some((c) => c.id === 'case-neg-internal-commercial' && c.visibility === 'internal')
  ) {
    ok('三平三高三优·登录视图正 3 反 4（含内部案例），hiddenInternalCount=0')
  } else {
    bad(
      'methodology logged view',
      `status=${tpLoggedRes.status} ach=${tpLogged.achievements?.length} cases=${tpLogged.cases?.length} hidden=${tpLogged.hiddenInternalCount}`,
    )
  }

  const tpInternalCaseLogged = await fetch(
    `${base}/api/methodology/three-principles/cases/case-neg-internal-commercial`,
    { headers: { Cookie: cookie3 } },
  )
  const tpInternalCaseLoggedBody = (await tpInternalCaseLogged.json().catch(() => ({}))) as {
    item?: { id?: string; visibility?: string }
    watermark?: string | null
  }
  const tpPublicCaseLogged = await fetch(
    `${base}/api/methodology/three-principles/cases/case-pos-fcd-readiness`,
    { headers: { Cookie: cookie3 } },
  )
  if (
    tpInternalCaseLogged.status === 200 &&
    tpInternalCaseLoggedBody.item?.id === 'case-neg-internal-commercial' &&
    tpInternalCaseLoggedBody.item?.visibility === 'internal' &&
    typeof tpInternalCaseLoggedBody.watermark === 'string' &&
    tpInternalCaseLoggedBody.watermark.length > 0 &&
    tpPublicCaseLogged.status === 200
  ) {
    ok('三平三高三优·登录后可读内部案例详情并带实名水印')
  } else {
    bad(
      'methodology logged case detail',
      `internal=${tpInternalCaseLogged.status} public=${tpPublicCaseLogged.status} wm=${String(tpInternalCaseLoggedBody.watermark)}`,
    )
  }

  // 游客公开文件：PDF 在线预览（inline）+ 下载（attachment）+ XLSX 本地解析预览
  const tpPdfPreview = await fetch(
    `${base}/api/methodology/three-principles/file/mfile-fcd-policy/preview`,
  )
  const tpPdfPreviewBuf = Buffer.from(await tpPdfPreview.arrayBuffer())
  const tpPdfDisposition = tpPdfPreview.headers.get('content-disposition') || ''
  if (
    tpPdfPreview.status === 200 &&
    (tpPdfPreview.headers.get('content-type') || '').startsWith('application/pdf') &&
    tpPdfPreviewBuf.subarray(0, 5).toString('latin1') === '%PDF-' &&
    tpPdfDisposition.startsWith('inline')
  ) {
    ok('三平三高三优·PDF 制度文档在线预览（%PDF- / inline）')
  } else {
    bad(
      'methodology pdf preview',
      `status=${tpPdfPreview.status} type=${tpPdfPreview.headers.get('content-type')} disp=${tpPdfDisposition.slice(0, 40)} head=${tpPdfPreviewBuf.subarray(0, 8).toString('latin1')}`,
    )
  }

  const tpPdfDownload = await fetch(
    `${base}/api/methodology/three-principles/file/mfile-fcd-policy/download`,
  )
  const tpPdfDownloadBuf = Buffer.from(await tpPdfDownload.arrayBuffer())
  const tpPdfDownloadDisp = tpPdfDownload.headers.get('content-disposition') || ''
  if (
    tpPdfDownload.status === 200 &&
    tpPdfDownloadDisp.startsWith('attachment') &&
    tpPdfDownloadBuf.subarray(0, 5).toString('latin1') === '%PDF-'
  ) {
    ok('三平三高三优·PDF 制度文档本地下载（attachment）')
  } else {
    bad(
      'methodology pdf download',
      `status=${tpPdfDownload.status} disp=${tpPdfDownloadDisp.slice(0, 60)} len=${tpPdfDownloadBuf.length}`,
    )
  }

  const tpXlsxPreview = await fetch(
    `${base}/api/methodology/three-principles/file/mfile-fcd-calc/preview`,
  )
  const tpXlsxBody = (await tpXlsxPreview.json().catch(() => ({}))) as {
    previewMode?: string
    sheetNames?: string[]
    sheets?: Array<{ name?: string; rows?: string[][] }>
    file?: { format?: string }
  }
  const tpCalcSheet = (tpXlsxBody.sheets || []).find((s) => s.name === '成熟度计算表')
  if (
    tpXlsxPreview.status === 200 &&
    tpXlsxBody.previewMode === 'xlsx' &&
    tpXlsxBody.file?.format === 'XLSX' &&
    tpXlsxBody.sheetNames?.includes('评估说明') &&
    tpXlsxBody.sheetNames?.includes('成熟度计算表') &&
    tpXlsxBody.sheets?.length === 2 &&
    Array.isArray(tpCalcSheet?.rows) &&
    tpCalcSheet!.rows![0]?.includes('评估维度') &&
    tpCalcSheet!.rows!.some((r) => r.includes('合计'))
  ) {
    ok('三平三高三优·Excel 计算表本地预览（2 个 Sheet：评估说明/成熟度计算表）')
  } else {
    bad(
      'methodology xlsx preview',
      `status=${tpXlsxPreview.status} mode=${String(tpXlsxBody.previewMode)} sheets=${JSON.stringify(tpXlsxBody.sheetNames)}`,
    )
  }

  const tpMissingFile = await fetch(
    `${base}/api/methodology/three-principles/file/mfile-not-exist/preview`,
  )
  const tpMissingFileBody = (await tpMissingFile.json().catch(() => ({}))) as { code?: string }
  if (tpMissingFile.status === 404 && tpMissingFileBody.code === 'NOT_FOUND') {
    ok('三平三高三优·未知文件 404 NOT_FOUND')
  } else {
    bad('methodology missing file', `${tpMissingFile.status} ${JSON.stringify(tpMissingFileBody)}`)
  }

  // 后台接口权限矩阵：未登录 / viewer / contributor / cost / admin 均 403；reviewer 200
  const tpAdminDenied: Array<[string, string]> = [
    ['未登录', ''],
    ['demo_viewer', cookie3],
    ['demo_contributor', await loginRole('demo_contributor')],
    ['demo_cost', cookie],
    ['demo_admin', adminCookie],
  ]
  let tpAdminDeniedOk = true
  let tpAdminDeniedDetail = ''
  for (const [role, ck] of tpAdminDenied) {
    const headers: Record<string, string> = ck ? { Cookie: ck } : {}
    const g = await fetch(`${base}/api/admin/methodology`, { headers })
    const p = await fetch(`${base}/api/admin/methodology`, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ dimensions: [], achievements: [], cases: [] }),
    })
    if (g.status !== 403 || p.status !== 403) {
      tpAdminDeniedOk = false
      tpAdminDeniedDetail += `${role}: GET ${g.status} PUT ${p.status}; `
    }
  }
  if (tpAdminDeniedOk) ok('三平三高三优·后台接口非审核角色 403（未登录/viewer/contributor/cost/admin）')
  else bad('methodology admin denied', tpAdminDeniedDetail)

  const tpReviewerRes = await fetch(`${base}/api/admin/methodology`, {
    headers: { Cookie: cookie2 },
  })
  const tpReviewer = (await tpReviewerRes.json().catch(() => ({}))) as {
    ok?: boolean
    published?: { achievements?: unknown[]; cases?: unknown[]; dimensions?: unknown[] }
    files?: unknown[]
    gates?: unknown[]
    batches?: unknown[]
  }
  if (
    tpReviewerRes.status === 200 &&
    tpReviewer.ok === true &&
    (tpReviewer.published?.dimensions || []).length === 9 &&
    (tpReviewer.published?.achievements || []).length >= 5 &&
    (tpReviewer.published?.cases || []).length >= 7 &&
    (tpReviewer.files || []).length >= 10 &&
    (tpReviewer.batches || []).length >= 1 &&
    (tpReviewer.gates || []).length === 6
  ) {
    ok('三平三高三优·reviewer 可读后台（已发布 5 成果/7 案例/≥10 文件/6 门禁/批次）')
  } else {
    bad(
      'methodology admin reviewer',
      `status=${tpReviewerRes.status} ok=${String(tpReviewer.ok)} ach=${tpReviewer.published?.achievements?.length} files=${tpReviewer.files?.length} batches=${tpReviewer.batches?.length}`,
    )
  }

  /* ------------------------------ 进度计划对标 ------------------------------ */

  // CCPM360 只读探测：200/3xx/4xx 视为连通，5xx/关闭端口/非法 URL 静默返回 false，绝不抛错
  {
    const mockServer = http.createServer((req, res) => {
      res.statusCode = req.url === '/unavailable' ? 503 : req.url === '/moved' ? 302 : 200
      res.end('ok')
    })
    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', resolve))
    const mockPort = (mockServer.address() as AddressInfo).port
    const okUrl = `http://127.0.0.1:${mockPort}/`
    let http200 = false
    let http302 = false
    let http503 = true
    let offline = true
    let invalidUrl = true
    let badProto = true
    try {
      http200 = await probeCcpm360(okUrl, 800)
      http302 = await probeCcpm360(`http://127.0.0.1:${mockPort}/moved`, 800)
      http503 = await probeCcpm360(`http://127.0.0.1:${mockPort}/unavailable`, 800)
      await new Promise<void>((resolve) => mockServer.close(() => resolve()))
      offline = await probeCcpm360(okUrl, 400)
      invalidUrl = await probeCcpm360('not-a-valid-url', 400)
      badProto = await probeCcpm360('ftp://127.0.0.1/', 400)
    } finally {
      if (mockServer.listening) {
        await new Promise<void>((resolve) => mockServer.close(() => resolve()))
      }
    }
    if (http200 && http302 && !http503 && !offline && !invalidUrl && !badProto) {
      ok('进度计划对标·CCPM360 只读探测（200/3xx 连通；503/关闭端口/非法 URL 静默离线）')
    } else {
      bad(
        'schedule ccpm probe',
        `200=${http200} 302=${http302} 503=${http503} offline=${offline} invalid=${invalidUrl} badProto=${badProto}`,
      )
    }
  }

  type SbWork = { id?: string; name?: string; stage?: string; durationMonths?: number }
  type SbItem = {
    id?: string
    name?: string
    visibility?: string
    groupIds?: string[]
    version?: string
    updatedAt?: string
    totalMonths?: number
    stages?: { civil?: number; install?: number; commission?: number }
    milestones?: { dome?: number; coldTest?: number; hotTest?: number; fuelLoad?: number; cod?: number }
    criticalWorks?: SbWork[]
    note?: string
  }
  type SbBody = {
    items?: SbItem[]
    groups?: unknown[]
    stages?: unknown[]
    milestones?: unknown[]
    viewer?: { loggedIn?: boolean; role?: string | null }
    hiddenInternalCount?: number
    defaults?: { baselineId?: string; selectedIds?: string[]; minSelected?: number; maxSelected?: number }
    visibilityNotice?: string
    ccpm?: {
      connected?: boolean
      targetUrl?: string
      configuredOfficial?: boolean
      configuredSystem?: boolean
      readonly?: boolean
      message?: string
      checkedAt?: string
    }
    catalog?: { key?: string; batch?: string | null; isExample?: boolean }
    exampleBanner?: string
  }
  const sbSeedIds = ['hpr10-58', 'hpr10-60', 'hpr20-master', 'ap1000-ref', 'reactor-special']
  const sbCheckSeeds = (items: SbItem[]) => {
    const sumsOk = items.every((it) => {
      const st = it.stages || {}
      const ms = it.milestones || {}
      const total = Number(it.totalMonths)
      const stageSum = Number(st.civil) + Number(st.install) + Number(st.commission)
      const msList = [ms.dome, ms.coldTest, ms.hotTest, ms.fuelLoad, ms.cod].map(Number)
      const workSums: Record<string, number> = { civil: 0, install: 0, commission: 0 }
      for (const w of it.criticalWorks || []) {
        if (w.stage && w.stage in workSums) workSums[w.stage] += Number(w.durationMonths) || 0
      }
      return (
        Number.isFinite(total) &&
        Math.abs(stageSum - total) < 0.001 &&
        msList.every((v) => Number.isFinite(v) && v > 0) &&
        msList.every((v, i) => i === 0 || v > msList[i - 1]) &&
        Math.abs(msList[4] - total) < 0.001 &&
        Math.abs(workSums.civil - Number(st.civil)) < 0.001 &&
        Math.abs(workSums.install - Number(st.install)) < 0.001 &&
        Math.abs(workSums.commission - Number(st.commission)) < 0.001 &&
        (it.criticalWorks || []).some((w) => w.stage === 'civil') &&
        (it.criticalWorks || []).some((w) => w.stage === 'install') &&
        (it.criticalWorks || []).some((w) => w.stage === 'commission')
      )
    })
    return (
      items.length === 5 &&
      sbSeedIds.every((id) => items.some((it) => it.id === id)) &&
      sumsOk
    )
  }

  const sbGuestRes = await fetch(`${base}/api/catalog/schedule-benchmark`)
  const sbGuestRaw = await sbGuestRes.text()
  const sbGuest = JSON.parse(sbGuestRaw || '{}') as SbBody
  const sbGuestItems = sbGuest.items || []
  const sbConnectedMsg = sbGuest.ccpm?.message === '已连接 CCPM360'
  const sbOfflineMsg =
    typeof sbGuest.ccpm?.message === 'string' &&
    sbGuest.ccpm.message.includes('未检测到 CCPM360') &&
    sbGuest.ccpm.message.includes('本地只读快照')
  if (
    sbGuestRes.status === 200 &&
    (sbGuestRes.headers.get('cache-control') || '').includes('no-store') &&
    sbCheckSeeds(sbGuestItems) &&
    sbGuestItems.every((it) => it.visibility === 'public') &&
    sbGuest.hiddenInternalCount === 0 &&
    sbGuest.viewer?.loggedIn === false &&
    sbGuest.viewer?.role === null &&
    String(sbGuest.visibilityNotice || '').includes('未登录') &&
    sbGuest.defaults?.baselineId === 'hpr10-60' &&
    (sbGuest.defaults?.selectedIds || []).join(',') === 'hpr10-60,hpr10-58,hpr20-master' &&
    sbGuest.defaults?.minSelected === 2 &&
    sbGuest.defaults?.maxSelected === 4 &&
    (sbGuest.groups || []).length === 5 &&
    (sbGuest.stages || []).length === 3 &&
    (sbGuest.milestones || []).length === 5 &&
    sbGuest.ccpm?.readonly === true &&
    typeof sbGuest.ccpm?.connected === 'boolean' &&
    String(sbGuest.ccpm?.targetUrl || '').startsWith('http') &&
    (sbGuest.ccpm.connected ? sbConnectedMsg : sbOfflineMsg) &&
    sbGuest.catalog?.key === 'schedule-benchmark' &&
    sbGuest.exampleBanner === '示例数据，非生产数据'
  ) {
    ok('进度计划对标·游客视图 5 份示例种子、默认基准/勾选、2–4 范围、CCPM360 只读探测语义')
  } else {
    bad(
      'schedule guest view',
      `status=${sbGuestRes.status} items=${sbGuestItems.length} hidden=${String(sbGuest.hiddenInternalCount)} defaults=${JSON.stringify(sbGuest.defaults)} ccpm=${JSON.stringify(sbGuest.ccpm)} banner=${String(sbGuest.exampleBanner)}`,
    )
  }

  const sbLoggedRes = await fetch(`${base}/api/catalog/schedule-benchmark`, {
    headers: { Cookie: cookie3 },
  })
  const sbLogged = (await sbLoggedRes.json().catch(() => ({}))) as SbBody
  if (
    sbLoggedRes.status === 200 &&
    sbLogged.viewer?.loggedIn === true &&
    sbLogged.viewer?.role === 'demo_viewer' &&
    String(sbLogged.visibilityNotice || '').includes('已登录') &&
    (sbLogged.items || []).length === 5 &&
    sbLogged.hiddenInternalCount === 0
  ) {
    ok('进度计划对标·登录用户视图（loggedIn=true / 已登录提示）')
  } else {
    bad(
      'schedule logged view',
      `status=${sbLoggedRes.status} viewer=${JSON.stringify(sbLogged.viewer)} notice=${String(sbLogged.visibilityNotice)}`,
    )
  }

  // 后台权限：非目录管理角色（未登录 / viewer / contributor）403，demo_admin 可读 schema 与导出
  let sbDeniedOk = true
  let sbDeniedDetail = ''
  for (const [role, ck] of [
    ['未登录', ''],
    ['demo_viewer', cookie3],
    ['demo_contributor', await loginRole('demo_contributor')],
    ['demo_reviewer', cookie2],
    ['demo_cost', cookie],
  ] as const) {
    const headers: Record<string, string> = ck ? { Cookie: ck } : {}
    const g = await fetch(`${base}/api/admin/catalog/schedule-benchmark`, { headers })
    if (g.status !== 403) {
      sbDeniedOk = false
      sbDeniedDetail += `${role}: GET ${g.status}; `
    }
  }
  if (sbDeniedOk) ok('进度计划对标·后台接口非目录管理角色 403（未登录/viewer/contributor/reviewer/cost）')
  else bad('schedule admin denied', sbDeniedDetail)

  const sbAdminRes = await fetch(`${base}/api/admin/catalog/schedule-benchmark`, {
    headers: { Cookie: adminCookie },
  })
  const sbAdmin = (await sbAdminRes.json().catch(() => ({}))) as {
    key?: string
    published?: { items?: SbItem[]; meta?: { batch?: string | null } }
    draft?: unknown
    scheduleBenchmarkSchema?: {
      headers?: string[]
      columns?: Array<{ csvHeader?: string }>
      maxRows?: number
      maxFileBytes?: number
      visibilityOptions?: Array<{ id?: string; label?: string }>
      groups?: unknown[]
      stages?: unknown[]
      milestones?: unknown[]
    }
  }
  const sbSchema = sbAdmin.scheduleBenchmarkSchema
  const sbTplRes = await fetch(
    `${base}/api/admin/catalog/schedule-benchmark/template?format=json`,
    { headers: { Cookie: adminCookie } },
  )
  const sbTpl = (await sbTplRes.json().catch(() => ({}))) as {
    headers?: string[]
    rowCount?: number
    xlsxBase64?: string
    csvText?: string
  }
  const sbExportRes = await fetch(
    `${base}/api/admin/catalog/schedule-benchmark/export?format=json`,
    { headers: { Cookie: adminCookie } },
  )
  const sbExport = (await sbExportRes.json().catch(() => ({}))) as {
    headers?: string[]
    rowCount?: number
    xlsxBase64?: string
    csvText?: string
  }
  const sbBadFmt = await fetch(
    `${base}/api/admin/catalog/schedule-benchmark/export?format=pdf`,
    { headers: { Cookie: adminCookie } },
  )
  const sbBadFmtBody = (await sbBadFmt.json().catch(() => ({}))) as { code?: string }
  if (
    sbAdminRes.status === 200 &&
    sbAdmin.key === 'schedule-benchmark' &&
    sbAdmin.draft === null &&
    (sbAdmin.published?.items || []).length === 5 &&
    sbSchema?.headers?.length === 17 &&
    sbSchema?.headers?.[0] === '计划编号' &&
    sbSchema?.headers?.[16] === '备注' &&
    sbSchema?.columns?.length === 17 &&
    sbSchema?.maxRows === 200 &&
    sbSchema?.maxFileBytes === 1_000_000 &&
    (sbSchema?.visibilityOptions || []).map((o) => o.id).join(',') === 'public,internal' &&
    (sbSchema?.groups || []).length === 5 &&
    (sbSchema?.stages || []).length === 3 &&
    (sbSchema?.milestones || []).length === 5 &&
    sbTplRes.status === 200 &&
    sbTpl.headers?.length === 17 &&
    sbTpl.headers?.join('\u0001') === sbSchema?.headers?.join('\u0001') &&
    sbTpl.rowCount === 0 &&
    String(sbTpl.xlsxBase64 || '').startsWith('UEs') &&
    String(sbTpl.csvText || '').includes('计划编号,计划名称,可见级别（公开/内部）') &&
    sbExportRes.status === 200 &&
    sbExport.headers?.length === 17 &&
    sbExport.rowCount === 5 &&
    String(sbExport.xlsxBase64 || '').startsWith('UEs') &&
    sbBadFmt.status === 400 &&
    sbBadFmtBody.code === 'BAD_FORMAT'
  ) {
    ok('进度计划对标·后台 schema（17 列中文表头/上限/可见级别）与模板导出（xlsx/csv/json）')
  } else {
    bad(
      'schedule admin schema/template',
      `admin=${sbAdminRes.status} items=${sbAdmin.published?.items?.length} schemaCols=${sbSchema?.columns?.length} tpl=${sbTplRes.status}/${sbTpl.rowCount} exp=${sbExportRes.status}/${sbExport.rowCount} badFmt=${sbBadFmt.status}/${sbBadFmtBody.code}`,
    )
  }

  if (failures.length) {
    console.error(`\n自检失败 ${failures.length} 项`)
    process.exit(1)
  }
  console.log('\n自检通过')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
