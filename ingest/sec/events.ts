import { syncFinnhubEvents } from '../finnhub/sync.ts'
import { getRepo } from './db.ts'
import { cikPad } from './paths.ts'
import type { TimelineItem } from './types.ts'

export async function listTimeline(
  cikOrTicker: string,
  opts: { from?: string; to?: string; limit?: number } = {},
): Promise<TimelineItem[]> {
  const company = getRepo().getCompany(cikOrTicker)
  if (!company) return []

  const ticker = company.ticker ?? company.tickers[0]
  if (ticker) {
    try {
      await syncFinnhubEvents(company.cik, ticker)
    } catch {
      /* keep cached events on fetch failure */
    }
  }

  const padded = cikPad(company.cik)
  const limit = opts.limit ?? 200
  const rows = getRepo().listEvents(padded, { from: opts.from, to: opts.to, limit })

  const items: TimelineItem[] = rows.map((row) => {
    if (row.kind === 'transcript') {
      let quarter: number | null = null
      let year: number | null = null
      if (row.raw_json) {
        try {
          const meta = JSON.parse(row.raw_json) as { quarter?: number; year?: number }
          quarter = meta.quarter ?? null
          year = meta.year ?? null
        } catch {
          /* ignore corrupt raw_json */
        }
      }
      return {
        type: 'transcript',
        date: row.published_at.slice(0, 10),
        id: row.id,
        title: row.title,
        quarter,
        year,
        published_at: row.published_at,
      }
    }
    return {
      type: 'news',
      date: row.published_at.slice(0, 10),
      id: row.id,
      source: row.source,
      title: row.title,
      summary: row.summary,
      url: row.url,
      published_at: row.published_at,
    }
  })

  return items.sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit)
}
