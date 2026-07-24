import { getRepo } from './db.ts'
import { getConceptSeries, type XbrlSeriesResponse } from './xbrl/series.ts'
import type {
  AccessionHit,
  CompanyDetail,
  CompanySummary,
  ConceptSummary,
  FactSummary,
  FilingSummary,
  TimelineItem,
} from './types.ts'

export type {
  AccessionHit,
  CompanyDetail,
  CompanySummary,
  ConceptSummary,
  FactSummary,
  FilingSummary,
  TimelineItem,
}

export function listCompanies(): CompanySummary[] {
  return getRepo().listCompanies()
}

export function getCompany(cikOrTicker: string): CompanyDetail | null {
  return getRepo().getCompany(cikOrTicker)
}

export function getFiling(accession: string) {
  return getRepo().getFiling(accession)
}

export function listFilings(
  cik: string,
  opts: { form?: string; q?: string; limit?: number } = {},
): FilingSummary[] {
  return getRepo().listFilings(cik, opts)
}

export function listConcepts(
  cik: string,
  opts: { accession?: string; q?: string; limit?: number } = {},
): ConceptSummary[] {
  return getRepo().listConcepts(cik, opts)
}

export function listFacts(
  cik: string,
  opts: { accession: string; concept: string; taxonomy?: string; limit?: number },
): FactSummary[] {
  return getRepo().listFacts(cik, opts)
}

export function searchFilings(q: string, limit = 20): AccessionHit[] {
  return getRepo().searchFilings(q, limit)
}

export function getCompanyConceptSeries(
  cikOrTicker: string,
  concept: string,
): XbrlSeriesResponse {
  return getConceptSeries(cikOrTicker, concept)
}

export type { XbrlSeriesResponse }
