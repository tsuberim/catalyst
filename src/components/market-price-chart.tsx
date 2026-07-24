import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import type { MarketHistoryPoint } from '@/lib/types'

const CHART_HEIGHT = 200
const PAD = { top: 12, right: 12, bottom: 28, left: 52 }

type MarketPriceChartProps = {
  points: MarketHistoryPoint[]
  previousClose: number
  currency: string
  positive: boolean
  loading?: boolean
}

function niceTicks(min: number, max: number, target = 4): number[] {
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

function formatAxisPrice(n: number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: n >= 100 ? 0 : 2,
    maximumFractionDigits: n >= 100 ? 0 : 2,
  }).format(n)
}

function formatAxisDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function formatTooltipDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`)
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

function pickXLabels(points: MarketHistoryPoint[], maxLabels = 5): number[] {
  if (points.length <= maxLabels) return points.map((_, i) => i)
  const step = Math.floor((points.length - 1) / (maxLabels - 1))
  const indices: number[] = []
  for (let i = 0; i < points.length; i += step) indices.push(i)
  if (indices[indices.length - 1] !== points.length - 1) indices.push(points.length - 1)
  return indices
}

export function MarketPriceChart({
  points,
  previousClose,
  currency,
  positive,
  loading = false,
}: MarketPriceChartProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(320)
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)

  useEffect(() => {
    const node = containerRef.current
    if (!node) return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width
      if (w && w > 0) setWidth(w)
    })
    ro.observe(node)
    setWidth(node.clientWidth || 320)
    return () => ro.disconnect()
  }, [])

  const layout = useMemo(() => {
    const plotW = Math.max(width - PAD.left - PAD.right, 1)
    const plotH = CHART_HEIGHT - PAD.top - PAD.bottom

    if (points.length < 2) {
      return {
        plotW,
        plotH,
        yTicks: [] as number[],
        yMin: 0,
        yMax: 1,
        linePath: '',
        areaPath: '',
        prevCloseY: plotH / 2,
        xLabelIndices: [] as number[],
      }
    }

    const closes = points.map((p) => p.close)
    const dataMin = Math.min(...closes, previousClose)
    const dataMax = Math.max(...closes, previousClose)
    const pad = (dataMax - dataMin) * 0.06 || dataMax * 0.02 || 1
    const yMin = dataMin - pad
    const yMax = dataMax + pad
    const yTicks = niceTicks(yMin, yMax)

    const xAt = (i: number) => PAD.left + (i / (points.length - 1)) * plotW
    const yAt = (price: number) => PAD.top + plotH - ((price - yMin) / (yMax - yMin)) * plotH

    const coords = points.map((p, i) => ({ x: xAt(i), y: yAt(p.close) }))
    const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(2)} ${c.y.toFixed(2)}`).join(' ')
    const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(2)} ${(PAD.top + plotH).toFixed(2)} L ${coords[0].x.toFixed(2)} ${(PAD.top + plotH).toFixed(2)} Z`

    return {
      plotW,
      plotH,
      yTicks,
      yMin,
      yMax,
      linePath,
      areaPath,
      prevCloseY: yAt(previousClose),
      xLabelIndices: pickXLabels(points),
      xAt,
      yAt,
    }
  }, [points, previousClose, width])

  const handlePointer = useCallback(
    (clientX: number) => {
      if (points.length < 2 || !containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const x = clientX - rect.left - PAD.left
      const ratio = Math.max(0, Math.min(1, x / layout.plotW))
      const index = Math.round(ratio * (points.length - 1))
      setHoverIndex(index)
    },
    [layout.plotW, points.length],
  )

  const hover = hoverIndex != null ? points[hoverIndex] : null
  const hoverX = hoverIndex != null && layout.xAt ? layout.xAt(hoverIndex) : null
  const hoverY = hover && layout.yAt ? layout.yAt(hover.close) : null

  const strokeClass = positive ? 'stroke-emerald-400' : 'stroke-rose-400'
  const fillId = positive ? 'market-area-up' : 'market-area-down'

  if (points.length < 2) {
    return (
      <div className="flex h-[200px] items-center justify-center font-mono text-[11px] text-muted-foreground">
        Not enough history
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className={cn('relative h-[200px] w-full select-none', loading && 'opacity-60')}
      onMouseMove={(e) => handlePointer(e.clientX)}
      onMouseLeave={() => setHoverIndex(null)}
      onTouchMove={(e) => {
        const touch = e.touches[0]
        if (touch) handlePointer(touch.clientX)
      }}
      onTouchEnd={() => setHoverIndex(null)}
      role="img"
      aria-label="Price history chart"
    >
      <svg width={width} height={CHART_HEIGHT} className="block overflow-visible">
        <defs>
          <linearGradient id="market-area-up" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgb(52 211 153)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="rgb(52 211 153)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="market-area-down" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgb(251 113 133)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="rgb(251 113 133)" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Horizontal grid + Y labels */}
        {layout.yTicks.map((tick) => {
          const y = layout.yAt!(tick)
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
                {formatAxisPrice(tick, currency)}
              </text>
            </g>
          )
        })}

        {/* Vertical grid at X labels */}
        {layout.xLabelIndices.map((i) => {
          const x = layout.xAt!(i)
          return (
            <line
              key={`v-${i}`}
              x1={x}
              y1={PAD.top}
              x2={x}
              y2={PAD.top + layout.plotH}
              className="stroke-border/20"
              strokeWidth={1}
            />
          )
        })}

        {/* Previous close reference */}
        <line
          x1={PAD.left}
          y1={layout.prevCloseY}
          x2={width - PAD.right}
          y2={layout.prevCloseY}
          className="stroke-tape/50"
          strokeWidth={1}
          strokeDasharray="4 3"
        />
        <text
          x={width - PAD.right}
          y={layout.prevCloseY - 4}
          textAnchor="end"
          className="fill-tape/70 font-mono text-[8px] uppercase tracking-wide"
        >
          prev
        </text>

        {/* Area + line */}
        <path d={layout.areaPath} fill={`url(#${fillId})`} />
        <path
          d={layout.linePath}
          fill="none"
          className={cn(strokeClass, 'drop-shadow-[0_0_6px_rgba(52,211,153,0.15)]')}
          strokeWidth={1.75}
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* X axis labels */}
        {layout.xLabelIndices.map((i) => (
          <text
            key={`x-${i}`}
            x={layout.xAt!(i)}
            y={CHART_HEIGHT - 6}
            textAnchor="middle"
            className="fill-muted-foreground font-mono text-[9px] tabular-nums"
          >
            {formatAxisDate(points[i].date)}
          </text>
        ))}

        {/* Crosshair */}
        {hoverX != null && hoverY != null ? (
          <>
            <line
              x1={hoverX}
              y1={PAD.top}
              x2={hoverX}
              y2={PAD.top + layout.plotH}
              className="stroke-cold/60"
              strokeWidth={1}
            />
            <circle
              cx={hoverX}
              cy={hoverY}
              r={3.5}
              className={cn('fill-background', strokeClass)}
              strokeWidth={2}
            />
          </>
        ) : null}
      </svg>

      {/* Tooltip */}
      {hover && hoverX != null ? (
        <div
          className="pointer-events-none absolute z-10 rounded border border-border/60 bg-popover/95 px-2 py-1 shadow-md backdrop-blur-sm"
          style={{
            left: Math.min(Math.max(hoverX - 56, 4), width - 116),
            top: 8,
          }}
        >
          <p className="font-mono text-[9px] text-muted-foreground">{formatTooltipDate(hover.date)}</p>
          <p className={cn('font-mono text-[12px] tabular-nums', positive ? 'text-emerald-400' : 'text-rose-400')}>
            {formatAxisPrice(hover.close, currency)}
          </p>
        </div>
      ) : null}

      {loading ? (
        <div className="absolute inset-0 flex items-center justify-center bg-background/30 backdrop-blur-[1px]">
          <span className="font-mono text-[10px] tracking-wide text-muted-foreground uppercase">Updating…</span>
        </div>
      ) : null}
    </div>
  )
}
