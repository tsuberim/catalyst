import { forwardRef, useImperativeHandle, useRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { Filing, MacroSummary, MarketQuote, MarketRange, TimelineItem } from '@/lib/types'
import type { LeftPaneTab } from '@/lib/url-state'
import { EventsPane, type EventsPaneHandle } from '@/components/events-pane'
import { FilingsPane, type FilingsPaneHandle } from '@/components/filings-pane'
import { MacroPane } from '@/components/macro-pane'
import { MarketPane } from '@/components/market-pane'

export type LeftSidebarPaneHandle = FilingsPaneHandle

type LeftSidebarPaneProps = {
  tab: LeftPaneTab
  onTabChange: (tab: LeftPaneTab) => void
  filings: Filing[]
  events: TimelineItem[]
  market: MarketQuote | null
  marketLoading?: boolean
  marketHistoryLoading?: boolean
  marketRange?: MarketRange
  onMarketRangeChange?: (range: MarketRange) => void
  marketError?: string | null
  macro: MacroSummary | null
  macroLoading?: boolean
  macroError?: string | null
  usingMock?: boolean
  activeTranscriptId: number | null
  activeNewsId: number | null
  onSelectTranscript: (id: number) => void
  onSelectNews: (id: number) => void
  activeAccession: string | null
  onSelectFiling: (accession: string) => void
  selectedForms: Set<string>
  onSelectedFormsChange: (forms: Set<string>) => void
  filedYear: string
  onFiledYearChange: (year: string) => void
  reportYear: string
  onReportYearChange: (year: string) => void
  loading?: boolean
  tabsDisabled?: boolean
}

export const LeftSidebarPane = forwardRef<LeftSidebarPaneHandle, LeftSidebarPaneProps>(
  function LeftSidebarPane(
    {
      tab,
      onTabChange,
      filings,
      events,
      market,
      marketLoading = false,
      marketHistoryLoading = false,
      marketRange = '1mo',
      onMarketRangeChange = () => {},
      marketError,
      macro,
      macroLoading = false,
      macroError,
      usingMock = false,
      activeTranscriptId,
      activeNewsId,
      onSelectTranscript,
      onSelectNews,
      activeAccession,
      onSelectFiling,
      selectedForms,
      onSelectedFormsChange,
      filedYear,
      onFiledYearChange,
      reportYear,
      onReportYearChange,
      loading = false,
      tabsDisabled = false,
    },
    ref,
  ) {
    const sectionRef = useRef<HTMLElement>(null)
    const filingsRef = useRef<FilingsPaneHandle>(null)
    const eventsRef = useRef<EventsPaneHandle>(null)

    useImperativeHandle(ref, () => ({
      focusPanel: () => {
        if (tab === 'filings') filingsRef.current?.focusPanel()
        else if (tab === 'news') eventsRef.current?.focusPanel()
        else sectionRef.current?.focus({ preventScroll: true })
      },
      getVisibleAccessions: () => {
        if (tab === 'filings') return filingsRef.current?.getVisibleAccessions() ?? []
        return eventsRef.current?.getVisibleAccessions() ?? []
      },
    }))

    const meta =
      tab === 'filings'
        ? `${filings.length} filings`
        : tab === 'news'
          ? `${events.length} items`
          : tab === 'market'
            ? market
              ? formatMarketMeta(market)
              : 'market'
            : macro
              ? formatMacroMeta(macro)
              : 'macro'

    return (
      <section
        ref={sectionRef}
        tabIndex={-1}
        data-pane="left-sidebar"
        className="panel-a flex h-full min-h-0 min-w-0 flex-col outline-none focus-visible:ring-1 focus-visible:ring-tape/30"
        aria-label="Filings, news, market, and macro sidebar"
      >
        <div className="pane-strip flex min-h-9 !h-auto min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 py-1">
          <div className="flex min-w-0 flex-1 basis-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <TabButton
              active={tab === 'filings'}
              disabled={tabsDisabled}
              onClick={() => onTabChange('filings')}
            >
              Filings
            </TabButton>
            <TabButton
              active={tab === 'news'}
              disabled={tabsDisabled}
              onClick={() => onTabChange('news')}
            >
              News
            </TabButton>
            <TabButton
              active={tab === 'market'}
              disabled={tabsDisabled}
              onClick={() => onTabChange('market')}
            >
              Market
            </TabButton>
            <TabButton
              active={tab === 'macro'}
              disabled={tabsDisabled}
              onClick={() => onTabChange('macro')}
            >
              Macro
            </TabButton>
          </div>
          <span className="ml-auto min-w-0 shrink truncate font-mono text-[11px] text-muted-foreground/80">
            {meta}
          </span>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {tab === 'filings' ? (
            <FilingsPane
              ref={filingsRef}
              embedded
              filings={filings}
              activeAccession={activeAccession}
              onSelect={onSelectFiling}
              selectedForms={selectedForms}
              onSelectedFormsChange={onSelectedFormsChange}
              filedYear={filedYear}
              onFiledYearChange={onFiledYearChange}
              reportYear={reportYear}
              onReportYearChange={onReportYearChange}
              loading={loading}
            />
          ) : tab === 'news' ? (
            <EventsPane
              ref={eventsRef}
              events={events}
              activeTranscriptId={activeTranscriptId}
              activeNewsId={activeNewsId}
              onSelectTranscript={onSelectTranscript}
              onSelectNews={onSelectNews}
              loading={loading}
            />
          ) : tab === 'market' ? (
            <MarketPane
              quote={market}
              loading={marketLoading}
              historyLoading={marketHistoryLoading}
              error={marketError}
              usingMock={usingMock}
              range={marketRange}
              onRangeChange={onMarketRangeChange}
            />
          ) : (
            <MacroPane
              summary={macro}
              loading={macroLoading}
              error={macroError}
              usingMock={usingMock}
            />
          )}
        </div>
      </section>
    )
  },
)

function formatMarketMeta(quote: MarketQuote): string {
  const sign = quote.change >= 0 ? '+' : ''
  return `${quote.price.toFixed(2)} ${sign}${quote.changePercent.toFixed(2)}%`
}

function formatMacroMeta(macro: MacroSummary): string {
  return `${macro.erp.impliedErp.trailingAdjPayout.toFixed(2)}% ERP`
}

function TabButton({
  active,
  disabled = false,
  onClick,
  children,
}: {
  active: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className={cn(
        'pane-tab shrink-0 whitespace-nowrap !px-1',
        active && 'pane-tab-active',
        disabled && 'pointer-events-none opacity-40',
      )}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
