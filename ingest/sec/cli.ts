#!/usr/bin/env node
import { closeDb } from './db.ts'
import { getCompany, listCompanies, listFilings } from './query.ts'
import { syncTicker } from './sync.ts'
import { loadTickers, searchTickers } from './tickers.ts'

async function main(): Promise<void> {
  const [cmd, ...args] = process.argv.slice(2)

  switch (cmd) {
    case 'tickers': {
      await loadTickers(args.includes('--refresh'))
      console.log('Ticker map synced to SQLite.')
      break
    }
    case 'search': {
      const q = args[0]
      if (!q) throw new Error('Usage: sec search <query>')
      const rows = await searchTickers(q)
      for (const row of rows) {
        console.log(`${row.ticker.padEnd(8)} ${row.cik}  ${row.name}`)
      }
      break
    }
    case 'sync': {
      const ticker = args[0]
      if (!ticker) throw new Error('Usage: sec sync <TICKER>')
      console.log(`Syncing ${ticker.toUpperCase()}…`)
      const result = await syncTicker(ticker)
      console.log(
        `OK ${result.company.ticker} (${result.company.cik}) — ${result.filings} filings`,
      )
      break
    }
    case 'list': {
      for (const c of listCompanies()) {
        console.log(
          `${(c.ticker ?? '').padEnd(8)} ${c.cik}  filings=${c.filing_count}  ${c.name}`,
        )
      }
      break
    }
    case 'filings': {
      const ticker = args[0]
      if (!ticker) throw new Error('Usage: sec filings <TICKER> [FORM]')
      const company = getCompany(ticker)
      if (!company) throw new Error(`Not synced: ${ticker}. Run: npm run sec -- sync ${ticker}`)
      const rows = listFilings(company.cik, { form: args[1], limit: 40 })
      for (const row of rows) {
        console.log(`${row.filing_date}  ${row.form.padEnd(10)} ${row.accession}`)
      }
      break
    }
    default:
      console.log(`Catalyst SEC ingest

Commands:
  tickers [--refresh]     Sync SEC company_tickers.json → SQLite
  search <query>          Search tickers
  sync <TICKER>           Download submissions → SQLite
  list                    List synced companies
  filings <TICKER> [FORM] Show indexed filings

Data: ./data/sec/
`)
      if (cmd) process.exitCode = 1
  }
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exitCode = 1
  })
  .finally(() => closeDb())
