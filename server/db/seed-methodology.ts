/**
 * 三平三高三优示例种子（仅 DATA_PROFILE=demo 写入；production 零种子零文件零 marker）。
 * 5 组门禁准备成熟度评估成果（每门禁 1 组），每组 1 份 PDF 制度示例 + 1 份真实 2-Sheet .xlsx 计算表；
 * 预置正 3 公开、反 4（3 公开 + 1 内部）案例。全部为脱敏示例数据，非生产数据。
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import * as XLSX from 'xlsx'
import type { SqliteDb } from './db.js'
import { config } from '../lib/config.js'
import { buildMinimalPdf } from './seed-reports.js'
import { methodologyFilesDir } from '../lib/methodology.js'
import {
  METHODOLOGY_DEFAULT_DIMENSIONS,
  THREE_PRINCIPLES_KEY,
} from '../../shared/three-principles.js'
import type {
  MethodologyAchievement,
  MethodologyCase,
  MethodologyFileFormat,
  MethodologyFileKind,
  MethodologyPayload,
} from '../../shared/three-principles.js'

const SEED_MARKER_KEY = 'methodology_seed_v1'
const SEED_BATCH = 'METH-SEED-01'
const SEED_SOURCE = 'seed'

type MetricPair = [label: string, value: string, unit?: string]

interface DimCalcRow {
  dimId: string
  weight: number
  score: number
}

interface GateSeed {
  slug: string
  gate: MethodologyAchievement['gate']
  code: string
  gateLabel: string
  title: string
  version: string
  year: number
  dims: DimCalcRow[]
  summary: string
  points: string[]
  metrics: MetricPair[]
  pdfTitle: string
  pdfNumber: string
  pdfLines: string[]
}

const DIM_NAME = new Map(METHODOLOGY_DEFAULT_DIMENSIONS.map((d) => [d.id, d.name]))

const FIXED_YEAR = 2026
const SEED_NOW = new Date().toISOString()

const GATE_SEEDS: GateSeed[] = [
  {
    slug: 'fcd',
    gate: 'fcd',
    code: '01',
    gateLabel: 'FCD 开工',
    title: 'FCD 前准备成熟度评估成果（示例）',
    version: 'V2.1',
    year: FIXED_YEAR - 1,
    dims: [
      { dimId: 'high_quality_start', weight: 0.4, score: 4.2 },
      { dimId: 'balance', weight: 0.3, score: 4.0 },
      { dimId: 'comprehensive_excellence', weight: 0.3, score: 3.8 },
    ],
    summary:
      '面向 FCD 开工门禁的设计、采购、许可与施工准备成熟度评估，采用“评估制度文档 + 成熟度计算表”双件套，开工前完成自评、复核与短板销项。',
    points: [
      '设计施工图与采购包齐套率复核',
      '核安全许可与开工报告前置检查',
      '施工总平面、临建与大型机械就位核验',
      '人员资质与先决条件清单闭环',
    ],
    metrics: [
      ['评估维度', '3 大维度'],
      ['加权成熟度', '4.02', '/5'],
      ['必备证据', '12 项'],
    ],
    pdfTitle: 'FCD Readiness Maturity Assessment Policy (Sample)',
    pdfNumber: 'METH-FCD-POLICY-V2.1',
    pdfLines: [
      'CCPM Think Tank - Methodology Sample (NOT PRODUCTION DATA)',
      'Title: FCD Readiness Maturity Assessment Policy (Sample)',
      'Document No.: METH-FCD-POLICY / Version V2.1 / Year 2025',
      'Applicable gate: 01 FCD (First Concrete Date)',
      '',
      '1. Purpose: define the readiness maturity assessment rules before FCD.',
      '2. Scope: design, procurement, permits, site layout and key resources.',
      '3. Method: score 3 dimensions from 0 to 5 with total weight 1.00;',
      '   a weighted score of 4.0 or above is required before gate release.',
      '4. Evidence: checklists, readiness review minutes, action closure log.',
      '5. Disclaimer: sample data for offline demo only; not production data.',
    ],
  },
  {
    slug: 'installation',
    gate: 'installation',
    code: '02',
    gateLabel: '核岛安装',
    title: '核岛安装准备成熟度评估成果（示例）',
    version: 'V1.4',
    year: FIXED_YEAR - 1,
    dims: [
      { dimId: 'high_quality_build', weight: 0.4, score: 4.1 },
      { dimId: 'smooth', weight: 0.35, score: 3.9 },
      { dimId: 'system_excellence', weight: 0.25, score: 3.8 },
    ],
    summary:
      '面向核岛安装开工的土建移交、先决条件、施工组织与关键链准备成熟度评估，突出接口平顺与过程一次做对。',
    points: [
      '土建向安装移交条件核验',
      '先决条件清单与首件样板引路',
      '关键链计划与缓冲设置复核',
      '焊工、起重等关键资源到位评估',
    ],
    metrics: [
      ['评估维度', '3 大维度'],
      ['加权成熟度', '3.96', '/5'],
      ['必查接口', '18 项'],
    ],
    pdfTitle: 'Nuclear Island Installation Readiness Maturity Policy (Sample)',
    pdfNumber: 'METH-INSTALL-POLICY-V1.4',
    pdfLines: [
      'CCPM Think Tank - Methodology Sample (NOT PRODUCTION DATA)',
      'Title: Nuclear Island Installation Readiness Policy (Sample)',
      'Document No.: METH-INSTALL-POLICY / Version V1.4 / Year 2025',
      'Applicable gate: 02 Nuclear Island Installation',
      '',
      '1. Purpose: assess civil-to-installation handover and readiness.',
      '2. Scope: handover conditions, mock-up, key resources and CCPM plan.',
      '3. Method: score 3 dimensions from 0 to 5 with total weight 1.00.',
      '4. Evidence: handover checklist, first-piece mock-up report, buffer log.',
      '5. Disclaimer: sample data for offline demo only; not production data.',
    ],
  },
  {
    slug: 'cold',
    gate: 'cold_test',
    code: '03',
    gateLabel: '冷试',
    title: '冷试准备成熟度评估成果（示例）',
    version: 'V1.2',
    year: FIXED_YEAR,
    dims: [
      { dimId: 'high_quality_build', weight: 0.35, score: 4.2 },
      { dimId: 'stable', weight: 0.35, score: 4.0 },
      { dimId: 'comprehensive_excellence', weight: 0.3, score: 3.9 },
    ],
    summary:
      '围绕一回路水压试验（冷试）前系统完工、风险管控与综合保障条件开展成熟度评估，确保冷试一次成功。',
    points: [
      '系统完工与试验边界隔离确认',
      '冷试程序与试验规程审查',
      '安全质量风险清单闭环',
      '应急与后勤保障条件核验',
    ],
    metrics: [
      ['评估维度', '3 大维度'],
      ['加权成熟度', '4.04', '/5'],
      ['关键系统', '9 个'],
    ],
    pdfTitle: 'Cold Functional Test Readiness Maturity Policy (Sample)',
    pdfNumber: 'METH-COLD-POLICY-V1.2',
    pdfLines: [
      'CCPM Think Tank - Methodology Sample (NOT PRODUCTION DATA)',
      'Title: Cold Functional Test Readiness Policy (Sample)',
      'Document No.: METH-COLD-POLICY / Version V1.2 / Year 2026',
      'Applicable gate: 03 Cold Functional Test',
      '',
      '1. Purpose: verify readiness before the cold hydrostatic test.',
      '2. Scope: system completion, test procedures, risk and logistics.',
      '3. Method: score 3 dimensions from 0 to 5 with total weight 1.00.',
      '4. Evidence: system boundary list, risk closure log, drill record.',
      '5. Disclaimer: sample data for offline demo only; not production data.',
    ],
  },
  {
    slug: 'hot',
    gate: 'hot_test',
    code: '04',
    gateLabel: '热试',
    title: '热试准备成熟度评估成果（示例）',
    version: 'V1.1',
    year: FIXED_YEAR,
    dims: [
      { dimId: 'high_quality_operate', weight: 0.4, score: 4.0 },
      { dimId: 'stable', weight: 0.3, score: 4.1 },
      { dimId: 'system_excellence', weight: 0.3, score: 3.9 },
    ],
    summary:
      '围绕热态功能试验前系统可用、人员就位与经验反馈闭环开展成熟度评估，保障热试节点平稳推进。',
    points: [
      '热试相关系统与设备可用性确认',
      '调试人员授权与规程演练',
      '经验反馈与遗留问题闭环',
      '核安全与工业安全联合检查',
    ],
    metrics: [
      ['评估维度', '3 大维度'],
      ['加权成熟度', '4.00', '/5'],
      ['试验规程', '126 份'],
    ],
    pdfTitle: 'Hot Functional Test Readiness Maturity Policy (Sample)',
    pdfNumber: 'METH-HOT-POLICY-V1.1',
    pdfLines: [
      'CCPM Think Tank - Methodology Sample (NOT PRODUCTION DATA)',
      'Title: Hot Functional Test Readiness Policy (Sample)',
      'Document No.: METH-HOT-POLICY / Version V1.1 / Year 2026',
      'Applicable gate: 04 Hot Functional Test',
      '',
      '1. Purpose: assess readiness before hot functional test.',
      '2. Scope: system availability, authorized staff, feedback closure.',
      '3. Method: score 3 dimensions from 0 to 5 with total weight 1.00.',
      '4. Evidence: test procedure list, training record, joint checklist.',
      '5. Disclaimer: sample data for offline demo only; not production data.',
    ],
  },
  {
    slug: 'fuel',
    gate: 'fuel_load',
    code: '05',
    gateLabel: '装料',
    title: '装料前准备成熟度评估成果（示例）',
    version: 'V1.0',
    year: FIXED_YEAR,
    dims: [
      { dimId: 'high_quality_operate', weight: 0.4, score: 4.3 },
      { dimId: 'overall_excellence', weight: 0.3, score: 4.0 },
      { dimId: 'system_excellence', weight: 0.3, score: 4.1 },
    ],
    summary:
      '围绕首次装料前许可证、系统移交、燃料操作与整体投产条件开展成熟度评估，衔接商运目标与整体创优。',
    points: [
      '首次装料许可与审评问题闭环',
      '装料相关系统与燃料操作条件确认',
      '尾项清单与商运计划衔接',
      '整体投产创优指标基线复核',
    ],
    metrics: [
      ['评估维度', '3 大维度'],
      ['加权成熟度', '4.15', '/5'],
      ['尾项清单', '待闭环 ≤ 20 项'],
    ],
    pdfTitle: 'Fuel Load Readiness Maturity Policy (Sample)',
    pdfNumber: 'METH-FUEL-POLICY-V1.0',
    pdfLines: [
      'CCPM Think Tank - Methodology Sample (NOT PRODUCTION DATA)',
      'Title: Fuel Load Readiness Maturity Policy (Sample)',
      'Document No.: METH-FUEL-POLICY / Version V1.0 / Year 2026',
      'Applicable gate: 05 Fuel Load',
      '',
      '1. Purpose: assess readiness before first fuel load and commissioning.',
      '2. Scope: license closure, fuel handling, punch list and commercial date.',
      '3. Method: score 3 dimensions from 0 to 5 with total weight 1.00.',
      '4. Evidence: license closure sheet, punch list, commissioning baseline.',
      '5. Disclaimer: sample data for offline demo only; not production data.',
    ],
  },
]

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0$/, '')
}

function buildSeedXlsx(seed: GateSeed): Buffer {
  const calcRows: Array<Array<string | number>> = [
    ['评估维度', '维度编号', '权重', '自评得分(0-5)', '加权得分', '证据编号'],
  ]
  let totalWeight = 0
  let totalWeighted = 0
  seed.dims.forEach((row, index) => {
    const name = DIM_NAME.get(row.dimId) || row.dimId
    const weighted = Math.round(row.weight * row.score * 100) / 100
    totalWeight += row.weight
    totalWeighted += weighted
    calcRows.push([
      name,
      row.dimId,
      row.weight,
      row.score,
      weighted,
      `证据-${String(index + 1).padStart(2, '0')}`,
    ])
  })
  calcRows.push([
    '合计',
    '—',
    Math.round(totalWeight * 100) / 100,
    '',
    Math.round(totalWeighted * 100) / 100,
    '示例加权成熟度（目标 ≥ 4.00）',
  ])

  const noteRows: Array<Array<string | number>> = [
    ['项目', '内容'],
    ['成果名称', seed.title],
    ['适用门禁', `${seed.code} ${seed.gateLabel}`],
    ['版本 / 年份', `${seed.version} / ${seed.year}`],
    ['评估口径', '示例口径：每维度 0–5 分，权重合计 1.00；仅作演示，非生产数据。'],
    [
      '使用说明',
      '在「成熟度计算表」填写自评得分并复核证据编号，加权得分达到 4.0 视为准备成熟。',
    ],
  ]

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(noteRows), '评估说明')
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(calcRows), '成熟度计算表')
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}

interface SeedFileBuild {
  id: string
  storageName: string
  originalName: string
  format: MethodologyFileFormat
  kind: MethodologyFileKind
  mime: string
  size: number
  buffer: Buffer
}

/** 生成 10 个示例文件（5 份 PDF + 5 份 .xlsx），全部在本地内存构建，不发起任何网络请求 */
export function buildMethodologySeedFiles(): SeedFileBuild[] {
  const out: SeedFileBuild[] = []
  for (const seed of GATE_SEEDS) {
    const pdfId = `mfile-${seed.slug}-policy`
    const pdfName = `${seed.gateLabel}准备成熟度评估管理办法（示例）.pdf`
    const pdfBuffer = buildMinimalPdf(seed.pdfLines)
    out.push({
      id: pdfId,
      storageName: `seed-${pdfId}.pdf`,
      originalName: pdfName,
      format: 'PDF',
      kind: 'policy',
      mime: 'application/pdf',
      size: pdfBuffer.length,
      buffer: pdfBuffer,
    })

    const calcId = `mfile-${seed.slug}-calc`
    const calcName = `${seed.gateLabel}准备成熟度计算表（示例）.xlsx`
    const calcBuffer = buildSeedXlsx(seed)
    out.push({
      id: calcId,
      storageName: `seed-${calcId}.xlsx`,
      originalName: calcName,
      format: 'XLSX',
      kind: 'calc',
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      size: calcBuffer.length,
      buffer: calcBuffer,
    })
  }
  return out
}

export function buildMethodologySeedPayload(): MethodologyPayload {
  const achievements: MethodologyAchievement[] = GATE_SEEDS.map((seed) => ({
    id: `meth-${seed.slug}-maturity`,
    title: seed.title,
    gate: seed.gate,
    dimensionIds: seed.dims.map((d) => d.dimId),
    versionLabel: seed.version,
    publishYear: seed.year,
    summary: seed.summary,
    points: seed.points,
    metrics: seed.metrics.map(([label, value, unit]) => ({
      label,
      value,
      ...(unit ? { unit } : {}),
    })),
    fileIds: [`mfile-${seed.slug}-policy`, `mfile-${seed.slug}-calc`],
    visibility: 'public',
  }))

  const cases: MethodologyCase[] = [
    {
      id: 'case-pos-fcd-readiness',
      type: 'positive',
      title: 'FCD 前 12 个月启动准备成熟度联评',
      dimensionIds: ['high_quality_start', 'balance'],
      visibility: 'public',
      projectLabel: '示例华龙一号项目 A（脱敏）',
      summary:
        '以门禁成熟度评估为抓手，提前 12 个月识别设计、采购与施工准备短板，实现高质量开工。',
      approach:
        '成立开工准备专班，按九维架构建立准备事项清单，每月开展成熟度自评；对低于目标值的维度挂牌督办，设计、采购、施工协同前移。',
      outcomes: [
        { label: 'FCD 前问题闭环率', value: '100%' },
        { label: '准备成熟度', value: '4.2', unit: '/5' },
        { label: '开工后连续施工', value: '≥ 6 个月' },
      ],
      metrics: [],
      linkLabel: '查看门禁准备成熟度评估',
      linkHref: '/methodology/three-principles#sec-gates',
      violatedRule: '',
      consequenceChain: [],
      consequence: '',
      prevention: [],
    },
    {
      id: 'case-pos-install-chain',
      type: 'positive',
      title: '关键链 + 先决条件清单推动安装连续施工',
      dimensionIds: ['high_quality_build', 'smooth', 'system_excellence'],
      visibility: 'public',
      projectLabel: '示例核岛安装项目 B（脱敏）',
      summary:
        '以关键链计划统筹土建移交与安装先决条件，首件样板引路减少返工，安装进度平稳受控。',
      approach:
        '建立土建—安装移交清单与首件样板制度；将关键链缓冲消耗纳入周例会预警，非关键工作不得挤占关键链资源；焊口一次合格率纳入班组绩效。',
      outcomes: [
        { label: '安装关键链缓冲消耗', value: '< 25%' },
        { label: '焊口一次合格率', value: '98.6%' },
        { label: '月度计划完成率', value: '≥ 95%' },
      ],
      metrics: [],
      linkLabel: '查看关键链方法',
      linkHref: '/ccpm',
      violatedRule: '',
      consequenceChain: [],
      consequence: '',
      prevention: [],
    },
    {
      id: 'case-pos-cost-excellent',
      type: 'positive',
      title: '造价四象限双优区驱动的综合创优实践',
      dimensionIds: ['comprehensive_excellence', 'overall_excellence'],
      visibility: 'public',
      projectLabel: '示例整体创优机组 C（脱敏）',
      summary:
        '通过概算执行与进度偏差联动监控，把造价与进度控制在双优区，支撑机组整体创优。',
      approach:
        '按月更新造价四象限与进度工期红榜数据，对进入“进度滞后、投资超概”区间的风险项提前纠偏；建立变更签证月度清零机制，把创优指标分解到专业。',
      outcomes: [
        { label: '概算执行偏差', value: '-1.2%' },
        { label: '进度偏差', value: '提前 12 天' },
        { label: '变更闭环时长', value: '≤ 15 天' },
      ],
      metrics: [],
      linkLabel: '查看造价四象限',
      linkHref: '/cost',
      violatedRule: '',
      consequenceChain: [],
      consequence: '',
      prevention: [],
    },
    {
      id: 'case-neg-design-lag',
      type: 'negative',
      title: '施工图与采购包滞后导致开工后等待',
      dimensionIds: ['smooth', 'high_quality_start'],
      visibility: 'public',
      projectLabel: '示例项目 D（脱敏）',
      summary:
        '开工前关键路径施工图与长周期设备采购包未齐套，开工后关键线路频繁等待，前期准备不足反噬连续施工。',
      approach: '',
      outcomes: [],
      metrics: [],
      linkLabel: '查看门禁准备成熟度评估',
      linkHref: '/methodology/three-principles#sec-gates',
      violatedRule:
        '违背“FCD 前关键路径施工图与采购包齐套”的高质量开工要求，未完成准备成熟度评估即推动开工。',
      consequenceChain: [
        '施工图与采购包滞后',
        '现场无连续作业面',
        '关键链缓冲快速消耗',
        '开工后进度与成本双承压',
      ],
      consequence:
        '开工后 6 个月内关键线路多次停工待图，月度计划完成率降至 70% 以下，并引发额外赶工费用。',
      prevention: [
        'FCD 前 12 个月启动准备成熟度评估并锁定关键路径清单',
        '对长周期设备与施工图实行清单化销项',
        '未达成熟度目标值不得放行开工门禁',
      ],
    },
    {
      id: 'case-neg-interface',
      type: 'negative',
      title: '土建—安装移交拖延导致工序拥堵',
      dimensionIds: ['smooth', 'balance'],
      visibility: 'public',
      projectLabel: '示例项目 E（脱敏）',
      summary:
        '土建向安装移交条件长期未闭环，作业面相互占用，关键链缓冲被非关键工作挤占，现场出现窝工与赶工并存。',
      approach: '',
      outcomes: [],
      metrics: [],
      linkLabel: '查看关键链方法',
      linkHref: '/ccpm',
      violatedRule:
        '违背“接口与工序顺畅、资源与作业面均衡”的平顺施工要求，移交清单未闭环即安排后续工序。',
      consequenceChain: [
        '移交条件未闭环',
        '安装作业面不足',
        '非关键工作挤占关键链资源',
        '窝工与赶工并存',
      ],
      consequence:
        '安装高峰期有效作业面不足，关键链缓冲消耗超过 60%，月度产值波动明显。',
      prevention: [
        '建立土建—安装移交条件清单并逐项签认',
        '关键链缓冲消耗设置红黄绿三级预警',
        '周滚动计划优先保障关键链作业面',
      ],
    },
    {
      id: 'case-neg-quality',
      type: 'negative',
      title: '首件样板缺失造成批量返工',
      dimensionIds: ['stable', 'high_quality_build'],
      visibility: 'public',
      projectLabel: '示例项目 F（脱敏）',
      summary:
        '未执行首件样板与工艺评定先行，同类质量问题在多个区域重复出现，造成批量返工并影响安全质量稳定。',
      approach: '',
      outcomes: [],
      metrics: [],
      linkLabel: '查看先进建造技术专题',
      linkHref: '/topics',
      violatedRule: '违背“首件样板与工艺评定先行、过程一次做对”的高质量建设要求。',
      consequenceChain: [
        '未做首件样板',
        '工艺参数未验证',
        '同类缺陷重复出现',
        '批量返工与工期损失',
      ],
      consequence:
        '3 个区域出现同类缺陷，返工工时增加并触发质量事件复盘，安装节点整体后移。',
      prevention: [
        '关键工序严格执行首件样板与工艺评定',
        '质量趋势看板按周复盘同类缺陷',
        '未通过样板验收不得大面积展开',
      ],
    },
    {
      id: 'case-neg-internal-commercial',
      type: 'negative',
      title: '尾项拖期侵蚀商运窗口（内部警示）',
      dimensionIds: ['overall_excellence', 'comprehensive_excellence'],
      visibility: 'internal',
      projectLabel: '示例项目 G（内部脱敏）',
      summary:
        '调试尾项与遗留问题长期未清零，装料后仍有多项尾项遗留，挤占商运前验证窗口，整体创优目标落空。',
      approach: '',
      outcomes: [],
      metrics: [],
      linkLabel: '查看国内商运红榜',
      linkHref: '/units/domestic',
      violatedRule:
        '违背“尾项清零与商运节点按计划实现”的高质量投产及整体创优要求。',
      consequenceChain: [
        '尾项清单长期挂账',
        '商运前验证窗口被压缩',
        '装料后遗留问题暴露',
        '商运节点后移',
      ],
      consequence:
        '尾项闭环率长期低于 85%，商运前专项验证被迫压缩，整体工期与投产指标偏离创优基线。',
      prevention: [
        '装料前建立尾项清零责任矩阵并逐项销号',
        '对影响商运的尾项实行提级管控',
        '把尾项闭环率纳入投产门禁成熟度评估',
      ],
    },
  ]

  return {
    dimensions: METHODOLOGY_DEFAULT_DIMENSIONS.map((d) => ({ ...d, points: [...d.points] })),
    achievements,
    cases,
  }
}

/**
 * demo 模式幂等种子：
 * - 仅当 seed_meta 无 methodology_seed_v1 标记时执行；
 * - 若 methodology_docs 无 key=three-principles 记录：写入 10 个示例文件（盘 + 表）、5 组成果、7 条案例与 1 条种子批次；
 * - 若已有已发布文档：绝不覆盖，仅补写标记（旧库升级/人工数据优先）。
 */
export function seedMethodologyIfNeeded(db: SqliteDb) {
  if (config.dataProfile !== 'demo') return
  const marker = db
    .prepare('SELECT value FROM seed_meta WHERE key = ?')
    .get(SEED_MARKER_KEY) as { value?: string } | undefined
  if (marker) return

  const files = buildMethodologySeedFiles()
  const payload = buildMethodologySeedPayload()

  const tx = db.transaction(() => {
    const again = db
      .prepare('SELECT value FROM seed_meta WHERE key = ?')
      .get(SEED_MARKER_KEY) as { value?: string } | undefined
    if (again) return

    const hasDoc = db
      .prepare('SELECT key FROM methodology_docs WHERE key = ?')
      .get(THREE_PRINCIPLES_KEY) as { key?: string } | undefined

    if (!hasDoc) {
      const dir = methodologyFilesDir()
      fs.mkdirSync(dir, { recursive: true })
      const insertFile = db.prepare(
        `INSERT INTO methodology_files (id, storage_name, original_name, format, kind, mime, size, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`,
      )
      for (const file of files) {
        fs.writeFileSync(path.join(dir, file.storageName), file.buffer)
        insertFile.run(
          file.id,
          file.storageName,
          file.originalName,
          file.format,
          file.kind,
          file.mime,
          file.size,
          SEED_SOURCE,
          SEED_NOW,
        )
      }
      db.prepare(
        `INSERT INTO methodology_docs (key, payload, batch, updated_at, updated_by)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(key) DO NOTHING`,
      ).run(THREE_PRINCIPLES_KEY, JSON.stringify(payload), SEED_BATCH, SEED_NOW, SEED_SOURCE)

      const hasBatch = db
        .prepare(`SELECT id FROM methodology_batches WHERE key = ? AND batch = ? LIMIT 1`)
        .get(THREE_PRINCIPLES_KEY, SEED_BATCH) as { id?: string } | undefined
      if (!hasBatch) {
        db.prepare(
          `INSERT INTO methodology_batches (id, key, batch, payload, action, note, at, by)
           VALUES (?, ?, ?, ?, 'publish', ?, ?, ?)`,
        ).run(
          randomUUID(),
          THREE_PRINCIPLES_KEY,
          SEED_BATCH,
          JSON.stringify(payload),
          '示例种子初始化（5 组成果 + 7 条正反案例）',
          SEED_NOW,
          SEED_SOURCE,
        )
      }
    }

    db.prepare('INSERT OR REPLACE INTO seed_meta (key, value, updated_at) VALUES (?, ?, ?)').run(
      SEED_MARKER_KEY,
      JSON.stringify({
        seeded: hasDoc ? 0 : payload.achievements.length,
        files: hasDoc ? 0 : files.length,
        cases: hasDoc ? 0 : payload.cases.length,
        profile: 'demo',
      }),
      new Date().toISOString(),
    )
  })
  tx()
}
