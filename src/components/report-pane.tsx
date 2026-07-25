import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { FileText, AlertCircle, FileSearch, Newspaper } from 'lucide-react'
import { api } from '@/lib/api'
import { mockReportBody } from '@/lib/mock-data'
import {
  clearHighlights,
  firstMatchIndexInScope,
  highlightMatches,
  highlightQuote,
  setActiveHighlight,
} from '@/lib/report-highlight'
import {
  clearXbrlHighlights,
  highlightConcept,
  type LinkedConcept,
} from '@/lib/xbrl-locate'
import { looksLikeHtml, resolveDocumentKind } from '@/lib/document-kind'
import type { Company, DocumentKind, Filing, FilingChunkFactsResponse, FilingDocumentResponse, FilingMarkdownChunksResponse, FilingMarkdownResponse, NewsResponse, TranscriptResponse, ChunkFactsEntry } from '@/lib/types'
import type { ReportDocView } from '@/lib/url-state'
import { cn } from '@/lib/utils'
import { PaneEmptyState } from '@/components/pane-empty-state'
import { PaneLoading } from '@/components/pane-loading'
import { PaneHeader } from '@/components/pane-header'
import { ReportSearch, type ReportSearchHandle } from '@/components/report-search'
import { ReportMarkdownView } from '@/components/report-markdown-view'
import { ReportFactsView } from '@/components/report-facts-view'
import { JsonTreeView } from '@/components/json-tree-view'
import { XmlTreeView } from '@/components/xml-tree-view'

export type ReportPaneHandle = {
  focusPanel: () => void
  focusSearch: () => void
}

type ReportPaneProps = {
  company: Company
  filing: Filing | null
  selectedFile: string | null
  usingMock: boolean
  linkedConcept?: LinkedConcept | null
  onLinkResult?: (found: boolean, matchCount: number) => void
  onSelectFile?: (filename: string) => void
  transcript?: TranscriptResponse | null
  transcriptLoading?: boolean
  transcriptError?: string | null
  news?: NewsResponse | null
  newsLoading?: boolean
  newsError?: string | null
  docView?: ReportDocView
  onDocViewChange?: (view: ReportDocView) => void
  scrollChunk?: number | null
  onScrollChunkChange?: (chunk: number | null) => void
  scrollHighlight?: string | null
  onScrollHighlightChange?: (quote: string | null) => void
}

export const ReportPane = forwardRef<ReportPaneHandle, ReportPaneProps>(function ReportPane(
  {
    company,
    filing,
    selectedFile,
    usingMock,
    linkedConcept,
    onLinkResult,
    onSelectFile,
    transcript,
    transcriptLoading = false,
    transcriptError = null,
    news,
    newsLoading = false,
    newsError = null,
    docView = 'document',
    onDocViewChange,
    scrollChunk = null,
    onScrollChunkChange,
    scrollHighlight = null,
    onScrollHighlightChange,
  },
  ref,
) {
  const sectionRef = useRef<HTMLElement>(null)
  const searchRef = useRef<ReportSearchHandle>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const articleRef = useRef<HTMLElement>(null)
  const markdownArticleRef = useRef<HTMLElement>(null)
  const originalHtmlRef = useRef('')

  const [docKind, setDocKind] = useState<DocumentKind>('html')
  const [html, setHtml] = useState<string | null>(null)
  const [text, setText] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [findOpen, setFindOpen] = useState(false)
  const [matchCount, setMatchCount] = useState(0)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [linkMessage, setLinkMessage] = useState<string | null>(null)
  const [linkMatchCount, setLinkMatchCount] = useState(0)
  const [quoteMessage, setQuoteMessage] = useState<string | null>(null)
  const [markdown, setMarkdown] = useState<string | null>(null)
  const [markdownLoading, setMarkdownLoading] = useState(false)
  const [markdownError, setMarkdownError] = useState<string | null>(null)
  const [markdownChunks, setMarkdownChunks] = useState<FilingMarkdownChunksResponse['chunks'] | null>(
    null,
  )
  const [showChunks, setShowChunks] = useState(true)
  const [showFacts, setShowFacts] = useState(false)
  const [chunkFacts, setChunkFacts] = useState<FilingChunkFactsResponse['chunks'] | null>(null)
  const [factsLoading, setFactsLoading] = useState(false)
  const [factsExtracting, setFactsExtracting] = useState(false)
  const [factsProgress, setFactsProgress] = useState<{ completed: number; total: number } | null>(
    null,
  )
  const [factsStats, setFactsStats] = useState<FilingChunkFactsResponse['stats'] | null>(null)
  const [factsModel, setFactsModel] = useState<string | null>(null)
  const [factsError, setFactsError] = useState<string | null>(null)
  const lastScrolledRef = useRef<string | null>(null)
  const factsScrollTopRef = useRef(0)

  useImperativeHandle(ref, () => ({
    focusPanel: () => sectionRef.current?.focus({ preventScroll: true }),
    focusSearch: () => setFindOpen(true),
  }))

  useEffect(() => {
    if (!findOpen) return
    const t = window.setTimeout(() => searchRef.current?.focus(), 0)
    return () => window.clearTimeout(t)
  }, [findOpen])

  useEffect(() => {
    setSearchQuery('')
    setMatchCount(0)
    setActiveIndex(-1)
    setFindOpen(false)
    setMarkdown(null)
    setMarkdownError(null)
    setMarkdownChunks(null)
    setChunkFacts(null)
    setFactsError(null)
    setFactsExtracting(false)
    setFactsProgress(null)
    setFactsStats(null)
    setFactsModel(null)
    setShowFacts(false)
    lastScrolledRef.current = null
    onScrollHighlightChange?.(null)
  }, [filing?.accession, selectedFile, onScrollHighlightChange])

  const documentName = selectedFile ?? filing?.primary_document ?? null
  const isXmlDoc = docKind === 'xml'
  const isPlainTextDoc = docKind === 'text'
  const isJsonDoc = isPlainTextDoc && Boolean(documentName?.toLowerCase().endsWith('.json'))
  const isPlainTextOnlyDoc = isPlainTextDoc && !isJsonDoc
  const usesArticle = Boolean(html) && !isXmlDoc && !isPlainTextDoc
  const usesMarkdownSearch =
    docView === 'markdown' && !markdownLoading && markdown != null && markdown.length > 0

  useEffect(() => {
    if ((docView !== 'markdown' && docView !== 'facts') || !filing || !documentName || usingMock) {
      setMarkdown(null)
      setMarkdownError(null)
      setMarkdownLoading(false)
      setMarkdownChunks(null)
      return
    }

    let cancelled = false
    const fileParam =
      documentName !== filing.primary_document
        ? `?file=${encodeURIComponent(documentName)}`
        : ''

    if (docView === 'markdown') {
      setMarkdownLoading(true)
      setMarkdownError(null)
      setMarkdown(null)
      setMarkdownChunks(null)

      Promise.all([
        api<FilingMarkdownResponse>(
          `/api/filings/${encodeURIComponent(filing.accession)}/markdown${fileParam}`,
        ),
        api<FilingMarkdownChunksResponse>(
          `/api/filings/${encodeURIComponent(filing.accession)}/chunks${fileParam}`,
        ),
      ])
        .then(([result, chunkResult]) => {
          if (!cancelled) {
            setMarkdown(result.markdown.trim() ? result.markdown : '')
            setMarkdownChunks(chunkResult.chunks)
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setMarkdownError(err instanceof Error ? err.message : String(err))
          }
        })
        .finally(() => {
          if (!cancelled) setMarkdownLoading(false)
        })
    } else {
      setMarkdownChunks(null)
      api<FilingMarkdownChunksResponse>(
        `/api/filings/${encodeURIComponent(filing.accession)}/chunks${fileParam}`,
      )
        .then((chunkResult) => {
          if (!cancelled) setMarkdownChunks(chunkResult.chunks)
        })
        .catch(() => {
          if (!cancelled) setMarkdownChunks(null)
        })
    }

    return () => {
      cancelled = true
    }
  }, [docView, filing?.accession, documentName, usingMock])

  useEffect(() => {
    const wantFacts = docView === 'facts' || (docView === 'markdown' && showFacts)
    if (!wantFacts || !filing || !documentName || usingMock) {
      return
    }

    let cancelled = false
    let pollTimer: number | undefined

    const fileQuery =
      documentName !== filing.primary_document
        ? `file=${encodeURIComponent(documentName)}`
        : ''
    const queryPrefix = fileQuery ? `?${fileQuery}&` : '?'
    const factsPath = `/api/filings/${encodeURIComponent(filing.accession)}/chunks/facts`

    const applyResult = (result: FilingChunkFactsResponse) => {
      if (!result.configured || result.error) {
        setFactsError(
          result.error ??
            'Start Ollama: ollama serve && ollama pull llama3.2:3b',
        )
        setChunkFacts(null)
        setFactsExtracting(false)
        setFactsProgress(null)
        return
      }
      setFactsError(null)
      setChunkFacts((prev) => mergeChunkFacts(prev, result.chunks))
      setFactsExtracting(Boolean(result.extracting))
      setFactsProgress(result.progress ?? null)
      setFactsStats(result.stats ?? null)
      setFactsModel(result.model ?? null)
    }

    const schedulePoll = () => {
      pollTimer = window.setTimeout(() => {
        void loadFacts(false)
      }, 1500)
    }

    const loadFacts = async (initial: boolean) => {
      if (initial) {
        setFactsLoading(true)
        setFactsError(null)
      }

      try {
        const result = await api<FilingChunkFactsResponse>(
          `${factsPath}${queryPrefix}wait=0`,
        )
        if (cancelled) return
        applyResult(result)
        if (result.extracting) {
          schedulePoll()
        }
      } catch (err) {
        if (!cancelled) {
          setFactsError(err instanceof Error ? err.message : String(err))
          setFactsExtracting(false)
          setFactsProgress(null)
        }
      } finally {
        if (!cancelled && initial) setFactsLoading(false)
      }
    }

    void loadFacts(true)

    return () => {
      cancelled = true
      if (pollTimer != null) window.clearTimeout(pollTimer)
    }
  }, [showFacts, docView, filing?.accession, documentName, usingMock])

  useLayoutEffect(() => {
    const container = scrollContainerRef.current
    if (!container || docView !== 'facts') return
    container.scrollTop = factsScrollTopRef.current
  }, [chunkFacts, docView])

  useEffect(() => {
    const container = scrollContainerRef.current
    if (!container || docView !== 'facts') return
    const saveScroll = () => {
      factsScrollTopRef.current = container.scrollTop
    }
    container.addEventListener('scroll', saveScroll, { passive: true })
    return () => container.removeEventListener('scroll', saveScroll)
  }, [docView])

  const handleViewChunk = useCallback(
    (chunkNumber: number) => {
      setShowChunks(true)
      lastScrolledRef.current = null
      onScrollHighlightChange?.(null)
      onScrollChunkChange?.(chunkNumber)
      onDocViewChange?.('markdown')
    },
    [onDocViewChange, onScrollChunkChange, onScrollHighlightChange],
  )

  const handleViewFact = useCallback(
    (chunkNumber: number, quote: string) => {
      setSearchQuery('')
      setFindOpen(false)
      setQuoteMessage(null)
      onScrollChunkChange?.(chunkNumber)
      onScrollHighlightChange?.(quote)
      onDocViewChange?.('markdown')
    },
    [onDocViewChange, onScrollChunkChange, onScrollHighlightChange],
  )

  useEffect(() => {
    if (
      docView !== 'markdown' ||
      scrollChunk == null ||
      markdownLoading ||
      markdown == null ||
      !documentName
    ) {
      return
    }

    const key = `${filing?.accession ?? ''}:${documentName}:${scrollChunk}`
    if (lastScrolledRef.current === key) return

    const timer = window.setTimeout(() => {
      const container = scrollContainerRef.current
      if (!container) return
      const target = container.querySelector<HTMLElement>(`#chunk-${scrollChunk}`)
      if (!target) return
      lastScrolledRef.current = key
      const top =
        target.getBoundingClientRect().top -
        container.getBoundingClientRect().top +
        container.scrollTop -
        24
      container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
    }, 50)

    return () => window.clearTimeout(timer)
  }, [
    docView,
    scrollChunk,
    markdownLoading,
    markdown,
    filing?.accession,
    documentName,
  ])

  useEffect(() => {
    const docLoaded = !loading && !error && (html != null || text != null)
    if ((!docLoaded || usingMock) && (docView === 'markdown' || docView === 'facts')) {
      onDocViewChange?.('document')
    }
  }, [loading, error, html, text, usingMock, docView, onDocViewChange])

  useEffect(() => {
    if (!filing) {
      setDocKind('html')
      setHtml(null)
      setText(null)
      setError(null)
      return
    }

    if (usingMock) {
      const mock = mockDocument(filing, company.name, documentName ?? undefined)
      setDocKind(mock.kind)
      setHtml(mock.html ?? null)
      setText(mock.text ?? null)
      setError(null)
      return
    }

    if (!documentName) {
      setDocKind('html')
      setHtml(null)
      setText(null)
      setError('No document selected')
      return
    }

    let cancelled = false
    setLoading(true)
    setError(null)
    setDocKind('html')
    setHtml(null)
    setText(null)

    const fileParam =
      documentName !== filing.primary_document
        ? `?file=${encodeURIComponent(documentName)}`
        : ''

    api<FilingDocumentResponse>(
      `/api/filings/${encodeURIComponent(filing.accession)}/document${fileParam}`,
    )
      .then((doc) => {
        if (!cancelled) {
          const normalized = normalizeDocumentResponse(documentName, doc)
          setDocKind(normalized.kind)
          setHtml(normalized.html)
          setText(normalized.text)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [filing?.accession, company.name, usingMock, documentName])

  useLayoutEffect(() => {
    const article = articleRef.current
    if (!article || !html || !usesArticle) return

    originalHtmlRef.current = extractBody(html)
    article.innerHTML = originalHtmlRef.current
    prepareReportLinks(article)
    clearHighlights(article)
    clearXbrlHighlights(article)
  }, [html, usesArticle])

  useLayoutEffect(() => {
    const article = articleRef.current
    if (!article || !html || !usesArticle || docView !== 'document') return

    const quote = scrollHighlight?.trim()
    const trimmed = quote || searchQuery.trim()
    if (!trimmed) {
      clearHighlights(article)
      setMatchCount(0)
      setActiveIndex(-1)
      if (!quote) setQuoteMessage(null)
      return
    }

    const matches = quote ? highlightQuote(article, trimmed) : highlightMatches(article, trimmed)
    if (quote) {
      setQuoteMessage(matches.length === 0 ? 'Quote not found in document' : null)
    }
    setMatchCount(matches.length)
    setActiveIndex(matches.length > 0 ? 0 : -1)
  }, [searchQuery, scrollHighlight, html, usesArticle, docView])

  useEffect(() => {
    const article = articleRef.current
    const container = scrollContainerRef.current
    if (!article || !container || !usesArticle) return

    const handleClick = (event: MouseEvent) => {
      const anchor = (event.target as Element | null)?.closest('a[href]')
      if (!(anchor instanceof HTMLAnchorElement) || !article.contains(anchor)) return

      const href = anchor.getAttribute('href')
      if (!href) return

      if (href.startsWith('#')) {
        event.preventDefault()
        scrollToReportAnchor(container, article, href)
        return
      }

      const sameFilingFile = extractSameFilingFilename(href, filing?.accession)
      if (sameFilingFile && onSelectFile) {
        event.preventDefault()
        onSelectFile(sameFilingFile)
      }
    }

    article.addEventListener('click', handleClick)
    return () => article.removeEventListener('click', handleClick)
  }, [usesArticle, html, filing?.accession, onSelectFile])

  useLayoutEffect(() => {
    const article = markdownArticleRef.current
    if (!article || !usesMarkdownSearch) return

    const quote = scrollHighlight?.trim()
    const trimmed = quote || searchQuery.trim()
    if (!trimmed) {
      clearHighlights(article)
      setMatchCount(0)
      setActiveIndex(-1)
      if (!quote) setQuoteMessage(null)
      return
    }

    const matches = quote ? highlightQuote(article, trimmed) : highlightMatches(article, trimmed)
    if (quote) {
      setQuoteMessage(matches.length === 0 ? 'Quote not found in source' : null)
    }
    setMatchCount(matches.length)
    const scope =
      scrollChunk != null ? article.querySelector<HTMLElement>(`#chunk-${scrollChunk}`) : null
    const idx = firstMatchIndexInScope(matches, scope)
    setActiveIndex(idx >= 0 ? idx : matches.length > 0 ? 0 : -1)
  }, [
    searchQuery,
    scrollHighlight,
    scrollChunk,
    usesMarkdownSearch,
    markdown,
    showChunks,
    showFacts,
    chunkFacts,
  ])

  useLayoutEffect(() => {
    const article = markdownArticleRef.current
    if (!article || activeIndex < 0 || !usesMarkdownSearch) return
    setActiveHighlight(article, activeIndex)
  }, [activeIndex, matchCount, usesMarkdownSearch])

  useLayoutEffect(() => {
    const article = articleRef.current
    if (!article || activeIndex < 0 || !usesArticle || docView !== 'document') return
    setActiveHighlight(article, activeIndex)
  }, [activeIndex, matchCount, usesArticle, docView])

  useLayoutEffect(() => {
    const article = articleRef.current
    if (!article || !html || !usesArticle) return

    if (!linkedConcept) {
      clearXbrlHighlights(article)
      setLinkMessage(null)
      setLinkMatchCount(0)
      return
    }

    const result = highlightConcept(
      article,
      linkedConcept.taxonomy,
      linkedConcept.concept,
    )

    if (!result) {
      setLinkMessage(`No inline tag found for ${linkedConcept.concept}`)
      setLinkMatchCount(0)
      onLinkResult?.(false, 0)
      return
    }

    setLinkMessage(null)
    setLinkMatchCount(result.matchCount)
    onLinkResult?.(true, result.matchCount)
  }, [linkedConcept, html, onLinkResult, usesArticle])

  const goNext = useCallback(() => {
    if (matchCount === 0) return
    setActiveIndex((i) => (i + 1) % matchCount)
  }, [matchCount])

  const goPrev = useCallback(() => {
    if (matchCount === 0) return
    setActiveIndex((i) => (i - 1 + matchCount) % matchCount)
  }, [matchCount])

  const clearSearch = useCallback(() => {
    setSearchQuery('')
    setFindOpen(false)
  }, [])

  const handleXmlMatchesChange = useCallback((count: number) => {
    setMatchCount(count)
    setActiveIndex((i) => {
      if (count === 0) return -1
      if (i < 0 || i >= count) return 0
      return i
    })
  }, [])

  const handleViewXmlAsHtml = useCallback((content: string) => {
    setDocKind('html')
    setHtml(content)
    setText(null)
  }, [])

  const showingTranscript =
    transcript != null || transcriptLoading || transcriptError != null

  const showingNews = news != null || newsLoading || newsError != null

  if (showingNews) {
    return (
      <section
        ref={sectionRef}
        tabIndex={-1}
        data-pane="report"
        className="panel-b flex h-full min-h-0 flex-col outline-none focus-visible:ring-1 focus-visible:ring-tape/30"
        aria-label="Report panel"
      >
        <div className="pane-strip flex items-center gap-2">
          <Newspaper className="size-3.5 text-muted-foreground" aria-hidden />
          <span className="truncate font-mono text-[13px] font-medium text-tape">
            {news?.title ?? 'News'}
          </span>
          <span className="ml-auto shrink-0 font-mono text-[11px] text-cold">
            {news?.date ?? 'News'}
          </span>
        </div>
        <div ref={scrollContainerRef} className="report-doc min-h-0 flex-1 overflow-auto">
          {newsLoading ? (
            <PaneLoading label="Loading article…" light className="min-h-[12rem]" />
          ) : newsError ? (
            <PaneEmptyState
              icon={AlertCircle}
              title="Could not load article"
              hint={newsError}
              className="report-doc-status min-h-[12rem]"
            />
          ) : news ? (
            <article className="report-prose px-4 py-5">
              <p className="font-mono text-[11px] text-muted-foreground uppercase">
                {news.source}
              </p>
              <h1>{news.title}</h1>
              <p className="font-mono text-[12px] text-muted-foreground">{news.date}</p>
              {news.summary ? <p>{news.summary}</p> : null}
              {news.url ? (
                <p className="font-mono text-[11px] break-all text-muted-foreground/80">
                  {news.url}
                </p>
              ) : null}
            </article>
          ) : null}
        </div>
      </section>
    )
  }

  if (showingTranscript) {
    const label =
      transcript?.quarter != null && transcript?.year != null
        ? `Q${transcript.quarter} ${transcript.year}`
        : 'Transcript'
    return (
      <section
        ref={sectionRef}
        tabIndex={-1}
        data-pane="report"
        className="panel-b flex h-full min-h-0 flex-col outline-none focus-visible:ring-1 focus-visible:ring-tape/30"
        aria-label="Report panel"
      >
        <div className="pane-strip flex items-center gap-2">
          <FileText className="size-3.5 text-muted-foreground" aria-hidden />
          <span className="truncate font-mono text-[13px] font-medium text-tape">
            {transcript?.title ?? 'Earnings Call'}
          </span>
          <span className="ml-auto shrink-0 font-mono text-[11px] text-cold">{label}</span>
        </div>
        <div ref={scrollContainerRef} className="report-doc min-h-0 flex-1 overflow-auto">
          {transcriptLoading ? (
            <PaneLoading label="Loading transcript…" light className="min-h-[12rem]" />
          ) : transcriptError ? (
            <PaneEmptyState
              icon={AlertCircle}
              title="Could not load transcript"
              hint={transcriptError}
              className="report-doc-status min-h-[12rem]"
            />
          ) : transcript?.text ? (
            <div className="report-doc-text">
              <pre className="report-tree-raw whitespace-pre-wrap">{transcript.text}</pre>
            </div>
          ) : null}
        </div>
      </section>
    )
  }

  if (!filing) {
    return (
      <section
        ref={sectionRef}
        tabIndex={-1}
        data-pane="report"
        className="panel-b flex h-full min-h-0 flex-col outline-none focus-visible:ring-1 focus-visible:ring-tape/30"
        aria-label="Report panel"
      >
        <PaneHeader title="Report" meta="Select a filing" />
        <div className="flex flex-1 items-center justify-center px-4">
          <PaneEmptyState
            icon={FileSearch}
            title="No filing selected"
            hint="Choose a filing from the sidebar to view its primary document."
          />
        </div>
      </section>
    )
  }

  const docReady = !loading && !error && (html != null || text != null)
  const showDocTabs = docReady && !usingMock

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      data-pane="report"
      className="panel-b flex h-full min-h-0 flex-col outline-none focus-visible:ring-1 focus-visible:ring-tape/30"
      aria-label="Report panel"
    >
      <div className="pane-strip flex items-center gap-2">
        <FileText className="size-3.5 text-muted-foreground" aria-hidden />
        <span className="truncate font-mono text-[13px] font-medium text-tape">
          {filing.filing_date}
        </span>
        {filing.report_date ? (
          <span className="font-mono text-[11px] text-muted-foreground">
            period {filing.report_date}
          </span>
        ) : null}
        {documentName ? (
          <span className="hidden truncate font-mono text-[11px] text-muted-foreground/80 sm:inline">
            {documentName}
          </span>
        ) : null}
        <span className="ml-auto shrink-0 font-mono text-[11px] text-cold">{filing.form}</span>
      </div>
      {linkedConcept ? (
        <div className="flex h-7 shrink-0 items-center gap-2 border-b border-border/40 px-3 font-mono text-[11px]">
          <span className="text-tape">XBRL</span>
          <span className="truncate text-muted-foreground">
            {linkedConcept.taxonomy}:{linkedConcept.concept}
          </span>
          {linkMatchCount > 1 ? (
            <span className="pane-badge tabular-nums">
              {linkMatchCount} matches
            </span>
          ) : null}
          {linkMessage ? (
            <span className="ml-auto truncate text-destructive">{linkMessage}</span>
          ) : linkMatchCount === 1 ? (
            <span className="ml-auto text-muted-foreground/80">linked</span>
          ) : null}
        </div>
      ) : null}
      {quoteMessage ? (
        <div className="flex h-7 shrink-0 items-center border-b border-border/40 px-3 font-mono text-[11px] text-destructive">
          {quoteMessage}
        </div>
      ) : null}
      {showDocTabs ? (
        <div className="flex h-7 shrink-0 items-center gap-1 border-b border-border/40 px-3">
          <DocTabButton
            active={docView === 'document'}
            onClick={() => onDocViewChange?.('document')}
          >
            Document
          </DocTabButton>
          <DocTabButton
            active={docView === 'markdown'}
            onClick={() => onDocViewChange?.('markdown')}
          >
            Markdown
          </DocTabButton>
          <DocTabButton
            active={docView === 'facts'}
            onClick={() => onDocViewChange?.('facts')}
          >
            Facts
          </DocTabButton>
          {docView === 'markdown' && markdownChunks != null && markdownChunks.length > 0 ? (
            <>
              <button
                type="button"
                className={cn('pane-tab ml-auto', showFacts && 'pane-tab-active')}
                onClick={() => setShowFacts((value) => !value)}
                aria-pressed={showFacts}
                disabled={factsLoading && !chunkFacts}
              >
                {factsExtracting && factsProgress
                  ? `${factsProgress.completed} / ${factsProgress.total}`
                  : factsLoading
                    ? 'Extracting…'
                    : showFacts
                      ? 'Hide facts'
                      : 'Show facts'}
              </button>
              <button
                type="button"
                className={cn('pane-tab', showChunks && 'pane-tab-active')}
                onClick={() => setShowChunks((value) => !value)}
                aria-pressed={showChunks}
              >
                {showChunks ? 'Hide chunks' : 'Show chunks'}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      {findOpen ? (
        <ReportSearch
          ref={searchRef}
          query={searchQuery}
          onQueryChange={(value) => {
            if (value.trim()) onScrollHighlightChange?.(null)
            setSearchQuery(value)
          }}
          matchCount={matchCount}
          activeIndex={activeIndex}
          onPrev={goPrev}
          onNext={goNext}
          onClear={clearSearch}
          disabled={
            docView === 'facts' ||
            (docView === 'markdown'
              ? markdownLoading || markdown == null
              : !docReady)
          }
        />
      ) : null}
      <div
        ref={scrollContainerRef}
        className={cn(
          'report-doc min-h-0 flex-1 overflow-auto',
          (docView === 'markdown' || docView === 'facts') && 'report-doc-markdown',
        )}
      >
        {loading ? (
          <PaneLoading label="Loading document…" light className="min-h-[12rem]" />
        ) : error ? (
          <PaneEmptyState
            icon={AlertCircle}
            title="Could not load document"
            hint={error}
            className="report-doc-status min-h-[12rem]"
          />
        ) : docView === 'facts' ? (
          <ReportFactsView
            chunks={markdownChunks}
            chunkFacts={chunkFacts}
            loading={factsLoading && !chunkFacts}
            extracting={factsExtracting}
            progress={factsProgress}
            stats={factsStats}
            model={factsModel}
            error={factsError}
            onViewChunk={handleViewChunk}
            onViewFact={handleViewFact}
          />
        ) : docView === 'markdown' ? (
          markdownLoading ? (
            <PaneLoading label="Converting to markdown…" light className="min-h-[12rem]" />
          ) : markdownError ? (
            <PaneEmptyState
              icon={AlertCircle}
              title="Could not convert document"
              hint={markdownError}
              className="report-doc-status min-h-[12rem]"
            />
          ) : markdown != null && markdown.length > 0 ? (
            <>
              {factsError && showFacts ? (
                <div className="chunk-facts-banner px-4 py-2 font-mono text-[11px] text-muted-foreground">
                  {factsError}
                </div>
              ) : null}
              <ReportMarkdownView
                ref={markdownArticleRef}
                markdown={markdown}
                chunks={markdownChunks}
                showChunks={showChunks}
                chunkFacts={chunkFacts}
                showFacts={showFacts && !factsError && (Boolean(chunkFacts) || factsExtracting)}
                onViewFact={handleViewFact}
              />
            </>
          ) : (
            <PaneEmptyState
              icon={FileText}
              title="Empty document"
              hint="This filing has no content to convert."
              className="report-doc-status min-h-[12rem]"
            />
          )
        ) : html || text ? (
          isXmlDoc && text ? (
            <div className="report-doc-text">
              <XmlTreeView
                xml={text}
                searchQuery={searchQuery}
                activeMatchIndex={activeIndex}
                onMatchesChange={handleXmlMatchesChange}
                onViewAsHtml={handleViewXmlAsHtml}
              />
            </div>
          ) : isJsonDoc && text ? (
            <div className="report-doc-text">
              <JsonTreeView
                json={text}
                searchQuery={searchQuery}
                activeMatchIndex={activeIndex}
                onMatchesChange={handleXmlMatchesChange}
              />
            </div>
          ) : isPlainTextOnlyDoc && text ? (
            <div className="report-doc-text">
              <pre className="report-tree-raw">{text}</pre>
            </div>
          ) : (
            <article ref={articleRef} className="report-prose" />
          )
        ) : null}
      </div>
    </section>
  )
})

function mergeChunkFacts(
  prev: ChunkFactsEntry[] | null,
  next: ChunkFactsEntry[],
): ChunkFactsEntry[] {
  if (!prev || prev.length === 0) return next
  const prevByIndex = new Map(prev.map((entry) => [entry.index, entry]))
  return next.map((entry) => {
    const old = prevByIndex.get(entry.index)
    if (
      old &&
      old.facts.length === entry.facts.length &&
      old.error === entry.error &&
      old.textHash === entry.textHash &&
      old.facts.every(
        (fact, i) =>
          fact.statement === entry.facts[i]?.statement && fact.quote === entry.facts[i]?.quote,
      )
    ) {
      return old
    }
    return entry
  })
}

function DocTabButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={cn('pane-tab', active && 'pane-tab-active')}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function inferDocumentKind(filename: string, content?: string): DocumentKind {
  return resolveDocumentKind(filename, content)
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

function extractLegacyRawText(html: string): string | null {
  const match = html.match(/<pre class="report-raw">([\s\S]*)<\/pre>/i)
  if (!match) return null
  return decodeHtmlEntities(match[1])
}

/** Map API payload to pane state; infer kind when missing (legacy API). */
function normalizeDocumentResponse(
  filename: string,
  doc: FilingDocumentResponse,
): { kind: DocumentKind; html: string | null; text: string | null } {
  let text = doc.text ?? null
  if (!text && doc.html) {
    text = extractLegacyRawText(doc.html) ?? doc.html
  }
  const raw = text ?? doc.html ?? ''
  let kind = doc.kind ?? inferDocumentKind(filename, raw || undefined)

  if (kind === 'xml' && raw && looksLikeHtml(raw)) {
    kind = 'html'
  }

  if (kind === 'xml' || kind === 'text') {
    return { kind, html: null, text }
  }

  return { kind, html: doc.html ?? text, text: null }
}

function mockDocument(
  filing: Filing,
  companyName: string,
  filename?: string,
): { kind: DocumentKind; html?: string; text?: string } {
  const docName = filename ?? filing.primary_document ?? 'document.htm'
  if (/\.(xml|xsd)$/i.test(docName)) {
    return { kind: 'xml', text: mockXmlBody(docName) }
  }
  if (/\.json$/i.test(docName)) {
    return { kind: 'text', text: mockJsonBody() }
  }
  return { kind: 'html', html: mockReportBody(filing, companyName, filename) }
}

function mockXmlBody(filename: string): string {
  return `<?xml version="1.0"?>
<ownershipDocument>
  <schemaVersion>X0306</schemaVersion>
  <documentType>4</documentType>
  <periodOfReport>2024-08-01</periodOfReport>
  <issuer>
    <issuerCik>0000320193</issuerCik>
    <issuerName>Apple Inc.</issuerName>
    <issuerTradingSymbol>AAPL</issuerTradingSymbol>
  </issuer>
  <reportingOwner>
    <reportingOwnerId>
      <rptOwnerCik>0001214128</rptOwnerCik>
      <rptOwnerName>Example Officer</rptOwnerName>
    </reportingOwnerId>
    <reportingOwnerRelationship>
      <isDirector>0</isDirector>
      <isOfficer>1</isOfficer>
      <officerTitle>Senior Vice President</officerTitle>
    </reportingOwnerRelationship>
  </reportingOwner>
  <nonDerivativeTable>
    <nonDerivativeTransaction>
      <securityTitle><value>Common Stock</value></securityTitle>
      <transactionDate><value>2024-07-30</value></transactionDate>
      <transactionShares><value>5000</value></transactionShares>
    </nonDerivativeTransaction>
  </nonDerivativeTable>
  <!-- mock excerpt: ${filename} -->
</ownershipDocument>`
}

function mockJsonBody(): string {
  return JSON.stringify(
    { accession: '0000320193-25-000073', form: '10-Q', status: 'mock' },
    null,
    2,
  )
}

function extractBody(html: string): string {
  const match = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)
  return match?.[1]?.trim() ?? html
}

function prepareReportLinks(root: HTMLElement) {
  root.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((anchor) => {
    const href = anchor.getAttribute('href')
    if (!href || href.startsWith('#')) return
    anchor.target = '_blank'
    anchor.rel = 'noopener noreferrer'
  })
}

function escapeAttr(value: string): string {
  return typeof CSS !== 'undefined' && 'escape' in CSS ? CSS.escape(value) : value
}

function findReportAnchorTarget(root: HTMLElement, hash: string): HTMLElement | null {
  const id = decodeURIComponent(hash.replace(/^#/, ''))
  if (!id) return null
  return (
    root.querySelector<HTMLElement>(`#${escapeAttr(id)}`) ??
    root.querySelector<HTMLElement>(`a[name="${escapeAttr(id)}"], [name="${escapeAttr(id)}"]`)
  )
}

function scrollToReportAnchor(
  container: HTMLElement,
  root: HTMLElement,
  hash: string,
): void {
  const target = findReportAnchorTarget(root, hash)
  if (!target) return

  const top =
    target.getBoundingClientRect().top -
    container.getBoundingClientRect().top +
    container.scrollTop -
    24
  container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
}

function extractSameFilingFilename(href: string, accession: string | undefined): string | null {
  if (!accession) return null
  const accn = accession.replace(/-/g, '')
  const marker = `/${accn}/`
  const idx = href.indexOf(marker)
  if (idx === -1) return null
  const filename = href.slice(idx + marker.length).split(/[#?]/)[0]
  if (!filename || filename.includes('..')) return null
  return decodeURIComponent(filename)
}
