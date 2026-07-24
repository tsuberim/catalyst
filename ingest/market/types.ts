export type MarketRange = '1mo' | '3mo' | '6mo' | '1y'

export const MARKET_RANGES: MarketRange[] = ['1mo', '3mo', '6mo', '1y']

export type MarketHistoryPoint = {
  date: string
  close: number
}

export type MarketQuote = {
  ticker: string
  currency: string
  price: number
  change: number
  changePercent: number
  previousClose: number
  open: number
  dayLow: number
  dayHigh: number
  volume: number
  marketCap: number | null
  fiftyTwoWeekLow: number | null
  fiftyTwoWeekHigh: number | null
  exchange: string | null
  marketState: string | null
  fetchedAt: string
  cached: boolean
  history: MarketHistoryPoint[]
}
