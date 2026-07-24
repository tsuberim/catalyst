import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { Mic, Newspaper } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { TimelineItem } from '@/lib/types'
import { PaneEmptyState } from '@/components/pane-empty-state'
import { PaneLoading } from '@/components/pane-loading'

export type EventsPaneHandle = {
  focusPanel: () => void
  getVisibleAccessions: () => string[]
}

type EventsPaneProps = {
  events: TimelineItem[]
  activeTranscriptId: number | null
  activeNewsId: number | null
  onSelectTranscript: (id: number) => void
  onSelectNews: (id: number) => void
  loading?: boolean
}

export const EventsPane = forwardRef<EventsPaneHandle, EventsPaneProps>(function EventsPane(
  {
    events,
    activeTranscriptId,
    activeNewsId,
    onSelectTranscript,
    onSelectNews,
    loading = false,
  },
  ref,
) {
  const sectionRef = useRef<HTMLElement>(null)
  const rowRefs = useRef<Map<number, HTMLButtonElement>>(new Map())

  useImperativeHandle(ref, () => ({
    focusPanel: () => sectionRef.current?.focus({ preventScroll: true }),
    getVisibleAccessions: () => [],
  }))

  useEffect(() => {
    const activeId = activeTranscriptId ?? activeNewsId
    if (activeId == null) return
    rowRefs.current.get(activeId)?.scrollIntoView({ block: 'nearest' })
  }, [activeTranscriptId, activeNewsId])

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      className="flex h-full min-h-0 min-w-0 flex-col outline-none focus-visible:ring-1 focus-visible:ring-tape/30"
      aria-label="News timeline"
    >
      <div className="min-h-0 flex-1 overflow-auto">
        {loading && !events.length ? (
          <PaneLoading label="Loading news…" />
        ) : events.length ? (
          <ul className="divide-y divide-border/30">
            {events.map((item) => {
              if (item.type === 'transcript') {
                const active = activeTranscriptId === item.id
                const label =
                  item.quarter != null && item.year != null
                    ? `Q${item.quarter} ${item.year}`
                    : 'Transcript'
                return (
                  <li key={`transcript-${item.id}`}>
                    <button
                      type="button"
                      ref={(el) => {
                        if (el) rowRefs.current.set(item.id, el)
                        else rowRefs.current.delete(item.id)
                      }}
                      className={cn(
                        'pane-row-hover flex w-full items-start gap-2.5 px-3 py-2 text-left',
                        active && 'filing-row-active',
                      )}
                      onClick={() => onSelectTranscript(item.id)}
                    >
                      <Mic className="mt-0.5 size-3.5 shrink-0 text-violet-400/80" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono text-[12px] tabular-nums text-tape">
                            {item.date}
                          </span>
                          <span className="rounded bg-muted/50 px-1 py-px font-mono text-[9px] tracking-wider text-muted-foreground uppercase">
                            {label}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-foreground/90">
                          {item.title}
                        </p>
                      </div>
                    </button>
                  </li>
                )
              }

              const active = activeNewsId === item.id
              return (
                <li key={`news-${item.id}`}>
                  <button
                    type="button"
                    ref={(el) => {
                      if (el) rowRefs.current.set(item.id, el)
                      else rowRefs.current.delete(item.id)
                    }}
                    className={cn(
                      'pane-row-hover flex w-full items-start gap-2.5 px-3 py-2 text-left',
                      active && 'filing-row-active',
                    )}
                    onClick={() => onSelectNews(item.id)}
                  >
                    <Newspaper className="mt-0.5 size-3.5 shrink-0 text-amber-400/80" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-[12px] tabular-nums text-tape">
                          {item.date}
                        </span>
                        <span className="rounded bg-muted/50 px-1 py-px font-mono text-[9px] tracking-wider text-muted-foreground uppercase">
                          News
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-foreground/90">
                        {item.title}
                      </p>
                      {item.summary ? (
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                          {item.summary}
                        </p>
                      ) : null}
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <PaneEmptyState
            icon={Newspaper}
            title="No news or transcripts"
            hint="Open a synced ticker to load Finnhub news. Transcripts require a Finnhub premium API plan."
          />
        )}
      </div>
    </section>
  )
})
