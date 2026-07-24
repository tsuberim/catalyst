import { type RefObject } from 'react'
import { ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TickerSearch } from '@/components/ticker-search'
import { MOCK_TICKERS } from '@/lib/mock-data'
import type { TickerHit } from '@/lib/types'

type LandingViewProps = {
  query: string
  hits: TickerHit[]
  openHits: boolean
  busy: boolean
  searchLoading?: boolean
  inputRef?: RefObject<HTMLInputElement | null>
  onQueryChange: (value: string) => void
  onOpenChange: (open: boolean) => void
  onSelectHit: (hit: TickerHit) => void
  onSubmit: () => void
}

export function LandingView({
  query,
  hits,
  openHits,
  busy,
  searchLoading = false,
  inputRef,
  onQueryChange,
  onOpenChange,
  onSelectHit,
  onSubmit,
}: LandingViewProps) {
  return (
    <main className="relative flex min-h-0 flex-1 flex-col items-center justify-center px-5 py-12 sm:px-6 sm:py-16">
      <div className="relative z-10 w-full max-w-xl space-y-10">
        <div className="space-y-3 text-center">
          <p className="font-mono text-[11px] tracking-[0.18em] text-tape uppercase">
            Fundamental analysis IDE
          </p>
          <h1 className="font-sans text-[1.85rem] font-semibold leading-tight tracking-tight text-foreground sm:text-[2.1rem]">
            Search a ticker to open filings
          </h1>
          <p className="mx-auto max-w-md text-[14px] leading-relaxed text-muted-foreground">
            Browse SEC reports, read primary documents, and inspect XBRL fact trees — all local-first.
          </p>
        </div>

        <div className="mx-auto max-w-xl">
          <TickerSearch
            ref={inputRef}
            query={query}
            hits={hits}
            openHits={openHits}
            loading={searchLoading}
            onQueryChange={onQueryChange}
            onOpenChange={onOpenChange}
            onSelectHit={onSelectHit}
            onSubmit={onSubmit}
            inputClassName="text-[14px]"
          />
          <div className="mt-4 flex items-center justify-center">
            <Button
              type="button"
              size="sm"
              disabled={busy || !query.trim()}
              onClick={onSubmit}
              className="gap-1.5 rounded-lg px-4 font-mono text-[11px] tracking-wide uppercase"
            >
              Open ticker
              <ArrowRight className="size-3.5" />
            </Button>
          </div>
        </div>

        <div className="space-y-2.5">
          <p className="text-center font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
            Quick open
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {MOCK_TICKERS.slice(0, 6).map((hit) => (
              <button
                key={hit.cik}
                type="button"
                onClick={() => onSelectHit(hit)}
                className="pane-chip"
              >
                {hit.ticker}
              </button>
            ))}
          </div>
        </div>
      </div>
    </main>
  )
}
