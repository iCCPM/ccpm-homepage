/**
 * 进度计划对标示例种子（5 份脱敏示例计划，全部标注「示例数据，非生产数据」）。
 * 仅 DATA_PROFILE=demo 时写入；production 档零种子。
 * 通过 seed_meta 标记保证已初始化过的库再次启动时不覆盖后台人工修改。
 */
import type { SqliteDb } from './db.js'
import { config } from '../lib/config.js'
import { SCHEDULE_BENCHMARK_KEY } from '../../shared/schedule-benchmark.js'
import type { ScheduleBenchmarkItem } from '../../shared/schedule-benchmark.js'

const SEED_MARKER_KEY = 'schedule_benchmark_seed_v1'
const SEED_SOURCE = '本地示例种子'

export const SCHEDULE_BENCHMARK_SEED: ScheduleBenchmarkItem[] = [
  {
    id: 'hpr10-58',
    name: '华龙一号 1.0 · 58 个月优化方案',
    groupIds: ['hpr10'],
    version: 'v1.2',
    updatedAt: '2026-11-28',
    totalMonths: 58,
    stages: { civil: 22, install: 25, commission: 11 },
    milestones: { dome: 18, coldTest: 39, hotTest: 46, fuelLoad: 52, cod: 58 },
    criticalWorks: [
      { id: 'w1', name: '筏基与主体土建', stage: 'civil', durationMonths: 13 },
      { id: 'w2', name: '穹顶吊装与内穹顶施工', stage: 'civil', durationMonths: 9 },
      { id: 'w3', name: '主设备安装与就位', stage: 'install', durationMonths: 13 },
      { id: 'w4', name: '主管道焊接与核岛管道安装', stage: 'install', durationMonths: 12 },
      { id: 'w5', name: '冷态功能试验', stage: 'commission', durationMonths: 5 },
      { id: 'w6', name: '热态功能试验与装料并网', stage: 'commission', durationMonths: 6 },
    ],
    visibility: 'public',
    note: '示例优化口径：通过土建模块化预制与安装平行作业压缩 2 个月，非生产数据。',
  },
  {
    id: 'hpr10-60',
    name: '华龙一号 1.0 · 60 个月基准方案',
    groupIds: ['hpr10'],
    version: 'v1.0',
    updatedAt: '2026-10-15',
    totalMonths: 60,
    stages: { civil: 24, install: 25, commission: 11 },
    milestones: { dome: 20, coldTest: 40, hotTest: 48, fuelLoad: 54, cod: 60 },
    criticalWorks: [
      { id: 'w1', name: '筏基与主体土建', stage: 'civil', durationMonths: 14 },
      { id: 'w2', name: '穹顶吊装与内穹顶施工', stage: 'civil', durationMonths: 10 },
      { id: 'w3', name: '主设备安装与就位', stage: 'install', durationMonths: 13 },
      { id: 'w4', name: '主管道焊接与核岛管道安装', stage: 'install', durationMonths: 12 },
      { id: 'w5', name: '冷态功能试验', stage: 'commission', durationMonths: 5 },
      { id: 'w6', name: '热态功能试验与装料并网', stage: 'commission', durationMonths: 6 },
    ],
    visibility: 'public',
    note: '示例基准口径：FCD 至 COD 共 60 个月，作为多计划对标的默认基准。',
  },
  {
    id: 'hpr20-master',
    name: '华龙一号 2.0 母本方案',
    groupIds: ['hpr20', 'master'],
    version: 'v2.0',
    updatedAt: '2026-11-10',
    totalMonths: 56,
    stages: { civil: 22, install: 24, commission: 10 },
    milestones: { dome: 17, coldTest: 37, hotTest: 44, fuelLoad: 50, cod: 56 },
    criticalWorks: [
      { id: 'w1', name: '筏基与主体土建', stage: 'civil', durationMonths: 13 },
      { id: 'w2', name: '穹顶吊装与内穹顶施工', stage: 'civil', durationMonths: 9 },
      { id: 'w3', name: '主设备安装与就位', stage: 'install', durationMonths: 13 },
      { id: 'w4', name: '主管道焊接与核岛管道安装', stage: 'install', durationMonths: 11 },
      { id: 'w5', name: '冷态功能试验', stage: 'commission', durationMonths: 4 },
      { id: 'w6', name: '热态功能试验与装料并网', stage: 'commission', durationMonths: 6 },
    ],
    visibility: 'public',
    note: '示例母本口径：华龙一号 2.0 标准化母本计划，供项目群计划编制对标参考。',
  },
  {
    id: 'ap1000-ref',
    name: 'AP1000 参考方案',
    groupIds: ['ap1000'],
    version: 'v1.0',
    updatedAt: '2026-09-30',
    totalMonths: 62,
    stages: { civil: 26, install: 25, commission: 11 },
    milestones: { dome: 22, coldTest: 42, hotTest: 49, fuelLoad: 56, cod: 62 },
    criticalWorks: [
      { id: 'w1', name: '筏基与主体土建', stage: 'civil', durationMonths: 15 },
      { id: 'w2', name: '穹顶吊装与内穹顶施工', stage: 'civil', durationMonths: 11 },
      { id: 'w3', name: '主设备安装与就位', stage: 'install', durationMonths: 13 },
      { id: 'w4', name: '主管道焊接与核岛管道安装', stage: 'install', durationMonths: 12 },
      { id: 'w5', name: '冷态功能试验', stage: 'commission', durationMonths: 5 },
      { id: 'w6', name: '热态功能试验与装料并网', stage: 'commission', durationMonths: 6 },
    ],
    visibility: 'public',
    note: '示例国际参考口径：AP1000 堆型公开资料整理，仅作对标参考，非生产数据。',
  },
  {
    id: 'reactor-special',
    name: '反应堆厂房专项方案',
    groupIds: ['special'],
    version: 'v1.1',
    updatedAt: '2026-11-20',
    totalMonths: 48,
    stages: { civil: 22, install: 18, commission: 8 },
    milestones: { dome: 16, coldTest: 33, hotTest: 38, fuelLoad: 43, cod: 48 },
    criticalWorks: [
      { id: 'w1', name: '筏基与主体土建', stage: 'civil', durationMonths: 13 },
      { id: 'w2', name: '穹顶吊装与内穹顶施工', stage: 'civil', durationMonths: 9 },
      { id: 'w3', name: '主设备安装与就位', stage: 'install', durationMonths: 10 },
      { id: 'w4', name: '主管道焊接与核岛管道安装', stage: 'install', durationMonths: 8 },
      { id: 'w5', name: '冷态功能试验', stage: 'commission', durationMonths: 4 },
      { id: 'w6', name: '热态功能试验与装料并网', stage: 'commission', durationMonths: 4 },
    ],
    visibility: 'public',
    note: '示例专项口径：反应堆厂房模块化施工与安装深度交叉专项推演。',
  },
]

/**
 * 旧 demo 库平滑升级：若 catalog_docs / catalog_drafts / catalog_batches 均无该目录记录，
 * 则补种 5 条示例数据并写入 seed_meta 标记；已有数据（含人工发布）绝不覆盖。
 */
export function seedScheduleBenchmarkIfNeeded(db: SqliteDb) {
  if (config.dataProfile !== 'demo') return
  const marker = db
    .prepare('SELECT value FROM seed_meta WHERE key = ?')
    .get(SEED_MARKER_KEY) as { value?: string } | undefined
  if (marker) return

  const tx = db.transaction(() => {
    const again = db
      .prepare('SELECT value FROM seed_meta WHERE key = ?')
      .get(SEED_MARKER_KEY) as { value?: string } | undefined
    if (again) return

    const hasDoc = db
      .prepare('SELECT key FROM catalog_docs WHERE key = ?')
      .get(SCHEDULE_BENCHMARK_KEY) as { key?: string } | undefined
    const hasDraft = db
      .prepare('SELECT key FROM catalog_drafts WHERE key = ?')
      .get(SCHEDULE_BENCHMARK_KEY) as { key?: string } | undefined
    const hasBatch = db
      .prepare('SELECT id FROM catalog_batches WHERE key = ? LIMIT 1')
      .get(SCHEDULE_BENCHMARK_KEY) as { id?: string } | undefined

    if (!hasDoc && !hasDraft && !hasBatch) {
      db.prepare(
        `INSERT INTO catalog_docs (key, payload, is_example, updated_at, updated_by, source, data_as_of, batch)
         VALUES (?, ?, 1, ?, 'seed', ?, ?, ?)
         ON CONFLICT(key) DO NOTHING`,
      ).run(
        SCHEDULE_BENCHMARK_KEY,
        JSON.stringify(SCHEDULE_BENCHMARK_SEED),
        new Date().toISOString(),
        SEED_SOURCE,
        config.dataAsOf,
        config.snapshotBatch,
      )
    }

    db.prepare('INSERT OR REPLACE INTO seed_meta (key, value, updated_at) VALUES (?, ?, ?)').run(
      SEED_MARKER_KEY,
      JSON.stringify({ seeded: SCHEDULE_BENCHMARK_SEED.length, profile: 'demo' }),
      new Date().toISOString(),
    )
  })
  tx()
}
