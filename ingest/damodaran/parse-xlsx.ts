import { inflateRawSync } from 'node:zlib'
import type { CountryRiskDataset, CountryRiskRow } from './types.ts'

function decodeXml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
}

export function extractZipEntry(zip: Buffer, entryName: string): Buffer | null {
  let offset = 0
  while (offset + 30 <= zip.length) {
    if (zip.readUInt32LE(offset) !== 0x04034b50) break
    const compression = zip.readUInt16LE(offset + 8)
    const compressedSize = zip.readUInt32LE(offset + 18)
    const nameLen = zip.readUInt16LE(offset + 26)
    const extraLen = zip.readUInt16LE(offset + 28)
    const nameStart = offset + 30
    const name = zip.subarray(nameStart, nameStart + nameLen).toString('utf8')
    const dataStart = nameStart + nameLen + extraLen
    if (name === entryName) {
      const compressed = zip.subarray(dataStart, dataStart + compressedSize)
      if (compression === 0) return Buffer.from(compressed)
      if (compression === 8) return inflateRawSync(compressed)
      throw new Error(`Unsupported zip compression ${compression} for ${entryName}`)
    }
    offset = dataStart + compressedSize
  }
  return null
}

export function parseSharedStrings(xml: string): string[] {
  const strings: string[] = []
  const siRe = /<si>([\s\S]*?)<\/si>/g
  let match: RegExpExecArray | null
  while ((match = siRe.exec(xml))) {
    const parts = [...match[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) =>
      decodeXml(m[1]!),
    )
    strings.push(parts.join(''))
  }
  return strings
}

type SheetRows = Map<number, Map<string, string | number>>

export function parseWorksheet(xml: string, sharedStrings: string[]): SheetRows {
  const rows: SheetRows = new Map()
  const rowRe = /<row r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g
  let rowMatch: RegExpExecArray | null

  while ((rowMatch = rowRe.exec(xml))) {
    const rowNum = Number(rowMatch[1])
    const cells = new Map<string, string | number>()
    const cellRe = /<c r="([A-Z]+)\d+"([^>]*)>([\s\S]*?)<\/c>/g
    let cellMatch: RegExpExecArray | null

    while ((cellMatch = cellRe.exec(rowMatch[2]))) {
      const col = cellMatch[1]!
      const attrs = cellMatch[2]!
      const inner = cellMatch[3]!
      const type = attrs.match(/\bt="([^"]+)"/)?.[1]
      const value = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1]
      if (value == null) continue
      const raw = decodeXml(value)

      if (type === 's') {
        cells.set(col, sharedStrings[Number(raw)] ?? raw)
      } else if (type === 'str') {
        cells.set(col, raw)
      } else if (type === 'b') {
        cells.set(col, raw === '1' ? 1 : 0)
      } else {
        const n = Number(raw)
        cells.set(col, Number.isFinite(n) ? n : raw)
      }
    }

    rows.set(rowNum, cells)
  }

  return rows
}

function cellString(row: Map<string, string | number> | undefined, col: string): string {
  const value = row?.get(col)
  if (value == null) return ''
  return String(value).trim()
}

export function cellNumber(row: Map<string, string | number> | undefined, col: string): number | null {
  const value = row?.get(col)
  if (value == null || value === 'NA') return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function excelSerialToIso(serial: number): string {
  const ms = Date.UTC(1904, 0, 1) + serial * 86_400_000
  return new Date(ms).toISOString().slice(0, 10)
}

function resolveCountrySheet(zip: Buffer): string {
  const workbookXml = extractZipEntry(zip, 'xl/workbook.xml')?.toString('utf8') ?? ''
  const relsXml = extractZipEntry(zip, 'xl/_rels/workbook.xml.rels')?.toString('utf8') ?? ''

  const sheets = [...workbookXml.matchAll(/<sheet name="([^"]+)"[^>]*r:id="([^"]+)"/g)]
  const target = sheets.find(([_, name]) => name === 'ERPs by country')?.[2]
  if (!target) return 'xl/worksheets/sheet4.xml'

  const rel = relsXml.match(new RegExp(`Id="${target}"[^>]*Target="([^"]+)"`))
  if (!rel?.[1]) return 'xl/worksheets/sheet4.xml'
  return rel[1].startsWith('worksheets/') ? `xl/${rel[1]}` : rel[1]
}

export function parseCountryRiskXlsx(
  zipBytes: Buffer,
  sourceUrl: string,
  fetchedAt: string,
): CountryRiskDataset {
  const sharedXml = extractZipEntry(zipBytes, 'xl/sharedStrings.xml')?.toString('utf8')
  if (!sharedXml) throw new Error('Missing sharedStrings in country risk workbook')

  const sheetPath = resolveCountrySheet(zipBytes)
  const sheetXml = extractZipEntry(zipBytes, sheetPath)?.toString('utf8')
  if (!sheetXml) throw new Error(`Missing worksheet ${sheetPath} in country risk workbook`)

  const sharedStrings = parseSharedStrings(sharedXml)
  const rows = parseWorksheet(sheetXml, sharedStrings)

  const dateSerial = cellNumber(rows.get(2), 'B')
  const asOfDate = dateSerial != null ? excelSerialToIso(dateSerial) : fetchedAt.slice(0, 10)

  const countryRows: CountryRiskRow[] = []
  for (let r = 9; r <= 220; r++) {
    const row = rows.get(r)
    const country = cellString(row, 'A')
    if (!country || country === 'Country' || /^average$|^median$/i.test(country)) continue

    const totalErp = cellNumber(row, 'E')
    const crp = cellNumber(row, 'F')
    if (totalErp == null && crp == null) continue

    countryRows.push({
      country,
      region: cellString(row, 'B'),
      rating: cellString(row, 'C'),
      defaultSpread: cellNumber(row, 'D') ?? 0,
      totalEquityRiskPremium: totalErp ?? 0,
      countryRiskPremium: crp ?? 0,
      cdsSpread: cellNumber(row, 'G'),
    })
  }

  if (!countryRows.length) {
    throw new Error('No country risk rows parsed from workbook')
  }

  return { asOfDate, rows: countryRows, sourceUrl, fetchedAt }
}
