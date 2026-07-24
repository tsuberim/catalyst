import { api } from '@/lib/api'
import { erpSeriesToPythonDict, lookupErpValue, type ErpLookupResult } from '@/lib/erp-lookup'
import { macroTablesForPython as buildMacroPythonTables } from '@/lib/macro-lookup'
import { fiscalQuarterKey } from '@/lib/xbrl-chart-data'
import type { Company, ErpSnapshot, MacroSummary, ModelActual, ModelPrediction, XbrlSeriesResponse } from '@/lib/types'

type Quarter = 1 | 2 | 3 | 4

export type XbrlSnapshot = Map<string, XbrlSeriesResponse>

export class SandboxDataError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SandboxDataError'
  }
}

export class CompanyNotSyncedError extends SandboxDataError {
  constructor(ticker: string) {
    super(`Sync ${ticker.toUpperCase()} first.`)
    this.name = 'CompanyNotSyncedError'
  }
}

export class XbrlPrefetchError extends SandboxDataError {
  constructor(message: string) {
    super(message)
    this.name = 'XbrlPrefetchError'
  }
}

export class ErpPrefetchError extends SandboxDataError {
  constructor(message: string) {
    super(message)
    this.name = 'ErpPrefetchError'
  }
}

export class MacroPrefetchError extends SandboxDataError {
  constructor(message: string) {
    super(message)
    this.name = 'MacroPrefetchError'
  }
}

export type MacroPythonTables = ReturnType<typeof buildMacroPythonTables>

export function macroTablesForPythonRun(summary: MacroSummary): MacroPythonTables {
  return buildMacroPythonTables(summary)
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

function quarterKeyFromDate(d: Date): string {
  return `${d.getFullYear()}-Q${quarterOfDate(d)}`
}

function normalizeConceptKey(raw: string): string {
  const trimmed = raw.trim()
  const i = trimmed.indexOf(':')
  return (i === -1 ? trimmed : trimmed.slice(i + 1)).toLowerCase()
}

function seriesLookupKeys(response: XbrlSeriesResponse): string[] {
  const keys = [response.query.trim().toLowerCase(), normalizeConceptKey(response.query)]
  if (response.resolved) {
    keys.push(
      `${response.resolved.taxonomy}:${response.resolved.concept}`.toLowerCase(),
      response.resolved.concept.toLowerCase(),
    )
  }
  return [...new Set(keys)]
}

/** Drop comment-only lines so docstring examples are not prefetched. */
function stripPythonComments(code: string): string {
  return code
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .join('\n')
}

function resolveSeriesInSnapshot(
  snapshot: XbrlSnapshot,
  concept: string,
): XbrlSeriesResponse | undefined {
  const key = concept.trim().toLowerCase()
  return (
    snapshot.get(key) ??
    snapshot.get(normalizeConceptKey(concept)) ??
    [...snapshot.values()].find((r) => {
      if (!r.resolved) return false
      const local = normalizeConceptKey(concept)
      return (
        r.resolved.concept.toLowerCase() === local ||
        r.resolved.concept.toLowerCase().includes(local)
      )
    })
  )
}

/** Scan Python source for xbrl/prediction concept references and CONCEPT = '…' assignments. */
export function extractXbrlConceptsFromCode(code: string): string[] {
  const source = stripPythonComments(code)
  const concepts = new Set<string>()
  const callRe = /xbrl\s*\(\s*['"]([^'"]+)['"]/g
  for (const match of source.matchAll(callRe)) concepts.add(match[1])
  const predRe = /prediction\s*\(\s*['"]([^'"]+)['"]/g
  for (const match of source.matchAll(predRe)) concepts.add(match[1])
  const assignRe = /^(?:CONCEPT|[A-Z][A-Z0-9_]*)\s*=\s*['"]([^'"]+)['"]/gm
  for (const match of source.matchAll(assignRe)) concepts.add(match[1])
  return [...concepts]
}

function isErpSnapshotUsable(snapshot: ErpSnapshot): boolean {
  return Boolean(snapshot?.asOfDate && snapshot.impliedErp?.trailingAdjPayout != null)
}

export async function fetchErpSnapshot(): Promise<ErpSnapshot> {
  try {
    const snapshot = await api<ErpSnapshot>('/api/macro/erp')
    if (!isErpSnapshotUsable(snapshot)) {
      throw new ErpPrefetchError('Macro ERP data is empty. Run: npm run macro -- sync')
    }
    return snapshot
  } catch (err) {
    if (err instanceof ErpPrefetchError) throw err
    const detail = err instanceof Error ? err.message : String(err)
    throw new ErpPrefetchError(`Macro ERP unavailable (${detail}). Run: npm run macro -- sync`)
  }
}

function isMacroSummaryUsable(summary: MacroSummary | null | undefined): summary is MacroSummary {
  return Boolean(summary?.erp?.asOfDate && summary.countryRisk?.rows?.length)
}

export async function fetchMacroSummary(): Promise<MacroSummary> {
  try {
    const summary = await api<MacroSummary>('/api/macro/summary')
    if (!isMacroSummaryUsable(summary)) {
      throw new MacroPrefetchError('Macro data is empty. Run: npm run macro -- sync')
    }
    return summary
  } catch (err) {
    if (err instanceof MacroPrefetchError) throw err
    const detail = err instanceof Error ? err.message : String(err)
    throw new MacroPrefetchError(`Macro data unavailable (${detail}). Run: npm run macro -- sync`)
  }
}

export function erpSnapshotForPython(
  snapshot: ErpSnapshot,
  now: Date,
): Record<string, unknown>[] {
  const rows = erpSeriesToPythonDict(snapshot, now)
  if (!rows.length) {
    throw new ErpPrefetchError(
      'Macro ERP has no rows on or before NOW. Run: npm run macro -- sync',
    )
  }
  return rows
}

export function lookupErpValueWithWarning(
  snapshot: ErpSnapshot,
  now: Date,
  quartersBack = 0,
): ErpLookupResult | null {
  const result = lookupErpValue(snapshot, now, quartersBack)
  if (result?.proxied && result.message) console.warn(result.message)
  return result
}

export async function assertCompanySynced(ticker: string): Promise<Company> {
  try {
    const company = await api<Company>(`/api/companies/${encodeURIComponent(ticker)}`)
    if (!company?.cik) throw new CompanyNotSyncedError(ticker)
    return company
  } catch (err) {
    if (err instanceof CompanyNotSyncedError) throw err
    throw new CompanyNotSyncedError(ticker)
  }
}

export async function fetchXbrlSeries(
  ticker: string,
  concept: string,
): Promise<XbrlSeriesResponse> {
  return api<XbrlSeriesResponse>(
    `/api/companies/${encodeURIComponent(ticker)}/xbrl/series?concept=${encodeURIComponent(concept)}`,
  )
}

export function validateXbrlSeriesResponse(
  ticker: string,
  concept: string,
  response: XbrlSeriesResponse,
): void {
  if (!response.resolved || !response.series?.points.length) {
    throw new XbrlPrefetchError(
      `No XBRL series for ${JSON.stringify(concept)} on ${ticker.toUpperCase()}. Re-sync ${ticker.toUpperCase()} or choose another concept.`,
    )
  }
}

export async function buildXbrlSnapshot(
  ticker: string,
  concepts: string[],
): Promise<XbrlSnapshot> {
  const normalizedTicker = ticker.trim()
  if (!normalizedTicker) return new Map()

  await assertCompanySynced(normalizedTicker)

  const unique = [...new Set(concepts.map((c) => c.trim()).filter(Boolean))]
  const snapshot: XbrlSnapshot = new Map()
  if (!unique.length) return snapshot

  for (const concept of unique) {
    let response: XbrlSeriesResponse
    try {
      response = await fetchXbrlSeries(normalizedTicker, concept)
      validateXbrlSeriesResponse(normalizedTicker, concept, response)
    } catch {
      continue
    }
    for (const key of seriesLookupKeys(response)) {
      if (!snapshot.has(key)) snapshot.set(key, response)
    }
  }

  return snapshot
}

export function assertSandboxPrefetch(
  code: string,
  ticker: string | null | undefined,
): void {
  const concepts = extractXbrlConceptsFromCode(code)
  if (concepts.length && !ticker?.trim()) {
    throw new SandboxDataError('Model calls xbrl() but no ticker is loaded.')
  }
}

export function lookupXbrlValue(
  snapshot: XbrlSnapshot,
  concept: string,
  now: Date,
  quartersBack = 0,
): number {
  const response = resolveSeriesInSnapshot(snapshot, concept)

  if (!response?.series?.points.length) {
    throw new XbrlPrefetchError(`No prefetched XBRL series for ${JSON.stringify(concept)}.`)
  }

  const target = addQuarters(snapToQuarterEnd(now), -quartersBack)
  const targetKey = quarterKeyFromDate(target)
  const label = quartersBack === 0 ? 'NOW' : `Q-${quartersBack}`

  const cutoff = snapToQuarterEnd(now)
  const pad = (n: number) => String(n).padStart(2, '0')
  const cutoffIso = `${cutoff.getFullYear()}-${pad(cutoff.getMonth() + 1)}-${pad(cutoff.getDate())}`
  const points = response.series.points.filter((p) => p.endDate <= cutoffIso)

  const exact = points.find((p) => `${p.year}-Q${p.quarter}` === targetKey)
  if (exact) return exact.value

  const targetIso = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}`
  let latestBefore: { endDate: string; value: number } | null = null
  for (const p of points) {
    if (p.endDate > targetIso) continue
    if (!latestBefore || p.endDate > latestBefore.endDate) {
      latestBefore = { endDate: p.endDate, value: p.value }
    }
  }
  if (latestBefore) return latestBefore.value

  throw new XbrlPrefetchError(
    `no fact for ${response.resolved?.concept ?? concept} at ${label} (${targetKey})`,
  )
}

export function snapshotToPythonDict(
  snapshot: XbrlSnapshot,
  now: Date,
): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {}
  const seen = new Set<string>()
  const cutoff = snapToQuarterEnd(now)
  const pad = (n: number) => String(n).padStart(2, '0')
  const cutoffIso = `${cutoff.getFullYear()}-${pad(cutoff.getMonth() + 1)}-${pad(cutoff.getDate())}`

  for (const response of snapshot.values()) {
    if (!response.series || !response.resolved) continue
    const id = `${response.resolved.taxonomy}:${response.resolved.concept}`
    if (seen.has(id)) continue
    seen.add(id)

    out[id] = response.series.points
      .filter((p) => p.endDate <= cutoffIso)
      .map((p) => ({
      end_date: p.endDate,
      year: p.year,
      quarter: p.quarter,
      value: p.value,
      unit: p.unit,
    }))

    out[response.resolved.concept] = out[id]
    out[response.resolved.concept.toLowerCase()] = out[id]
    out[response.query.trim()] = out[id]
    out[response.query.trim().toLowerCase()] = out[id]
  }

  return out
}

export function quarterEndIso(now: Date, quartersForward: number): string {
  const d = addQuarters(snapToQuarterEnd(now), quartersForward)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function enrichPredictions(
  predictions: ModelPrediction[],
  now: Date,
): ModelPrediction[] {
  return predictions.map((p) => ({
    ...p,
    quarterEnd: p.quarterEnd ?? quarterEndIso(now, p.quartersForward),
  }))
}

/** Ground-truth actuals for predicted quarter ends (full series, no NOW cutoff). */
export function extractActualsForCompare(
  snapshot: XbrlSnapshot,
  predictions: ModelPrediction[],
): ModelActual[] {
  const targetsByConcept = new Map<string, Set<string>>()

  for (const prediction of predictions) {
    if (!prediction.quarterEnd) continue
    const response = resolveSeriesInSnapshot(snapshot, prediction.concept)
    if (!response?.series?.points.length) continue
    const resolvedConcept = response.resolved?.concept ?? prediction.concept
    const conceptKey = normalizeConceptKey(resolvedConcept)
    const targetKey = fiscalQuarterKey(prediction.quarterEnd)
    const targets = targetsByConcept.get(conceptKey) ?? new Set<string>()
    targets.add(targetKey)
    targetsByConcept.set(conceptKey, targets)
  }

  const actuals: ModelActual[] = []
  const seen = new Set<string>()

  for (const response of snapshot.values()) {
    if (!response.series?.points.length || !response.resolved) continue
    const resolvedConcept = response.resolved.concept
    const targets = targetsByConcept.get(normalizeConceptKey(resolvedConcept))
    if (!targets?.size) continue

    const byQuarter = new Map<string, ModelActual>()
    for (const point of response.series.points) {
      const qKey = fiscalQuarterKey(point.endDate)
      if (!targets.has(qKey)) continue
      const existing = byQuarter.get(qKey)
      if (!existing || point.endDate > existing.quarterEnd) {
        byQuarter.set(qKey, {
          concept: resolvedConcept,
          quarterEnd: point.endDate,
          value: point.value,
          unit: point.unit,
        })
      }
    }

    for (const [qKey, actual] of byQuarter) {
      const dedupeKey = `${resolvedConcept}\0${qKey}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      actuals.push(actual)
    }
  }

  return actuals
}

/** Historical XBRL points on or before NOW for concepts that have prefetched series. */
export function extractActualsFromSnapshot(
  snapshot: XbrlSnapshot,
  concepts: string[],
  now: Date,
): ModelActual[] {
  const cutoff = snapToQuarterEnd(now)
  const pad = (n: number) => String(n).padStart(2, '0')
  const cutoffIso = `${cutoff.getFullYear()}-${pad(cutoff.getMonth() + 1)}-${pad(cutoff.getDate())}`

  const actuals: ModelActual[] = []
  const seen = new Set<string>()

  for (const concept of concepts) {
    const local = normalizeConceptKey(concept)
    if (seen.has(local)) continue
    seen.add(local)

    const response = resolveSeriesInSnapshot(snapshot, concept)
    if (!response?.series?.points.length) continue

    const resolvedConcept = response.resolved?.concept ?? concept
    const byQuarter = new Map<string, ModelActual>()
    for (const point of response.series.points) {
      if (point.endDate > cutoffIso) continue
      const qKey = `${resolvedConcept}\0${point.year}-Q${point.quarter}`
      const existing = byQuarter.get(qKey)
      if (!existing || point.endDate > existing.quarterEnd) {
        byQuarter.set(qKey, {
          concept: resolvedConcept,
          quarterEnd: point.endDate,
          value: point.value,
          unit: point.unit,
        })
      }
    }
    actuals.push(...byQuarter.values())
  }

  return actuals
}

export function formatQuarterLabel(d: Date): string {
  return `Q${quarterOfDate(d)} ${d.getFullYear()}`
}

export { addQuarters, snapToQuarterEnd, quarterOfDate }
