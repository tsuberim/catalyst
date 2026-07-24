/** SEC company_tickers.json row */
export type SecTickerEntry = {
  cik_str: number
  ticker: string
  title: string
}

export type SecTickerMap = Record<string, SecTickerEntry>

/** submissions JSON root (scalar + JSON-serialized nested fields) */
export type SecSubmissions = {
  cik: string
  entityType: string
  sic: string
  sicDescription: string
  ownerOrg: string
  insiderTransactionForOwnerExists: number
  insiderTransactionForIssuerExists: number
  name: string
  tickers: string[]
  exchanges: string[]
  ein: string
  lei: string | null
  description: string
  website: string
  investorWebsite: string
  category: string
  fiscalYearEnd: string
  stateOfIncorporation: string
  stateOfIncorporationDescription: string
  addresses: unknown
  phone: string
  flags: string
  formerNames: unknown[]
  filings: {
    recent: SecFilingsRecent
    files?: unknown[]
  }
}

/** submissions.filings.recent — parallel arrays */
export type SecFilingsRecent = {
  accessionNumber: string[]
  filingDate: string[]
  reportDate: string[]
  acceptanceDateTime: string[]
  act: string[]
  form: string[]
  fileNumber: string[]
  filmNumber: string[]
  items: string[]
  core_type: string[]
  size: number[]
  isXBRL: number[]
  isInlineXBRL: number[]
  isXBRLNumeric: number[]
  primaryDocument: string[]
  primaryDocDescription: string[]
}

export type TickerRow = {
  cik: string
  ticker: string
  name: string
}

export type CompanySummary = {
  cik: string
  ticker: string | null
  name: string
  synced_at: string
  filing_count: number
  fact_count: number
}

export type CompanyDetail = CompanySummary & {
  entity_type: string | null
  sic: string | null
  sic_description: string | null
  owner_org: string | null
  insider_transaction_for_owner_exists: number | null
  insider_transaction_for_issuer_exists: number | null
  tickers: string[]
  exchanges: string[]
  ein: string | null
  lei: string | null
  description: string | null
  website: string | null
  investor_website: string | null
  category: string | null
  fiscal_year_end: string | null
  state_of_incorporation: string | null
  state_of_incorporation_description: string | null
  addresses: unknown
  phone: string | null
  flags: string | null
  former_names: unknown[]
}

/** API filing shape (matches src/lib/types.ts Filing) */
export type FilingSummary = {
  accession: string
  form: string
  filing_date: string
  report_date: string | null
  primary_document: string | null
}

export type AccessionHit = {
  accession: string
  form: string
  filing_date: string
  cik: string
  ticker: string | null
  name: string
}

export type ConceptSummary = {
  taxonomy: string
  concept: string
  points: number
  first_end: string | null
  last_end: string | null
}

export type FactSummary = {
  taxonomy: string
  concept: string
  unit: string
  end_date: string | null
  start_date: string | null
  value: number
  form: string | null
  fy: number | null
  fp: string | null
  filed: string | null
  accession: string
}

/** SEC accession folder index.json item */
export type SecIndexItem = {
  name: string
  type?: string
  size?: string
  description?: string
  'last-modified'?: string
}

export type SecFilingIndex = {
  directory?: {
    item?: SecIndexItem | SecIndexItem[]
  }
}

/** API submission file (matches src/lib/types.ts SubmissionFile) */
export type SubmissionFile = {
  name: string
  type: string | null
  size: number | null
  description: string | null
  is_primary: boolean
}

export type EventSummary = {
  id: number
  source: string
  kind: string
  title: string
  summary: string | null
  url: string | null
  published_at: string
  raw_json: string | null
  external_id: string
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
