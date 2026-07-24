import type { ModelParamDef, ModelParamType, ModelParamValues } from '@/lib/types'

const PARAM_STORAGE_PREFIX = 'catalyst-model-params'

export function paramStorageKey(ticker?: string | null): string {
  return ticker ? `${PARAM_STORAGE_PREFIX}:${ticker.toUpperCase()}` : PARAM_STORAGE_PREFIX
}

export function loadParamValues(ticker?: string | null): ModelParamValues {
  try {
    const raw = localStorage.getItem(paramStorageKey(ticker))
    if (!raw) return {}
    const parsed = JSON.parse(raw) as ModelParamValues
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function saveParamValues(values: ModelParamValues, ticker?: string | null): void {
  try {
    localStorage.setItem(paramStorageKey(ticker), JSON.stringify(values))
  } catch {
    /* quota / private mode */
  }
}

export function clearParamValues(ticker?: string | null): void {
  try {
    localStorage.removeItem(paramStorageKey(ticker))
  } catch {
    /* localStorage unavailable */
  }
}

function parseDefault(raw: string, type: ModelParamType): number | boolean | string {
  const trimmed = raw.trim()
  if (type === 'bool') {
    if (/^true$/i.test(trimmed)) return true
    if (/^false$/i.test(trimmed)) return false
  }
  if (type === 'enum') {
    const quoted = trimmed.match(/^(['"])(.*)\1$/)
    return quoted ? quoted[2] : trimmed
  }
  const num = Number(trimmed)
  if (type === 'int') return Number.isFinite(num) ? Math.trunc(num) : 0
  return Number.isFinite(num) ? num : 0
}

function parseEnumOptions(raw: string): string[] {
  const options: string[] = []
  for (const match of raw.matchAll(/['"]([^'"]+)['"]/g)) {
    options.push(match[1])
  }
  return options
}

const PARAM_NUMERIC_RE =
  /param\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"](float|int|number|bool)['"]\s*,\s*([^)]+?)\s*\)/g

const PARAM_ENUM_RE =
  /param\s*\(\s*['"]([^'"]+)['"]\s*,\s*['"]enum['"]\s*,\s*['"]([^'"]+)['"]\s*,\s*options\s*=\s*\[([^\]]*)\]\s*\)/g

/** Scan Python source for param('name', 'type', default) declarations. */
export function extractParamsFromCode(code: string): ModelParamDef[] {
  const seen = new Set<string>()
  const defs: ModelParamDef[] = []

  for (const match of code.matchAll(PARAM_ENUM_RE)) {
    const name = match[1]
    if (seen.has(name)) continue
    seen.add(name)
    const options = parseEnumOptions(match[3])
    const defaultVal = match[2]
    defs.push({
      name,
      type: 'enum',
      default: options.includes(defaultVal) ? defaultVal : (options[0] ?? defaultVal),
      options,
    })
  }

  for (const match of code.matchAll(PARAM_NUMERIC_RE)) {
    const name = match[1]
    if (seen.has(name)) continue
    seen.add(name)
    const type = match[2] as ModelParamType
    defs.push({ name, type, default: parseDefault(match[3], type) })
  }

  return defs
}

export function mergeParamValues(
  defs: ModelParamDef[],
  stored: ModelParamValues,
): ModelParamValues {
  const out: ModelParamValues = {}
  for (const def of defs) {
    const saved = stored[def.name]
    out[def.name] =
      saved !== undefined ? coerceParamValue(saved, def.type, def.options) : def.default
  }
  return out
}

export function coerceParamValue(
  value: number | boolean | string,
  type: ModelParamType,
  options?: string[],
): number | boolean | string {
  if (type === 'bool') return Boolean(value)
  if (type === 'enum') {
    const str = String(value)
    if (options?.includes(str)) return str
    return options?.[0] ?? str
  }
  const num = Number(value)
  if (type === 'int') return Number.isFinite(num) ? Math.trunc(num) : 0
  return Number.isFinite(num) ? num : 0
}

export function paramSliderRange(
  defaultVal: number,
  type: ModelParamType,
): { min: number; max: number; step: number } {
  const abs = Math.abs(defaultVal) || 1
  let min = defaultVal - abs * 0.5
  let max = defaultVal + abs * 0.5
  if (min === max) {
    min -= 1
    max += 1
  }
  if (defaultVal >= 0 && min < 0) min = 0
  if (type === 'int') {
    min = Math.floor(min)
    max = Math.ceil(max)
    if (max <= min) max = min + 1
    return { min, max, step: 1 }
  }
  const step = abs >= 1 ? 0.01 : abs / 50
  return { min, max, step }
}
