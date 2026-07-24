import YahooFinance from 'yahoo-finance2'
import type { MarketHistoryPoint, MarketQuote, MarketRange } from './types.ts'

const RANGE_MONTHS: Record<MarketRange, number> = {
  '1mo': 1,
  '3mo': 3,
  '6mo': 6,
  '1y': 12,
}

const yahooFinance = new YahooFinance({ suppressNotices: ['yahooSurvey'] })

const CACHE_TTL_MS = 10 * 60 * 1000

export function marketCacheTtlMs(): number {
  return CACHE_TTL_MS
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function isoDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

async function fetchHistory(ticker: string, range: MarketRange): Promise<MarketHistoryPoint[]> {
  const period1 = new Date()
  period1.setMonth(period1.getMonth() - RANGE_MONTHS[range])

  try {
    const chart = await yahooFinance.chart(ticker, {
      period1: isoDate(period1),
      period2: isoDate(new Date()),
      interval: '1d',
    })

    return (chart.quotes ?? [])
      .map((row) => {
        const rowAdj = (row as { adjclose?: unknown; adjClose?: unknown }).adjclose
          ?? (row as { adjClose?: unknown }).adjClose
        const close = num(rowAdj) ?? num(row.close)
        if (close == null || !row.date) return null
        return { date: isoDate(new Date(row.date)), close }
      })
      .filter((row): row is MarketHistoryPoint => row != null)
  } catch {
    return []
  }
}

export async function fetchMarketQuote(ticker: string, range: MarketRange = '1mo'): Promise<MarketQuote> {
  const symbol = ticker.trim().toUpperCase()
  const [quote, history] = await Promise.all([
    yahooFinance.quote(symbol),
    fetchHistory(symbol, range),
  ])

  if (!quote) {
    throw new Error(`No market data for ${symbol}`)
  }

  const price = num(quote.regularMarketPrice)
  if (price == null) {
    throw new Error(`Price unavailable for ${symbol}`)
  }

  const change = num(quote.regularMarketChange) ?? 0
  const changePercent = num(quote.regularMarketChangePercent) ?? 0

  const today = isoDate(new Date())
  const chartHistory = [...history]
  const last = chartHistory[chartHistory.length - 1]
  if (!last || last.date !== today) {
    chartHistory.push({ date: today, close: price })
  } else {
    chartHistory[chartHistory.length - 1] = { date: today, close: price }
  }

  return {
    ticker: symbol,
    currency: quote.currency ?? 'USD',
    price,
    change,
    changePercent,
    previousClose: num(quote.regularMarketPreviousClose) ?? price - change,
    open: num(quote.regularMarketOpen) ?? price,
    dayLow: num(quote.regularMarketDayLow) ?? price,
    dayHigh: num(quote.regularMarketDayHigh) ?? price,
    volume: num(quote.regularMarketVolume) ?? 0,
    marketCap: num(quote.marketCap),
    fiftyTwoWeekLow: num(quote.fiftyTwoWeekLow),
    fiftyTwoWeekHigh: num(quote.fiftyTwoWeekHigh),
    exchange: quote.fullExchangeName ?? quote.exchange ?? null,
    marketState: quote.marketState ?? null,
    fetchedAt: new Date().toISOString(),
    cached: false,
    history: chartHistory,
  }
}
