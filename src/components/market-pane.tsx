import { TrendingDown, TrendingUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { MarketQuote, MarketRange } from '@/lib/types'
import { MARKET_RANGES } from '@/lib/types'
import { PaneEmptyState } from '@/components/pane-empty-state'
import { PaneLoading } from '@/components/pane-loading'
import { MarketPriceChart } from '@/components/market-price-chart'

type MarketPaneProps = {
  quote: MarketQuote | null
  loading?: boolean
  historyLoading?: boolean
  error?: string | null
  usingMock?: boolean
  range: MarketRange
  onRangeChange: (range: MarketRange) => void
}

function formatPrice(n: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n)
}

function formatCompact(n: number | null): string {
  if (n == null) return '—'
  return new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: 2,
  }).format(n)
}

function formatVolume(n: number): string {
  return new Intl.NumberFormat('en-US').format(n)
}

const RANGE_LABELS: Record<MarketRange, string> = {
  '1mo': '1M',
  '3mo': '3M',
  '6mo': '6M',
  '1y': '1Y',
}

export function MarketPane({
  quote,
  loading = false,
  historyLoading = false,
  error,
  usingMock = false,
  range,
  onRangeChange,
}: MarketPaneProps) {
  if (loading && !quote) {
    return <PaneLoading label="Loading market data…" />
  }

  if (!quote) {
    return (
      <PaneEmptyState
        title={error ?? 'No market data'}
        hint={error ? 'Yahoo Finance may be unavailable or ticker invalid.' : 'Select a company with a ticker symbol.'}
        compact
      />
    )
  }

  const positive = quote.change >= 0
  const ChangeIcon = positive ? TrendingUp : TrendingDown

  return (
    <section
      className="flex h-full min-h-0 min-w-0 flex-col overflow-auto outline-none"
      aria-label="Market quote"
    >
      {usingMock ? (
        <div className="border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 font-mono text-[10px] tracking-wide text-amber-300 uppercase">
          Mock data — sync a ticker for live quotes
        </div>
      ) : null}
      {error ? (
        <div className="border-b border-destructive/30 bg-destructive/10 px-3 py-1.5 font-mono text-[10px] text-destructive">
          {error}
        </div>
      ) : null}
      <div className="border-b border-border/30 px-3 py-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
              {quote.exchange ?? 'Market'}
              {quote.marketState ? ` · ${quote.marketState}` : ''}
            </p>
            <p className="mt-1 font-mono text-[28px] leading-none tabular-nums text-foreground">
              {formatPrice(quote.price, quote.currency)}
            </p>
          </div>
          <div className="text-right">
            <p
              className={cn(
                'flex items-center justify-end gap-1 font-mono text-[13px] tabular-nums',
                positive ? 'text-emerald-400' : 'text-rose-400',
              )}
            >
              <ChangeIcon className="size-3.5 shrink-0" aria-hidden />
              {positive ? '+' : ''}
              {quote.change.toFixed(2)} ({positive ? '+' : ''}
              {quote.changePercent.toFixed(2)}%)
            </p>
            <p className="mt-1 font-mono text-[10px] text-muted-foreground/80">
              {usingMock ? 'mock' : quote.cached ? 'cached' : 'live'}
              {' · '}
              {new Date(quote.fetchedAt).toLocaleTimeString()}
            </p>
          </div>
        </div>
      </div>

      {quote.history.length > 1 ? (
        <div className="border-b border-border/30 px-3 py-2">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase">Price history</p>
            <div
              className="flex gap-0.5 rounded border border-border/40 bg-background/50 p-0.5"
              role="tablist"
              aria-label="Chart period"
            >
              {MARKET_RANGES.map((r) => (
                <button
                  key={r}
                  type="button"
                  role="tab"
                  aria-selected={range === r}
                  onClick={() => onRangeChange(r)}
                  className={cn(
                    'rounded px-2 py-0.5 font-mono text-[10px] tabular-nums transition-colors',
                    range === r
                      ? 'bg-accent text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {RANGE_LABELS[r]}
                </button>
              ))}
            </div>
          </div>
          <MarketPriceChart
            points={quote.history}
            previousClose={quote.previousClose}
            currency={quote.currency}
            positive={positive}
            loading={historyLoading}
          />
        </div>
      ) : null}

      <dl className="grid grid-cols-2 gap-px bg-border/20 px-3 py-2 text-[11px]">
        <Stat label="Prev close" value={formatPrice(quote.previousClose, quote.currency)} />
        <Stat label="Open" value={formatPrice(quote.open, quote.currency)} />
        <Stat
          label="Day range"
          value={`${formatPrice(quote.dayLow, quote.currency)} – ${formatPrice(quote.dayHigh, quote.currency)}`}
        />
        <Stat label="Volume" value={formatVolume(quote.volume)} />
        <Stat label="Market cap" value={formatCompact(quote.marketCap)} />
        <Stat
          label="52w range"
          value={
            quote.fiftyTwoWeekLow != null && quote.fiftyTwoWeekHigh != null
              ? `${formatPrice(quote.fiftyTwoWeekLow, quote.currency)} – ${formatPrice(quote.fiftyTwoWeekHigh, quote.currency)}`
              : '—'
          }
        />
      </dl>
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-background/40 py-2">
      <dt className="font-mono text-[10px] tracking-wide text-muted-foreground uppercase">
        {label}
      </dt>
      <dd className="mt-0.5 font-mono tabular-nums text-foreground/90">{value}</dd>
    </div>
  )
}
