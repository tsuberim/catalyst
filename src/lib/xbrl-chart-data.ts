import type { Fact, ModelActual, ModelPrediction, XbrlContext, XbrlFact, XbrlPeriod } from '@/lib/types'

export function localName(qname: string): string {
  const i = qname.lastIndexOf(':')
  return i === -1 ? qname : qname.slice(i + 1)
}

/** True when a dimension key looks like an XBRL axis qname (local name ends with Axis). */
export function isXbrlAxisName(axis: string): boolean {
  return localName(axis).endsWith('Axis')
}

const FRIENDLY_CONCEPT_LABELS: Record<string, string> = {
  ImpliedPricePerShare: 'Implied price',
  NetIncomeLoss: 'Net income',
  RevenueFromContractWithCustomerExcludingAssessedTax: 'Revenue',
  Revenues: 'Revenue',
  OperatingIncomeLoss: 'Operating income',
  GrossProfit: 'Gross profit',
  EarningsPerShareBasic: 'EPS (basic)',
  EarningsPerShareDiluted: 'EPS (diluted)',
  FreeCashFlow: 'Free cash flow',
  NetCashProvidedByUsedInOperatingActivities: 'Operating cash flow',
}

/** Short human label for XBRL concept qnames (strips taxonomy prefix). */
export function friendlyConceptLabel(concept: string): string {
  const name = localName(concept)
  const mapped = FRIENDLY_CONCEPT_LABELS[name]
  if (mapped) return mapped
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(' ')
    .map((word) => {
      const lower = word.toLowerCase()
      if (lower === 'eps' || lower === 'ebitda' || lower === 'capex') return word.toUpperCase()
      return lower.charAt(0).toUpperCase() + lower.slice(1)
    })
    .join(' ')
}

export type PredictionConceptSummary = {
  concept: string
  localName: string
  label: string
  quarterCount: number
  unit: string | null
}

/** Model predictions meant for the forecast chart (Q+1 onward). */
export function isForwardPrediction(p: ModelPrediction): boolean {
  return p.quartersForward >= 1
}

/** Quarter offset label for prediction rows and chart axes. */
export function formatPredictionQuarterLabel(quartersForward: number): string {
  if (quartersForward < 0) return `Q${quartersForward}`
  if (quartersForward === 0) return 'NOW'
  return `Q+${quartersForward}`
}

/** Distinct concepts with quarter counts for prediction switchers. */
export function summarizePredictionConcepts(predictions: ModelPrediction[]): PredictionConceptSummary[] {
  const byConcept = new Map<
    string,
    { concept: string; quarters: Set<string>; unit: string | null }
  >()
  for (const p of predictions) {
    if (!p.quarterEnd || !isForwardPrediction(p)) continue
    const key = localName(p.concept)
    const entry = byConcept.get(key) ?? {
      concept: p.concept,
      quarters: new Set<string>(),
      unit: p.unit ?? null,
    }
    entry.quarters.add(p.quarterEnd)
    if (!entry.unit && p.unit) entry.unit = p.unit
    byConcept.set(key, entry)
  }
  const priority = (name: string) => (name === 'ImpliedPricePerShare' ? 0 : 1)
  return [...byConcept.entries()]
    .sort(([a], [b]) => priority(a) - priority(b) || a.localeCompare(b))
    .map(([local, entry]) => ({
      concept: entry.concept,
      localName: local,
      label: friendlyConceptLabel(entry.concept),
      quarterCount: entry.quarters.size,
      unit: entry.unit,
    }))
}

export function periodSortKey(period: XbrlPeriod): string | null {
  const key = period.kind === 'instant' ? period.instant : period.end
  return isParseableDate(key) ? key : null
}

export function formatPeriodLabel(period: XbrlPeriod): string {
  if (period.kind === 'instant') return period.instant
  const { start, end } = period
  return start === end ? end : `${start} → ${end}`
}

export function isParseableDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00`))
}

export type ChartPoint = { date: string; value: number }

export type ChartSeries = {
  id: string
  label: string
  points: ChartPoint[]
}

export type ChartValueMode = 'absolute' | 'percent'

/** Earliest chronological point in a series (after dedupe/sort). */
export function firstSeriesValue(points: ChartPoint[]): number | null {
  if (!points.length) return null
  return sortPoints(points)[0].value
}

/** Percent change vs series baseline: `(value - first) / abs(first) * 100`. */
export function percentChangeFromFirst(value: number, first: number): number {
  if (first === 0) return value === 0 ? 0 : NaN
  return ((value - first) / Math.abs(first)) * 100
}

export function displayValueForPoint(
  absolute: number,
  first: number | null,
  mode: ChartValueMode,
): number {
  if (mode === 'absolute' || first == null) return absolute
  return percentChangeFromFirst(absolute, first)
}

export type DimensionFilter =
  | { kind: 'all' }
  | { kind: 'unsegmented' }
  | { kind: 'members'; selections: Record<string, string> }

export type DimensionPair = {
  axis: string
  member: string
  label: string
}

export type AxisMemberOption = {
  axis: string
  axisLabel: string
  members: { member: string; label: string }[]
}

export function dimensionPairKey(axis: string, member: string): string {
  return `${localName(axis)}=${localName(member)}`
}

function membersMatch(a: string, b: string): boolean {
  return a === b || localName(a) === localName(b)
}

function axesMatch(a: string, b: string): boolean {
  return a === b || localName(a) === localName(b)
}

export type ChartableFactRow = {
  fact: XbrlFact
  date: string
  periodLabel: string
  value: number
  segment: XbrlContext['segment']
  dimensionLabel: string
}

function segmentLabel(segment: XbrlContext['segment']): string {
  if (!segment.length) return 'Unsegmented'
  return segment
    .map((s) =>
      s.kind === 'typed'
        ? `${localName(s.axis)}: ${s.typedValue ?? ''}`
        : `${localName(s.axis)}: ${localName(s.member)}`,
    )
    .join(' · ')
}

function segmentMemberValue(s: XbrlContext['segment'][number]): string {
  return s.kind === 'typed' ? (s.typedValue ?? 'typed') : s.member
}

function segmentHasMember(
  segment: XbrlContext['segment'],
  axis: string,
  member: string,
): boolean {
  const match = segment.find((s) => axesMatch(s.axis, axis))
  if (!match) return false
  const value = segmentMemberValue(match)
  return membersMatch(value, member)
}

function segmentMatchesSelections(
  segment: XbrlContext['segment'],
  selections: Record<string, string>,
): boolean {
  for (const [axis, member] of Object.entries(selections)) {
    if (!member) continue
    if (!segmentHasMember(segment, axis, member)) return false
  }
  return true
}

export function extractChartableFacts(
  facts: XbrlFact[],
  contextMap: Map<string, XbrlContext>,
): ChartableFactRow[] {
  const rows: ChartableFactRow[] = []
  for (const fact of facts) {
    if (fact.numericValue == null || !Number.isFinite(fact.numericValue)) continue
    const ctx = contextMap.get(fact.contextRef)
    if (!ctx) continue
    const date = periodSortKey(ctx.period)
    if (!date) continue
    rows.push({
      fact,
      date,
      periodLabel: formatPeriodLabel(ctx.period),
      value: fact.numericValue,
      segment: ctx.segment,
      dimensionLabel: segmentLabel(ctx.segment),
    })
  }
  return rows
}

export function collectDimensionPairs(rows: ChartableFactRow[]): DimensionPair[] {
  const seen = new Map<string, DimensionPair>()
  for (const row of rows) {
    for (const s of row.segment) {
      const member = segmentMemberValue(s)
      const key = dimensionPairKey(s.axis, member)
      if (seen.has(key)) continue
      seen.set(key, {
        axis: s.axis,
        member,
        label: `${localName(s.axis)}: ${localName(member)}`,
      })
    }
  }
  return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label))
}

export function collectAxisMembers(pairs: DimensionPair[]): AxisMemberOption[] {
  const byAxis = new Map<string, Map<string, { member: string; label: string }>>()
  for (const pair of pairs) {
    const members = byAxis.get(pair.axis) ?? new Map()
    if (!members.has(pair.member)) {
      members.set(pair.member, { member: pair.member, label: localName(pair.member) })
    }
    byAxis.set(pair.axis, members)
  }
  return [...byAxis.entries()]
    .sort(([a], [b]) => localName(a).localeCompare(localName(b)))
    .map(([axis, members]) => ({
      axis,
      axisLabel: localName(axis).replace(/Axis$/, ''),
      members: [...members.values()].sort((a, b) => a.label.localeCompare(b.label)),
    }))
}

export function hasActiveMemberSelections(filter: DimensionFilter): boolean {
  return filter.kind === 'members' && Object.values(filter.selections).some(Boolean)
}

export function hasUnsegmentedFacts(rows: ChartableFactRow[]): boolean {
  return rows.some((row) => row.segment.length === 0)
}

function sortPoints(points: ChartPoint[]): ChartPoint[] {
  return [...points].sort((a, b) => a.date.localeCompare(b.date))
}

/** Calendar fiscal period key from an ISO end date (year + quarter number). */
export function fiscalQuarterKey(iso: string): string {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(iso)
  if (!m) return iso
  const year = Number(m[1])
  const month = Number(m[2])
  if (!Number.isFinite(year) || month < 1 || month > 12) return iso
  return `${year}-Q${Math.ceil(month / 3)}`
}

function dedupeByDate(points: ChartPoint[]): ChartPoint[] {
  const byDate = new Map<string, number>()
  for (const p of points) byDate.set(p.date, p.value)
  return sortPoints([...byDate.entries()].map(([date, value]) => ({ date, value })))
}

/** One point per fiscal quarter — keeps the latest end date within each quarter. */
function dedupeByFiscalQuarter(points: ChartPoint[]): ChartPoint[] {
  const byQuarter = new Map<string, ChartPoint>()
  for (const p of sortPoints(points)) byQuarter.set(fiscalQuarterKey(p.date), p)
  return sortPoints([...byQuarter.values()])
}

export function buildChartSeries(rows: ChartableFactRow[], filter: DimensionFilter): ChartSeries[] {
  let filtered = rows
  if (filter.kind === 'unsegmented') {
    filtered = rows.filter((row) => row.segment.length === 0)
  } else if (filter.kind === 'members' && hasActiveMemberSelections(filter)) {
    filtered = rows.filter((row) => segmentMatchesSelections(row.segment, filter.selections))
  }

  if (!filtered.length) return []

  const byDimension = new Map<string, ChartPoint[]>()
  for (const row of filtered) {
    const list = byDimension.get(row.dimensionLabel) ?? []
    list.push({ date: row.date, value: row.value })
    byDimension.set(row.dimensionLabel, list)
  }

  return [...byDimension.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, points]) => ({
      id: label,
      label,
      points: dedupeByDate(points),
    }))
}

export function canRenderChart(rows: ChartableFactRow[]): boolean {
  if (!rows.length) return false
  const dates = new Set(rows.map((r) => r.date))
  if (dates.size >= 2) return true
  if (dates.size === 1 && rows.length >= 2) return true
  return false
}

export function extractLegacyChartSeries(facts: Fact[]): ChartSeries[] {
  const points: ChartPoint[] = []
  for (const fact of facts) {
    if (!fact.end_date || !isParseableDate(fact.end_date)) continue
    if (!Number.isFinite(fact.value)) continue
    points.push({ date: fact.end_date, value: fact.value })
  }
  if (points.length < 2) return []
  return [{ id: 'default', label: 'Value', points: dedupeByDate(points) }]
}

export type ChartablePredictionRow = {
  prediction: ModelPrediction
  date: string
  value: number
  dimensions: Record<string, string>
  dimensionLabel: string
}

function predictionDimensions(p: ModelPrediction): Record<string, string> {
  const dims = p.dimensions ?? {}
  return Object.fromEntries(Object.entries(dims).filter(([axis]) => isXbrlAxisName(axis)))
}

function dimensionsLabel(dims: Record<string, string>): string {
  if (!Object.keys(dims).length) return 'Unsegmented'
  return Object.entries(dims)
    .sort(([a], [b]) => localName(a).localeCompare(localName(b)))
    .map(([axis, member]) => `${localName(axis)}: ${localName(member)}`)
    .join(' · ')
}

export function dimensionHasMember(
  dims: Record<string, string>,
  axis: string,
  member: string,
): boolean {
  for (const [key, value] of Object.entries(dims)) {
    if (axesMatch(key, axis) && membersMatch(value, member)) return true
  }
  return false
}

export function dimensionsMatchSelections(
  dims: Record<string, string>,
  selections: Record<string, string>,
): boolean {
  for (const [axis, member] of Object.entries(selections)) {
    if (!member) continue
    if (!dimensionHasMember(dims, axis, member)) return false
  }
  return true
}

export function extractChartablePredictions(predictions: ModelPrediction[]): ChartablePredictionRow[] {
  const rows: ChartablePredictionRow[] = []
  for (const prediction of predictions) {
    if (!prediction.quarterEnd || !isForwardPrediction(prediction)) continue
    if (!Number.isFinite(prediction.value)) continue
    const dimensions = predictionDimensions(prediction)
    rows.push({
      prediction,
      date: prediction.quarterEnd,
      value: prediction.value,
      dimensions,
      dimensionLabel: dimensionsLabel(dimensions),
    })
  }
  return rows
}

export function collectPredictionDimensionPairs(rows: ChartablePredictionRow[]): DimensionPair[] {
  const seen = new Map<string, DimensionPair>()
  for (const row of rows) {
    for (const [axis, member] of Object.entries(row.dimensions)) {
      if (!isXbrlAxisName(axis)) continue
      const key = dimensionPairKey(axis, member)
      if (seen.has(key)) continue
      seen.set(key, {
        axis,
        member,
        label: `${localName(axis)}: ${localName(member)}`,
      })
    }
  }
  return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label))
}

export function hasUndimensionedPredictions(rows: ChartablePredictionRow[]): boolean {
  return rows.some((row) => !Object.keys(row.dimensions).length)
}

export function buildPredictionChartSeries(
  rows: ChartablePredictionRow[],
  filter: DimensionFilter,
): ChartSeries[] {
  let filtered = rows
  if (filter.kind === 'unsegmented') {
    filtered = rows.filter((row) => !Object.keys(row.dimensions).length)
  } else if (filter.kind === 'members' && hasActiveMemberSelections(filter)) {
    filtered = rows.filter((row) =>
      dimensionsMatchSelections(row.dimensions, filter.selections),
    )
  }

  if (!filtered.length) return []

  const bySeries = new Map<string, ChartPoint[]>()
  for (const row of filtered) {
    const concept = friendlyConceptLabel(row.prediction.concept)
    const label =
      filter.kind === 'all' && Object.keys(row.dimensions).length
        ? `${concept} · ${row.dimensionLabel}`
        : concept
    const list = bySeries.get(label) ?? []
    list.push({ date: row.date, value: row.value })
    bySeries.set(label, list)
  }

  return [...bySeries.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, points]) => ({
      id: label,
      label,
      points: dedupeByDate(points),
    }))
}

export function buildActualChartSeries(
  actuals: ModelActual[],
  conceptLocalName: string,
): ChartSeries | null {
  const points = actuals
    .filter((a) => localName(a.concept) === conceptLocalName)
    .map((a) => ({ date: a.quarterEnd, value: a.value }))
  if (!points.length) return null
  return {
    id: 'actual',
    label: 'Actual',
    points: dedupeByFiscalQuarter(dedupeByDate(points)),
  }
}

/** True when at least one predicted quarter has a matching fiscal-quarter actual. */
export function hasBacktestableActuals(
  actuals: ModelActual[],
  predictions: ModelPrediction[],
  conceptLocalName: string,
): boolean {
  const predictionQuarters = new Set(
    predictions
      .filter(
        (p) =>
          localName(p.concept) === conceptLocalName && p.quarterEnd && isForwardPrediction(p),
      )
      .map((p) => fiscalQuarterKey(p.quarterEnd!)),
  )
  if (!predictionQuarters.size) return false
  return actuals.some(
    (a) =>
      localName(a.concept) === conceptLocalName &&
      predictionQuarters.has(fiscalQuarterKey(a.quarterEnd)),
  )
}

/** Actuals aligned to main-series quarter dates for compare overlay. Empty when no matches. */
export function buildCompareChartSeries(
  actuals: ModelActual[],
  conceptLocalName: string,
  mainSeries: ChartSeries[],
): ChartSeries[] {
  const actualByQuarter = new Map<string, number>()
  for (const actual of actuals) {
    if (localName(actual.concept) !== conceptLocalName) continue
    const qKey = fiscalQuarterKey(actual.quarterEnd)
    if (!actualByQuarter.has(qKey)) actualByQuarter.set(qKey, actual.value)
  }

  const mainDates = [
    ...new Set(mainSeries.flatMap((s) => s.points.map((p) => p.date))),
  ].sort((a, b) => a.localeCompare(b))

  const actualPoints: ChartPoint[] = []
  for (const date of mainDates) {
    const value = actualByQuarter.get(fiscalQuarterKey(date))
    if (value != null) actualPoints.push({ date, value })
  }

  if (!actualPoints.length) return []

  return [
    {
      id: 'actual',
      label: 'Actual',
      points: actualPoints,
    },
  ]
}

export type ComparePair = { date: string; actual: number; predicted: number }

/** Matched actual/predicted pairs at shared quarter dates (compare overlay logic). */
export function collectComparePairs(
  mainSeries: ChartSeries[],
  compareSeries: ChartSeries[],
): ComparePair[] {
  const compare = compareSeries[0]
  if (!compare?.points.length) return []

  const predictedByDate = new Map<string, number>()
  for (const series of mainSeries) {
    for (const point of series.points) {
      if (!predictedByDate.has(point.date)) predictedByDate.set(point.date, point.value)
    }
  }

  const pairs: ComparePair[] = []
  for (const point of compare.points) {
    const predicted = predictedByDate.get(point.date)
    if (predicted != null) pairs.push({ date: point.date, actual: point.value, predicted })
  }
  return pairs
}

/** Sample covariance: Σ(xi - x̄)(yi - ȳ) / (n - 1). Requires equal-length arrays, n ≥ 2. */
export function sampleCovariance(actual: number[], predicted: number[]): number | null {
  if (actual.length !== predicted.length || actual.length < 2) return null
  const n = actual.length
  const meanActual = actual.reduce((sum, v) => sum + v, 0) / n
  const meanPredicted = predicted.reduce((sum, v) => sum + v, 0) / n
  let sum = 0
  for (let i = 0; i < n; i++) {
    sum += (actual[i] - meanActual) * (predicted[i] - meanPredicted)
  }
  return sum / (n - 1)
}

export function computeCompareCovariance(
  mainSeries: ChartSeries[],
  compareSeries: ChartSeries[],
): number | null {
  const pairs = collectComparePairs(mainSeries, compareSeries)
  if (pairs.length < 2) return null

  const predicted = pairs.map((p) => p.predicted)
  const meanPredicted = predicted.reduce((sum, v) => sum + v, 0) / predicted.length
  if (meanPredicted === 0) return null

  // Scale both series by mean predicted (main chart avg) so covariance is dimensionless.
  // Equivalent to sample covariance of (actual/mean, predicted/mean).
  const scale = 1 / meanPredicted
  return sampleCovariance(
    pairs.map((p) => p.actual * scale),
    pairs.map((p) => p.predicted * scale),
  )
}

/** Compact label for normalized (dimensionless) covariance. */
export function formatCovarianceCompact(n: number): string {
  if (!Number.isFinite(n)) return '—'
  const abs = Math.abs(n)
  if (abs === 0) return '0'

  if (abs >= 1e4 || abs < 1e-3) {
    const exp = Math.floor(Math.log10(abs))
    const mantissa = n / 10 ** exp
    return `${mantissa.toFixed(2)}e${exp}`
  }

  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 }).format(n)
}

export function niceTicks(min: number, max: number, target = 4): number[] {
  if (min === max) return [min]
  const range = max - min
  const rough = range / target
  const mag = 10 ** Math.floor(Math.log10(rough))
  const norm = rough / mag
  let step = mag
  if (norm <= 1.5) step = mag
  else if (norm <= 3) step = 2 * mag
  else if (norm <= 7) step = 5 * mag
  else step = 10 * mag

  const start = Math.ceil(min / step) * step
  const end = Math.floor(max / step) * step
  const ticks: number[] = []
  for (let v = start; v <= end + step * 0.001; v += step) ticks.push(v)
  if (ticks.length === 0) return [min, max]
  return ticks
}
