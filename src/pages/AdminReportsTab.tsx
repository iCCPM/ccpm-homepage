import { useEffect, useRef, useState } from 'react'
import {
  client,
  type ReportAdminItem,
  type ReportCategory,
  type ReportInput,
  type ReportStatus,
  type ReportVisibility,
} from '../api/client'

const CATEGORY_OPTIONS: Array<{ id: ReportCategory; label: string }> = [
  { id: 'global_trend', label: '全球核电趋势' },
  { id: 'domestic_gen3', label: '国内三代前景' },
  { id: 'reactor_benchmark', label: '堆型与施工对标' },
  { id: 'policy_economics', label: '政策与经济性' },
]

const VISIBILITY_OPTIONS: Array<{ id: ReportVisibility; label: string; hint: string }> = [
  { id: 'public', label: '公开', hint: '游客与所有登录角色可读、可预览、可下载' },
  { id: 'internal', label: '内部', hint: '任意登录用户可读、可预览、可下载，游客锁定' },
  { id: 'restricted', label: '受限', hint: '仅具备受限报告阅读权限的角色可访问，叠加实名水印与审计' },
]

const STATUS_LABEL: Record<ReportStatus, string> = {
  draft: '草稿',
  pending: '待审核',
  approved: '已通过',
  published: '已发布',
  rejected: '已退回',
  withdrawn: '已撤回',
}

const STATUS_CLASS: Record<ReportStatus, string> = {
  draft: 'adm-tag adm-tag-gray',
  pending: 'adm-tag adm-tag-amber',
  approved: 'adm-tag adm-tag-green',
  published: 'adm-tag adm-tag-green',
  rejected: 'adm-tag adm-tag-red',
  withdrawn: 'adm-tag adm-tag-gray',
}

const ALLOWED_EXT = ['.pdf', '.ppt', '.pptx', '.doc', '.docx']
const MAX_FILE_BYTES = 20 * 1024 * 1024

interface BenchmarkDraft {
  label: string
  unit: string
  nameA: string
  valueA: string
  nameB: string
  valueB: string
  note: string
}

interface PendingFile {
  name: string
  base64: string
  size: number
}

const AR_STYLES = `
.ar-layout { display: grid; grid-template-columns: 320px minmax(0, 1fr); gap: 16px; align-items: start; }
.ar-list { background: #f7f9fb; border: 1px solid rgba(11, 37, 69, 0.1); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 9px; }
.ar-list-items { display: grid; gap: 7px; max-height: 640px; overflow-y: auto; padding-right: 2px; }
.ar-list-item { width: 100%; text-align: left; border: 1px solid rgba(11, 37, 69, 0.1); background: #fff; border-radius: 9px; padding: 9px 11px; cursor: pointer; display: grid; gap: 5px; transition: border-color 0.15s ease, background-color 0.15s ease; }
.ar-list-item:hover { border-color: rgba(31, 95, 191, 0.45); }
.ar-list-item.active { border: 1.5px solid #1f5fbf; background: #eef3f8; box-shadow: 0 0 0 1px rgba(31, 95, 191, 0.15); }
.ar-list-title { font-size: 13px; font-weight: 700; color: #0b2545; line-height: 1.4; word-break: break-word; }
.ar-list-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; font-size: 11px; color: #5a6570; }
.ar-editor { background: #fff; border: 1px solid rgba(11, 37, 69, 0.1); border-radius: 12px; padding: 16px 18px; min-width: 0; display: grid; gap: 14px; }
.ar-editor-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding-bottom: 10px; border-bottom: 1px solid rgba(11, 37, 69, 0.1); }
.ar-editor-head h3 { margin: 0; font-size: 16px; color: #0b2545; font-weight: 750; }
.ar-section { border: 1px solid rgba(11, 37, 69, 0.1); border-radius: 10px; padding: 12px 14px; background: #fbfcfd; display: grid; gap: 10px; }
.ar-section-title { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 13px; font-weight: 750; color: #0b2545; }
.ar-section-title small { font-weight: 600; font-size: 11.5px; color: #5a6570; }
.ar-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 12px; }
.ar-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; }
.ar-grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px 12px; }
.ar-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; margin: 0; }
.ar-field span { font-size: 11.5px; font-weight: 700; color: #5a6570; }
.ar-field input, .ar-field select, .ar-field textarea { width: 100%; min-width: 0; border: 1px solid rgba(11, 37, 69, 0.16); border-radius: 7px; padding: 7px 9px; font-size: 12.5px; background: #fff; color: #1f2933; font-family: inherit; }
.ar-field textarea { resize: vertical; line-height: 1.6; }
.ar-field input:focus, .ar-field select:focus, .ar-field textarea:focus { outline: 2px solid rgba(31, 95, 191, 0.22); border-color: #1f5fbf; }
.ar-highlight-row { display: grid; grid-template-columns: 26px minmax(0, 1fr) auto; gap: 8px; align-items: start; }
.ar-num-badge { width: 26px; height: 26px; border-radius: 6px; background: #0b2545; color: #fff; font-size: 11px; font-weight: 700; font-family: ui-monospace, Consolas, monospace; display: inline-flex; align-items: center; justify-content: center; margin-top: 4px; }
.ar-bench-row { display: grid; grid-template-columns: minmax(140px, 1.3fr) 80px minmax(110px, 1fr) 76px minmax(110px, 1fr) 76px minmax(90px, 0.9fr) auto; gap: 6px; align-items: end; padding: 9px 10px; border: 1px solid rgba(11, 37, 69, 0.1); border-radius: 8px; background: #fff; }
.ar-bench-row .ar-field input { padding: 6px 7px; font-size: 12px; }
.ar-file-box { border: 1.5px dashed rgba(31, 95, 191, 0.45); border-radius: 9px; background: #f7f9fb; padding: 12px 14px; display: grid; gap: 8px; }
.ar-file-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; font-size: 12.5px; color: #3d4754; }
.ar-file-chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 999px; background: #eef3f8; color: #1f5fbf; border: 1px solid rgba(31, 95, 191, 0.24); font-size: 11.5px; font-weight: 700; max-width: 100%; word-break: break-all; }
.ar-file-chip.is-new { background: #e3f3eb; color: #1f7a4d; border-color: rgba(31, 122, 77, 0.24); }
.ar-file-err { margin: 0; color: #b42318; font-size: 12px; font-weight: 650; }
.ar-file-hint { margin: 0; font-size: 11.5px; color: #5a6570; line-height: 1.55; }
.ar-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding-top: 12px; border-top: 1px solid rgba(11, 37, 69, 0.1); }
.ar-actions .btn { white-space: nowrap; }
.ar-reject-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 12px; border-radius: 9px; background: #fff9f8; border: 1px solid rgba(180, 35, 24, 0.22); }
.ar-reject-row input { flex: 1 1 260px; border: 1px solid rgba(180, 35, 24, 0.3); border-radius: 7px; padding: 7px 9px; font-size: 12.5px; background: #fff; }
.ar-reject-note { margin: 0; padding: 8px 11px; border-radius: 8px; background: #fdecea; border: 1px solid rgba(180, 35, 24, 0.22); color: #8a1c12; font-size: 12.5px; line-height: 1.55; }
.ar-stepper { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.ar-step { background: #f7f9fb; border: 1px solid rgba(11, 37, 69, 0.1); border-radius: 7px; padding: 6px 4px; text-align: center; font-size: 11.5px; font-weight: 700; color: #5a6570; }
.ar-step.done { background: #e3f3eb; border-color: rgba(31, 122, 77, 0.25); color: #1f7a4d; }
.ar-step.current { background: #eef3f8; border-color: #1f5fbf; color: #1f5fbf; }
.ar-step.rejected { background: #fdecea; border-color: rgba(180, 35, 24, 0.25); color: #b42318; }
.ar-empty { padding: 22px 12px; text-align: center; color: #5a6570; font-size: 12.5px; background: #f7f9fb; border: 1px dashed rgba(11, 37, 69, 0.12); border-radius: 10px; }
@media (max-width: 1180px) {
  .ar-layout { grid-template-columns: 1fr; }
  .ar-bench-row { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .ar-grid-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 720px) {
  .ar-grid-3, .ar-grid-2, .ar-grid-4 { grid-template-columns: 1fr; }
}
`

function emptyBenchmark(): BenchmarkDraft {
  return { label: '', unit: '示例指数', nameA: '', valueA: '', nameB: '', valueB: '', note: '示例数据，非真实统计' }
}

function defaultForm() {
  return {
    title: '',
    category: 'global_trend' as ReportCategory,
    org: '',
    publishYear: '2026',
    pageCount: '1',
    visibility: 'internal' as ReportVisibility,
    summary: '',
    body: '',
    highlights: ['', '', ''],
    benchmarks: [] as BenchmarkDraft[],
  }
}

type FormState = ReturnType<typeof defaultForm>

function formFromItem(item: ReportAdminItem): FormState {
  return {
    title: item.title,
    category: item.category,
    org: item.org,
    publishYear: String(item.publishYear || new Date().getFullYear()),
    pageCount: String(item.pageCount || 1),
    visibility: item.visibility,
    summary: item.summary,
    body: item.body,
    highlights: item.highlights.length >= 2 ? [...item.highlights] : [...item.highlights, '', ''].slice(0, 2),
    benchmarks: item.benchmarkItems.map((b) => ({
      label: b.label,
      unit: b.unit,
      nameA: b.seriesA?.name || '',
      valueA: String(b.seriesA?.value ?? ''),
      nameB: b.seriesB?.name || '',
      valueB: String(b.seriesB?.value ?? ''),
      note: b.note || '',
    })),
  }
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function buildPayload(form: FormState): { ok: true; payload: ReportInput } | { ok: false; error: string } {
  const title = form.title.trim()
  if (!title) return { ok: false, error: '请填写报告标题' }
  const org = form.org.trim()
  if (!org) return { ok: false, error: '请填写出品机构' }
  const publishYear = Number(form.publishYear)
  if (!Number.isInteger(publishYear) || publishYear < 1900 || publishYear > 2100) {
    return { ok: false, error: '发布年份须为 1900–2100 的整数' }
  }
  const pageCount = Number(form.pageCount)
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    return { ok: false, error: '页数须为正整数' }
  }
  const summary = form.summary.trim()
  if (!summary) return { ok: false, error: '请填写报告简介' }
  const highlights = form.highlights.map((h) => h.trim())
  if (highlights.some((h) => !h)) {
    return { ok: false, error: '核心结论速读每条均须非空（2–4 条）' }
  }
  if (highlights.length < 2 || highlights.length > 4) {
    return { ok: false, error: '核心结论速读须为 2–4 条' }
  }
  const benchmarkItems: ReportInput['benchmarkItems'] = []
  for (let i = 0; i < form.benchmarks.length; i++) {
    const b = form.benchmarks[i]
    const touched = [b.label, b.nameA, b.valueA, b.nameB, b.valueB, b.note].some((x) => x.trim() !== '')
    if (!touched) continue
    const label = b.label.trim()
    const nameA = b.nameA.trim()
    const nameB = b.nameB.trim()
    const valueA = Number(b.valueA)
    const valueB = Number(b.valueB)
    if (!label || !nameA || !nameB || b.valueA.trim() === '' || b.valueB.trim() === '') {
      return { ok: false, error: `第 ${i + 1} 项对标要点缺少指标名、系列名称或数值` }
    }
    if (!Number.isFinite(valueA) || !Number.isFinite(valueB)) {
      return { ok: false, error: `第 ${i + 1} 项对标要点的数值不合法` }
    }
    benchmarkItems.push({
      label,
      unit: b.unit.trim() || '示例指数',
      seriesA: { name: nameA, value: valueA },
      seriesB: { name: nameB, value: valueB },
      ...(b.note.trim() ? { note: b.note.trim() } : {}),
    })
  }
  return {
    ok: true,
    payload: {
      title,
      category: form.category,
      org,
      publishYear,
      pageCount,
      visibility: form.visibility,
      summary,
      highlights,
      benchmarkItems,
      body: form.body,
    },
  }
}

function ReportStepper({ status }: { status: ReportStatus }) {
  const isRejected = status === 'rejected'
  const isPending = status === 'pending'
  const isApproved = status === 'approved'
  const isPublished = status === 'published'
  const steps = [
    { label: '草稿', cls: status === 'draft' ? 'current' : 'done', mark: status === 'draft' ? '●' : '✓' },
    {
      label: isRejected ? '已退回' : '待审核',
      cls: isRejected ? 'rejected' : isPending ? 'current' : isApproved || isPublished ? 'done' : '',
      mark: isRejected ? '!' : isPending ? '●' : isApproved || isPublished ? '✓' : '○',
    },
    {
      label: '已通过',
      cls: isApproved ? 'current' : isPublished ? 'done' : '',
      mark: isApproved ? '●' : isPublished ? '✓' : '○',
    },
    {
      label: '已发布',
      cls: isPublished ? 'done' : '',
      mark: isPublished ? '✓' : '○',
    },
  ]
  return (
    <div className="ar-stepper" aria-label="行业报告流转步骤条">
      {steps.map((s) => (
        <div key={s.label} className={`ar-step ${s.cls}`}>
          {s.label} {s.mark}
        </div>
      ))}
    </div>
  )
}

export function ReportsTab({ setMsg }: { setMsg: (message: string) => void }) {
  const [items, setItems] = useState<ReportAdminItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(defaultForm)
  const [currentItem, setCurrentItem] = useState<ReportAdminItem | null>(null)
  const [pendingFile, setPendingFile] = useState<PendingFile | null>(null)
  const [fileError, setFileError] = useState('')
  const [rejectReason, setRejectReason] = useState('')
  const [busy, setBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const applyItem = (item: ReportAdminItem) => {
    setSelectedId(item.id)
    setCurrentItem(item)
    setForm(formFromItem(item))
    setPendingFile(null)
    setFileError('')
    setRejectReason('')
  }

  const reload = async () => {
    const res = await client.adminReports()
    setItems(Array.isArray(res.items) ? res.items : [])
    return res.items
  }

  useEffect(() => {
    let cancelled = false
    client
      .adminReports()
      .then((res) => {
        if (cancelled) return
        setItems(Array.isArray(res.items) ? res.items : [])
        setLoaded(true)
      })
      .catch((e: Error) => {
        if (cancelled) return
        setMsg(e.message)
        setLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [setMsg])

  const startNew = () => {
    setSelectedId(null)
    setCurrentItem(null)
    setForm(defaultForm())
    setPendingFile(null)
    setFileError('')
    setRejectReason('')
    setMsg('已切换到新建行业报告')
  }

  const patch = (partial: Partial<FormState>) => setForm((prev) => ({ ...prev, ...partial }))

  const onPickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const lower = file.name.toLowerCase()
    const dot = lower.lastIndexOf('.')
    const ext = dot >= 0 ? lower.slice(dot) : ''
    if (!ALLOWED_EXT.includes(ext)) {
      setFileError('仅支持 .pdf / .ppt / .pptx / .doc / .docx 文件')
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      setFileError('文件超过 20MB 限制，请压缩后重新选择')
      return
    }
    if (file.size === 0) {
      setFileError('所选文件为空，请重新选择')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const idx = result.indexOf(',')
      const base64 = idx >= 0 ? result.slice(idx + 1) : result
      setPendingFile({ name: file.name, base64, size: file.size })
      setFileError('')
    }
    reader.onerror = () => setFileError('读取本地文件失败，请重试')
    reader.readAsDataURL(file)
  }

  const save = async (): Promise<ReportAdminItem | null> => {
    const built = buildPayload(form)
    if (!built.ok) {
      setMsg(built.error)
      return null
    }
    if (!selectedId) {
      const body: ReportInput = pendingFile
        ? { ...built.payload, fileName: pendingFile.name, fileBase64: pendingFile.base64 }
        : built.payload
      const res = await client.adminCreateReport(body)
      applyItem(res.item)
      await reload()
      setMsg(`已保存草稿：${res.item.title}`)
      return res.item
    }
    const res = await client.adminUpdateReport(selectedId, built.payload)
    let item = res.item
    if (pendingFile) {
      const up = await client.adminUploadReportFile(selectedId, {
        name: pendingFile.name,
        base64: pendingFile.base64,
      })
      item = up.item
    }
    applyItem(item)
    await reload()
    setMsg(
      pendingFile
        ? `已保存并替换报告文件：${item.title}`
        : `已保存修改：${item.title}`,
    )
    return item
  }

  const guardedSave = async () => {
    if (busy) return
    setBusy(true)
    setMsg('')
    try {
      await save()
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const transition = async (
    action: 'submit' | 'approve' | 'publish' | 'reject' | 'withdraw' | 'revise',
    opts: { saveFirst?: boolean; reason?: string } = {},
  ) => {
    if (busy) return
    if (action === 'reject' && !(opts.reason || '').trim()) {
      setMsg('退回必须填写原因')
      return
    }
    setBusy(true)
    setMsg('')
    try {
      let id = selectedId
      if (opts.saveFirst || !id) {
        const saved = await save()
        if (!saved) return
        id = saved.id
      }
      if (!id) return
      const res = await client.adminReportTransition(id, action, opts.reason)
      applyItem(res.item)
      await reload()
      const labels: Record<string, string> = {
        submit: '已提交审核',
        approve: '审核通过',
        publish: '已发布上线',
        reject: '已退回',
        withdraw: '已撤回',
        revise: '已重新进入草稿',
      }
      setMsg(`${labels[action] || action}：${res.item.title}`)
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (!loaded) {
    return (
      <div className="adm-panel">
        <p className="hint">正在读取行业报告列表…</p>
      </div>
    )
  }

  const status: ReportStatus = currentItem ? currentItem.status : 'draft'
  const canEditMeta = true
  const canSubmit = !currentItem || ['draft', 'rejected', 'withdrawn'].includes(status)
  const canApprove = Boolean(currentItem) && status === 'pending'
  const canPublish = Boolean(currentItem) && status === 'approved'
  const canReject = Boolean(currentItem) && (status === 'pending' || status === 'approved')
  const canWithdraw = Boolean(currentItem) && ['pending', 'approved', 'published'].includes(status)
  const canRevise = Boolean(currentItem) && ['rejected', 'withdrawn'].includes(status)

  return (
    <>
      <style>{AR_STYLES}</style>
      <div className="adm-panel" style={{ marginBottom: 14 }}>
        <div className="adm-panel-head" style={{ marginBottom: 6 }}>
          <div className="adm-head-left">
            <h3>行业报告后台</h3>
            <span className="adm-tag adm-tag-blue">零代码页签</span>
            <span className="adm-tag adm-tag-gray">共 {items.length} 份</span>
          </div>
          <span className="adm-role-pill">草稿 → 提交审核 → 审核通过 → 发布上线（支持退回 / 撤回）</span>
        </div>
        <p className="hint" style={{ margin: 0 }}>
          发布前必须上传本地 PDF / PPT / Word 文件（≤20MB，UUID 落盘到 report-files）。每次新建、编辑、上传与状态流转均写入审计日志；上架后前台书架立即可查、可预览、可下载。
        </p>
      </div>

      <div className="ar-layout">
        <aside className="ar-list">
          <button type="button" className="adm-btn-dashed" onClick={startNew}>
            ＋ 新建行业报告
          </button>
          <div className="ar-list-items">
            {items.length === 0 ? (
              <div className="ar-empty">暂无行业报告，点击上方按钮新建。</div>
            ) : (
              items.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  className={`ar-list-item${selectedId === it.id ? ' active' : ''}`}
                  onClick={() => {
                    applyItem(it)
                    setMsg('')
                  }}
                >
                  <span className="ar-list-title">{it.title}</span>
                  <span className="ar-list-meta">
                    <span className={STATUS_CLASS[it.status]}>{STATUS_LABEL[it.status]}</span>
                    <span className="adm-tag adm-tag-gray">{it.visibilityLabel}</span>
                    <span>{it.publishYear} 年</span>
                    <span>{it.fileFormat}</span>
                    {!it.attachment && <span style={{ color: '#b42318', fontWeight: 700 }}>未上传文件</span>}
                  </span>
                </button>
              ))
            )}
          </div>
        </aside>

        <div className="ar-editor">
          <div className="ar-editor-head">
            <h3>{selectedId ? `编辑：${currentItem?.title || ''}` : '新建行业报告'}</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {currentItem ? (
                <>
                  <span className={STATUS_CLASS[status]}>{STATUS_LABEL[status]}</span>
                  <span className="adm-tag adm-tag-gray">{currentItem.visibilityLabel}</span>
                  {currentItem.isExample && <span className="adm-tag adm-tag-amber">示例种子</span>}
                </>
              ) : (
                <span className="adm-tag adm-tag-gray">新建草稿</span>
              )}
            </div>
          </div>

          {currentItem && <ReportStepper status={status} />}

          {currentItem?.rejectReason && (
            <p className="ar-reject-note">退回原因：{currentItem.rejectReason}</p>
          )}

          <div className="ar-section">
            <div className="ar-section-title">
              <span>基础信息</span>
              <small>标题、分类、机构、年份、页数与可见范围</small>
            </div>
            <div className="ar-grid-3">
              <label className="ar-field" style={{ gridColumn: '1 / -1' }}>
                <span>报告标题 *</span>
                <input
                  type="text"
                  value={form.title}
                  placeholder="例如：全球核电发展趋势报告（示例）"
                  onChange={(e) => patch({ title: e.target.value })}
                />
              </label>
              <label className="ar-field">
                <span>主题分类 *</span>
                <select
                  value={form.category}
                  onChange={(e) => patch({ category: e.target.value as ReportCategory })}
                >
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ar-field">
                <span>出品机构 *</span>
                <input
                  type="text"
                  value={form.org}
                  placeholder="例如：集团内部研究团队（示例）"
                  onChange={(e) => patch({ org: e.target.value })}
                />
              </label>
              <label className="ar-field">
                <span>可见范围 *</span>
                <select
                  value={form.visibility}
                  onChange={(e) => patch({ visibility: e.target.value as ReportVisibility })}
                >
                  {VISIBILITY_OPTIONS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ar-field">
                <span>发布年份 *</span>
                <input
                  type="number"
                  min={1900}
                  max={2100}
                  value={form.publishYear}
                  onChange={(e) => patch({ publishYear: e.target.value })}
                />
              </label>
              <label className="ar-field">
                <span>页数 *</span>
                <input
                  type="number"
                  min={1}
                  value={form.pageCount}
                  onChange={(e) => patch({ pageCount: e.target.value })}
                />
              </label>
              <div className="ar-field">
                <span>权限说明</span>
                <div style={{ fontSize: 12, color: '#3d4754', lineHeight: 1.55, paddingTop: 4 }}>
                  {VISIBILITY_OPTIONS.find((v) => v.id === form.visibility)?.hint}
                </div>
              </div>
            </div>
          </div>

          <div className="ar-section">
            <div className="ar-section-title">
              <span>核心结论速读与简介</span>
              <small>核心结论 2–4 条，前台卡片与详情页展示</small>
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              {form.highlights.map((h, idx) => (
                <div className="ar-highlight-row" key={idx}>
                  <span className="ar-num-badge">{idx + 1}</span>
                  <input
                    type="text"
                    className="input"
                    style={{ width: '100%', border: '1px solid rgba(11,37,69,0.16)', borderRadius: 7, padding: '7px 9px', fontSize: 12.5 }}
                    placeholder={`核心结论 ${idx + 1}（必填）`}
                    value={h}
                    onChange={(e) => {
                      const next = [...form.highlights]
                      next[idx] = e.target.value
                      patch({ highlights: next })
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={form.highlights.length <= 2}
                    title={form.highlights.length <= 2 ? '至少保留 2 条核心结论' : '删除该条'}
                    onClick={() => {
                      const next = form.highlights.filter((_, i) => i !== idx)
                      patch({ highlights: next })
                    }}
                  >
                    删除
                  </button>
                </div>
              ))}
              <div>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={form.highlights.length >= 4}
                  onClick={() => patch({ highlights: [...form.highlights, ''] })}
                >
                  ＋ 添加一条结论（{form.highlights.length}/4）
                </button>
              </div>
            </div>
            <label className="ar-field">
              <span>报告简介 *</span>
              <textarea
                rows={3}
                value={form.summary}
                placeholder="简要说明报告范围、口径与使用边界"
                onChange={(e) => patch({ summary: e.target.value })}
              />
            </label>
          </div>

          <div className="ar-section">
            <div className="ar-section-title">
              <span>可选对标要点</span>
              <small>用于详情页生成纯矢量对标图示；示例数据须标注示例口径</small>
            </div>
            {form.benchmarks.length === 0 ? (
              <p className="ar-file-hint">未配置对标要点（可选）。</p>
            ) : (
              form.benchmarks.map((b, idx) => (
                <div className="ar-bench-row" key={idx}>
                  <label className="ar-field">
                    <span>指标名</span>
                    <input
                      type="text"
                      value={b.label}
                      onChange={(e) => {
                        const next = [...form.benchmarks]
                        next[idx] = { ...next[idx], label: e.target.value }
                        patch({ benchmarks: next })
                      }}
                    />
                  </label>
                  <label className="ar-field">
                    <span>单位</span>
                    <input
                      type="text"
                      value={b.unit}
                      onChange={(e) => {
                        const next = [...form.benchmarks]
                        next[idx] = { ...next[idx], unit: e.target.value }
                        patch({ benchmarks: next })
                      }}
                    />
                  </label>
                  <label className="ar-field">
                    <span>系列 A 名称</span>
                    <input
                      type="text"
                      value={b.nameA}
                      onChange={(e) => {
                        const next = [...form.benchmarks]
                        next[idx] = { ...next[idx], nameA: e.target.value }
                        patch({ benchmarks: next })
                      }}
                    />
                  </label>
                  <label className="ar-field">
                    <span>A 数值</span>
                    <input
                      type="number"
                      step="any"
                      value={b.valueA}
                      onChange={(e) => {
                        const next = [...form.benchmarks]
                        next[idx] = { ...next[idx], valueA: e.target.value }
                        patch({ benchmarks: next })
                      }}
                    />
                  </label>
                  <label className="ar-field">
                    <span>系列 B 名称</span>
                    <input
                      type="text"
                      value={b.nameB}
                      onChange={(e) => {
                        const next = [...form.benchmarks]
                        next[idx] = { ...next[idx], nameB: e.target.value }
                        patch({ benchmarks: next })
                      }}
                    />
                  </label>
                  <label className="ar-field">
                    <span>B 数值</span>
                    <input
                      type="number"
                      step="any"
                      value={b.valueB}
                      onChange={(e) => {
                        const next = [...form.benchmarks]
                        next[idx] = { ...next[idx], valueB: e.target.value }
                        patch({ benchmarks: next })
                      }}
                    />
                  </label>
                  <label className="ar-field">
                    <span>备注</span>
                    <input
                      type="text"
                      value={b.note}
                      onChange={(e) => {
                        const next = [...form.benchmarks]
                        next[idx] = { ...next[idx], note: e.target.value }
                        patch({ benchmarks: next })
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => patch({ benchmarks: form.benchmarks.filter((_, i) => i !== idx) })}
                  >
                    删除
                  </button>
                </div>
              ))
            )}
            <div>
              <button
                type="button"
                className="btn btn-outline"
                disabled={form.benchmarks.length >= 8}
                onClick={() => patch({ benchmarks: [...form.benchmarks, emptyBenchmark()] })}
              >
                ＋ 添加对标要点
              </button>
            </div>
          </div>

          <div className="ar-section">
            <div className="ar-section-title">
              <span>完整要点（正文）</span>
              <small>可选；详情页「完整要点」区域展示</small>
            </div>
            <label className="ar-field">
              <span>正文要点</span>
              <textarea
                rows={6}
                value={form.body}
                placeholder="可粘贴报告正文要点或脱敏摘要"
                onChange={(e) => patch({ body: e.target.value })}
              />
            </label>
          </div>

          <div className="ar-section">
            <div className="ar-section-title">
              <span>报告文件上传</span>
              <small>仅支持 .pdf / .ppt / .pptx / .doc / .docx，单个文件 ≤ 20MB</small>
            </div>
            <div className="ar-file-box">
              <div className="ar-file-row">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.ppt,.pptx,.doc,.docx"
                  aria-label="选择报告文件"
                  onChange={onPickFile}
                />
                <span className="ar-file-hint">文件将以 UUID 落盘到本机 report-files 目录，不经过任何外网服务。</span>
              </div>
              {currentItem?.attachment && (
                <div className="ar-file-row">
                  <span className="ar-file-chip">
                    当前文件：{currentItem.attachment.fileName} · {currentItem.attachment.sizeLabel}
                  </span>
                </div>
              )}
              {!currentItem && !pendingFile && (
                <div className="ar-file-row">
                  <span className="ar-file-hint">尚未选择文件（发布上线前必须上传报告文件）。</span>
                </div>
              )}
              {pendingFile && (
                <div className="ar-file-row">
                  <span className="ar-file-chip is-new">
                    待上传：{pendingFile.name} · {formatBytes(pendingFile.size)}
                  </span>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => {
                      setPendingFile(null)
                      if (fileInputRef.current) fileInputRef.current.value = ''
                    }}
                  >
                    移除待上传文件
                  </button>
                </div>
              )}
              {fileError && <p className="ar-file-err">{fileError}</p>}
            </div>
          </div>

          {canReject && (
            <div className="ar-reject-row">
              <input
                type="text"
                placeholder="退回原因（退回必填）"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
              />
              <button
                type="button"
                className="btn adm-btn-danger-outline"
                disabled={busy}
                onClick={() => transition('reject', { reason: rejectReason })}
              >
                退回
              </button>
            </div>
          )}

          <div className="ar-actions">
            {canEditMeta && (
              <button type="button" className="btn btn-outline" disabled={busy} onClick={guardedSave}>
                {currentItem && status !== 'draft' ? '保存修改' : '保存草稿'}
              </button>
            )}
            {canSubmit && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => transition('submit', { saveFirst: true })}
              >
                提交审核
              </button>
            )}
            {canApprove && (
              <button
                type="button"
                className="btn adm-btn-green"
                disabled={busy}
                onClick={() => transition('approve', { saveFirst: true })}
              >
                审核通过
              </button>
            )}
            {canPublish && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => transition('publish', { saveFirst: true })}
              >
                发布上线
              </button>
            )}
            {canWithdraw && (
              <button
                type="button"
                className="btn btn-outline"
                disabled={busy}
                onClick={() => transition('withdraw')}
              >
                撤回
              </button>
            )}
            {canRevise && (
              <button
                type="button"
                className="btn btn-outline"
                disabled={busy}
                onClick={() => transition('revise')}
              >
                重新编辑
              </button>
            )}
            {currentItem?.status === 'published' && (
              <a
                className="btn btn-outline"
                href={`/reports/${encodeURIComponent(currentItem.id)}`}
                target="_blank"
                rel="noreferrer"
              >
                在前台查看 ↗
              </a>
            )}
            {busy && <span className="hint">正在处理…</span>}
          </div>
        </div>
      </div>
    </>
  )
}
