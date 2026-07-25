import type { MarkdownChunk } from './markdown-chunks.ts'
import { canonicalFactPeriod } from '../../src/lib/fact-period.ts'

export type TableExtractedFact = {
  kind: 'number'
  statement: string
  value: number
  unit: string
  period?: string
  quote: string
}

const MAX_TABLE_FACTS_PER_CHUNK = 8

function isPipeTableLine(line: string): boolean {
  const t = line.trim()
  return t.startsWith('|') && t.includes('|', 1)
}

function isSeparatorLine(line: string): boolean {
  const t = line.trim()
  if (!isPipeTableLine(t)) return false
  return /^[\s|:-]+$/.test(t.slice(1, -1)) && /-/.test(t)
}

function splitCells(row: string): string[] {
  const parts = row.trim().split('|').map((c) => c.trim())
  if (parts[0] === '') parts.shift()
  if (parts.at(-1) === '') parts.pop()
  return parts
}

/** Infer USD scale from chunk prose (e.g. "dollars in millions"). */
export function inferChunkScaleUnit(text: string): string {
  if (/dollars in billions|\(\$?\s*in billions\)|\(\$ in billions\)/i.test(text)) return 'USD billions'
  if (/dollars in millions|\(\$?\s*in millions\)|\(\$ in millions\)/i.test(text)) return 'USD millions'
  if (/dollars in thousands|\(\$?\s*in thousands\)/i.test(text)) return 'USD thousands'
  if (/shares/i.test(text) && !/\$/.test(text)) return 'shares'
  return 'USD millions'
}

function inferShareCountUnit(text: string): string {
  if (/shares in thousands|shares of common stock[^)]*\(in thousands\)|\(in thousands\)[^)]*shares/i.test(text)) {
    return 'shares (thousands)'
  }
  if (/rsus?\s*\(\s*in thousands\s*\)/i.test(text)) return 'shares (thousands)'
  return 'shares'
}

/** Infer metric noun from section heading / intro sentence. */
export function inferMetricNoun(text: string, headerPath: string[]): string {
  const combined = `${headerPath.join(' ')} ${text.slice(0, 400)}`.toLowerCase()
  if (/net sales|net revenue/.test(combined)) return 'net sales'
  if (/gross margin/.test(combined)) return 'gross margin'
  if (/deferred tax assets|deferred tax liabilities/.test(combined)) return 'deferred tax'
  if (/\boperating expenses\b/.test(combined)) return 'operating expense'
  if (/provision for income taxes|effective tax rate/.test(combined)) return 'provision for income taxes'
  if (/shareholders' equity|total assets|total liabilities|accumulated deficit/.test(combined)) {
    return 'equity'
  }
  if (/fair value/.test(combined)) return 'fair value'
  if (/lease liabilit|undiscounted liabilit|operating leases|finance leases/.test(combined)) return 'lease liabilities'
  if (/term debt|notes payable|debt principal/.test(combined)) return 'term debt principal'
  if (/amortized cost/.test(combined)) return 'amortized cost'
  if (/shares purchased|share repurchase|repurchased.*shares|shares of common stock|common stock outstanding/i.test(combined)) {
    return 'shares'
  }
  return 'amount'
}

export function cleanMetricLabel(label: string): string {
  return label.replace(/\s*\(\d+\)\s*/g, ' ').replace(/\s+/g, ' ').trim()
}

function shouldSkipTable(text: string, headers: string[]): boolean {
  if (headers.some((h) => /^page$/i.test(h.trim()))) return true
  if (/index to consolidated financial statements|financial statement schedules/i.test(text)) return true
  if (/exhibits required|exhibit number|item 601 of regulation|incorporated by reference.*exhibit/i.test(text)) return true
  if (/securities registered pursuant to section 12\(b\)|title of each class.*trading symbol/i.test(text)) {
    return true
  }
  if (/cumulative total shareholder return|stock performance|dividend-reinvested basis|assumes \$100 was invested/i.test(text)) {
    return true
  }
  return false
}

function unitFromColumnHeader(header: string, chunkText: string): string | null {
  const h = header.toLowerCase()
  if (/^page$/i.test(h.trim())) return null
  if (/shares purchased|number of shares|share count|number of rsus/.test(h)) {
    return inferShareCountUnit(chunkText)
  }
  if (/fair value per|per rsu|grant-date fair value|price per share|average price/.test(h)) {
    return 'USD per share'
  }
  if (/percent|change/.test(h) && !/20\d{2}/.test(h)) return null
  return null
}

function unitFromRowLabel(label: string, cell: string, chunkText: string): string | null {
  const l = label.toLowerCase()
  if (/earnings per share|\/\s*share\b|per share/i.test(l) && /\$/.test(cell)) return 'USD per share'
  if (
    /weighted-average.*shares|shares outstanding|effect of dilutive share|number of rsus|common stock outstanding|common stock repurchased|common stock issued/i.test(
      l,
    )
  ) {
    return inferShareCountUnit(chunkText)
  }
  if (/^net income$/i.test(l.trim())) return inferChunkScaleUnit(chunkText)
  return null
}

function shouldAppendMetric(label: string, metric: string): boolean {
  if (metric === 'amount' || metric === 'shares' || metric === 'equity') return false
  const ll = label.toLowerCase()
  const mm = metric.toLowerCase()
  if (ll.includes(mm)) return false
  const metricWords = mm.split(/\s+/).filter(Boolean)
  const overlap = metricWords.filter((w) => ll.includes(w)).length
  if (overlap >= Math.max(1, metricWords.length - 1)) return false
  return true
}

function isYearRangeCell(cell: string): boolean {
  return /^\d{4}\s*[–—-]\s*\d{4}$/.test(cell.trim())
}

function isSectionHeaderLabel(label: string): boolean {
  return /:\s*$/.test(label.trim())
}

function isMaturityScheduleTable(table: ParsedTable): boolean {
  const yearRows = table.rows.filter((r) => /^\d{4}$/.test((r[0] ?? '').trim()))
  return yearRows.length >= 3
}

function shouldSkipRow(label: string, cell: string, value: number, chunkText: string): boolean {
  const l = label.toLowerCase().trim()
  if (!l || /^gross margin:?$/i.test(l)) return true
  if (isSectionHeaderLabel(label)) return true
  if (isYearRangeCell(cell)) return true
  if (/^20\d{2}$/.test(label.trim()) && value >= 1900 && value <= 2100 && !/\$/.test(cell)) return true
  if (/^\d+\.\d+$/.test(l.trim())) return true
  if (/^level \d/i.test(l)) return true
  if (/^beginning balances$|^ending balances$/i.test(l)) return true
  if (/^common stock and additional paid-in capital:$|^accumulated deficit:$|^retained earnings:$/i.test(l)) {
    return true
  }
  if (/^consolidated statements of|^notes to consolidated|^reports of independent|^schedule of|^index to/i.test(l)) {
    return true
  }
  if (/^(apple inc\.|s&p|dow jones|nasdaq)/i.test(l) && value <= 500 && !/\$/.test(cell)) return true
  if (/^september 20\d{2}$/i.test(l)) return true
  if (/^open market and privately negotiated purchases$/i.test(l) && !cell.includes('$')) {
    // keep — share counts from repurchase table
    return false
  }
  if (value < 100 && l.length > 50 && !/\$/.test(cell) && !/%/.test(cell)) return true
  return false
}

function parseCellValue(cell: string): { value: number; unit: string } | null {
  const raw = cell.trim()
  if (!raw || raw === '—' || raw === '-') return null
  if (isYearRangeCell(raw)) return null
  if (/^\d{4}$/.test(raw) && !/\$/.test(raw)) return null

  const pct = raw.match(/^\(?\s*([\d,]+(?:\.\d+)?)\s*\)?\s*%/)
  if (pct) {
    const value = Number.parseFloat(pct[1].replace(/,/g, ''))
    if (!Number.isFinite(value)) return null
    return { value, unit: 'percent' }
  }

  const cleaned = raw.replace(/[()]/g, '').trim()
  const m = cleaned.match(/^\$?\s*([\d,]+(?:\.\d+)?)\s*(billion|million|trillion|thousand)?/i)
  if (!m) return null
  const value = Number.parseFloat(m[1].replace(/,/g, ''))
  if (!Number.isFinite(value)) return null
  if (m[2]) {
    const mag = m[2].toLowerCase()
    return { value, unit: mag === 'billion' || mag === 'million' || mag === 'trillion' ? `USD ${mag}s` : 'USD' }
  }
  return { value, unit: '' }
}

function periodFromHeader(header: string): string | undefined {
  const t = header.trim()
  const fy = t.match(/^FY(20\d{2})$/i)
  if (fy) return canonicalFactPeriod(`FY${fy[1]}`) ?? undefined
  const year = t.match(/(20\d{2})/)
  if (year) return canonicalFactPeriod(`FY${year[1]}`) ?? undefined
  return undefined
}

function isYearColumn(header: string): boolean {
  const t = header.trim()
  if (/adjusted cost|fair value|unrealized|securities|equivalents/i.test(t)) return false
  if (/^(?:FY)?20\d{2}$/.test(t)) return true
  if (/20\d{2}\s*[—–-]\s*amount/i.test(t)) return true
  if (
    /20\d{2}/.test(t) &&
    /(?:january|february|march|april|may|june|july|august|september|october|november|december|year|ended|fiscal|amount)/i.test(
      t,
    )
  ) {
    return true
  }
  return false
}

function valueColumnIndex(table: ParsedTable, headerIndex: number): number {
  return headerIndex
}

function columnIndexByName(table: ParsedTable, pattern: RegExp): number | null {
  for (let ci = 0; ci < table.headers.length; ci++) {
    if (pattern.test(table.headers[ci])) return valueColumnIndex(table, ci)
  }
  return null
}

function inferPeriodFromChunkText(text: string, header: string): string | undefined {
  const fiscalYear = text.match(/\b(?:fiscal|for)\s+(20\d{2})\b/i)
  if (fiscalYear) return canonicalFactPeriod(`FY${fiscalYear[1]}`) ?? undefined
  const prose = text
    .split('\n')
    .filter((l) => !l.trim().startsWith('|'))
    .join('\n')
  const asOfFull = prose.match(/as of\s+(\w+\s+\d{1,2},\s+20\d{2})/i)
  if (asOfFull) {
    const d = parseMonthDayYear(asOfFull[1])
    if (d) return canonicalFactPeriod(d) ?? undefined
  }
  const fromHeader = header.match(/(20\d{2})/)
  if (fromHeader && /amount|fiscal|year|ended|september|20\d{2}\s*[—–-]/i.test(header)) {
    return canonicalFactPeriod(`FY${fromHeader[1]}`) ?? undefined
  }
  return undefined
}

function periodFromRowLabel(label: string): string | undefined {
  const asOf = label.match(/as of\s+(\w+\s+\d{1,2},\s+20\d{2})/i)
  if (!asOf) return undefined
  const d = parseMonthDayYear(asOf[1])
  return d ? (canonicalFactPeriod(d) ?? undefined) : undefined
}

const MONTH_TO_NUM: Record<string, string> = {
  january: '01',
  february: '02',
  march: '03',
  april: '04',
  may: '05',
  june: '06',
  july: '07',
  august: '08',
  september: '09',
  october: '10',
  november: '11',
  december: '12',
}

function parseMonthDayYear(raw: string): string | null {
  const m = raw.trim().match(/^(\w+)\s+(\d{1,2}),\s+(20\d{2})$/i)
  if (!m) return null
  const month = MONTH_TO_NUM[m[1].toLowerCase()]
  if (!month) return null
  const day = m[2].padStart(2, '0')
  return `${m[3]}-${month}-${day}`
}

/** Parse subsection rows like "June 29, 2025 to August 2, 2025:" → 2025-06-29/2025-08-02 */
export function parseTablePeriodHeader(label: string): string | null {
  const cleaned = label.replace(/:$/, '').trim()
  const range = cleaned.match(/^(.+?)\s+to\s+(.+)$/i)
  if (!range) return null
  const start = parseMonthDayYear(range[1])
  const end = parseMonthDayYear(range[2])
  if (!start || !end) return null
  return canonicalFactPeriod(`${start}/${end}`)
}

function isTablePeriodHeaderRow(row: string[], label: string): boolean {
  if (!parseTablePeriodHeader(label)) return false
  return row.slice(1).every((cell) => !parseCellValue(cell))
}

function aggregatePeriodRange(periods: string[]): string | undefined {
  if (periods.length === 0) return undefined
  const starts = periods.map((p) => p.split('/')[0]).sort()
  const ends = periods.map((p) => p.split('/')[1]).sort()
  return canonicalFactPeriod(`${starts[0]}/${ends[ends.length - 1]}`) ?? undefined
}

function isSkipColumn(header: string): boolean {
  if (/maturit|effective interest rate|adjusted cost|unrealized|amortized cost/i.test(header)) return true
  return /change|%/i.test(header) && !isYearColumn(header)
}

type ParsedTable = { headers: string[]; rows: string[][]; headerLine: string }

/** Tables whose first pipe row is a year (e.g. | 2026 | $ |) misparsed as header. */
function normalizeMaturityTable(table: ParsedTable): ParsedTable {
  if (table.headers.length > 2) return table
  if (!table.headers.every((h) => /^20\d{2}$/.test(h.trim()) || h.trim() === '$')) return table
  return {
    headers: ['Period', 'Amount'],
    rows: [table.headers, ...table.rows],
    headerLine: '| Period | Amount |',
  }
}

function parsePipeTables(text: string): ParsedTable[] {
  const lines = text.split('\n')
  const tables: ParsedTable[] = []
  let i = 0
  while (i < lines.length) {
    if (!isPipeTableLine(lines[i])) {
      i++
      continue
    }
    const block: string[] = []
    while (i < lines.length && isPipeTableLine(lines[i])) {
      block.push(lines[i])
      i++
    }
    if (block.length < 2) continue
    const sepIdx = block.findIndex(isSeparatorLine)
    if (sepIdx < 0) continue
    const headerLine = block[sepIdx - 1] ?? block[0]
    const headers = splitCells(headerLine)
    const dataRows = block.slice(sepIdx + 1).map(splitCells).filter((r) => r.length > 0)
    if (headers.length >= 2 && dataRows.length > 0) {
      tables.push(normalizeMaturityTable({ headers, rows: dataRows, headerLine }))
    }
  }
  return tables
}

/** Deterministic number facts from markdown pipe tables in a chunk. */
export function extractTableFactsFromChunk(chunk: MarkdownChunk): TableExtractedFact[] {
  const text = chunk.text
  const tables = parsePipeTables(text)
  if (tables.length === 0) return []

  const unit = inferChunkScaleUnit(text)
  const metric = inferMetricNoun(text, chunk.headerPath)
  const facts: TableExtractedFact[] = []
  const seen = new Set<string>()

  for (const table of tables) {
    if (shouldSkipTable(text, table.headers)) continue

    type ValueCol = { idx: number; period?: string; unitHint: string | null }
    const valueCols: ValueCol[] = []

    for (let ci = 0; ci < table.headers.length; ci++) {
      const h = table.headers[ci]
      if (isSkipColumn(h)) continue
      const headerUnit = unitFromColumnHeader(h, text)
      if (headerUnit === null && /^page$/i.test(h.trim())) continue
      if (isYearColumn(h)) {
        valueCols.push({
          idx: valueColumnIndex(table, ci),
          period: periodFromHeader(h),
          unitHint: headerUnit,
        })
      } else if (headerUnit) {
        valueCols.push({ idx: valueColumnIndex(table, ci), unitHint: headerUnit })
      }
    }

    const maturitySchedule = isMaturityScheduleTable(table)
    const totalColIdx = table.headers.findIndex((h) => /^total$/i.test(h.trim()))
    const perShareColIdx = table.headers.findIndex((h) =>
      /fair value per|per rsu|grant-date fair value|price per share/i.test(h),
    )
    const shareColIdx = table.headers.findIndex((h) =>
      /shares purchased|number of shares|number of rsus/i.test(h),
    )

    let targetCols: ValueCol[]
    const distinctUnitHints = [...new Set(valueCols.map((c) => c.unitHint).filter(Boolean))]
    if (distinctUnitHints.length > 1) {
      targetCols = valueCols.filter((c) => c.unitHint)
    } else if (perShareColIdx >= 0 && shareColIdx >= 0) {
      targetCols = [
        { idx: valueColumnIndex(table, shareColIdx), unitHint: inferShareCountUnit(text) },
        { idx: valueColumnIndex(table, perShareColIdx), unitHint: 'USD per share' },
      ]
    } else if (totalColIdx >= 0 && table.headers.length >= 3) {
      targetCols = [
        {
          idx: valueColumnIndex(table, totalColIdx),
          unitHint: null,
          period: maturitySchedule ? undefined : inferPeriodFromChunkText(text, ''),
        },
      ]
    } else if (valueCols.some((c) => c.unitHint?.startsWith('shares'))) {
      targetCols = valueCols.filter((c) => c.unitHint?.startsWith('shares'))
      const dollarCol = table.headers.findIndex(
        (h) => /\$|amount|total/i.test(h) && !/price per share|average price|shares purchased|fair value per|per rsu/i.test(h),
      )
      if (dollarCol >= 0) {
        targetCols.push({
          idx: valueColumnIndex(table, dollarCol),
          unitHint: null,
          period: inferPeriodFromChunkText(text, ''),
        })
      }
    } else if (valueCols.length > 0) {
      targetCols = [valueCols[0]]
    } else {
      let ci = perShareColIdx >= 0 ? perShareColIdx : 0
      if (table.headers.length <= 2) {
        const amountCol = table.headers.findIndex((h) => /amount|total|value/i.test(h))
        if (amountCol >= 0) ci = amountCol
      }
      targetCols = [
        {
          idx: valueColumnIndex(table, ci),
          unitHint: perShareColIdx >= 0 ? 'USD per share' : null,
          period: inferPeriodFromChunkText(text, ''),
        },
      ]
    }

    const sortedRows = [...table.rows].sort((a, b) => {
      const aTotal = /^total/i.test(a[0] ?? '') ? -1 : 0
      const bTotal = /^total/i.test(b[0] ?? '') ? -1 : 0
      return aTotal - bTotal
    })

    let scanPeriod: string | undefined
    const tablePeriodRanges: string[] = []
    const periodByRow = new Map<string, string>()
    const tableAggregatePeriod = (() => {
      for (const row of table.rows) {
        const rawLabel = (row[0] ?? '').replace(/^\*\*|\*\*$/g, '').trim()
        const label = cleanMetricLabel(rawLabel)
        if (!label) continue
        if (isTablePeriodHeaderRow(row, label)) {
          scanPeriod = parseTablePeriodHeader(label) ?? undefined
          if (scanPeriod) tablePeriodRanges.push(scanPeriod)
          continue
        }
        const rowKey = row.join('\t')
        if (/^total/i.test(label)) {
          const agg = aggregatePeriodRange(tablePeriodRanges)
          if (agg) periodByRow.set(rowKey, agg)
        } else if (scanPeriod) {
          periodByRow.set(rowKey, scanPeriod)
        }
      }
      return aggregatePeriodRange(tablePeriodRanges)
    })()

    for (const row of sortedRows) {
      if (facts.length >= MAX_TABLE_FACTS_PER_CHUNK) break
      const rawLabel = (row[0] ?? '').replace(/^\*\*|\*\*$/g, '').trim()
      const label = cleanMetricLabel(rawLabel)
      if (!label) continue

      const rowKey = row.join('\t')
      const rowPeriod = periodByRow.get(rowKey) || tableAggregatePeriod

      for (const col of targetCols) {
        if (col.idx >= row.length) continue
        const cell = row[col.idx]
        const parsed = parseCellValue(cell)
        if (!parsed || parsed.value === 0) continue
        if (shouldSkipRow(label, cell, parsed.value, text)) continue
        if (isTablePeriodHeaderRow(row, label)) continue
        if (/^20\d{2}$/.test(label) && parsed.value === Number.parseInt(label, 10)) continue
        if (/^total/i.test(label) && col.unitHint === 'USD per share' && parsed.value > 1000) continue

        const rowUnit = unitFromRowLabel(label, cell, text)
        const factUnit =
          rowUnit ||
          col.unitHint ||
          parsed.unit ||
          (/\$/.test(cell) ? unit : unit)
        if (!factUnit) continue
        if (/^percentage\b/i.test(label) && factUnit !== 'percent') continue
        if (/%/.test(cell) && factUnit !== 'percent') continue

        const value = parsed.value

        let statement = label
        if (/^20\d{2}$/.test(label) && metric !== 'amount') {
          statement = `${metric} (${label})`
        } else if (shouldAppendMetric(label, metric) && !col.unitHint?.startsWith('shares')) {
          statement = `${label} ${metric}`
        }
        if (factUnit.startsWith('shares') && !/shares?|rsus?/i.test(statement)) {
          statement = `${label} (shares)`
        }
        if (factUnit === 'USD per share' && !/per share|per rsu/i.test(statement)) {
          statement = `${label} (per share)`
        }

        const key = `${statement}|${col.period ?? ''}|${value}|${factUnit}`
        if (seen.has(key)) continue
        seen.add(key)

        const formatted = value.toLocaleString('en-US')
        const rowLine =
          text.split('\n').find((line) => {
            const t = line.trim()
            if (!isPipeTableLine(t) || !t.toLowerCase().includes(label.toLowerCase())) return false
            return t.includes(formatted) || t.replace(/[$,\s]/g, '').includes(String(value))
          }) ?? `| ${row.join(' | ')} |`
        const quote = rowLine.trim()

        const labelPeriod = periodFromRowLabel(label)
        let period = col.period || rowPeriod || labelPeriod
        if (!period && !maturitySchedule) {
          period = inferPeriodFromChunkText(text, table.headers.find((h) => /20\d{2}/.test(h)) ?? '')
        }

        facts.push({
          kind: 'number',
          statement,
          value,
          unit: factUnit,
          period,
          quote,
        })
      }
    }
  }

  return facts
}

type ProgramContext = { label: string; period?: string }

function sentenceAround(text: string, index: number, length: number): string {
  const before = text.slice(0, index)
  const after = text.slice(index + length)
  const start = Math.max(before.lastIndexOf('.') + 1, before.lastIndexOf('(') + 1, 0)
  const endRel = after.search(/[.]\s/)
  const end = endRel >= 0 ? index + length + endRel + 1 : Math.min(text.length, index + length + 160)
  return text.slice(start, end).trim()
}

/** Resolve which repurchase program a match refers to from nearby prose. */
export function parseRepurchaseProgramContext(text: string, matchIndex: number): ProgramContext | null {
  const ctx = text.slice(Math.max(0, matchIndex - 220), matchIndex + 80)
  const announced = ctx.match(/On\s+(\w+)\s+\d{1,2},\s+(20\d{2}),?\s+the Company announced/i)
  if (announced) {
    const label = `${announced[1]} ${announced[2]}`
    return { label, period: canonicalFactPeriod(`FY${announced[2]}`) ?? undefined }
  }
  const programRef = ctx.match(/(?:under|of)\s+the\s+(\w+)\s+(20\d{2})\s+program/i)
  if (programRef) {
    const label = `${programRef[1]} ${programRef[2]} program`
    return { label, period: canonicalFactPeriod(`FY${programRef[2]}`) ?? undefined }
  }
  const mayProgram = ctx.match(/(\w+)\s+(20\d{2})\s+program/i)
  if (mayProgram) {
    const label = `${mayProgram[1]} ${mayProgram[2]} program`
    return { label, period: canonicalFactPeriod(`FY${mayProgram[2]}`) ?? undefined }
  }
  return null
}

function parseUtilizationPeriod(text: string, matchIndex: number): string | undefined {
  const ctx = text.slice(Math.max(0, matchIndex - 120), matchIndex + 120)
  const q4 = ctx.match(/fourth quarter of\s+(20\d{2})/i)
  if (q4) return canonicalFactPeriod(`FY${q4[1]}-Q4`) ?? undefined
  const asOf = ctx.match(/as of\s+\w+\s+\d{1,2},\s+(20\d{2})/i)
  if (asOf) {
    const full = ctx.match(/as of\s+(\w+\s+\d{1,2},\s+20\d{2})/i)
    if (full) {
      const d = parseMonthDayYear(full[1])
      if (d) return canonicalFactPeriod(d) ?? undefined
    }
    return canonicalFactPeriod(`FY${asOf[1]}`) ?? undefined
  }
  return undefined
}

/** Regex extraction for common prose patterns (buybacks, tax benefits, share count). */
export function extractProseNumberFacts(text: string): TableExtractedFact[] {
  const facts: TableExtractedFact[] = []
  const defaultPeriod = (() => {
    const yearMatch = text.match(/\b(20\d{2})\b/)
    return yearMatch ? (canonicalFactPeriod(`FY${yearMatch[1]}`) ?? undefined) : undefined
  })()

  const authPattern = /repurchase up to\s+\$\s*([\d,.]+)\s+(billion|million)/gi
  for (const match of text.matchAll(authPattern)) {
    const m = match[0].match(/\$\s*([\d,.]+)\s+(billion|million)/i)
    if (!m || match.index == null) continue
    const v = Number.parseFloat(m[1].replace(/,/g, ''))
    const mag = m[2].toLowerCase()
    if (!Number.isFinite(v) || v <= 0) continue
    const program = parseRepurchaseProgramContext(text, match.index)
    const label = program?.label ?? 'unknown date'
    facts.push({
      kind: 'number',
      statement: `Share repurchase program authorization (${label})`,
      value: v,
      unit: `USD ${mag}s`,
      period: program?.period ?? defaultPeriod,
      quote: sentenceAround(text, match.index, match[0].length),
    })
  }

  const utilPattern =
    /(?:utilized[^$]{0,60}\$\s*([\d,.]+)\s+(billion|million)|\$\s*([\d,.]+)\s+(million|billion)[^.]{0,60}utilized)/gi
  for (const match of text.matchAll(utilPattern)) {
    const m =
      match[0].match(/utilized[^$]*\$\s*([\d,.]+)\s+(billion|million)/i) ??
      match[0].match(/\$\s*([\d,.]+)\s+(million|billion)/i)
    if (!m || match.index == null) continue
    const v = Number.parseFloat(m[1].replace(/,/g, ''))
    const mag = m[2].toLowerCase()
    if (!Number.isFinite(v) || v <= 0) continue
    const program = parseRepurchaseProgramContext(text, match.index)
    const utilPeriod = parseUtilizationPeriod(text, match.index) ?? program?.period ?? defaultPeriod
    const programLabel = program?.label ?? 'program'
    facts.push({
      kind: 'number',
      statement: `Share repurchase program utilization (${programLabel})`,
      value: v,
      unit: `USD ${mag}s`,
      period: utilPeriod,
      quote: sentenceAround(text, match.index, match[0].length).slice(0, 200),
    })
  }

  const shareRep = text.match(
    /repurchased\s+([\d,.]+)\s+(million|billion)?\s*shares[^.]*?(?:for\s+\$\s*([\d,.]+)\s+(billion|million))?/i,
  )
  if (shareRep) {
    const coeff = Number.parseFloat(shareRep[1].replace(/,/g, ''))
    const mult = shareRep[2]?.toLowerCase() === 'billion' ? 1e9 : shareRep[2]?.toLowerCase() === 'million' ? 1e6 : 1
    if (Number.isFinite(coeff) && coeff > 0) {
      facts.push({
        kind: 'number',
        statement: 'Common stock repurchased (shares)',
        value: coeff * mult,
        unit: 'shares',
        quote: shareRep[0],
      })
    }
    if (shareRep[3] && shareRep[4]) {
      const v = Number.parseFloat(shareRep[3].replace(/,/g, ''))
      const mag = shareRep[4].toLowerCase()
      if (Number.isFinite(v) && v > 0) {
        facts.push({
          kind: 'number',
          statement: 'Share repurchase program spend',
          value: v,
          unit: `USD ${mag}s`,
          quote: shareRep[0],
        })
      }
    }
  }

  const taxBenefit = text.match(
    /gross unrecognized tax benefits was\s+\$\s*([\d,.]+)\s+(billion|million)/i,
  )
  if (taxBenefit) {
    const v = Number.parseFloat(taxBenefit[1].replace(/,/g, ''))
    if (Number.isFinite(v) && v > 0) {
      facts.push({
        kind: 'number',
        statement: 'Gross unrecognized tax benefits',
        value: v,
        unit: `USD ${taxBenefit[2].toLowerCase()}s`,
        quote: taxBenefit[0],
      })
    }
  }

  const ofWhich = text.match(
    /of which\s+\$\s*([\d,.]+)\s+(billion|million)[^.]*if recognized[^.]*effective tax rate/i,
  )
  if (ofWhich) {
    const v = Number.parseFloat(ofWhich[1].replace(/,/g, ''))
    if (Number.isFinite(v) && v > 0) {
      facts.push({
        kind: 'number',
        statement: 'Unrecognized tax benefits (effective tax rate impact portion)',
        value: v,
        unit: `USD ${ofWhich[2].toLowerCase()}s`,
        quote: ofWhich[0],
      })
    }
  }

  return facts
}

export function extractDeterministicFacts(chunk: MarkdownChunk): TableExtractedFact[] {
  const tableFacts = extractTableFactsFromChunk(chunk)
  const proseFacts = extractProseNumberFacts(chunk.text)
  const merged: TableExtractedFact[] = []
  const seen = new Set<string>()

  for (const f of [...tableFacts, ...proseFacts]) {
    const key = `${f.kind}|${f.statement}|${f.kind === 'number' ? f.value : ''}|${f.period ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(f)
  }

  return merged.slice(0, MAX_TABLE_FACTS_PER_CHUNK)
}

/** Merge LLM facts with deterministic extractions; prefer LLM when overlapping. */
export function supplementChunkFacts<T extends { kind: string; statement: string; quote: string; period?: string; value?: number }>(
  chunk: MarkdownChunk,
  llmFacts: T[],
): T[] {
  const deterministic = extractDeterministicFacts(chunk)
  if (deterministic.length === 0) return llmFacts
  if (llmFacts.length === 0) return deterministic as unknown as T[]

  const out: T[] = [...llmFacts]
  const covered = new Set(
    llmFacts.map((f) =>
      f.kind === 'number' ? `${f.statement}|${f.period ?? ''}` : f.statement,
    ),
  )

  for (const d of deterministic) {
    const key = d.kind === 'number' ? `${d.statement}|${d.period ?? ''}` : d.statement
    if (covered.has(key)) continue
    // Fill in LLM facts with label-only quotes
    const weakLlm = llmFacts.find(
      (f) =>
        f.kind === 'number' &&
        f.statement.toLowerCase() === d.statement.toLowerCase() &&
        !/\d/.test(f.quote),
    )
    if (weakLlm && weakLlm.kind === 'number') {
      weakLlm.quote = d.quote
      if (!weakLlm.period && d.period) weakLlm.period = d.period
      continue
    }
    out.push(d as unknown as T)
    covered.add(key)
  }

  return out.slice(0, 10)
}
