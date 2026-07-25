import fs from 'node:fs'
import path from 'node:path'
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters'
import { convertFilingToMarkdown } from './markdown.ts'
import { filingDir } from './paths.ts'

/** Bump when chunking logic changes (invalidates cached .chunks files). */
const CHUNKS_CACHE_VERSION = 6

const DEFAULT_MAX_CHUNK_SIZE = 1500
const DEFAULT_OVERLAP = 200
/** Merge chunks whose body is below this size (unless they have enough sentences). */
export const MIN_CHUNK_BODY_CHARS = 200
export const MIN_CHUNK_SENTENCES = 2
const HEADER_RE = /^(#{1,6})\s+(.+)$/
const BOLD_HEADER_RE = /^\*\*(.+)\*\*$/
const ITALIC_HEADER_RE = /^\*([^*]+)\*$/
const TABLE_SECTION_TITLE_RE = /^\|\s*\|\s*([^|]+?)\s*\|\s*$/
/** Sentence fragment starting with a dollar amount but no subject (e.g. "of which $10.6 billion, if recognized"). */
export const AMOUNT_FRAGMENT_START_RE =
  /^(?:of which\s+)?\$[\d,.]+\s+(?:billion|million|trillion)s?,?\s+if recognized\b/i
const SENTENCE_END_RE = /[.!?]["')\]]*$/
const SENTENCE_SPLIT_RE = /(?<=[.!?])\s+/

export type MarkdownChunk = {
  index: number
  startLine: number
  endLine: number
  headerPath: string[]
  text: string
  embedText: string
}

export type ChunkMarkdownOptions = {
  maxChunkSize?: number
  overlap?: number
}

export type FilingMarkdownChunks = {
  accession: string
  filename: string
  kind: 'html' | 'xml' | 'text' | 'image'
  chunks: MarkdownChunk[]
  cached: boolean
}

type HeaderEntry = { level: number; raw: string }

type MarkdownSection = {
  startLine: number
  endLine: number
  text: string
  headerPath: string[]
}

type SectionBlock =
  | { kind: 'text'; text: string; startOffset: number }
  | { kind: 'table'; text: string; startOffset: number }

function isPipeTableLine(line: string): boolean {
  const trimmed = line.trim()
  return trimmed.startsWith('|') && trimmed.includes('|', 1)
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim()
  if (!isPipeTableLine(trimmed)) return false
  return /^[\s|:-]+$/.test(trimmed.slice(1, -1)) && /-/.test(trimmed)
}

function parseSectionBlocks(sectionText: string): SectionBlock[] {
  const lines = sectionText.split('\n')
  const blocks: SectionBlock[] = []
  let i = 0
  let lineStart = 0

  while (i < lines.length) {
    if (isPipeTableLine(lines[i])) {
      const startOffset = lineStart
      const tableLines: string[] = []
      while (i < lines.length && isPipeTableLine(lines[i])) {
        tableLines.push(lines[i])
        lineStart += lines[i].length + 1
        i++
      }
      blocks.push({
        kind: 'table',
        text: tableLines.join('\n'),
        startOffset,
      })
      continue
    }

    const startOffset = lineStart
    const textLines: string[] = []
    while (i < lines.length && !isPipeTableLine(lines[i])) {
      textLines.push(lines[i])
      lineStart += lines[i].length + 1
      i++
    }
    if (textLines.length > 0) {
      blocks.push({
        kind: 'text',
        text: textLines.join('\n'),
        startOffset,
      })
    }
  }

  return blocks
}

/** Table data row with no numeric cells (category / line-item label only). */
export function isLabelOnlyTableRow(row: string): boolean {
  const trimmed = row.trim()
  if (!isPipeTableLine(trimmed) || isTableSeparatorLine(trimmed)) return false
  return !/\d/.test(trimmed)
}

/** Group label-only table rows with the next row that contains values. */
export function groupTableDataRows(dataRows: string[]): string[][] {
  const groups: string[][] = []
  let pendingLabels: string[] = []

  for (const row of dataRows) {
    if (isLabelOnlyTableRow(row)) {
      pendingLabels.push(row)
      continue
    }
    groups.push([...pendingLabels, row])
    pendingLabels = []
  }

  if (pendingLabels.length > 0 && groups.length > 0) {
    groups[groups.length - 1].push(...pendingLabels)
  }

  return groups
}

/** Short label-only body with no numbers or sentence (e.g. "U.S. Treasury securities"). */
export function isLabelOnlyBody(text: string): boolean {
  const body = stripMarkdownHeaders(text).trim()
  if (!body || /\d/.test(body)) return false
  if (SENTENCE_END_RE.test(body)) return false

  const lines = body.split('\n').filter((line) => line.trim())
  if (lines.length === 0 || lines.length > 4) return false

  return lines.every((line) => {
    const trimmed = line.trim()
    if (isPipeTableLine(trimmed)) return isLabelOnlyTableRow(trimmed)
    const words = trimmed.replace(/^\*\*|\*\*$/g, '').split(/\s+/).filter(Boolean)
    return words.length > 0 && words.length <= 10
  })
}

/** Split pipe tables by row groups, repeating header/separator in each chunk. */
export function chunkTableText(tableText: string, maxChunkSize: number): string[] {
  const lines = tableText.split('\n')
  if (lines.length === 0) return []

  const full = tableText.trim()
  if (full.length <= maxChunkSize) return [tableText]

  const header = lines[0]
  const separator = lines.length > 1 && isTableSeparatorLine(lines[1]) ? lines[1] : null
  const headerBlock = separator ? `${header}\n${separator}` : header
  const dataRows = separator ? lines.slice(2) : lines.slice(1)

  if (dataRows.length === 0) return [tableText]

  const rowGroups = groupTableDataRows(dataRows)
  if (rowGroups.length === 0) return []

  const chunks: string[] = []
  let rowBatch: string[] = []

  for (const group of rowGroups) {
    const candidate = [headerBlock, ...rowBatch, ...group].join('\n')
    if (rowBatch.length > 0 && candidate.length > maxChunkSize) {
      chunks.push([headerBlock, ...rowBatch].join('\n'))
      rowBatch = [...group]
    } else {
      rowBatch.push(...group)
    }
  }

  if (rowBatch.length > 0) {
    chunks.push([headerBlock, ...rowBatch].join('\n'))
  }

  return chunks.length > 0 ? chunks : [tableText]
}

function chunksCachePath(cik: string, accession: string, filename: string): string {
  const safe = filename.replace(/[/\\]/g, '__')
  return path.join(
    filingDir(cik, accession),
    `${safe}.chunks.v${CHUNKS_CACHE_VERSION}.json`,
  )
}

function parseHeader(line: string): HeaderEntry | null {
  const trimmed = line.trim()
  const match = trimmed.match(HEADER_RE)
  if (match) return { level: match[1].length, raw: line.trimEnd() }

  const bold = trimmed.match(BOLD_HEADER_RE)
  if (bold && bold[1].length <= 120) return { level: 4, raw: line.trimEnd() }

  const italic = trimmed.match(ITALIC_HEADER_RE)
  if (italic && italic[1].length <= 80 && !italic[1].includes('.')) {
    return { level: 5, raw: line.trimEnd() }
  }

  return null
}

/** Bold/italic section markers and table titles within chunk body text. */
export function sectionMarkersFromText(text: string): string[] {
  const markers: string[] = []
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    const bold = trimmed.match(BOLD_HEADER_RE)
    if (bold && bold[1].length <= 120) {
      markers.push(trimmed)
      continue
    }
    const italic = trimmed.match(ITALIC_HEADER_RE)
    if (italic && italic[1].length <= 80 && !italic[1].includes('.')) {
      markers.push(trimmed)
      continue
    }
    const tableTitle = trimmed.match(TABLE_SECTION_TITLE_RE)
    if (tableTitle && tableTitle[1].trim().length <= 80) {
      markers.push(tableTitle[1].trim())
    }
  }
  return markers
}

export function isAmountFragmentStart(text: string): boolean {
  return AMOUNT_FRAGMENT_START_RE.test(text.trim())
}

function enrichHeaderPath(headerPath: string[], text: string, inherited: string[]): string[] {
  const inline = sectionMarkersFromText(text)
  if (headerPath.length > 0) {
    const extra = inline.filter((marker) => !headerPath.includes(marker))
    return extra.length > 0 ? [...headerPath, ...extra] : headerPath
  }
  if (inline.length > 0) return inline
  return inherited.length > 0 ? [...inherited] : headerPath
}

function updateHeaderStack(stack: HeaderEntry[], header: HeaderEntry): string[] {
  while (stack.length > 0 && stack[stack.length - 1].level >= header.level) {
    stack.pop()
  }
  stack.push(header)
  return stack.map((entry) => entry.raw)
}

function formatEmbedText(headerPath: string[], body: string): string {
  const breadcrumb = headerPath.map((h) => h.replace(/^#{1,6}\s+/, '').replace(/^\*\*|\*\*$/g, '').trim()).join(' › ')
  const trimmed = body.trim()
  if (!breadcrumb) return trimmed
  if (!trimmed) return breadcrumb
  return `${breadcrumb}\n\n${trimmed}`
}

function stripMarkdownHeaders(text: string): string {
  return text
    .split('\n')
    .filter((line) => !HEADER_RE.test(line.trim()))
    .join('\n')
    .trim()
}

export function splitSentences(text: string): string[] {
  return text.split(SENTENCE_SPLIT_RE).map((s) => s.trim()).filter(Boolean)
}

export function countBodySentences(text: string): number {
  return splitSentences(stripMarkdownHeaders(text)).length
}

export function bodyCharCount(text: string): number {
  return stripMarkdownHeaders(text).length
}

function endsWithSentenceBoundary(text: string): boolean {
  const trimmed = text.trimEnd()
  if (!trimmed) return true
  return SENTENCE_END_RE.test(trimmed)
}

/** True when chunk body is too small for standalone fact extraction context. */
export function isSmallChunkBody(text: string): boolean {
  const body = stripMarkdownHeaders(text)
  if (!body) return true
  if (body.length >= MIN_CHUNK_BODY_CHARS) return false
  if (countBodySentences(text) >= MIN_CHUNK_SENTENCES) return false
  const words = body.split(/\s+/).filter(Boolean)
  if (words.length >= 8 && SENTENCE_END_RE.test(body.trim())) return false
  return true
}

function isHeaderOnlySection(text: string): boolean {
  const lines = text.split('\n').filter((line) => line.trim())
  return lines.length > 0 && lines.every((line) => HEADER_RE.test(line.trim()))
}

function shouldMergeSplitParts(buffer: string, next: string): boolean {
  const nextTrimmed = next.trim()
  if (!endsWithSentenceBoundary(buffer)) return true
  if (isAmountFragmentStart(nextTrimmed)) return true
  if (/^[a-z(]/.test(nextTrimmed)) return true
  return false
}

function coalesceMidSentenceParts(parts: string[], maxChunkSize: number): string[] {
  if (parts.length <= 1) return parts

  const result: string[] = []
  let buffer = parts[0]

  for (let i = 1; i < parts.length; i++) {
    const next = parts[i]
    const combined = `${buffer}\n${next}`
    if (shouldMergeSplitParts(buffer, next) && combined.length <= maxChunkSize) {
      buffer = combined
    } else {
      result.push(buffer)
      buffer = next
    }
  }

  result.push(buffer)
  return result
}

type RawChunk = {
  startLine: number
  endLine: number
  text: string
  headerPath: string[]
}

function mergeTwoChunks(a: RawChunk, b: RawChunk): RawChunk {
  const separator = a.text.endsWith('\n') || b.text.startsWith('\n') ? '' : '\n'
  return {
    startLine: Math.min(a.startLine, b.startLine),
    endLine: Math.max(a.endLine, b.endLine),
    text: `${a.text}${separator}${b.text}`,
    headerPath: a.headerPath.length >= b.headerPath.length ? a.headerPath : b.headerPath,
  }
}

function canMergeChunks(a: RawChunk, b: RawChunk, maxChunkSize: number): boolean {
  const combinedLen = a.text.length + b.text.length + 1
  if (combinedLen > maxChunkSize * 1.25) return false

  if (isLabelOnlyBody(a.text) || isLabelOnlyBody(b.text)) return true

  const aSmall = isSmallChunkBody(a.text)
  const bSmall = isSmallChunkBody(b.text)
  if (!aSmall && !bSmall) return false

  if (JSON.stringify(a.headerPath) !== JSON.stringify(b.headerPath)) {
    const bBody = stripMarkdownHeaders(b.text)
    const midSentenceSplit =
      !endsWithSentenceBoundary(a.text) || /^[a-z(]/.test(bBody.trim())
    if (!midSentenceSplit) return false
    const tiny = Math.min(bodyCharCount(a.text), bodyCharCount(b.text))
    if (tiny > 80) return false
  }

  return true
}

/** Merge adjacent undersized chunks to preserve sentence and list context. */
export function mergeSmallChunks(chunks: RawChunk[], maxChunkSize: number): RawChunk[] {
  if (chunks.length <= 1) return chunks

  const merged: RawChunk[] = []
  let i = 0

  while (i < chunks.length) {
    let current = { ...chunks[i] }
    i++

    while (i < chunks.length && canMergeChunks(current, chunks[i], maxChunkSize)) {
      current = mergeTwoChunks(current, chunks[i])
      i++
    }

    if (
      merged.length > 0 &&
      isSmallChunkBody(current.text) &&
      canMergeChunks(merged[merged.length - 1], current, maxChunkSize)
    ) {
      current = mergeTwoChunks(merged.pop()!, current)
    }

    merged.push(current)
  }

  return merged
}

/** Final pass: fold leftover label-only chunks into neighbors. */
export function absorbLabelOnlyChunks(chunks: RawChunk[], maxChunkSize: number): RawChunk[] {
  if (chunks.length <= 1) return chunks

  const result: RawChunk[] = []

  for (let i = 0; i < chunks.length; i++) {
    const current = chunks[i]
    if (!isLabelOnlyBody(current.text)) {
      result.push(current)
      continue
    }

    const prev = result.at(-1)
    if (prev && prev.text.length + current.text.length + 1 <= maxChunkSize * 1.25) {
      result[result.length - 1] = mergeTwoChunks(prev, current)
      continue
    }

    const next = chunks[i + 1]
    if (next && current.text.length + next.text.length + 1 <= maxChunkSize * 1.25) {
      result.push(mergeTwoChunks(current, next))
      i++
      continue
    }

    // Orphan label with no neighbor room — drop rather than emit useless chunk.
  }

  return result.length > 0 ? result : chunks
}

function splitIntoSections(markdown: string): MarkdownSection[] {
  const lines = markdown.split('\n')
  const sections: MarkdownSection[] = []
  const headerStack: HeaderEntry[] = []
  let sectionStart = 1
  let sectionLines: string[] = []
  let sectionHeaderPath: string[] = []

  const flush = (endLine: number) => {
    if (sectionLines.length === 0) return
    sections.push({
      startLine: sectionStart,
      endLine,
      text: sectionLines.join('\n'),
      headerPath: [...sectionHeaderPath],
    })
    sectionLines = []
  }

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1
    const header = parseHeader(lines[i])
    if (header) {
      flush(lineNumber - 1)
      sectionHeaderPath = updateHeaderStack(headerStack, header)
      sectionStart = lineNumber
    }
    sectionLines.push(lines[i])
  }

  if (sectionLines.length > 0) {
    flush(lines.length)
  }

  return sections
}

function lineRangeForOffsets(
  sectionStartLine: number,
  sectionText: string,
  startOffset: number,
  endOffset: number,
): { startLine: number; endLine: number } {
  const before = sectionText.slice(0, startOffset)
  const chunk = sectionText.slice(startOffset, endOffset)
  const startLine = sectionStartLine + Math.max(0, before.split('\n').length - 1)
  const endLine = startLine + Math.max(0, chunk.split('\n').length - 1)
  return { startLine, endLine }
}

function rangeForPart(
  section: MarkdownSection,
  part: string,
  searchFrom: number,
): { range: { startLine: number; endLine: number; text: string }; nextSearchFrom: number } {
  const idx = section.text.indexOf(part, searchFrom)
  const startOffset = idx >= 0 ? idx : searchFrom
  const endOffset = startOffset + part.length
  const { startLine, endLine } = lineRangeForOffsets(
    section.startLine,
    section.text,
    startOffset,
    endOffset,
  )
  return {
    range: { startLine, endLine, text: part },
    nextSearchFrom: endOffset,
  }
}

async function splitTextBlock(
  section: MarkdownSection,
  text: string,
  textStartOffset: number,
  maxChunkSize: number,
  overlap: number,
): Promise<Array<{ startLine: number; endLine: number; text: string }>> {
  const trimmed = text.trim()
  if (!trimmed) return []

  if (trimmed.length <= maxChunkSize) {
    const startOffset = textStartOffset
    const endOffset = startOffset + text.length
    const { startLine, endLine } = lineRangeForOffsets(
      section.startLine,
      section.text,
      startOffset,
      endOffset,
    )
    return [{ startLine, endLine, text }]
  }

  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: maxChunkSize,
    chunkOverlap: overlap,
    separators: ['\n\n', '\n', '. ', '! ', '? ', '; ', ', ', ' ', ''],
  })
  const parts = coalesceMidSentenceParts(await splitter.splitText(text), maxChunkSize)
  const ranges: Array<{ startLine: number; endLine: number; text: string }> = []
  let searchFrom = textStartOffset

  for (const part of parts) {
    const idx = section.text.indexOf(part, searchFrom)
    const startOffset = idx >= 0 ? idx : searchFrom
    const endOffset = startOffset + part.length
    const { startLine, endLine } = lineRangeForOffsets(
      section.startLine,
      section.text,
      startOffset,
      endOffset,
    )
    ranges.push({ startLine, endLine, text: part })
    searchFrom = Math.max(textStartOffset, endOffset - overlap)
  }

  return ranges
}

async function splitSection(
  section: MarkdownSection,
  maxChunkSize: number,
  overlap: number,
): Promise<Array<{ startLine: number; endLine: number; text: string }>> {
  const trimmed = section.text.trim()
  if (!trimmed) return []

  if (trimmed.length <= maxChunkSize) {
    return [
      {
        startLine: section.startLine,
        endLine: section.endLine,
        text: section.text,
      },
    ]
  }

  const blocks = parseSectionBlocks(section.text)
  const ranges: Array<{ startLine: number; endLine: number; text: string }> = []

  for (const block of blocks) {
    if (block.kind === 'table') {
      const parts = chunkTableText(block.text, maxChunkSize)
      let searchFrom = block.startOffset
      for (const part of parts) {
        const { range, nextSearchFrom } = rangeForPart(section, part, searchFrom)
        ranges.push(range)
        searchFrom = nextSearchFrom
      }
      continue
    }

    ranges.push(
      ...(await splitTextBlock(
        section,
        block.text,
        block.startOffset,
        maxChunkSize,
        overlap,
      )),
    )
  }

  return ranges
}

export async function chunkMarkdown(
  markdown: string,
  options: ChunkMarkdownOptions = {},
): Promise<MarkdownChunk[]> {
  const maxChunkSize = options.maxChunkSize ?? DEFAULT_MAX_CHUNK_SIZE
  const overlap = options.overlap ?? DEFAULT_OVERLAP
  const sections = splitIntoSections(markdown)
  const rawChunks: RawChunk[] = []
  let inheritedHeaderPath: string[] = []

  for (let si = 0; si < sections.length; si++) {
    let section = sections[si]

    // Header-only sections: prepend heading to the next section for context.
    if (isHeaderOnlySection(section.text) && si + 1 < sections.length) {
      const next = sections[si + 1]
      section = {
        ...next,
        startLine: section.startLine,
        text: `${section.text.trim()}\n\n${next.text.trim()}`,
        headerPath: next.headerPath,
      }
      si++
    }

    const parts = await splitSection(section, maxChunkSize, overlap)
    for (const part of parts) {
      const headerPath = enrichHeaderPath(section.headerPath, part.text, inheritedHeaderPath)
      const inline = sectionMarkersFromText(part.text)
      if (section.headerPath.length > 0) {
        inheritedHeaderPath = section.headerPath
      } else if (inline.length > 0) {
        inheritedHeaderPath = inline
      } else if (headerPath.length > 0) {
        inheritedHeaderPath = headerPath
      }
      rawChunks.push({
        ...part,
        headerPath,
      })
    }
  }

  if (rawChunks.length === 0 && markdown.trim()) {
    rawChunks.push({
      startLine: 1,
      endLine: markdown.split('\n').length,
      text: markdown,
      headerPath: [],
    })
  }

  const merged = mergeSmallChunks(rawChunks, maxChunkSize)
  const absorbed = absorbLabelOnlyChunks(merged, maxChunkSize)

  return absorbed.map((chunk, index) => ({
    index,
    startLine: chunk.startLine,
    endLine: chunk.endLine,
    headerPath: chunk.headerPath,
    text: chunk.text,
    embedText: formatEmbedText(chunk.headerPath, chunk.text),
  }))
}

export async function getFilingMarkdownChunks(
  cik: string,
  accession: string,
  filename: string,
  options: ChunkMarkdownOptions = {},
): Promise<FilingMarkdownChunks> {
  const cachePath = chunksCachePath(cik, accession, filename)
  if (fs.existsSync(cachePath)) {
    const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as FilingMarkdownChunks
    return { ...cached, cached: true }
  }

  const { kind, markdown } = await convertFilingToMarkdown(cik, accession, filename)
  const chunks = await chunkMarkdown(markdown, options)
  const payload: FilingMarkdownChunks = {
    accession,
    filename,
    kind,
    chunks,
    cached: false,
  }

  fs.mkdirSync(path.dirname(cachePath), { recursive: true })
  fs.writeFileSync(cachePath, JSON.stringify(payload))

  return payload
}
