export type TickerHit = { cik: string; ticker: string; name: string }

export type AccessionHit = {
  accession: string
  form: string
  filing_date: string
  cik: string
  ticker: string | null
  name: string
}

export type Company = {
  cik: string
  ticker: string | null
  name: string
  synced_at: string
  filing_count: number
  fact_count: number
  entity_type?: string | null
  sic?: string | null
  sic_description?: string | null
  owner_org?: string | null
  insider_transaction_for_owner_exists?: number | null
  insider_transaction_for_issuer_exists?: number | null
  tickers?: string[]
  exchanges?: string[]
  ein?: string | null
  lei?: string | null
  description?: string | null
  website?: string | null
  investor_website?: string | null
  category?: string | null
  fiscal_year_end?: string | null
  state_of_incorporation?: string | null
  state_of_incorporation_description?: string | null
  addresses?: unknown
  phone?: string | null
  flags?: string | null
  former_names?: unknown[]
}

export type Filing = {
  accession: string
  form: string
  filing_date: string
  report_date: string | null
  primary_document: string | null
}

export type SubmissionFile = {
  name: string
  type: string | null
  size: number | null
  description: string | null
  is_primary: boolean
}

export type SubmissionFilesResponse = {
  accession: string
  primary_document: string | null
  files: SubmissionFile[]
}

export type DocumentKind = 'html' | 'xml' | 'text' | 'image'

export type FilingDocumentResponse = {
  accession: string
  filename: string
  is_primary: boolean
  kind?: DocumentKind
  html?: string
  text?: string
}

export type FilingMarkdownResponse = {
  accession: string
  filename: string
  kind: DocumentKind
  markdown: string
  cached: boolean
}

export type MarkdownChunk = {
  index: number
  startLine: number
  endLine: number
  headerPath: string[]
  text: string
  embedText: string
}

export type FilingMarkdownChunksResponse = {
  accession: string
  filename: string
  kind: DocumentKind
  chunks: MarkdownChunk[]
  cached: boolean
}

export type ExtractedFact =
  | {
      kind: 'number'
      statement: string
      value: number
      unit: string
      period?: string
      quote: string
    }
  | {
      kind: 'text'
      statement: string
      quote: string
    }

export type ChunkFactsEntry = {
  index: number
  textHash?: string
  facts: ExtractedFact[]
  error?: string
}

export type FactExtractionStats = {
  extracted: number
  rejectedQuote: number
  rejectedInvalid: number
  rejectedPeriod: number
  rejectedProcedural: number
  rejectedVerbatim: number
  rejectedInference: number
  llmEmpty: number
  skippedVague: number
}

export type FilingChunkFactsResponse = {
  accession: string
  filename: string
  model: string
  configured: boolean
  chunks: ChunkFactsEntry[]
  cached: boolean
  extracting?: boolean
  progress?: { completed: number; total: number }
  stats?: FactExtractionStats
  error?: string
}

export type Concept = {
  taxonomy: string
  concept: string
  points: number
  first_end: string | null
  last_end: string | null
}

export type Fact = {
  taxonomy: string
  concept: string
  unit: string
  end_date: string | null
  value: number
  form: string | null
  fy: number | null
  fp: string | null
  filed: string | null
  accession: string | null
}

export type XbrlPeriod =
  | { kind: 'instant'; instant: string }
  | { kind: 'duration'; start: string; end: string }

export type XbrlAxisMember = {
  axis: string
  member: string
  kind: 'explicit' | 'typed'
  typedValue?: string
}

export type XbrlContext = {
  id: string
  entity: { scheme: string; identifier: string }
  period: XbrlPeriod
  segment: XbrlAxisMember[]
}

export type XbrlUnit = {
  id: string
  measure: string
}

export type XbrlFact = {
  id?: string
  taxonomy: string
  concept: string
  contextRef: string
  unitRef?: string
  decimals?: number
  value: string
  numericValue?: number
}

export type XbrlConceptEntry = {
  taxonomy: string
  concept: string
  factCount: number
}

export type XbrlConceptGroup = {
  id: string
  label: string
  concepts: XbrlConceptEntry[]
}

export type XbrlFilingResponse = {
  source: 'instance' | 'companyfacts'
  instanceFile: string | null
  hint: string | null
  contexts: XbrlContext[]
  units: XbrlUnit[]
  facts: XbrlFact[]
  groups: XbrlConceptGroup[]
}

export type TimelineNewsItem = {
  type: 'news'
  date: string
  id: number
  source: string
  title: string
  summary: string | null
  url: string | null
  published_at: string
}

export type TimelineTranscriptItem = {
  type: 'transcript'
  date: string
  id: number
  title: string
  quarter: number | null
  year: number | null
  published_at: string
}

export type TimelineItem = TimelineNewsItem | TimelineTranscriptItem

export type TranscriptResponse = {
  id: number
  title: string
  quarter: number | null
  year: number | null
  audio: string | null
  text: string
}

export type NewsResponse = {
  id: number
  title: string
  summary: string | null
  url: string | null
  source: string
  date: string
  published_at: string
}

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

export type ErpMethodology = {
  trailingAdjPayout: number
  trailingCashYield: number
  avgCfYield10y: number
  netCashYield: number
  normalizedEarnings: number
}

export type ErpHistoryRow = {
  asOfDate: string
  erp: number
  riskFree: number
}

export type ErpSnapshot = {
  asOfDate: string
  riskFreeRate: number
  adjustedRiskFreeRate: number
  defaultSpread: number
  impliedErp: ErpMethodology
  previousMonth?: ErpMethodology
  history?: ErpHistoryRow[]
  sourceUrl: string
  fetchedAt: string
}

export type CountryRiskRow = {
  country: string
  region: string
  rating: string
  defaultSpread: number
  countryRiskPremium: number
  totalEquityRiskPremium: number
  cdsSpread: number | null
}

export type CountryRiskDataset = {
  asOfDate: string
  rows: CountryRiskRow[]
  sourceUrl: string
  fetchedAt: string
}

export type IndustryBetaRow = {
  industry: string
  numFirms: number
  deRatio: number
  taxRate: number | null
  unleveredBeta: number
  cashToFirmValue: number | null
  unleveredBetaAdjCash: number | null
  hiLoRisk: number | null
  stdDevEquity: number | null
}

export type IndustryBetaDataset = {
  rows: IndustryBetaRow[]
  sourceUrl: string
  fetchedAt: string
}

export type ReitCapRateRow = {
  propertyType: string
  numFirms: number
  capRate: number
  roe: number | null
  evInvestedCapital: number | null
  costOfEquity: number | null
  costOfCapital: number | null
}

export type ReitCapRatesDataset = {
  asOfDate: string
  rows: ReitCapRateRow[]
  sourceUrl: string
  fetchedAt: string
}

export type MacroSummary = {
  erp: ErpSnapshot
  countryRisk: CountryRiskDataset
  industryBetas: IndustryBetaDataset
  reitCapRates: ReitCapRatesDataset
  cached: boolean
}

export type XbrlQuarterlyPoint = {
  endDate: string
  year: number
  quarter: 1 | 2 | 3 | 4
  value: number
  unit: string
  taxonomy: string
  concept: string
  form: string | null
  filed: string | null
}

export type XbrlConceptSeries = {
  taxonomy: string
  concept: string
  unit: string | null
  points: XbrlQuarterlyPoint[]
}

export type XbrlSeriesResponse = {
  ticker: string | null
  cik: string
  query: string
  resolved: { taxonomy: string; concept: string } | null
  series: XbrlConceptSeries | null
}

export type ModelPrediction = {
  concept: string
  quartersForward: number
  value: number
  unit?: string | null
  /** ISO date of the predicted quarter end */
  quarterEnd?: string
  /** Optional XBRL axis→member tags; omit for unsegmented. */
  dimensions?: Record<string, string>
}

/** Historical XBRL ground truth for a predicted concept (quarters on or before NOW). */
export type ModelActual = {
  concept: string
  quarterEnd: string
  value: number
  unit?: string | null
}

/** Point-in-time computed value exposed by the model for the current NOW run. */
export type ModelDerived = {
  name: string
  label?: string
  value: number | string | boolean
  unit?: string | null
}

export type ModelParamType = 'float' | 'int' | 'number' | 'bool' | 'enum'

export type ModelParamDef = {
  name: string
  type: ModelParamType
  default: number | boolean | string
  options?: string[]
}

export type ModelParamValues = Record<string, number | boolean | string>
