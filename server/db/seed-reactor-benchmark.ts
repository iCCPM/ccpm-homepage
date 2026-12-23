/**
 * 堆型工程量对标示例种子（8 种典型三代堆型脱敏示例数据）。
 * 仅 DATA_PROFILE=demo 时写入；production 档零种子。
 * 通过 seed_meta 标记保证已初始化过的库再次启动时不覆盖后台人工修改。
 */
import type { SqliteDb } from './db.js'
import { config } from '../lib/config.js'
import { REACTOR_BENCHMARK_KEY } from '../../shared/reactor-benchmark.js'
import type { ReactorBenchmarkItem } from '../../shared/reactor-benchmark.js'

const SEED_MARKER_KEY = 'reactor_benchmark_seed_v1'
const SEED_SOURCE = '本地示例种子'

const COMMON_BASIS =
  '示例口径：按单台机组核岛范围统计，土建为核岛结构工程量，安装含核岛工艺与设备，调试为验证试验项；仅作对标演示，非生产数据。'

export const REACTOR_BENCHMARK_SEED: ReactorBenchmarkItem[] = [
  {
    id: 'epr',
    name: 'EPR',
    visibility: 'public',
    moduleVisibility: {},
    ratedPowerMw: 1750,
    containmentType: '双层安全壳',
    containmentDiameterM: 46.8,
    containmentHeightM: 63,
    nuclearIslandConcreteM3: 265000,
    nuclearIslandRebarT: 42000,
    nuclearIslandRooms: 860,
    mainPumpCount: 4,
    nuclearIslandInstallPoints: 132000,
    nuclearIslandWeldJoints: 52000,
    hydroTestCount: 9,
    commissionTestCount: 420,
    remark: '四环路大型堆型示例，双层安全壳直径与高度均为示例值。',
    basisNote: `示例口径：单台 EPR 核岛范围，含双层安全壳与四台主泵配置；${COMMON_BASIS}`,
  },
  {
    id: 'cap1400',
    name: 'CAP1400',
    visibility: 'public',
    moduleVisibility: {},
    ratedPowerMw: 1500,
    containmentType: '双层安全壳',
    containmentDiameterM: 43,
    containmentHeightM: 59,
    nuclearIslandConcreteM3: 238000,
    nuclearIslandRebarT: 37500,
    nuclearIslandRooms: null,
    mainPumpCount: 4,
    nuclearIslandInstallPoints: 118000,
    nuclearIslandWeldJoints: 46500,
    hydroTestCount: 8,
    commissionTestCount: 380,
    remark: '示例数据中核岛房间数暂缺，前台按「待补」展示，不以 0 代替。',
    basisNote: `示例口径：单台 CAP1400 核岛范围，房间数待补；${COMMON_BASIS}`,
  },
  {
    id: 'ap1000',
    name: 'AP1000',
    visibility: 'public',
    moduleVisibility: {},
    ratedPowerMw: 1250,
    containmentType: '钢制安全壳（单层钢壳）',
    containmentDiameterM: 39.6,
    containmentHeightM: 65.6,
    nuclearIslandConcreteM3: 152000,
    nuclearIslandRebarT: 24000,
    nuclearIslandRooms: 620,
    mainPumpCount: 4,
    nuclearIslandInstallPoints: 86000,
    nuclearIslandWeldJoints: 32000,
    hydroTestCount: 7,
    commissionTestCount: 300,
    remark: '钢制安全壳单层钢壳示例，混凝土与钢筋量相对较低但高度较高。',
    basisNote: `示例口径：单台 AP1000 核岛范围，安全壳为钢制安全壳（单层钢壳）；${COMMON_BASIS}`,
  },
  {
    id: 'cn-hpr10',
    name: '中核华龙一号 1.0',
    visibility: 'public',
    moduleVisibility: {},
    ratedPowerMw: 1200,
    containmentType: '双层安全壳',
    containmentDiameterM: 41,
    containmentHeightM: 58,
    nuclearIslandConcreteM3: 215000,
    nuclearIslandRebarT: 33500,
    nuclearIslandRooms: 720,
    mainPumpCount: 3,
    nuclearIslandInstallPoints: 105000,
    nuclearIslandWeldJoints: 41000,
    hydroTestCount: 8,
    commissionTestCount: 350,
    remark: '中核华龙一号 1.0 示例，三台主泵配置。',
    basisNote: `示例口径：单台华龙一号 1.0（中核）核岛范围，三台主泵；${COMMON_BASIS}`,
  },
  {
    id: 'cgn-hpr10',
    name: '中广核华龙一号 1.0',
    visibility: 'public',
    moduleVisibility: {},
    ratedPowerMw: 1180,
    containmentType: '双层安全壳',
    containmentDiameterM: 41.2,
    containmentHeightM: 57.5,
    nuclearIslandConcreteM3: 208000,
    nuclearIslandRebarT: 32500,
    nuclearIslandRooms: 700,
    mainPumpCount: 3,
    nuclearIslandInstallPoints: 101000,
    nuclearIslandWeldJoints: 39500,
    hydroTestCount: 8,
    commissionTestCount: 340,
    remark: '默认基准堆型示例，其余已选堆型自动计算相对本行的增减百分比。',
    basisNote: `示例口径：单台华龙一号 1.0（中广核）核岛范围，三台主泵；${COMMON_BASIS}`,
  },
  {
    id: 'cn-hpr15',
    name: '中核华龙一号 1.5',
    visibility: 'public',
    moduleVisibility: { install: true },
    ratedPowerMw: 1250,
    containmentType: '双层安全壳',
    containmentDiameterM: 41.5,
    containmentHeightM: 58.5,
    nuclearIslandConcreteM3: 219000,
    nuclearIslandRebarT: 34200,
    nuclearIslandRooms: 735,
    mainPumpCount: 3,
    nuclearIslandInstallPoints: 108000,
    nuclearIslandWeldJoints: 42000,
    hydroTestCount: 8,
    commissionTestCount: 360,
    remark: '安装模块标记为「仅登录内部可见」示例，游客接口由后端直接过滤安装工程量。',
    basisNote: `示例口径：单台华龙一号 1.5（中核）核岛范围；安装模块仅登录内部可见；${COMMON_BASIS}`,
  },
  {
    id: 'cn-hpr20',
    name: '中核华龙一号 2.0',
    visibility: 'public',
    moduleVisibility: {},
    ratedPowerMw: 1300,
    containmentType: '双层安全壳',
    containmentDiameterM: 42,
    containmentHeightM: 59,
    nuclearIslandConcreteM3: 224000,
    nuclearIslandRebarT: 35000,
    nuclearIslandRooms: 750,
    mainPumpCount: 2,
    nuclearIslandInstallPoints: 112000,
    nuclearIslandWeldJoints: 43500,
    hydroTestCount: 8,
    commissionTestCount: null,
    remark: '调试试验数暂缺，前台按「待补」展示；主泵为两台配置示例。',
    basisNote: `示例口径：单台华龙一号 2.0（中核）核岛范围，调试试验数待补；${COMMON_BASIS}`,
  },
  {
    id: 'cgn-hpr20',
    name: '中广核华龙一号 2.0',
    visibility: 'public',
    moduleVisibility: { commission: true },
    ratedPowerMw: 1350,
    containmentType: '双层安全壳',
    containmentDiameterM: 42.5,
    containmentHeightM: 60,
    nuclearIslandConcreteM3: 230000,
    nuclearIslandRebarT: 36000,
    nuclearIslandRooms: 770,
    mainPumpCount: 4,
    nuclearIslandInstallPoints: 116000,
    nuclearIslandWeldJoints: 45000,
    hydroTestCount: 9,
    commissionTestCount: 390,
    remark: '调试模块标记为「仅登录内部可见」示例，游客接口由后端直接过滤调试工程量。',
    basisNote: `示例口径：单台华龙一号 2.0（中广核）核岛范围；调试模块仅登录内部可见；${COMMON_BASIS}`,
  },
]

/**
 * 旧 demo 库平滑升级：若 catalog_docs / catalog_drafts / catalog_batches 均无该目录记录，
 * 则补种 8 条示例数据并写入 seed_meta 标记；已有数据（含人工发布）绝不覆盖。
 */
export function seedReactorBenchmarkIfNeeded(db: SqliteDb) {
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
      .get(REACTOR_BENCHMARK_KEY) as { key?: string } | undefined
    const hasDraft = db
      .prepare('SELECT key FROM catalog_drafts WHERE key = ?')
      .get(REACTOR_BENCHMARK_KEY) as { key?: string } | undefined
    const hasBatch = db
      .prepare('SELECT id FROM catalog_batches WHERE key = ? LIMIT 1')
      .get(REACTOR_BENCHMARK_KEY) as { id?: string } | undefined

    if (!hasDoc && !hasDraft && !hasBatch) {
      db.prepare(
        `INSERT INTO catalog_docs (key, payload, is_example, updated_at, updated_by, source, data_as_of, batch)
         VALUES (?, ?, 1, ?, 'seed', ?, ?, ?)
         ON CONFLICT(key) DO NOTHING`,
      ).run(
        REACTOR_BENCHMARK_KEY,
        JSON.stringify(REACTOR_BENCHMARK_SEED),
        new Date().toISOString(),
        SEED_SOURCE,
        config.dataAsOf,
        config.snapshotBatch,
      )
    }

    db.prepare('INSERT OR REPLACE INTO seed_meta (key, value, updated_at) VALUES (?, ?, ?)').run(
      SEED_MARKER_KEY,
      JSON.stringify({ seeded: REACTOR_BENCHMARK_SEED.length, profile: 'demo' }),
      new Date().toISOString(),
    )
  })
  tx()
}
