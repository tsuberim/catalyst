export type ParsedPeriod =
  | { kind: 'date'; date: string }
  | { kind: 'fiscal_quarter'; year: number; quarter: 1 | 2 | 3 | 4 }
  | { kind: 'fiscal_year'; year: number }
  | { kind: 'calendar_year'; year: number }
  | { kind: 'range'; start: string; end: string }

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const FISCAL_QUARTER = /^FY(\d{4})-Q([1-4])$/
const FISCAL_YEAR = /^FY(\d{4})$/
const CALENDAR_YEAR = /^(\d{4})$/
const DATE_RANGE = /^(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})$/

function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

/** Light normalization for common LLM period formats → canonical strings. */
export function normalizeFactPeriod(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  const quarterFy = trimmed.match(/^Q([1-4])\s+FY\s*(\d{4})$/i)
  if (quarterFy) return `FY${quarterFy[2]}-Q${quarterFy[1]}`

  const fyQuarter = trimmed.match(/^FY\s*(\d{4})\s*-?\s*Q([1-4])$/i)
  if (fyQuarter) return `FY${fyQuarter[1]}-Q${fyQuarter[2]}`

  const quarterYear = trimmed.match(/^Q([1-4])\s+(\d{4})$/i)
  if (quarterYear) return `FY${quarterYear[2]}-Q${quarterYear[1]}`

  const fiscalYear = trimmed.match(/^fiscal(?:\s+year)?\s+(\d{4})$/i)
  if (fiscalYear) return `FY${fiscalYear[1]}`

  const fySpaced = trimmed.match(/^FY\s+(\d{4})$/i)
  if (fySpaced) return `FY${fySpaced[1]}`

  if (FISCAL_QUARTER.test(trimmed) || FISCAL_YEAR.test(trimmed)) return trimmed
  if (CALENDAR_YEAR.test(trimmed)) return trimmed
  if (DATE_RANGE.test(trimmed)) return trimmed
  if (ISO_DATE.test(trimmed)) return trimmed

  return null
}

export function parseFactPeriod(period: string): ParsedPeriod | null {
  const canonical = normalizeFactPeriod(period) ?? period.trim()
  if (!canonical) return null

  const rangeMatch = DATE_RANGE.exec(canonical)
  if (rangeMatch) {
    const start = rangeMatch[1]
    const end = rangeMatch[2]
    if (!isValidIsoDate(start) || !isValidIsoDate(end)) return null
    if (start > end) return null
    return { kind: 'range', start, end }
  }

  const fiscalQuarterMatch = FISCAL_QUARTER.exec(canonical)
  if (fiscalQuarterMatch) {
    return {
      kind: 'fiscal_quarter',
      year: Number(fiscalQuarterMatch[1]),
      quarter: Number(fiscalQuarterMatch[2]) as 1 | 2 | 3 | 4,
    }
  }

  const fiscalYearMatch = FISCAL_YEAR.exec(canonical)
  if (fiscalYearMatch) {
    return { kind: 'fiscal_year', year: Number(fiscalYearMatch[1]) }
  }

  if (ISO_DATE.test(canonical)) {
    if (!isValidIsoDate(canonical)) return null
    return { kind: 'date', date: canonical }
  }

  const calendarYearMatch = CALENDAR_YEAR.exec(canonical)
  if (calendarYearMatch) {
    return { kind: 'calendar_year', year: Number(calendarYearMatch[1]) }
  }

  return null
}

export function isValidFactPeriod(period: string | undefined): boolean {
  if (period == null || period.trim() === '') return true
  return parseFactPeriod(period) != null
}

export function canonicalFactPeriod(period: string): string | null {
  const parsed = parseFactPeriod(period)
  if (!parsed) return null
  switch (parsed.kind) {
    case 'date':
      return parsed.date
    case 'fiscal_quarter':
      return `FY${parsed.year}-Q${parsed.quarter}`
    case 'fiscal_year':
      return `FY${parsed.year}`
    case 'calendar_year':
      return String(parsed.year)
    case 'range':
      return `${parsed.start}/${parsed.end}`
  }
}
