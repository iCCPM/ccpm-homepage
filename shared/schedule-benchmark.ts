/**
 * 进度计划对标 —— 前后端共享契约、分组/阶段/里程碑元数据与 Excel 列定义（无任何外部依赖，离线可用）。
 * 注意：本文件同时被 Vite 前端与 tsx 服务端引用，禁止在此发起网络请求或引入 Node/DOM 专有 API。
 */

export type ScheduleBenchmarkVisibility = 'public' | 'internal'

export type ScheduleBenchmarkGroupId = 'hpr10' | 'hpr20' | 'master' | 'ap1000' | 'special'

export type ScheduleBenchmarkStageKey = 'civil' | 'install' | 'commission'

export type ScheduleBenchmarkMilestoneKey = 'dome' | 'coldTest' | 'hotTest' | 'fuelLoad' | 'cod'

export interface ScheduleBenchmarkCriticalWork {
  id: string
  name: string
  stage: ScheduleBenchmarkStageKey
  durationMonths: number
}

export interface ScheduleBenchmarkStages {
  civil: number
  install: number
  commission: number
}

export interface ScheduleBenchmarkMilestones {
  dome: number
  coldTest: number
  hotTest: number
  fuelLoad: number
  cod: number
}

export interface ScheduleBenchmarkItem {
  id: string
  name: string
  groupIds: ScheduleBenchmarkGroupId[]
  version: string
  updatedAt: string
  totalMonths: number
  stages: ScheduleBenchmarkStages
  milestones: ScheduleBenchmarkMilestones
  criticalWorks: ScheduleBenchmarkCriticalWork[]
  visibility: ScheduleBenchmarkVisibility
  note: string
}

export const SCHEDULE_BENCHMARK_KEY = 'schedule-benchmark'

export const SCHEDULE_BENCHMARK_GROUP_IDS: ScheduleBenchmarkGroupId[] = [
  'hpr10',
  'hpr20',
  'master',
  'ap1000',
  'special',
]

export const SCHEDULE_BENCHMARK_GROUPS: ReadonlyArray<{
  id: ScheduleBenchmarkGroupId
  label: string
  shortLabel: string
}> = [
  { id: 'hpr10', label: '华龙一号 1.0', shortLabel: '华龙 1.0' },
  { id: 'hpr20', label: '华龙一号 2.0', shortLabel: '华龙 2.0' },
  { id: 'master', label: '母本计划', shortLabel: '母本计划' },
  { id: 'ap1000', label: 'AP1000 / 国际参考计划', shortLabel: 'AP1000/国际参考' },
  { id: 'special', label: '专项方案', shortLabel: '专项方案' },
]

export const SCHEDULE_BENCHMARK_STAGE_IDS: ScheduleBenchmarkStageKey[] = [
  'civil',
  'install',
  'commission',
]

export const SCHEDULE_BENCHMARK_STAGES: ReadonlyArray<{
  id: ScheduleBenchmarkStageKey
  label: string
  shortLabel: string
  color: string
}> = [
  { id: 'civil', label: '土建', shortLabel: '土建', color: '#1f5fbf' },
  { id: 'install', label: '安装', shortLabel: '安装', color: '#0b2545' },
  { id: 'commission', label: '调试', shortLabel: '调试', color: '#1f7a4d' },
]

export const SCHEDULE_BENCHMARK_MILESTONE_IDS: ScheduleBenchmarkMilestoneKey[] = [
  'dome',
  'coldTest',
  'hotTest',
  'fuelLoad',
  'cod',
]

export const SCHEDULE_BENCHMARK_MILESTONES: ReadonlyArray<{
  id: ScheduleBenchmarkMilestoneKey
  label: string
  shortLabel: string
}> = [
  { id: 'dome', label: '穹顶吊装', shortLabel: '穹顶' },
  { id: 'coldTest', label: '冷试', shortLabel: '冷试' },
  { id: 'hotTest', label: '热试', shortLabel: '热试' },
  { id: 'fuelLoad', label: '装料', shortLabel: '装料' },
  { id: 'cod', label: 'COD', shortLabel: 'COD' },
]

export type ScheduleBenchmarkColumnKey =
  | 'id'
  | 'name'
  | 'visibility'
  | 'groupIds'
  | 'version'
  | 'updatedAt'
  | 'totalMonths'
  | 'civil'
  | 'install'
  | 'commission'
  | 'dome'
  | 'coldTest'
  | 'hotTest'
  | 'fuelLoad'
  | 'cod'
  | 'criticalWorks'
  | 'note'

export type ScheduleBenchmarkColumnKind =
  | 'id'
  | 'text'
  | 'select'
  | 'groups'
  | 'date'
  | 'number'
  | 'works'
  | 'longtext'

export interface ScheduleBenchmarkColumnDef {
  key: ScheduleBenchmarkColumnKey
  csvHeader: string
  label: string
  unit: string
  group: 'meta' | 'stages' | 'milestones' | 'critical'
  kind: ScheduleBenchmarkColumnKind
  required: string
  description: string
}

/**
 * 列顺序即 Excel / CSV 模板与导出表头顺序（中文表头带单位）。
 * 导入时严格按此表头集合校验，任何缺列、错列或多余列都会被拦截。
 */
export const SCHEDULE_BENCHMARK_COLUMN_DEFS: ScheduleBenchmarkColumnDef[] = [
  {
    key: 'id',
    csvHeader: '计划编号',
    label: '计划编号',
    unit: '—',
    group: 'meta',
    kind: 'id',
    required: '必填',
    description: '字母、数字、短横线或下划线组成的唯一编号（1–64 位，字母或数字开头），导入时按编号匹配更新或新增。',
  },
  {
    key: 'name',
    csvHeader: '计划名称',
    label: '计划名称',
    unit: '—',
    group: 'meta',
    kind: 'text',
    required: '必填',
    description: '计划显示名称（≤100 字），例如：华龙一号 1.0 · 60 个月基准方案。',
  },
  {
    key: 'visibility',
    csvHeader: '可见级别（公开/内部）',
    label: '可见级别',
    unit: '—',
    group: 'meta',
    kind: 'select',
    required: '选填，默认公开',
    description: '填写「公开」或「内部」；「内部」表示整条计划仅登录内部可见，游客接口由后端直接过滤。',
  },
  {
    key: 'groupIds',
    csvHeader: '计划分组（多个用 | 分隔）',
    label: '计划分组',
    unit: '—',
    group: 'meta',
    kind: 'groups',
    required: '必填，至少 1 个',
    description:
      '多个分组用「|」分隔，可选值：华龙一号 1.0、华龙一号 2.0、母本计划、AP1000 / 国际参考计划、专项方案（也可填写英文 ID：hpr10/hpr20/master/ap1000/special）。',
  },
  {
    key: 'version',
    csvHeader: '版本',
    label: '版本',
    unit: '—',
    group: 'meta',
    kind: 'text',
    required: '必填（≤30 字）',
    description: '计划版本号，例如 v1.0、v1.2。',
  },
  {
    key: 'updatedAt',
    csvHeader: '更新时间（YYYY-MM-DD）',
    label: '更新时间',
    unit: '—',
    group: 'meta',
    kind: 'date',
    required: '必填',
    description: '计划更新时间，必须为 YYYY-MM-DD 格式的有效日期，例如 2026-11-28。',
  },
  {
    key: 'totalMonths',
    csvHeader: '总工期（月）',
    label: '总工期',
    unit: '月',
    group: 'stages',
    kind: 'number',
    required: '必填，大于 0',
    description: 'FCD 到 COD 总工期（月），必须等于土建 + 安装 + 调试，且等于 COD 里程碑（FCD+月）。',
  },
  {
    key: 'civil',
    csvHeader: '土建阶段（月）',
    label: '土建阶段',
    unit: '月',
    group: 'stages',
    kind: 'number',
    required: '必填，大于 0',
    description: '土建阶段耗时（月），须等于该阶段关键路径工作耗时之和。',
  },
  {
    key: 'install',
    csvHeader: '安装阶段（月）',
    label: '安装阶段',
    unit: '月',
    group: 'stages',
    kind: 'number',
    required: '必填，大于 0',
    description: '安装阶段耗时（月），须等于该阶段关键路径工作耗时之和。',
  },
  {
    key: 'commission',
    csvHeader: '调试阶段（月）',
    label: '调试阶段',
    unit: '月',
    group: 'stages',
    kind: 'number',
    required: '必填，大于 0',
    description: '调试阶段耗时（月），须等于该阶段关键路径工作耗时之和。',
  },
  {
    key: 'dome',
    csvHeader: '穹顶吊装（FCD+月）',
    label: '穹顶吊装里程碑',
    unit: 'FCD+月',
    group: 'milestones',
    kind: 'number',
    required: '必填，大于 0',
    description: '穹顶吊装里程碑相对 FCD 的月数（FCD+X 月）。',
  },
  {
    key: 'coldTest',
    csvHeader: '冷试（FCD+月）',
    label: '冷试里程碑',
    unit: 'FCD+月',
    group: 'milestones',
    kind: 'number',
    required: '必填，大于 0',
    description: '冷试里程碑相对 FCD 的月数（FCD+X 月）。',
  },
  {
    key: 'hotTest',
    csvHeader: '热试（FCD+月）',
    label: '热试里程碑',
    unit: 'FCD+月',
    group: 'milestones',
    kind: 'number',
    required: '必填，大于 0',
    description: '热试里程碑相对 FCD 的月数（FCD+X 月）。',
  },
  {
    key: 'fuelLoad',
    csvHeader: '装料（FCD+月）',
    label: '装料里程碑',
    unit: 'FCD+月',
    group: 'milestones',
    kind: 'number',
    required: '必填，大于 0',
    description: '首次装料里程碑相对 FCD 的月数（FCD+X 月）。',
  },
  {
    key: 'cod',
    csvHeader: 'COD（FCD+月）',
    label: 'COD 里程碑',
    unit: 'FCD+月',
    group: 'milestones',
    kind: 'number',
    required: '必填，大于 0',
    description: '投入商业运行里程碑相对 FCD 的月数（FCD+X 月），必须等于总工期，且 5 个里程碑严格递增。',
  },
  {
    key: 'criticalWorks',
    csvHeader: '关键路径工作（名称@阶段@时长;...）',
    label: '关键路径工作',
    unit: '项',
    group: 'critical',
    kind: 'works',
    required: '必填，每个阶段至少 1 项',
    description:
      '多条工作用「;」分隔，每条格式为「名称@阶段@时长（月）」，阶段填 土建/安装/调试；例如：筏基与主体土建@土建@13;穹顶吊装与内穹顶施工@土建@9。各阶段工作耗时之和须等于对应阶段时长。',
  },
  {
    key: 'note',
    csvHeader: '备注',
    label: '备注',
    unit: '—',
    group: 'meta',
    kind: 'longtext',
    required: '选填（≤300 字）',
    description: '计划口径、优化措施或适用条件说明。',
  },
]

export const SCHEDULE_BENCHMARK_HEADERS: string[] = SCHEDULE_BENCHMARK_COLUMN_DEFS.map(
  (col) => col.csvHeader,
)

export const SCHEDULE_BENCHMARK_VISIBILITY_LABEL: Record<ScheduleBenchmarkVisibility, string> = {
  public: '公开',
  internal: '内部',
}

export const SCHEDULE_BENCHMARK_GROUP_TOKENS: Record<string, ScheduleBenchmarkGroupId> = {
  '华龙一号1.0': 'hpr10',
  '华龙一号 1.0': 'hpr10',
  '华龙1.0': 'hpr10',
  '华龙 1.0': 'hpr10',
  '华龙一号2.0': 'hpr20',
  '华龙一号 2.0': 'hpr20',
  '华龙2.0': 'hpr20',
  '华龙 2.0': 'hpr20',
  '母本计划': 'master',
  '母本': 'master',
  'ap1000/国际参考计划': 'ap1000',
  'ap1000 / 国际参考计划': 'ap1000',
  'ap1000': 'ap1000',
  '国际参考计划': 'ap1000',
  '国际参考': 'ap1000',
  '专项方案': 'special',
  '专项': 'special',
  'hpr10': 'hpr10',
  'hpr20': 'hpr20',
  'master': 'master',
  'special': 'special',
}

export const SCHEDULE_BENCHMARK_STAGE_TOKENS: Record<string, ScheduleBenchmarkStageKey> = {
  土建: 'civil',
  civil: 'civil',
  安装: 'install',
  install: 'install',
  调试: 'commission',
  commission: 'commission',
}

export const SCHEDULE_BENCHMARK_MAX_ITEMS = 200
export const SCHEDULE_BENCHMARK_IMPORT_MAX_FILE_BYTES = 1_000_000
export const SCHEDULE_BENCHMARK_DEFAULT_BASELINE_ID = 'hpr10-60'
export const SCHEDULE_BENCHMARK_DEFAULT_SELECTED_IDS = ['hpr10-60', 'hpr10-58', 'hpr20-master']
export const SCHEDULE_BENCHMARK_MIN_SELECTED = 2
export const SCHEDULE_BENCHMARK_MAX_SELECTED = 4

export function isScheduleBenchmarkGroupId(value: unknown): value is ScheduleBenchmarkGroupId {
  return (
    value === 'hpr10' ||
    value === 'hpr20' ||
    value === 'master' ||
    value === 'ap1000' ||
    value === 'special'
  )
}

export function isScheduleBenchmarkStageKey(value: unknown): value is ScheduleBenchmarkStageKey {
  return value === 'civil' || value === 'install' || value === 'commission'
}

export function scheduleVisibilityLabel(value: unknown): string {
  return value === 'internal' ? '内部' : '公开'
}

export function scheduleGroupLabel(id: ScheduleBenchmarkGroupId): string {
  return SCHEDULE_BENCHMARK_GROUPS.find((g) => g.id === id)?.label ?? id
}

export function scheduleStageLabel(id: ScheduleBenchmarkStageKey): string {
  return SCHEDULE_BENCHMARK_STAGES.find((s) => s.id === id)?.label ?? id
}

export function scheduleMilestoneLabel(id: ScheduleBenchmarkMilestoneKey): string {
  return SCHEDULE_BENCHMARK_MILESTONES.find((m) => m.id === id)?.label ?? id
}

/** 解析分组文本（「|」/「；」/「、」分隔；英文 ID 不区分大小写）；返回非法词列表 */
export function parseScheduleGroupText(input: string): {
  groups: ScheduleBenchmarkGroupId[]
  invalid: string[]
} {
  const groups: ScheduleBenchmarkGroupId[] = []
  const invalid: string[] = []
  const text = String(input || '').trim()
  if (!text) return { groups, invalid }
  const pushToken = (rawToken: string) => {
    const token = rawToken.trim()
    if (!token) return
    const key = token.toLowerCase()
    const id = SCHEDULE_BENCHMARK_GROUP_TOKENS[token] || SCHEDULE_BENCHMARK_GROUP_TOKENS[key]
    if (id) {
      if (!groups.includes(id)) groups.push(id)
    } else {
      invalid.push(token)
    }
  }
  const tokens = text
    .split(/[|｜;；,，、]+/)
    .map((t) => t.trim())
    .filter(Boolean)
  for (const token of tokens) {
    const key = token.toLowerCase()
    const known = SCHEDULE_BENCHMARK_GROUP_TOKENS[token] || SCHEDULE_BENCHMARK_GROUP_TOKENS[key]
    if (known) {
      pushToken(token)
    } else if (token.includes('/')) {
      // 兼容误用「/」分隔多个分组，但完整标签「AP1000 / 国际参考计划」优先命中
      for (const part of token.split('/')) pushToken(part)
    } else {
      pushToken(token)
    }
  }
  return { groups, invalid }
}

export function formatScheduleGroupText(
  groupIds: ScheduleBenchmarkGroupId[] | null | undefined,
): string {
  if (!Array.isArray(groupIds)) return ''
  const labels: string[] = []
  for (const id of groupIds) {
    if (!isScheduleBenchmarkGroupId(id)) continue
    const label = scheduleGroupLabel(id)
    if (!labels.includes(label)) labels.push(label)
  }
  return labels.join('|')
}

/** 解析关键路径工作文本「名称@阶段@时长;...」；返回可识别的工作与逐项错误 */
export function parseScheduleWorksText(input: string): {
  works: Array<{ name: string; stage: ScheduleBenchmarkStageKey; durationMonths: number }>
  errors: string[]
} {
  const works: Array<{ name: string; stage: ScheduleBenchmarkStageKey; durationMonths: number }> = []
  const errors: string[] = []
  const text = String(input || '').trim()
  if (!text) return { works, errors }
  const entries = text
    .split(/[;；\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  entries.forEach((entry, idx) => {
    const parts = entry.split(/[@＠]/).map((s) => s.trim())
    if (parts.length !== 3) {
      errors.push(`第 ${idx + 1} 项「${entry}」格式应为 名称@阶段@时长（月）`)
      return
    }
    const [name, stageRaw, durationRaw] = parts
    if (!name) {
      errors.push(`第 ${idx + 1} 项缺少工作名称`)
      return
    }
    const stage =
      SCHEDULE_BENCHMARK_STAGE_TOKENS[stageRaw] ||
      SCHEDULE_BENCHMARK_STAGE_TOKENS[stageRaw.toLowerCase()]
    if (!stage) {
      errors.push(`第 ${idx + 1} 项「${name}」阶段「${stageRaw}」不合法，仅支持 土建/安装/调试`)
      return
    }
    const duration = Number(durationRaw)
    if (!/^\d+(?:\.\d+)?$/.test(durationRaw) || !Number.isFinite(duration) || duration <= 0) {
      errors.push(`第 ${idx + 1} 项「${name}」时长「${durationRaw}」需为大于 0 的数字`)
      return
    }
    works.push({ name, stage, durationMonths: duration })
  })
  return { works, errors }
}

export function formatScheduleWorksText(
  works: ScheduleBenchmarkCriticalWork[] | null | undefined,
): string {
  if (!Array.isArray(works)) return ''
  return works
    .map((w) => {
      const months = Number.isFinite(w.durationMonths)
        ? String(Math.round(w.durationMonths * 100) / 100)
        : ''
      return `${w.name}@${scheduleStageLabel(w.stage)}@${months}`
    })
    .join(';')
}

/** 新建计划时的空白模板 */
export function emptyScheduleBenchmarkItem(
  id: string,
  name: string,
  today = '2026-12-18',
): ScheduleBenchmarkItem {
  return {
    id,
    name,
    groupIds: ['hpr10'],
    version: 'v1.0',
    updatedAt: today,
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
    note: '',
  }
}

/** 将 1 位小数的数值转为可读文本（去掉多余 0，例如 58.0 → 58、2.5 → 2.5） */
export function formatScheduleMonths(value: number): string {
  if (!Number.isFinite(value)) return '—'
  return String(Math.round(value * 10) / 10)
}

/** 带正负号的一位小数差值文本，例如 -2.0 月 / +3.0 月 / 0.0 月 */
export function formatScheduleDelta(delta: number): string {
  if (!Number.isFinite(delta)) return '—'
  const rounded = Math.round(delta * 10) / 10
  if (rounded === 0) return '0.0 月'
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} 月`
}
