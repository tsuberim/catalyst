import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FileText, Home, Search, SearchX } from 'lucide-react'
import { api } from '@/lib/api'
import { mockSearch, mockSearchAccessions } from '@/lib/mock-data'
import type { AccessionHit, TickerHit } from '@/lib/types'
import { cn } from '@/lib/utils'
import { PaneEmptyState } from '@/components/pane-empty-state'
import { PaneLoading } from '@/components/pane-loading'

type PaletteItem =
  | { type: 'ticker'; hit: TickerHit }
  | { type: 'accession'; hit: AccessionHit }

type CommandPaletteProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelectTicker: (hit: TickerHit) => void
  onSelectAccession: (hit: AccessionHit) => void
  inDetail?: boolean
  onFindInReport?: () => void
  onGoHome?: () => void
}

function itemKey(item: PaletteItem): string {
  return item.type === 'ticker' ? `ticker:${item.hit.cik}` : `accession:${item.hit.accession}`
}

function itemLabel(item: PaletteItem): string {
  if (item.type === 'ticker') {
    return `${item.hit.ticker} · ${item.hit.name}`
  }
  const ticker = item.hit.ticker ?? item.hit.cik
  return `${item.hit.filing_date} · ${item.hit.form} · ${ticker}`
}

export function CommandPalette({
  open,
  onOpenChange,
  onSelectTicker,
  onSelectAccession,
  inDetail = false,
  onFindInReport,
  onGoHome,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<PaletteItem[]>([])
  const [loading, setLoading] = useState(false)
  const [activeIdx, setActiveIdx] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const staticActions = useMemo(
    () =>
      !query.trim() && inDetail
        ? [
            onFindInReport
              ? { id: 'find-in-report', label: 'Find in report…', badge: 'find', icon: FileText, action: onFindInReport, kbd: '⌘F' }
              : null,
            onGoHome
              ? { id: 'go-home', label: 'Go home', badge: 'nav', icon: Home, action: onGoHome, kbd: '⌘⇧H' }
              : null,
          ].filter((row): row is NonNullable<typeof row> => row !== null)
        : [],
    [inDetail, onFindInReport, onGoHome, query],
  )
  const stateRef = useRef({ staticActions, items, activeIdx })
  stateRef.current = { staticActions, items, activeIdx }

  useEffect(() => {
    if (!open) return
    setQuery('')
    setItems([])
    setLoading(false)
    setActiveIdx(0)
  }, [open])

  useLayoutEffect(() => {
    if (!open) return
    inputRef.current?.focus()
  }, [open])

  useEffect(() => {
    const q = query.trim()
    if (q.length < 1) {
      setItems([])
      setLoading(false)
      setActiveIdx(0)
      return
    }
    setLoading(true)
    let cancelled = false
    const t = window.setTimeout(() => {
      void Promise.all([
        api<TickerHit[]>(`/api/tickers/search?q=${encodeURIComponent(q)}`).catch(() =>
          mockSearch(q),
        ),
        api<AccessionHit[]>(`/api/filings/search?q=${encodeURIComponent(q)}`).catch(() =>
          mockSearchAccessions(q),
        ),
      ])
        .then(([tickers, accessions]) => {
          if (cancelled) return
          const merged: PaletteItem[] = [
            ...tickers.map((hit) => ({ type: 'ticker' as const, hit })),
            ...accessions.map((hit) => ({ type: 'accession' as const, hit })),
          ]
          setItems(merged)
          setActiveIdx(0)
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 160)
    return () => {
      cancelled = true
      window.clearTimeout(t)
    }
  }, [query])

  useEffect(() => {
    const el = listRef.current?.children[activeIdx] as HTMLElement | undefined
    el?.scrollIntoView({ block: 'nearest' })
  }, [activeIdx, items])

  function select(item: PaletteItem) {
    onOpenChange(false)
    if (item.type === 'ticker') onSelectTicker(item.hit)
    else onSelectAccession(item.hit)
  }

  function activateAt(idx: number) {
    const { staticActions: actions, items: list } = stateRef.current
    const count = actions.length + list.length
    if (idx < 0 || idx >= count) return
    const action = actions[idx]
    if (action) {
      onOpenChange(false)
      action.action()
      return
    }
    const item = list[idx - actions.length]
    if (item) select(item)
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      const { staticActions: actions, items: list, activeIdx: idx } = stateRef.current
      const count = actions.length + list.length

      if (e.key === 'Escape') {
        e.preventDefault()
        onOpenChange(false)
        return
      }
      if (e.key === 'ArrowDown') {
        if (count === 0) return
        e.preventDefault()
        setActiveIdx((i) => (i + 1) % count)
        return
      }
      if (e.key === 'ArrowUp') {
        if (count === 0) return
        e.preventDefault()
        setActiveIdx((i) => (i - 1 + count) % count)
        return
      }
      if (e.key === 'Enter' || e.key === 'NumpadEnter') {
        if (count === 0) return
        e.preventDefault()
        activateAt(idx)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onOpenChange, onSelectAccession, onSelectTicker])

  if (!open) return null

  return (
    <div
      className="modal-overlay pt-[12vh]"
      onClick={() => onOpenChange(false)}
    >
      <div
        className="modal-panel max-w-lg"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
      >
        <div className="modal-header h-11">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            ref={inputRef}
            className="h-full w-full bg-transparent font-mono text-[13px] tracking-wide text-foreground outline-none placeholder:text-muted-foreground/60"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ticker, form, date, or name…"
            aria-label="Search anything"
            spellCheck={false}
            autoComplete="off"
          />
          <kbd className="pane-kbd hidden sm:inline">esc</kbd>
        </div>

        <ul
          ref={listRef}
          className="max-h-64 overflow-auto py-1"
          role="listbox"
          aria-activedescendant={
            staticActions[activeIdx]
              ? `command:${staticActions[activeIdx].id}`
              : items[activeIdx - staticActions.length]
                ? itemKey(items[activeIdx - staticActions.length])
                : undefined
          }
        >
          {staticActions.map((action, i) => {
            const Icon = action.icon
            return (
              <li
                key={action.id}
                id={`command:${action.id}`}
                role="option"
                aria-selected={activeIdx === i}
              >
                <button
                  type="button"
                  className={cn(
                    'pane-row-hover flex w-full items-center gap-2 px-3 py-2 text-left',
                    activeIdx === i && 'pane-row-selected',
                  )}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActiveIdx(i)}
                  onClick={() => {
                    onOpenChange(false)
                    action.action()
                  }}
                >
                  <span className="pane-badge shrink-0">{action.badge}</span>
                  <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-foreground/90">
                    {action.label}
                  </span>
                  {action.kbd ? (
                    <kbd className="pane-kbd hidden sm:inline">{action.kbd}</kbd>
                  ) : null}
                </button>
              </li>
            )
          })}
          {query.trim() && loading ? (
            <li>
              <PaneLoading label="Searching…" compact className="py-6" />
            </li>
          ) : null}
          {query.trim() && !loading && items.length === 0 ? (
            <li>
              <PaneEmptyState
                icon={SearchX}
                title="No matches"
                hint="Try a ticker, form type, or filing date."
                compact
                className="py-6"
              />
            </li>
          ) : null}
          {items.map((item, i) => {
            const idx = staticActions.length + i
            return (
            <li key={itemKey(item)} id={itemKey(item)} role="option" aria-selected={idx === activeIdx}>
              <button
                type="button"
                className={cn(
                  'pane-row-hover flex w-full items-center gap-2 px-3 py-2 text-left',
                  idx === activeIdx && 'pane-row-selected',
                )}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => select(item)}
              >
                <span
                  className={cn(
                    'pane-badge shrink-0',
                    item.type === 'accession' && 'pane-badge-cold',
                  )}
                >
                  {item.type}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-foreground/90">
                  {itemLabel(item)}
                </span>
              </button>
            </li>
            )
          })}
        </ul>

        <div className="modal-footer flex items-center gap-3">
          <span>↑↓ navigate</span>
          <span>↵ open</span>
          <span className="ml-auto">⌘P</span>
        </div>
      </div>
    </div>
  )
}
