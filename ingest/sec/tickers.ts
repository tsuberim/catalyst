import fs from 'node:fs'
import { secJson } from './client.ts'
import { getRepo } from './db.ts'
import { DATA_DIR, TICKERS_PATH, cikPad } from './paths.ts'
import type { TickerMapRow } from './repo.ts'
import type { SecTickerMap, TickerRow } from './types.ts'

let cache: Map<string, TickerRow> | null = null

function rowsFromSec(raw: SecTickerMap): TickerMapRow[] {
  return Object.entries(raw).map(([index, row]) => ({
    sec_index: Number(index),
    cik_str: row.cik_str,
    cik: cikPad(row.cik_str),
    ticker: row.ticker.toUpperCase(),
    title: row.title,
  }))
}

export async function loadTickers(force = false): Promise<Map<string, TickerRow>> {
  if (cache && !force) return cache

  fs.mkdirSync(DATA_DIR, { recursive: true })

  let raw: SecTickerMap
  if (!force && fs.existsSync(TICKERS_PATH)) {
    raw = JSON.parse(fs.readFileSync(TICKERS_PATH, 'utf8')) as SecTickerMap
  } else {
    raw = await secJson<SecTickerMap>(
      'https://www.sec.gov/files/company_tickers.json',
    )
    fs.writeFileSync(TICKERS_PATH, JSON.stringify(raw))
  }

  const rows = rowsFromSec(raw)
  getRepo().replaceTickerMap(rows)

  const map = new Map<string, TickerRow>()
  for (const row of rows) {
    map.set(row.ticker, { cik: row.cik, ticker: row.ticker, name: row.title })
  }
  cache = map
  return map
}

export async function resolveTicker(ticker: string): Promise<TickerRow> {
  const map = await loadTickers()
  const row = map.get(ticker.toUpperCase())
  if (!row) throw new Error(`Unknown ticker: ${ticker}`)
  return row
}

export async function searchTickers(query: string, limit = 20): Promise<TickerRow[]> {
  await loadTickers()
  return getRepo().searchTickers(query, limit)
}
