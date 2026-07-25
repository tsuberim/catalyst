import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '@/lib/api'
import {
  MOCK_FILINGS,
  MOCK_TICKERS,
  loadStoredFormFilters,
  mockCompanyFor,
  mockEvents,
  mockFacts,
  mockMacroSummary,
  mockMarketQuote,
  mockSearch,
  mockXbrlForFiling,
  sortFilingsNewestFirst,
} from '@/lib/mock-data'
import type { AccessionHit, Company, Concept, Fact, Filing, MacroSummary, MarketQuote, MarketRange, NewsResponse, TickerHit, TimelineItem, TranscriptResponse, XbrlFilingResponse } from '@/lib/types'
import {
  type AppUrlState,
  parseAppUrl,
  pushAppUrl,
  replaceAppUrl,
  type LeftPaneTab,
  type ReportDocView,
  type SidebarTab,
} from '@/lib/url-state'
import { preloadPyodide } from '@/lib/pyodide-runner'
import { useAppShortcuts } from '@/lib/use-app-shortcuts'
import { CompanyInfoPane, type CompanyInfoPaneHandle } from '@/components/company-info-pane'
import { CommandPalette } from '@/components/command-palette'
import { LandingView } from '@/components/landing-view'
import { LeftSidebarPane, type LeftSidebarPaneHandle } from '@/components/left-sidebar-pane'
import { ReportPane, type ReportPaneHandle } from '@/components/report-pane'
import { ShortcutsHelp } from '@/components/shortcuts-help'
import { ResizablePanels } from '@/components/resizable-panels'
import { RightSidebarPane, type RightSidebarPaneHandle } from '@/components/right-sidebar-pane'

type LoadCompanyOptions = {
  accession?: string | null
  file?: string | null
  linkedConcept?: { taxonomy: string; concept: string } | null
  tab?: SidebarTab
  left?: LeftPaneTab
  companyCollapsed?: boolean
  xbrlCollapsed?: boolean
  focus?: boolean
  docView?: ReportDocView
}

function initialFormFilters(): Set<string> {
  const url = parseAppUrl()
  if (url.forms?.length) return new Set(url.forms)
  return loadStoredFormFilters()
}

export default function App() {
  const initialUrl = useMemo(() => parseAppUrl(), [])
  const [query, setQuery] = useState(() => initialUrl.q ?? '')
  const [hits, setHits] = useState<TickerHit[]>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [openHits, setOpenHits] = useState(false)
  const [company, setCompany] = useState<Company | null>(null)
  const [filings, setFilings] = useState<Filing[]>([])
  const [events, setEvents] = useState<TimelineItem[]>([])
  const [marketQuote, setMarketQuote] = useState<MarketQuote | null>(null)
  const [marketLoading, setMarketLoading] = useState(false)
  const [marketHistoryLoading, setMarketHistoryLoading] = useState(false)
  const [marketRange, setMarketRange] = useState<MarketRange>('1mo')
  const [marketError, setMarketError] = useState<string | null>(null)
  const [macroSummary, setMacroSummary] = useState<MacroSummary | null>(null)
  const [macroLoading, setMacroLoading] = useState(false)
  const [macroError, setMacroError] = useState<string | null>(null)
  const [conceptQuery, setConceptQuery] = useState(() => initialUrl.xbrlQ ?? '')
  const [debouncedConceptQuery, setDebouncedConceptQuery] = useState(() => initialUrl.xbrlQ ?? '')
  const [fileQuery, setFileQuery] = useState(() => initialUrl.fileQ ?? '')
  const [xbrlData, setXbrlData] = useState<XbrlFilingResponse | null>(null)
  const [xbrlLoading, setXbrlLoading] = useState(false)
  const [status, setStatus] = useState('Ready')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [usingMock, setUsingMock] = useState(true)
  const [activeFiling, setActiveFiling] = useState<string | null>(null)
  const [activeDocumentFile, setActiveDocumentFile] = useState<string | null>(null)
  const [activeTranscriptId, setActiveTranscriptId] = useState<number | null>(null)
  const [transcriptView, setTranscriptView] = useState<TranscriptResponse | null>(null)
  const [transcriptLoading, setTranscriptLoading] = useState(false)
  const [transcriptError, setTranscriptError] = useState<string | null>(null)
  const [activeNewsId, setActiveNewsId] = useState<number | null>(null)
  const [newsView, setNewsView] = useState<NewsResponse | null>(null)
  const [newsLoading, setNewsLoading] = useState(false)
  const [newsError, setNewsError] = useState<string | null>(null)
  const [xbrlCollapsed, setXbrlCollapsed] = useState(false)
  const [companyCollapsed, setCompanyCollapsed] = useState(true)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [linkedConcept, setLinkedConcept] = useState<{
    taxonomy: string
    concept: string
  } | null>(null)
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>(() =>
    initialUrl.focus ? 'model' : (initialUrl.tab ?? 'files'),
  )
  const [leftPaneTab, setLeftPaneTab] = useState<LeftPaneTab>(() => initialUrl.left ?? 'filings')
  const [modelFullscreen, setModelFullscreen] = useState(() => initialUrl.focus ?? false)
  const [selectedForms, setSelectedForms] = useState<Set<string>>(initialFormFilters)
  const [filedYear, setFiledYear] = useState(() => initialUrl.filed ?? '')
  const [reportYear, setReportYear] = useState(() => initialUrl.report ?? '')
  const [reportDocView, setReportDocView] = useState<ReportDocView>(
    () => initialUrl.docView ?? 'document',
  )
  const [reportScrollChunk, setReportScrollChunk] = useState<number | null>(
    () => initialUrl.chunk ?? null,
  )
  const [reportScrollHighlight, setReportScrollHighlight] = useState<string | null>(
    () => initialUrl.highlight ?? null,
  )

  const tickerSearchRef = useRef<HTMLInputElement>(null)
  const filingsPaneRef = useRef<LeftSidebarPaneHandle>(null)
  const reportPaneRef = useRef<ReportPaneHandle>(null)
  const companyPaneRef = useRef<CompanyInfoPaneHandle>(null)
  const xbrlPaneRef = useRef<RightSidebarPaneHandle>(null)
  const urlReadyRef = useRef(false)
  const firstUrlSyncRef = useRef(true)
  const prevTickerRef = useRef<string | null>(null)
  const filingResetSkipRef = useRef(false)
  const initFromUrlDoneRef = useRef(false)
  const eventsRef = useRef(events)
  eventsRef.current = events

  const sortedFilings = useMemo(() => sortFilingsNewestFirst(filings), [filings])
  const activeFilingRow = useMemo(
    () => sortedFilings.find((f) => f.accession === activeFiling) ?? null,
    [sortedFilings, activeFiling],
  )

  const goHome = useCallback(() => {
    setCompany(null)
    setFilings([])
    setEvents([])
    setMarketQuote(null)
    setMarketError(null)
    setXbrlData(null)
    setActiveFiling(null)
    setActiveDocumentFile(null)
    setActiveTranscriptId(null)
    setTranscriptView(null)
    setTranscriptError(null)
    setActiveNewsId(null)
    setNewsView(null)
    setNewsError(null)
    setLinkedConcept(null)
    setSidebarTab('files')
    setLeftPaneTab('filings')
    setModelFullscreen(false)
    setQuery('')
    setStatus('Ready')
    setError(null)
  }, [])

  const applyDetailOptions = useCallback((options?: LoadCompanyOptions) => {
    if (options?.file || options?.linkedConcept) {
      filingResetSkipRef.current = true
    }
    if (options?.file) setActiveDocumentFile(options.file)
    if (options?.linkedConcept) setLinkedConcept(options.linkedConcept)
    if (options?.tab) setSidebarTab(options.tab)
    if (options?.left) setLeftPaneTab(options.left)
    if (options?.focus) {
      setSidebarTab('model')
      setModelFullscreen(true)
      setXbrlCollapsed(false)
    }
    if (options?.companyCollapsed !== undefined) {
      setCompanyCollapsed(options.companyCollapsed)
    }
    if (options?.xbrlCollapsed !== undefined) setXbrlCollapsed(options.xbrlCollapsed)
    if (options?.docView) setReportDocView(options.docView)
  }, [])

  const handleSelectFiling = useCallback((accession: string) => {
    setActiveTranscriptId(null)
    setTranscriptView(null)
    setTranscriptError(null)
    setActiveNewsId(null)
    setNewsView(null)
    setNewsError(null)
    setActiveFiling(accession)
  }, [])

  const handleSelectTranscript = useCallback(async (id: number) => {
    setActiveNewsId(null)
    setNewsView(null)
    setNewsError(null)
    setActiveTranscriptId(id)
    setTranscriptView(null)
    setTranscriptError(null)
    if (usingMock) {
      const item = eventsRef.current.find((e) => e.type === 'transcript' && e.id === id)
      setTranscriptView({
        id,
        title: item?.type === 'transcript' ? item.title : 'Earnings Call',
        quarter: item?.type === 'transcript' ? item.quarter : null,
        year: item?.type === 'transcript' ? item.year : null,
        audio: null,
        text: 'Operator: Welcome to the earnings call.\n\nTim Cook: Thank you. We are pleased with our results this quarter.\n\nLuca Maestri: Revenue grew across all geographic segments.',
      })
      return
    }
    setTranscriptLoading(true)
    try {
      const doc = await api<TranscriptResponse>(`/api/events/${id}/transcript`)
      setTranscriptView(doc)
    } catch (err) {
      setTranscriptError(err instanceof Error ? err.message : String(err))
    } finally {
      setTranscriptLoading(false)
    }
  }, [usingMock])

  const handleSelectNews = useCallback(async (id: number) => {
    setActiveTranscriptId(null)
    setTranscriptView(null)
    setTranscriptError(null)
    setActiveNewsId(id)
    setNewsView(null)
    setNewsError(null)
    if (usingMock) {
      const item = eventsRef.current.find((e) => e.type === 'news' && e.id === id)
      if (item?.type !== 'news') {
        setNewsError('Not found')
        return
      }
      setNewsView({
        id,
        title: item.title,
        summary: item.summary,
        url: item.url,
        source: item.source,
        date: item.date,
        published_at: item.published_at,
      })
      return
    }
    setNewsLoading(true)
    try {
      const doc = await api<NewsResponse>(`/api/events/${id}/news`)
      setNewsView(doc)
    } catch (err) {
      setNewsError(err instanceof Error ? err.message : String(err))
    } finally {
      setNewsLoading(false)
    }
  }, [usingMock])

  const focusModelTab = useCallback(() => {
    setXbrlCollapsed(false)
    setSidebarTab('model')
    window.setTimeout(() => xbrlPaneRef.current?.focusPanel(), 0)
  }, [])

  const handleLeftPaneTabChange = useCallback(
    (tab: LeftPaneTab) => {
      if (modelFullscreen) return
      setLeftPaneTab(tab)
    },
    [modelFullscreen],
  )

  const handleSidebarTabChange = useCallback(
    (tab: SidebarTab) => {
      if (modelFullscreen && tab !== 'model') return
      setSidebarTab(tab)
    },
    [modelFullscreen],
  )

  const handleModelFullscreenChange = useCallback((next: boolean) => {
    setModelFullscreen(next)
    if (next) {
      setXbrlCollapsed(false)
      setSidebarTab('model')
    }
  }, [])

  useAppShortcuts(
    {
      tickerSearch: tickerSearchRef,
      filingsPane: filingsPaneRef,
      reportPane: reportPaneRef,
      companyPane: companyPaneRef,
      xbrlPane: xbrlPaneRef,
    },
    {
      inDetail: company !== null,
      paletteOpen,
      helpOpen,
      setPaletteOpen,
      setHelpOpen,
      setOpenHits,
      goHome,
      toggleXbrl: () => setXbrlCollapsed((v) => !v),
      toggleCompany: () => setCompanyCollapsed((v) => !v),
      focusModelTab,
      getVisibleAccessions: () => filingsPaneRef.current?.getVisibleAccessions() ?? [],
      activeAccession: activeFiling,
      onSelectFiling: handleSelectFiling,
      leftPaneTab,
      sidebarTab,
      xbrlCollapsed,
      modelFullscreen,
      onLeftPaneTabChange: handleLeftPaneTabChange,
      onSidebarTabChange: handleSidebarTabChange,
    },
  )

  useEffect(() => {
    document.documentElement.classList.add('dark')
  }, [])

  useEffect(() => {
    void preloadPyodide()
  }, [])

  useEffect(() => {
    const t = setTimeout(() => setDebouncedConceptQuery(conceptQuery), 300)
    return () => clearTimeout(t)
  }, [conceptQuery])

  const applyUrlFilters = useCallback((url: AppUrlState) => {
    if (url.forms?.length) setSelectedForms(new Set(url.forms))
    setFiledYear(url.filed ?? '')
    setReportYear(url.report ?? '')
    const nextConceptQuery = url.xbrlQ ?? ''
    setConceptQuery(nextConceptQuery)
    setDebouncedConceptQuery(nextConceptQuery)
    setFileQuery(url.fileQ ?? '')
  }, [])

  useEffect(() => {
    const q = query.trim()
    if (q.length < 1) {
      setHits([])
      setSearchLoading(false)
      return
    }
    setSearchLoading(true)
    const t = setTimeout(() => {
      api<TickerHit[]>(`/api/tickers/search?q=${encodeURIComponent(q)}`)
        .then((rows) => {
          setHits(rows)
          setUsingMock(false)
        })
        .catch(() => {
          setHits(mockSearch(q))
          setUsingMock(true)
        })
        .finally(() => setSearchLoading(false))
    }, 160)
    return () => clearTimeout(t)
  }, [query])

  const prevMarketCikRef = useRef<string | null>(null)

  useEffect(() => {
    if (!company?.cik) return
    if (prevMarketCikRef.current !== company.cik) {
      setMarketRange('1mo')
    }
    prevMarketCikRef.current = company.cik
  }, [company?.cik])

  useEffect(() => {
    if (!company) {
      setMarketQuote(null)
      setMarketError(null)
      setMarketLoading(false)
      setMarketHistoryLoading(false)
      return
    }

    if (usingMock) {
      setMarketQuote(mockMarketQuote(company.ticker ?? 'AAPL', marketRange))
      setMarketError(null)
      setMarketLoading(false)
      setMarketHistoryLoading(false)
      return
    }

    let cancelled = false
    const ticker = (company.ticker ?? company.tickers?.[0] ?? '').toUpperCase()
    const chartOnly = marketQuote != null && marketQuote.ticker === ticker
    if (chartOnly) setMarketHistoryLoading(true)
    else setMarketLoading(true)
    setMarketError(null)

    api<MarketQuote>(`/api/companies/${company.cik}/market?range=${marketRange}`)
      .then((quote) => {
        if (!cancelled) setMarketQuote(quote)
      })
      .catch((err) => {
        if (!cancelled) {
          setMarketError(err instanceof Error ? err.message : String(err))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setMarketLoading(false)
          setMarketHistoryLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [company?.cik, company?.ticker, usingMock, marketRange])

  useEffect(() => {
    if (leftPaneTab !== 'macro') return

    if (usingMock) {
      setMacroSummary(mockMacroSummary())
      setMacroError(null)
      setMacroLoading(false)
      return
    }

    let cancelled = false
    setMacroLoading(true)
    setMacroError(null)
    api<MacroSummary>('/api/macro/summary')
      .then((summary) => {
        if (!cancelled) setMacroSummary(summary)
      })
      .catch((err) => {
        if (!cancelled) {
          setMacroSummary(mockMacroSummary())
          setMacroError(err instanceof Error ? err.message : String(err))
        }
      })
      .finally(() => {
        if (!cancelled) setMacroLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [leftPaneTab, usingMock])

  useEffect(() => {
    if (!activeFiling) {
      setXbrlData(null)
      setXbrlLoading(false)
      return
    }
    if (usingMock) {
      setXbrlData(mockXbrlForFiling(activeFiling))
      setXbrlLoading(false)
      return
    }
    if (!company) {
      setXbrlData(null)
      setXbrlLoading(false)
      return
    }
    let cancelled = false
    setXbrlLoading(true)
    api<XbrlFilingResponse>(`/api/filings/${encodeURIComponent(activeFiling)}/xbrl`)
      .then((payload) => {
        if (!cancelled) setXbrlData(payload)
      })
      .catch(() => {
        if (!cancelled) setXbrlData(null)
      })
      .finally(() => {
        if (!cancelled) setXbrlLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [company?.cik, activeFiling, usingMock])

  useEffect(() => {
    if (filingResetSkipRef.current) {
      filingResetSkipRef.current = false
      return
    }
    setActiveDocumentFile(null)
    setLinkedConcept(null)
    setReportDocView('document')
    setReportScrollChunk(null)
    setReportScrollHighlight(null)
  }, [activeFiling])

  const appUrlState = useMemo((): AppUrlState => {
    if (!company) {
      return { q: query.trim() || undefined }
    }
    return {
      ticker: company.ticker ?? undefined,
      accession: activeFiling ?? undefined,
      file: activeDocumentFile ?? undefined,
      xbrl: linkedConcept ?? undefined,
      tab: sidebarTab,
      left: leftPaneTab,
      company: companyCollapsed,
      sidebar: xbrlCollapsed,
      forms: selectedForms.size ? [...selectedForms].sort() : undefined,
      filed: filedYear || undefined,
      report: reportYear || undefined,
      xbrlQ: debouncedConceptQuery.trim() || undefined,
      fileQ: fileQuery.trim() || undefined,
      news: activeNewsId ?? undefined,
      focus: modelFullscreen || undefined,
      docView: reportDocView !== 'document' ? reportDocView : undefined,
      chunk: reportScrollChunk ?? undefined,
      highlight: reportScrollHighlight ?? undefined,
    }
  }, [
    company,
    query,
    activeFiling,
    activeDocumentFile,
    linkedConcept,
    sidebarTab,
    leftPaneTab,
    companyCollapsed,
    xbrlCollapsed,
    selectedForms,
    filedYear,
    reportYear,
    debouncedConceptQuery,
    fileQuery,
    activeNewsId,
    modelFullscreen,
    reportDocView,
    reportScrollChunk,
    reportScrollHighlight,
  ])

  useEffect(() => {
    if (!urlReadyRef.current) return

    if (firstUrlSyncRef.current) {
      replaceAppUrl(appUrlState)
      firstUrlSyncRef.current = false
      prevTickerRef.current = company?.ticker ?? null
      return
    }

    const ticker = company?.ticker ?? null
    const prev = prevTickerRef.current
    const majorNav =
      (prev === null) !== (ticker === null) ||
      (prev !== null && ticker !== null && prev !== ticker)

    if (majorNav) pushAppUrl(appUrlState)
    else replaceAppUrl(appUrlState)

    prevTickerRef.current = ticker
  }, [appUrlState, company?.ticker])

  const handleLinkConcept = useCallback((taxonomy: string, concept: string) => {
    setLinkedConcept({ taxonomy, concept })
  }, [])

  const handleLinkResult = useCallback((found: boolean, matchCount: number) => {
    if (!found) {
      setStatus('No inline tag found for concept')
      return
    }
    setStatus(matchCount > 1 ? `Linked · ${matchCount} matches in report` : 'Linked to report')
  }, [])

  const loadCompany = useCallback(async function loadCompany(
    id: string,
    hit?: TickerHit,
    options?: LoadCompanyOptions,
  ) {
    const selectAccession = options?.accession
    setOpenHits(false)
    setError(null)
    try {
      const c = await api<Company>(`/api/companies/${encodeURIComponent(id)}`)
      setCompany(c)
      setQuery(c.ticker ?? id)
      setUsingMock(false)
      const f = await api<Filing[]>(`/api/companies/${c.cik}/filings?limit=200`)
      const ordered = sortFilingsNewestFirst(f)
      setFilings(ordered)
      try {
        const timeline = await api<TimelineItem[]>(`/api/companies/${c.cik}/events?limit=200`)
        setEvents(timeline)
      } catch {
        setEvents([])
      }
      setXbrlData(null)
      setActiveFiling(
        selectAccession && ordered.some((row) => row.accession === selectAccession)
          ? selectAccession
          : (ordered[0]?.accession ?? null),
      )
      applyDetailOptions(options)
      setStatus(`Live · ${c.ticker ?? id}`)
    } catch {
      const fallbackHit =
        hit ??
        MOCK_TICKERS.find(
          (t) => t.ticker.toLowerCase() === id.toLowerCase() || t.cik === id,
        ) ??
        MOCK_TICKERS[0]
      const c = mockCompanyFor(fallbackHit)
      setUsingMock(true)
      setCompany(c)
      setQuery(c.ticker ?? id)
      setFilings(sortFilingsNewestFirst(MOCK_FILINGS))
      setEvents(mockEvents())
      setMarketQuote(mockMarketQuote(c.ticker ?? 'AAPL'))
      setActiveFiling(
        selectAccession && MOCK_FILINGS.some((row) => row.accession === selectAccession)
          ? selectAccession
          : (MOCK_FILINGS[0]?.accession ?? null),
      )
      applyDetailOptions(options)
      setStatus(`Mock · ${c.ticker}`)
    }
  }, [applyDetailOptions])

  const applyUrlState = useCallback(
    async (url: AppUrlState) => {
      if (!url.ticker) return
      const hit =
        MOCK_TICKERS.find((t) => t.ticker.toLowerCase() === url.ticker!.toLowerCase()) ??
        MOCK_TICKERS.find((t) => t.cik === url.ticker)
      await loadCompany(url.ticker, hit, {
        accession: url.accession,
        file: url.file,
        linkedConcept: url.xbrl,
        tab: url.focus ? 'model' : url.tab,
        left: url.left,
        companyCollapsed: url.company,
        xbrlCollapsed: url.sidebar,
        focus: url.focus,
        docView: url.docView,
      })
      if (url.highlight) {
        setReportScrollHighlight(url.highlight)
        setReportDocView('document')
        setReportScrollChunk(null)
      } else {
        setReportScrollHighlight(null)
        if (url.docView) setReportDocView(url.docView)
        setReportScrollChunk(url.chunk ?? null)
      }
      setModelFullscreen(url.focus ?? false)
      if (url.focus) {
        setSidebarTab('model')
        setXbrlCollapsed(false)
      }
      if (url.news != null) {
        await handleSelectNews(url.news)
      }
    },
    [loadCompany, handleSelectNews],
  )

  useEffect(() => {
    if (initFromUrlDoneRef.current) return
    initFromUrlDoneRef.current = true
    async function initFromUrl() {
      if (initialUrl.ticker) {
        await applyUrlState(initialUrl)
      }
      urlReadyRef.current = true
    }
    void initFromUrl()
  }, [applyUrlState, initialUrl])

  async function syncTicker(ticker: string) {
    setBusy(true)
    setError(null)
    setStatus(`Syncing ${ticker.toUpperCase()}…`)
    try {
      const result = await api<{
        company: TickerHit
        filings: number
        facts: number
      }>(`/api/companies/${encodeURIComponent(ticker)}/sync`, {
        method: 'POST',
      })
      setUsingMock(false)
      setStatus(
        `Indexed ${result.filings} filings · ${result.facts.toLocaleString()} facts`,
      )
      await loadCompany(result.company.ticker, result.company)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setError(msg)
      const hit =
        MOCK_TICKERS.find(
          (t) => t.ticker.toLowerCase() === ticker.trim().toLowerCase(),
        ) ?? MOCK_TICKERS[0]
      await loadCompany(hit.ticker, hit)
      setStatus('Mock · API unavailable')
    } finally {
      setBusy(false)
    }
  }

  function searchConcepts() {
    // Client-side filter in XbrlTreePane; Enter just refocuses results.
  }

  async function loadFacts(row: Concept): Promise<Fact[]> {
    if (!company || !activeFiling) return []
    if (usingMock) {
      return mockFacts(row.concept).filter((f) => f.accession === activeFiling)
    }
    return api<Fact[]>(
      `/api/companies/${company.cik}/facts?concept=${encodeURIComponent(row.concept)}&taxonomy=${encodeURIComponent(row.taxonomy)}&accession=${encodeURIComponent(activeFiling)}`,
    )
  }

  function selectHit(hit: TickerHit) {
    setQuery(hit.ticker)
    setOpenHits(false)
    void loadCompany(hit.ticker, hit)
  }

  function selectAccessionHit(hit: AccessionHit) {
    const tickerHit =
      hit.ticker != null
        ? { cik: hit.cik, ticker: hit.ticker, name: hit.name }
        : undefined
    const id = hit.ticker ?? hit.cik
    setQuery(hit.ticker ?? hit.accession)
    setOpenHits(false)
    void loadCompany(id, tickerHit, { accession: hit.accession })
  }

  useEffect(() => {
    function onPopState() {
      const url = parseAppUrl()
      applyUrlFilters(url)
      if (!url.ticker) {
        goHome()
        if (url.q) setQuery(url.q)
        return
      }
      void applyUrlState(url)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [applyUrlFilters, applyUrlState, goHome])

  function openTicker() {
    if (!query.trim()) return
    setOpenHits(false)
    void syncTicker(query.trim())
  }

  const inDetail = company !== null

  return (
    <div className="flex h-svh flex-col overflow-hidden text-foreground">
      {!inDetail ? (
        <LandingView
          query={query}
          hits={hits}
          openHits={openHits}
          busy={busy}
          searchLoading={searchLoading}
          inputRef={tickerSearchRef}
          onQueryChange={setQuery}
          onOpenChange={setOpenHits}
          onSelectHit={selectHit}
          onSubmit={openTicker}
        />
      ) : (
        <ResizablePanels
          companyCollapsed={companyCollapsed}
          xbrlCollapsed={xbrlCollapsed}
          className="min-h-0 flex-1"
        >
          <CompanyInfoPane
            ref={companyPaneRef}
            company={company}
            collapsed={companyCollapsed}
            onToggleCollapse={() => setCompanyCollapsed((v) => !v)}
          />
          <LeftSidebarPane
            ref={filingsPaneRef}
            tab={leftPaneTab}
            onTabChange={handleLeftPaneTabChange}
            tabsDisabled={modelFullscreen}
            filings={sortedFilings}
            events={events}
            market={marketQuote}
            marketLoading={marketLoading}
            marketHistoryLoading={marketHistoryLoading}
            marketRange={marketRange}
            onMarketRangeChange={setMarketRange}
            marketError={marketError}
            macro={macroSummary}
            macroLoading={macroLoading}
            macroError={macroError}
            usingMock={usingMock}
            activeTranscriptId={activeTranscriptId}
            activeNewsId={activeNewsId}
            onSelectTranscript={(id) => void handleSelectTranscript(id)}
            onSelectNews={(id) => void handleSelectNews(id)}
            activeAccession={activeFiling}
            onSelectFiling={handleSelectFiling}
            selectedForms={selectedForms}
            onSelectedFormsChange={setSelectedForms}
            filedYear={filedYear}
            onFiledYearChange={setFiledYear}
            reportYear={reportYear}
            onReportYearChange={setReportYear}
            loading={busy}
          />
          <ReportPane
            ref={reportPaneRef}
            company={company}
            filing={activeFilingRow}
            selectedFile={activeDocumentFile}
            usingMock={usingMock}
            linkedConcept={linkedConcept}
            onLinkResult={handleLinkResult}
            onSelectFile={setActiveDocumentFile}
            docView={reportDocView}
            onDocViewChange={setReportDocView}
            scrollChunk={reportScrollChunk}
            onScrollChunkChange={setReportScrollChunk}
            scrollHighlight={reportScrollHighlight}
            onScrollHighlightChange={setReportScrollHighlight}
            transcript={transcriptView}
            transcriptLoading={transcriptLoading}
            transcriptError={transcriptError}
            news={newsView}
            newsLoading={newsLoading}
            newsError={newsError}
          />
          <RightSidebarPane
            ref={xbrlPaneRef}
            filing={activeFilingRow}
            activeFile={activeDocumentFile}
            onSelectFile={setActiveDocumentFile}
            tab={sidebarTab}
            onTabChange={handleSidebarTabChange}
            tabsDisabled={modelFullscreen}
            xbrlData={xbrlData}
            conceptQuery={conceptQuery}
            onConceptQueryChange={setConceptQuery}
            fileQuery={fileQuery}
            onFileQueryChange={setFileQuery}
            onSearchConcepts={searchConcepts}
            activeAccession={activeFiling}
            usingMock={usingMock}
            ticker={company?.ticker}
            xbrlLoading={xbrlLoading}
            loadFacts={loadFacts}
            linkedConcept={linkedConcept}
            onLinkConcept={handleLinkConcept}
            collapsed={xbrlCollapsed}
            onToggleCollapse={() => setXbrlCollapsed((v) => !v)}
            modelFullscreen={modelFullscreen}
            onModelFullscreenChange={handleModelFullscreenChange}
          />
        </ResizablePanels>
      )}

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onSelectTicker={selectHit}
        onSelectAccession={selectAccessionHit}
        inDetail={inDetail}
        onFindInReport={() => reportPaneRef.current?.focusSearch()}
        onGoHome={goHome}
      />

      <ShortcutsHelp open={helpOpen} onOpenChange={setHelpOpen} />

      <footer className="chrome-footer flex h-8 items-center gap-2.5 px-3 font-mono text-[11px] leading-none text-muted-foreground">
        {company ? (
          <>
            <span className="text-tape">{company.ticker}</span>
            <span className="truncate text-foreground/80">{company.name}</span>
            <span>CIK {company.cik}</span>
            <span className="hidden sm:inline">
              {company.filing_count} filings · {company.fact_count.toLocaleString()} facts
            </span>
            <span className="hidden md:inline">
              synced {new Date(company.synced_at).toLocaleString()}
            </span>
          </>
        ) : (
          <span>Search a ticker to begin</span>
        )}
        <span className="ml-auto truncate">
          {error ? <span className="text-destructive">{error}</span> : status}
          {usingMock && !error ? (
            <span className="ml-2 text-muted-foreground/70">· mock data</span>
          ) : null}
        </span>
      </footer>
    </div>
  )
}
