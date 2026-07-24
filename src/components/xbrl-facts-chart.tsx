import { useEffect, useMemo, useState } from 'react'
import { ChartFilterBar, SeriesChart } from '@/components/series-chart'
import { useChartValueMode } from '@/lib/chart-value-mode'
import {
  buildChartSeries,
  canRenderChart,
  collectAxisMembers,
  collectDimensionPairs,
  extractChartableFacts,
  extractLegacyChartSeries,
  hasUnsegmentedFacts,
  type DimensionFilter,
} from '@/lib/xbrl-chart-data'
import type { Fact, XbrlContext, XbrlFact, XbrlUnit } from '@/lib/types'

type XbrlFactsChartProps = {
  facts: XbrlFact[]
  contextMap: Map<string, XbrlContext>
  units: XbrlUnit[]
}

type LegacyFactsChartProps = {
  facts: Fact[]
}

export function XbrlFactsChart({ facts, contextMap, units }: XbrlFactsChartProps) {
  const chartable = useMemo(() => extractChartableFacts(facts, contextMap), [facts, contextMap])
  const dimensionPairs = useMemo(() => collectDimensionPairs(chartable), [chartable])
  const axisOptions = useMemo(() => collectAxisMembers(dimensionPairs), [dimensionPairs])
  const showUnsegmented = useMemo(() => hasUnsegmentedFacts(chartable), [chartable])

  const [filter, setFilter] = useState<DimensionFilter>({ kind: 'all' })
  const [valueMode, setValueMode] = useChartValueMode()

  useEffect(() => {
    setFilter({ kind: 'all' })
  }, [facts])

  const series = useMemo(() => buildChartSeries(chartable, filter), [chartable, filter])

  const unitLabel = useMemo(() => {
    const ref = facts.find((f) => f.unitRef)?.unitRef
    if (!ref) return ''
    return units.find((u) => u.id === ref)?.measure ?? ref
  }, [facts, units])

  if (!canRenderChart(chartable) || !series.length) return null

  const uniqueDates = new Set(chartable.map((r) => r.date))
  const mode = uniqueDates.size >= 2 ? 'line' : 'bar'
  const showValueMode = uniqueDates.size >= 2

  return (
    <div className="mb-2 overflow-hidden rounded-lg border border-border/25 bg-[var(--panel-b)]">
      <ChartFilterBar
        filter={filter}
        onFilterChange={setFilter}
        axisOptions={axisOptions}
        showUnsegmented={showUnsegmented}
        valueMode={valueMode}
        onValueModeChange={setValueMode}
        showValueMode={showValueMode}
      />
      <SeriesChart
        series={series}
        unitLabel={unitLabel}
        mode={mode}
        valueMode={valueMode}
        ariaLabel="XBRL facts chart"
      />
    </div>
  )
}

export function LegacyFactsChart({ facts }: LegacyFactsChartProps) {
  const series = useMemo(() => extractLegacyChartSeries(facts), [facts])
  const unitLabel = facts.find((f) => f.unit)?.unit ?? ''
  const [valueMode, setValueMode] = useChartValueMode()

  if (!series.length) return null

  return (
    <div className="mb-2 overflow-hidden rounded-lg border border-border/25 bg-[var(--panel-b)]">
      <ChartFilterBar
        filter={{ kind: 'all' }}
        onFilterChange={() => {}}
        axisOptions={[]}
        showUnsegmented={false}
        valueMode={valueMode}
        onValueModeChange={setValueMode}
        showValueMode
      />
      <SeriesChart series={series} unitLabel={unitLabel} mode="line" valueMode={valueMode} />
    </div>
  )
}
