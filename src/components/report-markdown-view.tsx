import { forwardRef } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { ChunkFactsEntry, MarkdownChunk } from '@/lib/types'
import { cn } from '@/lib/utils'

type ReportMarkdownViewProps = {
  markdown: string
  chunks?: MarkdownChunk[] | null
  showChunks?: boolean
  chunkFacts?: ChunkFactsEntry[] | null
  showFacts?: boolean
  onViewFact?: (chunkNumber: number, quote: string) => void
}


function ChunkDivider({ index }: { index: number }) {
  return (
    <div className="chunk-divider" role="separator" aria-label={`Chunk ${index + 1}`}>
      <span className="chunk-divider-label">chunk {index + 1}</span>
    </div>
  )
}

function ChunkFactsList({
  facts,
  chunkNumber,
  onViewFact,
}: {
  facts: ChunkFactsEntry['facts']
  chunkNumber: number
  onViewFact?: (chunkNumber: number, quote: string) => void
}) {
  if (facts.length === 0) return null
  return (
    <ul className="chunk-facts" aria-label="Extracted facts">
      {facts.map((fact, i) => {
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

        return (
          <li key={i} className="chunk-facts-item">
            {onViewFact ? (
              <button
                type="button"
                className={cn('chunk-facts-link', 'chunk-facts-body')}
                onClick={() => onViewFact(chunkNumber, fact.quote)}
                title="Jump to quote in source"
              >
                {body}
              </button>
            ) : (
              <div className="chunk-facts-body">{body}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** Map embedding chunks to non-overlapping line ranges for display. */
function displaySegments(chunks: MarkdownChunk[]) {
  let lastRenderedLine = 0
  return chunks.map((chunk, i) => {
    const showDividerBefore = i > 0
    if (i === 0) {
      lastRenderedLine = chunk.endLine
      return { chunk, showDividerBefore, startLine: chunk.startLine, endLine: chunk.endLine }
    }

    const startLine = Math.max(chunk.startLine, lastRenderedLine + 1)
    const endLine = chunk.endLine
    if (startLine <= endLine) {
      lastRenderedLine = endLine
      return { chunk, showDividerBefore, startLine, endLine }
    }

    return { chunk, showDividerBefore, startLine: chunk.startLine, endLine: chunk.startLine - 1 }
  })
}

export const ReportMarkdownView = forwardRef<HTMLElement, ReportMarkdownViewProps>(
  function ReportMarkdownView(
    { markdown, chunks, showChunks = true, chunkFacts, showFacts = false, onViewFact },
    ref,
  ) {
  const useChunkLayout =
    (showChunks || (showFacts && chunkFacts != null && chunkFacts.length > 0)) &&
    chunks != null &&
    chunks.length > 0

  const factsByIndex = new Map<number, ChunkFactsEntry['facts']>()
  if (showFacts && chunkFacts) {
    for (const entry of chunkFacts) {
      factsByIndex.set(entry.index, entry.facts)
    }
  }

  if (!useChunkLayout) {
    return (
      <article ref={ref} className="report-markdown px-4 py-5">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
      </article>
    )
  }

  const lines = markdown.split('\n')
  const segments = displaySegments(chunks)

  return (
    <article
      ref={ref}
      className={cn('report-markdown px-4 py-5', showChunks && 'report-markdown-chunked')}
    >
      {segments.map(({ chunk, showDividerBefore, startLine, endLine }) => {
        const segmentText =
          startLine <= endLine ? lines.slice(startLine - 1, endLine).join('\n') : ''

        return (
          <div
            key={chunk.index}
            id={`chunk-${chunk.index + 1}`}
            className="report-markdown-chunk"
            data-chunk={chunk.index + 1}
          >
            {showChunks && showDividerBefore ? <ChunkDivider index={chunk.index} /> : null}
            {showFacts && factsByIndex.has(chunk.index) ? (
              <ChunkFactsList
                facts={factsByIndex.get(chunk.index)!}
                chunkNumber={chunk.index + 1}
                onViewFact={onViewFact}
              />
            ) : null}
            {segmentText ? (
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{segmentText}</ReactMarkdown>
            ) : null}
          </div>
        )
      })}
    </article>
  )
  },
)
