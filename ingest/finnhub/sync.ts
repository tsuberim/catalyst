import { fetchCompanyNews, fetchTranscriptsList, hasFinnhubKey } from './client.ts'
import type { EventRow, FinnhubNewsItem, FinnhubTranscriptListItem } from './types.ts'
import { getRepo } from '../sec/db.ts'
import { cikPad } from '../sec/paths.ts'

const SYNC_TTL_MS = 60 * 60 * 1000

function formatDate(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function newsToRow(cik: string, item: FinnhubNewsItem): EventRow {
  const published = new Date(item.datetime * 1000).toISOString()
  return {
    cik,
    source: 'finnhub',
    kind: 'news',
    external_id: String(item.id),
    title: item.headline,
    summary: item.summary || null,
    url: item.url || null,
    published_at: published,
    raw_json: JSON.stringify(item),
  }
}

function transcriptToRow(cik: string, item: FinnhubTranscriptListItem): EventRow {
  const published = item.time ? `${item.time}T12:00:00.000Z` : new Date().toISOString()
  const quarter = item.quarter ?? null
  const year = item.year ?? null
  const title =
    item.title?.trim() ||
    (quarter != null && year != null ? `Q${quarter} ${year} Earnings Call` : 'Earnings Call')
  return {
    cik,
    source: 'finnhub',
    kind: 'transcript',
    external_id: item.id,
    title,
    summary: quarter != null && year != null ? `Q${quarter} ${year}` : null,
    url: null,
    published_at: published,
    raw_json: JSON.stringify(item),
  }
}

function shouldSync(cik: string): boolean {
  const repo = getRepo()
  const last = repo.getMeta(`finnhub_sync:${cik}`)
  if (!last) return true
  const ts = Date.parse(last)
  return Number.isNaN(ts) || Date.now() - ts > SYNC_TTL_MS
}

export async function syncFinnhubEvents(cik: string, ticker: string): Promise<number> {
  if (!hasFinnhubKey()) return 0
  const padded = cikPad(cik)
  if (!shouldSync(padded)) return 0

  const to = new Date()
  const from = new Date(to)
  from.setFullYear(from.getFullYear() - 1)

  const [news, transcripts] = await Promise.all([
    fetchCompanyNews(ticker, formatDate(from), formatDate(to)),
    fetchTranscriptsList(ticker).catch(() => [] as FinnhubTranscriptListItem[]),
  ])
  const rows = [
    ...news.map((item) => newsToRow(padded, item)),
    ...transcripts.map((item) => transcriptToRow(padded, item)),
  ]
  getRepo().upsertEvents(rows)
  getRepo().setMeta(`finnhub_sync:${padded}`, new Date().toISOString())
  return rows.length
}

/** @deprecated use syncFinnhubEvents */
export const syncFinnhubNews = syncFinnhubEvents
