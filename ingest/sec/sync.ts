import fs from 'node:fs'
import path from 'node:path'
import { secJson } from './client.ts'
import { getRepo } from './db.ts'
import { factsFromCompanyFacts, type SecCompanyFacts } from './facts.ts'
import { cikPad, rawDir } from './paths.ts'
import {
  companyFromSubmissions,
  filingsFromRecent,
} from './repo.ts'
import { loadTickers, resolveTicker } from './tickers.ts'
import type { SecSubmissions, TickerRow } from './types.ts'

export type SyncResult = {
  company: TickerRow
  filings: number
  facts: number
}

function writeJson(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, JSON.stringify(data))
}

export async function syncTicker(ticker: string): Promise<SyncResult> {
  await loadTickers()
  const company = await resolveTicker(ticker)
  const cik = cikPad(company.cik)
  const dir = rawDir(cik)

  const submissions = await secJson<SecSubmissions>(
    `https://data.sec.gov/submissions/CIK${cik}.json`,
  )
  writeJson(path.join(dir, 'submissions.json'), submissions)

  const factsPayload = await secJson<SecCompanyFacts>(
    `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`,
  )
  writeJson(path.join(dir, 'companyfacts.json'), factsPayload)

  const repo = getRepo()
  const syncedAt = new Date().toISOString()
  const companyRow = companyFromSubmissions(submissions, syncedAt)
  const filingRows = filingsFromRecent(cik, submissions.filings.recent)
  const factRows = factsFromCompanyFacts(cik, factsPayload)

  repo.upsertCompany(companyRow)
  repo.upsertFilings(filingRows)
  repo.replaceFacts(cik, factRows)

  return {
    company: {
      cik,
      ticker: company.ticker,
      name: submissions.name || company.name,
    },
    filings: filingRows.length,
    facts: factRows.length,
  }
}
