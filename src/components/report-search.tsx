import { forwardRef, useImperativeHandle, useRef } from 'react'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'

export type ReportSearchHandle = {
  focus: () => void
}

type ReportSearchProps = {
  query: string
  onQueryChange: (query: string) => void
  matchCount: number
  activeIndex: number
  onPrev: () => void
  onNext: () => void
  onClear: () => void
  disabled?: boolean
}

export const ReportSearch = forwardRef<ReportSearchHandle, ReportSearchProps>(
  function ReportSearch(
    { query, onQueryChange, matchCount, activeIndex, onPrev, onNext, onClear, disabled },
    ref,
  ) {
    const inputRef = useRef<HTMLInputElement>(null)

    useImperativeHandle(ref, () => ({
      focus: () => {
        inputRef.current?.focus()
        inputRef.current?.select()
      },
    }))

    const hasQuery = query.trim().length > 0
    const counter =
      hasQuery && matchCount > 0
        ? `${activeIndex + 1}/${matchCount}`
        : hasQuery
          ? '0/0'
          : null

    return (
      <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-border/20 px-3">
        <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <input
          ref={inputRef}
          className="pane-input min-w-0 flex-1"
          value={query}
          disabled={disabled}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (e.shiftKey) onPrev()
              else onNext()
            }
            if (e.key === 'Escape') {
              e.preventDefault()
              onClear()
              inputRef.current?.blur()
            }
          }}
          placeholder="Search in document…"
          aria-label="Search in document"
        />
        {counter ? (
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
            {counter}
          </span>
        ) : null}
        <button
          type="button"
          className="pane-icon-btn"
          onClick={onPrev}
          disabled={disabled || !hasQuery || matchCount === 0}
          aria-label="Previous match"
        >
          <ChevronUp className="size-3.5" />
        </button>
        <button
          type="button"
          className="pane-icon-btn"
          onClick={onNext}
          disabled={disabled || !hasQuery || matchCount === 0}
          aria-label="Next match"
        >
          <ChevronDown className="size-3.5" />
        </button>
        {hasQuery ? (
          <button
            type="button"
            className="pane-icon-btn"
            onClick={onClear}
            aria-label="Clear search"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>
    )
  },
)
