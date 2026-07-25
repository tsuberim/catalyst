import { useCallback, useMemo, useState } from 'react'
import { AlertCircle, Check, ChevronDown, ChevronRight, Copy, Loader2, Sparkles } from 'lucide-react'
import type { ChunkFactsEntry, ExtractedFact, FactExtractionStats, MarkdownChunk } from '@/lib/types'
import { JsonTreeView } from '@/components/json-tree-view'
import { PaneEmptyState } from '@/components/pane-empty-state'
import { PaneLoading } from '@/components/pane-loading'
import { cn } from '@/lib/utils'

type FactsViewMode = 'formatted' | 'json'

type FlatFactRecord = {
  id: string
  chunkIndex: number
  headerPath?: string[]
  fact: ExtractedFact
}

type ReportFactsViewProps = {
  chunks: MarkdownChunk[] | null
  chunkFacts: ChunkFactsEntry[] | null
  loading: boolean
  extracting?: boolean
  progress?: { completed: number; total: number } | null
  stats?: FactExtractionStats | null
  model?: string | null
  error: string | null
  onViewChunk?: (chunkNumber: number) => void
  onViewFact?: (chunkNumber: number, quote: string) => void
}

function emptyFactsHint(stats?: FactExtractionStats | null, model?: string | null): string {
  if (!stats) {
    return 'Chunks were processed but no numeric or textual facts were extracted.'
  }
  if (stats.llmEmpty > stats.extracted && stats.llmEmpty > 0) {
    const alt = model?.includes('llama') ? ' Try FACT_EXTRACT_MODEL=qwen2.5:3b.' : ''
    return `Ollama returned empty fact lists for ${stats.llmEmpty} chunk(s). The model may be too small for structured JSON.${alt}`
  }
  if (stats.rejectedQuote > stats.extracted && stats.rejectedQuote > 0) {
    return `${stats.rejectedQuote} candidate fact(s) were rejected because quotes could not be matched to source text.`
  }
  if (stats.rejectedVerbatim > stats.extracted && stats.rejectedVerbatim > 0) {
    return `${stats.rejectedVerbatim} candidate fact(s) were rejected because statements copied quote text instead of distilling analytical insight.`
  }
  if (stats.rejectedInference > stats.extracted && stats.rejectedInference > 0) {
    return `${stats.rejectedInference} candidate fact(s) were rejected because statements inferred conclusions not supported by the quote (e.g. dominance or market share without explicit source text).`
  }
  if (stats.rejectedPeriod > stats.extracted && stats.rejectedPeriod > 0) {
    return `${stats.rejectedPeriod} candidate fact(s) were rejected because period values were not in a canonical format (e.g. FY2025-Q3, FY2024, 2025-10-17).`
  }
  return 'Chunks were processed but no numeric or textual facts were extracted.'
}

function formatHeaderPath(path: string[]): string {
  return path.length > 0 ? path.join(' › ') : 'Untitled section'
}

function factId(chunkIndex: number, factIndex: number, fact: ExtractedFact): string {
  return `${chunkIndex}:${factIndex}:${fact.statement}:${fact.quote}`
}

function buildFlatFacts(
  chunkFacts: ChunkFactsEntry[] | null,
  chunks: MarkdownChunk[] | null,
): FlatFactRecord[] {
  if (!chunkFacts) return []
  const chunksByIndex = new Map(chunks?.map((chunk) => [chunk.index, chunk]) ?? [])
  const flat: FlatFactRecord[] = []
  for (const entry of chunkFacts) {
    const chunk = chunksByIndex.get(entry.index)
    const headerPath = chunk?.headerPath.length ? chunk.headerPath : undefined
    entry.facts.forEach((fact, factIndex) => {
      flat.push({
        id: factId(entry.index, factIndex, fact),
        chunkIndex: entry.index,
        headerPath,
        fact,
      })
    })
  }
  return flat
}

function flatFactToJson(record: FlatFactRecord): Record<string, unknown> {
  const { chunkIndex, headerPath, fact } = record
  return {
    chunkIndex,
    ...(headerPath ? { headerPath } : {}),
    ...fact,
  }
}

function FactBullet({
  fact,
  chunkNumber,
  onViewFact,
}: {
  fact: ExtractedFact
  chunkNumber: number
  onViewFact?: (chunkNumber: number, quote: string) => void
}) {
  const body = (
    <>
      <div className="chunk-facts-head">
        <span className="chunk-facts-statement">{fact.statement}</span>
        {fact.kind === 'number' ? (
          <span className="chunk-facts-meta tabular-nums">
            {fact.value} {fact.unit}
            {fact.period ? ` · ${fact.period}` : ''}
          </span>
        ) : null}
      </div>
      <blockquote className="chunk-facts-quote">{fact.quote}</blockquote>
    </>
  )

  if (!onViewFact) {
    return (
      <li className="chunk-facts-item">
        <div className="chunk-facts-body">{body}</div>
      </li>
    )
  }

  return (
    <li className="chunk-facts-item">
      <button
        type="button"
        className={cn('chunk-facts-link', 'chunk-facts-body')}
        onClick={() => onViewFact(chunkNumber, fact.quote)}
        title="Jump to quote in source"
      >
        {body}
      </button>
    </li>
  )
}

function FactsViewToolbar({
  viewMode,
  onViewModeChange,
  onCopy,
  copied,
  showCopy,
}: {
  viewMode: FactsViewMode
  onViewModeChange: (mode: FactsViewMode) => void
  onCopy?: () => void
  copied?: boolean
  showCopy?: boolean
}) {
  return (
    <div className="report-facts-toolbar sticky top-0 z-10 flex items-center gap-1 border-b border-border/40 bg-background/95 px-3 py-1.5 backdrop-blur-sm">
      <button
        type="button"
        className={cn('pane-tab', viewMode === 'formatted' && 'pane-tab-active')}
        onClick={() => onViewModeChange('formatted')}
        aria-pressed={viewMode === 'formatted'}
      >
        Formatted
      </button>
      <button
        type="button"
        className={cn('pane-tab', viewMode === 'json' && 'pane-tab-active')}
        onClick={() => onViewModeChange('json')}
        aria-pressed={viewMode === 'json'}
      >
        JSON
      </button>
      {showCopy && onCopy ? (
        <button
          type="button"
          className="report-facts-json-copy ml-auto"
          onClick={onCopy}
          aria-label="Copy JSON"
          title="Copy JSON"
        >
          {copied ? <Check className="size-3" aria-hidden /> : <Copy className="size-3" aria-hidden />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      ) : null}
    </div>
  )
}

function FactsJsonList({ facts }: { facts: FlatFactRecord[] }) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())

  const toggle = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  if (facts.length === 0) {
    return (
      <p className="px-4 py-5 font-mono text-[11px] text-muted-foreground">
        No facts extracted yet.
      </p>
    )
  }

  return (
    <div className="report-facts-json-list">
      {facts.map((record) => {
        const isExpanded = expanded.has(record.id)
        const json = JSON.stringify(flatFactToJson(record), null, 2)
        const headerLabel = record.headerPath?.length
          ? formatHeaderPath(record.headerPath)
          : null

        return (
          <div key={record.id} className="report-facts-json-item">
            <button
              type="button"
              className="report-facts-json-item-head"
              onClick={() => toggle(record.id)}
              aria-expanded={isExpanded}
            >
              {isExpanded ? (
                <ChevronDown className="size-3 shrink-0" aria-hidden />
              ) : (
                <ChevronRight className="size-3 shrink-0" aria-hidden />
              )}
              <span className="report-facts-json-item-chunk">chunk {record.chunkIndex + 1}</span>
              <span className="report-facts-json-item-statement">{record.fact.statement}</span>
              {headerLabel ? (
                <span className="report-facts-json-item-path">{headerLabel}</span>
              ) : null}
            </button>
            {isExpanded ? (
              <div className="report-facts-json-panel">
                <JsonTreeView json={json} />
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

function ExtractionProgressBanner({
  progress,
}: {
  progress: { completed: number; total: number }
}) {
  const pct =
    progress.total > 0 ? Math.round((progress.completed / progress.total) * 100) : 0
  return (
    <div
      className="report-facts-progress sticky top-0 z-10 border-b border-border/40 bg-background/95 px-4 py-2 backdrop-blur-sm"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
        <Loader2 className="size-3.5 shrink-0 animate-spin text-tape" aria-hidden />
        <span>
          Extracting {progress.completed} / {progress.total} chunks
        </span>
        <span className="ml-auto tabular-nums text-tape">{pct}%</span>
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-border/40">
        <div
          className="h-full rounded-full bg-tape transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

export function ReportFactsView({
  chunks,
  chunkFacts,
  loading,
  extracting = false,
  progress = null,
  stats = null,
  model = null,
  error,
  onViewChunk,
  onViewFact,
}: ReportFactsViewProps) {
  const [viewMode, setViewMode] = useState<FactsViewMode>('formatted')
  const [copied, setCopied] = useState(false)

  const flatFacts = useMemo(() => buildFlatFacts(chunkFacts, chunks), [chunkFacts, chunks])

  const factsJson = useMemo(
    () => (flatFacts.length > 0 ? JSON.stringify(flatFacts.map(flatFactToJson), null, 2) : '[]'),
    [flatFacts],
  )

  const handleCopyJson = useCallback(async () => {
    if (!factsJson) return
    try {
      await navigator.clipboard.writeText(factsJson)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      /* clipboard denied */
    }
  }, [factsJson])

  const toolbar = (
    <FactsViewToolbar
      viewMode={viewMode}
      onViewModeChange={setViewMode}
      onCopy={() => void handleCopyJson()}
      copied={copied}
      showCopy={viewMode === 'json'}
    />
  )

  if (loading) {
    const label =
      progress && progress.total > 0
        ? `Extracting ${progress.completed} / ${progress.total} chunks…`
        : 'Extracting facts…'
    return (
      <div className="report-facts">
        {extracting && progress ? <ExtractionProgressBanner progress={progress} /> : null}
        {toolbar}
        <PaneLoading label={label} light className="min-h-[12rem]" />
      </div>
    )
  }

  if (error) {
    return (
      <PaneEmptyState
        icon={AlertCircle}
        title="Could not extract facts"
        hint={error}
        className="report-doc-status min-h-[12rem]"
      />
    )
  }

  const chunksByIndex = new Map(chunks?.map((chunk) => [chunk.index, chunk]) ?? [])
  const entries = chunkFacts?.filter((entry) => entry.facts.length > 0 || entry.error) ?? []
  const hasChunkData = Boolean(chunkFacts && chunkFacts.length > 0)

  if (!hasChunkData && !extracting) {
    return (
      <div className="report-facts">
        {toolbar}
        <PaneEmptyState
          icon={Sparkles}
          title="No facts extracted"
          hint="Ollama returned no chunk facts for this document."
          className="report-doc-status min-h-[12rem]"
        />
      </div>
    )
  }

  if (entries.length === 0 && !extracting && viewMode !== 'json') {
    return (
      <div className="report-facts">
        {toolbar}
        <PaneEmptyState
          icon={Sparkles}
          title="No facts found"
          hint={emptyFactsHint(stats, model)}
          className="report-doc-status min-h-[12rem]"
        />
      </div>
    )
  }

  return (
    <div className="report-facts">
      {extracting && progress ? <ExtractionProgressBanner progress={progress} /> : null}
      {toolbar}
      <div className="report-facts-content">
        {viewMode === 'json' ? (
          <FactsJsonList facts={flatFacts} />
        ) : (
          <div className="px-4 py-5">
            {entries.length === 0 && extracting && progress ? (
              <p className="font-mono text-[11px] text-muted-foreground">
                Cached chunks loaded — waiting for first extracted facts…
              </p>
            ) : null}
            {entries.map((entry) => {
              const chunk = chunksByIndex.get(entry.index)
              const headerPath = chunk ? formatHeaderPath(chunk.headerPath) : null

              return (
                <section key={entry.index} className="report-facts-chunk" data-chunk={entry.index + 1}>
                  <header className="report-facts-chunk-header">
                    {onViewChunk ? (
                      <button
                        type="button"
                        className="report-facts-chunk-link"
                        onClick={() => onViewChunk(entry.index + 1)}
                        title="View chunk in Markdown"
                      >
                        chunk {entry.index + 1}
                      </button>
                    ) : (
                      <span className="report-facts-chunk-num">chunk {entry.index + 1}</span>
                    )}
                    {headerPath ? (
                      <span className="report-facts-chunk-path">{headerPath}</span>
                    ) : null}
                    {onViewChunk ? (
                      <button
                        type="button"
                        className="report-facts-chunk-goto ml-auto"
                        onClick={() => onViewChunk(entry.index + 1)}
                      >
                        View in markdown
                      </button>
                    ) : null}
                  </header>
                  {entry.error ? (
                    <p className="report-facts-chunk-error font-mono text-[11px] text-muted-foreground">
                      {entry.error}
                    </p>
                  ) : (
                    <ul className="chunk-facts" aria-label={`Facts for chunk ${entry.index + 1}`}>
                      {entry.facts.map((fact, i) => (
                        <FactBullet
                          key={factId(entry.index, i, fact)}
                          fact={fact}
                          chunkNumber={entry.index + 1}
                          onViewFact={onViewFact}
                        />
                      ))}
                    </ul>
                  )}
                </section>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
