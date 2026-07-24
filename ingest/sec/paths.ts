import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

export const DATA_DIR = path.join(root, 'data', 'sec')
export const DB_PATH = path.join(DATA_DIR, 'catalyst.db')
export const TICKERS_PATH = path.join(DATA_DIR, 'company_tickers.json')

export function cikPad(cik: number | string): string {
  return String(cik).replace(/^0+/, '').padStart(10, '0')
}

export function rawDir(cik: string): string {
  return path.join(DATA_DIR, 'raw', cikPad(cik))
}

export function filingDir(cik: string, accession: string): string {
  const accn = accession.replace(/-/g, '')
  return path.join(DATA_DIR, 'filings', cikPad(cik), accn)
}
