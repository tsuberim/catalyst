import type Database from 'better-sqlite3'
import { cikPad } from './paths.ts'
import type {
  AccessionHit,
  CompanyDetail,
  CompanySummary,
  ConceptSummary,
  EventSummary,
  FactSummary,
  FilingSummary,
  SecSubmissions,
  TickerRow,
} from './types.ts'
import type { EventRow } from '../finnhub/types.ts'

export type CompanyRow = {
  cik: string
  entity_type: string | null
  sic: string | null
  sic_description: string | null
  owner_org: string | null
  insider_transaction_for_owner_exists: number | null
  insider_transaction_for_issuer_exists: number | null
  name: string
  tickers_json: string | null
  exchanges_json: string | null
  ein: string | null
  lei: string | null
  description: string | null
  website: string | null
  investor_website: string | null
  category: string | null
  fiscal_year_end: string | null
  state_of_incorporation: string | null
  state_of_incorporation_description: string | null
  addresses_json: string | null
  phone: string | null
  flags: string | null
  former_names_json: string | null
  synced_at: string
}

export type FilingRow = {
  accession_number: string
  cik: string
  filing_date: string
  report_date: string | null
  acceptance_date_time: string | null
  act: string | null
  form: string
  file_number: string | null
  film_number: string | null
  items: string | null
  core_type: string | null
  size: number | null
  is_xbrl: number | null
  is_inline_xbrl: number | null
  is_xbrl_numeric: number | null
  primary_document: string | null
  primary_doc_description: string | null
}

export type TickerMapRow = {
  sec_index: number
  cik_str: number
  cik: string
  ticker: string
  title: string
}

export type FactRow = {
  cik: string
  accession_number: string
  taxonomy: string
  concept: string
  unit: string
  end_date: string | null
  start_date: string | null
  value: number
  fy: number | null
  fp: string | null
  form: string | null
  filed: string | null
  frame: string | null
}

export interface SecRepo {
  replaceTickerMap(rows: TickerMapRow[]): void
  searchTickers(query: string, limit: number): TickerRow[]
  upsertCompany(row: CompanyRow): void
  upsertFilings(rows: FilingRow[]): void
  replaceFacts(cik: string, rows: FactRow[]): void
  getCompany(cikOrTicker: string): CompanyDetail | null
  getFiling(accession: string): FilingRow | null
  listCompanies(): CompanySummary[]
  listFilings(
    cik: string,
    opts?: { form?: string; q?: string; limit?: number },
  ): FilingSummary[]
  listConcepts(
    cik: string,
    opts?: { accession?: string; q?: string; limit?: number },
  ): ConceptSummary[]
  listFacts(
    cik: string,
    opts: { accession: string; concept: string; taxonomy?: string; limit?: number },
  ): FactSummary[]
  listConceptFacts(
    cik: string,
    opts: { concept: string; taxonomy?: string; limit?: number },
  ): FactSummary[]
  searchFilings(query: string, limit: number): AccessionHit[]
  upsertEvents(rows: EventRow[]): void
  listEvents(
    cik: string,
    opts?: { from?: string; to?: string; limit?: number },
  ): EventSummary[]
  getEvent(id: number): EventSummary | null
  getMeta(key: string): string | null
  setMeta(key: string, value: string): void
}

function companyFromRow(
  row: CompanyRow & { filing_count?: number; fact_count?: number },
): CompanySummary {
  const tickers: string[] = row.tickers_json ? JSON.parse(row.tickers_json) : []
  return {
    cik: row.cik,
    ticker: tickers[0] ?? null,
    name: row.name,
    synced_at: row.synced_at,
    filing_count: row.filing_count ?? 0,
    fact_count: row.fact_count ?? 0,
  }
}

function companyDetailFromRow(
  row: CompanyRow & { filing_count: number; fact_count: number },
): CompanyDetail {
  const tickers: string[] = row.tickers_json ? JSON.parse(row.tickers_json) : []
  const exchanges: string[] = row.exchanges_json ? JSON.parse(row.exchanges_json) : []
  const addresses = row.addresses_json ? JSON.parse(row.addresses_json) : null
  const former_names: unknown[] = row.former_names_json
    ? JSON.parse(row.former_names_json)
    : []
  return {
    ...companyFromRow(row),
    entity_type: row.entity_type,
    sic: row.sic,
    sic_description: row.sic_description,
    owner_org: row.owner_org,
    insider_transaction_for_owner_exists: row.insider_transaction_for_owner_exists,
    insider_transaction_for_issuer_exists: row.insider_transaction_for_issuer_exists,
    tickers,
    exchanges,
    ein: row.ein,
    lei: row.lei,
    description: row.description,
    website: row.website,
    investor_website: row.investor_website,
    category: row.category,
    fiscal_year_end: row.fiscal_year_end,
    state_of_incorporation: row.state_of_incorporation,
    state_of_incorporation_description: row.state_of_incorporation_description,
    addresses,
    phone: row.phone,
    flags: row.flags,
    former_names,
  }
}

function filingToSummary(row: FilingRow): FilingSummary {
  return {
    accession: row.accession_number,
    form: row.form,
    filing_date: row.filing_date,
    report_date: row.report_date,
    primary_document: row.primary_document,
  }
}

export function companyFromSubmissions(sub: SecSubmissions, syncedAt: string): CompanyRow {
  return {
    cik: cikPad(sub.cik),
    entity_type: sub.entityType ?? null,
    sic: sub.sic ?? null,
    sic_description: sub.sicDescription ?? null,
    owner_org: sub.ownerOrg ?? null,
    insider_transaction_for_owner_exists: sub.insiderTransactionForOwnerExists ?? null,
    insider_transaction_for_issuer_exists: sub.insiderTransactionForIssuerExists ?? null,
    name: sub.name,
    tickers_json: JSON.stringify(sub.tickers ?? []),
    exchanges_json: JSON.stringify(sub.exchanges ?? []),
    ein: sub.ein ?? null,
    lei: sub.lei ?? null,
    description: sub.description ?? null,
    website: sub.website ?? null,
    investor_website: sub.investorWebsite ?? null,
    category: sub.category ?? null,
    fiscal_year_end: sub.fiscalYearEnd ?? null,
    state_of_incorporation: sub.stateOfIncorporation ?? null,
    state_of_incorporation_description: sub.stateOfIncorporationDescription ?? null,
    addresses_json: JSON.stringify(sub.addresses ?? null),
    phone: sub.phone ?? null,
    flags: sub.flags ?? null,
    former_names_json: JSON.stringify(sub.formerNames ?? []),
    synced_at: syncedAt,
  }
}

export function filingsFromRecent(cik: string, recent: SecSubmissions['filings']['recent']): FilingRow[] {
  const n = recent.accessionNumber.length
  const rows: FilingRow[] = []
  for (let i = 0; i < n; i++) {
    rows.push({
      accession_number: recent.accessionNumber[i],
      cik,
      filing_date: recent.filingDate[i],
      report_date: recent.reportDate[i] || null,
      acceptance_date_time: recent.acceptanceDateTime[i] || null,
      act: recent.act[i] || null,
      form: recent.form[i],
      file_number: recent.fileNumber[i] || null,
      film_number: recent.filmNumber[i] || null,
      items: recent.items[i] || null,
      core_type: recent.core_type[i] || null,
      size: recent.size[i] ?? null,
      is_xbrl: recent.isXBRL[i] ?? null,
      is_inline_xbrl: recent.isInlineXBRL[i] ?? null,
      is_xbrl_numeric: recent.isXBRLNumeric[i] ?? null,
      primary_document: recent.primaryDocument[i] || null,
      primary_doc_description: recent.primaryDocDescription[i] || null,
    })
  }
  return rows
}

export function createSqliteRepo(db: Database.Database): SecRepo {
  const replaceTickerMap = db.transaction((rows: TickerMapRow[]) => {
    db.prepare(`DELETE FROM ticker_map`).run()
    const insert = db.prepare(`
      INSERT INTO ticker_map (sec_index, cik_str, cik, ticker, title)
      VALUES (@sec_index, @cik_str, @cik, @ticker, @title)
    `)
    for (const row of rows) insert.run(row)
  })

  const upsertCompanyStmt = db.prepare(`
    INSERT INTO companies (
      cik, entity_type, sic, sic_description, owner_org,
      insider_transaction_for_owner_exists, insider_transaction_for_issuer_exists,
      name, tickers_json, exchanges_json, ein, lei, description, website,
      investor_website, category, fiscal_year_end, state_of_incorporation,
      state_of_incorporation_description, addresses_json, phone, flags,
      former_names_json, synced_at
    ) VALUES (
      @cik, @entity_type, @sic, @sic_description, @owner_org,
      @insider_transaction_for_owner_exists, @insider_transaction_for_issuer_exists,
      @name, @tickers_json, @exchanges_json, @ein, @lei, @description, @website,
      @investor_website, @category, @fiscal_year_end, @state_of_incorporation,
      @state_of_incorporation_description, @addresses_json, @phone, @flags,
      @former_names_json, @synced_at
    )
    ON CONFLICT(cik) DO UPDATE SET
      entity_type = excluded.entity_type,
      sic = excluded.sic,
      sic_description = excluded.sic_description,
      owner_org = excluded.owner_org,
      insider_transaction_for_owner_exists = excluded.insider_transaction_for_owner_exists,
      insider_transaction_for_issuer_exists = excluded.insider_transaction_for_issuer_exists,
      name = excluded.name,
      tickers_json = excluded.tickers_json,
      exchanges_json = excluded.exchanges_json,
      ein = excluded.ein,
      lei = excluded.lei,
      description = excluded.description,
      website = excluded.website,
      investor_website = excluded.investor_website,
      category = excluded.category,
      fiscal_year_end = excluded.fiscal_year_end,
      state_of_incorporation = excluded.state_of_incorporation,
      state_of_incorporation_description = excluded.state_of_incorporation_description,
      addresses_json = excluded.addresses_json,
      phone = excluded.phone,
      flags = excluded.flags,
      former_names_json = excluded.former_names_json,
      synced_at = excluded.synced_at
  `)

  const upsertFilingStmt = db.prepare(`
    INSERT INTO filings (
      accession_number, cik, filing_date, report_date, acceptance_date_time,
      act, form, file_number, film_number, items, core_type, size,
      is_xbrl, is_inline_xbrl, is_xbrl_numeric,
      primary_document, primary_doc_description
    ) VALUES (
      @accession_number, @cik, @filing_date, @report_date, @acceptance_date_time,
      @act, @form, @file_number, @film_number, @items, @core_type, @size,
      @is_xbrl, @is_inline_xbrl, @is_xbrl_numeric,
      @primary_document, @primary_doc_description
    )
    ON CONFLICT(accession_number) DO UPDATE SET
      filing_date = excluded.filing_date,
      report_date = excluded.report_date,
      acceptance_date_time = excluded.acceptance_date_time,
      act = excluded.act,
      form = excluded.form,
      file_number = excluded.file_number,
      film_number = excluded.film_number,
      items = excluded.items,
      core_type = excluded.core_type,
      size = excluded.size,
      is_xbrl = excluded.is_xbrl,
      is_inline_xbrl = excluded.is_inline_xbrl,
      is_xbrl_numeric = excluded.is_xbrl_numeric,
      primary_document = excluded.primary_document,
      primary_doc_description = excluded.primary_doc_description
  `)

  const upsertFilings = db.transaction((rows: FilingRow[]) => {
    for (const row of rows) upsertFilingStmt.run(row)
  })

  const deleteFacts = db.prepare(`DELETE FROM facts WHERE cik = ?`)
  const insertFact = db.prepare(`
    INSERT OR IGNORE INTO facts (
      cik, accession_number, taxonomy, concept, unit,
      end_date, start_date, value, fy, fp, form, filed, frame
    ) VALUES (
      @cik, @accession_number, @taxonomy, @concept, @unit,
      @end_date, @start_date, @value, @fy, @fp, @form, @filed, @frame
    )
  `)
  const replaceFactsTx = db.transaction((cik: string, rows: FactRow[]) => {
    deleteFacts.run(cikPad(cik))
    for (const row of rows) insertFact.run({ ...row, cik: cikPad(cik) })
  })

  const upsertEventStmt = db.prepare(`
    INSERT INTO events (
      cik, source, kind, external_id, title, summary, url, published_at, raw_json
    ) VALUES (
      @cik, @source, @kind, @external_id, @title, @summary, @url, @published_at, @raw_json
    )
    ON CONFLICT(cik, source, external_id) DO UPDATE SET
      title = excluded.title,
      summary = excluded.summary,
      url = excluded.url,
      published_at = excluded.published_at,
      raw_json = excluded.raw_json
  `)
  const upsertEvents = db.transaction((rows: EventRow[]) => {
    for (const row of rows) upsertEventStmt.run(row)
  })

  const companySelect = `
    SELECT c.*,
           (SELECT COUNT(*) FROM filings f WHERE f.cik = c.cik) AS filing_count,
           (SELECT COUNT(*) FROM facts x WHERE x.cik = c.cik) AS fact_count
    FROM companies c
  `

  return {
    replaceTickerMap(rows) {
      replaceTickerMap(rows)
    },

    searchTickers(query, limit) {
      const q = query.trim().toUpperCase()
      if (!q) return []
      const like = `%${q}%`
      const rows = db
        .prepare(
          `SELECT cik, ticker, title AS name FROM ticker_map
           WHERE ticker = ? OR ticker LIKE ? OR title LIKE ?
           ORDER BY
             CASE WHEN ticker = ? THEN 0 WHEN ticker LIKE ? THEN 1 ELSE 2 END,
             ticker
           LIMIT ?`,
        )
        .all(q, `${q}%`, like, q, `${q}%`, limit) as TickerRow[]
      return rows
    },

    upsertCompany(row) {
      upsertCompanyStmt.run(row)
    },

    upsertFilings(rows) {
      upsertFilings(rows)
    },

    replaceFacts(cik, rows) {
      replaceFactsTx(cik, rows)
    },

    getFiling(accession) {
      return (
        (db
          .prepare(`SELECT * FROM filings WHERE accession_number = ? LIMIT 1`)
          .get(accession) as FilingRow | undefined) ?? null
      )
    },

    getCompany(cikOrTicker) {
      const key = cikOrTicker.trim().toUpperCase()
      let row = db
        .prepare(`${companySelect} WHERE json_extract(c.tickers_json, '$[0]') = ? LIMIT 1`)
        .get(key) as (CompanyRow & { filing_count: number; fact_count: number }) | undefined
      if (!row) {
        row = db
          .prepare(`${companySelect} WHERE c.cik = ? LIMIT 1`)
          .get(/^\d+$/.test(key) ? cikPad(key) : key) as
          | (CompanyRow & { filing_count: number; fact_count: number })
          | undefined
      }
      return row ? companyDetailFromRow(row) : null
    },

    listCompanies() {
      const rows = db
        .prepare(`${companySelect} ORDER BY json_extract(c.tickers_json, '$[0]') COLLATE NOCASE`)
        .all() as Array<CompanyRow & { filing_count: number; fact_count: number }>
      return rows.map(companyFromRow)
    },

    listFilings(cik, opts = {}) {
      const limit = opts.limit ?? 100
      const padded = cikPad(cik)
      const clauses = ['cik = ?']
      const params: Array<string | number> = [padded]

      if (opts.form) {
        clauses.push('form = ?')
        params.push(opts.form)
      }
      if (opts.q?.trim()) {
        const like = `%${opts.q.trim()}%`
        clauses.push(
          `(form LIKE ? OR accession_number LIKE ? OR primary_doc_description LIKE ? OR primary_document LIKE ?)`,
        )
        params.push(like, like, like, like)
      }

      params.push(limit)
      const rows = db
        .prepare(
          `SELECT * FROM filings
           WHERE ${clauses.join(' AND ')}
           ORDER BY filing_date DESC
           LIMIT ?`,
        )
        .all(...params) as FilingRow[]
      return rows.map(filingToSummary)
    },

    listConcepts(cik, opts = {}) {
      const limit = opts.limit ?? 200
      const padded = cikPad(cik)
      const clauses = ['cik = ?']
      const params: Array<string | number> = [padded]

      if (opts.accession) {
        clauses.push('accession_number = ?')
        params.push(opts.accession)
      }
      if (opts.q?.trim()) {
        const like = `%${opts.q.trim()}%`
        clauses.push('(concept LIKE ? OR taxonomy LIKE ?)')
        params.push(like, like)
      }

      params.push(limit)
      return db
        .prepare(
          `SELECT taxonomy, concept, COUNT(*) AS points,
                  MIN(end_date) AS first_end, MAX(end_date) AS last_end
           FROM facts
           WHERE ${clauses.join(' AND ')}
           GROUP BY taxonomy, concept
           ORDER BY taxonomy, concept
           LIMIT ?`,
        )
        .all(...params) as ConceptSummary[]
    },

    listFacts(cik, opts) {
      const limit = opts.limit ?? 100
      const clauses = ['cik = ?', 'accession_number = ?', 'concept = ?']
      const params: Array<string | number> = [
        cikPad(cik),
        opts.accession,
        opts.concept,
      ]
      if (opts.taxonomy) {
        clauses.push('taxonomy = ?')
        params.push(opts.taxonomy)
      }
      params.push(limit)
      const rows = db
        .prepare(
          `SELECT taxonomy, concept, unit, end_date, start_date, value, form, fy, fp, filed,
                  accession_number AS accession
           FROM facts
           WHERE ${clauses.join(' AND ')}
           ORDER BY COALESCE(end_date, filed) DESC
           LIMIT ?`,
        )
        .all(...params) as FactSummary[]
      return rows
    },

    listConceptFacts(cik, opts) {
      const limit = opts.limit ?? 5000
      const clauses = ['cik = ?', 'end_date IS NOT NULL']
      const params: Array<string | number> = [cikPad(cik)]

      if (opts.taxonomy) {
        clauses.push('(taxonomy = ? OR taxonomy LIKE ?)')
        params.push(opts.taxonomy, `%/${opts.taxonomy}`)
      }

      const concept = opts.concept.trim()
      clauses.push('(LOWER(concept) = LOWER(?) OR concept LIKE ?)')
      params.push(concept, `%${concept}%`)

      params.push(limit)
      return db
        .prepare(
          `SELECT taxonomy, concept, unit, end_date, start_date, value, form, fy, fp, filed,
                  accession_number AS accession
           FROM facts
           WHERE ${clauses.join(' AND ')}
           ORDER BY end_date ASC, filed ASC
           LIMIT ?`,
        )
        .all(...params) as FactSummary[]
    },

    searchFilings(query, limit) {
      const q = query.trim()
      if (!q) return []
      const like = `%${q}%`
      const rows = db
        .prepare(
          `SELECT f.accession_number, f.form, f.filing_date, f.cik, c.name, c.tickers_json
           FROM filings f
           JOIN companies c ON c.cik = f.cik
           WHERE f.accession_number LIKE ? OR f.form LIKE ?
           ORDER BY f.filing_date DESC
           LIMIT ?`,
        )
        .all(like, like, limit) as Array<{
        accession_number: string
        form: string
        filing_date: string
        cik: string
        name: string
        tickers_json: string | null
      }>
      return rows.map((row) => {
        const tickers: string[] = row.tickers_json ? JSON.parse(row.tickers_json) : []
        return {
          accession: row.accession_number,
          form: row.form,
          filing_date: row.filing_date,
          cik: row.cik,
          ticker: tickers[0] ?? null,
          name: row.name,
        }
      })
    },

    upsertEvents(rows) {
      upsertEvents(rows)
    },

    listEvents(cik, opts = {}) {
      const limit = opts.limit ?? 200
      const padded = cikPad(cik)
      const clauses = ['cik = ?']
      const params: Array<string | number> = [padded]

      if (opts.from) {
        clauses.push('published_at >= ?')
        params.push(opts.from)
      }
      if (opts.to) {
        clauses.push('published_at <= ?')
        params.push(`${opts.to}T23:59:59.999Z`)
      }

      params.push(limit)
      return db
        .prepare(
          `SELECT id, source, kind, external_id, title, summary, url, published_at, raw_json
           FROM events
           WHERE ${clauses.join(' AND ')}
           ORDER BY published_at DESC
           LIMIT ?`,
        )
        .all(...params) as EventSummary[]
    },

    getEvent(id) {
      return (
        (db
          .prepare(
            `SELECT id, source, kind, external_id, title, summary, url, published_at, raw_json
             FROM events WHERE id = ? LIMIT 1`,
          )
          .get(id) as EventSummary | undefined) ?? null
      )
    },

    getMeta(key) {
      const row = db
        .prepare(`SELECT value FROM _meta WHERE key = ?`)
        .get(key) as { value: string } | undefined
      return row?.value ?? null
    },

    setMeta(key, value) {
      db.prepare(`INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)`).run(key, value)
    },
  }
}
