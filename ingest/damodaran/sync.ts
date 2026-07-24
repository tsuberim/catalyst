import path from 'node:path'
import {
  BETAS_URL,
  ERP_BYMONTH_URL,
  HIST_IMPL_URL,
  HOME_URL,
  PBVDATA_URL,
  WACC_URL,
  discoverCountryRiskUrl,
  fetchDamodaranBytes,
  fetchDamodaranText,
  macroCacheTtlMs,
} from './fetch.ts'
import {
  readCountryRiskCache,
  readErpCache,
  readIndustryBetasCache,
  readMacroFetchedAt,
  readReitCapRatesCache,
  writeCountryRiskCache,
  writeErpCache,
  writeIndustryBetasCache,
  writeRawFile,
  writeRawText,
  writeReitCapRatesCache,
} from './db.ts'
import { parseCountryRiskXlsx } from './parse-xlsx.ts'
import { mergeErpHistory, parseErpByMonthXlsx, parseHistImplXls } from './parse-erp-history.ts'
import { parseErpFromHome, parseIndustryBetasFromHtml, parseReitCapRatesFromHtml } from './parse-html.ts'
import type { MacroSummary } from './types.ts'

function cacheFresh(fetchedAt: string | null | undefined): boolean {
  if (!fetchedAt) return false
  return Date.now() - Date.parse(fetchedAt) < macroCacheTtlMs()
}

export async function syncMacro(force = false): Promise<MacroSummary> {
  const lastFetch = readMacroFetchedAt()
  if (!force && cacheFresh(lastFetch)) {
    const erp = readErpCache()
    const countryRisk = readCountryRiskCache()
    const industryBetas = readIndustryBetasCache()
    const reitCapRates = readReitCapRatesCache()
    if (erp && countryRisk && industryBetas && reitCapRates) {
      return { erp, countryRisk, industryBetas, reitCapRates, cached: true }
    }
  }

  const fetchedAt = new Date().toISOString()
  const homeHtml = await fetchDamodaranText(HOME_URL)
  writeRawText('home.htm', homeHtml)

  const erp = parseErpFromHome(homeHtml, fetchedAt)
  const [erpByMonthBytes, histImplBytes] = await Promise.all([
    fetchDamodaranBytes(ERP_BYMONTH_URL),
    fetchDamodaranBytes(HIST_IMPL_URL),
  ])
  writeRawFile('ERPbymonth.xlsx', erpByMonthBytes)
  writeRawFile('histimpl.xls', histImplBytes)
  erp.history = mergeErpHistory(
    parseErpByMonthXlsx(erpByMonthBytes),
    parseHistImplXls(histImplBytes),
  )
  writeErpCache(erp)

  const countryUrl = discoverCountryRiskUrl(homeHtml)
  const countryBytes = await fetchDamodaranBytes(countryUrl)
  writeRawFile(path.basename(new URL(countryUrl).pathname), countryBytes)
  const countryRisk = parseCountryRiskXlsx(countryBytes, countryUrl, fetchedAt)
  writeCountryRiskCache(countryRisk)

  const betasHtml = await fetchDamodaranText(BETAS_URL)
  writeRawText('Betas.html', betasHtml)
  const industryBetas = parseIndustryBetasFromHtml(betasHtml, fetchedAt)
  writeIndustryBetasCache(industryBetas)

  const [pbvHtml, waccHtml] = await Promise.all([
    fetchDamodaranText(PBVDATA_URL),
    fetchDamodaranText(WACC_URL),
  ])
  writeRawText('pbvdata.html', pbvHtml)
  writeRawText('wacc.html', waccHtml)
  const reitCapRates = parseReitCapRatesFromHtml(pbvHtml, waccHtml, fetchedAt)
  writeReitCapRatesCache(reitCapRates)

  return { erp, countryRisk, industryBetas, reitCapRates, cached: false }
}

let syncPromise: Promise<MacroSummary> | null = null

/** Refresh macro cache at most once per TTL; dedupe concurrent calls. */
export function ensureMacroSynced(force = false): Promise<MacroSummary> {
  if (!force && cacheFresh(readMacroFetchedAt())) {
    const erp = readErpCache()
    const countryRisk = readCountryRiskCache()
    const industryBetas = readIndustryBetasCache()
    const reitCapRates = readReitCapRatesCache()
    if (erp && countryRisk && industryBetas && reitCapRates) {
      return Promise.resolve({ erp, countryRisk, industryBetas, reitCapRates, cached: true })
    }
  }

  if (!syncPromise) {
    syncPromise = syncMacro(force).finally(() => {
      syncPromise = null
    })
  }
  return syncPromise
}
