/** 前后端共享契约类型（公开字段）；受限字段仅服务端投影后下发 */

export type RoleId =
  | 'demo_viewer'
  | 'demo_contributor'
  | 'demo_cost'
  | 'demo_reviewer'
  | 'demo_admin'

export type ContentStatus =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'published'
  | 'rejected'
  | 'withdrawn'

export type UnitStatus =
  | 'built_not_operating'
  | 'operating'
  | 'decommissioned'
  | 'under_construction'

export type ReactorType =
  | 'PWR'
  | 'BWR'
  | 'PHWR'
  | 'GCR'
  | 'LWGR'
  | 'OTHER'

/** 首页与子页主分类：具体型号，不用堆型大类 */
export type ReactorModel =
  | 'HPR1000'
  | 'CPR1000'
  | 'EPR'
  | 'AP1000'
  | 'VVER-1200'
  | 'APR1400'
  | 'OTHER'

export interface DataProvenance {
  sourceLabel: string
 口径: string
  unit: string
  updatedAt: string
  snapshotBatch?: string
  referenceUrl?: string
  isExample: boolean
}

export interface SessionUser {
  id: string
  displayName: string
  role: RoleId
  permissions: string[]
  watermark: string
}

export interface MetricCard {
  id: string
  label: string
  value: string | number
  unit: string
  provenance: DataProvenance
  requiresPermission?: string
}

export interface GlobalUnitPublic {
  id: string
  country: string
  name: string
  status: UnitStatus
  /** 辅助字段：反应堆大类，不作首页主分类 */
  reactor: ReactorType
  model: ReactorModel
  modelShort: string
  capacityMw: number
  startDate: string | null
  fcdDate: string | null
  firstGridDate: string | null
  commercialDate: string | null
  decommissionDate: string | null
  /** 月；在建为截至数据日已持续时间，非最终建成工期 */
  durationMonths: number | null
  durationKind: 'final' | 'elapsed'
  lat: number
  lon: number
  provenance: DataProvenance
}

export interface DomesticRedRankItem {
  id: string
  name: string
  ownerLabel: string
  model: ReactorModel
  modelLabel: string
  capacityMw: number
  status: UnitStatus
  fcdDate: string | null
  codDate: string | null
  actualMonths: number | null
  missingReason: string | null
  provenance: DataProvenance
}

export interface DomesticDurationRow {
  id: string
  name: string
  model: ReactorModel
  modelLabel: string
  reactor: ReactorType
  status: UnitStatus
  capacityMw: number
  startDate: string | null
  fcdDate: string | null
  firstGridDate: string | null
  commercialDate: string | null
  /** 红榜口径：FCD 到 COD，月 */
  fcdCodMonths: number | null
  fcdCodMissingReason: string | null
  /** 另列口径：开工至首次并网，月；与红榜、全球口径分列 */
  startGridMonths: number | null
  startGridMissingReason: string | null
  planMonths: number | null
  forecastMonths: number | null
  provenance: DataProvenance
}

export type PlanDataKind = 'actual' | 'partial_actual' | 'forecast'

export interface PlanApprovalRecord {
  year: number
  approvedCount: number | null
  approvedGw: number | null
  note?: string | null
}

export interface PlanYearCell {
  year: number
  kind: PlanDataKind
  dataNature: string
  actualAsOf: string | null
  approvedCount: number | null
  approvedGw: number | null
  startCount: number | null
  startGw: number | null
  commissionCount: number | null
  commissionGw: number | null
  retireCount: number | null
  retireGw: number | null
  underConstructionCount: number | null
  underConstructionGw: number | null
  operatingCount: number | null
  operatingGw: number | null
  approvalReserveCount: number | null
  approvalReserveGw: number | null
  missingReason: string | null
}

export interface PlanGroupProvenance extends DataProvenance {
  rule: string
  matchedSites?: string[]
  matchedUnitCount?: number
  actualSource?: string
}

export interface PlanMilestone {
  year: number
  label: string
  kind: 'first_construction' | 'first_commercial' | 'cutoff'
}

export interface DevelopmentPlanGroup {
  id: 'global' | 'china' | 'cgn'
  label: string
  years: PlanYearCell[]
  approvalHistory?: PlanApprovalRecord[]
  provenance?: PlanGroupProvenance
}

export interface HualongProject {
  id: string
  group: 'hpr10' | 'hpr20' | 'other'
  name: string
  stage: string
  completionPct: number
  planDate: string | null
  actualOrForecastDate: string | null
  dateKind: 'actual' | 'forecast' | 'plan'
  varianceDays: number | null
  attention: 'normal' | 'watch' | 'alert'
  attentionText: string
  recent: string
  next: string
  risk: string
  timeline: Array<{ key: string; label: string; plan?: string; actual?: string }>
  provenance: DataProvenance
}

export interface CostPointAuthorized {
  id: string
  unitName: string
  group: string
  reactor: ReactorType
  model: ReactorModel
  modelLabel: string
  stage: string
  overrunPct: number
  overcostPct: number
  series: 'actual' | 'forecast'
  approvedBudget: number
  investment: number
  investmentKind: 'actual' | 'forecast'
  provenance: DataProvenance
}

export interface PracticeItem {
  id: string
  title: string
  stageTags: string[]
  problem: string
  approach: string
  conditions: string
  effect: string
  sourceType: string
  authorDisplay: string
  createdAt: string
  status: ContentStatus
  likeCount: number
  commentCount: number
  provenance: DataProvenance
}

export interface NewsItem {
  id: string
  category: string
  title: string
  summary: string
  sourceUrl: string | null
  sourceLabel: string
  submitterDisplay: string
  createdAt: string
  status: ContentStatus
  likeCount: number
  commentCount: number
  provenance: DataProvenance
}

export interface HotItem {
  rank: number
  contentType: 'practice' | 'news'
  id: string
  title: string
  clicks: number
  likes: number
  comments: number
  windowDays: number
  sourceLabel: string
  updatedAt: string
}

export interface CcpmLinkStatus {
  configured: boolean
  url: string | null
  label: string
  ssoConfigured: boolean
  ssoUrl: string | null
}

export type ReportCategory =
  | 'global_trend'
  | 'domestic_gen3'
  | 'reactor_benchmark'
  | 'policy_economics'

export type ReportVisibility = 'public' | 'internal' | 'restricted'

export type ReportStatus =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'published'
  | 'rejected'
  | 'withdrawn'

export interface ReportBenchmarkSeries {
  name: string
  value: number
}

export interface ReportBenchmarkItem {
  label: string
  unit: string
  seriesA: ReportBenchmarkSeries
  seriesB: ReportBenchmarkSeries
  note?: string
}

export interface ReportAttachmentInfo {
  fileName: string
  format: string
  mime: string
  size: number
  sizeLabel: string
}

export interface ReportCard {
  id: string
  title: string
  category: ReportCategory
  categoryLabel: string
  org: string
  publishYear: number
  pageCount: number
  fileFormat: string
  visibility: ReportVisibility
  visibilityLabel: string
  isExample: boolean
  publishedAt: string | null
  locked: boolean
  lockReason: string | null
  summary: string
  highlights: string[]
  benchmarkItems: ReportBenchmarkItem[]
  attachment: ReportAttachmentInfo | null
}

export interface ReportDetail extends ReportCard {
  body: string
  watermark: string | null
  previewMode: 'pdf' | 'structured'
}

export interface ReportAdminItem extends ReportCard {
  body: string
  status: ReportStatus
  rejectReason: string | null
  createdBy: string | null
  createdAt: string
  updatedAt: string
}

export interface ApiErrorBody {
  error: string
  code: string
}
