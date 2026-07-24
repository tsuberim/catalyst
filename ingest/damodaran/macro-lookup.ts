import { lookupErpField, type ErpField } from './erp-lookup.ts'
import type {
  CountryRiskRow,
  IndustryBetaRow,
  MacroSummary,
  ReitCapRateRow,
} from './types.ts'

export type MacroLookupDims = {
  country?: string
  industry?: string
  property_type?: string
}

export type MacroLookupResult = {
  name: string
  value: number
  unit: 'ratio'
  quarters_back?: number
  proxied?: boolean
  message?: string
  as_of?: string
  source: 'damodaran'
}

type MacroKeyDef = {
  temporal?: ErpField
  countryField?: keyof CountryRiskRow
  industryField?: keyof IndustryBetaRow
  reitField?: keyof ReitCapRateRow
  dim?: 'country' | 'industry' | 'property_type'
  description: string
}

export const MACRO_KEYS: Record<string, MacroKeyDef> = {
  erp: { temporal: 'erp', description: 'US implied ERP (trailing adj payout)' },
  erp_adj_payout: { temporal: 'erp', description: 'US implied ERP (trailing adj payout)' },
  risk_free: { temporal: 'risk_free', description: 'US T-bond risk-free rate' },
  erp_cash_yield: { temporal: 'erp_cash_yield', description: 'US implied ERP (trailing cash yield)' },
  erp_cf_yield_10y: { temporal: 'erp_cf_yield_10y', description: 'US implied ERP (10y avg CF yield)' },
  erp_net_cash_yield: { temporal: 'erp_net_cash_yield', description: 'US implied ERP (net cash yield)' },
  erp_normalized_earnings: {
    temporal: 'erp_normalized_earnings',
    description: 'US implied ERP (normalized earnings)',
  },
  adjusted_risk_free: { temporal: 'adjusted_risk_free', description: 'US adjusted dollar risk-free rate' },
  default_spread: { temporal: 'default_spread', description: 'US default spread' },
  country_erp: {
    countryField: 'totalEquityRiskPremium',
    dim: 'country',
    description: 'Total equity risk premium (US ERP + country CRP)',
  },
  country_crp: { countryField: 'countryRiskPremium', dim: 'country', description: 'Country risk premium' },
  country_default_spread: {
    countryField: 'defaultSpread',
    dim: 'country',
    description: 'Sovereign default spread',
  },
  country_cds: { countryField: 'cdsSpread', dim: 'country', description: 'Sovereign CDS spread' },
  beta: { industryField: 'unleveredBeta', dim: 'industry', description: 'Unlevered industry beta' },
  industry_beta: { industryField: 'unleveredBeta', dim: 'industry', description: 'Unlevered industry beta' },
  industry_beta_adj_cash: {
    industryField: 'unleveredBetaAdjCash',
    dim: 'industry',
    description: 'Cash-adjusted unlevered beta',
  },
  industry_de_ratio: { industryField: 'deRatio', dim: 'industry', description: 'Industry D/E ratio' },
  industry_tax_rate: { industryField: 'taxRate', dim: 'industry', description: 'Industry effective tax rate' },
  industry_std_dev: { industryField: 'stdDevEquity', dim: 'industry', description: 'Industry equity std dev' },
  reit_cap_rate: { reitField: 'capRate', dim: 'property_type', description: 'REIT sector cap rate' },
  reit_roe: { reitField: 'roe', dim: 'property_type', description: 'REIT sector ROE' },
  reit_cost_of_equity: { reitField: 'costOfEquity', dim: 'property_type', description: 'REIT sector cost of equity' },
  reit_wacc: { reitField: 'costOfCapital', dim: 'property_type', description: 'REIT sector cost of capital' },
  reit_ev_ic: {
    reitField: 'evInvestedCapital',
    dim: 'property_type',
    description: 'REIT EV / invested capital',
  },
}

export const MACRO_KEY_ALIASES: Record<string, string> = {
  erp_adj_payout: 'erp',
}

export function normalizeMacroName(name: string): string {
  const key = name.trim().toLowerCase()
  return MACRO_KEY_ALIASES[key] ?? key
}

export function isMacroKey(name: string): boolean {
  return normalizeMacroName(name) in MACRO_KEYS
}

export function listMacroKeyDocs(): Array<{ name: string; description: string; dim?: string }> {
  const seen = new Set<string>()
  const out: Array<{ name: string; description: string; dim?: string }> = []
  for (const [name, def] of Object.entries(MACRO_KEYS)) {
    const canonical = MACRO_KEY_ALIASES[name] ?? name
    if (seen.has(canonical)) continue
    seen.add(canonical)
    out.push({
      name: canonical,
      description: def.description,
      ...(def.dim ? { dim: def.dim } : {}),
    })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

function findCountryRow(rows: CountryRiskRow[], country: string): CountryRiskRow | null {
  const needle = country.trim().toLowerCase()
  if (!needle) return null
  return (
    rows.find((row) => row.country.toLowerCase() === needle) ??
    rows.find((row) => row.country.toLowerCase().includes(needle)) ??
    null
  )
}

function findIndustryRow(rows: IndustryBetaRow[], industry: string): IndustryBetaRow | null {
  const needle = industry.trim().toLowerCase()
  if (!needle) return null
  return (
    rows.find((row) => row.industry.toLowerCase() === needle) ??
    rows.find((row) => row.industry.toLowerCase().includes(needle)) ??
    null
  )
}

function findReitRow(rows: ReitCapRateRow[], propertyType: string): ReitCapRateRow | null {
  const needle = propertyType.trim().toLowerCase()
  if (!needle) return null
  return (
    rows.find((row) => row.propertyType.toLowerCase() === needle) ??
    rows.find((row) => row.propertyType.toLowerCase().includes(needle)) ??
    null
  )
}

function dimValue(dims: MacroLookupDims, key: MacroKeyDef['dim']): string | undefined {
  if (key === 'country') return dims.country
  if (key === 'industry') return dims.industry
  if (key === 'property_type') return dims.property_type
  return undefined
}

export function lookupMacroValue(
  summary: MacroSummary,
  name: string,
  now: Date,
  quartersBack = 0,
  dims: MacroLookupDims = {},
): MacroLookupResult | null {
  const key = normalizeMacroName(name)
  const def = MACRO_KEYS[key]
  if (!def) return null

  if (def.temporal) {
    const result = lookupErpField(summary.erp, now, quartersBack, def.temporal)
    if (!result) return null
    return {
      name: key,
      value: result.value,
      unit: 'ratio',
      quarters_back: quartersBack,
      proxied: result.proxied,
      ...(result.message ? { message: result.message } : {}),
      source: 'damodaran',
    }
  }

  const dimKey = def.dim
  const dim = dimKey ? dimValue(dims, dimKey)?.trim() : undefined
  if (!dim) return null

  if (def.countryField) {
    const row = findCountryRow(summary.countryRisk.rows, dim)
    const value = row?.[def.countryField]
    if (row == null || value == null || typeof value !== 'number') return null
    return {
      name: key,
      value,
      unit: 'ratio',
      as_of: summary.countryRisk.asOfDate,
      source: 'damodaran',
    }
  }

  if (def.industryField) {
    const row = findIndustryRow(summary.industryBetas.rows, dim)
    const value = row?.[def.industryField]
    if (row == null || value == null || typeof value !== 'number') return null
    return {
      name: key,
      value,
      unit: 'ratio',
      source: 'damodaran',
    }
  }

  if (def.reitField) {
    const row = findReitRow(summary.reitCapRates.rows, dim)
    const value = row?.[def.reitField]
    if (row == null || value == null || typeof value !== 'number') return null
    return {
      name: key,
      value,
      unit: 'ratio',
      as_of: summary.reitCapRates.asOfDate,
      source: 'damodaran',
    }
  }

  return null
}

export function macroTablesForPython(summary: MacroSummary): {
  countryRisk: Record<string, unknown>[]
  industryBetas: Record<string, unknown>[]
  reitCapRates: Record<string, unknown>[]
} {
  return {
    countryRisk: summary.countryRisk.rows.map((row) => ({
      country: row.country,
      region: row.region,
      rating: row.rating,
      default_spread: row.defaultSpread,
      country_crp: row.countryRiskPremium,
      country_erp: row.totalEquityRiskPremium,
      cds_spread: row.cdsSpread,
    })),
    industryBetas: summary.industryBetas.rows.map((row) => ({
      industry: row.industry,
      num_firms: row.numFirms,
      de_ratio: row.deRatio,
      tax_rate: row.taxRate,
      beta: row.unleveredBeta,
      beta_adj_cash: row.unleveredBetaAdjCash,
      hi_lo_risk: row.hiLoRisk,
      std_dev_equity: row.stdDevEquity,
    })),
    reitCapRates: summary.reitCapRates.rows.map((row) => ({
      property_type: row.propertyType,
      num_firms: row.numFirms,
      cap_rate: row.capRate,
      roe: row.roe,
      ev_invested_capital: row.evInvestedCapital,
      cost_of_equity: row.costOfEquity,
      cost_of_capital: row.costOfCapital,
    })),
  }
}
