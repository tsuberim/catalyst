import type { ErpSnapshot } from './types.ts'

type Quarter = 1 | 2 | 3 | 4

export type ErpField =
  | 'erp'
  | 'risk_free'
  | 'erp_cash_yield'
  | 'erp_cf_yield_10y'
  | 'erp_net_cash_yield'
  | 'erp_normalized_earnings'
  | 'adjusted_risk_free'
  | 'default_spread'

export type ErpQuarterPoint = {
  year: number
  quarter: Quarter
  erp: number
  riskFree: number
  asOf: Date
  erpCashYield?: number
  erpCfYield10y?: number
  erpNetCashYield?: number
  erpNormalizedEarnings?: number
  adjustedRiskFree?: number
  defaultSpread?: number
}

const MONTHS: Record<string, number> = {
  january: 0,
  february: 1,
  march: 2,
  april: 3,
  may: 4,
  june: 5,
  july: 6,
  august: 7,
  september: 8,
  october: 9,
  november: 10,
  december: 11,
}

function quarterOfDate(d: Date): Quarter {
  return (Math.floor(d.getMonth() / 3) + 1) as Quarter
}

function quarterEndDate(year: number, quarter: Quarter): Date {
  const month = quarter * 3
  const day = new Date(year, month, 0).getDate()
  return new Date(year, month - 1, day, 12, 0, 0, 0)
}

function snapToQuarterEnd(d: Date): Date {
  return quarterEndDate(d.getFullYear(), quarterOfDate(d))
}

function addQuarters(d: Date, count: number): Date {
  const startQuarter = quarterOfDate(d)
  const startYear = d.getFullYear()
  const total = startYear * 4 + (startQuarter - 1) + count
  const year = Math.floor(total / 4)
  const quarter = ((total % 4) + 4) % 4
  return quarterEndDate(year, (quarter + 1) as Quarter)
}

function calendarDayStart(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

function formatAsOfIso(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Parse Damodaran as-of strings like "July 1, 2026". */
export function parseErpAsOfDate(asOfDate: string): Date | null {
  const match = asOfDate.match(/^([A-Za-z]+)\s+\d{1,2},\s*(\d{4})$/i)
  if (match) {
    const month = MONTHS[match[1].toLowerCase()]
    if (month === undefined) return null
    return new Date(Number(match[2]), month, 1, 12, 0, 0, 0)
  }

  const iso = asOfDate.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (iso) {
    return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 12, 0, 0, 0)
  }

  return null
}

function historyRowToPoint(row: { asOfDate: string; erp: number; riskFree: number }): ErpQuarterPoint | null {
  const asOf = parseErpAsOfDate(row.asOfDate)
  if (!asOf) return null
  return {
    year: asOf.getFullYear(),
    quarter: quarterOfDate(asOf),
    erp: row.erp,
    riskFree: row.riskFree,
    asOf,
  }
}

function methodologyToPointFields(
  methodology: ErpSnapshot['impliedErp'],
  snapshot: ErpSnapshot,
): Pick<
  ErpQuarterPoint,
  | 'erpCashYield'
  | 'erpCfYield10y'
  | 'erpNetCashYield'
  | 'erpNormalizedEarnings'
  | 'adjustedRiskFree'
  | 'defaultSpread'
> {
  return {
    erpCashYield: methodology.trailingCashYield / 100,
    erpCfYield10y: methodology.avgCfYield10y / 100,
    erpNetCashYield: methodology.netCashYield / 100,
    erpNormalizedEarnings: methodology.normalizedEarnings / 100,
    adjustedRiskFree: snapshot.adjustedRiskFreeRate / 100,
    defaultSpread: snapshot.defaultSpread / 100,
  }
}

function snapshotPoints(snapshot: ErpSnapshot): ErpQuarterPoint[] {
  const points: ErpQuarterPoint[] = []
  const asOf = parseErpAsOfDate(snapshot.asOfDate)
  if (!asOf) return points

  const rf = snapshot.riskFreeRate / 100
  points.push({
    year: asOf.getFullYear(),
    quarter: quarterOfDate(asOf),
    erp: snapshot.impliedErp.trailingAdjPayout / 100,
    riskFree: rf,
    asOf,
    ...methodologyToPointFields(snapshot.impliedErp, snapshot),
  })

  if (snapshot.previousMonth) {
    const prev = new Date(asOf)
    prev.setMonth(prev.getMonth() - 1)
    points.push({
      year: prev.getFullYear(),
      quarter: quarterOfDate(prev),
      erp: snapshot.previousMonth.trailingAdjPayout / 100,
      riskFree: rf,
      asOf: prev,
      ...methodologyToPointFields(snapshot.previousMonth, snapshot),
    })
  }

  return points
}

function dedupeSeriesByAsOf(points: ErpQuarterPoint[]): ErpQuarterPoint[] {
  const byDay = new Map<number, ErpQuarterPoint>()
  for (const point of points) {
    byDay.set(calendarDayStart(point.asOf), point)
  }
  return [...byDay.values()].sort((a, b) => a.asOf.getTime() - b.asOf.getTime())
}

export function erpSnapshotToSeries(snapshot: ErpSnapshot): ErpQuarterPoint[] {
  const points: ErpQuarterPoint[] = []

  for (const row of snapshot.history ?? []) {
    const point = historyRowToPoint(row)
    if (point) points.push(point)
  }

  points.push(...snapshotPoints(snapshot))
  return dedupeSeriesByAsOf(points)
}

/** Drop ERP points whose snapshot as-of calendar day is after NOW's calendar day. */
export function filterErpSeriesByNow(series: ErpQuarterPoint[], now: Date): ErpQuarterPoint[] {
  const cutoff = calendarDayStart(now)
  return series.filter((p) => calendarDayStart(p.asOf) <= cutoff)
}

export type ErpLookupResult = {
  value: number
  proxied: boolean
  message?: string
}

function erpFieldValue(point: ErpQuarterPoint, field: ErpField): number | null {
  switch (field) {
    case 'erp':
      return point.erp
    case 'risk_free':
      return point.riskFree
    case 'erp_cash_yield':
      return point.erpCashYield ?? null
    case 'erp_cf_yield_10y':
      return point.erpCfYield10y ?? null
    case 'erp_net_cash_yield':
      return point.erpNetCashYield ?? null
    case 'erp_normalized_earnings':
      return point.erpNormalizedEarnings ?? null
    case 'adjusted_risk_free':
      return point.adjustedRiskFree ?? null
    case 'default_spread':
      return point.defaultSpread ?? null
  }
}

/** ERP at NOW minus quartersBack; uses last snapshot on or before target — never future data. */
export function lookupErpField(
  snapshot: ErpSnapshot,
  now: Date,
  quartersBack = 0,
  field: ErpField = 'erp',
): ErpLookupResult | null {
  const series = filterErpSeriesByNow(erpSnapshotToSeries(snapshot), now)
  if (!series.length) return null

  const target = addQuarters(snapToQuarterEnd(now), -quartersBack)
  const targetDay = calendarDayStart(target)
  const targetKey = `${target.getFullYear()}-Q${quarterOfDate(target)}`
  const qLabel = quartersBack === 0 ? 'NOW' : `Q-${quartersBack}`
  const fieldLabel = field === 'erp' ? 'ERP' : field.replace(/_/g, ' ')

  let exact: ErpQuarterPoint | null = null
  for (const p of series) {
    if (`${p.year}-Q${p.quarter}` !== targetKey || calendarDayStart(p.asOf) > targetDay) continue
    if (!exact || p.asOf.getTime() > exact.asOf.getTime()) exact = p
  }
  if (exact) {
    const value = erpFieldValue(exact, field)
    if (value == null) return null
    return { value, proxied: false }
  }

  let best: ErpQuarterPoint | null = null
  for (const p of series) {
    if (calendarDayStart(p.asOf) <= targetDay && (!best || p.asOf.getTime() > best.asOf.getTime())) {
      best = p
    }
  }
  if (!best) return null

  const value = erpFieldValue(best, field)
  if (value == null) return null

  const bestKey = `${best.year}-Q${best.quarter}`
  const proxied = bestKey !== targetKey
  return {
    value,
    proxied,
    ...(proxied
      ? {
          message: `${fieldLabel} as-of: using ${bestKey} (${formatAsOfIso(best.asOf)}) for ${qLabel} (${targetKey})`,
        }
      : {}),
  }
}

export function lookupErpValue(
  snapshot: ErpSnapshot,
  now: Date,
  quartersBack = 0,
): ErpLookupResult | null {
  return lookupErpField(snapshot, now, quartersBack, 'erp')
}

export function erpSeriesToPythonDict(
  snapshot: ErpSnapshot,
  now: Date,
): Record<string, unknown>[] {
  return filterErpSeriesByNow(erpSnapshotToSeries(snapshot), now).map((p) => {
    const row: Record<string, unknown> = {
      year: p.year,
      quarter: p.quarter,
      erp: p.erp,
      risk_free: p.riskFree,
      as_of: formatAsOfIso(p.asOf),
    }
    if (p.erpCashYield != null) row.erp_cash_yield = p.erpCashYield
    if (p.erpCfYield10y != null) row.erp_cf_yield_10y = p.erpCfYield10y
    if (p.erpNetCashYield != null) row.erp_net_cash_yield = p.erpNetCashYield
    if (p.erpNormalizedEarnings != null) row.erp_normalized_earnings = p.erpNormalizedEarnings
    if (p.adjustedRiskFree != null) row.adjusted_risk_free = p.adjustedRiskFree
    if (p.defaultSpread != null) row.default_spread = p.defaultSpread
    return row
  })
}
