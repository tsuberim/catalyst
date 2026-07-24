import assert from 'node:assert/strict'
import {
  enrichPredictions,
  extractActualsForCompare,
  extractActualsFromSnapshot,
  lookupXbrlValue,
  snapshotToPythonDict,
  addQuarters,
  type XbrlSnapshot,
} from './model-sandbox.ts'
import { buildActualChartSeries, buildCompareChartSeries, buildPredictionChartSeries, computeCompareCovariance, fiscalQuarterKey, formatCovarianceCompact, hasBacktestableActuals, extractChartablePredictions, formatPredictionQuarterLabel, isForwardPrediction, sampleCovariance } from './xbrl-chart-data.ts'
import type { XbrlSeriesResponse } from './types.ts'

const response: XbrlSeriesResponse = {
  ticker: 'AAPL',
  cik: '0000320193',
  query: 'Revenues',
  resolved: { taxonomy: 'us-gaap', concept: 'Revenues' },
  series: {
    taxonomy: 'us-gaap',
    concept: 'Revenues',
    unit: 'USD',
    points: [
      {
        endDate: '2020-09-30',
        year: 2020,
        quarter: 3,
        value: 100,
        unit: 'USD',
        taxonomy: 'us-gaap',
        concept: 'Revenues',
        form: '10-Q',
        filed: '2020-11-01',
      },
      {
        endDate: '2022-09-30',
        year: 2022,
        quarter: 3,
        value: 200,
        unit: 'USD',
        taxonomy: 'us-gaap',
        concept: 'Revenues',
        form: '10-Q',
        filed: '2022-11-01',
      },
    ],
  },
}

const snapshot: XbrlSnapshot = new Map([['revenues', response]])
const nowQ32021 = new Date(2021, 8, 30, 12, 0, 0)

// xbrl at NOW Q3 2021 must not return 2022 fact
{
  const value = lookupXbrlValue(snapshot, 'Revenues', nowQ32021, 0)
  assert.equal(value, 100)
}

// injected JSON excludes future facts
{
  const dict = snapshotToPythonDict(snapshot, nowQ32021)
  const rows = dict['us-gaap:Revenues'] as Array<{ end_date: string }>
  assert.equal(rows.length, 1)
  assert.equal(rows[0].end_date, '2020-09-30')
}

// historical actuals extraction respects NOW cutoff
{
  const actuals = extractActualsFromSnapshot(snapshot, ['Revenues'], nowQ32021)
  assert.equal(actuals.length, 1)
  assert.equal(actuals[0].value, 100)
  assert.equal(actuals[0].quarterEnd, '2020-09-30')
}

// compare overlay reads full series — filed actuals after scrubbed NOW still match
{
  const predictions = enrichPredictions(
    [{ concept: 'Revenues', quartersForward: 4, value: 220 }],
    nowQ32021,
  )
  const actuals = extractActualsForCompare(snapshot, predictions)
  assert.equal(actuals.length, 1)
  assert.equal(actuals[0].value, 200)
  assert.equal(actuals[0].quarterEnd, '2022-09-30')
}

// forward quarters_forward maps to future quarter ends
{
  const now = new Date(2022, 8, 30, 12, 0, 0)
  const enriched = enrichPredictions(
    [
      { concept: 'Revenues', quartersForward: 1, value: 110 },
      { concept: 'Revenues', quartersForward: 2, value: 120 },
    ],
    now,
  )
  assert.equal(enriched.length, 2)
  assert.ok(enriched[0].quarterEnd! < enriched[1].quarterEnd!)
}

// compare chart uses prediction quarter dates; actuals only where quarters match
{
  const actuals = [
    { concept: 'Revenues', quarterEnd: '2021-09-30', value: 150 },
    { concept: 'Revenues', quarterEnd: '2022-09-30', value: 200 },
  ]
  const predictions = [
    { concept: 'Revenues', quartersForward: 4, quarterEnd: '2021-09-30', value: 180 },
    { concept: 'Revenues', quartersForward: 8, quarterEnd: '2022-09-30', value: 210 },
    { concept: 'Revenues', quartersForward: 12, quarterEnd: '2023-09-30', value: 240 },
  ]
  assert.equal(hasBacktestableActuals(actuals, predictions, 'Revenues'), true)

  const predicted = [
    {
      id: 'rev',
      label: 'Revenue',
      points: [
        { date: '2021-09-30', value: 180 },
        { date: '2022-09-30', value: 210 },
        { date: '2023-09-30', value: 240 },
      ],
    },
  ]
  const compare = buildCompareChartSeries(actuals, 'Revenues', predicted)
  assert.equal(compare.length, 1)
  assert.equal(compare[0].label, 'Actual')
  assert.equal(compare[0].points.length, 2)
  assert.equal(compare[0].points[0].date, '2021-09-30')
  assert.equal(compare[0].points[0].value, 150)
  assert.equal(compare[0].points[1].date, '2022-09-30')
  assert.equal(compare[0].points[1].value, 200)
  assert.equal(predicted[0].points.length, 3)
}

// no actual overlay when prediction quarters have no matching history
{
  const actuals = [{ concept: 'Revenues', quarterEnd: '2020-09-30', value: 100 }]
  const predictions = [
    { concept: 'Revenues', quartersForward: 8, quarterEnd: '2022-09-30', value: 220 },
  ]
  assert.equal(hasBacktestableActuals(actuals, predictions, 'Revenues'), false)

  const compare = buildCompareChartSeries(actuals, 'Revenues', [
    { id: 'rev', label: 'Revenue', points: [{ date: '2022-09-30', value: 220 }] },
  ])
  assert.equal(compare.length, 0)
}

// fiscal quarter match tolerates different quarter-end day within same quarter
{
  const actuals = [{ concept: 'Revenues', quarterEnd: '2022-09-24', value: 195 }]
  const compare = buildCompareChartSeries(actuals, 'Revenues', [
    { id: 'rev', label: 'Revenue', points: [{ date: '2022-09-30', value: 220 }] },
  ])
  assert.equal(compare.length, 1)
  assert.equal(compare[0].points[0].date, '2022-09-30')
  assert.equal(compare[0].points[0].value, 195)
}

// sample covariance over paired actual/predicted arrays
{
  assert.equal(sampleCovariance([150, 200], [180, 210]), 750)
  assert.equal(sampleCovariance([150], [180]), null)
  assert.equal(sampleCovariance([150, 200], [180]), null)
}

// compare covariance uses matched quarter pairs from chart series
{
  const predicted = [
    {
      id: 'rev',
      label: 'Revenue',
      points: [
        { date: '2021-09-30', value: 180 },
        { date: '2022-09-30', value: 210 },
        { date: '2023-09-30', value: 240 },
      ],
    },
  ]
  const actuals = [
    { concept: 'Revenues', quarterEnd: '2021-09-30', value: 150 },
    { concept: 'Revenues', quarterEnd: '2022-09-30', value: 200 },
  ]
  const compare = buildCompareChartSeries(actuals, 'Revenues', predicted)
  const cov = computeCompareCovariance(predicted, compare)!
  assert.ok(Math.abs(cov - 750 / 195 ** 2) < 1e-12)
  assert.equal(formatCovarianceCompact(cov), '0.02')
  assert.equal(computeCompareCovariance(predicted, []), null)
}

// normalized compare covariance is scale-invariant (revenue in billions)
{
  const scale = 1e9
  const predicted = [
    {
      id: 'rev',
      label: 'Revenue',
      points: [
        { date: '2021-09-30', value: 180 * scale },
        { date: '2022-09-30', value: 210 * scale },
      ],
    },
  ]
  const actuals = [
    { concept: 'Revenues', quarterEnd: '2021-09-30', value: 150 * scale },
    { concept: 'Revenues', quarterEnd: '2022-09-30', value: 200 * scale },
  ]
  const compare = buildCompareChartSeries(actuals, 'Revenues', predicted)
  const cov = computeCompareCovariance(predicted, compare)!
  assert.ok(Math.abs(cov - 750 / 195 ** 2) < 1e-12)
  assert.equal(formatCovarianceCompact(cov), '0.02')
}

// covariance compact formatting (dimensionless normalized values)
{
  assert.equal(formatCovarianceCompact(750 / 195 ** 2), '0.02')
  assert.equal(formatCovarianceCompact(0.012), '0.012')
  assert.equal(formatCovarianceCompact(1.23e-4), '1.23e-4')
  assert.equal(formatCovarianceCompact(Number.NaN), '—')
}

// buildActualChartSeries still returns full history for other uses
{
  const actual = buildActualChartSeries(
    [{ concept: 'Revenues', quarterEnd: '2020-09-30', value: 100 }],
    'Revenues',
  )
  assert.ok(actual)
  assert.equal(actual.points.length, 1)
}

// forward-only charting drops backtest quarters (q <= 0)
{
  const predictions = [
    { concept: 'Revenues', quartersForward: -2, quarterEnd: '2023-12-31', value: 90 },
    { concept: 'Revenues', quartersForward: 0, quarterEnd: '2024-06-30', value: 95 },
    { concept: 'Revenues', quartersForward: 1, quarterEnd: '2024-09-30', value: 100 },
    { concept: 'Revenues', quartersForward: 2, quarterEnd: '2024-12-31', value: 110 },
  ]
  const chartable = extractChartablePredictions(predictions)
  assert.equal(chartable.length, 2)
  assert.equal(chartable[0].prediction.quartersForward, 1)
  assert.equal(chartable[1].prediction.quartersForward, 2)
  assert.equal(hasBacktestableActuals([], predictions, 'Revenues'), false)
}

// quarter labels distinguish offsets — never lump q <= 0 as NOW
{
  assert.equal(formatPredictionQuarterLabel(-2), 'Q-2')
  assert.equal(formatPredictionQuarterLabel(0), 'NOW')
  assert.equal(formatPredictionQuarterLabel(1), 'Q+1')
  assert.equal(formatPredictionQuarterLabel(3), 'Q+3')
  assert.equal(isForwardPrediction({ concept: 'Revenues', quartersForward: 0, value: 1 }), false)
  assert.equal(isForwardPrediction({ concept: 'Revenues', quartersForward: 1, value: 1 }), true)
}

// stepping NOW back keeps matched fiscal quarters — none disappear from the overlay
{
  const applePoints = [
    {
      endDate: '2024-03-30',
      year: 2024,
      quarter: 1,
      value: 90.8e9,
      unit: 'USD',
      taxonomy: 'us-gaap',
      concept: 'RevenueFromContractWithCustomerExcludingAssessedTax',
      form: '10-Q',
      filed: '2024-05-01',
    },
    {
      endDate: '2024-06-29',
      year: 2024,
      quarter: 2,
      value: 85.8e9,
      unit: 'USD',
      taxonomy: 'us-gaap',
      concept: 'RevenueFromContractWithCustomerExcludingAssessedTax',
      form: '10-Q',
      filed: '2024-08-01',
    },
    {
      endDate: '2024-09-28',
      year: 2024,
      quarter: 3,
      value: 94.9e9,
      unit: 'USD',
      taxonomy: 'us-gaap',
      concept: 'RevenueFromContractWithCustomerExcludingAssessedTax',
      form: '10-Q',
      filed: '2024-11-01',
    },
    {
      endDate: '2024-12-28',
      year: 2024,
      quarter: 4,
      value: 124.3e9,
      unit: 'USD',
      taxonomy: 'us-gaap',
      concept: 'RevenueFromContractWithCustomerExcludingAssessedTax',
      form: '10-Q',
      filed: '2025-01-31',
    },
    {
      endDate: '2025-03-29',
      year: 2025,
      quarter: 1,
      value: 95.4e9,
      unit: 'USD',
      taxonomy: 'us-gaap',
      concept: 'RevenueFromContractWithCustomerExcludingAssessedTax',
      form: '10-Q',
      filed: '2025-05-01',
    },
    {
      endDate: '2025-06-28',
      year: 2025,
      quarter: 2,
      value: 85.8e9,
      unit: 'USD',
      taxonomy: 'us-gaap',
      concept: 'RevenueFromContractWithCustomerExcludingAssessedTax',
      form: '10-Q',
      filed: '2025-08-01',
    },
  ]
  const appleResponse: XbrlSeriesResponse = {
    ticker: 'AAPL',
    cik: '0000320193',
    query: 'RevenueFromContractWithCustomerExcludingAssessedTax',
    resolved: { taxonomy: 'us-gaap', concept: 'RevenueFromContractWithCustomerExcludingAssessedTax' },
    series: {
      taxonomy: 'us-gaap',
      concept: 'RevenueFromContractWithCustomerExcludingAssessedTax',
      unit: 'USD',
      points: applePoints,
    },
  }
  const appleSnapshot: XbrlSnapshot = new Map([
    ['revenuefromcontractwithcustomerexcludingassessedtax', appleResponse],
  ])
  const concept = 'RevenueFromContractWithCustomerExcludingAssessedTax'

  function matchedFiscalQuarters(now: Date): Set<string> {
    const rawPreds = Array.from({ length: 8 }, (_, i) => ({
      concept,
      quartersForward: i + 1,
      value: 100e9,
      unit: 'USD',
    }))
    const predictions = enrichPredictions(rawPreds, now)
    const actuals = extractActualsForCompare(appleSnapshot, predictions)
    const chartable = extractChartablePredictions(predictions)
    const mainSeries = buildPredictionChartSeries(chartable, { kind: 'all' })
    const compare = buildCompareChartSeries(actuals, concept, mainSeries)
    return new Set((compare[0]?.points ?? []).map((p) => fiscalQuarterKey(p.date)))
  }

  const nowT = new Date(2024, 8, 30, 12, 0, 0)
  const nowPrev = addQuarters(nowT, -1)
  const atNow = matchedFiscalQuarters(nowT)
  const atPrev = matchedFiscalQuarters(nowPrev)

  assert.ok(atNow.size >= 2, 'expected multiple backtest matches at NOW')
  for (const q of atNow) {
    assert.ok(atPrev.has(q), `stepping NOW back must not drop fiscal quarter match ${q}`)
  }
  assert.ok(atPrev.size >= atNow.size, 'stepping NOW back may add Q+1 matches but never drop')
}

console.log('model-sandbox temporal cutoff: ok')
