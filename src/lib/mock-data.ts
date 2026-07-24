import type { AccessionHit, Company, Concept, Fact, Filing, MacroSummary, MarketQuote, MarketRange, SubmissionFile, TickerHit, TimelineItem, XbrlFilingResponse } from './types'
import macroSnapshot from './mock-macro-snapshot.json'

export const MOCK_TICKERS: TickerHit[] = [
  { cik: '0000320193', ticker: 'AAPL', name: 'Apple Inc.' },
  { cik: '0000789019', ticker: 'MSFT', name: 'Microsoft Corp' },
  { cik: '0001652044', ticker: 'GOOGL', name: 'Alphabet Inc.' },
  { cik: '0001018724', ticker: 'AMZN', name: 'Amazon.com Inc.' },
  { cik: '0001326801', ticker: 'META', name: 'Meta Platforms Inc.' },
  { cik: '0001045810', ticker: 'NVDA', name: 'NVIDIA Corp' },
  { cik: '0001318605', ticker: 'TSLA', name: 'Tesla Inc.' },
  { cik: '0001067983', ticker: 'BRK.B', name: 'Berkshire Hathaway' },
]

export const MOCK_FILINGS: Filing[] = [
  {
    accession: '0000320193-25-000073',
    form: '10-Q',
    filing_date: '2025-05-02',
    report_date: '2025-03-29',
    primary_document: 'aapl-20250329.htm',
  },
  {
    accession: '0000320193-25-000008',
    form: '10-K',
    filing_date: '2025-01-31',
    report_date: '2024-09-28',
    primary_document: 'aapl-20240928.htm',
  },
  {
    accession: '0000320193-24-000120',
    form: '10-Q',
    filing_date: '2024-11-01',
    report_date: '2024-09-28',
    primary_document: 'aapl-20240928.htm',
  },
  {
    accession: '0000320193-24-000081',
    form: '10-Q',
    filing_date: '2024-08-02',
    report_date: '2024-06-29',
    primary_document: 'aapl-20240629.htm',
  },
  {
    accession: '0000320193-24-000069',
    form: '8-K',
    filing_date: '2024-08-01',
    report_date: null,
    primary_document: 'aapl-20240801.htm',
  },
  {
    accession: '0000320193-24-000006',
    form: '10-Q',
    filing_date: '2024-05-03',
    report_date: '2024-03-30',
    primary_document: 'aapl-20240330.htm',
  },
  {
    accession: '0000320193-23-000106',
    form: '10-K',
    filing_date: '2023-11-03',
    report_date: '2023-09-30',
    primary_document: 'aapl-20230930.htm',
  },
]

export const MOCK_EVENTS: TimelineItem[] = [
  {
    type: 'news',
    date: '2025-05-01',
    id: 9001,
    source: 'finnhub',
    title: 'Apple reports record services revenue in Q2',
    summary: 'Apple Inc. posted strong services growth as iPhone sales held steady ahead of its annual developer conference.',
    url: 'https://example.com/aapl-services-q2',
    published_at: '2025-05-01T14:30:00.000Z',
  },
  {
    type: 'transcript',
    date: '2025-05-01',
    id: 9004,
    title: 'Q2 2025 Earnings Call',
    quarter: 2,
    year: 2025,
    published_at: '2025-05-01T21:00:00.000Z',
  },
  {
    type: 'news',
    date: '2025-02-10',
    id: 9002,
    source: 'finnhub',
    title: 'Analysts raise Apple price targets after Vision Pro momentum',
    summary: 'Wall Street analysts cited early enterprise adoption of Vision Pro as a catalyst for higher estimates.',
    url: 'https://example.com/aapl-vision-pro',
    published_at: '2025-02-10T09:15:00.000Z',
  },
  {
    type: 'transcript',
    date: '2025-01-30',
    id: 9005,
    title: 'Q1 2025 Earnings Call',
    quarter: 1,
    year: 2025,
    published_at: '2025-01-30T22:00:00.000Z',
  },
  {
    type: 'news',
    date: '2024-11-15',
    id: 9003,
    source: 'finnhub',
    title: 'Apple expands AI features across iOS devices',
    summary: 'The company rolled out on-device intelligence tools to more markets, emphasizing privacy-first design.',
    url: 'https://example.com/aapl-ai-rollout',
    published_at: '2024-11-15T16:00:00.000Z',
  },
  {
    type: 'transcript',
    date: '2024-10-31',
    id: 9006,
    title: 'Q4 2024 Earnings Call',
    quarter: 4,
    year: 2024,
    published_at: '2024-10-31T21:00:00.000Z',
  },
]

export function mockEvents(): TimelineItem[] {
  return [...MOCK_EVENTS].sort((a, b) => b.date.localeCompare(a.date))
}

const RANGE_TRADING_DAYS: Record<MarketRange, number> = {
  '1mo': 22,
  '3mo': 66,
  '6mo': 132,
  '1y': 252,
}

function mockHistoryForRange(range: MarketRange, endPrice: number): MarketQuote['history'] {
  const days = RANGE_TRADING_DAYS[range]
  const points: MarketQuote['history'] = []
  const startPrice = endPrice * 0.9
  const end = new Date()
  end.setHours(12, 0, 0, 0)

  let tradingDay = 0
  for (let offset = days * 2; offset >= 0 && tradingDay < days; offset--) {
    const d = new Date(end)
    d.setDate(d.getDate() - offset)
    if (d.getDay() === 0 || d.getDay() === 6) continue

    const t = days <= 1 ? 1 : tradingDay / (days - 1)
    const trend = startPrice + (endPrice - startPrice) * t
    const wave =
      Math.sin(tradingDay / 6) * endPrice * 0.012 + Math.cos(tradingDay / 17) * endPrice * 0.006
    points.push({
      date: d.toISOString().slice(0, 10),
      close: Math.round((trend + wave) * 100) / 100,
    })
    tradingDay++
  }

  if (points.length > 0) {
    points[points.length - 1].close = endPrice
  }

  return points
}

export function mockMarketQuote(ticker = 'AAPL', range: MarketRange = '1mo'): MarketQuote {
  const price = 333
  const change = 11.34
  const changePercent = (change / (price - change)) * 100
  return {
    ticker: ticker.toUpperCase(),
    currency: 'USD',
    price,
    change,
    changePercent,
    previousClose: price - change,
    open: 328.5,
    dayLow: 326.8,
    dayHigh: 335.2,
    volume: 48_320_100,
    marketCap: 4_950_000_000_000,
    fiftyTwoWeekLow: 201.5,
    fiftyTwoWeekHigh: 335,
    exchange: 'NasdaqGS',
    marketState: 'REGULAR',
    fetchedAt: new Date().toISOString(),
    cached: false,
    history: mockHistoryForRange(range, price),
  }
}

export function mockMacroSummary(): MacroSummary {
  const fetchedAt = new Date().toISOString()
  const snapshot = macroSnapshot as MacroSummary
  return {
    ...snapshot,
    erp: { ...snapshot.erp, fetchedAt },
    countryRisk: { ...snapshot.countryRisk, fetchedAt },
    industryBetas: { ...snapshot.industryBetas, fetchedAt },
    reitCapRates: { ...snapshot.reitCapRates, fetchedAt },
    cached: false,
  }
}

export const MOCK_CONCEPTS: Concept[] = [
  {
    taxonomy: 'us-gaap',
    concept: 'RevenueFromContractWithCustomerExcludingAssessedTax',
    points: 48,
    first_end: '2014-09-27',
    last_end: '2025-03-29',
  },
  {
    taxonomy: 'us-gaap',
    concept: 'NetIncomeLoss',
    points: 52,
    first_end: '2014-09-27',
    last_end: '2025-03-29',
  },
  {
    taxonomy: 'us-gaap',
    concept: 'EarningsPerShareDiluted',
    points: 44,
    first_end: '2014-09-27',
    last_end: '2025-03-29',
  },
  {
    taxonomy: 'us-gaap',
    concept: 'Assets',
    points: 36,
    first_end: '2014-09-27',
    last_end: '2025-03-29',
  },
  {
    taxonomy: 'us-gaap',
    concept: 'Liabilities',
    points: 36,
    first_end: '2014-09-27',
    last_end: '2025-03-29',
  },
  {
    taxonomy: 'us-gaap',
    concept: 'CashAndCashEquivalentsAtCarryingValue',
    points: 40,
    first_end: '2014-09-27',
    last_end: '2025-03-29',
  },
  {
    taxonomy: 'us-gaap',
    concept: 'OperatingIncomeLoss',
    points: 48,
    first_end: '2014-09-27',
    last_end: '2025-03-29',
  },
  {
    taxonomy: 'dei',
    concept: 'EntityCommonStockSharesOutstanding',
    points: 24,
    first_end: '2018-09-29',
    last_end: '2025-03-29',
  },
]

export const MOCK_FACTS: Record<string, Fact[]> = {
  RevenueFromContractWithCustomerExcludingAssessedTax: [
    { taxonomy: 'us-gaap', concept: 'RevenueFromContractWithCustomerExcludingAssessedTax', unit: 'USD', end_date: '2025-03-29', value: 95359000000, form: '10-Q', fy: 2025, fp: 'Q2', filed: '2025-05-02', accession: '0000320193-25-000073' },
    { taxonomy: 'us-gaap', concept: 'RevenueFromContractWithCustomerExcludingAssessedTax', unit: 'USD', end_date: '2024-12-28', value: 124300000000, form: '10-Q', fy: 2025, fp: 'Q1', filed: '2025-01-31', accession: '0000320193-25-000008' },
    { taxonomy: 'us-gaap', concept: 'RevenueFromContractWithCustomerExcludingAssessedTax', unit: 'USD', end_date: '2024-09-28', value: 94930000000, form: '10-K', fy: 2024, fp: 'FY', filed: '2025-01-31', accession: '0000320193-25-000008' },
    { taxonomy: 'us-gaap', concept: 'RevenueFromContractWithCustomerExcludingAssessedTax', unit: 'USD', end_date: '2024-06-29', value: 85777000000, form: '10-Q', fy: 2024, fp: 'Q3', filed: '2024-08-02', accession: '0000320193-24-000081' },
    { taxonomy: 'us-gaap', concept: 'RevenueFromContractWithCustomerExcludingAssessedTax', unit: 'USD', end_date: '2024-03-30', value: 90753000000, form: '10-Q', fy: 2024, fp: 'Q2', filed: '2024-05-03', accession: '0000320193-24-000006' },
    { taxonomy: 'us-gaap', concept: 'RevenueFromContractWithCustomerExcludingAssessedTax', unit: 'USD', end_date: '2023-09-30', value: 383285000000, form: '10-K', fy: 2023, fp: 'FY', filed: '2023-11-03', accession: '0000320193-23-000106' },
  ],
  NetIncomeLoss: [
    { taxonomy: 'us-gaap', concept: 'NetIncomeLoss', unit: 'USD', end_date: '2025-03-29', value: 24780000000, form: '10-Q', fy: 2025, fp: 'Q2', filed: '2025-05-02', accession: '0000320193-25-000073' },
    { taxonomy: 'us-gaap', concept: 'NetIncomeLoss', unit: 'USD', end_date: '2024-12-28', value: 36330000000, form: '10-Q', fy: 2025, fp: 'Q1', filed: '2025-01-31', accession: '0000320193-25-000008' },
    { taxonomy: 'us-gaap', concept: 'NetIncomeLoss', unit: 'USD', end_date: '2024-09-28', value: 14736000000, form: '10-K', fy: 2024, fp: 'FY', filed: '2025-01-31', accession: '0000320193-25-000008' },
    { taxonomy: 'us-gaap', concept: 'NetIncomeLoss', unit: 'USD', end_date: '2023-09-30', value: 96995000000, form: '10-K', fy: 2023, fp: 'FY', filed: '2023-11-03', accession: '0000320193-23-000106' },
  ],
  EarningsPerShareDiluted: [
    { taxonomy: 'us-gaap', concept: 'EarningsPerShareDiluted', unit: 'USD/shares', end_date: '2025-03-29', value: 1.65, form: '10-Q', fy: 2025, fp: 'Q2', filed: '2025-05-02', accession: '0000320193-25-000073' },
    { taxonomy: 'us-gaap', concept: 'EarningsPerShareDiluted', unit: 'USD/shares', end_date: '2024-12-28', value: 2.4, form: '10-Q', fy: 2025, fp: 'Q1', filed: '2025-01-31', accession: '0000320193-25-000008' },
    { taxonomy: 'us-gaap', concept: 'EarningsPerShareDiluted', unit: 'USD/shares', end_date: '2024-09-28', value: 0.97, form: '10-K', fy: 2024, fp: 'FY', filed: '2025-01-31', accession: '0000320193-25-000008' },
    { taxonomy: 'us-gaap', concept: 'EarningsPerShareDiluted', unit: 'USD/shares', end_date: '2023-09-30', value: 6.13, form: '10-K', fy: 2023, fp: 'FY', filed: '2023-11-03', accession: '0000320193-23-000106' },
  ],
  Assets: [
    { taxonomy: 'us-gaap', concept: 'Assets', unit: 'USD', end_date: '2025-03-29', value: 344085000000, form: '10-Q', fy: 2025, fp: 'Q2', filed: '2025-05-02', accession: '0000320193-25-000073' },
    { taxonomy: 'us-gaap', concept: 'Assets', unit: 'USD', end_date: '2024-09-28', value: 364980000000, form: '10-K', fy: 2024, fp: 'FY', filed: '2025-01-31', accession: '0000320193-25-000008' },
  ],
  Liabilities: [
    { taxonomy: 'us-gaap', concept: 'Liabilities', unit: 'USD', end_date: '2025-03-29', value: 265654000000, form: '10-Q', fy: 2025, fp: 'Q2', filed: '2025-05-02', accession: '0000320193-25-000073' },
    { taxonomy: 'us-gaap', concept: 'Liabilities', unit: 'USD', end_date: '2024-09-28', value: 308030000000, form: '10-K', fy: 2024, fp: 'FY', filed: '2025-01-31', accession: '0000320193-25-000008' },
  ],
  CashAndCashEquivalentsAtCarryingValue: [
    { taxonomy: 'us-gaap', concept: 'CashAndCashEquivalentsAtCarryingValue', unit: 'USD', end_date: '2025-03-29', value: 29943000000, form: '10-Q', fy: 2025, fp: 'Q2', filed: '2025-05-02', accession: '0000320193-25-000073' },
    { taxonomy: 'us-gaap', concept: 'CashAndCashEquivalentsAtCarryingValue', unit: 'USD', end_date: '2024-09-28', value: 29943000000, form: '10-K', fy: 2024, fp: 'FY', filed: '2025-01-31', accession: '0000320193-25-000008' },
  ],
  OperatingIncomeLoss: [
    { taxonomy: 'us-gaap', concept: 'OperatingIncomeLoss', unit: 'USD', end_date: '2025-03-29', value: 29589000000, form: '10-Q', fy: 2025, fp: 'Q2', filed: '2025-05-02', accession: '0000320193-25-000073' },
    { taxonomy: 'us-gaap', concept: 'OperatingIncomeLoss', unit: 'USD', end_date: '2024-09-28', value: 123216000000, form: '10-K', fy: 2024, fp: 'FY', filed: '2025-01-31', accession: '0000320193-25-000008' },
  ],
  EntityCommonStockSharesOutstanding: [
    { taxonomy: 'dei', concept: 'EntityCommonStockSharesOutstanding', unit: 'shares', end_date: '2025-03-29', value: 15204137000, form: '10-Q', fy: 2025, fp: 'Q2', filed: '2025-05-02', accession: '0000320193-25-000073' },
    { taxonomy: 'dei', concept: 'EntityCommonStockSharesOutstanding', unit: 'shares', end_date: '2024-09-28', value: 15343783000, form: '10-K', fy: 2024, fp: 'FY', filed: '2025-01-31', accession: '0000320193-25-000008' },
  ],
}

export const MOCK_COMPANY: Company = {
  cik: '0000320193',
  ticker: 'AAPL',
  name: 'Apple Inc.',
  synced_at: '2025-05-03T14:22:00.000Z',
  filing_count: MOCK_FILINGS.length,
  fact_count: 18420,
  entity_type: 'operating',
  sic: '3571',
  sic_description: 'Electronic Computers',
  owner_org: 'Office of Technology',
  insider_transaction_for_owner_exists: 0,
  insider_transaction_for_issuer_exists: 1,
  tickers: ['AAPL'],
  exchanges: ['Nasdaq'],
  ein: '942404110',
  lei: null,
  description: '',
  website: 'www.apple.com',
  investor_website: 'investor.apple.com',
  category: 'Large accelerated filer',
  fiscal_year_end: '0926',
  state_of_incorporation: 'CA',
  state_of_incorporation_description: 'CA',
  addresses: {
    mailing: { street1: 'One Apple Park Way', city: 'Cupertino', stateOrCountry: 'CA', zipCode: '95014' },
    business: { street1: 'One Apple Park Way', city: 'Cupertino', stateOrCountry: 'CA', zipCode: '95014' },
  },
  phone: '408-996-1010',
  flags: '',
  former_names: [{ name: 'Apple Computer Inc.', from: '1977-01-03', to: '2007-01-09' }],
}

export function mockSearch(q: string): TickerHit[] {
  const needle = q.trim().toLowerCase()
  if (!needle) return []
  return MOCK_TICKERS.filter(
    (t) =>
      t.ticker.toLowerCase().includes(needle) ||
      t.name.toLowerCase().includes(needle) ||
      t.cik.includes(needle),
  )
}

export function mockSearchAccessions(q: string): AccessionHit[] {
  const needle = q.trim().toLowerCase()
  if (!needle) return []
  const company = MOCK_COMPANY
  return MOCK_FILINGS.filter(
    (f) =>
      f.accession.toLowerCase().includes(needle) ||
      f.form.toLowerCase().includes(needle) ||
      f.filing_date.includes(needle),
  ).map((f) => ({
    accession: f.accession,
    form: f.form,
    filing_date: f.filing_date,
    cik: company.cik,
    ticker: company.ticker,
    name: company.name,
  }))
}

export function mockCompanyFor(hit: TickerHit): Company {
  if (hit.ticker === 'AAPL') return MOCK_COMPANY
  return {
    cik: hit.cik,
    ticker: hit.ticker,
    name: hit.name,
    synced_at: new Date().toISOString(),
    filing_count: MOCK_FILINGS.length,
    fact_count: 9200 + hit.ticker.length * 311,
  }
}

export function mockConcepts(q: string): Concept[] {
  const needle = q.trim().toLowerCase()
  if (!needle) return MOCK_CONCEPTS
  return MOCK_CONCEPTS.filter((c) => c.concept.toLowerCase().includes(needle))
}

export function mockFacts(concept: string): Fact[] {
  return (
    MOCK_FACTS[concept] ??
    MOCK_FACTS.RevenueFromContractWithCustomerExcludingAssessedTax.map((f) => ({
      ...f,
      concept,
    }))
  )
}

export function mockXbrlForFiling(_accession: string): XbrlFilingResponse {
  const contexts = [
    {
      id: 'c-mock-1',
      entity: { scheme: 'http://www.sec.gov/CIK', identifier: '0000320193' },
      period: { kind: 'duration' as const, start: '2024-09-29', end: '2025-03-29' },
      segment: [] as XbrlFilingResponse['contexts'][number]['segment'],
    },
    {
      id: 'c-mock-2',
      entity: { scheme: 'http://www.sec.gov/CIK', identifier: '0000320193' },
      period: { kind: 'instant' as const, instant: '2025-03-29' },
      segment: [
        {
          axis: 'ProductOrServiceAxis',
          member: 'ProductMember',
          kind: 'explicit' as const,
        },
      ],
    },
  ]
  const units = [
    { id: 'usd', measure: 'USD' },
    { id: 'shares', measure: 'shares' },
  ]
  const facts = MOCK_CONCEPTS.flatMap((concept, ci) => {
    const base = mockFacts(concept.concept)[0]
    if (!base) return []
    return [
      {
        id: `f-mock-${ci}-1`,
        taxonomy: concept.taxonomy,
        concept: concept.concept,
        contextRef: 'c-mock-1',
        unitRef: 'usd',
        decimals: -6,
        value: String(base.value),
        numericValue: base.value,
      },
      {
        id: `f-mock-${ci}-2`,
        taxonomy: concept.taxonomy,
        concept: concept.concept,
        contextRef: 'c-mock-2',
        unitRef: concept.taxonomy === 'dei' ? 'shares' : 'usd',
        decimals: -3,
        value: String(Math.round(base.value * 0.42)),
        numericValue: Math.round(base.value * 0.42),
      },
    ]
  })

  const groupMap = new Map<string, { taxonomy: string; concept: string; factCount: number }[]>()
  for (const fact of facts) {
    const group =
      fact.taxonomy === 'dei'
        ? 'DEI'
        : /Assets|Liabilit|Cash/i.test(fact.concept)
          ? 'Balance Sheet'
          : 'Income Statement'
    const list = groupMap.get(group) ?? []
    const existing = list.find((row) => row.taxonomy === fact.taxonomy && row.concept === fact.concept)
    if (existing) existing.factCount += 1
    else list.push({ taxonomy: fact.taxonomy, concept: fact.concept, factCount: 1 })
    groupMap.set(group, list)
  }

  return {
    source: 'instance',
    instanceFile: 'aapl-mock_htm.xml',
    hint: null,
    contexts,
    units,
    facts,
    groups: [...groupMap.entries()].map(([id, concepts]) => ({
      id,
      label: id,
      concepts: concepts.sort((a, b) => a.concept.localeCompare(b.concept)),
    })),
  }
}

export function sortFilingsNewestFirst(filings: Filing[]): Filing[] {
  return [...filings].sort(
    (a, b) => b.filing_date.localeCompare(a.filing_date) || b.accession.localeCompare(a.accession),
  )
}

export const DEFAULT_FORM_FILTERS = ['10-K', '10-Q', '8-K'] as const
export const FORM_FILTER_STORAGE_KEY = 'catalyst-form-filters'

export function loadStoredFormFilters(): Set<string> {
  try {
    const raw = localStorage.getItem(FORM_FILTER_STORAGE_KEY)
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) {
        return new Set(parsed.map(String))
      }
    }
  } catch {
    /* ignore corrupt storage */
  }
  return new Set(DEFAULT_FORM_FILTERS)
}

/** Strip amendment suffix so 10-K/A matches a 10-K filter. */
export function filingBaseForm(form: string): string {
  return form.replace(/\/A$/i, '').trim()
}

export function filingMatchesFormFilters(form: string, selected: Iterable<string>): boolean {
  const base = filingBaseForm(form).toUpperCase()
  for (const sel of selected) {
    if (base === filingBaseForm(sel).toUpperCase()) return true
  }
  return false
}

export function filterFilingsByForm(filings: Filing[], selected: Iterable<string>): Filing[] {
  const forms = selected instanceof Set ? selected : new Set(selected)
  if (forms.size === 0) return []
  return filings.filter((f) => filingMatchesFormFilters(f.form, forms))
}

export function filingYears(
  filings: Filing[],
  field: 'filing_date' | 'report_date',
): string[] {
  const years = new Set<string>()
  for (const f of filings) {
    const d = f[field]
    if (d && d.length >= 4) years.add(d.slice(0, 4))
  }
  return [...years].sort((a, b) => b.localeCompare(a))
}

export function filterFilingsByDate(
  filings: Filing[],
  filedYear: string,
  reportYear: string,
): Filing[] {
  return filings.filter((f) => {
    if (filedYear && !f.filing_date.startsWith(filedYear)) return false
    if (reportYear && !f.report_date?.startsWith(reportYear)) return false
    return true
  })
}

export function formatValue(n: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n)
}

export function mockReportBody(filing: Filing, companyName: string, filename?: string): string {
  const docName = filename ?? filing.primary_document ?? 'document.htm'
  const period = filing.report_date ?? filing.filing_date
  const isPrimary = !filename || filename === filing.primary_document
  return `<!DOCTYPE html>
<html>
<head><title>${filing.form} — ${companyName}</title></head>
<body>
<h1>UNITED STATES SECURITIES AND EXCHANGE COMMISSION</h1>
<p>Washington, D.C. 20549</p>
<h2>FORM ${filing.form}</h2>
<p><strong>${companyName.toUpperCase()}</strong></p>
<p>Commission File Number: 001-36743</p>
<hr/>
<p>Filed: ${filing.filing_date} · Period: ${period}</p>
<p>Document: <code>${docName}</code>${isPrimary ? ' · primary' : ''}</p>
<h3>Item 1. Financial Statements</h3>
<p>Condensed consolidated results for the period ended ${period} (USD millions, except per-share data):</p>
<table>
<tr><th></th><th>${period}</th></tr>
<tr><td>Net sales</td><td><span name="us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax">94,836</span></td></tr>
<tr><td>Operating income</td><td><span name="us-gaap:OperatingIncomeLoss">29,585</span></td></tr>
<tr><td>Net income</td><td><span name="us-gaap:NetIncomeLoss">23,636</span></td></tr>
<tr><td>Diluted EPS</td><td><span name="us-gaap:EarningsPerShareDiluted">1.53</span></td></tr>
<tr><td>Total assets</td><td><span name="us-gaap:Assets">331,612</span></td></tr>
<tr><td>Total liabilities</td><td><span name="us-gaap:Liabilities">264,440</span></td></tr>
<tr><td>Cash and equivalents</td><td><span name="us-gaap:CashAndCashEquivalentsAtCarryingValue">32,695</span></td></tr>
</table>
<p>Click a concept in the XBRL panel to jump to its inline tag in this document.</p>
<h3>Item 2. Management's Discussion and Analysis</h3>
<p>Net sales increased compared to the prior year period driven by strength across product categories and services. Gross margin expanded due to favorable mix and cost discipline. The Company continues to invest in research and development while returning capital to shareholders through repurchases and dividends.</p>
<p><em>— excerpt cached locally; raw filing fetch not yet wired</em></p>
</body>
</html>`
}

export function mockSubmissionFiles(filing: Filing): SubmissionFile[] {
  const primary = filing.primary_document ?? `${filing.accession}.htm`
  return [
    {
      name: primary,
      type: filing.form,
      size: 842_000,
      description: 'Primary document',
      is_primary: true,
    },
    {
      name: 'Financial_Report.xlsx',
      type: 'EXCEL',
      size: 12_400,
      description: 'Financial report',
      is_primary: false,
    },
    {
      name: 'exhibit31.htm',
      type: 'EX-31',
      size: 4_800,
      description: 'Section 302 certification',
      is_primary: false,
    },
    {
      name: 'exhibit32.htm',
      type: 'EX-32',
      size: 3_200,
      description: 'Section 906 certification',
      is_primary: false,
    },
    {
      name: `${filing.accession.replace(/-/g, '')}.xml`,
      type: 'XML',
      size: 156_000,
      description: 'Inline XBRL instance',
      is_primary: false,
    },
  ]
}
