import { useEffect, useMemo, useState } from 'react'
import { useChartValueMode } from '@/lib/chart-value-mode'
import { cn } from '@/lib/utils'
import { ChartFilterBar, formatAxisDate, SeriesChart } from '@/components/series-chart'
import {
  buildCompareChartSeries,
  buildPredictionChartSeries,
  collectAxisMembers,
  collectPredictionDimensionPairs,
  computeCompareCovariance,
  dimensionsMatchSelections,
  extractChartablePredictions,
  formatCovarianceCompact,
  formatPredictionQuarterLabel,
  hasBacktestableActuals,
  hasUndimensionedPredictions,
  isForwardPrediction,
  isXbrlAxisName,
  localName,
  summarizePredictionConcepts,
  type DimensionFilter,
} from '@/lib/xbrl-chart-data'
import type { ModelActual, ModelPrediction } from '@/lib/types'

function dimensionKey(dims?: Record<string, string>): string {
  if (!dims || !Object.keys(dims).length) return ''
  return Object.entries(dims)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('|')
}

function predictionKey(p: ModelPrediction): string | null {
  if (!p.quarterEnd) return null
  return `${localName(p.concept)}|${p.quarterEnd}|${dimensionKey(p.dimensions)}`
}

/** Distinct forward quarters with chartable quarterEnd dates. */
export function countChartedPredictionPoints(predictions: ModelPrediction[]): number {
  const seen = new Set<string>()
  let count = 0
  for (const p of predictions) {
    if (!isForwardPrediction(p)) continue
    const key = predictionKey(p)
    if (!key || seen.has(key)) continue
    seen.add(key)
    count++
  }
  return count
}

/** Tab badge label — quarter count, not raw array length. */
export function predictionTabBadge(predictions: ModelPrediction[]): string | null {
  const quarterCount = countChartedPredictionPoints(predictions)
  if (!quarterCount) return null
  const conceptCount = summarizePredictionConcepts(predictions).length
  if (conceptCount <= 1) return `${quarterCount}Q`
  return `${conceptCount} · ${quarterCount}Q`
}

function matchesFilter(p: ModelPrediction, filter: DimensionFilter): boolean {
  const dims = p.dimensions ?? {}
  if (filter.kind === 'all') return true
  if (filter.kind === 'unsegmented') return !Object.keys(dims).length
  return dimensionsMatchSelections(dims, filter.selections)
}

function formatPredictionValue(n: number): string {
  const abs = Math.abs(n)
  if (abs >= 1e12) return `${(n / 1e12).toFixed(2)}T`
  if (abs >= 1e9) return `${(n / 1e9).toFixed(2)}B`
  if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`
  if (abs >= 1e3) return `${(n / 1e3).toFixed(2)}K`
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n)
}

type ModelPredictionsChartProps = {
  predictions: ModelPrediction[]
  actuals?: ModelActual[]
  className?: string
  selectedConcept?: string
  onSelectedConceptChange?: (concept: string) => void
}

export function ModelPredictionsChart({
  predictions,
  actuals = [],
  className,
  selectedConcept: selectedConceptProp,
  onSelectedConceptChange,
}: ModelPredictionsChartProps) {
  const concepts = useMemo(() => summarizePredictionConcepts(predictions), [predictions])
  const [internalConcept, setInternalConcept] = useState(
    () => selectedConceptProp ?? concepts[0]?.localName ?? '',
  )
  const selectedConcept = selectedConceptProp ?? internalConcept
  const setSelectedConcept = onSelectedConceptChange ?? setInternalConcept

  useEffect(() => {
    if (!concepts.length) {
      if (selectedConcept) setSelectedConcept('')
      return
    }
    if (!selectedConcept || !concepts.some((c) => c.localName === selectedConcept)) {
      setSelectedConcept(concepts[0].localName)
    }
  }, [concepts, selectedConcept, setSelectedConcept])

  const filteredPredictions = useMemo(
    () => predictions.filter((p) => localName(p.concept) === selectedConcept),
    [predictions, selectedConcept],
  )

  const chartable = useMemo(
    () => extractChartablePredictions(filteredPredictions),
    [filteredPredictions],
  )
  const dimensionPairs = useMemo(() => collectPredictionDimensionPairs(chartable), [chartable])
  const axisOptions = useMemo(() => collectAxisMembers(dimensionPairs), [dimensionPairs])
  const hasXbrlDimensions = axisOptions.length > 0
  const showUnsegmented = useMemo(
    () => hasXbrlDimensions && hasUndimensionedPredictions(chartable),
    [chartable, hasXbrlDimensions],
  )

  const [filter, setFilter] = useState<DimensionFilter>({ kind: 'all' })
  const [valueMode, setValueMode] = useChartValueMode()

  const canBacktest = useMemo(
    () => hasBacktestableActuals(actuals, filteredPredictions, selectedConcept),
    [actuals, filteredPredictions, selectedConcept],
  )

  useEffect(() => {
    setFilter({ kind: 'all' })
  }, [selectedConcept])

  useEffect(() => {
    setFilter((prev) => {
      if (prev.kind === 'all') return prev
      if (prev.kind === 'unsegmented') return showUnsegmented ? prev : { kind: 'all' }
      const nextSelections: Record<string, string> = {}
      let valid = false
      for (const axis of axisOptions) {
        const selected = prev.selections[axis.axis]
        if (!selected) continue
        const memberOk = axis.members.some(
          (m) => m.member === selected || localName(m.member) === localName(selected),
        )
        if (memberOk) {
          nextSelections[axis.axis] = selected
          valid = true
        }
      }
      return valid ? { kind: 'members', selections: nextSelections } : { kind: 'all' }
    })
  }, [predictions, axisOptions, showUnsegmented])

  const mainSeries = useMemo(
    () => buildPredictionChartSeries(chartable, filter),
    [chartable, filter],
  )
  const compareSeries = useMemo(() => {
    if (!canBacktest) return []
    return buildCompareChartSeries(actuals, selectedConcept, mainSeries)
  }, [actuals, canBacktest, mainSeries, selectedConcept])
  const backtestMatched = compareSeries[0]?.points.length ?? 0
  const compareCovariance = useMemo(
    () => computeCompareCovariance(mainSeries, compareSeries),
    [mainSeries, compareSeries],
  )
  const chartedCount = useMemo(
    () => countChartedPredictionPoints(filteredPredictions),
    [filteredPredictions],
  )
  const activeConcept = concepts.find((c) => c.localName === selectedConcept)

  const chartableRows = useMemo(
    () =>
      [...filteredPredictions]
        .filter((p) => p.quarterEnd && isForwardPrediction(p) && matchesFilter(p, filter))
        .sort((a, b) => a.quartersForward - b.quartersForward),
    [filteredPredictions, filter],
  )

  const quarterLabelByDate = useMemo(() => {
    const map = new Map<string, string>()
    for (const p of filteredPredictions) {
      if (!p.quarterEnd || !isForwardPrediction(p)) continue
      map.set(p.quarterEnd, formatPredictionQuarterLabel(p.quartersForward))
    }
    return map
  }, [filteredPredictions])

  const uniqueDates = new Set(chartable.map((r) => r.date))
  const mode = uniqueDates.size >= 2 ? 'line' : 'bar'
  const showValueMode = uniqueDates.size >= 2
  const showFilterBar = hasXbrlDimensions || showValueMode

  const formatXLabel = (date: string) => {
    const qLabel = quarterLabelByDate.get(date)
    if (qLabel) return qLabel
    return formatAxisDate(date)
  }

  const formatTooltipHeader = (date: string) => {
    const qLabel = quarterLabelByDate.get(date)
    return qLabel ? `${qLabel} · ${formatAxisDate(date)}` : formatAxisDate(date)
  }

  if (!predictions.length) {
    return (
      <div className="predictions-empty">
        <p className="predictions-empty-text">
          No predictions recorded. Call{' '}
          <code className="predictions-empty-code">prediction(concept, value, quarters_forward=…)</code>{' '}
          in your model.
        </p>
      </div>
    )
  }

  if (!countChartedPredictionPoints(predictions)) {
    return (
      <div className="predictions-empty">
        <p className="predictions-empty-text">Predictions need quarter end dates to chart.</p>
      </div>
    )
  }

  return (
    <div className={cn('predictions-pane', className)}>
      <header className="predictions-header">
        <span className="predictions-eyebrow">
          {canBacktest && compareSeries.length ? 'Backtest' : 'Forecast'}
        </span>
        <span className="predictions-meta">
          {canBacktest && compareSeries.length ? (
            <>
              {backtestMatched}/{chartedCount} quarters · actual vs predicted
              {' · '}
              Cov{' '}
              {compareCovariance != null ? formatCovarianceCompact(compareCovariance) : 'n/a'}
              {activeConcept?.unit ? (
                <>
                  {' · '}
                  <span className="predictions-meta-concept">{activeConcept.unit}</span>
                </>
              ) : null}
            </>
          ) : (
            <>
              {chartedCount} quarter{chartedCount === 1 ? '' : 's'}
              {activeConcept?.unit ? (
                <>
                  {' · '}
                  <span className="predictions-meta-concept">{activeConcept.unit}</span>
                </>
              ) : null}
            </>
          )}
        </span>
      </header>

      {concepts.length > 1 ? (
        <div className="predictions-concepts" role="tablist" aria-label="Prediction concepts">
          {concepts.map((c) => {
            const active = c.localName === selectedConcept
            return (
              <button
                key={c.localName}
                type="button"
                role="tab"
                aria-selected={active}
                title={c.localName}
                className={cn('predictions-concept-chip', active && 'predictions-concept-chip--active')}
                onClick={() => setSelectedConcept(c.localName)}
              >
                {c.label}
                <span className="prediction-q-badge">{c.quarterCount}Q</span>
              </button>
            )
          })}
        </div>
      ) : activeConcept ? (
        <div className="predictions-concepts predictions-concepts--single">
          <span className="predictions-concept-label">{activeConcept.label}</span>
          <span className="prediction-q-badge">{activeConcept.quarterCount}Q</span>
        </div>
      ) : null}

      <div className="predictions-chart-frame">
        <div className="predictions-chart-bar">
          <span className="predictions-chart-prompt">
            <span className="predictions-chart-prompt-caret">&gt;</span>
            {activeConcept?.label ?? 'Series'}
          </span>
          {showFilterBar && mainSeries.length ? (
            <ChartFilterBar
              filter={filter}
              onFilterChange={setFilter}
              axisOptions={axisOptions}
              showUnsegmented={showUnsegmented}
              valueMode={valueMode}
              onValueModeChange={setValueMode}
              showValueMode={showValueMode}
            />
          ) : null}
        </div>
        {mainSeries.length ? (
          <SeriesChart
            series={mainSeries}
            compareSeries={compareSeries}
            mode={mode}
            valueMode={valueMode}
            unitLabel={activeConcept?.unit ?? ''}
            maxXLabels={canBacktest && compareSeries.length ? 4 : undefined}
            ariaLabel={`${activeConcept?.label ?? 'Model'} forecast chart`}
            formatXLabel={formatXLabel}
            formatTooltipHeader={formatTooltipHeader}
            className="predictions-chart"
            fixedMainStyle
          />
        ) : (
          <p className="predictions-chart-empty">No series for this filter.</p>
        )}
      </div>

      {chartableRows.length ? (
        <div className="predictions-readout">
          <div className="predictions-readout-head">
            <span>Quarter</span>
            <span>End</span>
            <span className="predictions-readout-value">Value</span>
          </div>
          {chartableRows.map((p) => (
            <div
              key={`${p.concept}-${p.quarterEnd}-${p.quartersForward}-${dimensionKey(p.dimensions)}`}
              className="predictions-readout-row"
            >
              <span className="predictions-readout-q">
                {formatPredictionQuarterLabel(p.quartersForward)}
              </span>
              <span className="predictions-readout-date">{formatAxisDate(p.quarterEnd!)}</span>
              <span className="predictions-readout-value">
                <span className="tabular-nums text-foreground">{formatPredictionValue(p.value)}</span>
                {p.unit ? <span className="predictions-readout-unit">{p.unit}</span> : null}
                {p.dimensions &&
                Object.entries(p.dimensions).some(([k]) => isXbrlAxisName(k)) ? (
                  <span className="predictions-readout-dim">
                    {Object.entries(p.dimensions)
                      .filter(([k]) => isXbrlAxisName(k))
                      .map(([k, v]) => `${localName(k)}:${localName(v)}`)
                      .join(' · ')}
                  </span>
                ) : null}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
