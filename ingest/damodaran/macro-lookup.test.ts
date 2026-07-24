import assert from 'node:assert/strict'
import type { ErpSnapshot, MacroSummary } from './types.ts'
import { lookupErpField } from './erp-lookup.ts'
import {
  isMacroKey,
  listMacroKeyDocs,
  lookupMacroValue,
  macroTablesForPython,
  normalizeMacroName,
} from './macro-lookup.ts'

const methodology = {
  trailingAdjPayout: 4.18,
  trailingCashYield: 3.5,
  avgCfYield10y: 4.0,
  netCashYield: 3.8,
  normalizedEarnings: 4.2,
}

const july2026Snapshot: ErpSnapshot = {
  asOfDate: 'July 1, 2026',
  riskFreeRate: 4.45,
  adjustedRiskFreeRate: 4.2,
  defaultSpread: 0.25,
  impliedErp: methodology,
  previousMonth: { ...methodology, trailingAdjPayout: 4.1 },
  sourceUrl: 'https://example.com',
  fetchedAt: '2026-07-01T00:00:00Z',
  history: [
    { asOfDate: '2021-09-01', erp: 0.0461, riskFree: 0.0131 },
  ],
}

const mockSummary: MacroSummary = {
  erp: july2026Snapshot,
  countryRisk: {
    asOfDate: '2026-07-01',
    rows: [
      {
        country: 'United States',
        region: 'North America',
        rating: 'Aa1',
        defaultSpread: 0.002,
        countryRiskPremium: 0.002,
        totalEquityRiskPremium: 0.0442,
        cdsSpread: 0.0043,
      },
      {
        country: 'Brazil',
        region: 'Central and South America',
        rating: 'Ba1',
        defaultSpread: 0.02,
        countryRiskPremium: 0.031,
        totalEquityRiskPremium: 0.073,
        cdsSpread: null,
      },
    ],
    sourceUrl: 'https://example.com/country',
    fetchedAt: '2026-07-01T00:00:00Z',
  },
  industryBetas: {
    rows: [
      {
        industry: 'Software (System & Application)',
        numFirms: 309,
        deRatio: 1.28,
        taxRate: 5.58,
        unleveredBeta: 5.51,
        cashToFirmValue: 1.23,
        unleveredBetaAdjCash: 1.83,
        hiLoRisk: 1.25,
        stdDevEquity: 0.5741,
      },
    ],
    sourceUrl: 'https://example.com/betas',
    fetchedAt: '2026-07-01T00:00:00Z',
  },
  reitCapRates: {
    asOfDate: 'January 2026',
    rows: [
      {
        propertyType: 'R.E.I.T.',
        numFirms: 190,
        capRate: 3.2,
        roe: 5.04,
        evInvestedCapital: 1.43,
        costOfEquity: 6.81,
        costOfCapital: 5.32,
      },
    ],
    sourceUrl: 'https://example.com/reit',
    fetchedAt: '2026-07-01T00:00:00Z',
  },
  cached: true,
}

const q3End = (year: number) => new Date(year, 8, 30, 12, 0, 0)

// registry helpers
{
  assert.equal(normalizeMacroName('erp_adj_payout'), 'erp')
  assert.ok(isMacroKey('risk_free'))
  assert.ok(!isMacroKey('not_a_key'))
  assert.ok(listMacroKeyDocs().some((doc) => doc.name === 'country_erp' && doc.dim === 'country'))
}

// temporal macro lookup
{
  const now = q3End(2021)
  const erp = lookupMacroValue(mockSummary, 'erp', now, 0)
  assert.ok(erp)
  assert.ok(Math.abs(erp!.value - 0.0461) < 1e-9)

  const rf = lookupMacroValue(mockSummary, 'risk_free', now, 0)
  assert.ok(rf)
  assert.ok(Math.abs(rf!.value - 0.0131) < 1e-9)
}

// snapshot-only ERP fields at NOW
{
  const now = q3End(2026)
  const cashYield = lookupMacroValue(mockSummary, 'erp_cash_yield', now, 0)
  assert.ok(cashYield)
  assert.ok(Math.abs(cashYield!.value - 0.035) < 1e-9)

  const spread = lookupMacroValue(mockSummary, 'default_spread', now, 0)
  assert.ok(spread)
  assert.ok(Math.abs(spread!.value - 0.0025) < 1e-9)
}

// cross-sectional lookups
{
  const now = q3End(2026)
  const usErp = lookupMacroValue(mockSummary, 'country_erp', now, 0, { country: 'United States' })
  assert.ok(usErp)
  assert.ok(Math.abs(usErp!.value - 0.0442) < 1e-9)

  const beta = lookupMacroValue(mockSummary, 'beta', now, 0, {
    industry: 'Software (System & Application)',
  })
  assert.ok(beta)
  assert.equal(beta!.value, 5.51)

  const cap = lookupMacroValue(mockSummary, 'reit_cap_rate', now, 0, { property_type: 'R.E.I.T.' })
  assert.ok(cap)
  assert.equal(cap!.value, 3.2)
}

// missing dim returns null
{
  assert.equal(lookupMacroValue(mockSummary, 'country_erp', q3End(2026), 0), null)
  assert.equal(lookupMacroValue(mockSummary, 'beta', q3End(2026), 0), null)
}

// python table export shape
{
  const tables = macroTablesForPython(mockSummary)
  assert.equal(tables.countryRisk[0].country, 'United States')
  assert.equal(tables.industryBetas[0].beta, 5.51)
  assert.equal(tables.reitCapRates[0].cap_rate, 3.2)
}

// lookupErpField covers alternate temporal fields
{
  const now = q3End(2026)
  const field = lookupErpField(july2026Snapshot, now, 0, 'erp_normalized_earnings')
  assert.ok(field)
  assert.ok(Math.abs(field!.value - 0.042) < 1e-9)
}

console.log('macro-lookup: ok')
