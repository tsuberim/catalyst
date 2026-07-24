import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatValue } from '@/lib/mock-data'
import {
  displayValueForPoint,
  firstSeriesValue,
  niceTicks,
  type AxisMemberOption,
  type ChartSeries,
  type ChartValueMode,
  type DimensionFilter,
} from '@/lib/xbrl-chart-data'

const CHART_HEIGHT = 168
const PAD = { top: 10, right: 12, bottom: 26, left: 56 }

export function signColors(value: number) {
  if (value < 0) {
    return {
      stroke: 'stroke-rose-400',
      fill: 'fill-rose-400',
      text: 'text-rose-400',
    }
  }
  return {
    stroke: 'stroke-emerald-400',
    fill: 'fill-emerald-400',
    text: 'text-emerald-400',
  }
}

function compareOverlayColors(compare: boolean) {
  if (compare) {
    return {
      stroke: 'stroke-emerald-400',
      fill: 'fill-emerald-400',
      text: 'text-emerald-400',
      legendBorder: 'border-emerald-400',
    }
  }
  return {
    stroke: 'stroke-sky-400',
    fill: 'fill-sky-400',
    text: 'text-sky-400',
    legendBorder: 'border-sky-400',
  }
}

function seriesColors(
  value: number,
  compare: boolean,
  hasCompareOverlay: boolean,
  fixedMainStyle: boolean,
) {
  if (fixedMainStyle || hasCompareOverlay) return compareOverlayColors(compare)
  return signColors(value)
}

function legendBorderClass(
  value: number,
  compare: boolean,
  hasCompareOverlay: boolean,
  fixedMainStyle: boolean,
): string {
  if (fixedMainStyle || hasCompareOverlay) return compareOverlayColors(compare).legendBorder
  if (compare) return value < 0 ? 'border-rose-400/70' : 'border-emerald-400/70'
  return value < 0 ? 'border-rose-400' : 'border-emerald-400'
}

function useCompareStyle(hasCompareOverlay: boolean, fixedMainStyle: boolean): boolean {
  return fixedMainStyle || hasCompareOverlay
}

export function formatAxisDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`)
  return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' })
}

export function formatTooltipDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatAxisValue(n: number): string {
  const abs = Math.abs(n)
  if (abs >= 1e12) return `${(n / 1e12).toFixed(1)}T`
  if (abs >= 1e9) return `${(n / 1e9).toFixed(1)}B`
  if (abs >= 1e6) return `${(n / 1e6).toFixed(1)}M`
  if (abs >= 1e3) return `${(n / 1e3).toFixed(1)}K`
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n)
}

function formatAxisPercent(n: number): string {
  return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format(n)}%`
}

function formatPercentValue(n: number): string {
  if (!Number.isFinite(n)) return '—'
  return formatAxisPercent(n)
}

function pickXLabels(dates: string[], maxLabels = 5): number[] {
  if (dates.length <= maxLabels) return dates.map((_, i) => i)
  const step = Math.floor((dates.length - 1) / (maxLabels - 1))
  const indices: number[] = []
  for (let i = 0; i < dates.length; i += step) indices.push(i)
  if (indices[indices.length - 1] !== dates.length - 1) indices.push(dates.length - 1)
  return indices
}

type DisplayPoint = { date: string; absolute: number; display: number }

type DisplaySeries = {
  id: string
  label: string
  points: DisplayPoint[]
  role: 'main' | 'compare'
}

function toDisplaySeries(
  series: ChartSeries[],
  role: 'main' | 'compare',
  valueMode: ChartValueMode,
): DisplaySeries[] {
  return series.map((s) => {
    const baseline = firstSeriesValue(s.points)
    return {
      ...s,
      role,
      points: s.points
        .map((p) => ({
          date: p.date,
          absolute: p.value,
          display: displayValueForPoint(p.value, baseline, valueMode),
        }))
        .filter((p) => Number.isFinite(p.display)),
    }
  })
}

export function FilterChip({
  active,
  onClick,
  children,
  title,
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
  title?: string
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        'rounded px-1.5 py-0.5 font-mono text-[9px] transition-colors',
        active
          ? 'bg-tape/15 text-tape ring-1 ring-tape/35'
          : 'text-muted-foreground hover:bg-accent/40 hover:text-foreground',
      )}
    >
      {children}
    </button>
  )
}

const axisSelectClass = cn(
  'h-5 max-w-[7rem] min-w-0 shrink-0 cursor-pointer appearance-none rounded bg-transparent py-0 pl-1 pr-4 font-mono text-[9px] leading-none outline-none transition-colors',
)

function AxisMemberSelect({
  axisOption,
  value,
  disabled,
  onChange,
}: {
  axisOption: AxisMemberOption
  value: string
  disabled: boolean
  onChange: (member: string) => void
}) {
  const active = Boolean(value)
  return (
    <span className="inline-flex items-center gap-1">
      <span className="font-mono text-[9px] tracking-wide text-muted-foreground">
        {axisOption.axisLabel}
      </span>
      <span className="relative inline-flex items-center">
        <select
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn(
            axisSelectClass,
            active
              ? 'text-tape ring-1 ring-tape/35'
              : 'text-muted-foreground hover:bg-accent/40 hover:text-foreground',
            disabled && 'cursor-not-allowed opacity-50',
          )}
          title={`${axisOption.axis} filter`}
        >
          <option value="">Any</option>
          {axisOption.members.map((m) => (
            <option key={m.member} value={m.member}>
              {m.label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-0.5 size-2.5 shrink-0 opacity-40"
          aria-hidden
        />
      </span>
    </span>
  )
}

export function ChartFilterBar({
  filter,
  onFilterChange,
  axisOptions,
  showUnsegmented,
  valueMode,
  onValueModeChange,
  showValueMode,
}: {
  filter: DimensionFilter
  onFilterChange: (filter: DimensionFilter) => void
  axisOptions: AxisMemberOption[]
  showUnsegmented: boolean
  valueMode: ChartValueMode
  onValueModeChange: (mode: ChartValueMode) => void
  showValueMode: boolean
}) {
  const selections = filter.kind === 'members' ? filter.selections : {}
  const customMode = filter.kind === 'members'

  const handleAxisChange = (axis: string, member: string) => {
    if (!member) {
      if (filter.kind !== 'members') return
      const next = { ...filter.selections, [axis]: '' }
      if (!Object.values(next).some(Boolean)) {
        onFilterChange({ kind: 'all' })
        return
      }
      onFilterChange({ kind: 'members', selections: next })
      return
    }

    const base = filter.kind === 'members' ? filter.selections : {}
    onFilterChange({ kind: 'members', selections: { ...base, [axis]: member } })
  }

  const showDimensions = axisOptions.length > 0 || showUnsegmented

  if (!showDimensions && !showValueMode) return null

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 pt-2 pb-1">
      {showDimensions ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="mr-0.5 font-mono text-[9px] tracking-wide text-muted-foreground uppercase">
            Dimension
          </span>
          <FilterChip
            active={filter.kind === 'all'}
            onClick={() => onFilterChange({ kind: 'all' })}
          >
            All
          </FilterChip>
          {showUnsegmented ? (
            <FilterChip
              active={filter.kind === 'unsegmented'}
              onClick={() => onFilterChange({ kind: 'unsegmented' })}
            >
              Unsegmented
            </FilterChip>
          ) : null}
          {axisOptions.map((axisOption) => (
            <AxisMemberSelect
              key={axisOption.axis}
              axisOption={axisOption}
              value={selections[axisOption.axis] ?? ''}
              disabled={filter.kind === 'unsegmented'}
              onChange={(member) => handleAxisChange(axisOption.axis, member)}
            />
          ))}
          {customMode ? (
            <span className="font-mono text-[8px] text-muted-foreground/60">custom</span>
          ) : null}
        </div>
      ) : null}
      {showValueMode ? (
        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 font-mono text-[9px] tracking-wide text-muted-foreground uppercase">
            Scale
          </span>
          <FilterChip
            active={valueMode === 'absolute'}
            onClick={() => onValueModeChange('absolute')}
          >
            Absolute
          </FilterChip>
          <FilterChip active={valueMode === 'percent'} onClick={() => onValueModeChange('percent')}>
            %
          </FilterChip>
        </div>
      ) : null}
    </div>
  )
}

export type SeriesChartProps = {
  series: ChartSeries[]
  compareSeries?: ChartSeries[]
  mode: 'line' | 'bar'
  valueMode?: ChartValueMode
  unitLabel?: string
  ariaLabel?: string
  formatXLabel?: (date: string) => string
  formatTooltipHeader?: (date: string) => string
  maxXLabels?: number
  className?: string
  /** Keep main series sky-blue dashed; compare emerald solid (predictions charts). */
  fixedMainStyle?: boolean
}

export function SeriesChart({
  series,
  compareSeries = [],
  mode,
  valueMode = 'absolute',
  unitLabel = '',
  ariaLabel = 'Time series chart',
  formatXLabel = formatAxisDate,
  formatTooltipHeader = formatTooltipDate,
  maxXLabels,
  className,
  fixedMainStyle = false,
}: SeriesChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(280)
  const [hoverDate, setHoverDate] = useState<string | null>(null)

  const displayMainSeries = useMemo(
    () => toDisplaySeries(series, 'main', valueMode),
    [series, valueMode],
  )
  const displayCompareSeries = useMemo(
    () => toDisplaySeries(compareSeries, 'compare', valueMode),
    [compareSeries, valueMode],
  )
  const displaySeries = useMemo(
    () => [...displayMainSeries, ...displayCompareSeries],
    [displayMainSeries, displayCompareSeries],
  )

  useEffect(() => {
    const node = containerRef.current
    if (!node) return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width
      if (w && w > 0) setWidth(w)
    })
    ro.observe(node)
    setWidth(node.clientWidth || 280)
    return () => ro.disconnect()
  }, [])

  const dates = useMemo(() => {
    const set = new Set<string>()
    for (const s of displayMainSeries) for (const p of s.points) set.add(p.date)
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [displayMainSeries])

  const layout = useMemo(() => {
    const plotW = Math.max(width - PAD.left - PAD.right, 1)
    const plotH = CHART_HEIGHT - PAD.top - PAD.bottom

    const mainValues = displayMainSeries.flatMap((s) => s.points.map((p) => p.display))
    const compareValues = displayCompareSeries.flatMap((s) =>
      s.points.filter((p) => dates.includes(p.date)).map((p) => p.display),
    )
    const allValues = [...mainValues, ...compareValues]

    if (!allValues.length || !dates.length) {
      return {
        plotW,
        plotH,
        yTicks: [] as number[],
        yMin: 0,
        yMax: 1,
        xLabelIndices: [] as number[],
        seriesSegments: [] as {
          id: string
          path: string
          value: number
          compare: boolean
        }[],
        seriesDots: [] as {
          id: string
          x: number
          y: number
          value: number
          compare: boolean
        }[],
        bars: [] as {
          x: number
          y: number
          w: number
          h: number
          seriesId: string
          date: string
          display: number
          absolute: number
          compare: boolean
        }[],
        xAt: (_: number) => PAD.left,
        yAt: (_: number) => PAD.top + plotH / 2,
        dateAtX: (_: string) => PAD.left,
      }
    }

    const dataMin = Math.min(...allValues, 0)
    const dataMax = Math.max(...allValues, 0)
    const pad = (dataMax - dataMin) * 0.08 || Math.abs(dataMax) * 0.05 || 1
    const yMin = dataMin - pad
    const yMax = dataMax + pad
    const yTicks = niceTicks(yMin, yMax)

    const xAtIndex = (i: number) =>
      dates.length === 1
        ? PAD.left + plotW / 2
        : PAD.left + (i / Math.max(dates.length - 1, 1)) * plotW

    const dateAtX = (date: string) => {
      const i = dates.indexOf(date)
      return i === -1 ? PAD.left : xAtIndex(i)
    }

    const yAt = (value: number) => PAD.top + plotH - ((value - yMin) / (yMax - yMin)) * plotH

    const seriesSegments: {
      id: string
      path: string
      value: number
      compare: boolean
    }[] = []
    const seriesDots: {
      id: string
      x: number
      y: number
      value: number
      compare: boolean
    }[] = []
    const bars: {
      x: number
      y: number
      w: number
      h: number
      seriesId: string
      date: string
      display: number
      absolute: number
      compare: boolean
    }[] = []

    if (mode === 'line') {
      displaySeries.forEach((s) => {
        const coords = s.points
          .map((p) => {
            const i = dates.indexOf(p.date)
            return i === -1
              ? null
              : {
                  x: xAtIndex(i),
                  y: yAt(p.display),
                  value: p.display,
                  dateIndex: i,
                }
          })
          .filter(
            (c): c is { x: number; y: number; value: number; dateIndex: number } => c != null,
          )
          .sort((a, b) => a.x - b.x)

        if (coords.length >= 2) {
          for (let i = 1; i < coords.length; i += 1) {
            const prev = coords[i - 1]
            const curr = coords[i]
            if (s.role === 'compare' && curr.dateIndex - prev.dateIndex > 1) continue
            seriesSegments.push({
              id: `${s.id}-${i}`,
              path: `M ${prev.x.toFixed(2)} ${prev.y.toFixed(2)} L ${curr.x.toFixed(2)} ${curr.y.toFixed(2)}`,
              value: curr.value,
              compare: s.role === 'compare',
            })
          }
        }

        if (s.role === 'compare') {
          for (const [i, c] of coords.entries()) {
            seriesDots.push({
              id: `${s.id}-${i}`,
              x: c.x,
              y: c.y,
              value: c.value,
              compare: true,
            })
          }
        } else if (coords.length === 1) {
          seriesDots.push({
            id: s.id,
            x: coords[0].x,
            y: coords[0].y,
            value: coords[0].value,
            compare: false,
          })
        }
      })
    } else {
      const groupW = plotW / Math.max(dates.length, 1)
      const barW = Math.min((groupW / Math.max(displaySeries.length, 1)) * 0.72, 28)
      dates.forEach((date, di) => {
        const groupCenter = xAtIndex(di)
        const groupStart = groupCenter - (barW * displaySeries.length) / 2
        displaySeries.forEach((s, si) => {
          const point = s.points.find((p) => p.date === date)
          if (!point) return
          const x = groupStart + si * barW + barW * 0.12
          const y = yAt(Math.max(point.display, 0))
          const baseY = yAt(0)
          const h = Math.abs(baseY - yAt(point.display))
          bars.push({
            x,
            y: Math.min(y, baseY),
            w: barW * 0.76,
            h: Math.max(h, 1),
            seriesId: s.id,
            date,
            display: point.display,
            absolute: point.absolute,
            compare: s.role === 'compare',
          })
        })
      })
    }

    return {
      plotW,
      plotH,
      yTicks,
      yMin,
      yMax,
      xLabelIndices: pickXLabels(dates, maxXLabels ?? (dates.length > 14 ? 4 : dates.length > 8 ? 5 : 6)),
      seriesSegments,
      seriesDots,
      bars,
      xAt: xAtIndex,
      yAt,
      dateAtX,
    }
  }, [dates, displayCompareSeries, displayMainSeries, displaySeries, maxXLabels, mode, width])

  const handlePointer = useCallback(
    (clientX: number) => {
      if (!dates.length || !containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const x = clientX - rect.left - PAD.left
      const ratio = Math.max(0, Math.min(1, x / layout.plotW))
      const index = dates.length === 1 ? 0 : Math.round(ratio * (dates.length - 1))
      setHoverDate(dates[index] ?? null)
    },
    [dates, layout.plotW],
  )

  const hoverPoints = hoverDate
    ? displaySeries
        .map((s) => {
          const point = s.points.find((p) => p.date === hoverDate)
          return point
            ? { series: s, display: point.display, absolute: point.absolute }
            : null
        })
        .filter(
          (p): p is { series: DisplaySeries; display: number; absolute: number } => p != null,
        )
    : []

  const hoverX = hoverDate ? layout.dateAtX(hoverDate) : null
  const formatYAxis = valueMode === 'percent' ? formatAxisPercent : formatAxisValue

  const hasMainPoints = displayMainSeries.some((s) => s.points.length > 0)
  const hasCompareOverlay = displayCompareSeries.some((s) => s.points.length > 0)
  const compareStyle = useCompareStyle(hasCompareOverlay, fixedMainStyle)
  if (!dates.length || !hasMainPoints) return null

  return (
    <div
      ref={containerRef}
      className={cn('relative w-full select-none', className)}
      onMouseMove={(e) => handlePointer(e.clientX)}
      onMouseLeave={() => setHoverDate(null)}
      role="img"
      aria-label={ariaLabel}
    >
      <svg width={width} height={CHART_HEIGHT} className="block overflow-visible">
        {layout.yTicks.map((tick) => {
          const y = layout.yAt(tick)
          return (
            <g key={tick}>
              <line
                x1={PAD.left}
                y1={y}
                x2={width - PAD.right}
                y2={y}
                className="stroke-border/40"
                strokeWidth={1}
                strokeDasharray="2 4"
              />
              <text
                x={PAD.left - 6}
                y={y}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-muted-foreground font-mono text-[9px] tabular-nums"
              >
                {formatYAxis(tick)}
              </text>
            </g>
          )
        })}

        {layout.xLabelIndices.map((i) => (
          <text
            key={`x-${i}`}
            x={layout.xAt(i)}
            y={CHART_HEIGHT - 6}
            textAnchor="middle"
            className="fill-muted-foreground font-mono text-[9px] tabular-nums"
          >
            {formatXLabel(dates[i])}
          </text>
        ))}

        {valueMode === 'percent' ? (
          <line
            x1={PAD.left}
            y1={layout.yAt(0)}
            x2={width - PAD.right}
            y2={layout.yAt(0)}
            className="stroke-tape/35"
            strokeWidth={1}
            strokeDasharray="4 3"
          />
        ) : null}

        {mode === 'line'
          ? layout.seriesSegments.map(({ id, path, value, compare }) => (
              <path
                key={id}
                d={path}
                fill="none"
                className={cn(
                  seriesColors(value, compare, hasCompareOverlay, fixedMainStyle).stroke,
                  compareStyle ? 'opacity-90' : compare ? 'opacity-75' : 'opacity-90',
                )}
                strokeWidth={1.75}
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeDasharray={compareStyle ? (compare ? undefined : '6 4') : compare ? '6 4' : undefined}
              />
            ))
          : layout.bars.map((bar, i) => (
              <rect
                key={`${bar.seriesId}-${bar.date}-${i}`}
                x={bar.x}
                y={bar.y}
                width={bar.w}
                height={bar.h}
                className={cn(
                  seriesColors(bar.display, bar.compare, hasCompareOverlay, fixedMainStyle).fill,
                  compareStyle
                    ? bar.compare
                      ? 'opacity-90'
                      : 'opacity-70'
                    : bar.compare
                      ? 'opacity-60'
                      : 'opacity-85',
                )}
                rx={1}
                strokeWidth={compareStyle && !bar.compare ? 1.5 : bar.compare ? 1.5 : 0}
                strokeDasharray={
                  compareStyle ? (bar.compare ? undefined : '4 3') : bar.compare ? '4 3' : undefined
                }
                stroke="currentColor"
              />
            ))}

        {mode === 'line'
          ? layout.seriesDots.map(({ id, x, y, value, compare }) => (
              <circle
                key={`dot-${id}`}
                cx={x}
                cy={y}
                r={3.5}
                className={cn(
                  'fill-background',
                  seriesColors(value, compare, hasCompareOverlay, fixedMainStyle).stroke,
                )}
                strokeWidth={2}
                strokeDasharray={
                  compareStyle ? (compare ? undefined : '2 2') : compare ? '2 2' : undefined
                }
              />
            ))
          : null}

        {hoverX != null ? (
          <line
            x1={hoverX}
            y1={PAD.top}
            x2={hoverX}
            y2={PAD.top + layout.plotH}
            className="stroke-tape/45"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
        ) : null}

        {mode === 'line' && hoverDate
          ? displaySeries.map((s) => {
              const point = s.points.find((p) => p.date === hoverDate)
              if (!point) return null
              const x = layout.dateAtX(hoverDate)
              const y = layout.yAt(point.display)
              const compare = s.role === 'compare'
              return (
                <circle
                  key={s.id}
                  cx={x}
                  cy={y}
                  r={3}
                  className={cn(
                    'fill-background',
                    seriesColors(point.display, compare, hasCompareOverlay, fixedMainStyle).stroke,
                  )}
                  strokeWidth={2}
                />
              )
            })
          : null}
      </svg>

      {hoverDate && hoverPoints.length ? (
        <div
          className="pointer-events-none absolute z-10 max-w-[220px] rounded border border-border/60 bg-popover/95 px-2 py-1 shadow-md backdrop-blur-sm"
          style={{
            left: Math.min(Math.max((hoverX ?? PAD.left) - 60, 4), width - 140),
            top: 4,
          }}
        >
          <p className="font-mono text-[9px] text-muted-foreground">
            {formatTooltipHeader(hoverDate)}
          </p>
          {hoverPoints.map(({ series: s, display, absolute }) => {
            const compare = s.role === 'compare'
            const colors = seriesColors(
              valueMode === 'percent' ? display : absolute,
              compare,
              hasCompareOverlay,
              fixedMainStyle,
            )
            return (
              <div key={s.id} className="truncate font-mono text-[11px] tabular-nums">
                {displaySeries.length > 1 ? (
                  <span className="text-muted-foreground">{s.label}: </span>
                ) : null}
                {valueMode === 'percent' ? (
                  <>
                    <span className={colors.text}>{formatPercentValue(display)}</span>
                    <span className="ml-1 text-[10px] text-muted-foreground">
                      ({formatValue(absolute)}
                      {unitLabel ? ` ${unitLabel}` : ''})
                    </span>
                  </>
                ) : (
                  <span className={colors.text}>
                    {formatValue(absolute)}
                    {unitLabel ? <span className="text-muted-foreground"> {unitLabel}</span> : null}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      ) : null}

      {displaySeries.length > 1 ? (
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 px-2 pb-2">
          {displaySeries.map((s) => {
            const sample = s.points[s.points.length - 1]?.absolute ?? 0
            const compare = s.role === 'compare'
            const dashed = compareStyle ? !compare : compare
            return (
              <span
                key={s.id}
                className="inline-flex items-center gap-1 font-mono text-[9px] text-muted-foreground"
              >
                <span
                  className={cn(
                    'inline-block h-0 w-3.5 border-t-2',
                    legendBorderClass(sample, compare, hasCompareOverlay, fixedMainStyle),
                    dashed ? 'border-dashed' : 'border-solid',
                  )}
                />
                <span className="max-w-[120px] truncate">{s.label}</span>
              </span>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
