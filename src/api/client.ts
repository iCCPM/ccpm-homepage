import type {
  ReportAdminItem,
  ReportBenchmarkItem,
  ReportCard,
  ReportCategory,
  ReportDetail,
  ReportStatus,
  ReportVisibility,
} from '../../shared/types'
import type {
  ReactorBenchmarkColumnDef,
  ReactorBenchmarkGroupId,
  ReactorBenchmarkItem,
} from '../../shared/reactor-benchmark'
import type {
  ScheduleBenchmarkColumnDef,
  ScheduleBenchmarkGroupId,
  ScheduleBenchmarkItem,
  ScheduleBenchmarkMilestoneKey,
  ScheduleBenchmarkStageKey,
  ScheduleBenchmarkVisibility,
} from '../../shared/schedule-benchmark'
import type {
  MethodologyAdminResponse,
  MethodologyCaseDetailResponse,
  MethodologyDraftSaveResponse,
  MethodologyFilePreviewResponse,
  MethodologyPayload,
  MethodologyPublicResponse,
  MethodologyPublishResponse,
  MethodologyUploadResponse,
} from '../../shared/three-principles'

export type {
  MethodologyAchievement,
  MethodologyAdminBatchItem,
  MethodologyAdminResponse,
  MethodologyAdminSnapshot,
  MethodologyCase,
  MethodologyCaseDetailResponse,
  MethodologyCaseType,
  MethodologyDimension,
  MethodologyDimensionId,
  MethodologyDraftSaveResponse,
  MethodologyFileFormat,
  MethodologyFileKind,
  MethodologyFileMeta,
  MethodologyFilePreviewResponse,
  MethodologyFileRecord,
  MethodologyGateId,
  MethodologyGroupId,
  MethodologyMetricPoint,
  MethodologyPayload,
  MethodologyPublicResponse,
  MethodologyPublishResponse,
  MethodologyUploadResponse,
  MethodologyWordPreviewResponse,
  MethodologyXlsxPreviewResponse,
  ThreePrinciplesVisibility,
} from '../../shared/three-principles'

export type {
  ReportAdminItem,
  ReportAttachmentInfo,
  ReportBenchmarkItem,
  ReportBenchmarkSeries,
  ReportCard,
  ReportCategory,
  ReportDetail,
  ReportStatus,
  ReportVisibility,
} from '../../shared/types'

export type {
  ScheduleBenchmarkColumnDef,
  ScheduleBenchmarkColumnKey,
  ScheduleBenchmarkCriticalWork,
  ScheduleBenchmarkGroupId,
  ScheduleBenchmarkItem,
  ScheduleBenchmarkMilestoneKey,
  ScheduleBenchmarkMilestones,
  ScheduleBenchmarkStageKey,
  ScheduleBenchmarkStages,
  ScheduleBenchmarkVisibility,
} from '../../shared/schedule-benchmark'

export type {
  ReactorBenchmarkColumnDef,
  ReactorBenchmarkGroupId,
  ReactorBenchmarkItem,
  ReactorBenchmarkMetricKey,
  ReactorBenchmarkModuleVisibility,
  ReactorBenchmarkNumericKey,
  ReactorBenchmarkTextKey,
  ReactorBenchmarkVisibility,
} from '../../shared/reactor-benchmark'

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error((data as { error?: string }).error || res.statusText) as Error & {
      code?: string
      status?: number
      data?: unknown
    }
    err.code = (data as { code?: string }).code
    err.status = res.status
    err.data = data
    throw err
  }
  return data as T
}

async function apiBlob(path: string): Promise<{ blob: Blob; fileName: string | null }> {
  const res = await fetch(path, { credentials: 'include' })
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string }
    const err = new Error(data.error || res.statusText) as Error & { code?: string; status?: number }
    err.code = data.code
    err.status = res.status
    throw err
  }
  const disposition = res.headers.get('Content-Disposition') || ''
  let fileName: string | null = null
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition)
  if (star) {
    try {
      fileName = decodeURIComponent(star[1].trim())
    } catch {
      fileName = star[1].trim()
    }
  }
  return { blob: await res.blob(), fileName }
}

export const client = {
  bootstrap: () => api<Bootstrap>('/api/catalog/bootstrap'),
  metrics: () => api<{ metrics: Metric[]; exampleBanner: string }>('/api/catalog/metrics'),
  authStatus: () => api<AuthStatus>('/api/auth/status'),
  me: () => api<{ user: SessionUser | null; recentVisits: string[] }>('/api/auth/me'),
  demoLogin: (role: string) =>
    api<{ user: SessionUser }>('/api/auth/demo-login', {
      method: 'POST',
      body: JSON.stringify({ role }),
    }),
  logout: () => api<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  recentVisit: (path: string) =>
    api('/api/auth/recent-visits', { method: 'POST', body: JSON.stringify({ path }) }),
  globalUnits: () => api<GlobalUnitsResponse>('/api/catalog/global-units'),
  domesticRed: () => api<DomesticRedResponse>('/api/catalog/domestic-red'),
  domesticUnits: () => api<DomesticUnitsResponse>('/api/catalog/domestic-units'),
  plans: () => api<PlansResponse>('/api/catalog/plans'),
  hualong: (group: string) => api<HualongResponse>(`/api/catalog/hualong?group=${group}`),
  hualongSummary: () => api<HualongSummaryResponse>('/api/catalog/hualong-summary'),
  costMeta: () => api<{ authorized: boolean; message: string }>('/api/catalog/cost-meta'),
  costPoints: () => api<CostResponse>('/api/catalog/cost-points'),
  reactorBenchmark: () => api<ReactorBenchmarkResponse>('/api/catalog/reactor-benchmark'),
  scheduleBenchmark: () => api<ScheduleBenchmarkResponse>('/api/catalog/schedule-benchmark'),
  practices: (q = '') => api<PracticesResponse>(`/api/content/practices${q}`),
  practice: (id: string) => api<{ item: Record<string, unknown>; exampleBanner: string }>(`/api/content/practices/${id}`),
  comments: (targetType: 'practice' | 'news', targetId: string) =>
    api<{ items: Array<{ id: string; body: string; authorDisplay: string; createdAt: string }> }>(
      `/api/content/comments?targetType=${targetType}&targetId=${encodeURIComponent(targetId)}`,
    ),
  news: (q = '') => api<NewsResponse>(`/api/content/news${q}`),
  newsItem: (id: string) => api<{ item: Record<string, unknown>; exampleBanner: string }>(`/api/content/news/${id}`),
  topics: () => api<TopicsResponse>('/api/content/topics'),
  topic: (id: string) => api<{ item: Record<string, unknown>; exampleBanner: string }>(`/api/content/topics/${id}`),
  majorEvents: (params: { all?: boolean; limit?: number } = {}) => {
    const sp = new URLSearchParams()
    if (params.all) sp.set('all', '1')
    if (params.limit) sp.set('limit', String(params.limit))
    const q = sp.toString()
    return api<MajorEventsResponse>(`/api/major-events${q ? `?${q}` : ''}`)
  },
  adminMajorEvents: () => api<AdminMajorEventsResponse>('/api/admin/major-events'),
  adminUpdateMajorEvent: (
    type: 'news' | 'practice',
    id: string,
    body: MajorEventUpdateInput,
  ) =>
    api<MajorEventUpdateResponse>(
      `/api/admin/major-events/${type}/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(body) },
    ),
  adminOverview: () => api<AdminOverview>('/api/admin/overview'),
  methodology: () =>
    api<MethodologyPublicResponse>('/api/methodology/three-principles'),
  methodologyCase: (id: string) =>
    api<MethodologyCaseDetailResponse>(
      `/api/methodology/three-principles/cases/${encodeURIComponent(id)}`,
    ),
  methodologyFilePreviewJson: (fileId: string) =>
    api<MethodologyFilePreviewResponse>(
      `/api/methodology/three-principles/file/${encodeURIComponent(fileId)}/preview`,
    ),
  methodologyFilePreviewBlob: (fileId: string) =>
    apiBlob(`/api/methodology/three-principles/file/${encodeURIComponent(fileId)}/preview`),
  methodologyFileDownload: (fileId: string) =>
    apiBlob(`/api/methodology/three-principles/file/${encodeURIComponent(fileId)}/download`),
  adminMethodology: () => api<MethodologyAdminResponse>('/api/admin/methodology'),
  adminSaveMethodologyDraft: (payload: MethodologyPayload) =>
    api<MethodologyDraftSaveResponse>('/api/admin/methodology', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  adminPublishMethodology: (note?: string) =>
    api<MethodologyPublishResponse>('/api/admin/methodology/publish', {
      method: 'POST',
      body: JSON.stringify({ note: note || '' }),
    }),
  adminActivateMethodologyBatch: (id: string) =>
    api<MethodologyPublishResponse>(
      `/api/admin/methodology/batches/${encodeURIComponent(id)}/activate`,
      { method: 'POST' },
    ),
  adminUploadMethodologyFile: (payload: { fileName: string; fileBase64: string; kind: 'policy' | 'calc' }) =>
    api<MethodologyUploadResponse>('/api/admin/methodology/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminCatalog: (key: string) => api<AdminCatalogResponse>(`/api/admin/catalog/${key}`),
  adminSaveCatalogDraft: (
    key: string,
    items: unknown[],
    meta?: { batch?: string; dataAsOf?: string; source?: string; isExample?: boolean },
  ) =>
    api<{ ok: true; saved: 'draft'; meta: CatalogMeta }>(`/api/admin/catalog/${key}`, {
      method: 'PUT',
      body: JSON.stringify({ items, ...(meta || {}) }),
    }),
  adminPublishCatalog: (key: string, note?: string) =>
    api<{ ok: true; meta: CatalogMeta }>(`/api/admin/catalog/${key}/publish`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),
  adminCatalogBatches: (key: string) =>
    api<{ items: CatalogBatchItem[] }>(`/api/admin/catalog/${key}/batches`),
  adminActivateBatch: (key: string, id: string) =>
    api<{ ok: true; meta: CatalogMeta }>(
      `/api/admin/catalog/${key}/batches/${encodeURIComponent(id)}/activate`,
      { method: 'POST' },
    ),
  adminImportCsv: (
    key: 'units' | 'plans' | 'hualong',
    csvText: string,
    meta?: { batch?: string; dataAsOf?: string; source?: string; isExample?: boolean; scope?: string },
  ) =>
    api<CsvImportResponse>(`/api/admin/catalog/${key}/import-csv`, {
      method: 'POST',
      body: JSON.stringify({ csvText, ...(meta || {}) }),
    }),
  adminPlansTemplateText: async (scope: string): Promise<string> => {
    const res = await fetch(
      `/api/admin/catalog/plans/template?scope=${encodeURIComponent(scope)}&format=csv`,
      { credentials: 'include' },
    )
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string }
      const err = new Error(data.error || res.statusText)
      ;(err as Error & { code?: string; status?: number }).code = data.code
      ;(err as Error & { status?: number }).status = res.status
      throw err
    }
    return res.text()
  },
  adminPlansTemplateJson: (scope: string) =>
    api<{
      ok: true
      scope: string
      format: 'xlsx'
      cutoffYear: number
      actualAsOf: string
      filename: string
      xlsxBase64: string
      csvFilename: string
      csvText: string
      headers: string[]
      columns: PlansColumnDef[]
    }>(
      `/api/admin/catalog/plans/template?scope=${encodeURIComponent(scope)}&format=json`,
    ),
  adminImportReactorBenchmark: (payload: {
    fileName?: string
    fileBase64?: string
    csvText?: string
    commit?: boolean
    meta?: { batch?: string; dataAsOf?: string; source?: string; isExample?: boolean }
  }) =>
    api<ReactorBenchmarkImportResponse>('/api/admin/catalog/reactor-benchmark/import', {
      method: 'POST',
      body: JSON.stringify({
        fileName: payload.fileName,
        fileBase64: payload.fileBase64,
        csvText: payload.csvText,
        commit: payload.commit === true,
        ...(payload.meta || {}),
      }),
    }),
  adminImportScheduleBenchmark: (payload: {
    fileName?: string
    fileBase64?: string
    csvText?: string
    commit?: boolean
    meta?: { batch?: string; dataAsOf?: string; source?: string; isExample?: boolean }
  }) =>
    api<ScheduleBenchmarkImportResponse>('/api/admin/catalog/schedule-benchmark/import', {
      method: 'POST',
      body: JSON.stringify({
        fileName: payload.fileName,
        fileBase64: payload.fileBase64,
        csvText: payload.csvText,
        commit: payload.commit === true,
        ...(payload.meta || {}),
      }),
    }),
  adminImportPlansFile: (
    scope: 'global' | 'china' | 'cgn',
    file: { name: string; base64: string; type?: string },
    meta?: { batch?: string; dataAsOf?: string; source?: string; isExample?: boolean },
  ) =>
    api<CsvImportResponse>('/api/admin/catalog/plans/import-csv', {
      method: 'POST',
      body: JSON.stringify({
        scope,
        fileName: file.name,
        fileBase64: file.base64,
        fileType: file.type || '',
        ...(meta || {}),
      }),
    }),
  adminAnalytics: (params: { days?: number; includeDetails?: boolean; sensitiveOnly?: boolean; route?: string; q?: string } = {}) => {
    const sp = new URLSearchParams()
    if (params.days) sp.set('days', String(params.days))
    if (params.includeDetails) sp.set('includeDetails', '1')
    if (params.sensitiveOnly) sp.set('sensitiveOnly', '1')
    if (params.route) sp.set('route', params.route)
    if (params.q) sp.set('q', params.q)
    return api<AdminAnalyticsResponse>(`/api/admin/analytics?${sp.toString()}`)
  },
  recordVisit: (route: string, activeSeconds: number) =>
    api<{ ok: true }>('/api/analytics/visit', {
      method: 'POST',
      body: JSON.stringify({ route, activeSeconds }),
    }),
  adminTopics: () => api<{ items: AdminTopicItem[] }>('/api/admin/topics'),
  adminSaveTopic: (id: string, body: TopicContentInput) =>
    api<{ ok: true; id: string; status: string }>(`/api/admin/topics/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  topicTransition: (id: string, action: string, reason?: string) =>
    api<{ id: string; status: string }>(
      `/api/content/topic/${encodeURIComponent(id)}/transition`,
      { method: 'POST', body: JSON.stringify({ action, reason }) },
    ),
  adminCriticalChain: () => api<CriticalChainResponse>('/api/admin/critical-chain'),
  adminSaveCriticalChain: (body: Record<string, unknown>) =>
    api('/api/admin/critical-chain', { method: 'PUT', body: JSON.stringify(body) }),
  adminPractices: () => api<{ items: AdminPracticeListItem[] }>('/api/admin/practices'),
  adminPractice: (id: string) =>
    api<{ item: AdminPracticeDetail; exampleBanner?: string }>(
      `/api/admin/practices/${encodeURIComponent(id)}`,
    ),
  adminSavePractice: (id: string, body: PracticeEditInput) =>
    api<{ ok: true }>(`/api/admin/practices/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  adminNews: () => api<{ items: AdminNewsListItem[] }>('/api/admin/news'),
  adminNewsItem: (id: string) =>
    api<{ item: AdminNewsDetail; exampleBanner?: string }>(
      `/api/admin/news/${encodeURIComponent(id)}`,
    ),
  adminSaveNews: (id: string, body: NewsEditInput) =>
    api<{ ok: true }>(`/api/admin/news/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  adminAudit: (limit = 100) => api<{ items: AdminAuditItem[] }>(`/api/admin/audit?limit=${limit}`),
  reports: (
    params: {
      category?: string
      year?: string | number
      org?: string
      q?: string
      featured?: boolean
    } = {},
  ) => {
    const sp = new URLSearchParams()
    if (params.category && params.category !== 'all') sp.set('category', params.category)
    if (params.year !== undefined && String(params.year) !== '') sp.set('year', String(params.year))
    if (params.org) sp.set('org', params.org)
    if (params.q) sp.set('q', params.q)
    if (params.featured) sp.set('featured', '1')
    const q = sp.toString()
    return api<ReportsResponse>(`/api/reports${q ? `?${q}` : ''}`)
  },
  report: (id: string) => api<ReportDetailResponse>(`/api/reports/${encodeURIComponent(id)}`),
  reportPreview: (id: string) =>
    api<ReportStructuredPreviewResponse>(`/api/reports/${encodeURIComponent(id)}/preview`),
  adminReports: () => api<AdminReportsResponse>('/api/admin/reports'),
  adminReport: (id: string) =>
    api<AdminReportResponse>(`/api/admin/reports/${encodeURIComponent(id)}`),
  adminCreateReport: (body: ReportInput) =>
    api<AdminCreateReportResponse>('/api/admin/reports', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  adminUpdateReport: (id: string, body: Partial<ReportInput>) =>
    api<AdminReportResponse>(`/api/admin/reports/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  adminUploadReportFile: (id: string, file: { name: string; base64: string; type?: string }) =>
    api<AdminReportResponse>(`/api/admin/reports/${encodeURIComponent(id)}/file`, {
      method: 'POST',
      body: JSON.stringify({
        fileName: file.name,
        fileBase64: file.base64,
        fileType: file.type || '',
      }),
    }),
  adminReportTransition: (
    id: string,
    action: 'submit' | 'approve' | 'publish' | 'reject' | 'withdraw' | 'revise',
    reason?: string,
  ) =>
    api<AdminReportTransitionResponse>(`/api/admin/reports/${encodeURIComponent(id)}/transition`, {
      method: 'POST',
      body: JSON.stringify({ action, reason }),
    }),
  adminCostGrants: () =>
    api<{
      identities: Array<{ subjectId: string; displayName: string; role: string }>
      grants: Array<{ subject_id: string; active: number }>
    }>('/api/admin/cost-grants'),
  adminSaveCostGrant: (subjectId: string, active: boolean) =>
    api(`/api/admin/cost-grants/${encodeURIComponent(subjectId)}`, {
      method: 'PUT',
      body: JSON.stringify({ active }),
    }),
  hot: (category: string, windowDays: number, sort = 'score') =>
    api<HotResponse>(
      `/api/content/hot?category=${category}&windowDays=${windowDays}&sort=${sort}`,
    ),
  criticalChain: () => api<CriticalChainResponse>('/api/content/critical-chain'),
  mine: () => api<MineResponse>('/api/content/mine'),
  reviewQueue: () => api<ReviewResponse>('/api/content/review-queue'),
  transition: (type: string, id: string, action: string, reason?: string) =>
    api(`/api/content/${type}/${id}/transition`, {
      method: 'POST',
      body: JSON.stringify({ action, reason }),
    }),
  engage: (body: Record<string, unknown>) =>
    api('/api/content/engage', { method: 'POST', body: JSON.stringify(body) }),
  submitPractice: (body: Record<string, unknown>) =>
    api('/api/content/practices', { method: 'POST', body: JSON.stringify(body) }),
  submitNews: (body: Record<string, unknown>) =>
    api('/api/content/news', { method: 'POST', body: JSON.stringify(body) }),
}

export interface SessionUser {
  id: string
  displayName: string
  role: string
  permissions: string[]
  watermark: string
}

export interface Bootstrap {
  site: {
    name: string
    subtitle: string
    dataAsOf: string
    snapshotBatch: string
    exampleBanner: string
    groupVi: Record<string, string>
    brandNote?: string
  }
  nav: Array<{ id: string; label: string; href: string }>
  user: SessionUser | null
  ccpm: {
    configured: boolean
    url: string | null
    label: string
    localNote?: string
    officialConfigured?: boolean
    officialUrl?: string | null
    officialLabel?: string
    ssoConfigured: boolean
    ssoUrl: string | null
  }
  prisReference: { url: string; note: string }
}

export interface Metric {
  id: string
  label: string
  value: string | number
  unit: string
  provenance: Provenance
  meaning?: string
  visibility?: string
}

export interface Provenance {
  sourceLabel: string
  口径: string
  unit: string
  updatedAt: string
  snapshotBatch?: string
  referenceUrl?: string
  isExample: boolean
}

export interface AuthStatus {
  demoAuthEnabled: boolean
  user: SessionUser | null
  identities: Array<{ role: string; displayName: string; note: string }>
  notice: string
  sso: { configured: boolean; url: string | null; label: string }
}

export interface CatalogInfo {
  key: string
  batch: string | null
  dataAsOf: string | null
  source: string | null
  isExample: boolean
}

export interface GlobalUnitsResponse {
  items: GlobalUnit[]
  legend: {
    statuses: Array<{ id: string; label: string; color: string; motion: string }>
    reactors: Array<{ id: string; label: string; shape: string }>
  }
  durationRule: string
  exampleBanner: string
  catalog?: CatalogInfo
}

export interface GlobalUnit {
  id: string
  country: string
  name: string
  status: string
  reactor: string
  capacityMw: number
  startDate: string | null
  firstGridDate: string | null
  commercialDate: string | null
  decommissionDate: string | null
  durationMonths: number | null
  durationKind: 'final' | 'elapsed'
  lat: number
  lon: number
  model: string
  modelShort: string
  fcdDate: string | null
  provenance: Provenance
}

export interface DomesticRedResponse {
  series: string
  items: Array<Record<string, unknown>>
  top: Array<Record<string, unknown>>
  note: string
  nodeRule: string
  exampleBanner: string
  catalog?: CatalogInfo
}

export interface DomesticUnitsResponse {
  items: Array<Record<string, unknown>>
  redBoard: Array<Record<string, unknown>>
  columns: Record<string, string>
  note: string
  exampleBanner: string
  catalog?: CatalogInfo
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

export interface PlanMilestone {
  year: number
  label: string
  kind: 'first_construction' | 'first_commercial' | 'cutoff'
}

export interface PlanGroupProvenance {
  sourceLabel: string
  口径: string
  unit: string
  updatedAt: string
  snapshotBatch?: string
  isExample: boolean
  rule: string
  matchedSites?: string[]
  matchedUnitCount?: number
  actualSource?: string
}

export interface PlansResponse {
  years: number[]
  timezone: string
  defaultRule: string
  defaultWindow?: 'bridge10'
  defaultYears?: number[]
  cutoffYear: number
  actualCutoffYear: number
  actualAsOf: string
  groups: Array<{
    id: string
    label: string
    years: PlanYearCell[]
    approvalHistory?: PlanApprovalRecord[]
    provenance?: PlanGroupProvenance
  }>
  windows: {
    future5: number[]
    bridge10: number[]
    fullByScope: Record<string, number[]>
    full: number[]
  }
  firstYearByScope: Record<string, number>
  lastYearByScope: Record<string, number>
  firstYear: number
  lastYear: number
  milestones: Record<string, PlanMilestone[]>
  source: string | null
  sourceNote: string
  rules: Record<string, string>
  rulesByScope: Record<string, Record<string, string>>
  snapshotBatch: string
  dataAsOf: string
  exampleBanner: string
  catalog?: CatalogInfo
}

export interface HualongSummaryResponse {
  items: Array<{
    id: string
    label: string
    count: number
    completionPct: number
    status: string
  }>
  exampleBanner: string
  catalog?: CatalogInfo
}

export interface HualongResponse {
  group: string
  groups: Array<{ id: string; label: string }>
  items: Array<Record<string, unknown>>
  exampleBanner: string
  catalog?: CatalogInfo
}

export interface CostResponse {
  items: Array<Record<string, unknown>>
  axes: Record<string, string>
  watermark: string
  auditHint: string
  accessedAt: string
  exampleBanner: string
  catalog?: CatalogInfo
}

export interface PracticesResponse {
  items: Array<Record<string, unknown>>
  stages: string[]
  kinds: Array<{ id: string; label: string }>
  exampleBanner: string
  loginHint: string | null
}

export interface NewsResponse {
  items: Array<Record<string, unknown>>
  categories: string[]
  exampleBanner: string
  loginHint: string | null
}

export interface HotResponse {
  windowDays: number
  category: string
  categories: Array<{ id: string; label: string }>
  weights: Record<string, number>
  weightNote: string
  items: Array<Record<string, unknown>>
  exampleBanner: string
}

export interface TopicsResponse {
  items: Array<Record<string, unknown>>
  exampleBanner: string
}

export type MajorEventLevel = 'safety' | 'group_warning' | 'milestone'
export type MajorEventVisibility = 'public' | 'internal'
export type MajorEventPreset = '7d' | '15d' | '30d' | 'expired' | 'custom' | ''

export interface MajorEventItem {
  type: 'news' | 'practice'
  id: string
  title: string
  summary: string
  level: MajorEventLevel
  levelLabel: string
  visibility: MajorEventVisibility
  expiresAt: string | null
  category: string | null
  kind: string | null
  createdAt: string
  updatedAt: string
  href: string
  isExample: boolean
}

export interface MajorEventsResponse {
  items: MajorEventItem[]
  maxActive: number
  exampleBanner: string
  loginHint: string | null
}

export interface AdminMajorEventItem {
  type: 'news' | 'practice'
  id: string
  title: string
  summary: string
  status: string
  category: string | null
  kind: string | null
  authorDisplay: string | null
  createdAt: string
  updatedAt: string
  majorEvent: {
    enabled: boolean
    level: MajorEventLevel
    visibility: MajorEventVisibility
    expiresAt: string | null
    preset: MajorEventPreset
    expired: boolean
    active: boolean
  }
}

export interface AdminMajorEventsResponse {
  items: AdminMajorEventItem[]
  activeCount: number
  maxActive: number
  exampleBanner: string
}

export interface MajorEventUpdateInput {
  enabled?: boolean
  level?: MajorEventLevel
  visibility?: MajorEventVisibility
  preset?: Exclude<MajorEventPreset, ''>
  expiresAt?: string | null
}

export interface MajorEventUpdateResponse {
  ok: true
  type: 'news' | 'practice'
  id: string
  item: AdminMajorEventItem | null
  activeCount: number
  maxActive: number
  exampleBanner: string
}

export interface AdminOverview {
  user: SessionUser
  sections: {
    review: boolean
    content: boolean
    majorEvents?: boolean
    reports?: boolean
    methodology?: boolean
    catalog: boolean
    cost: boolean
    grants: boolean
    analytics?: boolean
  }
  counts?: { pending: number }
  exampleBanner: string
}

export interface CatalogMeta {
  batch: string | null
  dataAsOf: string | null
  source: string | null
  isExample: boolean
  updatedAt: string
  updatedBy: string | null
}

export interface PlansColumnDef {
  name: string
  label: string
  scopes: Array<'global' | 'china' | 'cgn'>
  required: string
  unit: string
  description: string
}

export interface PlansScopeColumnGuide extends PlansColumnDef {
  scopeLabel: string
}

export interface PlansSchema {
  columns: PlansColumnDef[]
  byScope: Record<'global' | 'china' | 'cgn', PlansScopeColumnGuide[]>
  headers: Record<'global' | 'china' | 'cgn', string[]>
  cutoffYear: number
  actualAsOf: string
  maxRows: number
  maxFileBytes: number
}

export interface ReactorBenchmarkResponse {
  items: ReactorBenchmarkItem[]
  groups: Array<{ id: ReactorBenchmarkGroupId; label: string; shortLabel: string }>
  viewer: { loggedIn: boolean; role: string | null }
  hiddenInternalCount: number
  defaults: { baselineId: string; selectedIds: string[] }
  visibilityNotice: string
  catalog: CatalogInfo
  exampleBanner: string
}

export interface ReactorBenchmarkSchema {
  key: string
  columns: ReactorBenchmarkColumnDef[]
  groups: Array<{ id: ReactorBenchmarkGroupId; label: string; shortLabel: string }>
  headers: string[]
  numericKeys: string[]
  numericDefs: ReactorBenchmarkColumnDef[]
  maxRows: number
  maxFileBytes: number
  visibilityOptions: Array<{ id: 'public' | 'internal'; label: string }>
}

export interface ReactorBenchmarkRowError {
  row: number
  column: string
  message: string
}

export interface ReactorBenchmarkImportPreview {
  format: 'xlsx' | 'xls' | 'csv'
  fileName?: string
  importedRows: number
  addedCount: number
  updatedCount: number
  unchangedCount: number
  totalCount: number
  errors: ReactorBenchmarkRowError[]
}

export interface ReactorBenchmarkImportResponse {
  ok: true
  committed: boolean
  saved: 'none' | 'draft'
  preview: ReactorBenchmarkImportPreview
  message?: string
  meta?: CatalogMeta
  importedRows?: number
  updatedCount?: number
  addedCount?: number
  totalCount?: number
  exampleBanner?: string
}

export interface ScheduleBenchmarkResponse {
  items: ScheduleBenchmarkItem[]
  groups: Array<{ id: ScheduleBenchmarkGroupId; label: string; shortLabel: string }>
  stages: Array<{ id: ScheduleBenchmarkStageKey; label: string; shortLabel: string; color: string }>
  milestones: Array<{ id: ScheduleBenchmarkMilestoneKey; label: string; shortLabel: string }>
  viewer: { loggedIn: boolean; role: string | null }
  hiddenInternalCount: number
  defaults: {
    baselineId: string
    selectedIds: string[]
    minSelected: number
    maxSelected: number
  }
  visibilityNotice: string
  ccpm: {
    connected: boolean
    targetUrl: string
    configuredOfficial: boolean
    configuredSystem: boolean
    readonly: boolean
    message: string
    checkedAt: string
  }
  catalog: CatalogInfo
  exampleBanner: string
}

export interface ScheduleBenchmarkSchema {
  key: string
  columns: ScheduleBenchmarkColumnDef[]
  groups: Array<{ id: ScheduleBenchmarkGroupId; label: string; shortLabel: string }>
  stages: Array<{ id: ScheduleBenchmarkStageKey; label: string; shortLabel: string; color: string }>
  milestones: Array<{ id: ScheduleBenchmarkMilestoneKey; label: string; shortLabel: string }>
  headers: string[]
  maxRows: number
  maxFileBytes: number
  visibilityOptions: Array<{ id: ScheduleBenchmarkVisibility; label: string }>
}

export interface ScheduleBenchmarkRowError {
  row: number
  column: string
  message: string
}

export interface ScheduleBenchmarkImportPreview {
  format: 'xlsx' | 'xls' | 'csv'
  fileName?: string
  importedRows: number
  addedCount: number
  updatedCount: number
  unchangedCount: number
  totalCount: number
  errors: ScheduleBenchmarkRowError[]
}

export interface ScheduleBenchmarkImportResponse {
  ok: true
  committed: boolean
  saved: 'none' | 'draft'
  preview: ScheduleBenchmarkImportPreview
  message?: string
  meta?: CatalogMeta
  importedRows?: number
  updatedCount?: number
  addedCount?: number
  totalCount?: number
  exampleBanner?: string
}

export interface AdminCatalogResponse {
  key: string
  published: { items: Array<Record<string, unknown>>; meta: CatalogMeta }
  draft: { items: Array<Record<string, unknown>>; meta: CatalogMeta } | null
  plansSchema?: PlansSchema
  reactorBenchmarkSchema?: ReactorBenchmarkSchema
  scheduleBenchmarkSchema?: ScheduleBenchmarkSchema
}

export interface CatalogBatchItem {
  id: string
  key: string
  batch: string
  dataAsOf: string | null
  source: string | null
  isExample: boolean
  action: string
  note: string | null
  at: string
  by: string | null
}

export interface AdminAuditItem {
  id: string
  at: string
  actorId: string | null
  action: string
  detail: Record<string, unknown>
}

export interface TopicMetricItem {
  label: string
  chartType: 'compare' | 'arc' | 'ring'
  beforeValue?: number
  afterValue?: number
  value?: number
  unit: string
  deltaText?: string
}

export interface TopicStepItem {
  title: string
  tag: string
  detail?: string
}

export interface TopicAttachmentItem {
  name: string
  ext: string
  sizeText: string
}

export interface AdminTopicItem {
  id: string
  title: string
  summary: string
  applicability: string
  boundary: string
  body: string
  relatedPracticeIds: string[]
  stageId?: string
  metrics?: TopicMetricItem[]
  steps?: TopicStepItem[]
  heroIcon?: string
  heroImageData?: string | null
  attachments?: TopicAttachmentItem[]
  status: string
  isExample: boolean
  isSeed: boolean
  updatedAt: string
  updatedBy: string | null
}

export interface TopicContentInput {
  title: string
  summary: string
  applicability: string
  boundary: string
  body: string
  relatedPracticeIds: string[]
  stageId?: string
  metrics?: TopicMetricItem[]
  steps?: TopicStepItem[]
  heroIcon?: string
  heroImageData?: string | null
  attachments?: TopicAttachmentItem[]
}

export interface CsvImportResponse {
  ok: true
  importedRows: number
  updatedCount: number
  addedCount: number
  totalCount: number
  meta: CatalogMeta
  scope?: string
  format?: 'xlsx' | 'xls' | 'csv'
  fileName?: string
  forecastCount?: number
  approvalCount?: number
}

export interface AdminAnalyticsResponse {
  days: number
  kpis: {
    uv: number
    pv: number
    avgActiveSeconds: number
    topRoute: string
    topRouteLabel: string
    topRouteSharePct: number
    topRouteAvgSeconds: number
  }
  series: Array<{ date: string; pv: number; uv: number }>
  heatmap: number[][]
  pages: Array<{
    route: string
    label: string
    pv: number
    uv: number
    avgActiveSeconds: number
  }>
  departments: Array<{ dept: string; uv: number; pct: number }>
  canViewDetails: boolean
  details: Array<{
    id: string
    userDisplay: string
    dept: string
    route: string
    routeLabel: string
    enterAt: string
    activeSeconds: number
    isSensitive: boolean
    ipMasked: string
  }>
  exampleBanner: string
}

export interface AdminPracticeListItem {
  id: string
  title: string
  kind: string
  status: string
  updatedAt: string
  authorDisplay: string | null
  rejectReason: string | null
}

export interface AdminPracticeDetail {
  id: string
  title: string
  kind: string
  stageTags: string[]
  problem: string
  approach: string
  conditions: string
  effect: string
  sourceType: string
  authorDisplay: string | null
  status: string
  rejectReason: string | null
  likeCount: number
  commentCount: number
  relatedTopicId: string | null
  updatedAt: string
}

export interface PracticeEditInput {
  title: string
  kind: 'experience' | 'good_practice'
  stageTags: string[]
  problem: string
  approach: string
  conditions: string
  effect: string
  sourceType: string
}

export interface AdminNewsListItem {
  id: string
  title: string
  category: string
  status: string
  updatedAt: string
  submitterDisplay: string | null
  rejectReason: string | null
}

export interface AdminNewsDetail {
  id: string
  category: string
  title: string
  summary: string
  sourceUrl: string | null
  sourceLabel: string
  submitterDisplay: string | null
  status: string
  rejectReason: string | null
  likeCount: number
  commentCount: number
  updatedAt: string
}

export interface NewsEditInput {
  category: string
  title: string
  summary: string
  sourceLabel: string
  sourceUrl: string | null
}

export interface CriticalChainResponse {
  tabs: Array<{ id: string; label: string }>
  theory: Record<string, unknown>
  method: Record<string, unknown>
  effect: Record<string, unknown>
  cases: Array<Record<string, unknown>>
  exampleBanner: string
}

export interface MineResponse {
  practices: Array<Record<string, unknown>>
  news: Array<Record<string, unknown>>
  comments: Array<Record<string, unknown>>
}

export interface ReportsResponse {
  items: ReportCard[]
  total: number
  categories: Array<{ id: ReportCategory; label: string }>
  years: number[]
  orgs: string[]
  watermark: string | null
  exampleBanner: string
  loginHint: string | null
}

export interface ReportDetailResponse {
  item: ReportDetail
  watermark: string | null
  exampleBanner: string
}

export interface ReportStructuredPreviewResponse {
  previewMode: 'structured'
  report: ReportDetail
  watermark: string | null
  notice: string
  exampleBanner: string
}

export interface ReportInput {
  title: string
  category: ReportCategory
  org: string
  publishYear: number
  pageCount: number
  visibility: ReportVisibility
  summary: string
  highlights: string[]
  benchmarkItems?: ReportBenchmarkItem[]
  body?: string
  fileFormat?: string
  fileName?: string
  fileBase64?: string
}

export interface AdminReportsResponse {
  items: ReportAdminItem[]
  exampleBanner: string
}

export interface AdminReportResponse {
  item: ReportAdminItem
  exampleBanner: string
}

export interface AdminCreateReportResponse {
  ok: true
  id: string
  item: ReportAdminItem
}

export interface AdminReportTransitionResponse {
  ok: true
  id: string
  status: ReportStatus
  item: ReportAdminItem
}

export interface ReviewResponse {
  practices: Array<Record<string, unknown>>
  news: Array<Record<string, unknown>>
  comments: Array<Record<string, unknown>>
  exampleBanner: string
}
