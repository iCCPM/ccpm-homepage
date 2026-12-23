import { Router } from 'express'
import type { SqliteDb } from '../db/db.js'
import { config } from '../lib/config.js'
import { getUser } from '../middleware/session.js'
import { hasPermission } from '../lib/identities.js'
import { writeAudit } from '../lib/audit.js'
import { isDomesticUnit, monthsBetween } from '../db/seed-catalog.js'
import {
  getCostPoints,
  getPublishedCatalog,
  hasCostGrant,
} from '../db/catalog-store.js'
import { catalogProv, exampleProv } from '../lib/provenance.js'
import type { CatalogMeta } from '../lib/provenance.js'
import { getGlobeCsvStats } from '../lib/globe-csv.js'
import { buildPlansPayload } from '../lib/plans-engine.js'
import { projectReactorBenchmarkForViewer } from '../lib/reactor-benchmark.js'
import {
  probeCcpm360,
  projectScheduleBenchmarkForViewer,
} from '../lib/schedule-benchmark.js'
import {
  SCHEDULE_BENCHMARK_DEFAULT_BASELINE_ID,
  SCHEDULE_BENCHMARK_DEFAULT_SELECTED_IDS,
  SCHEDULE_BENCHMARK_GROUPS,
  SCHEDULE_BENCHMARK_MAX_SELECTED,
  SCHEDULE_BENCHMARK_MILESTONES,
  SCHEDULE_BENCHMARK_MIN_SELECTED,
  SCHEDULE_BENCHMARK_STAGES,
} from '../../shared/schedule-benchmark.js'
import type { ScheduleBenchmarkItem } from '../../shared/schedule-benchmark.js'
import {
  REACTOR_BENCHMARK_DEFAULT_BASELINE_ID,
  REACTOR_BENCHMARK_DEFAULT_SELECTED_IDS,
  REACTOR_BENCHMARK_GROUPS,
} from '../../shared/reactor-benchmark.js'
import type { ReactorBenchmarkItem } from '../../shared/reactor-benchmark.js'
import type {
  DataProvenance,
  DomesticDurationRow,
  DomesticRedRankItem,
  GlobalUnitPublic,
  HualongProject,
} from '../../shared/types.js'

/**
 * 初始示例种子（非管理员发布的自定义批次）：仅 demo 档且 units 从未发布/切回过自定义批次时，
 * 允许回退地球 CSV 快照口径。
 * 兼容两类初始种子：
 * 1) 新库种子：updatedBy === 'seed'；
 * 2) 旧库历史种子：batch/source/data_as_of 均为 null 且 is_example=1（旧库可能仍保留
 *    updatedBy='demo:demo_admin'，仍属未带批次元数据的初始示例行）。
 */
function isSeedUnitsMeta(meta: CatalogMeta): boolean {
  return (
    meta.updatedBy === 'seed' ||
    (meta.isExample && !meta.batch && !meta.source && !meta.dataAsOf)
  )
}

function hasPublishedUnitsBatch(db: SqliteDb): boolean {
  return Boolean(
    db.prepare(`SELECT 1 AS found FROM catalog_batches WHERE key = 'units' LIMIT 1`).get(),
  )
}

const MODEL_LEGEND = [
  { id: 'HPR1000', label: 'HPR1000', shape: 'circle' },
  { id: 'CPR1000', label: 'CPR1000', shape: 'triangle' },
  { id: 'EPR', label: 'EPR', shape: 'diamond' },
  { id: 'AP1000', label: 'AP1000', shape: 'square' },
  { id: 'VVER-1200', label: 'VVER-1200', shape: 'hex' },
  { id: 'APR1400', label: 'APR1400', shape: 'ring' },
  { id: 'OTHER', label: '其他型号', shape: 'bar' },
] as const

function modelLabel(u: GlobalUnitPublic) {
  return u.model === 'OTHER' ? `其他型号 · ${u.modelShort}` : u.model
}

function fcdCod(u: GlobalUnitPublic) {
  if (u.status !== 'operating') {
    return { months: null as number | null, reason: '未投入商业运行，不纳入红榜' }
  }
  if (!u.fcdDate) return { months: null, reason: '缺少 FCD，不纳入红榜' }
  if (!u.commercialDate) return { months: null, reason: '缺少 COD，不纳入红榜' }
  return { months: monthsBetween(u.fcdDate, u.commercialDate), reason: null }
}

function startGrid(u: GlobalUnitPublic) {
  if (!u.startDate) return { months: null as number | null, reason: '缺少开工日期' }
  if (!u.firstGridDate) return { months: null, reason: '缺少首次并网日期' }
  return { months: monthsBetween(u.startDate, u.firstGridDate), reason: null }
}

function catalogBrief(key: string, meta: CatalogMeta) {
  return {
    key,
    batch: meta.batch,
    dataAsOf: meta.dataAsOf,
    source: meta.source,
    isExample: meta.isExample,
  }
}

function domesticRows(units: GlobalUnitPublic[], meta: CatalogMeta): DomesticDurationRow[] {
  const prov = catalogProv(
    meta,
    '示例目录（本地种子）',
    '红榜口径为 FCD 到 COD；另列的开工至首次并网与全球工期同名但分列，不得混读。',
    '月',
  )
  return units.filter((u) => isDomesticUnit(u.country)).map((u) => {
    const red = fcdCod(u)
    const grid = startGrid(u)
    return {
      id: u.id,
      name: u.name,
      model: u.model,
      modelLabel: modelLabel(u),
      reactor: u.reactor,
      status: u.status,
      capacityMw: u.capacityMw,
      startDate: u.startDate,
      fcdDate: u.fcdDate,
      firstGridDate: u.firstGridDate,
      commercialDate: u.commercialDate,
      fcdCodMonths: red.months,
      fcdCodMissingReason: red.reason,
      startGridMonths: grid.months,
      startGridMissingReason: grid.reason,
      planMonths: red.months == null ? null : red.months + 4,
      forecastMonths: u.status === 'operating' ? red.months : null,
      provenance: prov,
    }
  })
}

function redBoard(units: GlobalUnitPublic[], meta: CatalogMeta): DomesticRedRankItem[] {
  const prov = catalogProv(
    meta,
    '示例目录（本地种子）',
    '仅已投入商业运行且同时具备 FCD 与 COD 的机组；按 FCD 到 COD 实际工期从短到长。',
    '月',
  )
  return units.filter((u) => isDomesticUnit(u.country))
    .map((u) => {
      const red = fcdCod(u)
      return {
        id: u.id,
        name: u.name,
        ownerLabel: u.country,
        model: u.model,
        modelLabel: modelLabel(u),
        capacityMw: u.capacityMw,
        status: u.status,
        fcdDate: u.fcdDate,
        codDate: u.commercialDate,
        actualMonths: red.months,
        missingReason: red.reason,
        provenance: prov,
      }
    })
    .filter((x) => x.actualMonths != null && x.status === 'operating' && x.fcdDate && x.codDate)
    .sort((a, b) => (a.actualMonths || 0) - (b.actualMonths || 0))
}

/** 用已发布批次 meta 覆盖机组条目的 provenance，保留条目其余字段与原有来源口径 */
function applyUnitsProvenance(items: unknown, meta: CatalogMeta): unknown {
  if (!Array.isArray(items)) return items
  return items.map((raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
    const entry = raw as Record<string, unknown>
    const old =
      entry.provenance && typeof entry.provenance === 'object' && !Array.isArray(entry.provenance)
        ? (entry.provenance as Partial<DataProvenance>)
        : {}
    const extra: Partial<DataProvenance> = {}
    if (typeof old.referenceUrl === 'string') extra.referenceUrl = old.referenceUrl
    const sourceLabel =
      typeof old.sourceLabel === 'string' && old.sourceLabel
        ? old.sourceLabel
        : '示例目录（本地种子）'
    const 口径 =
      typeof old.口径 === 'string' && old.口径 ? old.口径 : '全球机组目录'
    const unit = typeof old.unit === 'string' && old.unit ? old.unit : '台'
    const provenance = catalogProv(meta, sourceLabel, 口径, unit, extra)
    return { ...entry, provenance }
  })
}

export function catalogRouter(db: SqliteDb) {
  const r = Router()

  r.get('/bootstrap', (req, res) => {
    const user = getUser(req)
    res.json({
      site: {
        name: '核电建设管理智库',
        subtitle: '核电机组工期、投资与关键链协同管控平台',
        dataAsOf: config.dataAsOf,
        snapshotBatch: config.snapshotBatch,
        exampleBanner: '示例数据，非生产数据',
        groupVi: config.groupVi,
        brandNote: '品牌标识预留区 · 待接入',
      },
      nav: [
        { id: 'global', label: '全球核电态势', href: '/units/global' },
        { id: 'plans', label: '核电发展规划', href: '/plans' },
        { id: 'peers', label: '同行动态', href: '/knowledge/peers' },
        { id: 'hualong', label: '项目群进展监控', href: '/projects/hualong' },
        { id: 'schedule', label: '进度计划对标', href: '/projects/schedule-benchmark' },
        { id: 'domestic', label: '三代核电进度对标', href: '/units/domestic' },
        { id: 'reactor', label: '堆型工程量对标', href: '/projects/reactor-benchmark' },
        { id: 'cost', label: '造价偏差分析', href: '/cost' },
        { id: 'reports', label: '行业与对标报告', href: '/reports' },
        { id: 'topics', label: '先进建造技术', href: '/topics' },
        { id: 'experience', label: '经验反馈与实践', href: '/knowledge/experience' },
        { id: 'three-principles', label: '三平三高三优', href: '/methodology/three-principles' },
        { id: 'ccpm', label: '关键链方法 (CCPM)', href: '/ccpm' },
        { id: 'contribute', label: '投稿与审核', href: '/contribute' },
      ],
      user,
      ccpm: {
        configured: Boolean(config.ccpmSystemUrl),
        url: config.ccpmSystemUrl,
        label: '进入关键链项目进度管理系统（本机联调）',
        localNote: '本机联调打开 CCPM360 当前首页。',
        officialConfigured: Boolean(config.ccpmOfficialUrl),
        officialUrl: config.ccpmOfficialUrl,
        officialLabel: config.ccpmOfficialUrl
          ? '进入关键链项目进度管理系统'
          : '集团内网正式地址待接入',
        ssoConfigured: Boolean(config.internalSsoUrl),
        ssoUrl: config.internalSsoUrl,
      },
      prisReference: {
        url: config.prisReferenceUrl,
        note: 'IAEA PRIS Analytics 只作方法参考，非本站样例数据来源',
      },
    })
  })

  r.get('/metrics', (req, res) => {
    const user = getUser(req)
    const unitsDoc = getPublishedCatalog(db, 'units')
    const hualongDoc = getPublishedCatalog(db, 'hualong')
    const units = unitsDoc.items as GlobalUnitPublic[]
    const hualong = hualongDoc.items as HualongProject[]
    const cards = []

    // 首页前三项：demo 档无自定义 units 批次时，只读同源读取地球 data.csv 快照；
    // 已发布自定义批次优先按批次计数；production 档永不混入 CSV 快照。
    const globeStats =
      config.dataProfile === 'demo' &&
      !hasPublishedUnitsBatch(db) &&
      isSeedUnitsMeta(unitsDoc.meta)
        ? getGlobeCsvStats()
        : null

    let totalMetric: number
    let operatingMetric: number
    let constructionMetric: number
    let topProv: ReturnType<typeof catalogProv>
    let totalMeaning: string
    let operatingMeaning: string
    let constructionMeaning: string

    if (globeStats) {
      topProv = {
        sourceLabel: 'IAEA PRIS 快照',
        口径:
          'IAEA PRIS 公开机组快照口径（与首页地球一致）：仅计入开工日期不晚于快照截止日的机组；在运=商运日期≤截止日；国内在建=countryCode=CN 且在建。示例快照，非集团生产纳统。',
        unit: '台',
        updatedAt: globeStats.cutoffDate,
        snapshotBatch: `IAEA-PRIS-${globeStats.cutoffDate}`,
        referenceUrl: config.prisReferenceUrl,
        isExample: true,
      }
      totalMetric = globeStats.total
      operatingMetric = globeStats.operating
      constructionMetric = globeStats.domesticConstruction
      totalMeaning = `首页地球同源快照：global-nuclear-globe/data.csv 截至 ${globeStats.cutoffDate} 共 ${globeStats.rows} 行中，已开工且开工日期不晚于截止日的全部机组（含在运、在建、退役等）；示例快照，非集团生产纳统。`
      operatingMeaning = `快照中状态为在运且商运日期不晚于 ${globeStats.cutoffDate} 的机组台数，与地球页在运口径一致；示例快照。`
      constructionMeaning = `快照中 countryCode=CN 且处于在建状态的机组台数，与地球页中国在建口径一致；示例快照。`
    } else {
      const pub = catalogProv(unitsDoc.meta, '示例汇总', '纳统口径为本地示例目录计数', '台')
      topProv = pub
      totalMetric = units.length
      operatingMetric = units.filter((u) => u.status === 'operating').length
      constructionMetric = units.filter(
        (u) => isDomesticUnit(u.country) && u.status === 'under_construction',
      ).length
      totalMeaning = '本地示例目录中的全部机组台数，不是生产纳统。'
      operatingMeaning = '状态为在运的示例机组台数。'
      constructionMeaning = '示例国内区域中状态为在建的机组台数。'
    }

    cards.push({
      id: 'global_total',
      label: '全球纳入机组',
      value: totalMetric,
      unit: '台',
      provenance: topProv,
      meaning: totalMeaning,
      visibility: '未登录与各示例身份均可见',
    })
    cards.push({
      id: 'global_operating',
      label: '在运机组',
      value: operatingMetric,
      unit: '台',
      provenance: topProv,
      meaning: operatingMeaning,
      visibility: '未登录与各示例身份均可见',
    })
    cards.push({
      id: 'domestic_construction',
      label: '国内在建',
      value: constructionMetric,
      unit: '台',
      provenance: topProv,
      meaning: constructionMeaning,
      visibility: '未登录与各示例身份均可见',
    })

    if (hasPermission(user, 'metrics:hualong')) {
      cards.push({
        id: 'hualong_focus',
        label: '华龙一号重点项目',
        value: hualong.filter((p) => p.group !== 'other').length,
        unit: '项',
        provenance: catalogProv(hualongDoc.meta, '示例华龙目录', '示意项目群计数', '项'),
        requiresPermission: 'metrics:hualong',
        meaning: '华龙一号 1.0 与 2.0 示例项目计数。',
        visibility: '需华龙指标权限',
      })
    }
    if (hasPermission(user, 'metrics:progress_watch')) {
      cards.push({
        id: 'progress_watch',
        label: '进度关注',
        value: hualong.filter((p) => p.attention !== 'normal').length,
        unit: '项',
        provenance: catalogProv(hualongDoc.meta, '示例华龙目录', '关注/预警计数', '项'),
        requiresPermission: 'metrics:progress_watch',
        meaning: '关注等级不是正常的示例项目数。',
        visibility: '需进度关注权限',
      })
    }
    if (hasPermission(user, 'metrics:pending_review')) {
      const pending =
        (
          db
            .prepare(
              `SELECT
                (SELECT COUNT(*) FROM practices WHERE status='pending') +
                (SELECT COUNT(*) FROM news WHERE status='pending') +
                (SELECT COUNT(*) FROM comments WHERE status='pending') AS c`,
            )
            .get() as { c: number }
        ).c ?? 0
      cards.push({
        id: 'pending_review',
        label: '待审核内容',
        value: pending,
        unit: '条',
        provenance: exampleProv('内容工作流', '待审实践/新闻/评论合计', '条'),
        requiresPermission: 'metrics:pending_review',
        meaning: '待审核的实践、新闻与评论合计。游客不返回此项。',
        visibility: '仅内容审核身份',
      })
    }

    res.json({
      metrics: cards,
      exampleBanner: '示例数据，非生产数据',
      snapshotBatch: config.snapshotBatch,
      dataAsOf: config.dataAsOf,
    })
  })

  r.get('/global-units', (_req, res) => {
    const doc = getPublishedCatalog(db, 'units')
    res.json({
      items: applyUnitsProvenance(doc.items, doc.meta),
      legend: {
        statuses: [
          { id: 'operating', label: '在运', color: '#2F8F62', motion: 'soft-ripple' },
          { id: 'under_construction', label: '在建', color: '#2F6FDB', motion: 'moderate' },
          { id: 'built_not_operating', label: '已建成未商运', color: '#3D8FA8', motion: 'none' },
          { id: 'decommissioned', label: '退役', color: '#8A9199', motion: 'static' },
        ],
        reactors: MODEL_LEGEND,
        models: MODEL_LEGEND,
      },
      durationRule:
        '全球建造工期按开工至首次并网；在建机组只显示截至数据日的已持续工期，不进入已完工排名。国内红榜使用 FCD 到 COD，与本口径分开。',
      catalog: catalogBrief('units', doc.meta),
      exampleBanner: '示例数据，非生产数据',
    })
  })

  r.get('/domestic-red', (_req, res) => {
    const doc = getPublishedCatalog(db, 'units')
    const items = redBoard(doc.items as GlobalUnitPublic[], doc.meta)
    res.json({
      series: 'fcd-cod',
      sortDefault: 'shortest',
      nodeRule: 'FCD（浇筑第一罐混凝土）到 COD（投入商业运行）',
      items,
      top: items.slice(0, 5),
      note: '红榜只纳入已投入商业运行的机组，按实际工期从短到长。在建和已建成未商运不进红榜。本口径与全球「开工至首次并网」分开。',
      catalog: catalogBrief('units', doc.meta),
      exampleBanner: '示例数据，非生产数据',
    })
  })

  r.get('/domestic-units', (_req, res) => {
    const doc = getPublishedCatalog(db, 'units')
    const units = doc.items as GlobalUnitPublic[]
    res.json({
      items: domesticRows(units, doc.meta),
      redBoard: redBoard(units, doc.meta),
      columns: {
        fcdCod: 'FCD 到 COD（红榜口径）',
        startGrid: '开工至首次并网（另列，与红榜和全球工期分列）',
        plan: '计划工期（另列）',
        forecast: '预测工期（另列）',
      },
      note: '完整表可另列计划、预测和开工至首次并网。这些列名与红榜的 FCD 到 COD、以及全球的开工至首次并网不是同一列。缺少 FCD 或 COD 的单元格留空并标明原因。',
      catalog: catalogBrief('units', doc.meta),
      exampleBanner: '示例数据，非生产数据',
    })
  })

  r.get('/plans', (_req, res) => {
    const doc = getPublishedCatalog(db, 'plans')
    // 年份、数据日、批次跟随已发布批次 meta；meta 为空时回退配置
    const dataAsOf = doc.meta.dataAsOf || config.dataAsOf
    const snapshotBatch = doc.meta.batch || config.snapshotBatch
    const payload = buildPlansPayload(doc.items, {
      dataAsOf,
      batch: snapshotBatch,
      source: doc.meta.source,
      isExample: doc.meta.isExample,
    })
    res.json({
      ...payload,
      dataAsOf,
      snapshotBatch,
      catalog: catalogBrief('plans', doc.meta),
    })
  })

  r.get('/hualong', (req, res) => {
    const group = String(req.query.group || 'hpr10')
    const doc = getPublishedCatalog(db, 'hualong')
    const items = (doc.items as HualongProject[]).filter((p) => p.group === group)
    res.json({
      group,
      groups: [
        { id: 'hpr10', label: '华龙一号 1.0' },
        { id: 'hpr20', label: '华龙一号 2.0' },
        { id: 'other', label: '其他机组' },
      ],
      items,
      catalog: catalogBrief('hualong', doc.meta),
      exampleBanner: '示例数据，非生产数据',
    })
  })

  r.get('/hualong-summary', (_req, res) => {
    const doc = getPublishedCatalog(db, 'hualong')
    const all = doc.items as HualongProject[]
    const groups = [
      { id: 'hpr10', label: '华龙一号 1.0' },
      { id: 'hpr20', label: '华龙一号 2.0' },
      { id: 'other', label: '其他机组' },
    ]
    res.json({
      items: groups.map((g) => {
        const list = all.filter((p) => p.group === g.id)
        const avg = list.length
          ? Math.round(list.reduce((s, p) => s + p.completionPct, 0) / list.length)
          : 0
        const watch = list.filter((p) => p.attention !== 'normal').length
        return {
          id: g.id,
          label: g.label,
          count: list.length,
          completionPct: avg,
          status: watch ? `${watch} 项需关注` : '正常',
        }
      }),
      catalog: catalogBrief('hualong', doc.meta),
      exampleBanner: '示例数据，非生产数据',
    })
  })

  r.get('/reactor-benchmark', (req, res) => {
    const user = getUser(req)
    const loggedIn = Boolean(user)
    const doc = getPublishedCatalog(db, 'reactor-benchmark')
    const rawItems = Array.isArray(doc.items) ? (doc.items as ReactorBenchmarkItem[]) : []
    // 分级可见：游客请求由后端直接过滤整行内部堆型与仅登录内部可见模块字段
    const projected = projectReactorBenchmarkForViewer(rawItems, loggedIn)
    res.json({
      items: projected.items,
      groups: REACTOR_BENCHMARK_GROUPS,
      viewer: {
        loggedIn,
        role: user?.role ?? null,
      },
      hiddenInternalCount: projected.hiddenInternalCount,
      defaults: {
        baselineId: REACTOR_BENCHMARK_DEFAULT_BASELINE_ID,
        selectedIds: REACTOR_BENCHMARK_DEFAULT_SELECTED_IDS,
      },
      visibilityNotice: loggedIn
        ? '已登录：可查看全部公开与仅登录内部可见的堆型及专业模块'
        : '未登录：仅登录内部可见的堆型与专业模块已由后端直接过滤',
      catalog: catalogBrief('reactor-benchmark', doc.meta),
      exampleBanner: '示例数据，非生产数据',
    })
  })

  r.get('/schedule-benchmark', async (req, res) => {
    const user = getUser(req)
    const loggedIn = Boolean(user)
    const doc = getPublishedCatalog(db, 'schedule-benchmark')
    const rawItems = Array.isArray(doc.items) ? (doc.items as ScheduleBenchmarkItem[]) : []
    // 分级可见：游客请求由后端直接过滤整行内部计划
    const projected = projectScheduleBenchmarkForViewer(rawItems, loggedIn)
    // CCPM360 只读探测：优先官方地址，未配置走本机联调地址；短超时且异常静默，离线自动展示本地快照
    const targetUrl =
      config.ccpmOfficialUrl || config.ccpmSystemUrl || 'http://127.0.0.1:8088/'
    let connected = false
    try {
      connected = await probeCcpm360(targetUrl, 800)
    } catch {
      connected = false
    }
    res.setHeader('Cache-Control', 'no-store')
    res.json({
      items: projected.items,
      groups: SCHEDULE_BENCHMARK_GROUPS,
      stages: SCHEDULE_BENCHMARK_STAGES,
      milestones: SCHEDULE_BENCHMARK_MILESTONES,
      viewer: {
        loggedIn,
        role: user?.role ?? null,
      },
      hiddenInternalCount: projected.hiddenInternalCount,
      defaults: {
        baselineId: SCHEDULE_BENCHMARK_DEFAULT_BASELINE_ID,
        selectedIds: SCHEDULE_BENCHMARK_DEFAULT_SELECTED_IDS,
        minSelected: SCHEDULE_BENCHMARK_MIN_SELECTED,
        maxSelected: SCHEDULE_BENCHMARK_MAX_SELECTED,
      },
      visibilityNotice: loggedIn
        ? '已登录：可查看全部公开与仅登录内部可见的进度计划'
        : '未登录：仅登录内部可见的进度计划已由后端直接过滤',
      ccpm: {
        connected,
        targetUrl,
        configuredOfficial: Boolean(config.ccpmOfficialUrl),
        configuredSystem: Boolean(config.ccpmSystemUrl),
        readonly: true,
        message: connected
          ? '已连接 CCPM360'
          : '未检测到 CCPM360 服务，已自动切换为本地只读快照',
        checkedAt: new Date().toISOString(),
      },
      catalog: catalogBrief('schedule-benchmark', doc.meta),
      exampleBanner: '示例数据，非生产数据',
    })
  })

  r.get('/cost-points', (req, res) => {
    const user = getUser(req)
    if (!user || !hasCostGrant(db, user.id)) {
      res.status(403).json({
        error: '权限不足或未登录（示例鉴权）',
        code: 'FORBIDDEN',
      })
      return
    }
    writeAudit(db, user.id, 'cost_read', {
      at: new Date().toISOString(),
      watermark: user.watermark,
    })
    const doc = getPublishedCatalog(db, 'cost')
    res.json({
      items: getCostPoints(db),
      axes: {
        x: '超期天数 %',
        y: '超造价概算 %',
        formula:
          '超期%=(实际或预测工期−计划工期)/计划工期；超概%=(实际或预测投资−同范围批准概算)/批准概算，须注明概算版本。',
        budgetBasis: '同范围批准概算（示例版本：批概-示意-v1）',
      },
      watermark: user.watermark,
      auditHint: '本次造价数据访问已写入审计日志',
      accessedAt: new Date().toISOString(),
      catalog: catalogBrief('cost', doc.meta),
      exampleBanner: '示例数据，非生产数据',
    })
  })

  r.get('/cost-meta', (req, res) => {
    const allowed = hasCostGrant(db, getUser(req)?.id)
    res.json({
      authorized: allowed,
      message: allowed
        ? '已具备造价授权，明细经投影接口下发'
        : '造价明细仅对造价授权身份投影；内容审核与系统管理默认不能查看造价',
      exampleBanner: '示例数据，非生产数据',
    })
  })

  return r
}
