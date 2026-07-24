import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getDb } from '../sec/db.ts'
import type {
  CountryRiskDataset,
  ErpSnapshot,
  IndustryBetaDataset,
  MacroSummary,
  ReitCapRatesDataset,
} from './types.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const MACRO_RAW_DIR = path.join(root, 'data', 'damodaran', 'raw')

let tableReady = false

function ensureTable(): void {
  if (tableReady) return
  getDb().exec(`
    CREATE TABLE IF NOT EXISTS macro_cache (
      series TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      source_url TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );
  `)
  tableReady = true
}

type CacheRow = { data_json: string; source_url: string; fetched_at: string }

function readSeries<T>(series: string): (T & { sourceUrl: string; fetchedAt: string }) | null {
  ensureTable()
  const row = getDb()
    .prepare(`SELECT data_json, source_url, fetched_at FROM macro_cache WHERE series = ?`)
    .get(series) as CacheRow | undefined
  if (!row) return null
  return {
    ...(JSON.parse(row.data_json) as T),
    sourceUrl: row.source_url,
    fetchedAt: row.fetched_at,
  }
}

function writeSeries(series: string, sourceUrl: string, fetchedAt: string, data: unknown): void {
  ensureTable()
  getDb()
    .prepare(
      `INSERT OR REPLACE INTO macro_cache (series, data_json, source_url, fetched_at) VALUES (?, ?, ?, ?)`,
    )
    .run(series, JSON.stringify(data), sourceUrl, fetchedAt)
}

export function readErpCache(): ErpSnapshot | null {
  return readSeries<Omit<ErpSnapshot, 'sourceUrl' | 'fetchedAt'>>('erp')
}

export function writeErpCache(snapshot: ErpSnapshot): void {
  const { sourceUrl, fetchedAt, ...data } = snapshot
  writeSeries('erp', sourceUrl, fetchedAt, data)
}

export function readCountryRiskCache(): CountryRiskDataset | null {
  return readSeries<Omit<CountryRiskDataset, 'sourceUrl' | 'fetchedAt'>>('country_risk')
}

export function writeCountryRiskCache(dataset: CountryRiskDataset): void {
  const { sourceUrl, fetchedAt, ...data } = dataset
  writeSeries('country_risk', sourceUrl, fetchedAt, data)
}

export function readIndustryBetasCache(): IndustryBetaDataset | null {
  return readSeries<Omit<IndustryBetaDataset, 'sourceUrl' | 'fetchedAt'>>('industry_betas')
}

export function writeIndustryBetasCache(dataset: IndustryBetaDataset): void {
  const { sourceUrl, fetchedAt, ...data } = dataset
  writeSeries('industry_betas', sourceUrl, fetchedAt, data)
}

export function readReitCapRatesCache(): ReitCapRatesDataset | null {
  return readSeries<Omit<ReitCapRatesDataset, 'sourceUrl' | 'fetchedAt'>>('reit_cap_rates')
}

export function writeReitCapRatesCache(dataset: ReitCapRatesDataset): void {
  const { sourceUrl, fetchedAt, ...data } = dataset
  writeSeries('reit_cap_rates', sourceUrl, fetchedAt, data)
}

export function readMacroFetchedAt(): string | null {
  ensureTable()
  const row = getDb()
    .prepare(`SELECT MAX(fetched_at) AS fetched_at FROM macro_cache`)
    .get() as { fetched_at: string | null } | undefined
  return row?.fetched_at ?? null
}

export function readMacroSummary(): MacroSummary | null {
  const erp = readErpCache()
  const countryRisk = readCountryRiskCache()
  const industryBetas = readIndustryBetasCache()
  const reitCapRates = readReitCapRatesCache()
  if (!erp || !countryRisk || !industryBetas || !reitCapRates) return null
  return { erp, countryRisk, industryBetas, reitCapRates, cached: true }
}

export function writeRawFile(name: string, bytes: Buffer): string {
  fs.mkdirSync(MACRO_RAW_DIR, { recursive: true })
  const filePath = path.join(MACRO_RAW_DIR, name)
  fs.writeFileSync(filePath, bytes)
  return filePath
}

export function writeRawText(name: string, text: string): string {
  return writeRawFile(name, Buffer.from(text, 'utf8'))
}
