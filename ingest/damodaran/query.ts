import {
  readCountryRiskCache,
  readErpCache,
  readIndustryBetasCache,
  readMacroSummary,
  readReitCapRatesCache,
} from './db.ts'
import type { CountryRiskRow, IndustryBetaRow, MacroSummary, ReitCapRateRow } from './types.ts'

export function getMacroSummary(): MacroSummary | null {
  return readMacroSummary()
}

export function getErpSnapshot() {
  return readErpCache()
}

export function searchCountryRisk(q: string, limit?: number): CountryRiskRow[] {
  const dataset = readCountryRiskCache()
  if (!dataset) return []
  const needle = q.trim().toLowerCase()
  let rows = dataset.rows
  if (needle) {
    rows = rows.filter(
      (row) =>
        row.country.toLowerCase().includes(needle) ||
        row.region.toLowerCase().includes(needle) ||
        row.rating.toLowerCase().includes(needle),
    )
  }
  if (limit != null && limit > 0) return rows.slice(0, limit)
  return rows
}

export function searchIndustryBetas(q: string, limit?: number): IndustryBetaRow[] {
  const dataset = readIndustryBetasCache()
  if (!dataset) return []
  const needle = q.trim().toLowerCase()
  let rows = dataset.rows
  if (needle) {
    rows = rows.filter((row) => row.industry.toLowerCase().includes(needle))
  }
  if (limit != null && limit > 0) return rows.slice(0, limit)
  return rows
}

export function searchReitCapRates(q: string, limit?: number): ReitCapRateRow[] {
  const dataset = readReitCapRatesCache()
  if (!dataset) return []
  const needle = q.trim().toLowerCase()
  let rows = dataset.rows
  if (needle) {
    rows = rows.filter((row) => row.propertyType.toLowerCase().includes(needle))
  }
  if (limit != null && limit > 0) return rows.slice(0, limit)
  return rows
}
