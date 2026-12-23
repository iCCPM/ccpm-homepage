/**
 * 堆型工程量对标 —— 前后端共享契约、分组与列元数据（无任何外部依赖，离线可用）。
 * 注意：本文件同时被 Vite 前端与 tsx 服务端引用，禁止在此发起网络请求或引入 Node/DOM 专有 API。
 */

export type ReactorBenchmarkVisibility = 'public' | 'internal'

export type ReactorBenchmarkGroupId = 'basic' | 'civil' | 'install' | 'commission'

export type ReactorBenchmarkNumericKey =
  | 'ratedPowerMw'
  | 'containmentDiameterM'
  | 'containmentHeightM'
  | 'nuclearIslandConcreteM3'
  | 'nuclearIslandRebarT'
  | 'nuclearIslandRooms'
  | 'mainPumpCount'
  | 'nuclearIslandInstallPoints'
  | 'nuclearIslandWeldJoints'
  | 'hydroTestCount'
  | 'commissionTestCount'

export type ReactorBenchmarkTextKey = 'containmentType' | 'remark' | 'basisNote'

export type ReactorBenchmarkMetricKey = ReactorBenchmarkNumericKey | ReactorBenchmarkTextKey

export interface ReactorBenchmarkModuleVisibility {
  basic?: boolean
  civil?: boolean
  install?: boolean
  commission?: boolean
}

export interface ReactorBenchmarkItem {
  id: string
  name: string
  visibility: ReactorBenchmarkVisibility
  moduleVisibility: ReactorBenchmarkModuleVisibility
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
  /** 游客视角：该堆型被后端过滤的仅登录内部可见模块（无受控模块时不返回） */
  restrictedGroups?: ReactorBenchmarkGroupId[]
}

export const REACTOR_BENCHMARK_KEY = 'reactor-benchmark'

export const REACTOR_BENCHMARK_GROUP_IDS: ReactorBenchmarkGroupId[] = [
  'basic',
  'civil',
  'install',
  'commission',
]

export const REACTOR_BENCHMARK_GROUPS: ReadonlyArray<{
  id: ReactorBenchmarkGroupId
  label: string
  shortLabel: string
}> = [
  { id: 'basic', label: '基本与安全壳', shortLabel: '基本' },
  { id: 'civil', label: '土建', shortLabel: '土建' },
  { id: 'install', label: '安装', shortLabel: '安装' },
  { id: 'commission', label: '调试', shortLabel: '调试' },
]

export type ReactorBenchmarkColumnKind =
  | 'id'
  | 'text'
  | 'number'
  | 'integer'
  | 'select'
  | 'modules'
  | 'longtext'

export interface ReactorBenchmarkColumnDef {
  key: keyof ReactorBenchmarkItem
  csvHeader: string
  label: string
  unit: string
  /** basic / civil / install / commission 为指标分组；meta 为编号、名称与可见级别等管理列 */
  group: ReactorBenchmarkGroupId | 'meta'
  kind: ReactorBenchmarkColumnKind
  required: string
  description: string
  /** 「单位装机强度（每 GW 工程量）」口径下是否随额定电功率折算 */
  scaleWithPower?: boolean
  /** 是否进入五大核心工程量归一化雷达图 */
  radar?: boolean
  /** 是否进入分专业横向对标条形图 */
  compare?: boolean
}

/**
 * 列顺序即 Excel / CSV 模板与导出表头顺序（中文表头带单位）。
 * 导入时严格按此表头集合校验，任何缺列、错列或多余列都会被拦截。
 */
export const REACTOR_BENCHMARK_COLUMN_DEFS: ReactorBenchmarkColumnDef[] = [
  {
    key: 'id',
    csvHeader: '堆型编号',
    label: '堆型编号',
    unit: '—',
    group: 'meta',
    kind: 'id',
    required: '必填',
    description: '字母、数字、短横线或下划线组成的唯一编号（1–64 位，字母或数字开头），导入时按编号匹配更新或新增。',
  },
  {
    key: 'name',
    csvHeader: '堆型名称',
    label: '堆型名称',
    unit: '—',
    group: 'meta',
    kind: 'text',
    required: '必填',
    description: '堆型显示名称（≤80 字），例如：中广核华龙一号 1.0。',
  },
  {
    key: 'visibility',
    csvHeader: '可见级别（公开/内部）',
    label: '可见级别',
    unit: '—',
    group: 'meta',
    kind: 'select',
    required: '选填，默认公开',
    description: '填写「公开」或「内部」；「内部」表示整行仅登录内部可见，游客接口由后端直接过滤该堆型。',
  },
  {
    key: 'moduleVisibility',
    csvHeader: '仅登录内部可见模块（基本/土建/安装/调试）',
    label: '仅登录内部可见模块',
    unit: '—',
    group: 'meta',
    kind: 'modules',
    required: '选填',
    description: '多个模块用「/」分隔，可选值：基本、土建、安装、调试；被标记模块的工程量仅登录内部可见，游客接口由后端置空过滤。',
  },
  {
    key: 'ratedPowerMw',
    csvHeader: '额定电功率（MW）',
    label: '额定电功率',
    unit: 'MW',
    group: 'basic',
    kind: 'number',
    required: '选填（留空为待补）',
    description: '单台机组额定电功率，大于 0 的数字；留空表示待补，不得用 0 代替缺失。',
  },
  {
    key: 'containmentType',
    csvHeader: '安全壳类型',
    label: '安全壳类型',
    unit: '—',
    group: 'basic',
    kind: 'text',
    required: '选填（留空为待补）',
    description: '例如：双层安全壳、单层安全壳、钢制安全壳（单层钢壳）。',
  },
  {
    key: 'containmentDiameterM',
    csvHeader: '安全壳直径（m）',
    label: '安全壳直径',
    unit: 'm',
    group: 'basic',
    kind: 'number',
    required: '选填（留空为待补）',
    description: '用于安全壳等比例轮廓绘制的真实直径（米），大于 0 的数字。',
  },
  {
    key: 'containmentHeightM',
    csvHeader: '安全壳高度（m）',
    label: '安全壳高度',
    unit: 'm',
    group: 'basic',
    kind: 'number',
    required: '选填（留空为待补）',
    description: '用于安全壳等比例轮廓绘制的真实高度（米），大于 0 的数字。',
  },
  {
    key: 'nuclearIslandConcreteM3',
    csvHeader: '核岛结构混凝土量（m³）',
    label: '核岛结构混凝土量',
    unit: 'm³',
    group: 'civil',
    kind: 'number',
    required: '选填（留空为待补）',
    description: '单台机组核岛结构混凝土工程量（立方米），非负数。',
    scaleWithPower: true,
    radar: true,
    compare: true,
  },
  {
    key: 'nuclearIslandRebarT',
    csvHeader: '核岛结构钢筋量（t）',
    label: '核岛结构钢筋量',
    unit: 't',
    group: 'civil',
    kind: 'number',
    required: '选填（留空为待补）',
    description: '单台机组核岛结构钢筋工程量（吨），非负数。',
    scaleWithPower: true,
    radar: true,
    compare: true,
  },
  {
    key: 'nuclearIslandRooms',
    csvHeader: '核岛房间数（间）',
    label: '核岛房间数',
    unit: '间',
    group: 'civil',
    kind: 'integer',
    required: '选填（留空为待补）',
    description: '单台机组核岛房间数量（非负整数）。',
    scaleWithPower: true,
    radar: true,
    compare: true,
  },
  {
    key: 'mainPumpCount',
    csvHeader: '主泵数量（台）',
    label: '主泵数量',
    unit: '台',
    group: 'install',
    kind: 'integer',
    required: '选填（留空为待补）',
    description: '单台机组主泵配置数量（非负整数），用于安全壳轮廓图主泵图标展示。',
    compare: true,
  },
  {
    key: 'nuclearIslandInstallPoints',
    csvHeader: '核岛安装点数（点）',
    label: '核岛安装点数',
    unit: '点',
    group: 'install',
    kind: 'integer',
    required: '选填（留空为待补）',
    description: '单台机组核岛安装点总数（非负整数）。',
    scaleWithPower: true,
    radar: true,
    compare: true,
  },
  {
    key: 'nuclearIslandWeldJoints',
    csvHeader: '核岛焊口数（口）',
    label: '核岛焊口数',
    unit: '口',
    group: 'install',
    kind: 'integer',
    required: '选填（留空为待补）',
    description: '单台机组核岛焊口总数（非负整数）。',
    scaleWithPower: true,
    radar: true,
    compare: true,
  },
  {
    key: 'hydroTestCount',
    csvHeader: '水压试验数（项）',
    label: '水压试验数',
    unit: '项',
    group: 'commission',
    kind: 'integer',
    required: '选填（留空为待补）',
    description: '单台机组水压试验项数（非负整数）。',
    scaleWithPower: true,
    compare: true,
  },
  {
    key: 'commissionTestCount',
    csvHeader: '调试试验数（项）',
    label: '调试试验数',
    unit: '项',
    group: 'commission',
    kind: 'integer',
    required: '选填（留空为待补）',
    description: '单台机组调试试验项数（非负整数）。',
    scaleWithPower: true,
    radar: true,
    compare: true,
  },
  {
    key: 'remark',
    csvHeader: '备注',
    label: '备注',
    unit: '—',
    group: 'meta',
    kind: 'longtext',
    required: '选填（≤300 字）',
    description: '堆型配置特点或缺失项说明。',
  },
  {
    key: 'basisNote',
    csvHeader: '口径说明',
    label: '口径说明',
    unit: '—',
    group: 'meta',
    kind: 'longtext',
    required: '选填（≤500 字）',
    description: '该堆型工程量的统计口径说明，例如核岛范围、是否含常规岛等。',
  },
]

export const REACTOR_BENCHMARK_HEADERS: string[] = REACTOR_BENCHMARK_COLUMN_DEFS.map(
  (col) => col.csvHeader,
)

export const REACTOR_BENCHMARK_NUMERIC_KEYS: ReactorBenchmarkNumericKey[] = [
  'ratedPowerMw',
  'containmentDiameterM',
  'containmentHeightM',
  'nuclearIslandConcreteM3',
  'nuclearIslandRebarT',
  'nuclearIslandRooms',
  'mainPumpCount',
  'nuclearIslandInstallPoints',
  'nuclearIslandWeldJoints',
  'hydroTestCount',
  'commissionTestCount',
]

export const REACTOR_BENCHMARK_NUMERIC_DEFS = REACTOR_BENCHMARK_COLUMN_DEFS.filter((col) =>
  (REACTOR_BENCHMARK_NUMERIC_KEYS as string[]).includes(col.key),
)

export const REACTOR_BENCHMARK_POSITIVE_KEYS: ReactorBenchmarkNumericKey[] = [
  'ratedPowerMw',
  'containmentDiameterM',
  'containmentHeightM',
]

export const REACTOR_BENCHMARK_INTEGER_KEYS: ReactorBenchmarkNumericKey[] = [
  'nuclearIslandRooms',
  'mainPumpCount',
  'nuclearIslandInstallPoints',
  'nuclearIslandWeldJoints',
  'hydroTestCount',
  'commissionTestCount',
]

export const REACTOR_BENCHMARK_VISIBILITY_LABEL: Record<ReactorBenchmarkVisibility, string> = {
  public: '公开',
  internal: '内部',
}

export const REACTOR_BENCHMARK_MODULE_TOKENS: Record<string, ReactorBenchmarkGroupId> = {
  基本: 'basic',
  基本与安全壳: 'basic',
  basic: 'basic',
  土建: 'civil',
  civil: 'civil',
  安装: 'install',
  install: 'install',
  调试: 'commission',
  commission: 'commission',
}

export const REACTOR_BENCHMARK_MAX_ITEMS = 500
export const REACTOR_BENCHMARK_IMPORT_MAX_FILE_BYTES = 1_000_000
export const REACTOR_BENCHMARK_DEFAULT_BASELINE_ID = 'cgn-hpr10'
export const REACTOR_BENCHMARK_DEFAULT_SELECTED_IDS = [
  'epr',
  'cap1400',
  'ap1000',
  'cgn-hpr10',
  'cn-hpr20',
]

export function isReactorBenchmarkGroupId(value: unknown): value is ReactorBenchmarkGroupId {
  return (
    value === 'basic' || value === 'civil' || value === 'install' || value === 'commission'
  )
}

export function visibilityLabel(value: unknown): string {
  return value === 'internal' ? '内部' : '公开'
}

/** 把模块布尔标记转换为中文标签数组（按固定顺序） */
export function restrictedModuleLabels(
  moduleVisibility: ReactorBenchmarkModuleVisibility | null | undefined,
): string[] {
  if (!moduleVisibility || typeof moduleVisibility !== 'object') return []
  const out: string[] = []
  for (const group of REACTOR_BENCHMARK_GROUPS) {
    if (moduleVisibility[group.id]) out.push(group.shortLabel)
  }
  return out
}

/** 解析 CSV 中的模块标记文本，例如「土建/安装」；返回非法词列表以便逐行报错 */
export function parseModuleVisibilityText(input: string): {
  modules: ReactorBenchmarkModuleVisibility
  invalid: string[]
} {
  const modules: ReactorBenchmarkModuleVisibility = {}
  const invalid: string[] = []
  const text = String(input || '').trim()
  if (!text) return { modules, invalid }
  const tokens = text
    .split(/[/、,，;；|｜\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)
  for (const token of tokens) {
    const id =
      REACTOR_BENCHMARK_MODULE_TOKENS[token] ||
      REACTOR_BENCHMARK_MODULE_TOKENS[token.toLowerCase()]
    if (id) modules[id] = true
    else invalid.push(token)
  }
  return { modules, invalid }
}

export function formatModuleVisibilityText(
  moduleVisibility: ReactorBenchmarkModuleVisibility | null | undefined,
): string {
  return restrictedModuleLabels(moduleVisibility).join('/')
}

/** 新建堆型时的空白模板（缺失项一律为 null，不用 0 误导） */
export function emptyReactorBenchmarkItem(
  id: string,
  name: string,
): ReactorBenchmarkItem {
  return {
    id,
    name,
    visibility: 'public',
    moduleVisibility: {},
    ratedPowerMw: null,
    containmentType: '',
    containmentDiameterM: null,
    containmentHeightM: null,
    nuclearIslandConcreteM3: null,
    nuclearIslandRebarT: null,
    nuclearIslandRooms: null,
    mainPumpCount: null,
    nuclearIslandInstallPoints: null,
    nuclearIslandWeldJoints: null,
    hydroTestCount: null,
    commissionTestCount: null,
    remark: '',
    basisNote: '',
  }
}

/** 某分组包含的数值指标键（用于游客过滤与图表取数） */
export function metricKeysOfGroup(group: ReactorBenchmarkGroupId): ReactorBenchmarkNumericKey[] {
  if (group === 'basic') return ['ratedPowerMw', 'containmentDiameterM', 'containmentHeightM']
  if (group === 'civil') return ['nuclearIslandConcreteM3', 'nuclearIslandRebarT', 'nuclearIslandRooms']
  if (group === 'install') return ['mainPumpCount', 'nuclearIslandInstallPoints', 'nuclearIslandWeldJoints']
  return ['hydroTestCount', 'commissionTestCount']
}

/** 某分组包含的文本指标键（仅基本与安全壳含安全壳类型） */
export function textKeysOfGroup(group: ReactorBenchmarkGroupId): ReactorBenchmarkTextKey[] {
  return group === 'basic' ? ['containmentType'] : []
}
