export type ErpMethodology = {
  trailingAdjPayout: number
  trailingCashYield: number
  avgCfYield10y: number
  netCashYield: number
  normalizedEarnings: number
}

export type ErpHistoryRow = {
  asOfDate: string
  erp: number
  riskFree: number
}

export type ErpSnapshot = {
  asOfDate: string
  riskFreeRate: number
  adjustedRiskFreeRate: number
  defaultSpread: number
  impliedErp: ErpMethodology
  previousMonth?: ErpMethodology
  history?: ErpHistoryRow[]
  sourceUrl: string
  fetchedAt: string
}

export type CountryRiskRow = {
  country: string
  region: string
  rating: string
  defaultSpread: number
  countryRiskPremium: number
  totalEquityRiskPremium: number
  cdsSpread: number | null
}

export type CountryRiskDataset = {
  asOfDate: string
  rows: CountryRiskRow[]
  sourceUrl: string
  fetchedAt: string
}

export type IndustryBetaRow = {
  industry: string
  numFirms: number
  deRatio: number
  taxRate: number | null
  unleveredBeta: number
  cashToFirmValue: number | null
  unleveredBetaAdjCash: number | null
  hiLoRisk: number | null
  stdDevEquity: number | null
}

export type IndustryBetaDataset = {
  rows: IndustryBetaRow[]
  sourceUrl: string
  fetchedAt: string
}

export type ReitCapRateRow = {
  propertyType: string
  numFirms: number
  capRate: number
  roe: number | null
  evInvestedCapital: number | null
  costOfEquity: number | null
  costOfCapital: number | null
}

export type ReitCapRatesDataset = {
  asOfDate: string
  rows: ReitCapRateRow[]
  sourceUrl: string
  fetchedAt: string
}

export type MacroSummary = {
  erp: ErpSnapshot
  countryRisk: CountryRiskDataset
  industryBetas: IndustryBetaDataset
  reitCapRates: ReitCapRatesDataset
  cached: boolean
}
