import { getRepo } from '../db.ts'
import type { FactSummary } from '../types.ts'

export type QuarterlyPoint = {
  endDate: string
  year: number
  quarter: 1 | 2 | 3 | 4
  value: number
  unit: string
  taxonomy: string
  concept: string
  form: string | null
  filed: string | null
}

export type ConceptSeries = {
  taxonomy: string
  concept: string
  unit: string | null
  points: QuarterlyPoint[]
}

export type XbrlSeriesResponse = {
  ticker: string | null
  cik: string
  query: string
  resolved: { taxonomy: string; concept: string } | null
  series: ConceptSeries | null
}

function parseConceptQuery(raw: string): { taxonomy?: string; local: string } {
  const trimmed = raw.trim()
  const i = trimmed.indexOf(':')
  if (i === -1) return { local: trimmed }
  return { taxonomy: trimmed.slice(0, i), local: trimmed.slice(i + 1) }
}

function quarterFromEndDate(endDate: string): { year: number; quarter: 1 | 2 | 3 | 4 } | null {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(endDate)
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  if (!Number.isFinite(year) || month < 1 || month > 12) return null
  const quarter = (Math.ceil(month / 3) as 1 | 2 | 3 | 4)
  return { year, quarter }
}

function quarterKey(year: number, quarter: number): string {
  return `${year}-Q${quarter}`
}

function quarterEndIso(year: number, quarter: 1 | 2 | 3 | 4): string {
  const month = quarter * 3
  const day = new Date(year, month, 0).getDate()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${year}-${pad(month)}-${pad(day)}`
}

function snapQuarterEndIso(now: Date): string {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
  )
  if (!m) return ''
  const year = Number(m[1])
  const month = Number(m[2])
  const quarter = (Math.ceil(month / 3) as 1 | 2 | 3 | 4)
  return quarterEndIso(year, quarter)
}

/** Drop quarterly points whose period end is after the as-of quarter end. */
export function filterPointsOnOrBeforeNow(
  points: QuarterlyPoint[],
  now: Date,
): QuarterlyPoint[] {
  const cutoff = snapQuarterEndIso(now)
  if (!cutoff) return points
  return points.filter((p) => p.endDate <= cutoff)
}

/** Last known quarterly value on or before target quarter end (ISO end_date). */
export function lookupQuarterlyValueOnOrBefore(
  points: QuarterlyPoint[],
  targetEndDate: string,
): QuarterlyPoint | null {
  let best: QuarterlyPoint | null = null
  for (const p of points) {
    if (p.endDate > targetEndDate) continue
    if (!best || p.endDate > best.endDate) best = p
  }
  return best
}

function formPriority(form: string | null, quarter: number): number {
  if (form === '10-Q') return quarter === 4 ? 1 : 3
  if (form === '10-K') return quarter === 4 ? 3 : 1
  if (form === '10-KT' || form === '10-QT') return 2
  return 0
}

function durationDays(fact: FactSummary): number | null {
  if (!fact.end_date || !fact.start_date) return null
  const start = Date.parse(`${fact.start_date}T12:00:00`)
  const end = Date.parse(`${fact.end_date}T12:00:00`)
  if (Number.isNaN(start) || Number.isNaN(end)) return null
  return Math.round((end - start) / 86_400_000)
}

/** Prefer ~90-day single-quarter facts over YTD / annual for the same period end. */
function periodGranularityScore(fact: FactSummary): number {
  if (fact.fp === 'FY') return 0
  const dur = durationDays(fact)
  if (dur == null) {
    return fact.fp === 'Q1' || fact.fp === 'Q2' || fact.fp === 'Q3' || fact.fp === 'Q4' ? 50 : 10
  }
  if (dur >= 80 && dur <= 100) return 100
  if (dur >= 170 && dur <= 190) return 40
  if (dur >= 260 && dur <= 280) return 30
  if (dur >= 350 && dur <= 380) return 10
  return 20
}

function isEligibleQuarterlyFact(fact: FactSummary): boolean {
  if (fact.fp === 'FY') return false
  const dur = durationDays(fact)
  if (dur != null && dur > 100) return false
  return true
}

function factRank(fact: FactSummary, quarter: number): [number, number, string] {
  return [
    periodGranularityScore(fact),
    formPriority(fact.form, quarter),
    fact.filed ?? '',
  ]
}

function betterFact(candidate: FactSummary, existing: FactSummary, quarter: number): boolean {
  const [cg, cf, cd] = factRank(candidate, quarter)
  const [eg, ef, ed] = factRank(existing, quarter)
  if (cg !== eg) return cg > eg
  if (cf !== ef) return cf > ef
  return cd > ed
}

function latestEndDate(facts: FactSummary[]): string {
  return facts.reduce(
    (max, f) => (f.end_date && f.end_date > max ? f.end_date : max),
    '',
  )
}

function pickBestConcept(candidates: FactSummary[]): FactSummary {
  const byConcept = new Map<string, FactSummary[]>()
  for (const fact of candidates) {
    const key = `${fact.taxonomy}\0${fact.concept}`
    const group = byConcept.get(key)
    if (group) group.push(fact)
    else byConcept.set(key, [fact])
  }

  let best: FactSummary | null = null
  let bestEnd = ''
  for (const group of byConcept.values()) {
    const pick = group.find((f) => f.taxonomy.includes('us-gaap')) ?? group[0]
    const end = latestEndDate(group)
    if (!best || end > bestEnd) {
      best = pick
      bestEnd = end
    }
  }
  return best!
}

const REVENUE_CONCEPT_ALIASES = [
  'Revenues',
  'RevenueFromContractWithCustomerExcludingAssessedTax',
  'SalesRevenueNet',
] as const

function expandConceptSearch(local: string): string[] {
  const lower = local.toLowerCase()
  if (
    lower === 'revenues' ||
    lower === 'revenue' ||
    lower.includes('salesrevenue') ||
    lower.includes('revenuefromcontract')
  ) {
    return [...new Set([local, ...REVENUE_CONCEPT_ALIASES])]
  }
  return [local]
}

function dedupeFacts(facts: FactSummary[]): FactSummary[] {
  const seen = new Set<string>()
  const out: FactSummary[] = []
  for (const fact of facts) {
    const key = [
      fact.taxonomy,
      fact.concept,
      fact.end_date ?? '',
      fact.value,
      fact.accession ?? '',
    ].join('\0')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(fact)
  }
  return out
}

function resolveConcept(
  facts: FactSummary[],
  query: string,
): { taxonomy: string; concept: string } | null {
  if (!facts.length) return null
  const { taxonomy, local } = parseConceptQuery(query)
  const localLower = local.toLowerCase()

  if (localLower === 'revenues' || localLower === 'revenue') {
    const pool = facts.filter(
      (f) =>
        !taxonomy ||
        f.taxonomy === taxonomy ||
        f.taxonomy.endsWith(`/${taxonomy}`) ||
        f.taxonomy.includes('us-gaap'),
    )
    if (pool.length) {
      const pick = pickBestConcept(pool)
      return { taxonomy: pick.taxonomy, concept: pick.concept }
    }
  }

  const exact = facts.filter(
    (f) =>
      f.concept === local &&
      (!taxonomy || f.taxonomy === taxonomy || f.taxonomy.endsWith(`/${taxonomy}`)),
  )
  if (exact.length) {
    const pick = pickBestConcept(exact)
    return { taxonomy: pick.taxonomy, concept: pick.concept }
  }

  const byLocal = facts.filter((f) => f.concept.toLowerCase() === localLower)
  if (byLocal.length) {
    const pick = pickBestConcept(byLocal)
    return { taxonomy: pick.taxonomy, concept: pick.concept }
  }

  const partial = facts.filter((f) => f.concept.toLowerCase().includes(localLower))
  if (partial.length) {
    const pick = pickBestConcept(partial)
    return { taxonomy: pick.taxonomy, concept: pick.concept }
  }

  return null
}

export function buildQuarterlySeries(facts: FactSummary[]): QuarterlyPoint[] {
  const byQuarter = new Map<string, FactSummary>()

  for (const fact of facts) {
    if (!fact.end_date || !Number.isFinite(fact.value)) continue
    if (!isEligibleQuarterlyFact(fact)) continue

    const parsed = quarterFromEndDate(fact.end_date)
    if (!parsed) continue
    const { year, quarter } = parsed

    const key = quarterKey(year, quarter)
    const existing = byQuarter.get(key)
    if (!existing || betterFact(fact, existing, quarter)) {
      byQuarter.set(key, fact)
    }
  }

  return [...byQuarter.entries()]
    .map(([, fact]) => {
      const parsed = quarterFromEndDate(fact.end_date!)!
      return {
        endDate: fact.end_date!,
        year: parsed.year,
        quarter: parsed.quarter,
        value: fact.value,
        unit: fact.unit,
        taxonomy: fact.taxonomy,
        concept: fact.concept,
        form: fact.form,
        filed: fact.filed,
      }
    })
    .sort((a, b) => a.endDate.localeCompare(b.endDate))
}

export function getConceptSeries(cik: string, conceptQuery: string): XbrlSeriesResponse {
  const company = getRepo().getCompany(cik)
  if (!company) {
    return {
      ticker: null,
      cik,
      query: conceptQuery,
      resolved: null,
      series: null,
    }
  }

  const { local, taxonomy } = parseConceptQuery(conceptQuery)
  const searchTerms = expandConceptSearch(local)
  const facts = dedupeFacts(
    searchTerms.flatMap((term) =>
      getRepo().listConceptFacts(company.cik, { concept: term, taxonomy }),
    ),
  )
  const resolved = resolveConcept(facts, conceptQuery)
  if (!resolved) {
    return {
      ticker: company.ticker,
      cik: company.cik,
      query: conceptQuery,
      resolved: null,
      series: null,
    }
  }

  const matched = facts.filter(
    (f) => f.taxonomy === resolved.taxonomy && f.concept === resolved.concept,
  )
  const points = buildQuarterlySeries(matched)
  const unit = points.length ? points[points.length - 1].unit : null

  return {
    ticker: company.ticker,
    cik: company.cik,
    query: conceptQuery,
    resolved,
    series: {
      taxonomy: resolved.taxonomy,
      concept: resolved.concept,
      unit,
      points,
    },
  }
}
