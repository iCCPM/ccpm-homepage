import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { SqliteDb } from './db.js'
import { config } from '../lib/config.js'
import type { ReportBenchmarkItem, ReportCategory, ReportVisibility } from '../../shared/types.js'

const SEED_MARKER_KEY = 'industry_reports_seed_v1'

function pdfEscape(text: string) {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

/**
 * 纯本地生成的最小合法 PDF（单页、Helvetica 纯 ASCII 文本）。
 * 不依赖任何外部字体、图片或网络服务，供示例报告离线预览与下载使用。
 */
export function buildMinimalPdf(lines: string[]): Buffer {
  const safeLines = lines.length > 0 ? lines : ['Sample Report']
  const streamLines = safeLines.map((line) => `(${pdfEscape(line)}) Tj T*`).join('\n')
  const stream = `BT\n/F1 13 Tf\n56 770 Td\n22 TL\n${streamLines}\nET\n`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = [0]
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, 'utf8'))
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`
  })
  const xrefOffset = Buffer.byteLength(pdf, 'utf8')
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  return Buffer.from(pdf, 'utf8')
}

interface SeedReport {
  id: string
  title: string
  category: ReportCategory
  org: string
  publishYear: number
  pageCount: number
  visibility: ReportVisibility
  summary: string
  highlights: string[]
  benchmarkItems: ReportBenchmarkItem[]
  body: string
  publishedAt: string
  originalName: string
  pdfLines: string[]
}

const SEED_REPORTS: SeedReport[] = [
  {
    id: 'report-global-trend-example',
    title: '全球核电发展趋势报告（示例）',
    category: 'global_trend',
    org: '国际机构（示例）',
    publishYear: 2026,
    pageCount: 42,
    visibility: 'public',
    summary:
      '基于脱敏示例口径，梳理全球核电关注度、技术路线与供应链趋势。全部数值均为演示用相对指数，不代表任何真实统计。',
    highlights: [
      '示例判断：全球核电关注度回升，但本报告不引用真实装机数字，仅以示例相对指数描述趋势方向。',
      '示例判断：三代大型压水堆仍是新增建设主力，小堆、延寿与燃料循环多元化并行发展。',
      '示例判断：关键设备交付节拍、熟练焊工与调试资源是影响项目按期推进的共性变量。',
    ],
    benchmarkItems: [
      {
        label: '示例相对规模指数（2025 基线=100）',
        unit: '示例指数',
        seriesA: { name: '示例基线 2025', value: 100 },
        seriesB: { name: '示例展望 2030', value: 118 },
        note: '示例数据，非真实统计',
      },
      {
        label: '示例供应链交付压力指数（越低越优）',
        unit: '示例指数',
        seriesA: { name: '示例基线 2025', value: 100 },
        seriesB: { name: '示例展望 2030', value: 106 },
        note: '示例数据，非真实统计',
      },
    ],
    body: `【示例数据，非生产数据】
本报告为核电建设管理智库「行业报告」板块的脱敏演示文稿，全部文字、指数与结论均为虚构示例，不对应任何真实机构、机组、项目或统计口径。

一、全球核电发展趋势（示例）
1. 政策关注度与长期目标：示例情景中，多国延续对低碳基荷电源的关注；本报告不引用任何真实装机数字，仅以示例相对指数描述趋势方向。
2. 技术路线：三代大型压水堆仍是示例新增建设的主力，小堆、延寿与燃料循环多元化作为补充方向并行推进。
3. 供应链与人才：示例判断显示，关键设备交付节拍、熟练焊工与调试资源是影响项目按期推进的共性变量。

二、对建设管理的启示（示例）
1. 以模块化与开顶法等成熟工法压缩关键路径，但须以可施工性和质量验证为前提。
2. 建立跨项目共性问题清单，将经验反馈前置到设计冻结与采购策划阶段。
3. 对国际项目保持汇率、许可与本地化供应链等风险的情景化预案。

三、示例对标指标说明
本报告中的对标数值均为「示例相对指数」，仅用于演示图表展示方式，不代表任何真实绩效评价。`,
    publishedAt: '2026-12-15T09:00:00.000Z',
    originalName: '全球核电发展趋势报告（示例）.pdf',
    pdfLines: [
      'ThinkTank Industry Report - Desensitized Demo',
      'SAMPLE DATA - NOT PRODUCTION DATA',
      '',
      'Title: Global Nuclear Power Trends Report (Sample)',
      'Category: Global Nuclear Power Trends',
      'Organization: International Agency (Sample)',
      'Publish Year: 2026 | Format: PDF | Visibility: Public',
      '',
      'All figures and conclusions are fictional demo indices.',
      'They do not represent any real organization, project or statistic.',
      'For offline intranet demonstration only.',
    ],
  },
  {
    id: 'report-domestic-gen3-example',
    title: '中国三代核电前景分析（示例）',
    category: 'domestic_gen3',
    org: '行业协会（示例）',
    publishYear: 2026,
    pageCount: 38,
    visibility: 'internal',
    summary:
      '以脱敏示例视角梳理国内三代核电建设节奏、技术路线与产业链协同要点。全部内容为演示数据，非生产数据。',
    highlights: [
      '示例判断：国内三代核电进入批量化建设阶段，标准化设计与模块化施工是缩短工期的关键。',
      '示例判断：项目经济性对融资成本、利用小时与运维效率更为敏感，需在前期策划阶段统筹。',
      '示例判断：产业链协同与关键岗位人才储备，是批量化建设下最需提前布局的保障条件。',
    ],
    benchmarkItems: [
      {
        label: '示例批量化建设成熟度指数',
        unit: '示例指数',
        seriesA: { name: '示例起步阶段', value: 100 },
        seriesB: { name: '示例批量化阶段', value: 114 },
        note: '示例数据，非真实统计',
      },
      {
        label: '示例单机组综合工期指数（越低越优）',
        unit: '示例指数',
        seriesA: { name: '示例起步阶段', value: 100 },
        seriesB: { name: '示例批量化阶段', value: 94 },
        note: '示例数据，非真实统计',
      },
    ],
    body: `【示例数据，非生产数据】
本报告为中国三代核电前景分析的脱敏演示版本，所有文字、指数与结论均为虚构示例，不代表任何真实预测或统计。

一、国内三代核电发展前景（示例）
1. 建设节奏：示例情景显示，三代核电项目保持连续建设节奏，批量化、标准化程度逐步提升。
2. 技术路线：以大型压水堆为主，持续优化安全系统、数字化仪控与建造工法。
3. 产业链协同：主设备制造、关键材料与施工资源的均衡配置，是批量化建设的基础。

二、经济性与管理关注点（示例）
1. 融资成本、利用小时与运维效率共同影响全生命周期经济性，本报告不给出任何真实财务数字。
2. 建议在设计冻结前完成可施工性审查，减少后期变更对关键路径的冲击。
3. 建立跨项目经验反馈闭环，将调试与运行阶段的问题前置到建设阶段预防。

三、内部阅读提示（示例）
本报告为内部可见示例，登录用户可在线阅读、预览与下载；所有内容均标注「示例数据，非生产数据」。`,
    publishedAt: '2026-12-14T09:00:00.000Z',
    originalName: '中国三代核电前景分析（示例）.pdf',
    pdfLines: [
      'ThinkTank Industry Report - Desensitized Demo',
      'SAMPLE DATA - NOT PRODUCTION DATA',
      '',
      'Title: China Gen-III Nuclear Prospects (Sample)',
      'Category: Domestic Gen-III Prospects',
      'Organization: Industry Association (Sample)',
      'Publish Year: 2026 | Format: PDF | Visibility: Internal',
      '',
      'All figures and conclusions are fictional demo indices.',
      'Login is required to read this internal sample report.',
      'For offline intranet demonstration only.',
    ],
  },
  {
    id: 'report-hualong-intl-benchmark-example',
    title: '华龙一号与国际三代堆型关键建造指标对标（示例）',
    category: 'reactor_benchmark',
    org: '集团内部研究团队（示例）',
    publishYear: 2026,
    pageCount: 48,
    visibility: 'internal',
    summary:
      '围绕关键建造指标开展脱敏示例对标，所有数值均为示例相对指数，仅用于演示对标方法与图示，非真实评价。',
    highlights: [
      '示例对标：华龙一号标准型在主管道焊接质量与模块化预制方面具备可复用的标准化经验。',
      '示例对标：国际三代堆型在项目治理与调试资源统筹方面提供了可借鉴的情景化做法。',
      '示例对标：建造指标应结合安全质量约束综合解读，本报告全部指数均为演示数据。',
    ],
    benchmarkItems: [
      {
        label: '主管道焊接一次合格率相对指数',
        unit: '示例指数',
        seriesA: { name: '示例：华龙一号标准型', value: 100 },
        seriesB: { name: '示例：国际三代堆型', value: 99.2 },
        note: '示例数据，非真实统计',
      },
      {
        label: '单机组建设周期相对指数（越低越优）',
        unit: '示例指数',
        seriesA: { name: '示例：华龙一号标准型', value: 100 },
        seriesB: { name: '示例：国际三代堆型', value: 103 },
        note: '示例数据，非真实统计',
      },
      {
        label: '模块化预制率相对指数',
        unit: '示例指数',
        seriesA: { name: '示例：华龙一号标准型', value: 100 },
        seriesB: { name: '示例：国际三代堆型', value: 96 },
        note: '示例数据，非真实统计',
      },
    ],
    body: `【示例数据，非生产数据】
本报告为华龙一号与国际三代堆型关键建造指标对标的脱敏示例，全部指标均为虚构的「示例相对指数」，不构成对任何真实堆型或项目的评价。

一、对标范围与口径（示例）
1. 质量指标：以一次合格率相对指数演示质量稳定性对比方法。
2. 进度指标：以单机组建设周期相对指数演示进度对比方法，数值越低表示示例表现越优。
3. 建造方式：以模块化预制率相对指数演示建造方式差异。

二、对标结论摘要（示例）
1. 华龙一号标准型在示例中展现出较好的标准化复制能力，主管道焊接与模块化预制经验可在内部项目间复用。
2. 国际三代堆型在示例中体现出项目治理与调试资源统筹的参考价值，可结合国内项目实际吸收。
3. 指标解读必须坚持安全质量优先，不能脱离具体厂址、许可与供应链条件简单比较。

三、使用边界（示例）
本报告为内部可见示例，所有内容均为演示数据；任何对外引用均须重新核对来源并履行审批程序。`,
    publishedAt: '2026-12-13T09:00:00.000Z',
    originalName: '华龙一号与国际三代堆型关键建造指标对标（示例）.pdf',
    pdfLines: [
      'ThinkTank Industry Report - Desensitized Demo',
      'SAMPLE DATA - NOT PRODUCTION DATA',
      '',
      'Title: Hualong One vs International Gen-III Benchmark (Sample)',
      'Category: Reactor & Construction Benchmark',
      'Organization: Group Internal Research Team (Sample)',
      'Publish Year: 2026 | Format: PDF | Visibility: Internal',
      '',
      'All benchmark values are fictional demo indices.',
      'No real project or reactor performance is evaluated.',
      'For offline intranet demonstration only.',
    ],
  },
  {
    id: 'report-hualong-cn-benchmark-example',
    title: '华龙一号标准型施工对标报告（中核 VS 中广核·示例）',
    category: 'reactor_benchmark',
    org: '集团内部研究团队（示例）',
    publishYear: 2026,
    pageCount: 56,
    visibility: 'restricted',
    summary:
      '受限示例报告：以脱敏示例指数对比华龙一号标准型两种施工组织路径，全部内容为演示数据，阅读与下载叠加实名水印。',
    highlights: [
      '受限示例：两种施工组织路径在穹顶吊装与主管道焊接等关键节点上的相对工期指数存在差异。',
      '受限示例：标准化施工组织与前置化资源保障，是示例中影响综合工期表现的主要因素。',
      '受限示例：本报告仅用于演示受限报告的权限拦截、实名水印与审计留痕，全部数据均为虚构。',
    ],
    benchmarkItems: [
      {
        label: '穹顶吊装相对工期指数（越低越优）',
        unit: '示例指数',
        seriesA: { name: '示例路径 A（中核·示例）', value: 100 },
        seriesB: { name: '示例路径 B（中广核·示例）', value: 104 },
        note: '示例数据，非真实统计',
      },
      {
        label: '主管道焊接一次合格率相对指数',
        unit: '示例指数',
        seriesA: { name: '示例路径 A（中核·示例）', value: 100 },
        seriesB: { name: '示例路径 B（中广核·示例）', value: 101.5 },
        note: '示例数据，非真实统计',
      },
      {
        label: '单机组建设综合工期指数（越低越优）',
        unit: '示例指数',
        seriesA: { name: '示例路径 A（中核·示例）', value: 100 },
        seriesB: { name: '示例路径 B（中广核·示例）', value: 102 },
        note: '示例数据，非真实统计',
      },
    ],
    body: `【示例数据，非生产数据｜受限示例报告】
本报告为受限行业报告的脱敏演示文稿，全部文字、指数与结论均为虚构示例，不对应任何真实集团、项目或机组。仅具备受限报告阅读权限的演示身份可阅读、预览与下载，且全程叠加实名水印并写入审计日志。

一、对标背景与口径（示例）
1. 以华龙一号标准型为示例对象，比较两种施工组织路径在关键节点上的相对表现。
2. 所有数值均为「示例相对指数」，基准路径设为 100，不代表任何真实绩效或排名。
3. 工期类指数越低表示示例表现越优，质量类指数越高表示示例表现越优。

二、对标结论摘要（示例）
1. 穹顶吊装：示例路径 A 相对工期指数为 100，示例路径 B 为 104，提示吊装前置条件与大型吊装资源协调的重要性。
2. 主管道焊接：示例路径 A 相对质量指数为 100，示例路径 B 为 101.5，提示自动焊工艺与人员资格管理的复用价值。
3. 综合工期：示例路径 A 综合工期指数为 100，示例路径 B 为 102，差异主要来自施工组织衔接与资源保障节奏。

三、管理建议（示例）
1. 将关键节点前置条件清单化，在计划阶段锁定土建移交、设备到货与吊装窗口。
2. 对主管道焊接等关键路径工序，固化工艺评定、人员资格与过程留痕要求。
3. 任何真实项目对标均须另行履行数据脱敏与审批程序，本报告不可作为决策依据。

四、受控阅读说明（示例）
本报告为受限可见示例，游客、普通用户、投稿人及系统管理身份均被严格拦截；授权阅读、预览与下载均写入审计日志并返回实名水印。`,
    publishedAt: '2026-12-12T09:00:00.000Z',
    originalName: '华龙一号标准型施工对标报告（中核VS中广核·示例）.pdf',
    pdfLines: [
      'ThinkTank Industry Report - Desensitized Demo',
      'SAMPLE DATA - NOT PRODUCTION DATA',
      '',
      'Title: Hualong One Standard Construction Benchmark (Sample)',
      'Category: Reactor & Construction Benchmark',
      'Organization: Group Internal Research Team (Sample)',
      'Publish Year: 2026 | Format: PDF | Visibility: Restricted',
      '',
      'RESTRICTED DEMO: authorized demo identities only.',
      'Reading, preview and download are watermarked and audited.',
      'All figures are fictional demo indices.',
    ],
  },
]

/**
 * 行业报告示例种子（仅 DATA_PROFILE=demo，一次性幂等初始化）。
 * 通过 seed_meta 标记保证已初始化过的库再次启动时不覆盖后台人工修改；
 * production 档严格零种子、不写入任何文件。
 */
export function seedReportsIfNeeded(db: SqliteDb) {
  if (config.dataProfile !== 'demo') return
  const marker = db
    .prepare('SELECT value FROM seed_meta WHERE key = ?')
    .get(SEED_MARKER_KEY) as { value?: string } | undefined
  if (marker) return

  const reportsDir = path.join(path.dirname(config.dbPath), 'report-files')
  fs.mkdirSync(reportsDir, { recursive: true })

  const tx = db.transaction(() => {
    const again = db
      .prepare('SELECT value FROM seed_meta WHERE key = ?')
      .get(SEED_MARKER_KEY) as { value?: string } | undefined
    if (again) return

    for (const report of SEED_REPORTS) {
      const existing = db
        .prepare('SELECT id FROM industry_reports WHERE id = ?')
        .get(report.id) as { id?: string } | undefined
      if (existing) continue

      const pdf = buildMinimalPdf(report.pdfLines)
      const storageName = `${randomUUID()}.pdf`
      fs.writeFileSync(path.join(reportsDir, storageName), pdf)
      const now = report.publishedAt
      db.prepare(
        `INSERT OR IGNORE INTO industry_reports (
          id, title, category, org, publish_year, page_count, file_format, visibility,
          summary, highlights_json, benchmark_json, body,
          file_storage_name, file_original_name, file_mime, file_size,
          status, reject_reason, is_example, created_by, created_at, updated_at, published_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'PDF', ?, ?, ?, ?, ?, ?, ?, 'application/pdf', ?, 'published', NULL, 1, 'seed', ?, ?, ?)`,
      ).run(
        report.id,
        report.title,
        report.category,
        report.org,
        report.publishYear,
        report.pageCount,
        report.visibility,
        report.summary,
        JSON.stringify(report.highlights),
        JSON.stringify(report.benchmarkItems),
        report.body,
        storageName,
        report.originalName,
        pdf.length,
        now,
        now,
        now,
      )
    }

    const nowIso = new Date().toISOString()
    db.prepare(
      'INSERT OR REPLACE INTO seed_meta (key, value, updated_at) VALUES (?, ?, ?)',
    ).run(SEED_MARKER_KEY, JSON.stringify({ seeded: SEED_REPORTS.length, profile: 'demo' }), nowIso)
  })
  tx()
}
