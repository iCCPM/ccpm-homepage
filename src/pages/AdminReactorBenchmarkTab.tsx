import { useEffect, useMemo, useRef, useState } from 'react'
import * as XLSX from 'xlsx'
import {
  client,
  type AdminCatalogResponse,
  type CatalogBatchItem,
  type CatalogMeta,
  type ReactorBenchmarkImportPreview,
  type ReactorBenchmarkRowError,
} from '../api/client'
import {
  REACTOR_BENCHMARK_COLUMN_DEFS,
  REACTOR_BENCHMARK_GROUPS,
  REACTOR_BENCHMARK_HEADERS,
  REACTOR_BENCHMARK_IMPORT_MAX_FILE_BYTES,
  REACTOR_BENCHMARK_INTEGER_KEYS,
  REACTOR_BENCHMARK_KEY,
  REACTOR_BENCHMARK_MAX_ITEMS,
  REACTOR_BENCHMARK_NUMERIC_KEYS,
  REACTOR_BENCHMARK_POSITIVE_KEYS,
  formatModuleVisibilityText,
  visibilityLabel,
} from '../../shared/reactor-benchmark'
import type {
  ReactorBenchmarkColumnDef,
  ReactorBenchmarkItem,
  ReactorBenchmarkModuleVisibility,
  ReactorBenchmarkNumericKey,
  ReactorBenchmarkVisibility,
} from '../../shared/reactor-benchmark'

type SetMsg = (message: string) => void

interface RowDraft {
  /** 前端稳定行键：编辑堆型编号时不影响当前选中行 */
  key: string
  id: string
  name: string
  visibility: ReactorBenchmarkVisibility
  moduleVisibility: ReactorBenchmarkModuleVisibility
  containmentType: string
  remark: string
  basisNote: string
  numbers: Record<ReactorBenchmarkNumericKey, string>
}

interface FieldIssue {
  field: string
  column: string
  message: string
}

const POSITIVE_SET = new Set<string>(REACTOR_BENCHMARK_POSITIVE_KEYS)
const INTEGER_SET = new Set<string>(REACTOR_BENCHMARK_INTEGER_KEYS)

const DEF_BY_KEY: Record<string, ReactorBenchmarkColumnDef> = Object.fromEntries(
  REACTOR_BENCHMARK_COLUMN_DEFS.map((col) => [String(col.key), col]),
)

const NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/

let rowKeySeq = 0
function nextRowKey(): string {
  rowKeySeq += 1
  return `rb-row-${rowKeySeq}`
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function toDraft(raw: Record<string, unknown>): RowDraft {
  const numbers = {} as Record<ReactorBenchmarkNumericKey, string>
  for (const key of REACTOR_BENCHMARK_NUMERIC_KEYS) {
    const value = raw[key]
    numbers[key] =
      typeof value === 'number' && Number.isFinite(value)
        ? String(value)
        : typeof value === 'string'
          ? value
          : ''
  }
  const moduleRaw =
    raw.moduleVisibility && typeof raw.moduleVisibility === 'object'
      ? (raw.moduleVisibility as Record<string, unknown>)
      : {}
  const moduleVisibility: ReactorBenchmarkModuleVisibility = {}
  for (const group of REACTOR_BENCHMARK_GROUPS) {
    if (moduleRaw[group.id] === true) moduleVisibility[group.id] = true
  }
  return {
    key: nextRowKey(),
    id: textOf(raw.id),
    name: textOf(raw.name),
    visibility: raw.visibility === 'internal' ? 'internal' : 'public',
    moduleVisibility,
    containmentType: textOf(raw.containmentType),
    remark: textOf(raw.remark),
    basisNote: textOf(raw.basisNote),
    numbers,
  }
}

function emptyDraft(id: string, name: string): RowDraft {
  const base = toDraft({
    id,
    name,
    visibility: 'public',
    moduleVisibility: {},
    containmentType: '',
    remark: '',
    basisNote: '',
  })
  return base
}

function parseNumericDraft(
  key: ReactorBenchmarkNumericKey,
  raw: string,
): { value: number | null; error?: string } {
  const text = String(raw ?? '').trim()
  if (text === '') return { value: null }
  if (!NUMBER_RE.test(text)) {
    return {
      value: null,
      error: `「${text}」不是合法数字（缺失请留空，不得用 0 或文本代替）`,
    }
  }
  const num = Number(text)
  if (!Number.isFinite(num)) return { value: null, error: '需为有限数字' }
  if (POSITIVE_SET.has(key)) {
    if (num <= 0) return { value: null, error: '需为大于 0 的数字' }
    const max = key === 'ratedPowerMw' ? 10000 : 500
    if (num > max) return { value: null, error: `超出合理范围（≤${max}）` }
  } else {
    if (num < 0) return { value: null, error: '需为非负数' }
    if (INTEGER_SET.has(key) && !Number.isInteger(num)) {
      return { value: null, error: '需为非负整数' }
    }
    if (num > 1e12) return { value: null, error: '超出合理范围' }
  }
  return { value: num }
}

function validateRow(row: RowDraft): { item: ReactorBenchmarkItem | null; issues: FieldIssue[] } {
  const issues: FieldIssue[] = []
  const push = (field: string, message: string) => {
    issues.push({
      field,
      column: DEF_BY_KEY[field]?.csvHeader || field,
      message,
    })
  }

  const id = row.id.trim()
  if (!id) push('id', '堆型编号必填')
  else if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) {
    push('id', '仅支持 1–64 位字母、数字、短横线或下划线，且以字母或数字开头')
  }

  const name = row.name.trim()
  if (!name) push('name', '堆型名称必填')
  else if (name.length > 80) push('name', '长度不能超过 80 字')

  const containmentType = row.containmentType.trim()
  if (containmentType.length > 60) push('containmentType', '长度不能超过 60 字')

  const remark = row.remark.trim()
  if (remark.length > 300) push('remark', '长度不能超过 300 字')

  const basisNote = row.basisNote.trim()
  if (basisNote.length > 500) push('basisNote', '长度不能超过 500 字')

  const numbers = {} as Record<ReactorBenchmarkNumericKey, number | null>
  for (const key of REACTOR_BENCHMARK_NUMERIC_KEYS) {
    const parsed = parseNumericDraft(key, row.numbers[key])
    if (parsed.error) push(key, parsed.error)
    numbers[key] = parsed.value
  }

  if (issues.length > 0) return { item: null, issues }

  const moduleVisibility: ReactorBenchmarkModuleVisibility = {}
  for (const group of REACTOR_BENCHMARK_GROUPS) {
    if (row.moduleVisibility[group.id]) moduleVisibility[group.id] = true
  }

  return {
    item: {
      id,
      name,
      visibility: row.visibility === 'internal' ? 'internal' : 'public',
      moduleVisibility,
      ratedPowerMw: numbers.ratedPowerMw,
      containmentType,
      containmentDiameterM: numbers.containmentDiameterM,
      containmentHeightM: numbers.containmentHeightM,
      nuclearIslandConcreteM3: numbers.nuclearIslandConcreteM3,
      nuclearIslandRebarT: numbers.nuclearIslandRebarT,
      nuclearIslandRooms: numbers.nuclearIslandRooms,
      mainPumpCount: numbers.mainPumpCount,
      nuclearIslandInstallPoints: numbers.nuclearIslandInstallPoints,
      nuclearIslandWeldJoints: numbers.nuclearIslandWeldJoints,
      hydroTestCount: numbers.hydroTestCount,
      commissionTestCount: numbers.commissionTestCount,
      remark,
      basisNote,
    },
    issues,
  }
}

function draftToExportRow(row: RowDraft): Array<string | number> {
  return REACTOR_BENCHMARK_COLUMN_DEFS.map((col) => {
    const key = String(col.key)
    if (key === 'id') return row.id.trim()
    if (key === 'name') return row.name.trim()
    if (key === 'visibility') return visibilityLabel(row.visibility)
    if (key === 'moduleVisibility') return formatModuleVisibilityText(row.moduleVisibility)
    if (key === 'containmentType') return row.containmentType.trim()
    if (key === 'remark') return row.remark.trim()
    if (key === 'basisNote') return row.basisNote.trim()
    const raw = row.numbers[key as ReactorBenchmarkNumericKey].trim()
    if (raw === '') return ''
    if (NUMBER_RE.test(raw)) return Number(raw)
    return raw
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
}

function actionLabel(action: string): string {
  return ACTION_LABELS[action] || action || '—'
}

function extractRowErrors(e: unknown): ReactorBenchmarkRowError[] {
  const err = e as { data?: unknown }
  const data = (err?.data || {}) as { errors?: unknown }
  if (!Array.isArray(data.errors)) return []
  return data.errors.filter(
    (item): item is ReactorBenchmarkRowError =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as ReactorBenchmarkRowError).message === 'string',
  )
}

export function AdminReactorBenchmarkTab({ setMsg }: { setMsg: SetMsg }) {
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
  const [confirmBatchId, setConfirmBatchId] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  // Excel / CSV 导入抽屉
  const [importOpen, setImportOpen] = useState(false)
  const [uploadFile, setUploadFile] = useState<{
    name: string
    base64: string
    size: number
  } | null>(null)
  const [importPreview, setImportPreview] = useState<ReactorBenchmarkImportPreview | null>(null)
  const [importErrors, setImportErrors] = useState<ReactorBenchmarkRowError[]>([])
  const [importErrorText, setImportErrorText] = useState('')
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const selected = useMemo(
    () => items.find((row) => row.key === selectedKey) || null,
    [items, selectedKey],
  )

  const applyCatalog = (r: AdminCatalogResponse, keepId?: string) => {
    const source = r.draft ?? r.published
    const rows = (source.items as unknown as Array<Record<string, unknown>>).map(toDraft)
    const target =
      (keepId ? rows.find((row) => row.id === keepId) : undefined) || rows[0] || null
    setData(r)
    setItems(rows)
    setSelectedKey(target ? target.key : '')
    setConfirmDelete(false)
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
      client.adminCatalog(REACTOR_BENCHMARK_KEY),
      client.adminCatalogBatches(REACTOR_BENCHMARK_KEY),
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
      client.adminCatalog(REACTOR_BENCHMARK_KEY),
      client.adminCatalogBatches(REACTOR_BENCHMARK_KEY),
    ]).then(([cat, batchRes]) => {
      applyCatalog(cat, keepId)
      setBatches(batchRes.items)
    })

  const confirmDiscard = (actionLabelText: string): boolean => {
    if (!dirty) return true
    return window.confirm(
      `当前存在未保存的编辑内容，继续「${actionLabelText}」将丢失这些修改，是否继续？`,
    )
  }

  const handleRefresh = () => {
    if (loading || working) return
    if (!confirmDiscard('刷新状态')) return
    setMsg('')
    setLoading(true)
    reload(selected?.id)
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setLoading(false))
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
        issues.push({
          field: 'id',
          column: '堆型编号',
          message: `堆型编号「${trimmedId}」与其他堆型重复`,
        })
      }
    }
    return issues
  }, [selected, items])

  const issueByField = useMemo(() => {
    const map = new Map<string, FieldIssue>()
    for (const issue of liveIssues) {
      if (!map.has(issue.field)) map.set(issue.field, issue)
    }
    return map
  }, [liveIssues])

  const collectAll = ():
    | { ok: true; items: ReactorBenchmarkItem[] }
    | { ok: false; message: string } => {
    if (items.length > REACTOR_BENCHMARK_MAX_ITEMS) {
      return { ok: false, message: `堆型条目数量不能超过 ${REACTOR_BENCHMARK_MAX_ITEMS} 条` }
    }
    const out: ReactorBenchmarkItem[] = []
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
        problems.push(`第 ${idx + 1} 条堆型编号「${validated.item.id}」与第 ${dupAt} 条重复`)
        return
      }
      seen.set(validated.item.id, idx + 1)
      out.push(validated.item)
    })
    if (problems.length > 0) {
      if (firstBadKey) setSelectedKey(firstBadKey)
      return {
        ok: false,
        message: `堆型数据校验未通过（共 ${problems.length} 项）：${problems[0]}${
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
      .adminSaveCatalogDraft(REACTOR_BENCHMARK_KEY, checked.items, metaPayload())
      .then((r) => {
        setDirty(false)
        setMsg(
          `堆型对标草稿已保存（批次 ${r.meta.batch ?? '—'}，共 ${checked.items.length} 种堆型）。保存草稿不替换前台，发布后才生效。`,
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
      .adminSaveCatalogDraft(REACTOR_BENCHMARK_KEY, checked.items, metaPayload())
      .then(() => client.adminPublishCatalog(REACTOR_BENCHMARK_KEY, note))
      .then((r) => {
        setDirty(false)
        setPublishNote('')
        setMsg(
          `已发布堆型对标新批次（${r.meta.batch ?? '—'}），前台已替换为本次发布内容。`,
        )
        return reload(selected?.id)
      })
      .catch((e: Error) => setMsg(e.message))
      .finally(() => setWorking(false))
  }

  const addNewItem = () => {
    const base = `reactor-new-${Date.now().toString().slice(-4)}`
    let id = base
    let seq = 1
    while (items.some((row) => row.id.trim() === id)) {
      seq += 1
      id = `${base}-${seq}`
    }
    const row = emptyDraft(id, `新堆型 ${id.slice(-4)}`)
    setItems((prev) => [row, ...prev])
    setSelectedKey(row.key)
    setSearch('')
    setVisFilter('all')
    setConfirmDelete(false)
    setDirty(true)
    setMsg(`已新增空白堆型条目 ${id}，请填写各项指标后保存草稿或发布新批次`)
  }

  const updateSelected = (updater: (row: RowDraft) => RowDraft) => {
    if (!selected) return
    const key = selected.key
    setItems((prev) => prev.map((row) => (row.key === key ? updater(row) : row)))
    setDirty(true)
  }

  const updateNumber = (key: ReactorBenchmarkNumericKey, value: string) => {
    updateSelected((row) => ({
      ...row,
      numbers: { ...row.numbers, [key]: value },
    }))
  }

  const toggleModule = (group: 'basic' | 'civil' | 'install' | 'commission') => {
    updateSelected((row) => {
      const next = { ...row.moduleVisibility }
      if (next[group]) delete next[group]
      else next[group] = true
      return { ...row, moduleVisibility: next }
    })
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
    setMsg(`已删除堆型「${selected.name || selected.id || '未命名'}」，请保存草稿并发布后生效`)
  }

  const exportEditingXlsx = () => {
    if (items.length === 0) {
      setMsg('当前没有可导出的堆型数据')
      return
    }
    const target = selected?.id || 'all'
    const sheet = XLSX.utils.aoa_to_sheet([
      [...REACTOR_BENCHMARK_HEADERS],
      ...items.map(draftToExportRow),
    ])
    sheet['!cols'] = REACTOR_BENCHMARK_COLUMN_DEFS.map((col) => {
      if (col.key === 'id') return { wch: 16 }
      if (col.key === 'name') return { wch: 22 }
      if (col.key === 'visibility' || col.key === 'moduleVisibility') return { wch: 24 }
      if (col.key === 'containmentType') return { wch: 24 }
      if (col.key === 'remark' || col.key === 'basisNote') return { wch: 46 }
      return { wch: Math.max(16, col.csvHeader.length + 4) }
    })
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, sheet, '堆型工程量对标')
    const stamp = new Date().toISOString().slice(0, 10)
    const filename = `reactor-benchmark-edit-${stamp}.xlsx`
    XLSX.writeFile(wb, filename)
    setMsg(
      `已导出当前编辑态 ${filename}（共 ${items.length} 条堆型，当前选中 ${target}）。该文件可直接通过下方上传导入回写草稿。`,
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
    const maxBytes = data?.reactorBenchmarkSchema?.maxFileBytes ?? REACTOR_BENCHMARK_IMPORT_MAX_FILE_BYTES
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

  const runImport = (commit: boolean) => {
    if (working) return
    if (!uploadFile) {
      setMsg('请先选择本地 .xlsx / .xls / .csv 文件（可先点击「导出当前编辑态 .xlsx」修改后回导）')
      return
    }
    if (commit && !confirmDiscard('写入导入草稿')) return
    setWorking(true)
    setMsg('')
    setImportErrors([])
    setImportErrorText('')
    client
      .adminImportReactorBenchmark({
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
            `导入校验通过并已写入草稿：共 ${res.preview.importedRows} 行（新增 ${res.preview.addedCount} 种、更新 ${res.preview.updatedCount} 种、未变化 ${res.preview.unchangedCount} 种，当前草稿共 ${res.preview.totalCount} 种）。草稿不影响前台，确认无误后点击「发布新批次」生效。`,
          )
          return reload(selected?.id)
        }
        setMsg(
          `校验通过（预览未写入）：共 ${res.preview.importedRows} 行（预计新增 ${res.preview.addedCount} 种、更新 ${res.preview.updatedCount} 种、未变化 ${res.preview.unchangedCount} 种，合并后共 ${res.preview.totalCount} 种）。确认无误后点击「确认写入草稿」。`,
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

  const activate = (batch: CatalogBatchItem) => {
    if (working) return
    if (!confirmDiscard('切回历史批次')) {
      setConfirmBatchId('')
      return
    }
    setWorking(true)
    setMsg('')
    setConfirmBatchId('')
    client
      .adminActivateBatch(REACTOR_BENCHMARK_KEY, batch.id)
      .then((r) => {
        setDirty(false)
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
      if (!q) return true
      return `${row.id} ${row.name} ${row.containmentType}`.toLowerCase().includes(q)
    })
  }, [items, search, visFilter])

  const publishedMeta: CatalogMeta | null = data ? data.published.meta : null
  const hasDraft = Boolean(data?.draft)
  const maxFileBytes = data?.reactorBenchmarkSchema?.maxFileBytes ?? REACTOR_BENCHMARK_IMPORT_MAX_FILE_BYTES
  const internalCount = items.filter((row) => row.visibility === 'internal').length
  const restrictedCount = items.filter(
    (row) => Object.values(row.moduleVisibility).filter(Boolean).length > 0,
  ).length

  return (
    <>
      <div className="adm-panel">
        <div className="adm-panel-head">
          <div className="adm-head-left">
            <h3>堆型工程量对标 · 发布批次维护</h3>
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
          预置 8 种典型三代核电堆型为<strong>脱敏示例数据（非生产数据）</strong>；缺失指标请留空（前台展示「待补」，不得用 0 代替）。
          支持在线新增、编辑任意指标、删除与搜索筛选；「仅登录内部可见」可按堆型整行或按基本/土建/安装/调试模块标记，游客接口由后端直接过滤受控数据。
          Excel / CSV 导入与导出均使用 18 列中文表头（带单位），保存草稿不替换前台，发布后生效，批次历史可一键切回，全部操作写入审计日志。
        </p>

        {loading && !data && <p className="hint">正在读取堆型对标目录…</p>}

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
              <strong>已发布堆型：</strong>
              {data.published.items.length} 种
            </span>
            <span>
              <strong>更新时间：</strong>
              <span className="adm-mono">{dateText(publishedMeta.updatedAt)}</span>
            </span>
          </div>
        )}

        {data && (
          <>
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
                  href="#reactor-batch-history"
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
                aria-label="堆型对标 Excel / CSV 批量导入校验抽屉"
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <strong style={{ color: '#0b2545', fontSize: 13 }}>
                    堆型对标 · 中文表头（带单位）Excel / CSV 模板与导入校验（按堆型编号增量更新/新增，确认后才写入草稿）
                  </strong>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <a
                      className="btn btn-primary"
                      href="/api/admin/catalog/reactor-benchmark/template"
                      download="reactor-benchmark-template.xlsx"
                      style={{ textDecoration: 'none' }}
                    >
                      下载 Excel 模板（.xlsx）
                    </a>
                    <a
                      className="btn btn-outline"
                      href="/api/admin/catalog/reactor-benchmark/template?format=csv"
                      download="reactor-benchmark-template.csv"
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
                    仅读取第一个数据 Sheet；文件大小上限 {Math.round(maxFileBytes / 1024)} KB；缺失项请留空，不得用 0 代替。
                  </span>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={working || !uploadFile}
                    onClick={() => runImport(false)}
                  >
                    {working ? '校验中…' : '上传校验并预览差异'}
                  </button>
                  <button
                    type="button"
                    className="btn adm-btn-green"
                    disabled={working || !uploadFile || !importPreview}
                    onClick={() => runImport(true)}
                  >
                    确认写入草稿
                  </button>
                  {importPreview && (
                    <span className="adm-tag adm-tag-green">
                      校验通过 · {importPreview.format.toUpperCase()} · 数据{' '}
                      {importPreview.importedRows} 行 · 新增 {importPreview.addedCount} · 更新{' '}
                      {importPreview.updatedCount} · 未变化 {importPreview.unchangedCount} · 合并后共{' '}
                      {importPreview.totalCount} 种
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
                    <strong style={{ color: '#1f7a4d' }}> 新增 {importPreview.addedCount} </strong>种、
                    <strong style={{ color: '#1f5fbf' }}> 更新 {importPreview.updatedCount} </strong>种、
                    <strong style={{ color: '#5a6570' }}> 未变化 {importPreview.unchangedCount} </strong>
                    种，合并后草稿共 <strong>{importPreview.totalCount}</strong> 种。当前尚未写入草稿，点击「确认写入草稿」后生效（仍需发布才会替换前台）。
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
                    堆型列表（{filteredItems.length} / {items.length}）
                  </strong>
                  <span className="adm-tag adm-tag-blue">共 {items.length} 种</span>
                </div>
                <input
                  type="search"
                  className="adm-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索堆型编号、名称或安全壳类型…"
                  aria-label="搜索堆型"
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
                <button type="button" className="adm-btn-dashed" onClick={addNewItem}>
                  ＋ 新增堆型
                </button>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 6,
                    fontSize: 11.5,
                    color: '#5a6570',
                  }}
                >
                  <span className="adm-tag adm-tag-gray">公开 {items.length - internalCount}</span>
                  <span className="adm-tag adm-tag-blue">内部整行 {internalCount}</span>
                  <span className="adm-tag adm-tag-amber">含受限模块 {restrictedCount}</span>
                </div>
                <div className="adm-scroll-list">
                  {filteredItems.length === 0 ? (
                    <p className="hint" style={{ margin: 0 }}>
                      {items.length === 0
                        ? '当前草稿暂无堆型，点击「新增堆型」开始维护。'
                        : '没有符合搜索 / 筛选条件的堆型。'}
                    </p>
                  ) : (
                    filteredItems.map((row) => {
                      const active = row.key === selectedKey
                      const restricted = formatModuleVisibilityText(row.moduleVisibility)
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
                              {row.name.trim() || '（未命名堆型）'}
                            </strong>
                            <span className="adm-mono" style={{ fontSize: 11, color: '#5a6570' }}>
                              {row.id.trim() || '—'}
                            </span>
                            <span style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                              {row.visibility === 'internal' && (
                                <span className="adm-tag adm-tag-blue">内部整行</span>
                              )}
                              {restricted && <span className="adm-tag adm-tag-amber">{restricted}</span>}
                              {(errs > 0 || dup) && (
                                <span className="adm-tag adm-tag-red">
                                  {dup && !row.id.trim() ? '编号重复' : errs > 0 ? `${errs} 项待修正` : '编号重复'}
                                </span>
                              )}
                            </span>
                          </span>
                          <span
                            className="adm-dot"
                            style={{
                              background: row.visibility === 'internal' ? '#1f5fbf' : '#1f7a4d',
                            }}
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
                    <p style={{ margin: '0 0 8px' }}>请从左侧选择堆型，或点击「新增堆型」新建一条。</p>
                    <button type="button" className="btn btn-primary" onClick={addNewItem}>
                      ＋ 新增堆型
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="adm-detail-head">
                      <div className="adm-head-left">
                        <strong style={{ fontSize: 15, color: '#0b2545' }}>
                          {selected.name.trim() || '（未命名堆型）'}
                        </strong>
                        <span className="adm-mono" style={{ fontSize: 12, color: '#5a6570' }}>
                          {selected.id.trim() || '—'}
                        </span>
                        <span
                          className={
                            selected.visibility === 'internal'
                              ? 'adm-tag adm-tag-blue'
                              : 'adm-tag adm-tag-green'
                          }
                        >
                          {visibilityLabel(selected.visibility) === '内部' ? '内部整行（仅登录可见）' : '公开'}
                        </span>
                        {formatModuleVisibilityText(selected.moduleVisibility) && (
                          <span className="adm-tag adm-tag-amber">
                            受限模块：{formatModuleVisibilityText(selected.moduleVisibility)}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                        {confirmDelete ? (
                          <>
                            <button
                              type="button"
                              className="btn adm-btn-danger"
                              onClick={deleteSelected}
                              disabled={working}
                            >
                              确认删除
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline"
                              onClick={() => setConfirmDelete(false)}
                            >
                              取消
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn adm-btn-danger-outline"
                            onClick={() => setConfirmDelete(true)}
                            disabled={working}
                          >
                            删除此堆型
                          </button>
                        )}
                      </div>
                    </div>

                    {liveIssues.length > 0 && (
                      <div className="adm-plan-errors" role="alert">
                        <strong>当前条目有 {liveIssues.length} 项待修正：</strong>
                        <ul>
                          {liveIssues.map((issue) => (
                            <li key={`${issue.field}-${issue.message}`}>
                              {issue.column}：{issue.message}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="adm-plan-editor-note">
                      数值指标缺失请留空（保存后为 <code>null</code>，前台展示「待补」），不得用 0 误导；额定电功率、安全壳直径/高度须大于 0，房间数/主泵数量/安装点数/焊口数/试验数须为非负整数。
                    </div>

                    <div className="adm-grid-2">
                      <label className="field">
                        堆型编号（id）<span style={{ color: '#b42318' }}>*</span>
                        <input
                          value={selected.id}
                          onChange={(e) =>
                            updateSelected((row) => ({ ...row, id: e.target.value }))
                          }
                          placeholder="如 cgn-hpr10"
                          style={
                            issueByField.has('id')
                              ? { borderColor: '#b42318', background: '#fff7f6' }
                              : undefined
                          }
                        />
                        {issueByField.has('id') && (
                          <small style={{ color: '#b42318', fontSize: 11.5 }}>
                            {issueByField.get('id')?.message}
                          </small>
                        )}
                      </label>

                      <label className="field">
                        堆型名称（name）<span style={{ color: '#b42318' }}>*</span>
                        <input
                          value={selected.name}
                          onChange={(e) =>
                            updateSelected((row) => ({ ...row, name: e.target.value }))
                          }
                          placeholder="如 中广核华龙一号 1.0"
                          style={
                            issueByField.has('name')
                              ? { borderColor: '#b42318', background: '#fff7f6' }
                              : undefined
                          }
                        />
                        {issueByField.has('name') && (
                          <small style={{ color: '#b42318', fontSize: 11.5 }}>
                            {issueByField.get('name')?.message}
                          </small>
                        )}
                      </label>

                      <label className="field">
                        可见级别（整行）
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
                          <option value="internal">内部（整行仅登录内部可见，游客接口由后端过滤）</option>
                        </select>
                      </label>

                      <div className="field admin-check">
                        仅登录内部可见模块（按分组）
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px' }}>
                          {REACTOR_BENCHMARK_GROUPS.map((group) => (
                            <label
                              key={group.id}
                              className="admin-check-row"
                              style={{ cursor: 'pointer', fontSize: 12.5 }}
                              title={`勾选后「${group.label}」指标仅登录内部可见，游客接口由后端置空`}
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(selected.moduleVisibility[group.id])}
                                onChange={() => toggleModule(group.id)}
                              />
                              <span>{group.shortLabel}</span>
                            </label>
                          ))}
                        </div>
                        <small style={{ color: '#5a6570', fontSize: 11.5, fontWeight: 400 }}>
                          被标记模块的数值/文本指标在游客接口中由后端置空并提示「仅登录内部可见」。
                        </small>
                      </div>
                    </div>

                    {REACTOR_BENCHMARK_GROUPS.map((group) => {
                      const defs = REACTOR_BENCHMARK_COLUMN_DEFS.filter(
                        (col) => col.group === group.id,
                      )
                      return (
                        <div key={group.id} style={{ marginTop: 16 }}>
                          <h4
                            style={{
                              margin: '0 0 8px',
                              fontSize: 13.5,
                              color: '#0b2545',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                            }}
                          >
                            <span className="adm-tag adm-tag-blue">{group.shortLabel}</span>
                            {group.label}
                            {selected.moduleVisibility[group.id] && (
                              <span className="adm-tag adm-tag-amber">仅登录内部可见</span>
                            )}
                          </h4>
                          <div className="adm-grid-2">
                            {defs.map((def) => {
                              const key = String(def.key)
                              if (def.kind === 'text') {
                                return (
                                  <label key={key} className="field" title={def.description}>
                                    {def.label}
                                    <input
                                      value={selected.containmentType}
                                      onChange={(e) =>
                                        updateSelected((row) => ({
                                          ...row,
                                          containmentType: e.target.value,
                                        }))
                                      }
                                      placeholder="如 双层安全壳 / 钢制安全壳（单层钢壳）"
                                      style={
                                        issueByField.has('containmentType')
                                          ? { borderColor: '#b42318', background: '#fff7f6' }
                                          : undefined
                                      }
                                    />
                                    {issueByField.has('containmentType') && (
                                      <small style={{ color: '#b42318', fontSize: 11.5 }}>
                                        {issueByField.get('containmentType')?.message}
                                      </small>
                                    )}
                                  </label>
                                )
                              }
                              if (def.kind !== 'number' && def.kind !== 'integer') return null
                              const numericKey = def.key as ReactorBenchmarkNumericKey
                              const issue = issueByField.get(numericKey)
                              return (
                                <label key={numericKey} className="field" title={def.description}>
                                  {def.label}
                                  <span
                                    style={{
                                      fontWeight: 400,
                                      fontSize: 11.5,
                                      color: '#5a6570',
                                      marginLeft: 4,
                                    }}
                                  >
                                    （{def.unit}
                                    {def.required.includes('留空') ? '，留空为待补' : ''}）
                                  </span>
                                  <input
                                    inputMode="decimal"
                                    value={selected.numbers[numericKey]}
                                    onChange={(e) => updateNumber(numericKey, e.target.value)}
                                    placeholder="留空表示待补"
                                    style={
                                      issue
                                        ? { borderColor: '#b42318', background: '#fff7f6' }
                                        : undefined
                                    }
                                  />
                                  {issue && (
                                    <small style={{ color: '#b42318', fontSize: 11.5 }}>
                                      {issue.message}
                                    </small>
                                  )}
                                </label>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}

                    <div style={{ marginTop: 16 }}>
                      <h4 style={{ margin: '0 0 8px', fontSize: 13.5, color: '#0b2545' }}>
                        <span className="adm-tag adm-tag-gray" style={{ marginRight: 8 }}>
                          备注
                        </span>
                        说明文本
                      </h4>
                      <div className="adm-grid-2">
                        <label className="field" title={DEF_BY_KEY.remark?.description}>
                          备注（≤300 字）
                          <textarea
                            rows={3}
                            value={selected.remark}
                            onChange={(e) =>
                              updateSelected((row) => ({ ...row, remark: e.target.value }))
                            }
                            placeholder="堆型配置特点或缺失项说明"
                            style={
                              issueByField.has('remark')
                                ? { borderColor: '#b42318', background: '#fff7f6' }
                                : undefined
                            }
                          />
                          {issueByField.has('remark') && (
                            <small style={{ color: '#b42318', fontSize: 11.5 }}>
                              {issueByField.get('remark')?.message}
                            </small>
                          )}
                        </label>
                        <label className="field" title={DEF_BY_KEY.basisNote?.description}>
                          口径说明（≤500 字）
                          <textarea
                            rows={3}
                            value={selected.basisNote}
                            onChange={(e) =>
                              updateSelected((row) => ({ ...row, basisNote: e.target.value }))
                            }
                            placeholder="该堆型工程量的统计口径说明，例如核岛范围、是否含常规岛等"
                            style={
                              issueByField.has('basisNote')
                                ? { borderColor: '#b42318', background: '#fff7f6' }
                                : undefined
                            }
                          />
                          {issueByField.has('basisNote') && (
                            <small style={{ color: '#b42318', fontSize: 11.5 }}>
                              {issueByField.get('basisNote')?.message}
                            </small>
                          )}
                        </label>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="adm-panel" id="reactor-batch-history">
        <div className="adm-panel-head">
          <h3>堆型对标批次历史（最近 50 条，按时间倒序）</h3>
          <span className="hint" style={{ margin: 0 }}>
            支持一键回滚切回任一历史发布批次；发布、切回与导入操作均写入审计日志
          </span>
        </div>
        {batches.length === 0 ? (
          <p className="hint">暂无批次历史。</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="data admin-table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>batch</th>
                  <th>动作</th>
                  <th>操作人</th>
                  <th>备注</th>
                  <th>数据日</th>
                  <th>类型</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td className="adm-mono">{dateText(b.at)}</td>
                    <td className="adm-mono" style={{ fontWeight: 650, color: '#0b2545' }}>
                      {b.batch}
                    </td>
                    <td>{actionLabel(b.action)}</td>
                    <td className="adm-mono">{b.by ?? '—'}</td>
                    <td className="admin-wrap-cell">{b.note ?? '—'}</td>
                    <td className="adm-mono">{b.dataAsOf ?? '—'}</td>
                    <td>
                      <span className={b.isExample ? 'adm-tag adm-tag-amber' : 'adm-tag adm-tag-green'}>
                        {b.isExample ? '示例' : '正式'}
                      </span>
                    </td>
                    <td>
                      {confirmBatchId === b.id ? (
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn adm-btn-danger"
                            disabled={working}
                            onClick={() => activate(b)}
                          >
                            确认切回
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() => setConfirmBatchId('')}
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-outline"
                          disabled={working}
                          onClick={() => setConfirmBatchId(b.id)}
                        >
                          切回此批次
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}
