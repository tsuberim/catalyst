import XLSX from 'xlsx'
import {
  cellNumber,
  excelSerialToIso,
  extractZipEntry,
  parseSharedStrings,
  parseWorksheet,
} from './parse-xlsx.ts'
import type { ErpHistoryRow } from './types.ts'

const MONTHLY_ERP_COL = 'I'
const MONTHLY_RF_COL = 'C'
const ANNUAL_CUTOFF_YEAR = 2007

/** Monthly implied ERP from ERPbymonth.xlsx (Sep 2008 – present). */
export function parseErpByMonthXlsx(bytes: Buffer): ErpHistoryRow[] {
  const sharedXml = extractZipEntry(bytes, 'xl/sharedStrings.xml')?.toString('utf8')
  if (!sharedXml) throw new Error('Missing sharedStrings in ERPbymonth.xlsx')

  const sheetXml = extractZipEntry(bytes, 'xl/worksheets/sheet1.xml')?.toString('utf8')
  if (!sheetXml) throw new Error('Missing worksheet in ERPbymonth.xlsx')

  const rows = parseWorksheet(sheetXml, parseSharedStrings(sharedXml))
  const history: ErpHistoryRow[] = []

  for (const [rowNum, row] of rows) {
    if (rowNum < 2) continue
    const serial = cellNumber(row, 'A')
    const erp = cellNumber(row, MONTHLY_ERP_COL)
    const riskFree = cellNumber(row, MONTHLY_RF_COL)
    if (serial == null || erp == null || riskFree == null) continue

    history.push({
      asOfDate: excelSerialToIso(serial),
      erp,
      riskFree,
    })
  }

  if (!history.length) {
    throw new Error('No monthly ERP rows parsed from ERPbymonth.xlsx')
  }

  return history
}

const ANNUAL_ERP_COLUMNS = [
  'Implied Premium (FCFE with sustainable Payout)',
  'Implied ERP (FCFE)',
  'Implied Premium (DDM)',
] as const

function pickAnnualErp(row: Record<string, string | number | null>): number | null {
  for (const col of ANNUAL_ERP_COLUMNS) {
    const value = row[col]
    if (typeof value === 'number') return value
  }
  return null
}

/** Annual implied ERP from histimpl.xls (1961 – 2007, before monthly series). */
export function parseHistImplXls(bytes: Buffer): ErpHistoryRow[] {
  const workbook = XLSX.read(bytes, { type: 'buffer' })
  const sheet = workbook.Sheets['Historical Impl Premiums']
  if (!sheet) throw new Error('Missing "Historical Impl Premiums" sheet in histimpl.xls')

  const table = XLSX.utils.sheet_to_json<Record<string, string | number | null>>(sheet, {
    range: 6,
    defval: null,
    raw: true,
  })

  const history: ErpHistoryRow[] = []
  for (const row of table) {
    const year = row.Year
    if (typeof year !== 'number' || year < 1960 || year > ANNUAL_CUTOFF_YEAR) continue

    const riskFree = row['T.Bond Rate']
    const erp = pickAnnualErp(row)
    if (typeof riskFree !== 'number' || erp == null) continue

    history.push({
      asOfDate: `${year}-12-31`,
      erp,
      riskFree,
    })
  }

  if (!history.length) {
    throw new Error('No annual ERP rows parsed from histimpl.xls')
  }

  return history
}

/** Monthly rows win on duplicate as-of dates; result sorted ascending. */
export function mergeErpHistory(monthly: ErpHistoryRow[], annual: ErpHistoryRow[]): ErpHistoryRow[] {
  const byDate = new Map<string, ErpHistoryRow>()
  for (const row of annual) byDate.set(row.asOfDate, row)
  for (const row of monthly) byDate.set(row.asOfDate, row)
  return [...byDate.values()].sort((a, b) => a.asOfDate.localeCompare(b.asOfDate))
}
