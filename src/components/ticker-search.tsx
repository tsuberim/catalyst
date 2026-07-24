import { forwardRef, useRef, useImperativeHandle } from 'react'
import { Search, SearchX } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { TickerHit } from '@/lib/types'
import { PaneEmptyState } from '@/components/pane-empty-state'
import { PaneLoading } from '@/components/pane-loading'

type TickerSearchProps = {
  query: string
  hits: TickerHit[]
  openHits: boolean
  loading?: boolean
  onQueryChange: (value: string) => void
  onOpenChange: (open: boolean) => void
  onSelectHit: (hit: TickerHit) => void
  onSubmit: () => void
  className?: string
  inputClassName?: string
  showShortcut?: boolean
  placeholder?: string
  autoFocus?: boolean
}

export const TickerSearch = forwardRef<HTMLInputElement, TickerSearchProps>(
  function TickerSearch(
    {
      query,
      hits,
      openHits,
      loading = false,
      onQueryChange,
      onOpenChange,
      onSelectHit,
      onSubmit,
      className,
      inputClassName,
      showShortcut = true,
      placeholder = 'Ticker, CIK, or name',
      autoFocus,
    },
    ref,
  ) {
    const innerRef = useRef<HTMLInputElement>(null)
    useImperativeHandle(ref, () => innerRef.current!)

    return (
      <div className={cn('relative w-full', className)}>
        <div className="search-shell flex h-9 items-center gap-2 px-3">
          <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="font-mono text-[12px] text-tape/70 select-none">/</span>
          <input
            ref={innerRef}
            className={cn(
              'h-full w-full bg-transparent font-mono text-[13px] tracking-wide text-foreground outline-none placeholder:text-muted-foreground/60',
              inputClassName,
            )}
            value={query}
            autoFocus={autoFocus}
            onChange={(e) => {
              onQueryChange(e.target.value)
              onOpenChange(true)
            }}
            onFocus={() => onOpenChange(true)}
            onBlur={() => {
              window.setTimeout(() => onOpenChange(false), 120)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim()) {
                onOpenChange(false)
                onSubmit()
              }
              if (e.key === 'Escape') {
                onOpenChange(false)
                innerRef.current?.blur()
              }
              if (e.key === 'ArrowDown' && hits[0]) {
                e.preventDefault()
                onSelectHit(hits[0])
              }
            }}
            placeholder={placeholder}
            aria-label="Search tickers"
            spellCheck={false}
            autoComplete="off"
          />
          {showShortcut ? (
            <kbd className="pane-kbd hidden sm:inline">⌘K</kbd>
          ) : null}
        </div>

        {openHits && query.trim() ? (
          <ul
            className="absolute top-[calc(100%+6px)] left-0 z-40 max-h-56 w-full overflow-auto rounded-lg bg-popover py-1 shadow-popover"
            role="listbox"
          >
            {loading ? (
              <li>
                <PaneLoading label="Searching…" compact className="py-5" />
              </li>
            ) : hits.length ? (
              hits.map((hit) => (
                <li key={hit.cik}>
                  <button
                    type="button"
                    className="pane-row-hover flex w-full items-baseline gap-2 px-3 py-2 text-left"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onSelectHit(hit)}
                  >
                    <span className="w-12 shrink-0 font-mono text-[12px] font-medium text-tape">
                      {hit.ticker}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[13px] text-foreground/90">
                      {hit.name}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                      {hit.cik}
                    </span>
                  </button>
                </li>
              ))
            ) : (
              <li>
                <PaneEmptyState
                  icon={SearchX}
                  title="No tickers found"
                  hint="Try a symbol, CIK, or company name."
                  compact
                  className="py-5"
                />
              </li>
            )}
          </ul>
        ) : null}
      </div>
    )
  },
)
