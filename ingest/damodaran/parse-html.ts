import type {
  ErpMethodology,
  ErpSnapshot,
  IndustryBetaRow,
  ReitCapRateRow,
  ReitCapRatesDataset,
} from './types.ts'
import { BETAS_URL, HOME_URL, PBVDATA_URL, isReitSector } from './fetch.ts'

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/(\d)\.\s+(\d)/g, '$1.$2')
    .trim()
}

function parsePct(raw: string): number {
  return Number(raw.replace(/%/g, '').trim())
}

function parseMethods(block: string): ErpMethodology | null {
  const m = block.match(
    /([\d.]+)%\s*\(Trailing 12 month, with adjusted payout\);\s*([\d.]+)%\s*\(Trailing 12 month cash yield\);\s*([\d.]+)%\s*\(Average CF yield last 10 years\);\s*([\d.]+)%\s*\(Net cash yield\);\s*([\d.]+)%\s*\(Normalized Earnings[^)]*\)/i,
  )
  if (!m) return null
  return {
    trailingAdjPayout: parsePct(m[1]!),
    trailingCashYield: parsePct(m[2]!),
    avgCfYield10y: parsePct(m[3]!),
    netCashYield: parsePct(m[4]!),
    normalizedEarnings: parsePct(m[5]!),
  }
}

export function parseErpFromHome(html: string, fetchedAt: string): ErpSnapshot {
  const text = stripHtml(html)

  const current = text.match(
    /Implied ERP on ([^=]+)=\s*([\d.]+)%\s*\(Trailing 12 month, with adjusted payout\);\s*([\d.]+)%\s*\(Trailing 12 month cash yield\);\s*([\d.]+)%\s*\(Average CF yield last 10 years\);\s*([\d.]+)%\s*\(Net cash yield\);\s*([\d.]+)%\s*\(Normalized Earnings[^)]*\)[^(]*\(with the US treasury rate of ([\d.]+)%[^)]*default spread \(([\d.]+)%\)[^)]*adjusted dollar riskfree rate of ([\d.]+)%\)/i,
  )

  if (!current) {
    throw new Error('Could not parse implied ERP block from Damodaran home page')
  }

  const impliedErp = parseMethods(current[0].slice(current[0].indexOf('=') + 1))
  if (!impliedErp) throw new Error('Could not parse ERP methodology values')

  const prevBlock = text.match(/Implied ERP in previous month\s*=\s*([^]+?)(?=Downloadable datasets|$)/i)
  const previousMonth = prevBlock ? parseMethods(prevBlock[0]) ?? undefined : undefined

  return {
    asOfDate: current[1]!.trim(),
    riskFreeRate: parsePct(current[7]!),
    defaultSpread: parsePct(current[8]!),
    adjustedRiskFreeRate: parsePct(current[9]!),
    impliedErp,
    previousMonth,
    sourceUrl: HOME_URL,
    fetchedAt,
  }
}

function cellText(td: string): string {
  return stripHtml(td).trim()
}

function parseNumber(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim()
  if (!cleaned || cleaned === 'NA' || cleaned === '—') return null
  if (cleaned.endsWith('%')) return parsePct(cleaned)
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

export function parseIndustryBetasFromHtml(html: string, fetchedAt: string): {
  rows: IndustryBetaRow[]
  sourceUrl: string
  fetchedAt: string
} {
  const rows: IndustryBetaRow[] = []
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi
  let tr: RegExpExecArray | null

  while ((tr = trRe.exec(html))) {
    const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => cellText(m[1]!))
    if (tds.length < 8) continue

    if (tds[0]?.toLowerCase().includes('industry name')) continue

    const industry = tds[0]
    if (!industry || industry.toLowerCase() === 'industry name') continue
    if (/^total|^average|^median/i.test(industry)) continue

    const numFirms = parseNumber(tds[1] ?? '')
    const unleveredBeta = parseNumber(tds[4] ?? '')
    if (numFirms == null || unleveredBeta == null) continue

    rows.push({
      industry,
      numFirms,
      deRatio: parseNumber(tds[2] ?? '') ?? 0,
      taxRate: parseNumber(tds[3] ?? ''),
      unleveredBeta,
      cashToFirmValue: parseNumber(tds[5] ?? ''),
      unleveredBetaAdjCash: parseNumber(tds[6] ?? ''),
      hiLoRisk: parseNumber(tds[7] ?? ''),
      stdDevEquity: parseNumber(tds[8] ?? ''),
    })
  }

  if (!rows.length) {
    throw new Error('Could not parse industry beta rows from Betas.html')
  }

  return { rows, sourceUrl: BETAS_URL, fetchedAt }
}

function normalizeIndustryName(name: string): string {
  return name.replace(/\s+/g, ' ').trim()
}

function parseTableRows(html: string): string[][] {
  const rows: string[][] = []
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi
  let tr: RegExpExecArray | null
  while ((tr = trRe.exec(html))) {
    const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => cellText(m[1]!))
    if (tds.length) rows.push(tds)
  }
  return rows
}

function parseAsOfDate(html: string, fallback: string): string {
  const text = stripHtml(html)
  const m = text.match(/Date of Analysis:\s*Data used is as of\s+([^;]+)/i)
  return m?.[1]?.trim() ?? fallback
}

type WaccLookup = Map<string, { costOfEquity: number; costOfCapital: number }>

function parseWaccBySector(html: string): WaccLookup {
  const lookup: WaccLookup = new Map()
  for (const tds of parseTableRows(html)) {
    if (tds.length < 11) continue
    const industry = normalizeIndustryName(tds[0]!)
    if (!industry || /^(industry name|total market)/i.test(industry)) continue
    if (!isReitSector(industry)) continue
    const costOfEquity = parseNumber(tds[3] ?? '')
    const costOfCapital = parseNumber(tds[10] ?? '')
    if (costOfEquity == null || costOfCapital == null) continue
    lookup.set(industry.toLowerCase(), { costOfEquity, costOfCapital })
  }
  return lookup
}

/** Implied REIT cap rates from ROIC (pbvdata) merged with WACC sector costs. */
export function parseReitCapRatesFromHtml(
  pbvHtml: string,
  waccHtml: string,
  fetchedAt: string,
): ReitCapRatesDataset {
  const waccBySector = parseWaccBySector(waccHtml)
  const rows: ReitCapRateRow[] = []

  for (const tds of parseTableRows(pbvHtml)) {
    if (tds.length < 6) continue
    const propertyType = normalizeIndustryName(tds[0]!)
    if (!propertyType || /^(industry name|total market)/i.test(propertyType)) continue
    if (!isReitSector(propertyType)) continue
    if (/^total|^average|^median/i.test(propertyType)) continue

    const numFirms = parseNumber(tds[1] ?? '')
    const capRate = parseNumber(tds[5] ?? '')
    if (numFirms == null || capRate == null) continue

    const wacc = waccBySector.get(propertyType.toLowerCase())
    rows.push({
      propertyType,
      numFirms,
      capRate,
      roe: parseNumber(tds[3] ?? ''),
      evInvestedCapital: parseNumber(tds[4] ?? ''),
      costOfEquity: wacc?.costOfEquity ?? null,
      costOfCapital: wacc?.costOfCapital ?? null,
    })
  }

  if (!rows.length) {
    throw new Error('Could not parse REIT cap rate rows from pbvdata.html')
  }

  return {
    asOfDate: parseAsOfDate(pbvHtml, 'unknown'),
    rows,
    sourceUrl: PBVDATA_URL,
    fetchedAt,
  }
}
