/**
 * Sanity-check chunks and facts for a filing. Usage:
 *   npx tsx ingest/sec/facts-sanity.ts 0000320193-25-000079
 */
import fs from 'node:fs'
import path from 'node:path'
import { chunkMarkdown, isLabelOnlyBody } from './markdown-chunks.ts'
import {
  expandFragmentQuote,
  expandNumericQuote,
  isChunkTooVagueForExtraction,
  isMisclassifiedNumericTextFact,
  isProceduralFact,
  isRejectedZeroValue,
  isUnsupportedInference,
  isVagueFactStatement,
  isVerbatimStatement,
  type ExtractedFact,
} from './chunk-facts.ts'
import { filingDir } from './paths.ts'

type Issue = { severity: 'error' | 'warn'; chunkIndex: number; code: string; detail: string }

function findPrimaryFile(dir: string): string | null {
  for (const name of fs.readdirSync(dir)) {
    if (name.endsWith('.htm.v3.md')) return name.replace(/\.v3\.md$/, '')
  }
  return null
}

function auditChunk(index: number, text: string, headerPath: string[]): Issue[] {
  const issues: Issue[] = []
  if (isLabelOnlyBody(text)) {
    issues.push({ severity: 'error', chunkIndex: index, code: 'label_only_chunk', detail: text.slice(0, 120) })
  }
  if (isChunkTooVagueForExtraction({ index, text, headerPath, embedText: text, startLine: 0, endLine: 0 })) {
    if (/\d/.test(text)) {
      issues.push({ severity: 'warn', chunkIndex: index, code: 'vague_but_has_numbers', detail: text.slice(0, 120) })
    }
  }
  if (headerPath.length === 0 && text.length > 80) {
    issues.push({ severity: 'warn', chunkIndex: index, code: 'untitled_section', detail: text.slice(0, 80) })
  }
  // Table rows without numbers in chunk body
  for (const line of text.split('\n')) {
    if (/^\|/.test(line.trim()) && !/^\|[\s|:-]+\|$/.test(line.trim()) && !/\d/.test(line)) {
      if (!/Segment|Item|Note|Description|Amount|Year|FY/i.test(line)) {
        issues.push({ severity: 'warn', chunkIndex: index, code: 'table_row_no_number', detail: line.trim() })
      }
    }
  }
  return issues
}

function auditFact(chunkIndex: number, fact: ExtractedFact, chunkText: string): Issue[] {
  const issues: Issue[] = []
  const { statement, quote } = fact

  if (fact.kind === 'number') {
    if (isRejectedZeroValue(fact.value)) {
      issues.push({ severity: 'error', chunkIndex, code: 'zero_value', detail: statement })
    }
    if (!/\d/.test(quote)) {
      const expanded = expandNumericQuote(quote, statement, fact.value, chunkText)
      if (!/\d/.test(expanded)) {
        issues.push({ severity: 'error', chunkIndex, code: 'quote_no_number', detail: `${statement} | quote: ${quote.slice(0, 60)}` })
      }
    }
    if (/\d/.test(statement)) {
      issues.push({ severity: 'warn', chunkIndex, code: 'number_in_statement', detail: statement })
    }
    if (isVagueFactStatement(statement, quote)) {
      issues.push({ severity: 'warn', chunkIndex, code: 'vague_statement', detail: statement })
    }
  } else {
    if (isMisclassifiedNumericTextFact(statement)) {
      issues.push({ severity: 'error', chunkIndex, code: 'text_should_be_number', detail: statement })
    }
    if (isUnsupportedInference(statement, quote)) {
      issues.push({ severity: 'error', chunkIndex, code: 'unsupported_inference', detail: statement })
    }
  }

  if (isProceduralFact(statement, quote)) {
    issues.push({ severity: 'error', chunkIndex, code: 'procedural', detail: statement })
  }
  if (isVerbatimStatement(statement, quote) && fact.kind === 'text') {
    issues.push({ severity: 'warn', chunkIndex, code: 'verbatim_text', detail: statement.slice(0, 80) })
  }
  if (isAmountFragmentStart(quote) && !expandFragmentQuote(quote, chunkText).includes('benefit')) {
    issues.push({ severity: 'warn', chunkIndex, code: 'fragment_quote', detail: quote.slice(0, 80) })
  }
  if (!chunkText.includes(quote.slice(0, Math.min(40, quote.length))) && quote.length > 10) {
    issues.push({ severity: 'warn', chunkIndex, code: 'quote_not_in_chunk', detail: quote.slice(0, 60) })
  }
  return issues
}

function isAmountFragmentStart(text: string): boolean {
  return /^(?:of which\s+)?\$[\d,.]+\s+(?:billion|million|trillion)s?,?\s+if recognized\b/i.test(text.trim())
}

async function main() {
  const accession = process.argv[2] ?? '0000320193-25-000079'
  const cik = '0000320193'
  const dir = filingDir(cik, accession)
  const base = findPrimaryFile(dir)
  if (!base) {
    console.error('No markdown found in', dir)
    process.exit(1)
  }

  const mdPath = path.join(dir, `${base}.v3.md`)
  const markdown = fs.readFileSync(mdPath, 'utf8')
  const chunks = await chunkMarkdown(markdown)

  console.log(`\n=== CHUNKS (${chunks.length}) for ${accession} ===\n`)

  const chunkIssues: Issue[] = []
  for (const chunk of chunks) {
    chunkIssues.push(...auditChunk(chunk.index, chunk.text, chunk.headerPath))
  }

  const errors = chunkIssues.filter((i) => i.severity === 'error')
  const warns = chunkIssues.filter((i) => i.severity === 'warn')
  console.log(`Chunk issues: ${errors.length} errors, ${warns.length} warnings`)

  const byCode = new Map<string, number>()
  for (const i of chunkIssues) byCode.set(i.code, (byCode.get(i.code) ?? 0) + 1)
  for (const [code, n] of [...byCode.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${code}: ${n}`)
  }

  if (errors.length > 0) {
    console.log('\nSample chunk errors:')
    for (const e of errors.slice(0, 8)) {
      console.log(`  [${e.chunkIndex}] ${e.code}: ${e.detail}`)
    }
  }

  // Load latest facts cache if present
  const factFiles = fs
    .readdirSync(dir)
    .filter((f) => f.includes('.chunks.facts.v'))
    .sort((a, b) => {
      const va = Number.parseInt(a.match(/\.v(\d+)\.json$/)?.[1] ?? '0', 10)
      const vb = Number.parseInt(b.match(/\.v(\d+)\.json$/)?.[1] ?? '0', 10)
      return va - vb
    })
  const latestFacts = factFiles.at(-1)
  if (!latestFacts) {
    console.log('\nNo facts cache found — run extraction via API')
    process.exit(0)
  }

  const factsPayload = JSON.parse(fs.readFileSync(path.join(dir, latestFacts), 'utf8')) as {
    chunks: Array<{ index: number; facts: ExtractedFact[]; extracted: boolean }>
    stats?: Record<string, number>
  }

  console.log(`\n=== FACTS (${latestFacts}) ===\n`)
  if (factsPayload.stats) console.log('Stats:', factsPayload.stats)

  const chunksByIndex = new Map(chunks.map((c) => [c.index, c]))
  const factIssues: Issue[] = []
  let totalFacts = 0

  for (const entry of factsPayload.chunks) {
    const chunk = chunksByIndex.get(entry.index)
    const chunkText = chunk?.text ?? ''
    for (const fact of entry.facts) {
      totalFacts++
      factIssues.push(...auditFact(entry.index, fact, chunkText))
    }
  }

  const fErrors = factIssues.filter((i) => i.severity === 'error')
  const fWarns = factIssues.filter((i) => i.severity === 'warn')
  console.log(`Facts: ${totalFacts} total, ${fErrors.length} errors, ${fWarns.length} warnings`)

  const fByCode = new Map<string, number>()
  for (const i of factIssues) fByCode.set(i.code, (fByCode.get(i.code) ?? 0) + 1)
  for (const [code, n] of [...fByCode.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${code}: ${n}`)
  }

  if (fErrors.length > 0) {
    console.log('\nSample fact errors:')
    for (const e of fErrors.slice(0, 12)) {
      console.log(`  [chunk ${e.chunkIndex}] ${e.code}: ${e.detail}`)
    }
  }

  // Chunks with numbers but no facts
  const chunksWithNumbers = chunks.filter((c) => /\$[\d,.]+|[\d,.]+\s*(?:billion|million|percent|%)/i.test(c.text))
  const factChunkIndices = new Set(factsPayload.chunks.filter((e) => e.facts.length > 0).map((e) => e.index))
  const missed = chunksWithNumbers.filter((c) => !factChunkIndices.has(c.index) && !isChunkTooVagueForExtraction(c))
  console.log(`\nChunks with numbers but no facts: ${missed.length}`)
  for (const c of missed.slice(0, 10)) {
    console.log(`  [${c.index}] ${c.headerPath.at(-1) ?? 'untitled'}: ${c.text.replace(/\s+/g, ' ').slice(0, 100)}`)
  }

  console.log('\nDone.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
