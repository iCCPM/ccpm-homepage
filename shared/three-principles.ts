/**
 * 三平三高三优方法论与成果专题 —— 前后端共享契约、九维默认内容与元数据。
 * 本文件同时被 Vite 前端与 tsx 服务端引用，禁止引入 Node / DOM 专有 API。
 */

export type ThreePrinciplesVisibility = 'public' | 'internal'

export type MethodologyGroupId = 'three_high' | 'three_flat' | 'three_excellent'

export type MethodologyGateId =
  | 'fcd'
  | 'installation'
  | 'cold_test'
  | 'hot_test'
  | 'fuel_load'
  | 'comprehensive'

export type MethodologyCaseType = 'positive' | 'negative'

export type MethodologyFileKind = 'policy' | 'calc'

export type MethodologyFileFormat = 'PDF' | 'DOC' | 'DOCX' | 'XLSX'

export const THREE_PRINCIPLES_KEY = 'three-principles'

export const METHODOLOGY_DIMENSION_IDS = [
  'high_quality_start',
  'high_quality_build',
  'high_quality_operate',
  'balance',
  'smooth',
  'stable',
  'comprehensive_excellence',
  'system_excellence',
  'overall_excellence',
] as const

export type MethodologyDimensionId = (typeof METHODOLOGY_DIMENSION_IDS)[number]

export interface MethodologyDimension {
  id: string
  groupId: MethodologyGroupId
  name: string
  subtitle: string
  summary: string
  points: string[]
  linkLabel: string
  linkHref: string
}

export interface MethodologyMetricPoint {
  label: string
  value: string
  unit?: string
}

export interface MethodologyFileMeta {
  id: string
  kind: MethodologyFileKind
  kindLabel: string
  fileName: string
  format: MethodologyFileFormat
  formatLabel: string
  mime: string
  size: number
  sizeLabel: string
  previewMode: 'pdf' | 'xlsx' | 'word'
  /** 所属成果为内部级别时标记受限，前台用于提示登录后受控访问 */
  restricted?: boolean
}

export interface MethodologyFileRecord extends MethodologyFileMeta {
  createdAt: string
  createdBy: string | null
}

export interface MethodologyAchievement {
  id: string
  title: string
  gate: MethodologyGateId
  dimensionIds: string[]
  versionLabel: string
  publishYear: number
  summary: string
  points: string[]
  metrics: MethodologyMetricPoint[]
  fileIds: string[]
  visibility: ThreePrinciplesVisibility
  /** 公开接口投影时附带的可见文件元数据 */
  files?: MethodologyFileMeta[]
}

export interface MethodologyCase {
  id: string
  type: MethodologyCaseType
  title: string
  dimensionIds: string[]
  visibility: ThreePrinciplesVisibility
  projectLabel: string
  summary: string
  /** 正面：核心做法 */
  approach: string
  /** 正面：成效指标 */
  outcomes: MethodologyMetricPoint[]
  /** 通用关键量化指标（可选） */
  metrics: MethodologyMetricPoint[]
  linkLabel: string
  linkHref: string
  /** 反面：违背要求 */
  violatedRule: string
  /** 反面：简明连锁后果路径 */
  consequenceChain: string[]
  /** 反面：后果说明 */
  consequence: string
  /** 反面：预防纠偏清单 */
  prevention: string[]
}

export interface MethodologyPayload {
  dimensions: MethodologyDimension[]
  achievements: MethodologyAchievement[]
  cases: MethodologyCase[]
}

export const METHODOLOGY_GROUPS: ReadonlyArray<{
  id: MethodologyGroupId
  label: string
  name: string
  description: string
}> = [
  { id: 'three_high', label: '三高', name: '高质量', description: '高质量开工 · 高质量建设 · 高质量投产' },
  { id: 'three_flat', label: '三平', name: '三平', description: '平衡施工 · 平顺施工 · 平稳施工' },
  {
    id: 'three_excellent',
    label: '三优',
    name: '三优',
    description: '综合创优 · 系统创优 · 整体创优',
  },
]

export const METHODOLOGY_GATES: ReadonlyArray<{
  id: MethodologyGateId
  code: string
  label: string
  shortLabel: string
  chain: boolean
}> = [
  { id: 'fcd', code: '01', label: 'FCD（开工）', shortLabel: 'FCD 开工', chain: true },
  { id: 'installation', code: '02', label: '核岛安装', shortLabel: '核岛安装', chain: true },
  { id: 'cold_test', code: '03', label: '冷试', shortLabel: '冷试', chain: true },
  { id: 'hot_test', code: '04', label: '热试', shortLabel: '热试', chain: true },
  { id: 'fuel_load', code: '05', label: '装料', shortLabel: '装料', chain: true },
  { id: 'comprehensive', code: '06', label: '综合成果', shortLabel: '综合', chain: false },
]

export const METHODOLOGY_KIND_LABELS: Record<MethodologyFileKind, string> = {
  policy: '评估制度文档',
  calc: '成熟度计算表',
}

export const METHODOLOGY_FORMAT_LABELS: Record<MethodologyFileFormat, string> = {
  PDF: 'PDF 制度文件',
  DOC: 'Word 文档',
  DOCX: 'Word 文档',
  XLSX: 'Excel 计算表',
}

export const METHODOLOGY_VISIBILITY_LABELS: Record<ThreePrinciplesVisibility, string> = {
  public: '公开',
  internal: '内部',
}

export const METHODOLOGY_CASE_TYPE_LABELS: Record<MethodologyCaseType, string> = {
  positive: '正面标杆',
  negative: '反面警示',
}

export const METHODOLOGY_GATE_LABELS: Record<MethodologyGateId, string> = {
  fcd: 'FCD（开工）',
  installation: '核岛安装',
  cold_test: '冷试',
  hot_test: '热试',
  fuel_load: '装料',
  comprehensive: '综合成果',
}

export function isMethodologyGateId(value: unknown): value is MethodologyGateId {
  return (
    value === 'fcd' ||
    value === 'installation' ||
    value === 'cold_test' ||
    value === 'hot_test' ||
    value === 'fuel_load' ||
    value === 'comprehensive'
  )
}

export function isMethodologyFileKind(value: unknown): value is MethodologyFileKind {
  return value === 'policy' || value === 'calc'
}

export function isMethodologyVisibility(value: unknown): value is ThreePrinciplesVisibility {
  return value === 'public' || value === 'internal'
}

export function methodologyGroupOf(dimensionId: string): MethodologyGroupId {
  if (dimensionId === 'high_quality_start' || dimensionId === 'high_quality_build' || dimensionId === 'high_quality_operate') {
    return 'three_high'
  }
  if (dimensionId === 'balance' || dimensionId === 'smooth' || dimensionId === 'stable') {
    return 'three_flat'
  }
  return 'three_excellent'
}

export function methodologyGroupLabel(dimensionId: string): string {
  const id = methodologyGroupOf(dimensionId)
  return METHODOLOGY_GROUPS.find((g) => g.id === id)?.label || '三优'
}

/** 仅允许站内绝对路径（可带 query / hash），禁止协议、协议相对地址、反斜杠与控制字符 */
export function isSafeInternalHref(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const href = value.trim()
  if (!href || href.length > 200) return false
  if (!href.startsWith('/') || href.startsWith('//')) return false
  if (/[\s\\]/.test(href)) return false
  if (/[\u0000-\u001f\u007f<>"'`]/.test(href)) return false
  if (/^\/[A-Za-z0-9/_\-.#?=&%]*$/.test(href)) return true
  // 允许中文等非 ASCII 站内路径字符，但必须仍是站内绝对路径
  return /^\/[^\s\\]+$/.test(href)
}

export const METHODOLOGY_DEFAULT_DIMENSIONS: MethodologyDimension[] = [
  {
    id: 'high_quality_start',
    groupId: 'three_high',
    name: '高质量开工',
    subtitle: 'FCD 前准备成熟度',
    summary:
      'FCD 前设计、采购、许可、施工组织与资源准备一次到位，开工即进入连续均衡施工，避免“带病开工”。',
    points: [
      'FCD 前关键路径施工图与采购包齐套',
      '施工总平面、临建与大型机械提前就位',
      '核安全许可与开工报告一次通过',
    ],
    linkLabel: '查看门禁准备成熟度评估',
    linkHref: '/methodology/three-principles#sec-gates',
  },
  {
    id: 'high_quality_build',
    groupId: 'three_high',
    name: '高质量建设',
    subtitle: '过程一次做对',
    summary:
      '以关键链与样板引路统筹土建、安装交叉作业，先决条件清单化，减少返工、等待与尾项。',
    points: ['先决条件清单化验收', '首件样板与工艺评定先行', '关键链缓冲消耗分级预警'],
    linkLabel: '查看关键链方法',
    linkHref: '/ccpm',
  },
  {
    id: 'high_quality_operate',
    groupId: 'three_high',
    name: '高质量投产',
    subtitle: '调试到商运平稳交接',
    summary:
      '冷试、热试、装料至商运各节点一次成功，尾项与遗留问题受控，投产指标达到同类机组先进水平。',
    points: ['调试试验一次成功率持续提升', '装料前尾项清零与系统移交', '商运节点按计划实现'],
    linkLabel: '查看国内工期与商运红榜',
    linkHref: '/units/domestic',
  },
  {
    id: 'balance',
    groupId: 'three_flat',
    name: '平衡施工',
    subtitle: '资源与作业面均衡',
    summary:
      '人力、机械、场地与作业面按节拍均衡投入，避免前松后紧与大起大落，保持连续稳定产出。',
    points: ['年度与月度资源计划均衡', '土建与安装作业面有序移交', '关键工种与大型机械不窝工'],
    linkLabel: '查看华龙项目群发烧图',
    linkHref: '/projects/hualong',
  },
  {
    id: 'smooth',
    groupId: 'three_flat',
    name: '平顺施工',
    subtitle: '接口与工序顺畅',
    summary:
      '设计、采购、土建、安装、调试接口提前拉通，关键链缓冲不被非关键工作挤占，工序衔接少等待。',
    points: ['接口提资与设计变更闭环', '关键链接驳与缓冲动态管理', '跨专业日协调与周滚动计划'],
    linkLabel: '查看关键链方法',
    linkHref: '/ccpm',
  },
  {
    id: 'stable',
    groupId: 'three_flat',
    name: '平稳施工',
    subtitle: '安全质量稳定可控',
    summary:
      '安全质量趋势平稳、无较大事件，人员队伍与工艺状态稳定，风险提前识别并闭环。',
    points: ['安全质量趋势看板周监控', '高风险作业提级管控', '经验反馈闭环与人员稳定率'],
    linkLabel: '查看经验反馈',
    linkHref: '/knowledge/experience',
  },
  {
    id: 'comprehensive_excellence',
    groupId: 'three_excellent',
    name: '综合创优',
    subtitle: '安全质量进度成本一体',
    summary: '全要素统筹平衡，以造价与进度双优区为约束，实现安全、质量、进度、投资综合最优。',
    points: ['造价四象限双优区监控', '进度—成本—质量联动评价', '综合指标对标同类机组'],
    linkLabel: '查看造价四象限',
    linkHref: '/cost',
  },
  {
    id: 'system_excellence',
    groupId: 'three_excellent',
    name: '系统创优',
    subtitle: '全链条系统协同',
    summary: '设计、采购、施工、调试全链条协同创优，形成标准化工艺与可复制管理成果。',
    points: ['先进建造技术专题沉淀', '标准化工艺与模块化施工', '全链条经验反馈知识库'],
    linkLabel: '查看先进建造技术专题',
    linkHref: '/topics',
  },
  {
    id: 'overall_excellence',
    groupId: 'three_excellent',
    name: '整体创优',
    subtitle: '机组整体最终指标',
    summary: '以机组 FCD 至商运整体工期、投资控制与运行表现作为最终检验，打造整体标杆机组。',
    points: ['FCD 至商运总工期对标领先', '工程造价与变更控制有效', '整体指标进入商运红榜前列'],
    linkLabel: '查看国内商运红榜',
    linkHref: '/units/domestic',
  },
]

export function cloneDefaultDimensions(): MethodologyDimension[] {
  return METHODOLOGY_DEFAULT_DIMENSIONS.map((d) => ({ ...d, points: [...d.points] }))
}

export function createEmptyAchievement(id: string): MethodologyAchievement {
  return {
    id,
    title: '',
    gate: 'fcd',
    dimensionIds: ['high_quality_start'],
    versionLabel: 'V1.0',
    publishYear: new Date().getFullYear(),
    summary: '',
    points: [],
    metrics: [],
    fileIds: [],
    visibility: 'public',
  }
}

export function createEmptyCase(type: MethodologyCaseType, id: string): MethodologyCase {
  return {
    id,
    type,
    title: '',
    dimensionIds: type === 'positive' ? ['high_quality_build'] : ['stable'],
    visibility: 'public',
    projectLabel: '',
    summary: '',
    approach: '',
    outcomes: [],
    metrics: [],
    linkLabel: '',
    linkHref: '',
    violatedRule: '',
    consequenceChain: [],
    consequence: '',
    prevention: [],
  }
}

export function formatFileSizeLabel(size: number): string {
  if (!Number.isFinite(size) || size <= 0) return '0 KB'
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`
  return `${(size / (1024 * 1024)).toFixed(2)} MB`
}

export interface MethodologyMeta {
  key: string
  batch: string | null
  updatedAt: string
  updatedBy: string | null
  isExample: boolean
  source?: string | null
  dataAsOf?: string | null
}

export interface MethodologyAdminBatchItem {
  id: string
  key: string
  batch: string
  action: string
  note: string | null
  at: string
  by: string | null
}

export interface MethodologyPublicResponse {
  dimensions: MethodologyDimension[]
  achievements: MethodologyAchievement[]
  cases: MethodologyCase[]
  groups: typeof METHODOLOGY_GROUPS
  gates: typeof METHODOLOGY_GATES
  viewer: { loggedIn: boolean; role: string | null }
  hiddenInternalCount: number
  exampleBanner: string
  loginHint: string | null
  catalog: MethodologyMeta
}

export interface MethodologyAdminSnapshot extends MethodologyPayload {
  meta: MethodologyMeta
}

export interface MethodologyAdminResponse {
  ok: true
  key: string
  published: MethodologyAdminSnapshot | null
  draft: MethodologyAdminSnapshot | null
  defaultDimensions: MethodologyDimension[]
  batches: MethodologyAdminBatchItem[]
  files: MethodologyFileRecord[]
  groups: typeof METHODOLOGY_GROUPS
  gates: typeof METHODOLOGY_GATES
  exampleBanner: string
}

export interface MethodologyCaseDetailResponse {
  item: MethodologyCase
  watermark: string | null
  exampleBanner: string
}

export interface MethodologyXlsxPreviewResponse {
  previewMode: 'xlsx'
  file: MethodologyFileMeta
  sheetNames: string[]
  sheets: Array<{ name: string; rows: string[][] }>
  truncated: boolean
  watermark: string | null
  notice: string
  exampleBanner: string
}

export interface MethodologyWordPreviewResponse {
  previewMode: 'word'
  file: MethodologyFileMeta
  paragraphs: string[]
  watermark: string | null
  notice: string
  exampleBanner: string
}

export type MethodologyFilePreviewResponse =
  | MethodologyXlsxPreviewResponse
  | MethodologyWordPreviewResponse

export interface MethodologyDraftSaveResponse {
  ok: true
  saved: 'draft'
  meta: MethodologyMeta
}

export interface MethodologyPublishResponse {
  ok: true
  meta: MethodologyMeta
}

export interface MethodologyUploadResponse {
  ok: true
  file: MethodologyFileRecord
}

export const METHODOLOGY_MAX_UPLOAD_BYTES = 20 * 1024 * 1024
export const METHODOLOGY_POLICY_EXTS: Record<string, { format: MethodologyFileFormat; mime: string }> = {
  '.pdf': { format: 'PDF', mime: 'application/pdf' },
  '.doc': { format: 'DOC', mime: 'application/msword' },
  '.docx': {
    format: 'DOCX',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
}
export const METHODOLOGY_CALC_EXTS: Record<string, { format: MethodologyFileFormat; mime: string }> = {
  '.xlsx': {
    format: 'XLSX',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
}
