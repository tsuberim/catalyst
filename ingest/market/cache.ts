import { getDb } from '../sec/db.ts'
import type { MarketQuote, MarketRange } from './types.ts'
import { fetchMarketQuote, marketCacheTtlMs } from './fetch.ts'

function cacheKey(ticker: string, range: MarketRange): string {
  return `${ticker.toUpperCase()}:${range}`
}

let tableReady = false

function ensureTable(): void {
  if (tableReady) return
  getDb().exec(`
    CREATE TABLE IF NOT EXISTS market_cache (
      ticker TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );
  `)
  tableReady = true
}

function readCache(ticker: string, range: MarketRange): MarketQuote | null {
  ensureTable()
  const row = getDb()
    .prepare(`SELECT data_json, fetched_at FROM market_cache WHERE ticker = ?`)
    .get(cacheKey(ticker, range)) as { data_json: string; fetched_at: string } | undefined

  if (!row) return null

  const age = Date.now() - Date.parse(row.fetched_at)
  if (age > marketCacheTtlMs()) return null

  try {
    const parsed = JSON.parse(row.data_json) as MarketQuote
    return { ...parsed, cached: true }
  } catch {
    return null
  }
}

function writeCache(quote: MarketQuote, range: MarketRange): void {
  ensureTable()
  getDb()
    .prepare(
      `INSERT OR REPLACE INTO market_cache (ticker, data_json, fetched_at) VALUES (?, ?, ?)`,
    )
    .run(cacheKey(quote.ticker, range), JSON.stringify(quote), quote.fetchedAt)
}

export async function getMarketQuote(ticker: string, range: MarketRange = '1mo'): Promise<MarketQuote> {
  const symbol = ticker.trim().toUpperCase()
  if (!symbol) throw new Error('Ticker required')

  const cached = readCache(symbol, range)
  if (cached) return cached

  const quote = await fetchMarketQuote(symbol, range)
  writeCache(quote, range)
  return quote
}
