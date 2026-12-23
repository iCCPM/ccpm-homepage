import { useEffect, useMemo, useRef, useState } from 'react'
import * as XLSX from 'xlsx'
import {
  client,
  type AdminCatalogResponse,
  type CatalogBatchItem,
  type CatalogMeta,
  type ScheduleBenchmarkImportPreview,
  type ScheduleBenchmarkItem,
  type ScheduleBenchmarkRowError,
} from '../api/client'
import {
  SCHEDULE_BENCHMARK_COLUMN_DEFS,
  SCHEDULE_BENCHMARK_GROUPS,
  SCHEDULE_BENCHMARK_HEADERS,
  SCHEDULE_BENCHMARK_IMPORT_MAX_FILE_BYTES,
  SCHEDULE_BENCHMARK_KEY,
  SCHEDULE_BENCHMARK_MAX_ITEMS,
  SCHEDULE_BENCHMARK_MILESTONES,
  SCHEDULE_BENCHMARK_STAGES,
  SCHEDULE_BENCHMARK_STAGE_IDS,
  emptyScheduleBenchmarkItem,
  formatScheduleGroupText,
  scheduleStageLabel,
  scheduleVisibilityLabel,
} from '../../shared/schedule-benchmark'
import type {
  ScheduleBenchmarkColumnKey,
  ScheduleBenchmarkGroupId,
  ScheduleBenchmarkMilestoneKey,
  ScheduleBenchmarkStageKey,
  ScheduleBenchmarkVisibility,
} from '../../shared/schedule-benchmark'

type SetMsg = (message: string) => void

interface WorkDraft {
  key: string
  id: string
  name: string
  stage: ScheduleBenchmarkStageKey
  durationMonths: string
}

interface RowDraft {
  key: string
  id: string
  name: string
  visibility: ScheduleBenchmarkVisibility
  groupIds: ScheduleBenchmarkGroupId[]
  version: string
  updatedAt: string
  totalMonths: string
  stages: Record<ScheduleBenchmarkStageKey, string>
  milestones: Record<ScheduleBenchmarkMilestoneKey, string>
  works: WorkDraft[]
  note: string
}

interface FieldIssue {
  field: string
  column: string
  message: string
}

type PendingConfirm = null | 'refresh' | 'import'

const DEF_BY_KEY: Record<string, { csvHeader: string; label: string }> = Object.fromEntries(
  SCHEDULE_BENCHMARK_COLUMN_DEFS.map((col) => [
    String(col.key),
    { csvHeader: col.csvHeader, label: col.label },
  ]),
)

const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/

function isStageKey(value: unknown): value is ScheduleBenchmarkStageKey {
  return value === 'civil' || value === 'install' || value === 'commission'
}

let seq = 0
function nextKey(prefix: string): string {
  seq += 1
  return `${prefix}-${seq}`
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function toDraft(raw: Record<string, unknown>): RowDraft {
  const base = emptyScheduleBenchmarkItem(textOf(raw.id), textOf(raw.name))
  const stagesRaw =
    raw.stages && typeof raw.stages === 'object' ? (raw.stages as Record<string, unknown>) : raw
  const msRaw =
    raw.milestones && typeof raw.milestones === 'object'
      ? (raw.milestones as Record<string, unknown>)
      : raw
  const groups: ScheduleBenchmarkGroupId[] = []
  if (Array.isArray(raw.groupIds)) {
    for (const g of raw.groupIds) {
      if (SCHEDULE_BENCHMARK_GROUPS.some((x) => x.id === g) && !groups.includes(g as ScheduleBenchmarkGroupId)) {
        groups.push(g as ScheduleBenchmarkGroupId)
      }
    }
  }
  const stages = {} as Record<ScheduleBenchmarkStageKey, string>
  for (const stage of SCHEDULE_BENCHMARK_STAGE_IDS) {
    stages[stage] = textOf(stagesRaw[stage])
  }
  const milestones = {} as Record<ScheduleBenchmarkMilestoneKey, string>
  for (const ms of SCHEDULE_BENCHMARK_MILESTONES) {
    milestones[ms.id] = textOf(msRaw[ms.id])
  }
  const worksRaw = Array.isArray(raw.criticalWorks) ? raw.criticalWorks : []
  const works: WorkDraft[] = []
  for (const w of worksRaw) {
    if (!w || typeof w !== 'object') continue
    const wr = w as Record<string, unknown>
    works.push({
      key: nextKey('sbw'),
      id: textOf(wr.id),
      name: textOf(wr.name),
      stage: isStageKey(wr.stage) ? wr.stage : 'civil',
      durationMonths: textOf(wr.durationMonths),
    })
  }
  return {
    key: nextKey('sb'),
    id: textOf(raw.id),
    name: textOf(raw.name),
    visibility: raw.visibility === 'internal' ? 'internal' : 'public',
    groupIds: groups.length > 0 ? groups : [...base.groupIds],
    version: textOf(raw.version),
    updatedAt: textOf(raw.updatedAt),
    totalMonths: textOf(raw.totalMonths),
    stages,
    milestones,
    works,
    note: textOf(raw.note),
  }
}

function emptyDraft(id: string, name: string): RowDraft {
  const base = emptyScheduleBenchmarkItem(id, name, new Date().toISOString().slice(0, 10))
  const row = toDraft(base as unknown as Record<string, unknown>)
  return row
}

function parsePositive(raw: string): { value: number | null; error?: string } {
  const text = String(raw ?? '').trim()
  if (text === '') return { value: null, error: '必填' }
  if (!NUM_RE.test(text)) return { value: null, error: `「${text}」不是合法数字` }
  const num = Number(text)
  if (!Number.isFinite(num)) return { value: null, error: '需为有限数字' }
  if (num <= 0) return { value: null, error: '需为大于 0 的数字' }
  if (num > 240) return { value: null, error: '超出合理范围（≤240）' }
  return { value: num }
}

function isValidDateText(text: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!m) return false
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return false
  const dt = new Date(Date.UTC(y, mo - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d
}

function validateRow(row: RowDraft): { item: ScheduleBenchmarkItem | null; issues: FieldIssue[] } {
  const issues: FieldIssue[] = []
  const push = (field: string, message: string) => {
    issues.push({ field, column: DEF_BY_KEY[field]?.csvHeader || field, message })
  }

  const id = row.id.trim()
  if (!id) push('id', '计划编号必填')
  else if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) {
    push('id', '仅支持 1–64 位字母、数字、短横线或下划线，且以字母或数字开头')
  }
  const name = row.name.trim()
  if (!name) push('name', '计划名称必填')
  else if (name.length > 100) push('name', '长度不能超过 100 字')
  if (row.groupIds.length === 0) push('groupIds', '至少选择 1 个计划分组')
  const version = row.version.trim()
  if (!version) push('version', '版本必填')
  else if (version.length > 30) push('version', '长度不能超过 30 字')
  const updatedAt = row.updatedAt.trim()
  if (!updatedAt) push('updatedAt', '更新时间必填（YYYY-MM-DD）')
  else if (!isValidDateText(updatedAt)) push('updatedAt', '需为 YYYY-MM-DD 格式的有效日期')
  const note = row.note.trim()
  if (note.length > 300) push('note', '长度不能超过 300 字')

  const totalParsed = parsePositive(row.totalMonths)
  if (totalParsed.error) push('totalMonths', totalParsed.error)

  const stageValues: Partial<Record<ScheduleBenchmarkStageKey, number>> = {}
  const stageOk: Partial<Record<ScheduleBenchmarkStageKey, boolean>> = {}
  for (const stage of SCHEDULE_BENCHMARK_STAGE_IDS) {
    const parsed = parsePositive(row.stages[stage])
    if (parsed.error) {
      push(stage, parsed.error)
      stageOk[stage] = false
    } else {
      stageValues[stage] = parsed.value as number
      stageOk[stage] = true
    }
  }
  if (totalParsed.value != null && stageOk.civil && stageOk.install && stageOk.commission) {
    const sum = (stageValues.civil || 0) + (stageValues.install || 0) + (stageValues.commission || 0)
    if (Math.abs(sum - totalParsed.value) > 0.001) {
      push('totalMonths', `需等于土建 + 安装 + 调试之和（当前三阶段合计 ${Math.round(sum * 100) / 100} 月）`)
    }
  }

  const msValues: Partial<Record<ScheduleBenchmarkMilestoneKey, number>> = {}
  const msOk: Partial<Record<ScheduleBenchmarkMilestoneKey, boolean>> = {}
  for (const ms of SCHEDULE_BENCHMARK_MILESTONES) {
    const parsed = parsePositive(row.milestones[ms.id])
    if (parsed.error) {
      push(ms.id, parsed.error)
      msOk[ms.id] = false
    } else {
      msValues[ms.id] = parsed.value as number
      msOk[ms.id] = true
    }
  }
  const allMsOk = SCHEDULE_BENCHMARK_MILESTONES.every((ms) => msOk[ms.id])
  if (allMsOk) {
    for (let i = 1; i < SCHEDULE_BENCHMARK_MILESTONES.length; i++) {
      const cur = SCHEDULE_BENCHMARK_MILESTONES[i]
      const prev = SCHEDULE_BENCHMARK_MILESTONES[i - 1]
      if ((msValues[cur.id] as number) <= (msValues[prev.id] as number)) {
        push(cur.id, `需大于「${prev.label}」（5 个里程碑需严格递增）`)
      }
    }
    if (
      totalParsed.value != null &&
      Math.abs((msValues.cod as number) - totalParsed.value) > 0.001
    ) {
      push('cod', '需等于总工期')
    }
  }

  const works: ScheduleBenchmarkItem['criticalWorks'] = []
  const usedWorkIds = new Set<string>()
  if (row.works.length === 0) push('criticalWorks', '至少填写 1 项关键路径工作')
  const stageWorkSums: Record<ScheduleBenchmarkStageKey, number> = { civil: 0, install: 0, commission: 0 }
  const stageWorkCount: Record<ScheduleBenchmarkStageKey, number> = { civil: 0, install: 0, commission: 0 }
  row.works.forEach((w, idx) => {
    const wName = w.name.trim()
    if (!wName) {
      push('criticalWorks', `第 ${idx + 1} 项工作缺少名称`)
      return
    }
    if (wName.length > 80) {
      push('criticalWorks', `第 ${idx + 1} 项工作「${wName}」名称超过 80 字`)
      return
    }
    const dur = parsePositive(w.durationMonths)
    if (dur.error || dur.value == null) {
      push('criticalWorks', `第 ${idx + 1} 项工作「${wName}」时长${dur.error || '不合法'}`)
      return
    }
    let wid = w.id.trim()
    if (!wid || wid.length > 64 || usedWorkIds.has(wid)) wid = `w-${idx + 1}`
    while (usedWorkIds.has(wid)) wid = `${wid}x`
    usedWorkIds.add(wid)
    works.push({ id: wid, name: wName, stage: w.stage, durationMonths: dur.value })
    stageWorkSums[w.stage] += dur.value
    stageWorkCount[w.stage] += 1
  })
  if (row.works.length > 0) {
    for (const stage of SCHEDULE_BENCHMARK_STAGE_IDS) {
      if (stageWorkCount[stage] === 0) {
        push('criticalWorks', `每个阶段至少需 1 项工作，「${scheduleStageLabel(stage)}」阶段缺失`)
        continue
      }
      if (stageOk[stage]) {
        const diff = stageWorkSums[stage] - (stageValues[stage] as number)
        if (Math.abs(diff) > 0.001) {
          push(
            stage,
            `需等于该阶段关键路径工作耗时之和（当前工作合计 ${Math.round(stageWorkSums[stage] * 100) / 100} 月）`,
          )
        }
      }
    }
  }

  if (issues.length > 0) return { item: null, issues }

  return {
    item: {
      id,
      name,
      groupIds: [...row.groupIds],
      version,
      updatedAt,
      totalMonths: totalParsed.value as number,
      stages: {
        civil: stageValues.civil as number,
        install: stageValues.install as number,
        commission: stageValues.commission as number,
      },
      milestones: {
        dome: msValues.dome as number,
        coldTest: msValues.coldTest as number,
        hotTest: msValues.hotTest as number,
        fuelLoad: msValues.fuelLoad as number,
        cod: msValues.cod as number,
      },
      criticalWorks: works,
      visibility: row.visibility === 'internal' ? 'internal' : 'public',
      note,
    },
    issues,
  }
}

function draftToExportRow(row: RowDraft): Array<string | number> {
  const numOrRaw = (raw: string): string | number => {
    const text = raw.trim()
    if (text === '') return ''
    return NUM_RE.test(text) ? Number(text) : text
  }
  return SCHEDULE_BENCHMARK_COLUMN_DEFS.map((col) => {
    const key = col.key as ScheduleBenchmarkColumnKey
    if (key === 'id') return row.id.trim()
    if (key === 'name') return row.name.trim()
    if (key === 'visibility') return scheduleVisibilityLabel(row.visibility)
    if (key === 'groupIds') return formatScheduleGroupText(row.groupIds)
    if (key === 'version') return row.version.trim()
    if (key === 'updatedAt') return row.updatedAt.trim()
    if (key === 'totalMonths') return numOrRaw(row.totalMonths)
    if (key === 'civil' || key === 'install' || key === 'commission') return numOrRaw(row.stages[key])
    if (
      key === 'dome' ||
      key === 'coldTest' ||
      key === 'hotTest' ||
      key === 'fuelLoad' ||
      key === 'cod'
    ) {
      return numOrRaw(row.milestones[key])
    }
    if (key === 'criticalWorks') {
      return row.works
        .filter((w) => w.name.trim() !== '')
        .map((w) => `${w.name.trim()}@${scheduleStageLabel(w.stage)}@${w.durationMonths.trim()}`)
        .join(';')
    }
    if (key === 'note') return row.note.trim()
    return ''
  })
}

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function dateText(value: unknown): string {
  const s = textOf(value)
  if (!s) return '—'
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return s
  return DATE_TIME_FORMATTER.format(d)
}

const ACTION_LABELS: Record<string, string> = {
  publish: '发布',
  activate: '切回批次',
  save_draft: '保存草稿',
  draft_save: '保存草稿',
  catalog_csv_import: 'Excel/CSV 导入草稿',
}

function actionLabel(action: string): string {
  return ACTION_LABELS[action] || action || '—'
}

function extractRowErrors(e: unknown): ScheduleBenchmarkRowError[] {
  const err = e as { data?: unknown }
  const data = (err?.data || {}) as { errors?: unknown }
  if (!Array.isArray(data.errors)) return []
  return data.errors.filter(
    (item): item is ScheduleBenchmarkRowError =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as ScheduleBenchmarkRowError).message === 'string',
  )
}

export function AdminScheduleBenchmarkTab({ setMsg }: { setMsg: SetMsg }) {
  const [data, setData] = useState<AdminCatalogResponse | null>(null)
  const [items, setItems] = useState<RowDraft[]>([])
  const [selectedKey, setSelectedKey] = useState('')
  const [metaBatch, setMetaBatch] = useState('')
  const [metaDataAsOf, setMetaDataAsOf] = useState('')
  const [metaSource, setMetaSource] = useState('')
  const [metaIsExample, setMetaIsExample] = useState(true)
  const [publishNote, setPublishNote] = useState('')
  const [batches, setBatches] = useState<CatalogBatchItem[]>([])
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [search, setSearch] = useState('')
  const [visFilter, setVisFilter] = useState<'all' | 'public' | 'internal'>('all')
  const [groupFilter, setGroupFilter] = useState<'all' | ScheduleBenchmarkGroupId>('all')
  const [confirmBatchId, setConfirmBatchId] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm>(null)

  const [importOpen, setImportOpen] = useState(false)
  const [uploadFile, setUploadFile] = useState<{ name: string; base64: string; size: number } | null>(
    null,
  )
  const [importPreview, setImportPreview] = useState<ScheduleBenchmarkImportPreview | null>(null)
  const [importErrors, setImportErrors] = useState<ScheduleBenchmarkRowError[]>([])
  const [importErrorText, setImportErrorText] = useState('')
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const selected = useMemo(() => items.find((row) => row.key === selectedKey) || null, [items, selectedKey])

  const applyCatalog = (r: AdminCatalogResponse, keepId?: string) => {
    const source = r.draft ?? r.published
    const rows = (source.items as unknown as Array<Record<string, unknown>>).map(toDraft)
    const target =
      (keepId ? rows.find((row) => row.id === keepId) : undefined) || rows[0] || null
    setData(r)
    setItems(rows)
    setSelectedKey(target ? target.key : '')
    setConfirmDelete(false)
    setConfirmBatchId('')
    setPendingConfirm(null)
    setDirty(false)
    const draftMeta = r.draft ? r.draft.meta : null
    const pubMeta = r.published.meta
    if (draftMeta) {
      setMetaBatch(draftMeta.batch ?? '')
      setMetaDataAsOf(draftMeta.dataAsOf ?? '')
      setMetaSource(draftMeta.source ?? '')
      setMetaIsExample(Boolean(draftMeta.isExample))
    } else {
      const baseBatch = pubMeta.batch ? pubMeta.batch.replace(/(?:-DRAFT)+$/, '') : ''
      setMetaBatch(baseBatch ? `${baseBatch}-DRAFT` : '')
      setMetaDataAsOf(pubMeta.dataAsOf ?? '')
      setMetaSource(pubMeta.source ?? '')
      setMetaIsExample(pubMeta.isExample ?? true)
    }
  }

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([
      client.adminCatalog(SCHEDULE_BENCHMARK_KEY),
      client.adminCatalogBatches(SCHEDULE_BENCHMARK_KEY),
    ])
      .then(([cat, batchRes]) => {
        if (cancelled) return
        applyCatalog(cat)
        setBatches(batchRes.items)
      })
      .catch((e: Error) => {
        if (!cancelled) setMsg(e.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!dirty) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  const reload = (keepId?: string) =>
    Promise.all([
      client.adminCatalog(SCHEDULE_BENCHMARK_KEY),
      client.adminCatalogBatches(SCHEDULE_BENCHMARK_KEY),
    ]).then(([cat, batchRes]) => {
      applyCatalog(cat, keepId)
      setBatches(batchRes.items)
    })

  const doRefresh = () => {
    setPendingConfirm(null)
    setMsg('')
    setLoading(true)
    reload(selected?.id)
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setLoading(false))
  }

  const handleRefresh = () => {
    if (loading || working) return
    if (dirty) {
      setPendingConfirm('refresh')
      return
    }
    doRefresh()
  }

  const metaPayload = () => {
    const meta: { batch?: string; dataAsOf?: string; source?: string; isExample?: boolean } = {
      isExample: metaIsExample,
    }
    if (metaBatch.trim()) meta.batch = metaBatch.trim()
    if (metaDataAsOf.trim()) meta.dataAsOf = metaDataAsOf.trim()
    if (metaSource.trim()) meta.source = metaSource.trim()
    return meta
  }

  const liveIssues = useMemo<FieldIssue[]>(() => {
    if (!selected) return []
    const { issues } = validateRow(selected)
    const trimmedId = selected.id.trim()
    if (trimmedId && items.filter((row) => row.id.trim() === trimmedId).length > 1) {
      if (!issues.some((it) => it.field === 'id')) {
        issues.push({ field: 'id', column: '计划编号', message: `计划编号「${trimmedId}」与其他计划重复` })
      }
    }
    return issues
  }, [selected, items])

  const collectAll = ():
    | { ok: true; items: ScheduleBenchmarkItem[] }
    | { ok: false; message: string } => {
    if (items.length > SCHEDULE_BENCHMARK_MAX_ITEMS) {
      return { ok: false, message: `进度计划条目数量不能超过 ${SCHEDULE_BENCHMARK_MAX_ITEMS} 条` }
    }
    const out: ScheduleBenchmarkItem[] = []
    const problems: string[] = []
    const seen = new Map<string, number>()
    let firstBadKey = ''
    items.forEach((row, idx) => {
      const label = row.name.trim() || row.id.trim() || '未命名'
      const validated = validateRow(row)
      if (validated.issues.length > 0 || !validated.item) {
        if (!firstBadKey) firstBadKey = row.key
        const first = validated.issues[0]
        problems.push(
          `第 ${idx + 1} 条（${label}）：${first ? first.message : '格式不合法'}${
            validated.issues.length > 1 ? ` 等 ${validated.issues.length} 项` : ''
          }`,
        )
        return
      }
      const dupAt = seen.get(validated.item.id)
      if (dupAt !== undefined) {
        if (!firstBadKey) firstBadKey = row.key
        problems.push(`第 ${idx + 1} 条计划编号「${validated.item.id}」与第 ${dupAt} 条重复`)
        return
      }
      seen.set(validated.item.id, idx + 1)
      out.push(validated.item)
    })
    if (problems.length > 0) {
      if (firstBadKey) setSelectedKey(firstBadKey)
      return {
        ok: false,
        message: `进度计划校验未通过（共 ${problems.length} 项）：${problems[0]}${
          problems.length > 1 ? ' 等' : ''
        }`,
      }
    }
    return { ok: true, items: out }
  }

  const saveDraft = () => {
    if (working) return
    const checked = collectAll()
    if (!checked.ok) {
      setMsg(checked.message)
      return
    }
    setWorking(true)
    setMsg('')
    client
      .adminSaveCatalogDraft(SCHEDULE_BENCHMARK_KEY, checked.items, metaPayload())
      .then((r) => {
        setDirty(false)
        setPendingConfirm(null)
        setMsg(
          `进度计划对标草稿已保存（批次 ${r.meta.batch ?? '—'}，共 ${checked.items.length} 份计划）。保存草稿不替换前台，发布后才生效。`,
        )
        return reload(selected?.id)
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setWorking(false))
  }

  const publish = () => {
    if (working) return
    const checked = collectAll()
    if (!checked.ok) {
      setMsg(checked.message)
      return
    }
    setWorking(true)
    setMsg('')
    const note = publishNote.trim() || undefined
    client
      .adminSaveCatalogDraft(SCHEDULE_BENCHMARK_KEY, checked.items, metaPayload())
      .then(() => client.adminPublishCatalog(SCHEDULE_BENCHMARK_KEY, note))
      .then((r) => {
        setDirty(false)
        setPublishNote('')
        setPendingConfirm(null)
        setMsg(`已发布进度计划对标新批次（${r.meta.batch ?? '—'}），前台已替换为本次发布内容。`)
        return reload(selected?.id)
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setWorking(false))
  }

  const addNewItem = () => {
    const base = `plan-new-${Date.now().toString().slice(-4)}`
    let id = base
    let n = 1
    while (items.some((row) => row.id.trim() === id)) {
      n += 1
      id = `${base}-${n}`
    }
    const row = emptyDraft(id, `新进度计划 ${id.slice(-4)}`)
    setItems((prev) => [row, ...prev])
    setSelectedKey(row.key)
    setSearch('')
    setVisFilter('all')
    setGroupFilter('all')
    setConfirmDelete(false)
    setDirty(true)
    setMsg(`已新增空白进度计划 ${id}，请填写分组、工期、里程碑与关键路径工作后保存草稿或发布新批次`)
  }

  const updateSelected = (updater: (row: RowDraft) => RowDraft) => {
    if (!selected) return
    const key = selected.key
    setItems((prev) => prev.map((row) => (row.key === key ? updater(row) : row)))
    setDirty(true)
  }

  const toggleGroup = (gid: ScheduleBenchmarkGroupId) => {
    updateSelected((row) => {
      const exists = row.groupIds.includes(gid)
      const next = exists ? row.groupIds.filter((x) => x !== gid) : [...row.groupIds, gid]
      return { ...row, groupIds: next }
    })
  }

  const updateStage = (stage: ScheduleBenchmarkStageKey, value: string) => {
    updateSelected((row) => ({ ...row, stages: { ...row.stages, [stage]: value } }))
  }

  const updateMilestone = (ms: ScheduleBenchmarkMilestoneKey, value: string) => {
    updateSelected((row) => ({ ...row, milestones: { ...row.milestones, [ms]: value } }))
  }

  const updateWork = (key: string, patch: Partial<WorkDraft>) => {
    updateSelected((row) => ({
      ...row,
      works: row.works.map((w) => (w.key === key ? { ...w, ...patch } : w)),
    }))
  }

  const addWork = () => {
    updateSelected((row) => ({
      ...row,
      works: [...row.works, { key: nextKey('sbw'), id: '', name: '', stage: 'civil', durationMonths: '' }],
    }))
  }

  const removeWork = (key: string) => {
    updateSelected((row) => ({ ...row, works: row.works.filter((w) => w.key !== key) }))
  }

  const deleteSelected = () => {
    if (!selected) return
    const idx = items.findIndex((row) => row.key === selected.key)
    const nextItems = items.filter((row) => row.key !== selected.key)
    const fallback = nextItems[Math.min(idx, nextItems.length - 1)] || null
    setItems(nextItems)
    setSelectedKey(fallback ? fallback.key : '')
    setConfirmDelete(false)
    setDirty(true)
    setMsg(`已删除计划「${selected.name || selected.id || '未命名'}」，请保存草稿并发布后生效`)
  }

  const exportEditingXlsx = () => {
    if (items.length === 0) {
      setMsg('当前没有可导出的进度计划数据')
      return
    }
    const sheet = XLSX.utils.aoa_to_sheet([[...SCHEDULE_BENCHMARK_HEADERS], ...items.map(draftToExportRow)])
    sheet['!cols'] = SCHEDULE_BENCHMARK_COLUMN_DEFS.map((col) => {
      if (col.key === 'id') return { wch: 16 }
      if (col.key === 'name') return { wch: 30 }
      if (col.key === 'groupIds') return { wch: 32 }
      if (col.key === 'criticalWorks') return { wch: 72 }
      if (col.key === 'note') return { wch: 44 }
      return { wch: Math.max(16, col.csvHeader.length + 4) }
    })
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, sheet, '进度计划对标')
    const stamp = new Date().toISOString().slice(0, 10)
    const filename = `schedule-benchmark-edit-${stamp}.xlsx`
    XLSX.writeFile(wb, filename)
    setMsg(
      `已导出当前编辑态 ${filename}（共 ${items.length} 份计划）。该文件可直接通过上方上传导入回写草稿。`,
    )
  }

  const onPickFile = (file: File | null, input?: HTMLInputElement | null) => {
    if (!file) return
    const extMatch = /\.([a-zA-Z0-9]+)$/.exec(file.name)
    const ext = extMatch ? extMatch[1].toLowerCase() : ''
    if (ext !== 'xlsx' && ext !== 'xls' && ext !== 'csv') {
      setMsg('仅支持 .xlsx、.xls 与 .csv 文件，已拦截非法文件格式')
      if (input) input.value = ''
      return
    }
    const maxBytes =
      data?.scheduleBenchmarkSchema?.maxFileBytes ?? SCHEDULE_BENCHMARK_IMPORT_MAX_FILE_BYTES
    if (file.size > maxBytes) {
      setMsg(
        `文件大小超过上限 ${Math.round(maxBytes / 1024)} KB（当前 ${Math.max(1, Math.round(file.size / 1024))} KB），请拆分后重试`,
      )
      if (input) input.value = ''
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const comma = result.indexOf(',')
      const base64 = comma >= 0 ? result.slice(comma + 1) : ''
      if (!base64) {
        setMsg('读取本地文件失败，请重试')
        return
      }
      setUploadFile({ name: file.name, base64, size: file.size })
      setImportPreview(null)
      setImportErrors([])
      setImportErrorText('')
      setMsg(`已选择本地文件 ${file.name}（${Math.max(1, Math.round(file.size / 1024))} KB），请点击「上传校验并预览差异」。`)
    }
    reader.onerror = () => setMsg('读取本地文件失败，请重试')
    reader.readAsDataURL(file)
    if (input) input.value = ''
  }

  const doImport = (commit: boolean, skipDirtyGuard = false) => {
    if (working) return
    if (!uploadFile) {
      setMsg('请先选择本地 .xlsx / .xls / .csv 文件（可先点击「导出当前编辑态 .xlsx」修改后回导）')
      return
    }
    if (commit && dirty && !skipDirtyGuard) {
      setPendingConfirm('import')
      return
    }
    setPendingConfirm(null)
    setWorking(true)
    setMsg('')
    setImportErrors([])
    setImportErrorText('')
    client
      .adminImportScheduleBenchmark({
        fileName: uploadFile.name,
        fileBase64: uploadFile.base64,
        commit,
        meta: metaPayload(),
      })
      .then((res) => {
        setImportPreview(res.preview)
        if (commit) {
          setDirty(false)
          setUploadFile(null)
          setImportPreview(null)
          setImportErrors([])
          setImportErrorText('')
          setMsg(
            `导入校验通过并已写入草稿：共 ${res.preview.importedRows} 行（新增 ${res.preview.addedCount} 份、更新 ${res.preview.updatedCount} 份、未变化 ${res.preview.unchangedCount} 份，当前草稿共 ${res.preview.totalCount} 份）。草稿不影响前台，确认无误后点击「发布新批次」生效。`,
          )
          return reload(selected?.id)
        }
        setMsg(
          `校验通过（预览未写入）：共 ${res.preview.importedRows} 行（预计新增 ${res.preview.addedCount} 份、更新 ${res.preview.updatedCount} 份、未变化 ${res.preview.unchangedCount} 份，合并后共 ${res.preview.totalCount} 份）。确认无误后点击「确认写入草稿」。`,
        )
        return undefined
      })
      .catch((e: Error) => {
        const rowErrors = extractRowErrors(e)
        setImportPreview(null)
        setImportErrors(rowErrors)
        setImportErrorText(e.message || String(e))
        setMsg(e.message || String(e))
      })
      .finally(() => setWorking(false))
  }

  const executeActivate = (batch: CatalogBatchItem) => {
    if (working) return
    setWorking(true)
    setMsg('')
    setConfirmBatchId('')
    client
      .adminActivateBatch(SCHEDULE_BENCHMARK_KEY, batch.id)
      .then((r) => {
        setDirty(false)
        setPendingConfirm(null)
        setMsg(`已切回批次 ${r.meta.batch ?? batch.batch}，前台已替换为该批次内容。`)
        return reload(selected?.id)
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setWorking(false))
  }

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((row) => {
      if (visFilter !== 'all' && row.visibility !== visFilter) return false
      if (groupFilter !== 'all' && !row.groupIds.includes(groupFilter)) return false
      if (!q) return true
      return `${row.id} ${row.name} ${row.version} ${row.updatedAt}`.toLowerCase().includes(q)
    })
  }, [items, search, visFilter, groupFilter])

  const stageSums = useMemo(() => {
    const sums: Record<ScheduleBenchmarkStageKey, { total: number; count: number }> = {
      civil: { total: 0, count: 0 },
      install: { total: 0, count: 0 },
      commission: { total: 0, count: 0 },
    }
    if (!selected) return sums
    for (const w of selected.works) {
      const parsed = parsePositive(w.durationMonths)
      if (parsed.value != null) {
        sums[w.stage].total += parsed.value
        sums[w.stage].count += 1
      }
    }
    return sums
  }, [selected])

  const publishedMeta: CatalogMeta | null = data ? data.published.meta : null
  const hasDraft = Boolean(data?.draft)
  const maxFileBytes =
    data?.scheduleBenchmarkSchema?.maxFileBytes ?? SCHEDULE_BENCHMARK_IMPORT_MAX_FILE_BYTES
  const internalCount = items.filter((row) => row.visibility === 'internal').length

  return (
    <>
      <div className="adm-panel">
        <div className="adm-panel-head">
          <div className="adm-head-left">
            <h3>进度计划对标 · 发布批次维护</h3>
            <span className={hasDraft ? 'adm-tag adm-tag-amber' : 'adm-tag adm-tag-green'}>
              {hasDraft ? '存在未发布草稿' : '前台已同步'}
            </span>
            {dirty && <span className="adm-tag adm-tag-red">有未保存修改</span>}
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={handleRefresh}
            disabled={loading || working}
          >
            刷新状态
          </button>
        </div>

        <p className="adm-plan-editor-note">
          预置 5 份脱敏示例计划（<strong>示例数据，非生产数据</strong>）。支持在线新增、编辑任意字段（含分组、可见级别、三阶段工期、5 个里程碑与关键路径工作）、删除与筛选；
          约束：三阶段之和 = 总工期 = COD，5 个里程碑严格递增，各阶段关键路径工作耗时之和 = 对应阶段时长。
          「内部」计划由后端对游客整行过滤。Excel / CSV 导入导出使用 17 列中文表头（带单位），保存草稿不替换前台，发布后生效，批次历史可一键切回，全部操作写入审计日志。
        </p>

        {loading && !data && <p className="hint">正在读取进度计划对标目录…</p>}

        {data && publishedMeta && (
          <div className="adm-meta-strip">
            <span>
              <strong>已发布批次：</strong>
              <span className="adm-mono">{publishedMeta.batch ?? '—'}</span>
            </span>
            <span>
              <strong>数据日：</strong>
              <span className="adm-mono">{publishedMeta.dataAsOf ?? '—'}</span>
            </span>
            <span>
              <strong>来源：</strong>
              {publishedMeta.source ?? '—'}
            </span>
            <span>
              <strong>是否示例：</strong>
              {publishedMeta.isExample ? '是（示例数据，非生产数据）' : '否（正式数据）'}
            </span>
            <span>
              <strong>已发布计划：</strong>
              {data.published.items.length} 份
            </span>
            <span>
              <strong>更新时间：</strong>
              <span className="adm-mono">{dateText(publishedMeta.updatedAt)}</span>
            </span>
          </div>
        )}

        {data && (
          <>
            {pendingConfirm && (
              <div className="adm-plan-errors" role="alert" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, justifyContent: 'space-between' }}>
                <span>
                  当前存在未保存的编辑内容，继续
                  {pendingConfirm === 'refresh' ? '刷新状态' : '写入导入草稿'}
                  将丢失这些修改，是否继续？（内联二次确认，不使用浏览器原生弹窗）
                </span>
                <span style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm adm-btn-danger"
                    disabled={working}
                    onClick={() => {
                      if (pendingConfirm === 'refresh') doRefresh()
                      else doImport(true, true)
                    }}
                  >
                    确认放弃修改并继续
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setPendingConfirm(null)}
                  >
                    取消
                  </button>
                </span>
              </div>
            )}

            <div className="adm-meta-grid-4">
              <label className="field">
                草稿批次（batch）
                <input
                  value={metaBatch}
                  onChange={(e) => {
                    setMetaBatch(e.target.value)
                    setDirty(true)
                  }}
                  placeholder="留空由服务端默认补齐"
                />
              </label>
              <label className="field">
                数据日（dataAsOf）
                <input
                  value={metaDataAsOf}
                  onChange={(e) => {
                    setMetaDataAsOf(e.target.value)
                    setDirty(true)
                  }}
                  placeholder="例如 2026-12-18"
                />
              </label>
              <label className="field">
                来源（source）
                <input
                  value={metaSource}
                  onChange={(e) => {
                    setMetaSource(e.target.value)
                    setDirty(true)
                  }}
                  placeholder="例如 后台维护（示例）"
                />
              </label>
              <label className="field admin-check">
                是否示例（isExample）
                <span className="admin-check-row">
                  <input
                    type="checkbox"
                    checked={metaIsExample}
                    onChange={(e) => {
                      setMetaIsExample(e.target.checked)
                      setDirty(true)
                    }}
                  />
                  <span>{metaIsExample ? '是：示例数据' : '否：正式数据'}</span>
                </span>
              </label>
            </div>

            <div className="adm-batch-bar">
              <div className="adm-batch-left">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={saveDraft}
                  disabled={working || loading}
                >
                  保存草稿
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={publish}
                  disabled={working || loading}
                >
                  发布新批次
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ borderColor: '#1f5fbf', color: '#1f5fbf' }}
                  aria-expanded={importOpen}
                  onClick={() => setImportOpen((v) => !v)}
                >
                  {importOpen ? '收起 Excel / CSV 导入抽屉 ↑' : 'Excel / CSV 导入与模板 ↑'}
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={exportEditingXlsx}
                  disabled={working || items.length === 0}
                >
                  导出当前编辑态 .xlsx
                </button>
                <a
                  href="#schedule-batch-history"
                  style={{ color: '#1f5fbf', fontSize: 12.5, fontWeight: 650, marginLeft: 4 }}
                >
                  查看批次历史 ↓
                </a>
              </div>
              <input
                type="text"
                className="adm-note-input"
                value={publishNote}
                onChange={(e) => setPublishNote(e.target.value)}
                placeholder="发布备注（可选，写入批次历史）"
              />
            </div>

            {importOpen && (
              <div
                className="adm-csv-drawer"
                role="region"
                aria-label="进度计划对标 Excel / CSV 批量导入校验抽屉"
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <strong style={{ color: '#0b2545', fontSize: 13 }}>
                    进度计划对标 · 中文表头（带单位）Excel / CSV 模板与导入校验（按计划编号增量更新/新增，确认后才写入草稿）
                  </strong>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <a
                      className="btn btn-primary"
                      href="/api/admin/catalog/schedule-benchmark/template"
                      download="schedule-benchmark-template.xlsx"
                      style={{ textDecoration: 'none' }}
                    >
                      下载 Excel 模板（.xlsx）
                    </a>
                    <a
                      className="btn btn-outline"
                      href="/api/admin/catalog/schedule-benchmark/template?format=csv"
                      download="schedule-benchmark-template.csv"
                      style={{ textDecoration: 'none' }}
                    >
                      下载 CSV 模板
                    </a>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <label className="btn btn-outline" style={{ margin: 0 }}>
                    选择本地 .xlsx / .xls / .csv 文件
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null
                        const input = e.currentTarget
                        onPickFile(f, input)
                      }}
                    />
                  </label>
                  {uploadFile && (
                    <span className="adm-plan-file-chip">
                      已选择：{uploadFile.name}（{Math.max(1, Math.round(uploadFile.size / 1024))} KB）
                      <button
                        type="button"
                        onClick={() => {
                          setUploadFile(null)
                          setImportPreview(null)
                          setImportErrors([])
                          setImportErrorText('')
                        }}
                        aria-label="移除已选择的文件"
                      >
                        ×
                      </button>
                    </span>
                  )}
                  <span className="hint" style={{ margin: 0 }}>
                    仅读取第一个数据 Sheet；文件大小上限 {Math.round(maxFileBytes / 1024)} KB；表头须与模板一致。
                  </span>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={working || !uploadFile}
                    onClick={() => doImport(false)}
                  >
                    {working ? '校验中…' : '上传校验并预览差异'}
                  </button>
                  <button
                    type="button"
                    className="btn adm-btn-green"
                    disabled={working || !uploadFile || !importPreview}
                    onClick={() => doImport(true)}
                  >
                    确认写入草稿
                  </button>
                  {importPreview && (
                    <span className="adm-tag adm-tag-green">
                      校验通过 · {importPreview.format.toUpperCase()} · 数据 {importPreview.importedRows} 行 · 新增{' '}
                      {importPreview.addedCount} · 更新 {importPreview.updatedCount} · 未变化{' '}
                      {importPreview.unchangedCount} · 合并后共 {importPreview.totalCount} 份
                    </span>
                  )}
                </div>

                {importPreview && !importErrorText && (
                  <div
                    style={{
                      padding: '9px 12px',
                      borderRadius: 8,
                      background: '#fff',
                      border: '1px solid rgba(31, 95, 191, 0.24)',
                      fontSize: 12,
                      color: '#334155',
                      lineHeight: 1.6,
                    }}
                  >
                    <strong style={{ color: '#0b2545' }}>导入预览：</strong>
                    共解析 {importPreview.importedRows} 行，其中预计
                    <strong style={{ color: '#1f7a4d' }}> 新增 {importPreview.addedCount} </strong>份、
                    <strong style={{ color: '#1f5fbf' }}> 更新 {importPreview.updatedCount} </strong>份、
                    <strong style={{ color: '#5a6570' }}> 未变化 {importPreview.unchangedCount} </strong>份，合并后草稿共{' '}
                    <strong>{importPreview.totalCount}</strong> 份。当前尚未写入草稿，点击「确认写入草稿」后生效（仍需发布才会替换前台）。
                  </div>
                )}

                {importErrorText && (
                  <div
                    role="alert"
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      background: '#fdecea',
                      border: '1px solid rgba(180, 35, 24, 0.28)',
                      color: '#b42318',
                      fontSize: 12,
                      lineHeight: 1.6,
                    }}
                  >
                    <strong>导入校验未通过：</strong>
                    {importErrorText}
                    {importErrors.length > 0 && (
                      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                        {importErrors.slice(0, 60).map((err, idx) => (
                          <li key={`${err.row}-${err.column}-${idx}`}>
                            第 {err.row} 行 ·「{err.column}」：{err.message}
                          </li>
                        ))}
                      </ul>
                    )}
                    {importErrors.length > 60 && (
                      <div style={{ marginTop: 4 }}>
                        仅展示前 60 条，共 {importErrors.length} 条错误，请下载模板修正后重新上传。
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="adm-master-detail">
              <div className="adm-sidebar">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <strong style={{ color: '#0b2545', fontSize: 13 }}>
                    计划列表（{filteredItems.length} / {items.length}）
                  </strong>
                  <span className="adm-tag adm-tag-blue">共 {items.length} 份</span>
                </div>
                <input
                  type="search"
                  className="adm-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索编号、名称、版本或更新时间…"
                  aria-label="搜索进度计划"
                />
                <select
                  aria-label="按可见级别筛选"
                  value={visFilter}
                  onChange={(e) => setVisFilter(e.target.value as 'all' | 'public' | 'internal')}
                  style={{
                    width: '100%',
                    border: '1px solid rgba(11, 37, 69, 0.16)',
                    borderRadius: 8,
                    padding: '7px 10px',
                    background: '#fff',
                    fontSize: 12.5,
                  }}
                >
                  <option value="all">全部可见级别</option>
                  <option value="public">仅公开</option>
                  <option value="internal">仅内部（登录可见）</option>
                </select>
                <select
                  aria-label="按分组筛选"
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value as 'all' | ScheduleBenchmarkGroupId)}
                  style={{
                    width: '100%',
                    border: '1px solid rgba(11, 37, 69, 0.16)',
                    borderRadius: 8,
                    padding: '7px 10px',
                    background: '#fff',
                    fontSize: 12.5,
                  }}
                >
                  <option value="all">全部分组</option>
                  {SCHEDULE_BENCHMARK_GROUPS.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
                <button type="button" className="adm-btn-dashed" onClick={addNewItem}>
                  ＋ 新增进度计划
                </button>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 11.5, color: '#5a6570' }}>
                  <span className="adm-tag adm-tag-gray">公开 {items.length - internalCount}</span>
                  <span className="adm-tag adm-tag-blue">内部整行 {internalCount}</span>
                </div>
                <div className="adm-scroll-list">
                  {filteredItems.length === 0 ? (
                    <p className="hint" style={{ margin: 0 }}>
                      {items.length === 0
                        ? '当前草稿暂无计划，点击「新增进度计划」开始维护。'
                        : '没有符合搜索 / 筛选条件的计划。'}
                    </p>
                  ) : (
                    filteredItems.map((row) => {
                      const active = row.key === selectedKey
                      const errs = validateRow(row).issues.length
                      const dup = items.filter((it) => it.id.trim() === row.id.trim()).length > 1
                      return (
                        <button
                          key={row.key}
                          type="button"
                          className={`adm-item-card ${active ? 'active' : ''}`}
                          onClick={() => {
                            setSelectedKey(row.key)
                            setConfirmDelete(false)
                          }}
                        >
                          <span style={{ display: 'grid', gap: 3, minWidth: 0 }}>
                            <strong
                              style={{
                                fontSize: 12.5,
                                color: '#0b2545',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {row.name.trim() || '（未命名计划）'}
                            </strong>
                            <span className="adm-mono" style={{ fontSize: 11, color: '#5a6570' }}>
                              {row.id.trim() || '—'} · {row.version.trim() || '—'} · {row.totalMonths.trim() || '—'} 月
                            </span>
                            <span style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                              {row.groupIds.slice(0, 2).map((gid) => (
                                <span key={gid} className="adm-tag adm-tag-blue">
                                  {SCHEDULE_BENCHMARK_GROUPS.find((g) => g.id === gid)?.shortLabel || gid}
                                </span>
                              ))}
                              {row.visibility === 'internal' && (
                                <span className="adm-tag adm-tag-amber">内部整行</span>
                              )}
                              {(errs > 0 || dup) && (
                                <span className="adm-tag adm-tag-red">
                                  {dup ? '编号重复' : `${errs} 项待修正`}
                                </span>
                              )}
                            </span>
                          </span>
                          <span
                            className="adm-dot"
                            style={{ background: row.visibility === 'internal' ? '#1f5fbf' : '#1f7a4d' }}
                          />
                        </button>
                      )
                    })
                  )}
                </div>
              </div>

              <div className="adm-detail-box">
                {!selected ? (
                  <div className="adm-major-empty">
                    <p style={{ margin: '0 0 8px' }}>请从左侧选择计划，或点击「新增进度计划」新建一条。</p>
                    <button type="button" className="btn btn-primary" onClick={addNewItem}>
                      ＋ 新增进度计划
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="adm-detail-head">
                      <div className="adm-head-left">
                        <strong style={{ fontSize: 15, color: '#0b2545' }}>
                          {selected.name.trim() || '（未命名计划）'}
                        </strong>
                        <span className="adm-tag adm-tag-gray adm-mono">{selected.id.trim() || '—'}</span>
                        {selected.visibility === 'internal' && (
                          <span className="adm-tag adm-tag-blue">内部整行（游客不可见）</span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        {confirmDelete ? (
                          <>
                            <span style={{ fontSize: 12, color: '#b42318', fontWeight: 650 }}>
                              确认删除该计划？保存并发布后生效
                            </span>
                            <button
                              type="button"
                              className="btn btn-sm adm-btn-danger"
                              onClick={deleteSelected}
                            >
                              确认删除
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => setConfirmDelete(false)}
                            >
                              取消
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm adm-btn-danger-outline"
                            onClick={() => setConfirmDelete(true)}
                          >
                            删除计划
                          </button>
                        )}
                      </div>
                    </div>

                    {liveIssues.length > 0 && (
                      <div className="adm-plan-errors" role="alert">
                        <strong>当前计划有 {liveIssues.length} 项待修正：</strong>
                        <ul>
                          {liveIssues.slice(0, 8).map((issue, idx) => (
                            <li key={`${issue.field}-${idx}`}>
                              {issue.column}：{issue.message}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="adm-grid-2">
                      <label className="field">
                        计划编号（唯一，字母/数字/短横线/下划线）
                        <input
                          value={selected.id}
                          onChange={(e) => updateSelected((row) => ({ ...row, id: e.target.value }))}
                          placeholder="例如 hpr10-60"
                        />
                      </label>
                      <label className="field">
                        计划名称
                        <input
                          value={selected.name}
                          onChange={(e) => updateSelected((row) => ({ ...row, name: e.target.value }))}
                          placeholder="例如 华龙一号 1.0 · 60 个月基准方案"
                        />
                      </label>
                      <label className="field">
                        可见级别
                        <select
                          value={selected.visibility}
                          onChange={(e) =>
                            updateSelected((row) => ({
                              ...row,
                              visibility: e.target.value === 'internal' ? 'internal' : 'public',
                            }))
                          }
                        >
                          <option value="public">公开（游客可见）</option>
                          <option value="internal">内部（仅登录可见，后端整行过滤）</option>
                        </select>
                      </label>
                      <label className="field">
                        版本
                        <input
                          value={selected.version}
                          onChange={(e) => updateSelected((row) => ({ ...row, version: e.target.value }))}
                          placeholder="例如 v1.0"
                        />
                      </label>
                      <label className="field">
                        更新时间（YYYY-MM-DD）
                        <input
                          type="date"
                          value={selected.updatedAt}
                          onChange={(e) => updateSelected((row) => ({ ...row, updatedAt: e.target.value }))}
                        />
                      </label>
                      <label className="field">
                        备注（≤300 字）
                        <input
                          value={selected.note}
                          onChange={(e) => updateSelected((row) => ({ ...row, note: e.target.value }))}
                          placeholder="计划口径、优化措施或适用条件说明"
                        />
                      </label>
                    </div>

                    <div style={{ marginTop: 14 }}>
                      <div className="field" style={{ marginBottom: 6 }}>
                        计划分组（至少选择 1 个，可多选）
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {SCHEDULE_BENCHMARK_GROUPS.map((g) => {
                          const active = selected.groupIds.includes(g.id)
                          return (
                            <button
                              key={g.id}
                              type="button"
                              className={`adm-major-chip ${active ? 'is-selected' : ''}`}
                              aria-pressed={active}
                              onClick={() => toggleGroup(g.id)}
                            >
                              {active ? '✓ ' : ''}
                              {g.label}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <div className="adm-approval-block">
                      <div className="adm-approval-head" style={{ marginBottom: 10 }}>
                        <strong>总工期与三阶段耗时（月）</strong>
                        <span className="hint" style={{ margin: 0 }}>
                          总工期 = 土建 + 安装 + 调试 = COD
                        </span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
                        <label className="field">
                          总工期（月）
                          <input
                            value={selected.totalMonths}
                            inputMode="decimal"
                            onChange={(e) =>
                              updateSelected((row) => ({ ...row, totalMonths: e.target.value }))
                            }
                            placeholder="60"
                          />
                        </label>
                        {SCHEDULE_BENCHMARK_STAGES.map((stage) => (
                          <label key={stage.id} className="field">
                            {stage.label}阶段（月）
                            <input
                              value={selected.stages[stage.id]}
                              inputMode="decimal"
                              onChange={(e) => updateStage(stage.id, e.target.value)}
                              placeholder="—"
                            />
                          </label>
                        ))}
                      </div>
                      <p className="hint" style={{ margin: '8px 0 0' }}>
                        三阶段合计：
                        <strong>
                          {Math.round(
                            ((parsePositive(selected.stages.civil).value || 0) +
                              (parsePositive(selected.stages.install).value || 0) +
                              (parsePositive(selected.stages.commission).value || 0)) *
                              100,
                          ) / 100}{' '}
                          月
                        </strong>
                        ；总工期 {selected.totalMonths.trim() || '—'} 月
                      </p>
                    </div>

                    <div className="adm-approval-block">
                      <div className="adm-approval-head" style={{ marginBottom: 10 }}>
                        <strong>关键里程碑（FCD+月）</strong>
                        <span className="hint" style={{ margin: 0 }}>
                          5 个里程碑须严格递增：穹顶吊装 → 冷试 → 热试 → 装料 → COD
                        </span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 10 }}>
                        {SCHEDULE_BENCHMARK_MILESTONES.map((ms) => (
                          <label key={ms.id} className="field">
                            {ms.label}
                            <input
                              value={selected.milestones[ms.id]}
                              inputMode="decimal"
                              onChange={(e) => updateMilestone(ms.id, e.target.value)}
                              placeholder="FCD+月"
                            />
                          </label>
                        ))}
                      </div>
                    </div>

                    <div className="adm-approval-block">
                      <div className="adm-approval-head" style={{ marginBottom: 10 }}>
                        <strong>关键路径 / 关键链核心工作（{selected.works.length} 项）</strong>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={addWork}
                        >
                          ＋ 新增工序
                        </button>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                        {SCHEDULE_BENCHMARK_STAGES.map((stage) => {
                          const sum = stageSums[stage.id]
                          const stageTarget = parsePositive(selected.stages[stage.id]).value
                          const ok = stageTarget != null && Math.abs(sum.total - stageTarget) <= 0.001
                          return (
                            <span
                              key={stage.id}
                              className={ok ? 'adm-tag adm-tag-green' : 'adm-tag adm-tag-amber'}
                            >
                              {stage.label}：工作合计 {Math.round(sum.total * 100) / 100} 月 / 阶段{' '}
                              {stageTarget != null ? `${stageTarget} 月` : '待填'}（{sum.count} 项）
                              {ok ? ' ✓' : ' ✗'}
                            </span>
                          )
                        })}
                      </div>
                      {selected.works.length === 0 ? (
                        <p className="hint" style={{ margin: 0 }}>
                          暂无关键路径工作，点击「新增工序」添加（每个阶段至少 1 项）。
                        </p>
                      ) : (
                        <div style={{ display: 'grid', gap: 8 }}>
                          {selected.works.map((w, idx) => (
                            <div
                              key={w.key}
                              style={{
                                display: 'grid',
                                gridTemplateColumns: '26px minmax(150px, 1.6fr) 110px 105px auto',
                                gap: 8,
                                alignItems: 'center',
                              }}
                            >
                              <span className="adm-card-badge">{idx + 1}</span>
                              <input
                                value={w.name}
                                onChange={(e) => updateWork(w.key, { name: e.target.value })}
                                placeholder="工作名称（如 筏基与主体土建）"
                                aria-label={`第 ${idx + 1} 项工作名称`}
                                style={{
                                  border: '1px solid rgba(11, 37, 69, 0.16)',
                                  borderRadius: 6,
                                  padding: '6px 8px',
                                  fontSize: 12.5,
                                  background: '#fff',
                                  minWidth: 0,
                                }}
                              />
                              <select
                                value={w.stage}
                                onChange={(e) =>
                                  updateWork(w.key, {
                                    stage: isStageKey(e.target.value) ? e.target.value : 'civil',
                                  })
                                }
                                aria-label={`第 ${idx + 1} 项工作阶段`}
                                style={{
                                  border: '1px solid rgba(11, 37, 69, 0.16)',
                                  borderRadius: 6,
                                  padding: '6px 8px',
                                  fontSize: 12.5,
                                  background: '#fff',
                                }}
                              >
                                {SCHEDULE_BENCHMARK_STAGES.map((stage) => (
                                  <option key={stage.id} value={stage.id}>
                                    {stage.label}
                                  </option>
                                ))}
                              </select>
                              <input
                                value={w.durationMonths}
                                onChange={(e) => updateWork(w.key, { durationMonths: e.target.value })}
                                placeholder="时长（月）"
                                inputMode="decimal"
                                aria-label={`第 ${idx + 1} 项工作持续月数`}
                                style={{
                                  border: '1px solid rgba(11, 37, 69, 0.16)',
                                  borderRadius: 6,
                                  padding: '6px 8px',
                                  fontSize: 12.5,
                                  background: '#fff',
                                  minWidth: 0,
                                }}
                              />
                              <button
                                type="button"
                                className="btn btn-outline btn-sm adm-btn-danger-outline"
                                onClick={() => removeWork(w.key)}
                              >
                                删除
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="adm-panel" id="schedule-batch-history">
        <div className="adm-panel-head">
          <div className="adm-head-left">
            <h3>进度计划对标 · 发布批次历史</h3>
            <span className="adm-tag adm-tag-gray">共 {batches.length} 条</span>
          </div>
          <button
            type="button"
            className="btn btn-outline"
            disabled={loading || working}
            onClick={handleRefresh}
          >
            刷新批次
          </button>
        </div>
        <p className="adm-plan-editor-note">
          每次发布、发布前导入草稿与切回批次都会写入批次历史与审计日志。切回历史批次将直接替换前台已发布内容并清除当前草稿，需二次确认。
        </p>
        {batches.length === 0 ? (
          <p className="hint" style={{ margin: 0 }}>
            暂无批次历史。
          </p>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {batches.map((batch) => (
              <div
                key={batch.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                  padding: '9px 12px',
                  borderRadius: 8,
                  border:
                    batch.id === confirmBatchId
                      ? '1.5px solid #b42318'
                      : '1px solid rgba(11, 37, 69, 0.1)',
                  background: '#fff',
                  fontSize: 12,
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 10px', alignItems: 'center', minWidth: 0 }}>
                  <span className="adm-mono" style={{ fontWeight: 700, color: '#0b2545' }}>
                    {batch.batch}
                  </span>
                  <span className="adm-tag adm-tag-blue">{actionLabel(batch.action)}</span>
                  {batch.isExample && <span className="adm-tag adm-tag-amber">示例</span>}
                  <span style={{ color: '#5a6570' }}>数据日 {batch.dataAsOf || '—'}</span>
                  <span style={{ color: '#5a6570' }}>来源 {batch.source || '—'}</span>
                  <span style={{ color: '#5a6570' }}>{dateText(batch.at)}</span>
                  {batch.by && <span style={{ color: '#5a6570' }}>操作人 {batch.by}</span>}
                  {batch.note && <span style={{ color: '#3d4754' }}>备注：{batch.note}</span>}
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {batch.id === confirmBatchId ? (
                    <>
                      <span style={{ color: '#b42318', fontWeight: 650 }}>
                        {dirty ? '有未保存修改，切回将丢弃，' : ''}确认切回该批次？
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm adm-btn-danger"
                        disabled={working}
                        onClick={() => executeActivate(batch)}
                      >
                        确认切回
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => setConfirmBatchId('')}
                      >
                        取消
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={working}
                      onClick={() => {
                        setPendingConfirm(null)
                        setConfirmBatchId(batch.id)
                      }}
                    >
                      切回该批次
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
