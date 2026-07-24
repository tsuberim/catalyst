import assert from 'node:assert/strict'
import fs from 'node:fs'
import type { ErpSnapshot } from './types.ts'
import {
  erpSeriesToPythonDict,
  filterErpSeriesByNow,
  erpSnapshotToSeries,
  lookupErpValue,
} from './erp-lookup.ts'
import { mergeErpHistory, parseErpByMonthXlsx, parseHistImplXls } from './parse-erp-history.ts'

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
  adjustedRiskFreeRate: 4.45,
  defaultSpread: 0.5,
  impliedErp: methodology,
  previousMonth: { ...methodology, trailingAdjPayout: 4.1 },
  sourceUrl: 'https://example.com',
  fetchedAt: '2026-07-01T00:00:00Z',
}

const q3End = (year: number) => new Date(year, 8, 30, 12, 0, 0)

// Snapshot without history: future ERP excluded at Q3 2021
{
  const now = q3End(2021)
  const series = filterErpSeriesByNow(erpSnapshotToSeries(july2026Snapshot), now)
  assert.equal(series.length, 0, 'future ERP rows excluded at Q3 2021')
  assert.equal(lookupErpValue(july2026Snapshot, now, 0), null)
  assert.equal(erpSeriesToPythonDict(july2026Snapshot, now).length, 0)
}

// With historical rows: Q3 2021 resolves to Sep 2021 monthly ERP
{
  const withHistory: ErpSnapshot = {
    ...july2026Snapshot,
    history: [
      { asOfDate: '2021-07-01', erp: 0.0431, riskFree: 0.0147 },
      { asOfDate: '2021-08-01', erp: 0.0431, riskFree: 0.0123 },
      { asOfDate: '2021-09-01', erp: 0.0461, riskFree: 0.0131 },
    ],
  }
  const now = q3End(2021)
  const r0 = lookupErpValue(withHistory, now, 0)
  assert.ok(r0)
  assert.equal(r0!.proxied, false)
  assert.ok(Math.abs(r0!.value - 0.0461) < 1e-9)

  const injected = erpSeriesToPythonDict(withHistory, now)
  assert.ok(injected.length >= 3)
  assert.ok(injected.every((row) => String(row.as_of) <= '2021-09-30'))
}

// NOW Q3 2026: erp(0) uses July 2026 snapshot
{
  const now = q3End(2026)
  const r0 = lookupErpValue(july2026Snapshot, now, 0)
  assert.ok(r0)
  assert.equal(r0!.proxied, false)
  assert.equal(r0!.value, 0.0418)

  const injected = erpSeriesToPythonDict(july2026Snapshot, now)
  assert.equal(injected.length, 2)
  assert.ok(injected.every((row) => String(row.as_of) <= '2026-09-30'))
}

// NOW Q3 2026: erp(1) uses previous month (Q2 2026)
{
  const now = q3End(2026)
  const r1 = lookupErpValue(july2026Snapshot, now, 1)
  assert.ok(r1)
  assert.ok(Math.abs(r1!.value - 0.041) < 1e-9)
}

// Snapshot month-start dates are visible from that calendar day (not noon).
{
  const now = new Date('2026-06-01T00:00:00.000Z')
  const r0 = lookupErpValue(july2026Snapshot, now, 0)
  assert.ok(r0, 'June snapshot available on June 1 UTC midnight')
  assert.equal(r0!.proxied, false)
}

// Live Damodaran files (when cached locally from sync)
{
  const monthlyPath = '/tmp/damodaran-erp/ERPbymonth.xlsx'
  const annualPath = '/tmp/damodaran-erp/histimpl.xls'
  if (fs.existsSync(monthlyPath) && fs.existsSync(annualPath)) {
    const history = mergeErpHistory(
      parseErpByMonthXlsx(fs.readFileSync(monthlyPath)),
      parseHistImplXls(fs.readFileSync(annualPath)),
    )
    assert.ok(history.length > 200)
    assert.ok(history.some((row) => row.asOfDate.startsWith('1990-')))
    assert.ok(history.some((row) => row.asOfDate === '2021-09-01'))

    const snapshot: ErpSnapshot = { ...july2026Snapshot, history }
    const r0 = lookupErpValue(snapshot, q3End(2021), 0)
    assert.ok(r0)
    assert.ok(Math.abs(r0!.value - 0.0461) < 1e-9)
  }
}

console.log('erp-lookup temporal cutoff: ok')
