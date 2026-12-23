import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  client,
  type MethodologyAchievement,
  type MethodologyAdminResponse,
  type MethodologyCase,
  type MethodologyCaseType,
  type MethodologyDimension,
  type MethodologyFileKind,
  type MethodologyFileRecord,
  type MethodologyMetricPoint,
  type MethodologyPayload,
  type ThreePrinciplesVisibility,
} from '../api/client'
import {
  METHODOLOGY_CASE_TYPE_LABELS,
  METHODOLOGY_GATE_LABELS,
  METHODOLOGY_MAX_UPLOAD_BYTES,
  createEmptyAchievement,
  createEmptyCase,
  formatFileSizeLabel,
  isSafeInternalHref,
  methodologyGroupLabel,
} from '../../shared/three-principles'

/* ============================================================================
 * 三平三高三优后台标签页（管理后台 → 三平三高三优）
 * - 三个子区：① 九维内涵维护 ② 成果资料与计算表格维护 ③ 正反案例维护
 * - 统一草稿保存 → 发布生效 → 批次历史切回；未发布草稿不泄露前台
 * - 文件上传走服务端受控本地目录（仅 PDF/Word 与 .xlsx，≤20MB，魔数校验 + 审计）
 * ========================================================================== */

type SetMsg = (message: string) => void
type SubTab = 'dimensions' | 'achievements' | 'cases'
type AlertTone = 'ok' | 'error'
type UploadSlot = 'policy' | 'calc'

const VISIBILITY_OPTIONS: Array<{ value: ThreePrinciplesVisibility; label: string }> = [
  { value: 'public', label: '公开（游客可见）' },
  { value: 'internal', label: '内部（仅登录后受控访问）' },
]

function errorMessage(e: unknown): string {
  const err = e as { message?: string } | null
  return String(err?.message || '操作失败，请稍后重试')
}

function dateText(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function linesToArray(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function arrayToLines(list: string[] | null | undefined): string {
  return (list || []).join('\n')
}

function metricsToLines(list: MethodologyMetricPoint[] | null | undefined): string {
  return (list || [])
    .map((m) => [m.label, m.value, m.unit || ''].join('|').replace(/\|+$/, ''))
    .join('\n')
}

function linesToMetrics(text: string): MethodologyMetricPoint[] {
  const out: MethodologyMetricPoint[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const parts = line.split(/[|｜]/).map((s) => s.trim())
    const label = parts[0] || ''
    const value = parts[1] || ''
    const unit = parts[2] || ''
    if (!label && !value) continue
    out.push(unit ? { label, value, unit } : { label, value })
  }
  return out
}

function clonePayload(payload: MethodologyPayload): MethodologyPayload {
  return {
    dimensions: (payload.dimensions || []).map((d) => ({ ...d, points: [...(d.points || [])] })),
    achievements: (payload.achievements || []).map((a) => ({
      ...a,
      dimensionIds: [...(a.dimensionIds || [])],
      points: [...(a.points || [])],
      metrics: (a.metrics || []).map((m) => ({ ...m })),
      fileIds: [...(a.fileIds || [])],
      files: undefined,
    })),
    cases: (payload.cases || []).map((c) => ({
      ...c,
      dimensionIds: [...(c.dimensionIds || [])],
      outcomes: (c.outcomes || []).map((m) => ({ ...m })),
      metrics: (c.metrics || []).map((m) => ({ ...m })),
      consequenceChain: [...(c.consequenceChain || [])],
      prevention: [...(c.prevention || [])],
    })),
  }
}

function cleanPayload(p: MethodologyPayload): MethodologyPayload {
  return {
    dimensions: p.dimensions.map((d) => ({
      id: d.id,
      groupId: d.groupId,
      name: d.name,
      subtitle: d.subtitle,
      summary: d.summary,
      points: [...d.points],
      linkLabel: d.linkLabel,
      linkHref: d.linkHref,
    })),
    achievements: p.achievements.map((a) => ({
      id: a.id,
      title: a.title,
      gate: a.gate,
      dimensionIds: [...a.dimensionIds],
      versionLabel: a.versionLabel,
      publishYear: Number.isFinite(Number(a.publishYear)) ? Number(a.publishYear) : 0,
      summary: a.summary,
      points: [...a.points],
      metrics: a.metrics.map((m) => ({ ...m })),
      fileIds: [...a.fileIds],
      visibility: a.visibility,
    })),
    cases: p.cases.map((c) => ({
      id: c.id,
      type: c.type,
      title: c.title,
      dimensionIds: [...c.dimensionIds],
      visibility: c.visibility,
      projectLabel: c.projectLabel,
      summary: c.summary,
      approach: c.approach,
      outcomes: c.outcomes.map((m) => ({ ...m })),
      metrics: c.metrics.map((m) => ({ ...m })),
      linkLabel: c.linkLabel,
      linkHref: c.linkHref,
      violatedRule: c.violatedRule,
      consequenceChain: [...c.consequenceChain],
      consequence: c.consequence,
      prevention: [...c.prevention],
    })),
  }
}

function toggleId(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id]
}

function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const text = String(reader.result || '')
      const idx = text.indexOf(',')
      resolve(idx >= 0 ? text.slice(idx + 1) : text)
    }
    reader.onerror = () => reject(new Error('读取本地文件失败，请重试'))
    reader.readAsDataURL(file)
  })
}

function fileKindText(f: Pick<MethodologyFileRecord, 'kind'>): string {
  return f.kind === 'calc' ? '计算表' : '制度文档'
}

function gateCodeOf(gateId: string): string {
  const map: Record<string, string> = {
    fcd: '01',
    installation: '02',
    cold_test: '03',
    hot_test: '04',
    fuel_load: '05',
    comprehensive: '06',
  }
  return map[gateId] || '—'
}

function gateLabelOf(gateId: string): string {
  return METHODOLOGY_GATE_LABELS[gateId as keyof typeof METHODOLOGY_GATE_LABELS] || gateId
}

export function AdminMethodologyTab({ setMsg }: { setMsg: SetMsg }) {
  const [data, setData] = useState<MethodologyAdminResponse | null>(null)
  const [working, setWorking] = useState<MethodologyPayload | null>(null)
  const [dirty, setDirty] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [subTab, setSubTab] = useState<SubTab>('achievements')
  const [note, setNote] = useState('')
  const [achId, setAchId] = useState('')
  const [caseId, setCaseId] = useState('')
  const [caseFilter, setCaseFilter] = useState<'all' | MethodologyCaseType>('all')
  const [alert, setAlert] = useState<{ tone: AlertTone; text: string } | null>(null)
  const fileInputs = useRef<Record<UploadSlot, HTMLInputElement | null>>({ policy: null, calc: null })
  const uploadSlotRef = useRef<UploadSlot>('policy')

  const load = useCallback(async (prefer: 'draft' | 'published' = 'draft', sel?: { ach?: string; case?: string }) => {
    setLoading(true)
    try {
      const r = await client.adminMethodology()
      const source = prefer === 'draft' ? (r.draft ?? r.published) : (r.published ?? r.draft)
      const base: MethodologyPayload = source
        ? { dimensions: source.dimensions, achievements: source.achievements, cases: source.cases }
        : { dimensions: r.defaultDimensions, achievements: [], cases: [] }
      const cloned = clonePayload(base)
      setData(r)
      setWorking(cloned)
      setDirty(false)
      setError('')
      setAchId((prev) => {
        const want = sel?.ach ?? prev
        return want && cloned.achievements.some((a) => a.id === want) ? want : cloned.achievements[0]?.id || ''
      })
      setCaseId((prev) => {
        const want = sel?.case ?? prev
        return want && cloned.cases.some((c) => c.id === want) ? want : cloned.cases[0]?.id || ''
      })
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const updateWorking = (fn: (draft: MethodologyPayload) => void) => {
    setWorking((prev) => {
      if (!prev) return prev
      const next = clonePayload(prev)
      fn(next)
      return next
    })
    setDirty(true)
    setAlert(null)
  }

  const updateDimension = (index: number, patch: Partial<MethodologyDimension>) => {
    updateWorking((p) => {
      const d = p.dimensions[index]
      if (d) Object.assign(d, patch)
    })
  }

  const updateAchievement = (id: string, fn: (a: MethodologyAchievement) => void) => {
    updateWorking((p) => {
      const a = p.achievements.find((x) => x.id === id)
      if (a) fn(a)
    })
  }

  const updateCase = (id: string, fn: (c: MethodologyCase) => void) => {
    updateWorking((p) => {
      const c = p.cases.find((x) => x.id === id)
      if (c) fn(c)
    })
  }

  const addAchievement = () => {
    if (!working) return
    const stamp = Date.now().toString(36)
    let id = `ach-${stamp}`
    let n = 1
    while (working.achievements.some((a) => a.id === id)) id = `ach-${stamp}-${n++}`
    const item = createEmptyAchievement(id)
    updateWorking((p) => {
      p.achievements.push(item)
    })
    setAchId(id)
    setSubTab('achievements')
  }

  const removeAchievement = (id: string) => {
    if (!working) return
    const target = working.achievements.find((a) => a.id === id)
    if (!target) return
    if (!window.confirm(`确认删除成果「${target.title || '（未命名）'}」？需保存草稿并发布后前台才生效。`)) return
    const remaining = working.achievements.filter((a) => a.id !== id)
    updateWorking((p) => {
      p.achievements = p.achievements.filter((a) => a.id !== id)
    })
    if (achId === id) setAchId(remaining[0]?.id || '')
  }

  const addCase = (type: MethodologyCaseType) => {
    if (!working) return
    const stamp = Date.now().toString(36)
    const prefix = type === 'positive' ? 'case-pos' : 'case-neg'
    let id = `${prefix}-${stamp}`
    let n = 1
    while (working.cases.some((c) => c.id === id)) id = `${prefix}-${stamp}-${n++}`
    const item = createEmptyCase(type, id)
    updateWorking((p) => {
      p.cases.push(item)
    })
    setCaseId(id)
    setSubTab('cases')
    if (caseFilter !== 'all' && caseFilter !== type) setCaseFilter('all')
  }

  const removeCase = (id: string) => {
    if (!working) return
    const target = working.cases.find((c) => c.id === id)
    if (!target) return
    if (!window.confirm(`确认删除案例「${target.title || '（未命名）'}」？需保存草稿并发布后前台才生效。`)) return
    const remaining = working.cases.filter((c) => c.id !== id)
    updateWorking((p) => {
      p.cases = p.cases.filter((c) => c.id !== id)
    })
    if (caseId === id) setCaseId(remaining[0]?.id || '')
  }

  const refresh = () => {
    if (dirty && !window.confirm('当前有未保存修改，刷新将丢弃这些修改，确认继续？')) return
    setAlert(null)
    setMsg('')
    void load()
  }

  const saveDraft = async () => {
    if (!working || busy) return
    setBusy('save')
    setAlert(null)
    try {
      const res = await client.adminSaveMethodologyDraft(cleanPayload(working))
      const keep = { ach: achId, case: caseId }
      await load('draft', keep)
      setAlert({
        tone: 'ok',
        text: `草稿已保存（批次 ${res.meta.batch ?? '—'}），尚未发布，前台仍展示已发布版本。确认无误后请点击「发布生效」。`,
      })
      setMsg('三平三高三优草稿已保存')
    } catch (e) {
      const text = errorMessage(e)
      setAlert({ tone: 'error', text })
      setMsg(text)
    } finally {
      setBusy('')
    }
  }

  const publish = async () => {
    if (busy) return
    setAlert(null)
    if (dirty) {
      setAlert({ tone: 'error', text: '当前有未保存修改，请先点击「保存草稿」，再执行「发布生效」。' })
      return
    }
    if (!data?.draft) {
      setAlert({ tone: 'error', text: '当前没有待发布草稿；请先编辑并保存草稿，再发布生效。' })
      return
    }
    if (!window.confirm('确认将当前草稿发布生效？发布后前台立即切换为新版本，并写入审计日志。')) return
    setBusy('publish')
    try {
      const res = await client.adminPublishMethodology(note.trim() || undefined)
      setNote('')
      await load('published', { ach: achId, case: caseId })
      setAlert({ tone: 'ok', text: `已发布生效，当前批次：${res.meta.batch ?? '—'}（${dateText(res.meta.updatedAt)}）。` })
      setMsg('三平三高三优已发布生效')
    } catch (e) {
      const text = errorMessage(e)
      setAlert({ tone: 'error', text })
      setMsg(text)
    } finally {
      setBusy('')
    }
  }

  const activateBatch = async (id: string, batch: string) => {
    if (busy) return
    if (dirty && !window.confirm('当前有未保存修改，切回批次将丢弃这些修改，确认继续？')) return
    if (!window.confirm(`确认切回批次「${batch}」？将以该批次快照覆盖当前发布内容，并写入审计日志。`)) return
    setBusy(`batch-${id}`)
    setAlert(null)
    try {
      await client.adminActivateMethodologyBatch(id)
      await load('published', { ach: achId, case: caseId })
      setAlert({ tone: 'ok', text: `已切回批次 ${batch}，前台已同步为该批次内容。` })
      setMsg(`三平三高三优已切回批次 ${batch}`)
    } catch (e) {
      const text = errorMessage(e)
      setAlert({ tone: 'error', text })
      setMsg(text)
    } finally {
      setBusy('')
    }
  }

  const triggerUpload = (slot: UploadSlot) => {
    if (busy) return
    uploadSlotRef.current = slot
    const input = fileInputs.current[slot]
    if (!input) return
    input.value = ''
    input.click()
  }

  const onFilePicked = async (file: File | null | undefined) => {
    if (!file) return
    const kind: MethodologyFileKind = uploadSlotRef.current
    const allowed =
      kind === 'calc'
        ? /\.xlsx$/i.test(file.name)
        : /\.(pdf|docx?|DOCX?)$/i.test(file.name)
    if (!allowed) {
      setAlert({
        tone: 'error',
        text: kind === 'calc' ? '计算表仅支持 .xlsx 文件。' : '制度文档仅支持 PDF / Word（.pdf、.doc、.docx）文件。',
      })
      return
    }
    if (file.size <= 0) {
      setAlert({ tone: 'error', text: '所选文件为空，请重新选择。' })
      return
    }
    if (file.size > METHODOLOGY_MAX_UPLOAD_BYTES) {
      setAlert({
        tone: 'error',
        text: `文件大小 ${formatFileSizeLabel(file.size)} 超过 20MB 上限，请压缩或拆分后重新上传。`,
      })
      return
    }
    setBusy(`upload-${kind}`)
    setAlert(null)
    try {
      const base64 = await readFileBase64(file)
      const res = await client.adminUploadMethodologyFile({ fileName: file.name, fileBase64: base64, kind })
      const uploaded = res.file
      setData((prev) =>
        prev ? { ...prev, files: [uploaded, ...prev.files.filter((f) => f.id !== uploaded.id)] } : prev,
      )
      const targetAch = achId
      if (targetAch) {
        updateWorking((p) => {
          const a = p.achievements.find((x) => x.id === targetAch)
          if (a && !a.fileIds.includes(uploaded.id)) a.fileIds.push(uploaded.id)
        })
      }
      setAlert({
        tone: 'ok',
        text: `文件已上传并写入受控目录：${uploaded.fileName}（${uploaded.formatLabel}，${uploaded.sizeLabel}）${targetAch ? '，已自动关联到当前选中的成果' : ''}。请保存草稿并发布生效后前台可见。`,
      })
      setMsg('文件已上传，需保存草稿并发布生效')
    } catch (e) {
      const text = errorMessage(e)
      setAlert({ tone: 'error', text })
      setMsg(text)
    } finally {
      setBusy('')
    }
  }

  /* ------------------------------ 派生数据 ------------------------------ */

  const dimensions = working?.dimensions || []
  const achievements = working?.achievements || []
  const cases = working?.cases || []
  const files = data?.files || []
  const groups = data?.groups || []
  const gates = data?.gates || []

  const selectedAch = useMemo(() => achievements.find((a) => a.id === achId) || null, [achievements, achId])
  const filteredCases = useMemo(
    () => (caseFilter === 'all' ? cases : cases.filter((c) => c.type === caseFilter)),
    [cases, caseFilter],
  )
  const selectedCase = useMemo(
    () => filteredCases.find((c) => c.id === caseId) || cases.find((c) => c.id === caseId) || null,
    [filteredCases, cases, caseId],
  )

  const fileById = useMemo(() => {
    const map = new Map<string, MethodologyFileRecord>()
    for (const f of files) map.set(f.id, f)
    return map
  }, [files])

  const positiveCount = cases.filter((c) => c.type === 'positive').length
  const negativeCount = cases.filter((c) => c.type === 'negative').length
  const draftMeta = data?.draft?.meta || null
  const publishedMeta = data?.published?.meta || null
  const workingMeta = draftMeta || publishedMeta

  return (
    <>
      <style>{AMT_STYLES}</style>
      <div className="adm-panel">
        <div className="adm-panel-head">
          <div className="adm-head-left">
            <h3>三平三高三优 · 方法论与成果专题维护</h3>
            {dirty ? (
              <span className="adm-tag adm-tag-red">有未保存修改</span>
            ) : data?.draft ? (
              <span className="adm-tag adm-tag-amber">存在未发布草稿</span>
            ) : (
              <span className="adm-tag adm-tag-green">前台已同步</span>
            )}
            {data?.draft && (
              <span className="adm-tag adm-tag-blue adm-mono">草稿批次 {draftMeta?.batch ?? '—'}</span>
            )}
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={refresh}
            disabled={loading || Boolean(busy)}
          >
            刷新状态
          </button>
        </div>

        <p className="adm-plan-editor-note">
          独立专题页 <code>/methodology/three-principles</code> 的全部内容在此维护：九维内涵、5 大门禁成果与计算表格、正反案例。
          示例内容均为<strong>脱敏示例数据（非生产数据）</strong>；保存草稿<strong>不会</strong>影响前台，点击「发布生效」后前台才切换。
          上传文件仅接受 PDF / Word 与 .xlsx（≤20MB），写入服务端受控目录并记入审计日志；标记为「内部」的成果、文件与案例对游客由服务端强制拦截。
        </p>

        {loading && !data && <p className="hint">正在读取三平三高三优目录…</p>}

        {error && !data && (
          <div className="adm-plan-errors">
            读取失败：{error}
            <div style={{ marginTop: 8 }}>
              <button type="button" className="adm-exp-btn" onClick={() => void load()}>
                重新加载
              </button>
            </div>
          </div>
        )}

        {data && working && (
          <>
            <div className="adm-meta-strip">
              <span>
                <strong>已发布批次：</strong>
                <span className="adm-mono">{publishedMeta?.batch ?? '—'}</span>
              </span>
              <span>
                <strong>前台更新时间：</strong>
                <span className="adm-mono">{dateText(publishedMeta?.updatedAt)}</span>
              </span>
              <span>
                <strong>草稿状态：</strong>
                {draftMeta ? (
                  <>
                    有草稿（<span className="adm-mono">{draftMeta.batch ?? '—'}</span>，{dateText(draftMeta.updatedAt)}）
                  </>
                ) : (
                  '无草稿（当前编辑基于已发布版本）'
                )}
              </span>
              <span>
                <strong>数据口径：</strong>
                {workingMeta?.isExample === false ? '正式数据' : '示例数据（非生产数据）'}
              </span>
              <span>
                <strong>当前编辑：</strong>
                {dimensions.length} 个维度 / {achievements.length} 项成果 / {cases.length} 个案例（正 {positiveCount} · 反 {negativeCount}）
              </span>
              <span>
                <strong>受控文件库：</strong>
                {files.length} 个文件
              </span>
            </div>

            <div className="amt-toolbar">
              <div className="amt-subtabs" role="tablist" aria-label="三平三高三优子区">
                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === 'dimensions'}
                  className={subTab === 'dimensions' ? 'active' : ''}
                  onClick={() => setSubTab('dimensions')}
                >
                  ① 九维内涵（{dimensions.length}）
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === 'achievements'}
                  className={subTab === 'achievements' ? 'active' : ''}
                  onClick={() => setSubTab('achievements')}
                >
                  ② 成果资料（{achievements.length}）
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === 'cases'}
                  className={subTab === 'cases' ? 'active' : ''}
                  onClick={() => setSubTab('cases')}
                >
                  ③ 正反案例（{cases.length}）
                </button>
              </div>
              <div className="amt-actions">
                {dirty && <span className="amt-dirty">● 未保存</span>}
                <input
                  className="adm-note-input amt-note-input"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="发布备注（可选，写入审计）"
                  maxLength={200}
                  aria-label="发布备注"
                />
                <button
                  type="button"
                  className="adm-exp-btn"
                  onClick={() => void saveDraft()}
                  disabled={Boolean(busy)}
                >
                  {busy === 'save' ? '保存中…' : '保存草稿'}
                </button>
                <button
                  type="button"
                  className="adm-exp-btn amt-btn-primary"
                  onClick={() => void publish()}
                  disabled={Boolean(busy) || dirty || !data.draft}
                  title={dirty ? '请先保存草稿' : !data.draft ? '暂无草稿，请先保存草稿' : '发布当前草稿'}
                >
                  {busy === 'publish' ? '发布中…' : '发布生效'}
                </button>
              </div>
            </div>

            {alert && (
              <div className={`amt-alert is-${alert.tone}`} role="status">
                <span>{alert.text}</span>
                <button type="button" onClick={() => setAlert(null)} aria-label="关闭提示">
                  ✕
                </button>
              </div>
            )}

            <input
              ref={(el) => {
                fileInputs.current.policy = el
              }}
              type="file"
              accept=".pdf,.doc,.docx,application/pdf"
              style={{ display: 'none' }}
              onChange={(e) => void onFilePicked(e.target.files?.[0])}
              aria-hidden="true"
              tabIndex={-1}
            />
            <input
              ref={(el) => {
                fileInputs.current.calc = el
              }}
              type="file"
              accept=".xlsx"
              style={{ display: 'none' }}
              onChange={(e) => void onFilePicked(e.target.files?.[0])}
              aria-hidden="true"
              tabIndex={-1}
            />

            {/* ------------------------- ① 九维内涵 ------------------------- */}
            {subTab === 'dimensions' && (
              <div className="amt-section">
                <p className="hint" style={{ marginTop: 0 }}>
                  共 {dimensions.length} 个维度，分为三高、三平、三优三组；要点每行一条，抓手链接仅支持站内绝对路径（以 / 开头）。
                  保存草稿并发布生效后，专题页架构图与摘要条同步更新。
                </p>
                {groups.map((g) => {
                  const groupDims = dimensions
                    .map((d, idx) => ({ d, idx }))
                    .filter((x) => x.d.groupId === g.id)
                  return (
                    <div key={g.id} className="amt-dim-group">
                      <div className="amt-dim-group-head">
                        <span className={`amt-group-badge is-${g.id}`}>{g.label}</span>
                        <strong>{g.name}</strong>
                        <span>{g.description}</span>
                      </div>
                      <div className="amt-dim-grid">
                        {groupDims.map(({ d, idx }) => (
                          <div key={d.id} className="amt-dim-card">
                            <div className="amt-dim-card-head">
                              <span className="amt-group-badge is-sm">{methodologyGroupLabel(d.id)}</span>
                              <span className="adm-mono">{d.id}</span>
                            </div>
                            <div className="amt-field-row">
                              <label className="amt-field">
                                <span>维度名称</span>
                                <input
                                  className="amt-input"
                                  value={d.name}
                                  onChange={(e) => updateDimension(idx, { name: e.target.value })}
                                />
                              </label>
                              <label className="amt-field">
                                <span>副标题</span>
                                <input
                                  className="amt-input"
                                  value={d.subtitle}
                                  onChange={(e) => updateDimension(idx, { subtitle: e.target.value })}
                                />
                              </label>
                            </div>
                            <label className="amt-field">
                              <span>释义</span>
                              <textarea
                                className="amt-input"
                                rows={2}
                                value={d.summary}
                                onChange={(e) => updateDimension(idx, { summary: e.target.value })}
                              />
                            </label>
                            <label className="amt-field">
                              <span>要点（每行一条）</span>
                              <textarea
                                className="amt-input"
                                rows={3}
                                value={arrayToLines(d.points)}
                                onChange={(e) => updateDimension(idx, { points: linesToArray(e.target.value) })}
                              />
                            </label>
                            <div className="amt-field-row">
                              <label className="amt-field">
                                <span>抓手名称</span>
                                <input
                                  className="amt-input"
                                  value={d.linkLabel}
                                  onChange={(e) => updateDimension(idx, { linkLabel: e.target.value })}
                                />
                              </label>
                              <label className="amt-field">
                                <span>抓手链接（站内路径）</span>
                                <input
                                  className="amt-input"
                                  value={d.linkHref}
                                  placeholder="/topics/..."
                                  onChange={(e) => updateDimension(idx, { linkHref: e.target.value })}
                                />
                              </label>
                            </div>
                            {d.linkHref.trim() && !isSafeInternalHref(d.linkHref) && (
                              <p className="amt-warn-line">抓手链接不是合法站内路径，保存时后端将校验并拒绝。</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {/* ------------------------- ② 成果资料 ------------------------- */}
            {subTab === 'achievements' && (
              <div className="amt-section">
                <p className="hint" style={{ marginTop: 0 }}>
                  共 {achievements.length} 项成果，覆盖 01 FCD（开工）→ 02 核岛安装 → 03 冷试 → 04 热试 → 05 装料五大链条门禁及综合成果。
                  制度文档（PDF/Word）与成熟度计算表（.xlsx）分开上传与关联；新增后需保存草稿并发布生效。
                </p>
                <div className="adm-master-detail">
                  <div className="adm-sidebar">
                    <button type="button" className="adm-btn-dashed" onClick={addAchievement}>
                      ＋ 新增成果
                    </button>
                    <div className="adm-scroll-list">
                      {achievements.length === 0 && (
                        <p className="amt-side-empty">暂无成果，点击上方按钮新增。</p>
                      )}
                      {achievements.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          className={`adm-item-card ${a.id === achId ? 'active' : ''}`}
                          onClick={() => setAchId(a.id)}
                        >
                          <span className="amt-side-main">
                            <span className="amt-side-title">
                              {gateCodeOf(a.gate)} · {a.title || '（未命名成果）'}
                            </span>
                            <span className="amt-side-sub">
                              {gateLabelOf(a.gate)} · {a.versionLabel || 'V?'} · {a.publishYear || '—'} 年 ·{' '}
                              {a.visibility === 'internal' ? '内部' : '公开'} · {a.fileIds.length} 个文件
                            </span>
                          </span>
                          <span
                            className={`adm-dot ${a.visibility === 'internal' ? 'amt-dot-amber' : 'amt-dot-blue'}`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="adm-detail-box">
                    {!selectedAch ? (
                      <p className="amt-detail-empty">请在左侧选择一项成果，或点击「新增成果」。</p>
                    ) : (
                      <>
                        <div className="adm-detail-head">
                          <div className="adm-head-left">
                            <strong className="amt-detail-title">
                              {gateCodeOf(selectedAch.gate)} · {selectedAch.title || '（未命名成果）'}
                            </strong>
                            <span className="adm-tag adm-tag-blue adm-mono">{selectedAch.id}</span>
                          </div>
                          <button
                            type="button"
                            className="adm-exp-btn amt-btn-danger"
                            onClick={() => removeAchievement(selectedAch.id)}
                          >
                            删除该成果
                          </button>
                        </div>

                        <div className="amt-grid-2">
                          <label className="amt-field amt-span-2">
                            <span>成果名称 *</span>
                            <input
                              className="amt-input"
                              value={selectedAch.title}
                              placeholder="如：FCD 开工前三平三高成熟度评估制度"
                              onChange={(e) =>
                                updateAchievement(selectedAch.id, (x) => {
                                  x.title = e.target.value
                                })
                              }
                            />
                          </label>
                          <label className="amt-field">
                            <span>所在门禁 *</span>
                            <select
                              className="amt-input"
                              value={selectedAch.gate}
                              onChange={(e) =>
                                updateAchievement(selectedAch.id, (x) => {
                                  x.gate = e.target.value as MethodologyAchievement['gate']
                                })
                              }
                            >
                              {gates.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.code} · {g.label}
                                  {g.chain ? '' : '（非链条）'}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="amt-field">
                            <span>可见级别 *</span>
                            <select
                              className="amt-input"
                              value={selectedAch.visibility}
                              onChange={(e) =>
                                updateAchievement(selectedAch.id, (x) => {
                                  x.visibility = e.target.value as ThreePrinciplesVisibility
                                })
                              }
                            >
                              {VISIBILITY_OPTIONS.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="amt-field">
                            <span>版本标识 *</span>
                            <input
                              className="amt-input"
                              value={selectedAch.versionLabel}
                              placeholder="如 V1.0"
                              onChange={(e) =>
                                updateAchievement(selectedAch.id, (x) => {
                                  x.versionLabel = e.target.value
                                })
                              }
                            />
                          </label>
                          <label className="amt-field">
                            <span>发布年份 *</span>
                            <input
                              className="amt-input"
                              type="number"
                              min={2000}
                              max={2100}
                              value={Number.isFinite(selectedAch.publishYear) ? selectedAch.publishYear : ''}
                              onChange={(e) => {
                                const v = Number(e.target.value)
                                updateAchievement(selectedAch.id, (x) => {
                                  x.publishYear = Number.isFinite(v) ? v : 0
                                })
                              }}
                            />
                          </label>
                        </div>

                        <div className="amt-field">
                          <span>关联维度（可多选，用于架构图联动筛选成果）</span>
                          <div className="amt-chip-wrap">
                            {dimensions.map((d) => {
                              const on = selectedAch.dimensionIds.includes(d.id)
                              return (
                                <button
                                  key={d.id}
                                  type="button"
                                  className={`amt-chip ${on ? 'is-on' : ''}`}
                                  aria-pressed={on}
                                  onClick={() =>
                                    updateAchievement(selectedAch.id, (x) => {
                                      x.dimensionIds = toggleId(x.dimensionIds, d.id)
                                    })
                                  }
                                >
                                  <i>{methodologyGroupLabel(d.id)}</i>
                                  {d.name}
                                </button>
                              )
                            })}
                          </div>
                        </div>

                        <label className="amt-field">
                          <span>成果要点摘要</span>
                          <textarea
                            className="amt-input"
                            rows={3}
                            value={selectedAch.summary}
                            onChange={(e) =>
                              updateAchievement(selectedAch.id, (x) => {
                                x.summary = e.target.value
                              })
                            }
                          />
                        </label>

                        <div className="amt-grid-2">
                          <label className="amt-field">
                            <span>要点清单（每行一条）</span>
                            <textarea
                              className="amt-input"
                              rows={4}
                              value={arrayToLines(selectedAch.points)}
                              onChange={(e) =>
                                updateAchievement(selectedAch.id, (x) => {
                                  x.points = linesToArray(e.target.value)
                                })
                              }
                            />
                          </label>
                          <label className="amt-field">
                            <span>量化指标（每行：标签|数值|单位）</span>
                            <textarea
                              className="amt-input"
                              rows={4}
                              value={metricsToLines(selectedAch.metrics)}
                              placeholder={'机组数|5|台\n评估成熟度|92|分'}
                              onChange={(e) =>
                                updateAchievement(selectedAch.id, (x) => {
                                  x.metrics = linesToMetrics(e.target.value)
                                })
                              }
                            />
                          </label>
                        </div>

                        <div className="amt-files-box">
                          <div className="amt-files-head">
                            <strong>制度文档 / 成熟度计算表（受控本地文件）</strong>
                            <div className="amt-upload-actions">
                              <button
                                type="button"
                                className="adm-exp-btn"
                                onClick={() => triggerUpload('policy')}
                                disabled={Boolean(busy)}
                              >
                                {busy === 'upload-policy' ? '上传中…' : '上传制度文档（PDF/Word）'}
                              </button>
                              <button
                                type="button"
                                className="adm-exp-btn"
                                onClick={() => triggerUpload('calc')}
                                disabled={Boolean(busy)}
                              >
                                {busy === 'upload-calc' ? '上传中…' : '上传计算表（.xlsx）'}
                              </button>
                            </div>
                          </div>
                          <p className="amt-files-note">
                            上传后文件进入受控目录与文件库（单个文件 ≤20MB，服务端校验扩展名与文件魔数）；新上传的制度文档/计算表会自动关联到当前选中的成果，勾选/取消勾选可调整关联关系，保存草稿并发布生效后前台可见。
                          </p>
                          {files.length === 0 ? (
                            <p className="amt-side-empty">文件库为空，请先上传 PDF / Word 文档或 .xlsx 计算表。</p>
                          ) : (
                            <div className="amt-file-pick-list">
                              {files.map((f) => {
                                const on = selectedAch.fileIds.includes(f.id)
                                return (
                                  <button
                                    key={f.id}
                                    type="button"
                                    className={`amt-file-pick ${on ? 'is-on' : ''}`}
                                    aria-pressed={on}
                                    onClick={() =>
                                      updateAchievement(selectedAch.id, (x) => {
                                        x.fileIds = toggleId(x.fileIds, f.id)
                                      })
                                    }
                                  >
                                    <span className={`amt-file-kind ${f.kind === 'calc' ? 'is-calc' : 'is-policy'}`}>
                                      {fileKindText(f)}
                                    </span>
                                    <span className="amt-file-pick-main">
                                      <strong>{f.fileName}</strong>
                                      <small>
                                        {f.formatLabel} · {formatFileSizeLabel(f.size)} · {f.kindLabel} ·{' '}
                                        {dateText(f.createdAt)}
                                      </small>
                                    </span>
                                    <span className="amt-file-check">{on ? '已关联' : '未关联'}</span>
                                  </button>
                                )
                              })}
                            </div>
                          )}
                          {selectedAch.fileIds.some((id) => !fileById.has(id)) && (
                            <p className="amt-warn-line">
                              提示：该成果引用了文件库中不存在的文件 ID（
                              {selectedAch.fileIds
                                .filter((id) => !fileById.has(id))
                                .join('、')}
                              ），发布时服务端会校验并拒绝，请取消勾选或重新上传。
                            </p>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ------------------------- ③ 正反案例 ------------------------- */}
            {subTab === 'cases' && (
              <div className="amt-section">
                <div className="amt-section-head">
                  <div className="amt-filter-tabs" role="tablist" aria-label="案例类型筛选">
                    {(
                      [
                        ['all', `全部（${cases.length}）`],
                        ['positive', `正面标杆（${positiveCount}）`],
                        ['negative', `反面警示（${negativeCount}）`],
                      ] as Array<['all' | MethodologyCaseType, string]>
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={caseFilter === id}
                        className={caseFilter === id ? 'active' : ''}
                        onClick={() => {
                          setCaseFilter(id)
                          const list = id === 'all' ? cases : cases.filter((c) => c.type === id)
                          if (!list.some((c) => c.id === caseId)) setCaseId(list[0]?.id || '')
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="amt-upload-actions">
                    <button type="button" className="adm-exp-btn" onClick={() => addCase('positive')}>
                      ＋ 新增正面标杆
                    </button>
                    <button type="button" className="adm-exp-btn" onClick={() => addCase('negative')}>
                      ＋ 新增反面警示
                    </button>
                  </div>
                </div>
                <p className="hint" style={{ marginTop: 0 }}>
                  正面案例维护「核心做法 + 成效指标 + 站内落地链接」，反面案例维护「违背要求 + 连锁后果路径 + 预防纠偏清单」。
                  游客端展示公开案例，标记为「内部」的案例与详情接口由服务端拦截（403 INTERNAL_ONLY）。
                </p>
                <div className="adm-master-detail">
                  <div className="adm-sidebar">
                    <div className="adm-scroll-list">
                      {filteredCases.length === 0 && (
                        <p className="amt-side-empty">当前筛选下暂无案例，点击上方按钮新增。</p>
                      )}
                      {filteredCases.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className={`adm-item-card ${c.id === caseId ? 'active' : ''}`}
                          onClick={() => setCaseId(c.id)}
                        >
                          <span className="amt-side-main">
                            <span className="amt-side-title">
                              <span className={`amt-type-dot is-${c.type}`} />
                              {c.title || '（未命名案例）'}
                            </span>
                            <span className="amt-side-sub">
                              {METHODOLOGY_CASE_TYPE_LABELS[c.type]} · {c.projectLabel || '未填项目'} ·{' '}
                              {c.visibility === 'internal' ? '内部' : '公开'}
                            </span>
                          </span>
                          <span
                            className={`adm-dot ${c.visibility === 'internal' ? 'amt-dot-amber' : 'amt-dot-blue'}`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="adm-detail-box">
                    {!selectedCase ? (
                      <p className="amt-detail-empty">请在左侧选择一个案例，或点击上方「新增」按钮。</p>
                    ) : (
                      <>
                        <div className="adm-detail-head">
                          <div className="adm-head-left">
                            <span
                              className={`adm-tag ${
                                selectedCase.type === 'positive' ? 'adm-tag-green' : 'adm-tag-red'
                              }`}
                            >
                              {METHODOLOGY_CASE_TYPE_LABELS[selectedCase.type]}
                            </span>
                            <strong className="amt-detail-title">
                              {selectedCase.title || '（未命名案例）'}
                            </strong>
                            <span className="adm-tag adm-tag-blue adm-mono">{selectedCase.id}</span>
                          </div>
                          <button
                            type="button"
                            className="adm-exp-btn amt-btn-danger"
                            onClick={() => removeCase(selectedCase.id)}
                          >
                            删除该案例
                          </button>
                        </div>

                        <div className="amt-grid-2">
                          <label className="amt-field amt-span-2">
                            <span>案例名称 *</span>
                            <input
                              className="amt-input"
                              value={selectedCase.title}
                              onChange={(e) =>
                                updateCase(selectedCase.id, (x) => {
                                  x.title = e.target.value
                                })
                              }
                            />
                          </label>
                          <label className="amt-field">
                            <span>案例类型 *</span>
                            <select
                              className="amt-input"
                              value={selectedCase.type}
                              onChange={(e) =>
                                updateCase(selectedCase.id, (x) => {
                                  x.type = e.target.value as MethodologyCaseType
                                })
                              }
                            >
                              <option value="positive">正面标杆（绿顶边）</option>
                              <option value="negative">反面警示（红顶边）</option>
                            </select>
                          </label>
                          <label className="amt-field">
                            <span>项目 / 机组标签</span>
                            <input
                              className="amt-input"
                              value={selectedCase.projectLabel}
                              placeholder="如：示例项目 A（脱敏）"
                              onChange={(e) =>
                                updateCase(selectedCase.id, (x) => {
                                  x.projectLabel = e.target.value
                                })
                              }
                            />
                          </label>
                          <label className="amt-field">
                            <span>可见级别 *</span>
                            <select
                              className="amt-input"
                              value={selectedCase.visibility}
                              onChange={(e) =>
                                updateCase(selectedCase.id, (x) => {
                                  x.visibility = e.target.value as ThreePrinciplesVisibility
                                })
                              }
                            >
                              {VISIBILITY_OPTIONS.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        <div className="amt-field">
                          <span>关联维度（可多选，用于架构图联动筛选案例）</span>
                          <div className="amt-chip-wrap">
                            {dimensions.map((d) => {
                              const on = selectedCase.dimensionIds.includes(d.id)
                              return (
                                <button
                                  key={d.id}
                                  type="button"
                                  className={`amt-chip ${on ? 'is-on' : ''}`}
                                  aria-pressed={on}
                                  onClick={() =>
                                    updateCase(selectedCase.id, (x) => {
                                      x.dimensionIds = toggleId(x.dimensionIds, d.id)
                                    })
                                  }
                                >
                                  <i>{methodologyGroupLabel(d.id)}</i>
                                  {d.name}
                                </button>
                              )
                            })}
                          </div>
                        </div>

                        <label className="amt-field">
                          <span>案例摘要 *</span>
                          <textarea
                            className="amt-input"
                            rows={2}
                            value={selectedCase.summary}
                            onChange={(e) =>
                              updateCase(selectedCase.id, (x) => {
                                x.summary = e.target.value
                              })
                            }
                          />
                        </label>

                        {selectedCase.type === 'positive' ? (
                          <>
                            <label className="amt-field">
                              <span>核心做法 *</span>
                              <textarea
                                className="amt-input"
                                rows={3}
                                value={selectedCase.approach}
                                onChange={(e) =>
                                  updateCase(selectedCase.id, (x) => {
                                    x.approach = e.target.value
                                  })
                                }
                              />
                            </label>
                            <div className="amt-grid-2">
                              <label className="amt-field">
                                <span>成效指标 *（每行：标签|数值|单位）</span>
                                <textarea
                                  className="amt-input"
                                  rows={4}
                                  value={metricsToLines(selectedCase.outcomes)}
                                  placeholder={'节点按期率|100|%\n返工率|-3.2|%'}
                                  onChange={(e) =>
                                    updateCase(selectedCase.id, (x) => {
                                      x.outcomes = linesToMetrics(e.target.value)
                                    })
                                  }
                                />
                              </label>
                              <label className="amt-field">
                                <span>关键量化指标（可选，每行：标签|数值|单位）</span>
                                <textarea
                                  className="amt-input"
                                  rows={4}
                                  value={metricsToLines(selectedCase.metrics)}
                                  onChange={(e) =>
                                    updateCase(selectedCase.id, (x) => {
                                      x.metrics = linesToMetrics(e.target.value)
                                    })
                                  }
                                />
                              </label>
                            </div>
                          </>
                        ) : (
                          <>
                            <label className="amt-field">
                              <span>违背要求 *</span>
                              <textarea
                                className="amt-input"
                                rows={2}
                                value={selectedCase.violatedRule}
                                onChange={(e) =>
                                  updateCase(selectedCase.id, (x) => {
                                    x.violatedRule = e.target.value
                                  })
                                }
                              />
                            </label>
                            <div className="amt-grid-2">
                              <label className="amt-field">
                                <span>连锁后果路径 *（每行一步，按顺序展示）</span>
                                <textarea
                                  className="amt-input"
                                  rows={4}
                                  value={arrayToLines(selectedCase.consequenceChain)}
                                  placeholder={'第一步后果\n第二步后果\n第三步后果'}
                                  onChange={(e) =>
                                    updateCase(selectedCase.id, (x) => {
                                      x.consequenceChain = linesToArray(e.target.value)
                                    })
                                  }
                                />
                              </label>
                              <label className="amt-field">
                                <span>预防纠偏清单 *（每行一条）</span>
                                <textarea
                                  className="amt-input"
                                  rows={4}
                                  value={arrayToLines(selectedCase.prevention)}
                                  onChange={(e) =>
                                    updateCase(selectedCase.id, (x) => {
                                      x.prevention = linesToArray(e.target.value)
                                    })
                                  }
                                />
                              </label>
                            </div>
                            <div className="amt-grid-2">
                              <label className="amt-field">
                                <span>后果说明（可选）</span>
                                <textarea
                                  className="amt-input"
                                  rows={3}
                                  value={selectedCase.consequence}
                                  onChange={(e) =>
                                    updateCase(selectedCase.id, (x) => {
                                      x.consequence = e.target.value
                                    })
                                  }
                                />
                              </label>
                              <label className="amt-field">
                                <span>关键量化指标（可选，每行：标签|数值|单位）</span>
                                <textarea
                                  className="amt-input"
                                  rows={3}
                                  value={metricsToLines(selectedCase.metrics)}
                                  onChange={(e) =>
                                    updateCase(selectedCase.id, (x) => {
                                      x.metrics = linesToMetrics(e.target.value)
                                    })
                                  }
                                />
                              </label>
                            </div>
                          </>
                        )}

                        <div className="amt-grid-2">
                          <label className="amt-field">
                            <span>
                              {selectedCase.type === 'positive'
                                ? '站内落地抓手名称'
                                : '站内落地抓手名称（可选）'}
                            </span>
                            <input
                              className="amt-input"
                              value={selectedCase.linkLabel}
                              onChange={(e) =>
                                updateCase(selectedCase.id, (x) => {
                                  x.linkLabel = e.target.value
                                })
                              }
                            />
                          </label>
                          <label className="amt-field">
                            <span>站内落地抓手链接（以 / 开头）</span>
                            <input
                              className="amt-input"
                              value={selectedCase.linkHref}
                              placeholder="/topics/..."
                              onChange={(e) =>
                                updateCase(selectedCase.id, (x) => {
                                  x.linkHref = e.target.value
                                })
                              }
                            />
                          </label>
                        </div>
                        {selectedCase.linkHref.trim() && !isSafeInternalHref(selectedCase.linkHref) && (
                          <p className="amt-warn-line">站内落地链接不是合法站内路径，保存时后端将校验并拒绝。</p>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <div className="adm-panel" id="methodology-batch-history">
        <div className="adm-panel-head">
          <h3>三平三高三优批次历史（最近 50 条，按时间倒序）</h3>
          <span className="hint" style={{ margin: 0 }}>
            发布生效、批次切回与文件上传均写入审计日志；可一键切回任一历史发布批次（当前生效批次不可重复切回）。
          </span>
        </div>
        {!data ? (
          <p className="hint">正在读取批次历史…</p>
        ) : data.batches.length === 0 ? (
          <p className="hint">暂无批次历史。</p>
        ) : (
          <div className="amt-table-wrap">
            <table className="amt-table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>batch</th>
                  <th>动作</th>
                  <th>操作人</th>
                  <th>备注</th>
                  <th>数据口径</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {data.batches.map((b, idx) => {
                  // 批次按时间倒序返回：最新一条即当前生效（发布/切回都会写入新批次行，保存草稿不写）
                  const isCurrent = idx === 0
                  return (
                    <tr key={b.id}>
                      <td className="adm-mono">{dateText(b.at)}</td>
                      <td className="adm-mono">{b.batch}</td>
                      <td>
                        <span className="adm-tag adm-tag-gray">
                          {b.action === 'publish' ? '发布生效' : b.action === 'activate' ? '切回批次' : b.action}
                        </span>
                      </td>
                      <td>{b.by || '—'}</td>
                      <td className="amt-table-note">{b.note || '—'}</td>
                      <td>{publishedMeta?.isExample === false ? '正式数据' : '示例数据'}</td>
                      <td>
                        {isCurrent ? (
                          <span className="adm-tag adm-tag-green">当前生效</span>
                        ) : (
                          <button
                            type="button"
                            className="adm-exp-btn"
                            disabled={Boolean(busy)}
                            onClick={() => void activateBatch(b.id, b.batch)}
                          >
                            {busy === `batch-${b.id}` ? '切换中…' : '切回此批次'}
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}

const AMT_STYLES = `
.amt-toolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; padding: 10px 12px; border: 1px solid var(--adm-line); border-radius: 10px; background: var(--adm-surface-low); }
.amt-subtabs { display: inline-flex; flex-wrap: wrap; padding: 3px; gap: 3px; background: var(--adm-track); border-radius: 9px; }
.amt-subtabs button { border: 0; background: transparent; padding: 6px 12px; border-radius: 7px; font-size: 12.5px; font-weight: 650; color: #3d4754; cursor: pointer; transition: background-color 0.15s ease, color 0.15s ease; }
.amt-subtabs button:hover { color: var(--adm-navy); }
.amt-subtabs button.active { background: var(--adm-blue-solid); color: #fff; box-shadow: 0 2px 6px rgba(31, 95, 191, 0.25); }
.amt-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.amt-note-input { width: 220px; }
.amt-dirty { color: var(--adm-red); font-size: 12px; font-weight: 700; white-space: nowrap; }
.amt-btn-primary { background: var(--adm-blue-solid) !important; border-color: var(--adm-blue-solid) !important; color: #fff !important; }
.amt-btn-primary:hover:not(:disabled) { background: #1b5190 !important; border-color: #1b5190 !important; }
.amt-btn-danger { color: var(--adm-red) !important; border-color: rgba(180, 35, 24, 0.35) !important; }
.amt-btn-danger:hover:not(:disabled) { background: var(--adm-red-bg) !important; }
.amt-alert { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin-bottom: 12px; padding: 9px 12px; border-radius: 9px; font-size: 12.5px; line-height: 1.6; border: 1px solid transparent; }
.amt-alert.is-ok { background: var(--adm-green-soft); border-color: rgba(31, 122, 77, 0.28); color: #155d3a; }
.amt-alert.is-error { background: var(--adm-red-bg); border-color: rgba(180, 35, 24, 0.28); color: #8c1d15; }
.amt-alert > span { flex: 1 1 auto; min-width: 0; }
.amt-alert > button { border: 0; background: none; color: inherit; font-size: 12px; line-height: 1; padding: 3px 4px; cursor: pointer; opacity: 0.7; }
.amt-alert > button:hover { opacity: 1; }
.amt-section { min-width: 0; }
.amt-section-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.amt-filter-tabs { display: inline-flex; flex-wrap: wrap; padding: 3px; gap: 3px; background: var(--adm-track); border-radius: 9px; }
.amt-filter-tabs button { border: 0; background: transparent; padding: 6px 12px; border-radius: 7px; font-size: 12.5px; font-weight: 650; color: #3d4754; cursor: pointer; white-space: nowrap; }
.amt-filter-tabs button:hover { color: var(--adm-navy); }
.amt-filter-tabs button.active { background: var(--adm-navy); color: #fff; }
.amt-dim-group { margin-bottom: 16px; }
.amt-dim-group-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.amt-dim-group-head strong { color: var(--adm-navy); font-size: 13.5px; font-weight: 750; }
.amt-dim-group-head > span:last-child { color: #5a6570; font-size: 12px; }
.amt-group-badge { display: inline-flex; align-items: center; padding: 2px 10px; border-radius: 999px; font-size: 11px; font-weight: 750; white-space: nowrap; }
.amt-group-badge.is-sm { padding: 1px 7px; font-size: 10px; }
.amt-group-badge.is-three_high { background: #e7effa; color: #1a4a8d; border: 1px solid #c3d6ef; }
.amt-group-badge.is-three_flat { background: #e2f3f4; color: #0a6670; border: 1px solid #b9dfe2; }
.amt-group-badge.is-three_excellent { background: #e4f3ea; color: #17603c; border: 1px solid #bfe0cd; }
.amt-dim-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.amt-dim-card { display: grid; gap: 8px; padding: 12px; border-radius: 10px; border: 1px solid var(--adm-line); background: var(--adm-surface-low); min-width: 0; }
.amt-dim-card-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.amt-dim-card-head .adm-mono { font-size: 10.5px; color: #7b8794; word-break: break-all; text-align: right; }
.amt-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.amt-field > span { font-size: 11px; font-weight: 700; color: #5a6570; letter-spacing: 0.02em; line-height: 1.4; }
.amt-field-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.amt-input { width: 100%; min-width: 0; border: 1px solid rgba(11, 37, 69, 0.16); border-radius: 7px; padding: 6px 9px; font-size: 12.5px; line-height: 1.5; background: #fff; color: #1f2933; font-family: inherit; resize: vertical; }
.amt-input:focus { outline: 2px solid rgba(31, 95, 191, 0.22); border-color: var(--adm-blue); }
.amt-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; margin: 10px 0; }
.amt-span-2 { grid-column: 1 / -1; }
.amt-chip-wrap { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
.amt-chip { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 999px; border: 1px solid rgba(11, 37, 69, 0.18); background: #fff; color: #3d4754; font-size: 11.5px; font-weight: 650; line-height: 1.4; cursor: pointer; white-space: nowrap; transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease; }
.amt-chip:hover { border-color: rgba(31, 95, 191, 0.5); }
.amt-chip i { font-style: normal; font-size: 10px; font-weight: 700; padding: 0 4px; border-radius: 4px; background: var(--adm-blue-soft); color: var(--adm-blue); }
.amt-chip.is-on { background: var(--adm-navy); border-color: var(--adm-navy); color: #fff; }
.amt-chip.is-on i { background: rgba(255, 255, 255, 0.2); color: #fff; }
.amt-side-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; text-align: left; }
.amt-side-title { font-size: 12.5px; font-weight: 700; color: var(--adm-navy); line-height: 1.4; word-break: break-word; }
.amt-side-sub { font-size: 11px; color: #6a7684; line-height: 1.4; word-break: break-word; }
.amt-side-empty { margin: 0; padding: 12px 6px; text-align: center; color: #6a7684; font-size: 12px; line-height: 1.6; }
.amt-dot-blue { background: #1f5fbf; }
.amt-dot-amber { background: #c47a12; }
.amt-detail-title { color: var(--adm-navy); font-size: 14px; font-weight: 750; line-height: 1.4; word-break: break-word; }
.amt-detail-empty { margin: 0; padding: 26px 12px; text-align: center; color: #6a7684; font-size: 12.5px; }
.amt-type-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 5px; flex-shrink: 0; }
.amt-type-dot.is-positive { background: #1f7a4d; }
.amt-type-dot.is-negative { background: #b42318; }
.amt-files-box { margin-top: 12px; padding: 12px; border-radius: 10px; border: 1px solid var(--adm-line); background: var(--adm-surface-low); min-width: 0; }
.amt-files-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.amt-files-head strong { color: var(--adm-navy); font-size: 12.5px; font-weight: 750; }
.amt-upload-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.amt-files-note { margin: 6px 0 8px; color: #5a6570; font-size: 11.5px; line-height: 1.6; }
.amt-file-pick-list { display: grid; gap: 6px; }
.amt-file-pick { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 10px; border-radius: 8px; border: 1px solid rgba(11, 37, 69, 0.12); background: #fff; cursor: pointer; text-align: left; transition: border-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease; }
.amt-file-pick:hover { border-color: rgba(31, 95, 191, 0.5); }
.amt-file-pick.is-on { border-color: var(--adm-blue); background: #eef4fb; box-shadow: inset 0 0 0 1px rgba(31, 95, 191, 0.18); }
.amt-file-kind { flex-shrink: 0; padding: 2px 7px; border-radius: 5px; font-size: 10.5px; font-weight: 750; white-space: nowrap; }
.amt-file-kind.is-policy { background: #e7effa; color: #1a4a8d; border: 1px solid #c3d6ef; }
.amt-file-kind.is-calc { background: #e4f3ea; color: #17603c; border: 1px solid #bfe0cd; }
.amt-file-pick-main { display: flex; flex-direction: column; gap: 1px; flex: 1 1 auto; min-width: 0; }
.amt-file-pick-main strong { color: #0b2545; font-size: 12px; font-weight: 700; line-height: 1.4; word-break: break-all; }
.amt-file-pick-main small { color: #6a7684; font-size: 10.5px; line-height: 1.4; word-break: break-word; }
.amt-file-check { flex-shrink: 0; font-size: 11px; font-weight: 700; color: #7b8794; white-space: nowrap; }
.amt-file-pick.is-on .amt-file-check { color: var(--adm-blue); }
.amt-warn-line { margin: 8px 0 0; padding: 6px 9px; border-radius: 7px; border: 1px solid #f1cbc7; background: #fef5f4; color: #9a1f16; font-size: 11.5px; line-height: 1.55; }
.amt-table-wrap { overflow-x: auto; border: 1px solid var(--adm-line); border-radius: 10px; background: #fff; }
.amt-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.amt-table th, .amt-table td { padding: 7px 10px; border-bottom: 1px solid var(--adm-line); text-align: left; vertical-align: middle; white-space: nowrap; }
.amt-table th { background: var(--adm-surface-low); color: #3d4754; font-size: 11.5px; font-weight: 700; }
.amt-table tbody tr:last-child td { border-bottom: 0; }
.amt-table td.amt-table-note { white-space: normal; min-width: 160px; word-break: break-word; }
@media (max-width: 1020px) {
  .amt-dim-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .amt-toolbar { align-items: flex-start; }
  .amt-actions { width: 100%; }
  .amt-note-input { flex: 1 1 200px; width: auto; }
}
@media (max-width: 900px) {
  .amt-section .adm-master-detail { grid-template-columns: 1fr; }
}
@media (max-width: 720px) {
  .amt-dim-grid { grid-template-columns: 1fr; }
  .amt-grid-2 { grid-template-columns: 1fr; }
  .amt-field-row { grid-template-columns: 1fr; }
  .amt-subtabs { width: 100%; }
  .amt-subtabs button { flex: 1 1 auto; }
}
`
