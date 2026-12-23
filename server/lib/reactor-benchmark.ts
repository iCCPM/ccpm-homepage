/**
 * 堆型工程量对标：条目校验/归一化与分级可见投影。
 * - 缺失项统一为 null（或空串），不使用 0 代替缺失
 * - 游客访问时由后端直接过滤「仅登录内部可见」的堆型与模块字段，前端不可绕过
 */
import {
  REACTOR_BENCHMARK_COLUMN_DEFS,
  REACTOR_BENCHMARK_GROUP_IDS,
  REACTOR_BENCHMARK_GROUPS,
  REACTOR_BENCHMARK_HEADERS,
  REACTOR_BENCHMARK_IMPORT_MAX_FILE_BYTES,
  REACTOR_BENCHMARK_INTEGER_KEYS,
  REACTOR_BENCHMARK_KEY,
  REACTOR_BENCHMARK_MAX_ITEMS,
  REACTOR_BENCHMARK_NUMERIC_DEFS,
  REACTOR_BENCHMARK_NUMERIC_KEYS,
  REACTOR_BENCHMARK_POSITIVE_KEYS,
  isReactorBenchmarkGroupId,
  metricKeysOfGroup,
  parseModuleVisibilityText,
  textKeysOfGroup,
  visibilityLabel,
} from '../../shared/reactor-benchmark.js'
import type {
  ReactorBenchmarkGroupId,
  ReactorBenchmarkItem,
  ReactorBenchmarkModuleVisibility,
  ReactorBenchmarkNumericKey,
  ReactorBenchmarkVisibility,
} from '../../shared/reactor-benchmark.js'

export { REACTOR_BENCHMARK_KEY }

export interface ReactorBenchmarkFieldError {
  field: string
  column: string
  message: string
}

const NUMERIC_FIELD_LABELS: Record<string, string> = Object.fromEntries(
  REACTOR_BENCHMARK_COLUMN_DEFS.map((col) => [col.key, col.label]),
)

const NUMERIC_FIELD_HEADERS: Record<string, string> = Object.fromEntries(
  REACTOR_BENCHMARK_COLUMN_DEFS.map((col) => [col.key, col.csvHeader]),
)

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fieldError(field: string, message: string): ReactorBenchmarkFieldError {
  return {
    field,
    column: NUMERIC_FIELD_HEADERS[field] || field,
    message: `${NUMERIC_FIELD_LABELS[field] || field}${message}`,
  }
}

function parseNullableNumber(
  key: ReactorBenchmarkNumericKey,
  raw: unknown,
): { ok: true; value: number | null } | { ok: false; message: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null }
  let num: number
  if (typeof raw === 'number') {
    num = raw
  } else if (typeof raw === 'string') {
    const text = raw.trim()
    if (text === '') return { ok: true, value: null }
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text)) {
      return { ok: false, message: `「${raw}」不是合法数字（缺失请留空，不得用 0 或文本代替）` }
    }
    num = Number(text)
  } else {
    return { ok: false, message: '需为数字或留空（待补）' }
  }
  if (!Number.isFinite(num)) return { ok: false, message: '需为有限数字' }
  if (REACTOR_BENCHMARK_POSITIVE_KEYS.includes(key)) {
    if (num <= 0) return { ok: false, message: '需为大于 0 的数字' }
    const max = key === 'ratedPowerMw' ? 10000 : 500
    if (num > max) return { ok: false, message: `超出合理范围（≤${max}）` }
  } else {
    if (num < 0) return { ok: false, message: '需为非负数' }
    if (REACTOR_BENCHMARK_INTEGER_KEYS.includes(key) && !Number.isInteger(num)) {
      return { ok: false, message: '需为非负整数' }
    }
    if (num > 1e12) return { ok: false, message: '超出合理范围' }
  }
  return { ok: true, value: num }
}

function normalizeVisibilityInput(
  raw: unknown,
): { ok: true; value: ReactorBenchmarkVisibility } | { ok: false; message: string } {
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

function normalizeModuleVisibilityInput(
  raw: unknown,
): { ok: true; value: ReactorBenchmarkModuleVisibility } | { ok: false; message: string } {
  if (raw === null || raw === undefined) return { ok: true, value: {} }
  if (typeof raw === 'string') {
    if (raw.trim() === '') return { ok: true, value: {} }
    const parsed = parseModuleVisibilityText(raw)
    if (parsed.invalid.length > 0) {
      return {
        ok: false,
        message: `包含无法识别的模块「${parsed.invalid.join('、')}」，仅支持：基本、土建、安装、调试`,
      }
    }
    return { ok: true, value: parsed.modules }
  }
  if (!isPlainObject(raw)) {
    return { ok: false, message: '需为模块标记对象或「土建/安装」文本' }
  }
  const out: ReactorBenchmarkModuleVisibility = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!isReactorBenchmarkGroupId(key)) {
      return { ok: false, message: `包含未知模块「${key}」` }
    }
    if (value === undefined || value === null) continue
    if (typeof value !== 'boolean') {
      return { ok: false, message: `模块「${key}」标记需为布尔值` }
    }
    if (value) out[key] = true
  }
  return { ok: true, value: out }
}

function normalizeTextInput(
  key: 'containmentType' | 'remark' | 'basisNote',
  raw: unknown,
  maxLength: number,
): { ok: true; value: string } | { ok: false; message: string } {
  if (raw === null || raw === undefined) return { ok: true, value: '' }
  if (typeof raw !== 'string') return { ok: false, message: '需为文本' }
  const text = raw.trim()
  if (text.length > maxLength) return { ok: false, message: `长度不能超过 ${maxLength} 字` }
  return { ok: true, value: text }
}

/** 归一化单条堆型数据；errors 中同时给出字段键与中文表头列名 */
export function normalizeReactorBenchmarkItem(
  raw: unknown,
): { ok: true; item: ReactorBenchmarkItem } | { ok: false; errors: ReactorBenchmarkFieldError[] } {
  if (!isPlainObject(raw)) {
    return {
      ok: false,
      errors: [{ field: 'item', column: '整行', message: '不是对象' }],
    }
  }
  const errors: ReactorBenchmarkFieldError[] = []

  const idRaw = raw.id
  const id =
    typeof idRaw === 'string'
      ? idRaw.trim()
      : typeof idRaw === 'number' && Number.isFinite(idRaw)
        ? String(idRaw)
        : ''
  if (!id) {
    errors.push(fieldError('id', '需为必填的堆型编号'))
  } else if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) {
    errors.push(fieldError('id', '仅支持 1–64 位字母、数字、短横线或下划线，且以字母或数字开头'))
  }

  const nameRaw = raw.name
  const name = typeof nameRaw === 'string' ? nameRaw.trim() : ''
  if (!name) {
    errors.push(fieldError('name', '需为必填的堆型名称'))
  } else if (name.length > 80) {
    errors.push(fieldError('name', '长度不能超过 80 字'))
  } else if (nameRaw !== undefined && typeof nameRaw !== 'string') {
    errors.push(fieldError('name', '需为文本'))
  }

  const vis = normalizeVisibilityInput(raw.visibility)
  if (!vis.ok) errors.push(fieldError('visibility', vis.message))

  const mod = normalizeModuleVisibilityInput(raw.moduleVisibility)
  if (!mod.ok) errors.push(fieldError('moduleVisibility', mod.message))

  const numbers: Partial<Record<ReactorBenchmarkNumericKey, number | null>> = {}
  for (const key of REACTOR_BENCHMARK_NUMERIC_KEYS) {
    const parsed = parseNullableNumber(key, raw[key])
    if (!parsed.ok) errors.push(fieldError(key, parsed.message))
    else numbers[key] = parsed.value
  }

  const containmentType = normalizeTextInput('containmentType', raw.containmentType, 60)
  if (!containmentType.ok) errors.push(fieldError('containmentType', containmentType.message))
  const remark = normalizeTextInput('remark', raw.remark, 300)
  if (!remark.ok) errors.push(fieldError('remark', remark.message))
  const basisNote = normalizeTextInput('basisNote', raw.basisNote, 500)
  if (!basisNote.ok) errors.push(fieldError('basisNote', basisNote.message))

  if (errors.length > 0) return { ok: false, errors }

  return {
    ok: true,
    item: {
      id,
      name,
      visibility: vis.ok ? vis.value : 'public',
      moduleVisibility: mod.ok ? mod.value : {},
      ratedPowerMw: numbers.ratedPowerMw ?? null,
      containmentType: containmentType.ok ? containmentType.value : '',
      containmentDiameterM: numbers.containmentDiameterM ?? null,
      containmentHeightM: numbers.containmentHeightM ?? null,
      nuclearIslandConcreteM3: numbers.nuclearIslandConcreteM3 ?? null,
      nuclearIslandRebarT: numbers.nuclearIslandRebarT ?? null,
      nuclearIslandRooms: numbers.nuclearIslandRooms ?? null,
      mainPumpCount: numbers.mainPumpCount ?? null,
      nuclearIslandInstallPoints: numbers.nuclearIslandInstallPoints ?? null,
      nuclearIslandWeldJoints: numbers.nuclearIslandWeldJoints ?? null,
      hydroTestCount: numbers.hydroTestCount ?? null,
      commissionTestCount: numbers.commissionTestCount ?? null,
      remark: remark.ok ? remark.value : '',
      basisNote: basisNote.ok ? basisNote.value : '',
    },
  }
}

export interface ReactorBenchmarkItemError {
  index: number
  message: string
}

/** 归一化整个堆型列表，校验条目结构与 id 唯一性 */
export function sanitizeReactorBenchmarkItems(
  items: unknown,
):
  | { ok: true; items: ReactorBenchmarkItem[] }
  | { ok: false; error: string; itemErrors: ReactorBenchmarkItemError[] } {
  if (!Array.isArray(items)) {
    return { ok: false, error: 'items 需为数组', itemErrors: [] }
  }
  if (items.length > REACTOR_BENCHMARK_MAX_ITEMS) {
    return {
      ok: false,
      error: `堆型条目数量不能超过 ${REACTOR_BENCHMARK_MAX_ITEMS} 条`,
      itemErrors: [],
    }
  }
  const out: ReactorBenchmarkItem[] = []
  const seen = new Set<string>()
  const itemErrors: ReactorBenchmarkItemError[] = []
  for (let i = 0; i < items.length; i++) {
    const at = `第 ${i + 1} 条`
    const normalized = normalizeReactorBenchmarkItem(items[i])
    if (!normalized.ok) {
      const message = normalized.errors
        .slice(0, 3)
        .map((e) => `${e.message}`)
        .join('；')
      itemErrors.push({ index: i + 1, message: `${at}${message}` })
      continue
    }
    if (seen.has(normalized.item.id)) {
      itemErrors.push({
        index: i + 1,
        message: `${at}堆型编号「${normalized.item.id}」重复`,
      })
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

export function validateReactorBenchmarkItems(items: unknown): string | null {
  const result = sanitizeReactorBenchmarkItems(items)
  return result.ok ? null : result.error
}

/**
 * 按登录态投影堆型对标数据：
 * - 已登录：原样返回全部堆型与指标
 * - 游客：整行「内部」堆型直接剔除；被标记「仅登录内部可见」的模块由后端置空并写入 restrictedGroups
 */
export function projectReactorBenchmarkForViewer(
  items: ReactorBenchmarkItem[],
  loggedIn: boolean,
): { items: ReactorBenchmarkItem[]; hiddenInternalCount: number } {
  if (loggedIn) {
    return {
      items: items.map((item) => {
        const copy: ReactorBenchmarkItem = { ...item, moduleVisibility: { ...item.moduleVisibility } }
        delete copy.restrictedGroups
        return copy
      }),
      hiddenInternalCount: 0,
    }
  }
  const out: ReactorBenchmarkItem[] = []
  let hiddenInternalCount = 0
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as ReactorBenchmarkItem
    if (item.visibility === 'internal') {
      hiddenInternalCount++
      continue
    }
    const copy: ReactorBenchmarkItem = {
      ...item,
      moduleVisibility: { ...(item.moduleVisibility || {}) },
    }
    delete copy.restrictedGroups
    const restricted: ReactorBenchmarkGroupId[] = []
    for (const group of REACTOR_BENCHMARK_GROUP_IDS) {
      if (!copy.moduleVisibility?.[group]) continue
      restricted.push(group)
      for (const key of metricKeysOfGroup(group)) {
        copy[key] = null
      }
      for (const key of textKeysOfGroup(group)) {
        copy[key] = ''
      }
    }
    if (restricted.length > 0) copy.restrictedGroups = restricted
    out.push(copy)
  }
  return { items: out, hiddenInternalCount }
}

export function getReactorBenchmarkSchema() {
  return {
    key: REACTOR_BENCHMARK_KEY,
    columns: REACTOR_BENCHMARK_COLUMN_DEFS,
    groups: REACTOR_BENCHMARK_GROUPS,
    headers: REACTOR_BENCHMARK_HEADERS,
    numericKeys: REACTOR_BENCHMARK_NUMERIC_KEYS,
    numericDefs: REACTOR_BENCHMARK_NUMERIC_DEFS,
    maxRows: REACTOR_BENCHMARK_MAX_ITEMS,
    maxFileBytes: REACTOR_BENCHMARK_IMPORT_MAX_FILE_BYTES,
    visibilityOptions: [
      { id: 'public', label: visibilityLabel('public') },
      { id: 'internal', label: visibilityLabel('internal') },
    ],
  }
}
