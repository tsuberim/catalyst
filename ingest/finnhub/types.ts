/** Finnhub /stock/transcripts/list item */
export type FinnhubTranscriptListItem = {
  id: string
  quarter?: number
  year?: number
  title?: string
  time?: string
}

/** Finnhub /stock/transcripts speaker segment */
export type FinnhubTranscriptSegment = {
  name?: string
  speech?: string[]
}

/** Finnhub /stock/transcripts response */
export type FinnhubTranscript = {
  symbol?: string
  quarter?: number
  year?: number
  time?: string
  transcript?: FinnhubTranscriptSegment[]
  audio?: string
}

/** Finnhub company-news item */
export type FinnhubNewsItem = {
  category: string
  datetime: number
  headline: string
  id: number
  image: string
  related: string
  source: string
  summary: string
  url: string
}

export type EventRow = {
  cik: string
  source: string
  kind: string
  external_id: string
  title: string
  summary: string | null
  url: string | null
  published_at: string
  raw_json: string | null
}
