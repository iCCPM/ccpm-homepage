/**
 * 进度计划对标：条目校验/归一化、分级可见投影与 CCPM360 只读探测。
 * - 强约束：阶段之和 = 总工期 = COD；5 个里程碑严格递增；各阶段关键路径工作耗时之和 = 对应阶段时长
 * - 游客访问时由后端直接过滤「仅登录内部可见」的计划，前端不可绕过
 * - CCPM360 探测为短超时只读 GET，任何异常静默返回 false，绝不抛错阻塞页面
 */
import {
  SCHEDULE_BENCHMARK_COLUMN_DEFS,
  SCHEDULE_BENCHMARK_GROUPS,
  SCHEDULE_BENCHMARK_IMPORT_MAX_FILE_BYTES,
  SCHEDULE_BENCHMARK_KEY,
  SCHEDULE_BENCHMARK_MAX_ITEMS,
  SCHEDULE_BENCHMARK_MILESTONES,
  SCHEDULE_BENCHMARK_STAGES,
  SCHEDULE_BENCHMARK_STAGE_IDS,
  SCHEDULE_BENCHMARK_STAGE_TOKENS,
  SCHEDULE_BENCHMARK_VISIBILITY_LABEL,
  SCHEDULE_BENCHMARK_GROUP_TOKENS,
  isScheduleBenchmarkGroupId,
  isScheduleBenchmarkStageKey,
  parseScheduleGroupText,
  parseScheduleWorksText,
} from '../../shared/schedule-benchmark.js'
import type {
  ScheduleBenchmarkCriticalWork,
  ScheduleBenchmarkGroupId,
  ScheduleBenchmarkItem,
  ScheduleBenchmarkMilestones,
  ScheduleBenchmarkStageKey,
  ScheduleBenchmarkStages,
  ScheduleBenchmarkVisibility,
} from '../../shared/schedule-benchmark.js'

export { SCHEDULE_BENCHMARK_KEY }

export interface ScheduleBenchmarkFieldError {
  field: string
  column: string
  message: string
}

const COLUMN_BY_KEY: Record<string, { label: string; csvHeader: string }> = Object.fromEntries(
  SCHEDULE_BENCHMARK_COLUMN_DEFS.map((col) => [
    col.key,
    { label: col.label, csvHeader: col.csvHeader },
  ]),
)

const EXTRA_FIELD_LABELS: Record<string, { label: string; column: string }> = {
  'stages.civil': { label: '土建阶段', column: '土建阶段（月）' },
  'stages.install': { label: '安装阶段', column: '安装阶段（月）' },
  'stages.commission': { label: '调试阶段', column: '调试阶段（月）' },
  dome: { label: '穹顶吊装里程碑', column: '穹顶吊装（FCD+月）' },
  coldTest: { label: '冷试里程碑', column: '冷试（FCD+月）' },
  hotTest: { label: '热试里程碑', column: '热试（FCD+月）' },
  fuelLoad: { label: '装料里程碑', column: '装料（FCD+月）' },
  cod: { label: 'COD 里程碑', column: 'COD（FCD+月）' },
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fieldError(field: string, message: string): ScheduleBenchmarkFieldError {
  const col = COLUMN_BY_KEY[field] || EXTRA_FIELD_LABELS[field]
  if (col) {
    const label = 'label' in col ? col.label : col.label
    const column = 'csvHeader' in col ? col.csvHeader : col.column
    return { field, column, message: `${label}${message}` }
  }
  return { field, column: field, message: `${field}${message}` }
}

function parsePositiveNumber(
  raw: unknown,
  max: number,
): { ok: true; value: number } | { ok: false; message: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: false, message: '为必填数字' }
  }
  let num: number
  if (typeof raw === 'number') {
    num = raw
  } else if (typeof raw === 'string') {
    const text = raw.trim()
    if (text === '') return { ok: false, message: '为必填数字' }
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text)) {
      return { ok: false, message: `「${raw}」不是合法数字` }
    }
    num = Number(text)
  } else {
    return { ok: false, message: '需为数字' }
  }
  if (!Number.isFinite(num)) return { ok: false, message: '需为有限数字' }
  if (num <= 0) return { ok: false, message: '需为大于 0 的数字' }
  if (num > max) return { ok: false, message: `超出合理范围（≤${max}）` }
  return { ok: true, value: Math.round(num * 1000) / 1000 }
}

function normalizeVisibilityInput(
  raw: unknown,
): { ok: true; value: ScheduleBenchmarkVisibility } | { ok: false; message: string } {
  if (raw === null || raw === undefined || raw === '') return { ok: true, value: 'public' }
  if (typeof raw !== 'string') return { ok: false, message: '需为「公开」或「内部」' }
  const text = raw.trim()
  if (text === '' || text === '公开' || text.toLowerCase() === 'public') {
    return { ok: true, value: 'public' }
  }
  if (text === '内部' || text.toLowerCase() === 'internal') {
    return { ok: true, value: 'internal' }
  }
  return { ok: false, message: `「${text}」不合法，仅支持「公开」或「内部」` }
}

function normalizeGroupIdsInput(
  raw: unknown,
): { ok: true; value: ScheduleBenchmarkGroupId[] } | { ok: false; message: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: false, message: '需至少选择 1 个分组' }
  }
  if (typeof raw === 'string') {
    const parsed = parseScheduleGroupText(raw)
    if (parsed.invalid.length > 0) {
      return {
        ok: false,
        message: `包含无法识别的分组「${parsed.invalid.join('、')}」，可选：${SCHEDULE_BENCHMARK_GROUPS.map((g) => g.label).join('、')}`,
      }
    }
    if (parsed.groups.length === 0) return { ok: false, message: '需至少选择 1 个分组' }
    return { ok: true, value: parsed.groups }
  }
  if (!Array.isArray(raw)) {
    return { ok: false, message: '需为分组数组或「|」分隔文本' }
  }
  const out: ScheduleBenchmarkGroupId[] = []
  for (const entry of raw) {
    if (typeof entry !== 'string') {
      return { ok: false, message: '分组需为文本' }
    }
    const token = entry.trim()
    if (!token) continue
    if (isScheduleBenchmarkGroupId(token)) {
      if (!out.includes(token)) out.push(token)
      continue
    }
    const mapped =
      SCHEDULE_BENCHMARK_GROUP_TOKENS[token] ||
      SCHEDULE_BENCHMARK_GROUP_TOKENS[token.toLowerCase()]
    if (!mapped) {
      return {
        ok: false,
        message: `包含无法识别的分组「${token}」，可选：${SCHEDULE_BENCHMARK_GROUPS.map((g) => g.label).join('、')}`,
      }
    }
    if (!out.includes(mapped)) out.push(mapped)
  }
  if (out.length === 0) return { ok: false, message: '需至少选择 1 个分组' }
  return { ok: true, value: out }
}

function normalizeWorksInput(
  raw: unknown,
):
  | { ok: true; value: ScheduleBenchmarkCriticalWork[] }
  | { ok: false; messages: string[] } {
  const messages: string[] = []
  if (raw === null || raw === undefined || raw === '') {
    return { ok: false, messages: ['需至少填写 1 项关键路径工作'] }
  }
  const entries: Array<{ id?: unknown; name: unknown; stage: unknown; durationMonths: unknown }> = []
  if (typeof raw === 'string') {
    const parsed = parseScheduleWorksText(raw)
    if (parsed.errors.length > 0) return { ok: false, messages: parsed.errors.slice(0, 5) }
    for (const w of parsed.works) {
      entries.push({ name: w.name, stage: w.stage, durationMonths: w.durationMonths })
    }
  } else if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i++) {
      const entry = raw[i]
      if (!isPlainObject(entry)) {
        messages.push(`第 ${i + 1} 项工作不是对象`)
        continue
      }
      entries.push({
        id: entry.id,
        name: entry.name,
        stage: entry.stage,
        durationMonths: entry.durationMonths,
      })
    }
  } else {
    return { ok: false, messages: ['需为工作数组或「名称@阶段@时长;...」文本'] }
  }
  if (entries.length === 0 && messages.length === 0) {
    return { ok: false, messages: ['需至少填写 1 项关键路径工作'] }
  }
  if (entries.length > 200) {
    return { ok: false, messages: ['关键路径工作数量不能超过 200 项'] }
  }

  const usedIds = new Set<string>()
  const works: ScheduleBenchmarkCriticalWork[] = []
  let autoSeq = 1
  const nextAutoId = () => {
    let candidate = `w-${autoSeq++}`
    while (usedIds.has(candidate)) candidate = `w-${autoSeq++}`
    return candidate
  }

  entries.forEach((entry, idx) => {
    const at = `第 ${idx + 1} 项工作`
    const nameRaw = entry.name
    const name = typeof nameRaw === 'string' ? nameRaw.trim() : ''
    if (!name) {
      messages.push(`${at}缺少名称`)
      return
    }
    if (name.length > 80) {
      messages.push(`${at}名称长度不能超过 80 字`)
      return
    }
    const stageRaw = typeof entry.stage === 'string' ? entry.stage.trim() : ''
    const stage =
      (isScheduleBenchmarkStageKey(stageRaw) ? stageRaw : undefined) ||
      SCHEDULE_BENCHMARK_STAGE_TOKENS[stageRaw] ||
      SCHEDULE_BENCHMARK_STAGE_TOKENS[stageRaw.toLowerCase()]
    if (!stage) {
      messages.push(`${at}「${name}」阶段不合法，仅支持 土建/安装/调试`)
      return
    }
    const dur = parsePositiveNumber(entry.durationMonths, 240)
    if (!dur.ok) {
      messages.push(`${at}「${name}」时长${dur.message}`)
      return
    }
    let id = typeof entry.id === 'string' ? entry.id.trim() : ''
    if (!id || id.length > 64 || usedIds.has(id)) id = nextAutoId()
    usedIds.add(id)
    works.push({ id, name, stage, durationMonths: dur.value })
  })

  if (messages.length > 0) return { ok: false, messages }
  if (works.length === 0) return { ok: false, messages: ['需至少填写 1 项关键路径工作'] }
  return { ok: true, value: works }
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

/** 归一化单条进度计划；errors 中同时给出字段键与中文表头列名 */
export function normalizeScheduleBenchmarkItem(
  raw: unknown,
): { ok: true; item: ScheduleBenchmarkItem } | { ok: false; errors: ScheduleBenchmarkFieldError[] } {
  if (!isPlainObject(raw)) {
    return { ok: false, errors: [{ field: 'item', column: '整行', message: '不是对象' }] }
  }
  const errors: ScheduleBenchmarkFieldError[] = []

  const idRaw = raw.id
  const id =
    typeof idRaw === 'string'
      ? idRaw.trim()
      : typeof idRaw === 'number' && Number.isFinite(idRaw)
        ? String(idRaw)
        : ''
  if (!id) {
    errors.push(fieldError('id', '需为必填的计划编号'))
  } else if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) {
    errors.push(fieldError('id', '仅支持 1–64 位字母、数字、短横线或下划线，且以字母或数字开头'))
  }

  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  if (!name) errors.push(fieldError('name', '需为必填的计划名称'))
  else if (name.length > 100) errors.push(fieldError('name', '长度不能超过 100 字'))

  const vis = normalizeVisibilityInput(raw.visibility)
  if (!vis.ok) errors.push(fieldError('visibility', vis.message))

  const groups = normalizeGroupIdsInput(raw.groupIds)
  if (!groups.ok) errors.push(fieldError('groupIds', groups.message))

  const version = typeof raw.version === 'string' ? raw.version.trim() : ''
  if (!version) errors.push(fieldError('version', '为必填项'))
  else if (version.length > 30) errors.push(fieldError('version', '长度不能超过 30 字'))

  const updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt.trim() : ''
  if (!updatedAt) errors.push(fieldError('updatedAt', '为必填项（YYYY-MM-DD）'))
  else if (!isValidDateText(updatedAt)) errors.push(fieldError('updatedAt', '需为 YYYY-MM-DD 格式的有效日期'))

  const totalParsed = parsePositiveNumber(raw.totalMonths, 240)
  if (!totalParsed.ok) errors.push(fieldError('totalMonths', totalParsed.message))

  // 阶段：支持 stages:{civil,install,commission} 或平铺 civil/install/commission
  const stagesRaw = isPlainObject(raw.stages) ? raw.stages : raw
  const stageValues: Partial<Record<ScheduleBenchmarkStageKey, number>> = {}
  const stageOk: Partial<Record<ScheduleBenchmarkStageKey, boolean>> = {}
  const rawStageOf: Record<ScheduleBenchmarkStageKey, unknown> = {
    civil: stagesRaw.civil,
    install: stagesRaw.install,
    commission: stagesRaw.commission,
  }
  for (const stage of SCHEDULE_BENCHMARK_STAGE_IDS) {
    const parsed = parsePositiveNumber(rawStageOf[stage], 240)
    if (!parsed.ok) {
      errors.push(fieldError(`stages.${stage}`, parsed.message))
      stageOk[stage] = false
    } else {
      stageValues[stage] = parsed.value
      stageOk[stage] = true
    }
  }

  // 里程碑：支持 milestones:{...} 或平铺
  const milestonesRaw = isPlainObject(raw.milestones) ? raw.milestones : raw
  const milestoneValues: Partial<ScheduleBenchmarkMilestones> = {}
  const milestoneOk: Partial<Record<keyof ScheduleBenchmarkMilestones, boolean>> = {}
  for (const ms of SCHEDULE_BENCHMARK_MILESTONES) {
    const parsed = parsePositiveNumber(milestonesRaw[ms.id], 240)
    if (!parsed.ok) {
      errors.push(fieldError(ms.id, parsed.message))
      milestoneOk[ms.id] = false
    } else {
      milestoneValues[ms.id] = parsed.value
      milestoneOk[ms.id] = true
    }
  }

  if (totalParsed.ok && stageOk.civil && stageOk.install && stageOk.commission) {
    const sum =
      (stageValues.civil ?? 0) + (stageValues.install ?? 0) + (stageValues.commission ?? 0)
    if (Math.abs(sum - totalParsed.value) > 0.001) {
      errors.push(
        fieldError(
          'totalMonths',
          `需等于土建 + 安装 + 调试之和（当前三阶段合计 ${Math.round(sum * 100) / 100} 月）`,
        ),
      )
    }
  }

  const allMilestonesOk = SCHEDULE_BENCHMARK_MILESTONES.every((ms) => milestoneOk[ms.id])
  if (allMilestonesOk) {
    const ordered = SCHEDULE_BENCHMARK_MILESTONES.map((ms) => milestoneValues[ms.id] as number)
    for (let i = 1; i < ordered.length; i++) {
      if (ordered[i] <= ordered[i - 1]) {
        errors.push(
          fieldError(
            SCHEDULE_BENCHMARK_MILESTONES[i].id,
            `需大于「${SCHEDULE_BENCHMARK_MILESTONES[i - 1].label}」（5 个里程碑需严格递增）`,
          ),
        )
      }
    }
    if (totalParsed.ok && Math.abs((milestoneValues.cod ?? 0) - totalParsed.value) > 0.001) {
      errors.push(fieldError('cod', '需等于总工期'))
    }
  }

  // 关键路径工作：支持文本或数组
  const worksRaw = raw.criticalWorks
  const works = normalizeWorksInput(worksRaw)
  if (!works.ok) {
    for (const msg of works.messages.slice(0, 5)) errors.push(fieldError('criticalWorks', msg))
  } else {
    if (stageOk.civil && stageOk.install && stageOk.commission) {
      const sums: Record<ScheduleBenchmarkStageKey, number> = { civil: 0, install: 0, commission: 0 }
      for (const w of works.value) sums[w.stage] += w.durationMonths
      for (const stage of SCHEDULE_BENCHMARK_STAGE_IDS) {
        if (works.value.every((w) => w.stage !== stage)) {
          errors.push(
            fieldError('criticalWorks', `每个阶段至少需 1 项工作，「${SCHEDULE_BENCHMARK_STAGES.find((s) => s.id === stage)?.label ?? stage}」阶段缺失`),
          )
          continue
        }
        const stageDuration = stageValues[stage] ?? 0
        if (Math.abs(sums[stage] - stageDuration) > 0.001) {
          errors.push(
            fieldError(
              `stages.${stage}`,
              `需等于该阶段关键路径工作耗时之和（当前工作合计 ${Math.round(sums[stage] * 100) / 100} 月）`,
            ),
          )
        }
      }
    }
  }

  const note = raw.note === null || raw.note === undefined ? '' : typeof raw.note === 'string' ? raw.note.trim() : null
  if (note === null) errors.push(fieldError('note', '需为文本'))
  else if (note.length > 300) errors.push(fieldError('note', '长度不能超过 300 字'))

  if (errors.length > 0) return { ok: false, errors }

  return {
    ok: true,
    item: {
      id,
      name,
      groupIds: groups.ok ? groups.value : [],
      version,
      updatedAt,
      totalMonths: totalParsed.ok ? totalParsed.value : 0,
      stages: {
        civil: stageValues.civil ?? 0,
        install: stageValues.install ?? 0,
        commission: stageValues.commission ?? 0,
      } satisfies ScheduleBenchmarkStages,
      milestones: {
        dome: milestoneValues.dome ?? 0,
        coldTest: milestoneValues.coldTest ?? 0,
        hotTest: milestoneValues.hotTest ?? 0,
        fuelLoad: milestoneValues.fuelLoad ?? 0,
        cod: milestoneValues.cod ?? 0,
      } satisfies ScheduleBenchmarkMilestones,
      criticalWorks: works.ok ? works.value : [],
      visibility: vis.ok ? vis.value : 'public',
      note: note ?? '',
    },
  }
}

export interface ScheduleBenchmarkItemError {
  index: number
  message: string
}

/** 归一化整个计划列表，校验条目结构与 id 唯一性 */
export function sanitizeScheduleBenchmarkItems(
  items: unknown,
):
  | { ok: true; items: ScheduleBenchmarkItem[] }
  | { ok: false; error: string; itemErrors: ScheduleBenchmarkItemError[] } {
  if (!Array.isArray(items)) {
    return { ok: false, error: 'items 需为数组', itemErrors: [] }
  }
  if (items.length > SCHEDULE_BENCHMARK_MAX_ITEMS) {
    return {
      ok: false,
      error: `进度计划条目数量不能超过 ${SCHEDULE_BENCHMARK_MAX_ITEMS} 条`,
      itemErrors: [],
    }
  }
  const out: ScheduleBenchmarkItem[] = []
  const seen = new Set<string>()
  const itemErrors: ScheduleBenchmarkItemError[] = []
  for (let i = 0; i < items.length; i++) {
    const at = `第 ${i + 1} 条`
    const normalized = normalizeScheduleBenchmarkItem(items[i])
    if (!normalized.ok) {
      const message = normalized.errors
        .slice(0, 3)
        .map((e) => e.message)
        .join('；')
      itemErrors.push({ index: i + 1, message: `${at}${message}` })
      continue
    }
    if (seen.has(normalized.item.id)) {
      itemErrors.push({ index: i + 1, message: `${at}计划编号「${normalized.item.id}」重复` })
      continue
    }
    seen.add(normalized.item.id)
    out.push(normalized.item)
  }
  if (itemErrors.length > 0) {
    return {
      ok: false,
      error: itemErrors
        .slice(0, 3)
        .map((e) => e.message)
        .join('；'),
      itemErrors,
    }
  }
  return { ok: true, items: out }
}

export function validateScheduleBenchmarkItems(items: unknown): string | null {
  const result = sanitizeScheduleBenchmarkItems(items)
  return result.ok ? null : result.error
}

/**
 * 按登录态投影进度计划数据：
 * - 已登录：原样返回全部计划
 * - 游客：整行「内部」计划直接剔除并计数，由后端过滤，前端不可绕过
 */
export function projectScheduleBenchmarkForViewer(
  items: ScheduleBenchmarkItem[],
  loggedIn: boolean,
): { items: ScheduleBenchmarkItem[]; hiddenInternalCount: number } {
  const cloneItem = (item: ScheduleBenchmarkItem): ScheduleBenchmarkItem => ({
    ...item,
    groupIds: [...(item.groupIds || [])],
    stages: { ...(item.stages || { civil: 0, install: 0, commission: 0 }) },
    milestones: { ...(item.milestones || { dome: 0, coldTest: 0, hotTest: 0, fuelLoad: 0, cod: 0 }) },
    criticalWorks: (item.criticalWorks || []).map((w) => ({ ...w })),
    note: item.note ?? '',
  })
  if (loggedIn) {
    return { items: items.filter((it) => it && typeof it === 'object').map(cloneItem), hiddenInternalCount: 0 }
  }
  const out: ScheduleBenchmarkItem[] = []
  let hiddenInternalCount = 0
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue
    if (raw.visibility === 'internal') {
      hiddenInternalCount++
      continue
    }
    out.push(cloneItem(raw))
  }
  return { items: out, hiddenInternalCount }
}

export function getScheduleBenchmarkSchema() {
  return {
    key: SCHEDULE_BENCHMARK_KEY,
    columns: SCHEDULE_BENCHMARK_COLUMN_DEFS,
    groups: SCHEDULE_BENCHMARK_GROUPS,
    stages: SCHEDULE_BENCHMARK_STAGES,
    milestones: SCHEDULE_BENCHMARK_MILESTONES,
    headers: SCHEDULE_BENCHMARK_COLUMN_DEFS.map((col) => col.csvHeader),
    maxRows: SCHEDULE_BENCHMARK_MAX_ITEMS,
    maxFileBytes: SCHEDULE_BENCHMARK_IMPORT_MAX_FILE_BYTES,
    visibilityOptions: [
      { id: 'public', label: SCHEDULE_BENCHMARK_VISIBILITY_LABEL.public },
      { id: 'internal', label: SCHEDULE_BENCHMARK_VISIBILITY_LABEL.internal },
    ],
  }
}

/**
 * 短超时只读探测 CCPM360 是否可连通。
 * 任何异常（DNS/超时/连接拒绝/非法 URL）均静默返回 false，绝不抛错。
 */
export async function probeCcpm360(targetUrl: string, timeoutMs = 800): Promise<boolean> {
  if (!targetUrl || typeof targetUrl !== 'string') return false
  let parsed: URL
  try {
    parsed = new URL(targetUrl)
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), Math.max(50, timeoutMs))
  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
      headers: { Accept: 'text/html,application/json;q=0.9,*/*;q=0.5' },
    })
    // 只要不是 5xx 就认为目标服务在监听并可响应（3xx/4xx 也视为已连通）
    return res.status < 500
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}
