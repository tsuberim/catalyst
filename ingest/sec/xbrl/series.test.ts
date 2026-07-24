import assert from 'node:assert/strict'
import { buildQuarterlySeries } from './series.ts'
import type { FactSummary } from '../types.ts'

function fact(
  end: string,
  start: string,
  value: number,
  fp: string,
  form = '10-Q',
): FactSummary {
  return {
    taxonomy: 'us-gaap',
    concept: 'RevenueFromContractWithCustomerExcludingAssessedTax',
    unit: 'USD',
    end_date: end,
    start_date: start,
    value,
    form,
    fy: 2024,
    fp,
    filed: `${end}T00:00:00`,
    accession: '0000320193-24-000123',
  }
}

// Apple-like duplicates: single quarter vs YTD vs FY for the same concept
{
  const points = buildQuarterlySeries([
    fact('2024-06-29', '2023-10-01', 296.1e9, 'Q3'),
    fact('2024-06-29', '2024-03-31', 85.8e9, 'Q3'),
    fact('2024-09-28', '2023-10-01', 391.0e9, 'FY', '10-K'),
    fact('2024-03-30', '2023-10-01', 210.3e9, 'Q2'),
    fact('2024-03-30', '2023-12-31', 90.8e9, 'Q2'),
    fact('2024-12-28', '2024-09-29', 124.3e9, 'Q1'),
  ])

  assert.equal(points.length, 3, 'one point per calendar quarter, FY/YTD dropped')
  const byEnd = new Map(points.map((p) => [p.endDate, p.value]))
  assert.ok(Math.abs(byEnd.get('2024-03-30')! - 90.8e9) < 1)
  assert.ok(Math.abs(byEnd.get('2024-06-29')! - 85.8e9) < 1)
  assert.ok(Math.abs(byEnd.get('2024-12-28')! - 124.3e9) < 1)
  assert.equal(byEnd.has('2024-09-28'), false, 'annual FY fact excluded')
}

console.log('xbrl series quarterly filter: ok')
