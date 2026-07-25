/**
 * Audit extracted facts against source chunks. Usage:
 *   npx tsx ingest/sec/facts-audit.ts 0000320193-25-000079 [facts-cache-version]
 */
import fs from 'node:fs'
import path from 'node:path'
import { chunkMarkdown } from './markdown-chunks.ts'
import {
  isUnitTypeMismatch,
  quoteContainsMatchingCurrencyValue,
  type ExtractedFact,
} from './chunk-facts.ts'
import { filingDir } from './paths.ts'

type Issue = {
  severity: 'error' | 'warn'
  chunkIndex: number
  code: string
  detail: string
  fact?: ExtractedFact
}

function latestFactsFile(dir: string, version?: number): string {
  const files = fs.readdirSync(dir).filter((f) => f.includes('.chunks.facts.v'))
  if (version != null) {
    const exact = files.find((f) => f.endsWith(`.v${version}.json`))
    if (exact) return exact
  }
  return files.sort((a, b) => {
    const va = Number.parseInt(a.match(/\.v(\d+)\.json$/)?.[1] ?? '0', 10)
    const vb = Number.parseInt(b.match(/\.v(\d+)\.json$/)?.[1] ?? '0', 10)
    return va - vb
  }).at(-1)!
}

function auditFact(chunkIndex: number, fact: ExtractedFact, chunkText: string): Issue[] {
  const issues: Issue[] = []
  const { statement, quote } = fact

  if (fact.kind === 'number') {
    if (fact.value === 0) {
      issues.push({ severity: 'error', chunkIndex, code: 'zero_value', detail: statement, fact })
    }
    if (isUnitTypeMismatch(statement, fact.value, fact.unit, quote)) {
      issues.push({
        severity: 'error',
        chunkIndex,
        code: 'unit_mismatch',
        detail: `${statement}: ${fact.value} ${fact.unit} | ${quote.slice(0, 60)}`,
        fact,
      })
    }
    if (!/\d/.test(quote)) {
      issues.push({ severity: 'error', chunkIndex, code: 'quote_no_digit', detail: statement, fact })
    }
    if (
      /%/.test(quote) &&
      !/percent/i.test(fact.unit) &&
      !quoteContainsMatchingCurrencyValue(quote, fact.value, fact.unit)
    ) {
      issues.push({ severity: 'error', chunkIndex, code: 'percent_as_currency', detail: `${statement} ${fact.unit}`, fact })
    }
    if (/\$/.test(quote) && /percent/i.test(fact.unit)) {
      issues.push({ severity: 'error', chunkIndex, code: 'currency_as_percent', detail: statement, fact })
    }
    // Value sanity: if quote has $X and value doesn't match order of magnitude
    const quoteNums = [...quote.matchAll(/\$\s*([\d,]+(?:\.\d+)?)/g)].map((m) =>
      Number.parseFloat(m[1].replace(/,/g, '')),
    )
    if (quoteNums.length > 0 && /million/i.test(chunkText + quote)) {
      const qMax = Math.max(...quoteNums)
      if (qMax > 1000 && fact.value < 1000 && /USD/i.test(fact.unit)) {
        issues.push({
          severity: 'warn',
          chunkIndex,
          code: 'scale_mismatch',
          detail: `${statement}: value ${fact.value} vs quote $${qMax} (millions?)`,
          fact,
        })
      }
    }
    if (/\d/.test(statement)) {
      const rowLabel = quote
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean)[0]
      const isVerbatimLabel = rowLabel && (statement === rowLabel || statement.startsWith(`${rowLabel} `))
      const isMetricWithYear = / \(20\d{2}\)$/.test(statement)
      const isProgramLabel = /\(\w+\s+20\d{2}(?:\s+program)?\)$/.test(statement)
      const isMaturityYear = /^(lease liabilities|term debt principal) \(20\d{2}\)$/.test(statement)
      if (!isVerbatimLabel && !isMetricWithYear && !isProgramLabel && !isMaturityYear) {
        issues.push({ severity: 'warn', chunkIndex, code: 'digit_in_statement', detail: statement, fact })
      }
    }
    if (/weighted-average.*shares|shares outstanding|effect of dilutive/i.test(statement) && /usd/i.test(fact.unit) && !/per share/i.test(fact.unit)) {
      issues.push({ severity: 'error', chunkIndex, code: 'shares_as_currency', detail: `${statement}: ${fact.unit}`, fact })
    }
    if (/earnings per share|per rsu/i.test(statement) && /million|billion/i.test(fact.unit) && !/per share/i.test(fact.unit)) {
      issues.push({ severity: 'error', chunkIndex, code: 'eps_wrong_unit', detail: statement, fact })
    }
    if (/^20\d{2}$/.test(String(fact.value)) && /principal|debt issuances/i.test(statement)) {
      issues.push({ severity: 'error', chunkIndex, code: 'year_as_amount', detail: statement, fact })
    }
  }

  if (!chunkText.includes(quote.slice(0, Math.min(30, quote.length)))) {
    const norm = quote.replace(/\s+/g, ' ').trim()
    if (!chunkText.replace(/\s+/g, ' ').includes(norm.slice(0, 30))) {
      issues.push({ severity: 'warn', chunkIndex, code: 'quote_not_in_chunk', detail: quote.slice(0, 60), fact })
    }
  }

  return issues
}

export async function auditFiling(accession: string, factsVersion?: number) {
  const cik = '0000320193'
  const dir = filingDir(cik, accession)
  const base = fs.readdirSync(dir).find((f) => f.endsWith('.htm.v3.md'))!.replace(/\.v3\.md$/, '')
  const md = fs.readFileSync(path.join(dir, `${base}.v3.md`), 'utf8')
  const chunks = await chunkMarkdown(md)
  const chunksByIndex = new Map(chunks.map((c) => [c.index, c]))

  const factsFile = latestFactsFile(dir, factsVersion)
  const payload = JSON.parse(fs.readFileSync(path.join(dir, factsFile), 'utf8')) as {
    chunks: Array<{ index: number; facts: ExtractedFact[] }>
    stats?: Record<string, number>
  }

  const allIssues: Issue[] = []
  let totalFacts = 0

  for (const entry of payload.chunks) {
    const chunk = chunksByIndex.get(entry.index)
    const chunkText = chunk?.text ?? ''
    for (const fact of entry.facts) {
      totalFacts++
      allIssues.push(...auditFact(entry.index, fact, chunkText))
    }
  }

  const errors = allIssues.filter((i) => i.severity === 'error')
  const warns = allIssues.filter((i) => i.severity === 'warn')

  const byCode = new Map<string, number>()
  for (const i of allIssues) byCode.set(i.code, (byCode.get(i.code) ?? 0) + 1)

  return { factsFile, totalFacts, chunks: chunks.length, errors, warns, byCode, payload }
}

async function main() {
  const accession = process.argv[2] ?? '0000320193-25-000079'
  const version = process.argv[3] ? Number.parseInt(process.argv[3], 10) : undefined
  const { factsFile, totalFacts, chunks, errors, warns, byCode } = await auditFiling(accession, version)

  console.log(`\n=== AUDIT ${accession} (${factsFile}) ===`)
  console.log(`Chunks: ${chunks}, Facts: ${totalFacts}`)
  console.log(`Errors: ${errors.length}, Warnings: ${warns.length}`)
  for (const [code, n] of [...byCode.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${code}: ${n}`)
  }
  if (errors.length > 0) {
    console.log('\nErrors:')
    for (const e of errors.slice(0, 20)) {
      console.log(`  [${e.chunkIndex}] ${e.code}: ${e.detail}`)
    }
  }
  if (warns.length > 0) {
    console.log('\nWarnings (sample):')
    for (const w of warns.slice(0, 10)) {
      console.log(`  [${w.chunkIndex}] ${w.code}: ${w.detail}`)
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
